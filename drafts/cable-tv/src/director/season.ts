/**
 * A season = one bible call (premise, recurring gags, N episode plans, prop list), batched SVG prop
 * calls, then one script call per episode. State is saved after every step, so a run that dies on a
 * 503 resumes where it stopped instead of re-spending quota.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHARACTERS, FORMATS, byId, type PropAsset } from '../assets/manifest';
import { MOUTH_STYLES, canArticulate } from '../components/mouth/mouthStyles';
import type { GeminiScriptProvider } from './providers/gemini';
import { sanitizeSvg, textCardSvg } from './svg';
import type { ShowIdentity } from './types';

export interface SeasonBible {
  showTitle: string;
  premise: string;
  recurringGags: string[];
  props: { key: string; description: string }[];
  episodes: { title: string; logline: string; props: string[] }[];
}

export interface SeasonState {
  channel: number;
  bible?: SeasonBible;
  /** generated props, registered as channel-specific assets */
  props: (PropAsset & { fallback: boolean })[];
  /** clip ids already built, by episode number */
  built: Record<number, string>;
}

const BIBLE_SYSTEM = `You are the head writer planning a season of an absurd, surreal cable-TV show that streams live on Twitch.
- Invent ONE strong recurring show concept that fits the format and cast, with a consistent tone.
- Each episode is ~30 seconds: one absurd premise played straight, escalate, end on a punchline. Every episode's premise must be different.
- Give the season a light arc: small running gags and callbacks that pay off in later episodes, and a bigger finale.
- Props are graphics that pop up on screen. Each must be ONE concrete, easy-to-draw object or simple diagram (not a scene, no people), described in under 15 words.
  Plan 1-2 props per episode, and reuse a few props across episodes as running gags.
- Original material only: no real people, brands, products, celebrities or existing shows/characters.
- Broadcast-safe for a general Twitch audience: no slurs, sexual content, real-world politics or tragedies, violence or harassment.`;

const PROP_SYSTEM = `You draw props for a cartoon TV show as standalone SVG code.
Style (identical for every prop so they look like one show): viewBox="0 0 400 400"; a solid pastel background rect covering the canvas;
one centered object; thick black outlines (stroke="#111" stroke-width 6-8, round joins); 3-6 bold flat colors; simple shapes;
googly or exaggerated details are welcome. NO gradients, filters, masks, patterns, images, links, scripts, styles or event attributes.
Text only if essential: at most 3 words. Keep each SVG under 3500 characters.`;

const PROP_BATCH = 4;

function bibleSchema(episodes: number) {
  return {
    type: 'object',
    properties: {
      showTitle: { type: 'string', description: 'ALL CAPS show name' },
      premise: { type: 'string' },
      recurringGags: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'string' } },
      props: {
        type: 'array',
        minItems: Math.ceil(episodes * 0.6),
        maxItems: Math.ceil(episodes * 1.4),
        items: {
          type: 'object',
          properties: { key: { type: 'string', description: 'snake_case id, e.g. haunted_toaster' }, description: { type: 'string' } },
          required: ['key', 'description'],
        },
      },
      episodes: {
        type: 'array',
        minItems: episodes,
        maxItems: episodes,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            logline: { type: 'string', description: 'one or two sentences: the premise and the punchline' },
            props: { type: 'array', maxItems: 2, items: { type: 'string', description: 'prop keys from the props list' } },
          },
          required: ['title', 'logline', 'props'],
        },
      },
    },
    required: ['showTitle', 'premise', 'recurringGags', 'props', 'episodes'],
  };
}

const PROP_SCHEMA = {
  type: 'object',
  properties: {
    props: {
      type: 'array',
      items: { type: 'object', properties: { key: { type: 'string' }, svg: { type: 'string' } }, required: ['key', 'svg'] },
    },
  },
  required: ['props'],
};

export class SeasonRunner {
  readonly statePath: string;
  readonly propDir: string;
  state: SeasonState;

  constructor(private root: string, private identity: ShowIdentity, private writer: GeminiScriptProvider) {
    const ch = identity.channel;
    this.statePath = join(root, 'director/seasons', `ch${ch}.json`);
    this.propDir = join(root, 'public/assets/props', `ch${ch}`);
    this.state = existsSync(this.statePath)
      ? (JSON.parse(readFileSync(this.statePath, 'utf8')) as SeasonState)
      : { channel: ch, props: [], built: {} };
  }

  save(): void {
    mkdirSync(join(this.root, 'director/seasons'), { recursive: true });
    writeFileSync(this.statePath, JSON.stringify(this.state, null, 2));
  }

  async ensureBible(episodes: number): Promise<SeasonBible> {
    if (this.state.bible) return this.state.bible;
    const format = byId(FORMATS, this.identity.formatId);
    const brief = {
      channel: this.identity.channel,
      format: { label: format.label, brief: format.brief },
      episodes,
      cast: this.identity.cast.map((c) => {
        const ch = byId(CHARACTERS, c.characterId);
        return { role: c.role, name: ch.name, personality: ch.personality, speaks: canArticulate(byId(MOUTH_STYLES, ch.rig.mouth)) ? 'words' : 'alien gibberish (subtitled)' };
      }),
    };
    const bible = await this.writer.json<SeasonBible>(BIBLE_SYSTEM, JSON.stringify(brief, null, 1), bibleSchema(episodes));
    // normalize keys and drop episode prop references that don't exist
    bible.props = bible.props.map((p) => ({ ...p, key: p.key.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40) }));
    const keys = new Set(bible.props.map((p) => p.key));
    bible.episodes = bible.episodes.map((e) => ({ ...e, props: e.props.map((k) => k.toLowerCase().replace(/[^a-z0-9_]/g, '_')).filter((k) => keys.has(k)) }));
    this.state.bible = bible;
    this.save();
    return bible;
  }

  /** Draws every bible prop that isn't on disk yet, in batches; rejected SVGs become caption cards. */
  async ensureProps(): Promise<void> {
    const bible = this.state.bible!;
    mkdirSync(this.propDir, { recursive: true });
    const done = new Set(this.state.props.map((p) => p.id));
    const todo = bible.props.filter((p) => !done.has(this.propId(p.key)));
    for (let i = 0; i < todo.length; i += PROP_BATCH) {
      const batch = todo.slice(i, i + PROP_BATCH);
      const prompt = `Show: ${bible.showTitle}. Draw these props:\n${batch.map((p) => `- ${p.key}: ${p.description}`).join('\n')}`;
      let drawn: { key: string; svg: string }[] = [];
      try {
        drawn = (await this.writer.json<{ props: { key: string; svg: string }[] }>(PROP_SYSTEM, prompt, PROP_SCHEMA, 1.0)).props;
      } catch (e) {
        console.warn(`  prop batch failed (${String((e as Error).message).slice(0, 80)}); using caption cards`);
      }
      for (const p of batch) {
        const svg = sanitizeSvg(drawn.find((d) => d.key === p.key)?.svg ?? '');
        const fallback = svg === null;
        writeFileSync(join(this.propDir, `${p.key}.svg`), svg ?? textCardSvg(p.description));
        this.state.props.push({ id: this.propId(p.key), file: `/assets/props/ch${this.identity.channel}/${p.key}.svg`, description: p.description, fallback });
        console.log(`  prop ${p.key}: ${fallback ? 'caption card (generated SVG rejected or missing)' : 'drawn'}`);
      }
      this.save();
    }
    this.writeContactSheet();
  }

  propId(key: string): string {
    return `ch${this.identity.channel}_${key}`;
  }

  /** public/assets/props/ch<N>/sheet.html — every prop on one page, for a quick visual check */
  writeContactSheet(): void {
    const cells = this.state.props
      .map((p) => `<figure><img src="${p.file}" width="220" height="220"/><figcaption>${p.id.replace(/^ch\d+_/, '')}${p.fallback ? ' (card)' : ''}</figcaption></figure>`)
      .join('');
    writeFileSync(
      join(this.propDir, 'sheet.html'),
      `<!doctype html><meta charset="utf-8"><title>Props ch${this.identity.channel}</title><style>body{background:#111;color:#ddd;font:12px monospace;display:flex;flex-wrap:wrap;gap:8px;margin:8px}figure{margin:0;background:#222;padding:6px}figcaption{width:220px;overflow:hidden}</style>${cells}`,
    );
  }
}

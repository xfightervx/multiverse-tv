/**
 * No-dialogue action scenes: Gemini designs a cast (procedural figures), a set (composed parts) and props
 * (SVG), then choreographs beats; the scene engine compiles them into motion and synthesized SFX.
 * Three LLM calls per scene.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderSfx } from '../engine/sfx';
import { ENTRANCES, EFFECTS, REACTIONS, SHOTS, VERBS, type Beat, type CompiledScene, type SceneProp } from '../scene/choreo';
import { ACCESSORIES, AURAS, BODY_SHAPES, EARS, HAIR, HEAD_SHAPES, LEGS, MOUTHS, NOSES, PUPILS, RANGES, normalizeDesign, type FigureDesign } from '../scene/design';
import { SHOES } from '../assets/sprites';
import { loadScene, type ActionClip } from '../scene/render';
import { VIEWS, WINDOWS, composeSet, normalizeSet, type ComposedSet, type SetParams } from '../scene/set';
import { hashSeed } from '../shared/rng';
import type { GeminiScriptProvider } from './providers/gemini';
import { sanitizeSvg } from './svg';
import { EMOTIONS } from './types';
import { writeWav } from './wav';

export const SAFETY = `- Original material only: NEVER copy or closely imitate characters from existing shows, films, comics or games (no signature looks, outfits, color schemes or names). Invent new designs.
- Broadcast-safe for a general Twitch audience: cartoon slapstick only, no gore, no weapons that kill, no sexual content, no real people or brands.`;

export const DESIGN_SYSTEM = `You are the art director of an absurd cartoon TV channel. Design a short, dialogue-free action scene: its cast, its set and 2-3 props.
- Character designs are built from parts; pick parts and colors that make each character's personality readable at a glance, and make the two characters contrast strongly (shape, size, palette).
- Characters with supernatural abilities get "powers": true (they can zap, teleport, grow, shrink). Ordinary characters get false.
- Props must be single, concrete, easy-to-draw objects that invite physical comedy. Exactly one prop is the OBJECT OF DESIRE; list it first.
- The logline must be achievable with only these engine actions: walk/run/sneak, point at something, jump, pick up, throw (hits knock people back), press a console or a prop
  (effects: alarm, lights off for a few seconds, zero gravity for a few seconds, airlock door opens), reactions (recoil, spin, faint, shock, cower, cheer, shrug),
  and for powered characters: zap (stuns a character, or blinks a prop to another spot), teleport, grow/shrink (themselves, the other character, or a prop).
  No transformations, portals, eating, stretching floors or anything else outside this list. Only characters with powers may zap/teleport/grow/shrink — never write a logline where a powerless character uses them.
${SAFETY}`;

export const PROP_SYSTEM = `You draw props for a cartoon as standalone SVG code. viewBox="0 0 400 400", TRANSPARENT background (no background rect),
one object filling ~80% of the canvas, centered; thick black outlines (stroke="#111", stroke-width 8-10, round joins); 3-6 bold flat colors;
NO gradients, filters, masks, patterns, images, links, scripts, styles or event attributes. Under 3500 characters each.
It must be recognizable at a glance at small size: exaggerate the one or two features that define the object (a donut's hole and sprinkles, a lever's handle and knob),
and if it could still be mistaken for something else, add ONE short bold word on it (max 6 letters). Desirable treats should look delicious (shine, sprinkles, a glow line).`;

export const CHOREO_SYSTEM = `You choreograph a dialogue-free slapstick cartoon scene for a cartoon engine. Nobody talks: tell the story through action.
Structure: establish (who wants what) → escalate (each beat makes it worse) → payoff (a clear visual punchline at the end).
Engine rules:
- Beats run in time order. An actor's actions queue: walking takes ~1-2 s, most actions ~0.5-1 s, so leave gaps of 0.8-1.5 s between one actor's beats.
- "walk"/"run"/"sneak" need target = an anchor, prop or actor. "pickup" needs target = prop. "throw" throws what the actor holds at target (actor/prop/anchor) — pick it up first.
- "press" needs target = a console anchor and an "effect". "zap"/"teleport"/"grow"/"shrink" only for actors with powers. "react" needs "reaction". "emote" needs "emotion".
- "enter" (with "from") brings an actor on stage; only use it as that actor's FIRST beat. Otherwise actors start on stage.
- "camera" beats (no actor) use "shot"; zoom_in needs target = actor; use 1-3 camera beats.
- In the first 3 s, show what the main character WANTS: "point" at it or sneak toward it.
- The main character goes for the goal at least twice and fails visibly each time (rule of three: the third try backfires). Never send them away from the goal without a reason.
- The other character acts at least once every 3 seconds — they're half of the gag, not scenery.
- Play personalities through emotion: a bored character uses squint/derpy, not angry.
- The object of desire must survive until the last 3 s (a zap on a prop only blinks it somewhere else — use that for keep-away).
- Every action needs a visible consequence: a hit gets a reaction from the one hit, an effect (zero gravity, lights off) gets a reaction from someone.
- Never repeat the same reaction or action pattern twice in a row; escalate instead. Nobody should stand idle for more than 2.5 s.
- Effects (gravity, lights) only last a few seconds and then return on their own — don't put lights_off right before the ending.
- Land a clear visual payoff in the last 3 s that pays off the logline.
- Use every prop at least once, and make the characters interact (throws, zaps, chases) at least 3 times.
${SAFETY}`;

const hexDesc = { type: 'string', description: '#rrggbb' };
const range = ([minimum, maximum]: readonly [number, number]) => ({ type: 'number', minimum, maximum });

export function designSchema() {
  const figure = {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'short lowercase id, e.g. "cadet"' },
      name: { type: 'string' },
      personality: { type: 'string', description: 'one line' },
      powers: { type: 'boolean' },
      palette: { type: 'object', properties: { skin: hexDesc, outfit: hexDesc, accent: hexDesc, hair: hexDesc }, required: ['skin', 'outfit', 'accent', 'hair'] },
      head: { type: 'object', properties: { shape: { type: 'string', enum: HEAD_SHAPES }, w: range(RANGES.headW), h: range(RANGES.headH) }, required: ['shape', 'w', 'h'] },
      eyes: { type: 'object', properties: { count: { type: 'integer', minimum: 1, maximum: 3 }, size: range(RANGES.eyeSize), spacing: range(RANGES.eyeSpacing), pupil: { type: 'string', enum: PUPILS } }, required: ['count', 'size', 'spacing', 'pupil'] },
      brows: { type: 'boolean' },
      nose: { type: 'string', enum: NOSES },
      ears: { type: 'string', enum: EARS },
      hair: { type: 'string', enum: HAIR },
      mouth: { type: 'string', enum: MOUTHS },
      body: { type: 'object', properties: { shape: { type: 'string', enum: BODY_SHAPES }, w: range(RANGES.bodyW), h: range(RANGES.bodyH) }, required: ['shape', 'w', 'h'] },
      limbs: { type: 'object', properties: { arm: range(RANGES.arm), leg: range(RANGES.leg), thick: range(RANGES.thick) }, required: ['arm', 'leg', 'thick'] },
      legs: { type: 'string', enum: LEGS },
      aura: { type: 'string', enum: AURAS },
      accessory: { type: 'string', enum: ACCESSORIES },
      shoes: { type: 'string', enum: SHOES, description: 'only shows when legs = "legs"' },
    },
    required: ['id', 'name', 'personality', 'powers', 'palette', 'head', 'eyes', 'brows', 'nose', 'ears', 'hair', 'mouth', 'body', 'limbs', 'legs', 'aura', 'accessory', 'shoes'],
  };
  return {
    type: 'object',
    properties: {
      title: { type: 'string' },
      logline: { type: 'string', description: 'one sentence: what happens and the punchline' },
      set: {
        type: 'object',
        properties: { wall: hexDesc, trim: hexDesc, light: hexDesc, window: { type: 'string', enum: WINDOWS }, view: { type: 'string', enum: VIEWS }, consoles: { type: 'integer', minimum: 1, maximum: 3 }, pipes: { type: 'boolean' }, door: { type: 'string', enum: ['left', 'right'] } },
        required: ['wall', 'trim', 'light', 'window', 'view', 'consoles', 'pipes', 'door'],
      },
      cast: { type: 'array', minItems: 2, maxItems: 2, items: figure },
      props: {
        type: 'array',
        minItems: 2,
        maxItems: 3,
        items: { type: 'object', properties: { key: { type: 'string', description: 'snake_case' }, description: { type: 'string' }, size: { type: 'string', enum: ['small', 'medium', 'large'] } }, required: ['key', 'description', 'size'] },
      },
    },
    required: ['title', 'logline', 'set', 'cast', 'props'],
  };
}

export interface DesignOut {
  title: string;
  logline: string;
  set: unknown;
  cast: (Record<string, unknown> & { id: string; name: string; personality: string; powers: boolean })[];
  props: { key: string; description: string; size: 'small' | 'medium' | 'large' }[];
}

const SIZE = { small: 100, medium: 135, large: 175 };

const oneOf = <T extends readonly string[]>(v: unknown, list: T): T[number] | undefined =>
  (list as readonly unknown[]).includes(v) ? (v as T[number]) : undefined;

/** LLM beats → engine beats: drop unknown verbs, blank out invalid optional fields. */
export function normalizeBeats(raw: unknown[], targets: string[]): Beat[] {
  const out: Beat[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const verb = oneOf(r?.do, VERBS);
    if (!verb || typeof r.t !== 'number') continue;
    out.push({
      t: r.t,
      do: verb,
      actor: typeof r.actor === 'string' ? r.actor : undefined,
      target: typeof r.target === 'string' && targets.includes(r.target) ? r.target : undefined,
      from: oneOf(r.from, ENTRANCES),
      effect: oneOf(r.effect, EFFECTS),
      reaction: oneOf(r.reaction, REACTIONS),
      emotion: oneOf(r.emotion, EMOTIONS),
      shot: oneOf(r.shot, SHOTS),
    });
  }
  return out;
}
export const slug = (s: string, d: string) => (s || d).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || d;

/** Drawn locally when a generated prop SVG is rejected. */
export const FALLBACK_PROP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect x="70" y="90" width="260" height="240" rx="24" fill="#ffbe0b" stroke="#111" stroke-width="10"/><path d="M70 160 H330 M200 90 V330" stroke="#111" stroke-width="10"/><circle cx="200" cy="210" r="34" fill="#ff006e" stroke="#111" stroke-width="8"/></svg>`;

export type SceneStyle = 'toon' | 'cutout' | 'rig';

/** Everything a choreography method needs: cast, set, props and valid targets. */
export interface SceneDraft {
  id: string;
  title: string;
  logline: string;
  style: SceneStyle;
  seconds: number;
  actors: { id: string; personality: string; design: FigureDesign }[];
  setParams: SetParams;
  set: ComposedSet;
  anchors: string[];
  props: (SceneProp & { description: string })[];
  targets: string[];
}

export const STYLE_NOTE: Record<SceneStyle, string> = {
  toon: '',
  cutout: 'Visual style: construction-paper cutout cartoon — big round heads on small bodies, flat bold colors, simple shapes. Humans suit round heads, beanies/caps/helmets; creatures can go weirder.',
  rig: 'Visual style: prime-time adult animated sitcom — big heads, thin necks, skinny limbs, everyday clothes. Palette rules: each character gets ONE saturated accent colour (outfit) plus muted secondary colours; skin/hair mid-value; no neon; the two characters must contrast in hue AND silhouette (one tall and thin, one short and round, or different head shapes). The hero prop must be an instantly readable object (a food item, a gadget, a pet) with one obvious value. Original designs only, no existing characters.',
};

export async function designScene(writer: GeminiScriptProvider, brief: string, seconds: number, style: SceneStyle): Promise<DesignOut> {
  return writer.json<DesignOut>(`${DESIGN_SYSTEM}\n${STYLE_NOTE[style]}`, `Scene brief: ${brief}\nSetting: spaceship interior. Length: ${seconds} seconds, no dialogue.`, designSchema());
}

/** Turn a design into a drawable world; props are drawn by the LLM once and cached on disk. */
export async function materialize(root: string, writer: GeminiScriptProvider | null, id: string, design: DesignOut, seconds: number, style: SceneStyle, seed: number): Promise<SceneDraft> {
  const used = new Set<string>();
  const actors = design.cast.slice(0, 2).map((c, i) => {
    let aid = slug(c.id ?? c.name, i ? 'b' : 'a');
    if (used.has(aid)) aid = `${aid}${i}`;
    used.add(aid);
    return { id: aid, personality: String(c.personality ?? ''), design: normalizeDesign(c, i ? 'Them' : 'You', style) };
  });
  const setParams = normalizeSet(design.set, seed, style);
  const set = composeSet(setParams);
  const anchors = Object.keys(set.anchors);

  const propDir = join(root, 'public/assets/props', id);
  mkdirSync(propDir, { recursive: true });
  const propList = design.props.slice(0, 3).map((p, i) => ({ ...p, key: slug(p.key, `prop${i}`) }));
  const alreadyDrawn = propList.every((p) => existsSync(join(propDir, `${p.key}.svg`)));
  let drawn: { key: string; svg: string }[] = [];
  if (!alreadyDrawn && writer) {
    try {
      drawn = (await writer.json<{ props: { key: string; svg: string }[] }>(PROP_SYSTEM, `Draw these props:\n${propList.map((p) => `- ${p.key}: ${p.description}`).join('\n')}`, {
        type: 'object',
        properties: { props: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, svg: { type: 'string' } }, required: ['key', 'svg'] } } },
        required: ['props'],
      }, 1.0)).props;
    } catch (e) {
      console.warn(`  prop drawing failed (${String((e as Error).message).slice(0, 80)}); using fallback crates`);
    }
  }
  // spread props over distinct spots (≥150 px apart); the object of desire (first) sits on a console
  const spots = [...anchors.filter((a) => a.startsWith('console')), ...anchors.filter((a) => !a.startsWith('console') && a !== 'door')];
  const taken: number[] = [];
  const placeAt = (): string => {
    const pick = spots.find((a) => taken.every((x) => Math.abs(x - set.anchors[a].x) >= 150)) ?? spots[taken.length % spots.length];
    taken.push(set.anchors[pick].x);
    return pick;
  };
  const props = propList.map((p, i) => {
    const file = join(propDir, `${p.key}.svg`);
    if (!alreadyDrawn) writeFileSync(file, sanitizeSvg(drawn.find((d) => slug(d.key, '') === p.key)?.svg ?? '') ?? FALLBACK_PROP);
    return { key: p.key, file: `/assets/props/${id}/${p.key}.svg`, size: i === 0 ? Math.max(SIZE.large, SIZE[p.size] ?? 120) : SIZE[p.size] ?? 120, at: placeAt(), description: p.description };
  });
  return { id, title: design.title, logline: design.logline, style, seconds, actors, setParams, set, anchors, props, targets: [...actors.map((a) => a.id), ...props.map((p) => p.key), ...anchors] };
}

export function choreoBrief(d: SceneDraft) {
  return {
    title: d.title,
    logline: d.logline,
    seconds: d.seconds,
    actors: d.actors.map((a) => ({ id: a.id, name: a.design.name, personality: a.personality, powers: a.design.powers, movesBy: a.design.legs === 'legs' && a.design.body.shape !== 'robe' ? 'walking' : 'floating' })),
    props: d.props.map((p) => ({ key: p.key, depicts: p.description, startsAt: p.at })),
    anchors: d.anchors.map((a) => ({ name: a, is: a.startsWith('console') ? 'control console: press it to trigger an effect' : a === 'door' ? 'sliding airlock door' : a === 'window' ? 'big window to space' : 'floor position' })),
  };
}

/** Beat item schema; `extra` adds method-specific fields (e.g. an "act" label). */
export function beatSchema(d: SceneDraft, min = 10, max = 22, extra: Record<string, unknown> = {}) {
  return {
    type: 'object',
    properties: {
      beats: {
        type: 'array',
        minItems: min,
        maxItems: max,
        items: {
          type: 'object',
          // only two enums: Gemini rejects schemas whose combined enum state space is too large;
          // the rest are listed in descriptions and validated by normalizeBeats()
          properties: {
            t: { type: 'number' },
            actor: { type: 'string', enum: d.actors.map((a) => a.id) },
            do: { type: 'string', enum: VERBS },
            target: { type: 'string', description: `one of: ${d.targets.join(', ')}` },
            from: { type: 'string', description: ENTRANCES.join(' | ') },
            effect: { type: 'string', description: EFFECTS.join(' | ') },
            reaction: { type: 'string', description: REACTIONS.join(' | ') },
            emotion: { type: 'string', description: EMOTIONS.join(' | ') },
            shot: { type: 'string', description: SHOTS.join(' | ') },
            ...extra,
          },
          required: ['t', 'do'],
        },
      },
    },
    required: ['beats'],
  };
}

export async function choreograph(writer: GeminiScriptProvider, d: SceneDraft, system = CHOREO_SYSTEM, prompt = JSON.stringify(choreoBrief(d), null, 1), extra: Record<string, unknown> = {}): Promise<Beat[]> {
  const raw = await writer.json<{ beats: unknown[] }>(system, prompt, beatSchema(d, 10, 22, extra));
  return normalizeBeats(raw.beats, d.targets);
}

/** Compile, synthesize sound, write public/clips/<id>/. */
export function finalizeScene(root: string, d: SceneDraft, beats: Beat[], method?: string): { clip: ActionClip; compiled: CompiledScene } {
  const clip: ActionClip = {
    kind: 'action',
    version: 2,
    id: d.id,
    title: d.title,
    logline: d.logline,
    duration: d.seconds,
    targetSeconds: d.seconds,
    audio: 'clip.wav',
    style: d.style,
    method,
    set: d.setParams,
    actors: d.actors.map(({ id, design }) => ({ id, design })),
    props: d.props.map(({ key, file, size, at }) => ({ key, file, size, at })),
    beats,
  };
  const { compiled } = loadScene(clip);
  clip.duration = compiled.duration;
  const dir = join(root, 'public/clips', d.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'clip.json'), JSON.stringify(clip, null, 1));
  writeWav(join(dir, 'clip.wav'), { samples: renderSfx(compiled.sfx, clip.duration), sampleRate: 22050 });
  const indexFile = join(root, 'public/clips/index.json');
  const index: string[] = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : [];
  if (!index.includes(d.id)) writeFileSync(indexFile, JSON.stringify([...index, d.id].sort()));
  return { clip, compiled };
}

export async function buildScene(root: string, writer: GeminiScriptProvider, name: string, brief: string, seconds: number, recompile = false, style: SceneStyle = 'toon'): Promise<ActionClip> {
  const id = `scene-${slug(name, 'scene')}`;
  const t0 = performance.now();
  // design is cached, so a failure in a later step doesn't re-spend this call
  const cacheDir = join(root, 'director/scenes');
  const cacheFile = join(cacheDir, `${id}.design.json`);
  const design: DesignOut = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : await designScene(writer, brief, seconds, style);
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(design, null, 1));
  const draft = await materialize(root, writer, id, design, seconds, style, hashSeed(name.length * 7919 + seconds));
  console.log(`design: "${draft.title}" — ${draft.logline}`);
  // --recompile: reuse the saved choreography with the current engine, no API calls
  const clipFile = join(root, 'public/clips', id, 'clip.json');
  const beats = recompile && existsSync(clipFile)
    ? normalizeBeats((JSON.parse(readFileSync(clipFile, 'utf8')) as ActionClip).beats, draft.targets)
    : await choreograph(writer, draft);
  const { clip, compiled } = finalizeScene(root, draft, beats);
  if (compiled.notes.length) console.log(`  engine notes: ${compiled.notes.join('; ')}`);
  console.log(`built ${id}: ${beats.length} beats → ${clip.duration.toFixed(1)}s, ${compiled.sfx.length} sounds, ${compiled.fx.length} effects in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  return clip;
}

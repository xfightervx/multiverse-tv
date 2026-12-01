import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { CHARACTERS, FORMATS, PROPS, byId, type PropAsset } from '../../assets/manifest';
import { MOUTH_STYLES, canArticulate } from '../../components/mouth/mouthStyles';
import { ACTIONS, EMOTIONS, type ShowIdentity, type ShowScript } from '../types';
import { validateScript, type ScriptProvider, type WriteOptions } from './script';
import { hashSeed, pick, rng } from '../../shared/rng';

const TARGET_SECONDS = 30;
/** words to ask for per second of clip: ~2.6 spoken wps measured, padded because models undershoot */
const WORDS_PER_SECOND = 3.1;

const SYSTEM = `You write ~${TARGET_SECONDS}-second episodes for an absurd, surreal cable-TV channel that streams live on Twitch.
Comedy rules:
- One absurd premise, played completely straight by the characters. Escalate it once or twice, end on a short punchline ("button").
- Specific beats generic: concrete numbers, objects and consequences are funnier than "wacky" or "random".
- Use {"beat": seconds} entries for comedic pauses before or after a punchline.
- Short lines. Characters marked "gibberish" speak an alien language whose sound is generated automatically;
  their "dialogue" is the plain-English SUBTITLE translation only (no "glarp"/"squawk" sound words), under 18 words.
Hard rules:
- If an "episodePlan" is given, write exactly that episode and use its title as episodeTitle; prefer its planned props.
- Otherwise build the premise from the episode's "topicSeeds", NOT from the prop list. Props are optional set dressing: use 0–2, only if one genuinely fits.
- Don't repeat the premise of previous episodes; a quick callback is fine.
- Use ONLY the actorIds and propOverlay ids provided.
- Original material only: no real people, brands, celebrities or existing TV shows/characters.
- Broadcast-safe for a general Twitch audience: no slurs, sexual content, real-world politics or tragedies, or harassment.`;

/** JSON schema derived from the identity + manifest, so the model can only reference renderable things. */
function schemaFor(identity: ShowIdentity, props: PropAsset[]) {
  const line = {
    type: 'object',
    properties: {
      actorId: { type: 'string', enum: identity.cast.map((c) => c.actorId) },
      dialogue: { type: 'string' },
      emotion: { type: 'string', enum: EMOTIONS },
      action: { type: 'string', enum: ACTIONS },
      cameraZoom: { type: 'number', minimum: 1, maximum: 1.35 },
      propOverlay: { type: 'string', enum: props.map((p) => p.id) },
      pauseAfter: { type: 'number', minimum: 0, maximum: 1.2 },
    },
    required: ['actorId', 'dialogue', 'emotion', 'action'],
  };
  const beat = { type: 'object', properties: { beat: { type: 'number', minimum: 0.2, maximum: 1.2 } }, required: ['beat'] };
  return {
    type: 'object',
    properties: {
      showTitle: { type: 'string', description: 'the recurring show name for this channel, ALL CAPS' },
      episodeTitle: { type: 'string' },
      tickerText: { type: 'string', description: 'news-ticker headlines separated by " • ", ALL CAPS' },
      timeline: { type: 'array', minItems: 4, maxItems: 12, items: { anyOf: [line, beat] } },
    },
    required: ['showTitle', 'episodeTitle', 'tickerText', 'timeline'],
  };
}

const TOPICS = [
  'dentistry', 'weather', 'time travel', 'soup', 'tax law', 'pigeons', 'furniture', 'sleep', 'volcanoes', 'the moon',
  'laundry', 'bureaucracy', 'elevators', 'toast', 'ghosts', 'sports', 'plumbing', 'birthdays', 'traffic', 'libraries',
  'cheese', 'mirrors', 'gardening', 'insurance', 'clocks', 'wedding planning', 'parking', 'jellyfish', 'real estate', 'yoga',
  'hats', 'customer service', 'fossils', 'karaoke', 'refrigerators', 'magnets', 'lawn care', 'airports', 'spoons', 'the sun',
];

/** Two topic nudges per episode, deterministic per channel+episode, so premises don't all orbit the prop list. */
function topicSeeds(channel: number, episode: number): string[] {
  const rand = rng(hashSeed(channel * 1000 + episode));
  const a = pick(rand, TOPICS);
  let b = pick(rand, TOPICS);
  while (b === a) b = pick(rand, TOPICS);
  return [a, b];
}

function brief(identity: ShowIdentity, opts: WriteOptions, props: PropAsset[]) {
  const format = byId(FORMATS, identity.formatId);
  return {
    channel: identity.channel,
    dimension: identity.dimension,
    format: { label: format.label, brief: format.brief },
    episode: opts.episode,
    ...(opts.plan ? { episodePlan: opts.plan } : { topicSeeds: topicSeeds(identity.channel, opts.episode) }),
    previousEpisodes: opts.previousTitles ?? [],
    showTitle: opts.showTitle,
    cast: identity.cast.map((c) => {
      const ch = byId(CHARACTERS, c.characterId);
      return {
        actorId: c.actorId,
        role: c.role,
        name: ch.name,
        personality: ch.personality,
        speaks: canArticulate(byId(MOUTH_STYLES, ch.rig.mouth)) ? 'words' : 'gibberish (subtitled)',
      };
    }),
    props: props.map((p) => ({ id: p.id, depicts: p.description })),
    budget: `${Math.round(TARGET_SECONDS * WORDS_PER_SECOND)} words of dialogue in total, across 6-9 lines`,
  };
}

/**
 * Ordered model chain, chosen from the free-tier limits in AI Studio (Nov 2026):
 *   flash-lite  15 req/min, 500 req/day    ← scripts and props (fast, weird at high temperature)
 *   gemma-4     30 req/min, 14.4K req/day, but only 16K tokens/min ← the only free option that can cover 24/7
 *   flash       5 req/min, 20 req/day      ← excluded from auto fallback: one season would burn a day's quota
 * GEMINI_MODEL (if set) always goes first; a flash model is only used if named there.
 */
export async function resolveModels(ai: GoogleGenAI): Promise<string[]> {
  const names: string[] = [];
  for await (const m of await ai.models.list()) {
    if (m.name && m.supportedActions?.includes('generateContent')) names.push(m.name.replace(/^models\//, ''));
  }
  const newestFirst = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
  const stable = (n: string) => !/live|image|tts|audio|preview|exp|thinking|embedding|robotics/.test(n);
  const lite = names.filter((n) => stable(n) && /flash-lite/.test(n) && !/^gemini-2\./.test(n)).sort(newestFirst);
  const gemma = names.filter((n) => stable(n) && /^gemma-4/.test(n)).sort();
  const chain = [...new Set([process.env.GEMINI_MODEL, ...lite.slice(0, 2), ...gemma].filter((n): n is string => !!n))];
  if (!chain.length) throw new Error(`no usable model found; set GEMINI_MODEL. Available: ${names.join(', ')}`);
  return chain;
}

/** Minimum spacing between requests to one model, from its free-tier requests-per-minute limit (+ margin). */
function minIntervalMs(model: string): number {
  if (/gemma/.test(model)) return 2_100; // 30 RPM
  if (/flash-lite/.test(model)) return 4_100; // 15 RPM
  return 12_100; // 5 RPM (flash)
}

/** model gone or not offered to this key: skip straight to the next model in the chain */
const unavailable = (e: unknown) => /\b404\b|NOT_FOUND|no longer available/i.test(String((e as Error)?.message ?? e));
/** Overload, quota and network errors are worth retrying or failing over; schema/validation errors are not. */
const retryable = (e: unknown) => /\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|fetch failed|ECONNRESET|ETIMEDOUT|abort|timeout/i.test(String((e as Error)?.message ?? e));
/** high on purpose: weirder output is the product. Gemini accepts 0–2. */
const TEMPERATURE = Number(process.env.GEMINI_TEMPERATURE) || 1.5;

/**
 * Thinking costs most of the latency. Gemini 2.x takes a token budget (0 = off on flash),
 * Gemini 3.x takes a level; sending the wrong one is an API error.
 */
function thinkingFor(model: string) {
  if (/^gemma/.test(model)) return undefined;
  if (/^gemini-2\./.test(model)) return { thinkingBudget: Number(process.env.GEMINI_THINKING_BUDGET ?? 0) };
  return { thinkingLevel: (process.env.GEMINI_THINKING as ThinkingLevel) || ThinkingLevel.LOW };
}

const REQUEST_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 25_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GeminiScriptProvider implements ScriptProvider {
  private ai: GoogleGenAI;
  private models?: string[];
  private lastCall = new Map<string, number>();
  /** model that produced the last script */
  lastModel?: string;

  constructor(apiKey = process.env.GEMINI_API_KEY) {
    if (!apiKey) throw new Error('GEMINI_API_KEY is not set (put it in .env)');
    // we own retry/fallback (below); the SDK's default of 5 attempts with up to 60 s waits blew a 30 s budget
    this.ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: REQUEST_TIMEOUT_MS, retryOptions: { attempts: 1 } } });
  }

  async modelChain(): Promise<string[]> {
    return (this.models ??= await resolveModels(this.ai));
  }

  async write(identity: ShowIdentity, opts: WriteOptions): Promise<ShowScript> {
    const props = [...PROPS, ...(opts.extraProps ?? [])];
    const prompt = JSON.stringify(brief(identity, opts, props), null, 1) + (opts.notes ? `\n\nNotes from the director: ${opts.notes}` : '');
    const script = await this.json<ShowScript>(SYSTEM, prompt, schemaFor(identity, props));
    validateScript(script, identity, props.map((p) => p.id));
    return script;
  }

  /** One JSON-schema-constrained call, with retry and model failover. Used for scripts, season bibles and props. */
  async json<T>(system: string, prompt: string, schema: unknown, temperature = TEMPERATURE): Promise<T> {
    let lastError: unknown;
    for (const model of await this.modelChain()) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const wait = (this.lastCall.get(model) ?? 0) + minIntervalMs(model) - Date.now();
          if (wait > 0) await sleep(wait);
          this.lastCall.set(model, Date.now());
          const res = await this.ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              systemInstruction: system,
              temperature,
              responseMimeType: 'application/json',
              // no schema = plain JSON mode (the prompt describes the shape)
              ...(schema ? { responseJsonSchema: schema } : {}),
              thinkingConfig: thinkingFor(model),
            },
          });
          if (!res.text) throw new Error(`empty response from ${model} (finish reason: ${res.candidates?.[0]?.finishReason})`);
          this.lastModel = model;
          return JSON.parse(res.text) as T;
        } catch (e) {
          lastError = e;
          if (unavailable(e)) {
            console.warn(`  ${model} is not available to this key; falling back`);
            break;
          }
          if (!retryable(e)) throw e;
          console.warn(`  ${model} failed (${String((e as Error).message).slice(0, 90)}); ${attempt === 0 ? 'retrying' : 'falling back'}`);
          if (attempt === 0) await sleep(1500);
        }
      }
    }
    throw lastError;
  }
}

export async function listModels(apiKey = process.env.GEMINI_API_KEY): Promise<string[]> {
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set (put it in .env)');
  const ai = new GoogleGenAI({ apiKey });
  const out: string[] = [];
  for await (const m of await ai.models.list()) {
    if (m.supportedActions?.includes('generateContent')) out.push(`${m.name?.replace(/^models\//, '')}  —  ${m.displayName ?? ''}`);
  }
  return out;
}

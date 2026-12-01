/**
 * Scene lab: ten different ways to produce the same dialogue-free scene, so they can be compared.
 *   m01 baseline      design → props → one choreography call
 *   m02 one-shot      design + choreography in a single call
 *   m03 storyboard    prose shot list first, then translated into engine beats
 *   m04 critique      baseline, then two rounds of engine-report → self-critique → rewrite
 *   m05 three-act     rule of three: two failed attempts, a third that backfires
 *   m06 punchline     invent the final gag first, plan backwards to set it up
 *   m07 gag-library   LLM sequences hand-authored gag macros; code expands them
 *   m08 improv        each character's "mind" picks its next move from the live world state, turn by turn
 *   m09 simulation    LLM designs; a goal-driven utility AI (code) produces the action
 *   m10 procedural    no LLM at all: random designs, random set, random gag sequence
 *   m12 storyboard-macro  LLM fills a fixed structure (want → 3 escalating attempts → tussle → button); code expands it
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERBS, type Beat } from '../scene/choreo';
import { ACCESSORIES, AURAS, BODY_SHAPES, EARS, HAIR, HEAD_SHAPES, LEGS, MOUTHS, NOSES, PUPILS } from '../scene/design';
import { SHOES } from '../assets/sprites';
import { loadScene, type ActionClip } from '../scene/render';
import { lintScene, stateAt, timelineReport } from '../scene/report';
import { VIEWS, WINDOWS } from '../scene/set';
import { hashSeed, pick, rng } from '../shared/rng';
import type { GeminiScriptProvider } from './providers/gemini';
import {
  CHOREO_SYSTEM,
  SAFETY,
  choreoBrief,
  choreograph,
  designScene,
  finalizeScene,
  materialize,
  normalizeBeats,
  beatSchema,
  STYLE_NOTE,
  DESIGN_SYSTEM,
  type DesignOut,
  type SceneDraft,
  type SceneStyle,
} from './scene';
import { CRITIQUE_SYSTEM, STORYBOARD_SYSTEM, storyboardScript, storyboardSchema, type ScriptLine, type Storyboard } from './storyboard';
import { voiceClip } from './voice';
import { MacSayTts } from './providers/tts';
import { writeWav } from './wav';

export const LAB_BRIEF =
  "On a cramped spaceship, a jittery, easily-panicked teenage space cadet sidekick (no powers) tries to sneak the last snack off a console, but an ancient, nearly all-powerful cosmic being made of living starlight (has powers, deeply bored) keeps toying with him by bending physics. It escalates until the cadet's plan backfires spectacularly.";

interface Ctx {
  root: string;
  writer: GeminiScriptProvider | null;
  brief: string;
  seconds: number;
  style: SceneStyle;
  log: (s: string) => void;
}

interface Method {
  id: string;
  name: string;
  description: string;
  run(ctx: Ctx, id: string, seed: number): Promise<{ draft: SceneDraft; beats: Beat[]; lines?: ScriptLine[] }>;
}

const need = (w: GeminiScriptProvider | null) => {
  if (!w) throw new Error('this method needs GEMINI_API_KEY');
  return w;
};

async function baseDraft(ctx: Ctx, id: string, seed: number): Promise<SceneDraft> {
  const design = await designScene(need(ctx.writer), ctx.brief, ctx.seconds, ctx.style);
  return materialize(ctx.root, ctx.writer, id, design, ctx.seconds, ctx.style, seed);
}

// ---------- gag library (m07, m10) ----------

export const GAGS = ['enter_door', 'enter_teleport', 'sneak_grab', 'keep_away', 'throw_bonk', 'button_mayhem', 'double_take', 'gloat_backfire', 'grow_loom', 'chase', 'faint_finish', 'shrug_finish'] as const;
type Gag = (typeof GAGS)[number];
interface GagCall {
  gag: Gag;
  a: string;
  b?: string;
  prop?: string;
  console?: string;
  effect?: string;
}

/** Hand-authored gag macros → beats with relative timing. Returns beats and the gag's length. */
function expandGag(g: GagCall, d: SceneDraft, t: number): { beats: Beat[]; dur: number } {
  const a = g.a;
  const b = g.b ?? d.actors.find((x) => x.id !== a)!.id;
  const prop = g.prop && d.props.some((p) => p.key === g.prop) ? g.prop : d.props[0]?.key;
  const powered = (id: string) => d.actors.find((x) => x.id === id)?.design.powers;
  const con = g.console && d.anchors.includes(g.console) ? g.console : d.anchors.find((x) => x.startsWith('console'))!;
  const effect = (['alarm', 'lights_off', 'gravity_off', 'door_open'] as const).find((e) => e === g.effect) ?? 'alarm';
  const at = (dt: number, beat: Omit<Beat, 't'>): Beat => ({ t: t + dt, ...beat });
  switch (g.gag) {
    case 'enter_door':
      return { beats: [at(0, { actor: a, do: 'enter', from: 'door' })], dur: 2.0 };
    case 'enter_teleport':
      return { beats: [at(0, { actor: a, do: 'enter', from: 'teleport' }), at(0.6, { actor: a, do: 'emote', emotion: 'squint' })], dur: 1.2 };
    case 'sneak_grab':
      return { beats: [at(0, { actor: a, do: 'point', target: prop }), at(1.0, { actor: a, do: 'sneak', target: prop }), at(2.4, { actor: a, do: 'pickup', target: prop }), at(3.2, { actor: a, do: 'emote', emotion: 'squint' })], dur: 3.6 };
    case 'keep_away':
      return powered(b)
        ? { beats: [at(0, { actor: b, do: 'zap', target: prop }), at(1.2, { actor: a, do: 'point', target: prop })], dur: 2.2 }
        : { beats: [at(0, { actor: b, do: 'run', target: prop }), at(1.4, { actor: b, do: 'pickup', target: prop }), at(2.2, { actor: a, do: 'react', reaction: 'shrug' })], dur: 3.0 };
    case 'throw_bonk':
      return { beats: [at(0, { actor: a, do: 'pickup', target: prop }), at(0.9, { actor: a, do: 'throw', target: b })], dur: 2.4 };
    case 'button_mayhem':
      return { beats: [at(0, { actor: a, do: 'run', target: con }), at(1.2, { actor: a, do: 'press', target: con, effect }), at(2.0, { actor: b, do: 'react', reaction: 'shock' })], dur: 3.0 };
    case 'double_take':
      return { beats: [at(0, { do: 'camera', shot: 'zoom_in', target: a }), at(0.4, { actor: a, do: 'react', reaction: 'shock' }), at(1.5, { do: 'camera', shot: 'zoom_out' })], dur: 1.8 };
    case 'gloat_backfire':
      return powered(b)
        ? { beats: [at(0, { actor: a, do: 'react', reaction: 'cheer' }), at(0.8, { actor: b, do: 'zap', target: a })], dur: 2.0 }
        : { beats: [at(0, { actor: a, do: 'react', reaction: 'cheer' }), at(0.8, { actor: a, do: 'jump' }), at(1.7, { actor: a, do: 'react', reaction: 'faint' })], dur: 3.0 };
    case 'grow_loom':
      return powered(b)
        ? { beats: [at(0, { actor: b, do: 'grow' }), at(0.5, { actor: a, do: 'react', reaction: 'cower' })], dur: 1.6 }
        : { beats: [at(0, { actor: b, do: 'walk', target: a }), at(1.2, { actor: a, do: 'react', reaction: 'cower' })], dur: 2.2 };
    case 'chase':
      return powered(b)
        ? { beats: [at(0, { actor: a, do: 'run', target: b }), at(0.5, { actor: b, do: 'teleport', target: 'window' }), at(1.6, { actor: a, do: 'react', reaction: 'spin' })], dur: 2.6 }
        : { beats: [at(0, { actor: a, do: 'run', target: b }), at(0.4, { actor: b, do: 'run', target: 'door' }), at(1.8, { actor: a, do: 'react', reaction: 'shrug' })], dur: 2.6 };
    case 'faint_finish':
      return { beats: [at(0, { actor: a, do: 'react', reaction: 'faint' }), at(1.0, { do: 'camera', shot: 'shake' })], dur: 1.8 };
    case 'shrug_finish':
      return { beats: [at(0, { do: 'camera', shot: 'zoom_in', target: a }), at(0.3, { actor: a, do: 'react', reaction: 'shrug' })], dur: 1.4 };
  }
}

/** LLMs refer to characters by name as often as by id; accept either. */
function resolveActor(d: SceneDraft, ref: string | undefined): string | undefined {
  if (!ref) return undefined;
  const r = ref.toLowerCase();
  return d.actors.find((a) => a.id === r || a.design.name.toLowerCase() === r || a.design.name.toLowerCase().includes(r) || r.includes(a.id))?.id;
}

function resolveProp(d: SceneDraft, ref: string | undefined): string | undefined {
  if (!ref) return undefined;
  const r = ref.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return d.props.find((p) => p.key === r || p.key.includes(r) || r.includes(p.key))?.key;
}

function expandGags(gags: GagCall[], d: SceneDraft): Beat[] {
  let t = 0.2;
  const beats: Beat[] = [];
  for (const raw of gags) {
    const a = resolveActor(d, raw.a);
    if (!a) continue;
    const g = { ...raw, a, b: resolveActor(d, raw.b), prop: resolveProp(d, raw.prop) ?? raw.prop };
    const e = expandGag(g, d, t);
    beats.push(...e.beats);
    t += e.dur + 0.3;
  }
  return beats;
}

// ---------- utility-AI simulation (m09) ----------

function simulate(d: SceneDraft, seed: number): Beat[] {
  const rand = rng(seed);
  const [A, B] = d.actors[0].design.powers && !d.actors[1].design.powers ? [d.actors[1], d.actors[0]] : [d.actors[0], d.actors[1]];
  const snack = d.props[0].key;
  const extra = d.props.slice(1).map((p) => p.key);
  const consoles = d.anchors.filter((a) => a.startsWith('console'));
  const beats: Beat[] = [];
  let boredom = 0;
  const next: Record<string, number> = { [A.id]: 0.3, [B.id]: 1.2 };
  if (B.design.powers) beats.push({ t: 1.2, actor: B.id, do: 'enter', from: 'teleport' });
  next[B.id] = 2.2;
  let cheered = false;
  for (let step = 0; step < 40; step++) {
    const who = next[A.id] <= next[B.id] ? A : B;
    const t = next[who.id];
    if (t > d.seconds - 2.2) break;
    const world = loadScene(draftClip(d, beats));
    const st = stateAt(world.compiled, world.world, t);
    const me = st.actors.find((x) => x.id === who.id)!;
    const other = st.actors.find((x) => x.id !== who.id)!;
    const snackState = st.props.find((p) => p.key === snack)!;
    let beat: Beat;
    if (who === A) {
      const recentlyHit = world.compiled.actors[A.id].hits.some((h) => h > t - 1 && h <= t) || me.doing.startsWith('react');
      if (recentlyHit && rand() < 0.6) beat = { t, actor: A.id, do: 'react', reaction: rand() < 0.5 ? 'cower' : 'shock' };
      else if (me.holding === snack) {
        if (Math.abs(other.x - me.x) < 380) beat = { t, actor: A.id, do: 'run', target: me.x > 640 ? 'left' : 'right' };
        else if (!cheered) {
          beat = { t, actor: A.id, do: 'react', reaction: 'cheer' };
          cheered = true;
        } else beat = { t, actor: A.id, do: 'throw', target: B.id };
      } else if (snackState.visible && !snackState.heldBy) {
        beat = Math.abs(snackState.x - me.x) > 90 ? { t, actor: A.id, do: Math.abs(other.x - me.x) < 450 ? 'sneak' : 'walk', target: snack } : { t, actor: A.id, do: 'pickup', target: snack };
      } else if (snackState.heldBy === B.id) beat = { t, actor: A.id, do: 'run', target: B.id };
      else if (extra.length && rand() < 0.5) beat = { t, actor: A.id, do: 'pickup', target: pick(rand, extra) };
      else beat = { t, actor: A.id, do: 'press', target: pick(rand, consoles), effect: pick(rand, ['alarm', 'lights_off', 'gravity_off'] as const) };
    } else {
      boredom += 1;
      if (me.holding) beat = { t, actor: B.id, do: 'throw', target: A.id };
      else if (snackState.heldBy === A.id && boredom > 1 && B.design.powers) {
        beat = rand() < 0.5 ? { t, actor: B.id, do: 'zap', target: snack } : { t, actor: B.id, do: 'teleport', target: A.id };
        boredom = 0;
      } else if (cheered && B.design.powers && rand() < 0.5) beat = { t, actor: B.id, do: 'grow' };
      else if (snackState.visible && !snackState.heldBy && rand() < 0.3) beat = { t, actor: B.id, do: 'pickup', target: snack };
      else beat = pick(rand, [{ t, actor: B.id, do: 'react', reaction: 'shrug' }, { t, actor: B.id, do: 'emote', emotion: 'squint' }, B.design.powers ? { t, actor: B.id, do: 'teleport', target: 'window' } : { t, actor: B.id, do: 'walk', target: 'window' }] as Beat[]);
    }
    beats.push(beat);
    const after = loadScene(draftClip(d, beats)).compiled.actors[who.id].segs.reduce((m, s) => Math.max(m, s.t1), t);
    next[who.id] = Math.max(after, t + 0.4) + 0.3 + rand() * 0.4;
  }
  // finale: the cadet's plan backfires
  const end = d.seconds - 2;
  beats.push({ t: end, actor: A.id, do: 'react', reaction: 'faint' }, { t: end + 0.2, do: 'camera', shot: 'zoom_in', target: B.id }, { t: end + 0.6, actor: B.id, do: 'react', reaction: 'shrug' });
  return beats;
}

/** A throwaway clip for compiling in-progress beats. */
function draftClip(d: SceneDraft, beats: Beat[]): ActionClip {
  return { kind: 'action', version: 2, id: d.id, title: d.title, logline: d.logline, duration: d.seconds, targetSeconds: d.seconds, audio: '', style: d.style, set: d.setParams, actors: d.actors.map(({ id, design }) => ({ id, design })), props: d.props.map(({ key, file, size, at }) => ({ key, file, size, at })), beats };
}

// ---------- random design (m10) ----------

function randomDesign(seed: number): DesignOut {
  const r = rng(seed);
  const col = () => `#${Math.floor(r() * 0xffffff).toString(16).padStart(6, '0')}`;
  const fig = (id: string, powers: boolean) => ({
    id, name: pick(r, ['Bort', 'Zib', 'Quell', 'Mipsy', 'Orr', 'Tanzy', 'Vex']), personality: powers ? 'smug and chaotic' : 'nervous and greedy', powers,
    palette: { skin: col(), outfit: col(), accent: col(), hair: col() },
    head: { shape: pick(r, HEAD_SHAPES), w: 0.85 + r() * 0.45, h: 0.85 + r() * 0.4 },
    eyes: { count: pick(r, [1, 2, 2, 2, 3]), size: 0.8 + r() * 0.6, spacing: 0.9 + r() * 0.3, pupil: pick(r, PUPILS) },
    brows: r() < 0.7, nose: pick(r, NOSES), ears: pick(r, EARS), hair: pick(r, HAIR), mouth: pick(r, MOUTHS),
    body: { shape: pick(r, BODY_SHAPES), w: 0.8 + r() * 0.5, h: 0.8 + r() * 0.4 },
    limbs: { arm: 0.8 + r() * 0.4, leg: 0.7 + r() * 0.6, thick: 0.8 + r() * 0.4 },
    legs: powers ? pick(r, LEGS) : 'legs', aura: powers ? pick(r, AURAS) : 'none', accessory: pick(r, ACCESSORIES), shoes: pick(r, SHOES),
  });
  return {
    title: 'Random Signal #' + (seed % 1000),
    logline: 'Procedurally generated chaos.',
    set: { wall: col(), trim: col(), light: col(), window: pick(r, WINDOWS), view: pick(r, VIEWS), consoles: pick(r, [1, 2, 3]), pipes: r() < 0.6, door: pick(r, ['left', 'right']) },
    cast: [fig('grunt', false), fig('oddity', true)],
    props: [{ key: 'thing_one', description: 'library prop', size: 'medium' }, { key: 'thing_two', description: 'library prop', size: 'medium' }],
  };
}

// ---------- the methods ----------

const STRUCTURE_THREE = `\nStructure (mandatory, rule of three):
- 0-3 s: setup — show who wants what.
- 3-6 s: attempt 1 fails (small).
- 6-10 s: attempt 2 fails worse (the other character escalates).
- 10-14 s: attempt 3 "succeeds" but backfires in the biggest way.
- last second: a tiny button (reaction / shrug / camera).
Plan the beats in exactly that order.`;

export const METHODS: Method[] = [
  {
    id: 'm01', name: 'baseline', description: 'design → props → one choreography call',
    async run(ctx, id, seed) {
      const draft = await baseDraft(ctx, id, seed);
      return { draft, beats: await choreograph(need(ctx.writer), draft) };
    },
  },
  {
    id: 'm02', name: 'one-shot', description: 'design and choreography in a single LLM call (plus props)',
    async run(ctx, id, seed) {
      const w = need(ctx.writer);
      // a combined design+beats schema exceeds Gemini's state limit even with loose enums, so this
      // method uses plain JSON mode with the shape spelled out; normalizers clamp whatever comes back
      const shape = {
        title: 'string', logline: 'string',
        set: { wall: '#rrggbb', trim: '#rrggbb', light: '#rrggbb', window: WINDOWS.join('|'), view: VIEWS.join('|'), consoles: '1-3', pipes: 'boolean', door: 'left|right' },
        cast: [{ id: 'short id', name: 'string', personality: 'string', powers: 'boolean', palette: { skin: '#rrggbb', outfit: '#rrggbb', accent: '#rrggbb', hair: '#rrggbb' }, head: { shape: HEAD_SHAPES.join('|'), w: '0.7-1.4', h: '0.7-1.5' }, eyes: { count: '1-3', size: '0.6-1.6', spacing: '0.6-1.4', pupil: PUPILS.join('|') }, brows: 'boolean', nose: NOSES.join('|'), ears: EARS.join('|'), hair: HAIR.join('|'), mouth: MOUTHS.join('|'), body: { shape: BODY_SHAPES.join('|'), w: '0.7-1.4', h: '0.7-1.3' }, limbs: { arm: '0.7-1.3', leg: '0.5-1.4', thick: '0.7-1.3' }, legs: LEGS.join('|'), aura: AURAS.join('|'), accessory: ACCESSORIES.join('|'), shoes: SHOES.join('|') }, '(exactly 2)'],
        props: [{ key: 'snake_case', description: 'string', size: 'small|medium|large' }, '(2-3)'],
        beats: [{ t: 'seconds', actor: 'cast id', do: VERBS.join('|'), target: 'actor id | prop key | left|center|right|window|door|console1..N', from: 'left|right|door|teleport', effect: 'alarm|lights_off|gravity_off|door_open', reaction: 'recoil|spin|faint|shock|cower|cheer|shrug', emotion: 'neutral|wide|squint|angry|derpy', shot: 'shake|zoom_in|zoom_out' }, '(10-22, only the fields a beat needs)'],
      };
      const out = await w.json<DesignOut & { beats: unknown[] }>(
        `${DESIGN_SYSTEM}\n${STYLE_NOTE[ctx.style]}\nThen also choreograph the scene in "beats".\n${CHOREO_SYSTEM}\nReply with ONE JSON object of exactly this shape:\n${JSON.stringify(shape)}`,
        `Scene brief: ${ctx.brief}\nSetting: spaceship interior. Length: ${ctx.seconds} seconds.`, undefined);
      const draft = await materialize(ctx.root, w, id, out, ctx.seconds, ctx.style, seed);
      // ids may have been slugified; map the LLM's raw ids onto the materialized ones
      const idMap = new Map(out.cast.slice(0, 2).map((c, i) => [c.id, draft.actors[i].id]));
      const propMap = new Map(out.props.slice(0, 3).map((p, i) => [p.key, draft.props[i]?.key]));
      const remapped = (out.beats as Record<string, unknown>[]).map((b) => ({ ...b, actor: idMap.get(b.actor as string) ?? b.actor, target: idMap.get(b.target as string) ?? propMap.get(b.target as string) ?? b.target }));
      return { draft, beats: normalizeBeats(remapped, draft.targets) };
    },
  },
  {
    id: 'm03', name: 'storyboard', description: 'prose shot list, then translate into engine beats',
    async run(ctx, id, seed) {
      const w = need(ctx.writer);
      const draft = await baseDraft(ctx, id, seed);
      const board = await w.json<{ shots: { seconds: string; whatWeSee: string }[] }>(
        `You are a storyboard artist for a dialogue-free slapstick cartoon. Write 8-12 numbered shots in plain visual language: who moves where, what they grab, what hits whom, how they react, where the camera goes. Make cause and effect crystal clear and end on a visual punchline.\n${SAFETY}`,
        JSON.stringify(choreoBrief(draft), null, 1),
        { type: 'object', properties: { shots: { type: 'array', minItems: 8, maxItems: 12, items: { type: 'object', properties: { seconds: { type: 'string' }, whatWeSee: { type: 'string' } }, required: ['seconds', 'whatWeSee'] } } }, required: ['shots'] });
      ctx.log(`  storyboard: ${board.shots.map((s) => `[${s.seconds}] ${s.whatWeSee}`).join(' | ').slice(0, 400)}…`);
      const beats = await choreograph(w, draft, `${CHOREO_SYSTEM}\nTranslate the given storyboard faithfully into engine beats.`, JSON.stringify({ ...choreoBrief(draft), storyboard: board.shots }, null, 1));
      return { draft, beats };
    },
  },
  {
    id: 'm04', name: 'critique', description: 'baseline, then 2× (engine report → self-critique → rewrite)',
    async run(ctx, id, seed) {
      const w = need(ctx.writer);
      const draft = await baseDraft(ctx, id, seed);
      let beats = await choreograph(w, draft);
      for (let round = 1; round <= 2; round++) {
        const s = loadScene(draftClip(draft, beats));
        const report = timelineReport(s, false) + '\nKEY STATES:\n' + [2, 5, 8, 11, 14].map((t) => JSON.stringify(stateAt(s.compiled, s.world, t))).join('\n');
        const out = await w.json<{ critique: string; beats: unknown[] }>(
          `${CHOREO_SYSTEM}\nYou are revising your own choreography. You get the ENGINE REPORT of what actually happened when it ran (actions queue, some beats may have been dropped or happened later than written). First write a blunt critique: logic errors, unclear cause→effect, dead time, weak ending. Then output a complete improved beat list.`,
          `${JSON.stringify(choreoBrief(draft))}\n\nENGINE REPORT:\n${report}`,
          { type: 'object', properties: { critique: { type: 'string' }, beats: beatSchema(draft).properties.beats }, required: ['critique', 'beats'] });
        ctx.log(`  critique round ${round}: ${out.critique.slice(0, 260)}…`);
        beats = normalizeBeats(out.beats, draft.targets);
      }
      return { draft, beats };
    },
  },
  {
    id: 'm05', name: 'three-act', description: 'rule of three: attempt 1 fails, attempt 2 fails worse, attempt 3 backfires',
    async run(ctx, id, seed) {
      const draft = await baseDraft(ctx, id, seed);
      // (an extra "act" field pushed the schema over Gemini's state limit, so the structure lives in the prompt)
      return { draft, beats: await choreograph(need(ctx.writer), draft, CHOREO_SYSTEM + STRUCTURE_THREE) };
    },
  },
  {
    id: 'm06', name: 'punchline-first', description: 'invent the final gag, then plan backwards to set it up',
    async run(ctx, id, seed) {
      const w = need(ctx.writer);
      const draft = await baseDraft(ctx, id, seed);
      const plan = await w.json<{ punchline: string; mustBeSetUp: string[] }>(
        `You are a gag writer. Invent ONE strong final visual punchline for this dialogue-free scene that only works because of things established earlier, and list the 3-4 setups the audience must see first (positions, who holds what, which button does what). Only use the listed actors, props and anchors.\n${SAFETY}`,
        JSON.stringify(choreoBrief(draft), null, 1),
        { type: 'object', properties: { punchline: { type: 'string' }, mustBeSetUp: { type: 'array', minItems: 3, maxItems: 4, items: { type: 'string' } } }, required: ['punchline', 'mustBeSetUp'] });
      ctx.log(`  punchline: ${plan.punchline} | setups: ${plan.mustBeSetUp.join(' / ')}`);
      const beats = await choreograph(w, draft, `${CHOREO_SYSTEM}\nThe ending is fixed: build every beat toward the given punchline, planting each setup clearly before it pays off, and land the punchline in the last 2 seconds.`, JSON.stringify({ ...choreoBrief(draft), punchline: plan.punchline, setups: plan.mustBeSetUp }, null, 1));
      return { draft, beats };
    },
  },
  {
    id: 'm07', name: 'gag-library', description: 'LLM sequences hand-authored gag macros; code expands them to beats',
    async run(ctx, id, seed) {
      const w = need(ctx.writer);
      const draft = await baseDraft(ctx, id, seed);
      const out = await w.json<{ gags: GagCall[] }>(
        `You sequence pre-built slapstick gags into a ${ctx.seconds}-second dialogue-free scene. Gags: enter_door(a), enter_teleport(a, needs powers), sneak_grab(a, prop), keep_away(a=victim, b=thief, prop), throw_bonk(a=thrower, b=target, prop), button_mayhem(a, console, effect: alarm|lights_off|gravity_off|door_open), double_take(a), gloat_backfire(a=gloater, b=punisher), grow_loom(a=scared, b=grower), chase(a=chaser, b=runner), faint_finish(a), shrug_finish(a). Pick 5-7 gags that tell a story with escalation and end with a *_finish gag. Each gag takes ~2-3 s.`,
        JSON.stringify(choreoBrief(draft), null, 1),
        { type: 'object', properties: { gags: { type: 'array', minItems: 5, maxItems: 7, items: { type: 'object', properties: { gag: { type: 'string', enum: GAGS }, a: { type: 'string' }, b: { type: 'string' }, prop: { type: 'string' }, console: { type: 'string' }, effect: { type: 'string' } }, required: ['gag', 'a'] } } }, required: ['gags'] });
      ctx.log(`  gags: ${out.gags.map((g) => `${g.gag}(${[g.a, g.b, g.prop].filter(Boolean).join(',')})`).join(' → ')}`);
      return { draft, beats: expandGags(out.gags, draft) };
    },
  },
  {
    id: 'm08', name: 'improv', description: 'turn-based: each character picks its next move from the live compiled world state',
    async run(ctx, id, seed) {
      const w = need(ctx.writer);
      const draft = await baseDraft(ctx, id, seed);
      const beats: Beat[] = [];
      let now = 0;
      for (let turn = 0; turn < 10 && now < ctx.seconds - 1.2; turn++) {
        const me = draft.actors[turn % 2];
        const s = loadScene(draftClip(draft, beats));
        const final = now > ctx.seconds - 4;
        const out = await w.json<{ thought: string; beats: unknown[] }>(
          `You are the improvising mind of ${me.design.name} (${me.personality}${me.design.powers ? ', has cosmic powers' : ', no powers'}) in a dialogue-free slapstick cartoon. React to what just happened and make the scene funnier and more escalated. Reply with your next 1-2 actions (your own actor id only; a camera beat is allowed), starting at t >= ${now.toFixed(1)}.${final ? ' This is the FINAL turn: deliver the punchline.' : ''}\n${SAFETY}`,
          JSON.stringify({ scene: choreoBrief(draft), you: me.id, now: Math.round(now * 10) / 10, worldNow: stateAt(s.compiled, s.world, now), recentBeats: beats.slice(-5) }),
          { type: 'object', properties: { thought: { type: 'string' }, beats: { ...beatSchema(draft, 1, 2).properties.beats } }, required: ['thought', 'beats'] });
        const mine = normalizeBeats(out.beats, draft.targets).filter((b) => !b.actor || b.actor === me.id).map((b) => ({ ...b, t: Math.max(b.t, now) }));
        ctx.log(`  turn ${turn} ${me.id} @${now.toFixed(1)}: ${out.thought.slice(0, 110)} → ${mine.map((b) => b.do + (b.target ? ' ' + b.target : '')).join(', ')}`);
        beats.push(...mine);
        const c = loadScene(draftClip(draft, beats)).compiled;
        const myEnd = c.actors[me.id].segs.reduce((m, sg) => Math.max(m, sg.t1), now);
        now = Math.max(now + 0.6, Math.min(myEnd, Math.max(...mine.map((b) => b.t), now) + 1.0));
      }
      return { draft, beats };
    },
  },
  {
    id: 'm09', name: 'simulation', description: 'LLM designs; a goal-driven utility AI (code) decides the action',
    async run(ctx, id, seed) {
      const draft = await baseDraft(ctx, id, seed);
      return { draft, beats: simulate(draft, seed) };
    },
  },
  {
    id: 'm10', name: 'procedural', description: 'no LLM: random designs, random set, library props, random gag sequence',
    async run(ctx, id, seed) {
      // reuse props drawn for earlier scenes as a free prop library
      const lib = ['public/assets/props/scene-snack_heist', 'public/assets/props/ch9127631278'].map((d) => join(ctx.root, d)).filter(existsSync).flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.svg')).map((f) => join(d, f)));
      const design = randomDesign(seed);
      const r = rng(seed + 1);
      const propDir = join(ctx.root, 'public/assets/props', id);
      mkdirSync(propDir, { recursive: true });
      for (const p of design.props) if (lib.length) copyFileSync(pick(r, lib), join(propDir, `${p.key}.svg`));
      const draft = await materialize(ctx.root, null, id, design, ctx.seconds, ctx.style, seed);
      const [a, b] = [draft.actors[0].id, draft.actors[1].id];
      const middle: Gag[] = ['sneak_grab', 'keep_away', 'throw_bonk', 'button_mayhem', 'double_take', 'gloat_backfire', 'grow_loom', 'chase'];
      const gags: GagCall[] = [{ gag: 'enter_teleport', a: b }];
      for (let i = 0; i < 4; i++) gags.push({ gag: pick(r, middle), a, b, prop: pick(r, draft.props).key, console: pick(r, draft.anchors.filter((x) => x.startsWith('console'))), effect: pick(r, ['alarm', 'lights_off', 'gravity_off', 'door_open']) });
      gags.push({ gag: pick(r, ['faint_finish', 'shrug_finish'] as const), a: r() < 0.5 ? a : b });
      ctx.log(`  gags: ${gags.map((g) => g.gag).join(' → ')}`);
      return { draft, beats: expandGags(gags, draft) };
    },
  },
];

METHODS.push({
  id: 'm12', name: 'storyboard-macro', description: 'LLM fills a fixed comedy structure (want, 3 escalating attempts, tussle, button); code expands it to timed beats',
  async run(ctx, id, seed) {
    const w = need(ctx.writer);
    const draft = await baseDraft(ctx, id, seed);
    const sb = await w.json<Storyboard>(STORYBOARD_SYSTEM, JSON.stringify(choreoBrief(draft), null, 1), storyboardSchema());
    // punch-up pass: rewrite lines that narrate instead of joke (one extra request)
    if (sb.lines) {
      const linesSchema = (storyboardSchema() as any).properties.lines;
      const fixed = await w.json<NonNullable<Storyboard['lines']>>(CRITIQUE_SYSTEM, JSON.stringify({ want: sb.want, hero: sb.hero, rival: sb.rival, prop: sb.prop, attempts: sb.attempts, button: sb.button, lines: sb.lines }, null, 1), linesSchema).catch(() => undefined);
      if (fixed?.attempts?.length === 3) {
        ctx.log(`  punch-up: ${JSON.stringify(sb.lines)} → ${JSON.stringify(fixed)}`);
        sb.lines = fixed;
      }
    }
    ctx.log(`  storyboard: ${sb.hero} wants ${sb.prop} (${sb.want}); ${sb.attempts.map((a) => `${a.plan}→${a.counter}→${a.reaction}`).join(' | ')}; tussle→${sb.tussle.winner}; button ${sb.button.who}:${sb.button.beat}`);
    // keep the storyboard: it can be re-expanded later (scripts/handwritten-scene.ts accepts a `storyboard` field)
    mkdirSync(join(ctx.root, 'director/scenes'), { recursive: true });
    writeFileSync(join(ctx.root, 'director/scenes', `${id}.storyboard.json`), JSON.stringify(sb, null, 2));
    // every placed prop must pay off: keep only the one the story is about
    const keep = draft.props.find((p) => p.key === sb.prop) ?? draft.props[0];
    if (keep) draft.props = [keep];
    draft.title = sb.title || draft.title;
    draft.logline = sb.logline || draft.logline;
    const sc = storyboardScript(sb, draft);
    if (sc.lines.length) draft.seconds = Math.max(draft.seconds, sc.seconds);
    if (sc.lines.length) ctx.log(`  lines: ${sc.lines.map((l) => `${l.actor}: "${l.text}"`).join(' / ')}`);
    return { draft, beats: sc.beats, lines: sc.lines };
  },
});

export async function runLab(root: string, writer: GeminiScriptProvider | null, only: string[] | undefined, seconds = 15, style: SceneStyle = 'cutout', prefix = 'lab') {
  const results: { id: string; method: string; ok: boolean; seconds?: number; beats?: number; lint?: string[]; error?: string; buildMs: number }[] = [];
  for (const m of METHODS.filter((x) => !only || only.includes(x.id))) {
    const id = `${prefix}-${m.id}-${m.name}`;
    const t0 = performance.now();
    const log = (s: string) => console.log(s);
    console.log(`\n=== ${m.id} ${m.name}: ${m.description}`);
    try {
      const { draft, beats, lines } = await m.run({ root, writer, brief: LAB_BRIEF, seconds, style, log }, id, hashSeed(Number(m.id.slice(1)) * 101 + 7));
      const { clip } = finalizeScene(root, draft, beats, `${m.id} ${m.name}: ${m.description}`);
      if (lines?.length) {
        clip.lines = lines;
        const mix = await voiceClip(clip, new MacSayTts(join(root, '.cache/tts')));
        writeFileSync(join(root, 'public/clips', clip.id, 'clip.json'), JSON.stringify(clip, null, 1));
        writeWav(join(root, 'public/clips', clip.id, 'clip.wav'), mix);
      }
      const lint = lintScene(loadScene(clip));
      console.log(`  "${clip.title}" — ${beats.length} beats, ${clip.duration.toFixed(1)}s, lint: ${lint.length ? lint.join('; ') : 'clean'}`);
      results.push({ id, method: m.name, ok: true, seconds: clip.duration, beats: beats.length, lint, buildMs: performance.now() - t0 });
    } catch (e) {
      console.log(`  FAILED: ${String((e as Error).message).slice(0, 200)}`);
      results.push({ id, method: m.name, ok: false, error: String((e as Error).message), buildMs: performance.now() - t0 });
    }
  }
  return results;
}

/**
 * Choreography: an LLM writes high-level beats ("cadet throws wrench at being"); this module compiles
 * them into timed motion segments, prop flights, hits, effects and sound cues, and evaluates the
 * pose of everything at any time t. It is deterministic and DOM-free, so the director (for audio)
 * and the player (for animation) compile the same beats into the same scene.
 */
import type { Emotion } from '../director/types';
import type { MouthParams } from '../engine/lipsync';
import { perform, type ActEvent } from '../rig/perform';
import { rigFor } from '../rig/index';
import { skeleton, toStage, type FigureDesign, type P, type Pose } from './design';
import type { ComposedSet } from './set';

export const VERBS = ['enter', 'walk', 'run', 'sneak', 'point', 'jump', 'pickup', 'throw', 'press', 'zap', 'teleport', 'grow', 'shrink', 'react', 'emote', 'camera', 'tug'] as const;
export const REACTIONS = ['recoil', 'spin', 'faint', 'shock', 'cower', 'cheer', 'shrug'] as const;
export const EFFECTS = ['alarm', 'lights_off', 'gravity_off', 'door_open'] as const;
export const SHOTS = ['shake', 'zoom_in', 'zoom_out'] as const;
export const ENTRANCES = ['left', 'right', 'door', 'teleport'] as const;
export const POWER_VERBS: readonly string[] = ['zap', 'teleport', 'grow', 'shrink'];

export type Verb = (typeof VERBS)[number];
export type Reaction = (typeof REACTIONS)[number];
export type Effect = (typeof EFFECTS)[number];
/** effects the engine adds itself: gravity and lights come back on after a while */
export type SceneEffect = Effect | 'gravity_on' | 'lights_on';

export interface Beat {
  t: number;
  actor?: string;
  do: Verb;
  /** actor id, prop key or anchor name */
  target?: string;
  from?: (typeof ENTRANCES)[number];
  effect?: Effect;
  reaction?: Reaction;
  emotion?: Emotion;
  shot?: (typeof SHOTS)[number];
  /** tug: who ends up with the prop (default: the one who started the tug) */
  winner?: string;
}

export interface SceneActor {
  id: string;
  design: FigureDesign;
}

export interface SceneProp {
  key: string;
  file: string;
  /** px */
  size: number;
  /** anchor it starts at */
  at: string;
}

type SegKind = 'move' | 'jump' | 'sucked' | 'point' | 'pickup' | 'throw' | 'press' | 'zap' | 'teleport' | 'resize' | 'react' | 'appear' | 'getup' | 'tug';

export interface Seg {
  t0: number;
  t1: number;
  kind: SegKind;
  x0: number;
  x1: number;
  facing: 1 | -1;
  s0: number;
  s1: number;
  mode?: 'walk' | 'run' | 'sneak';
  reaction?: Reaction;
  lyingAfter?: boolean;
  /** move: x of a character this move hops over instead of walking through */
  hopX?: number;
  /** move: how high the hop must clear (the other character's height), px */
  hopH?: number;
  /** after this segment the actor is gone (sucked out of the airlock) */
  goneAfter?: boolean;
  /** point: where to aim the arm */
  aimX?: number;
  aimY?: number;
}

interface PropSeg {
  t0: number;
  t1: number;
  kind: 'rest' | 'held' | 'fly' | 'fall' | 'gone' | 'tug';
  /** tug: the second pair of hands on the prop */
  actor2?: string;
  actor?: string;
  /** rest only: sitting on something (floor, console) rather than hanging in zero-g */
  supported?: boolean;
  /** rest only: this segment starts with the prop being pressed (it jiggles and squashes, then settles) */
  pressed?: boolean;
  /** the actor whose action produced this segment (for re-timing when they're interrupted) */
  by?: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Fx {
  t: number;
  dur: number;
  kind: 'beam' | 'sparks' | 'text' | 'poof' | 'flash';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  text?: string;
  color?: string;
  /** beam curves up over a bystander */
  arc?: boolean;
}

export type SfxKind = 'step' | 'thud' | 'boing' | 'whoosh' | 'zap' | 'charge' | 'beep' | 'alarm' | 'teleport' | 'pop' | 'door';
export interface SfxEvent {
  t: number;
  kind: SfxKind;
  dur?: number;
  gain?: number;
}

export interface CompiledScene {
  duration: number;
  actors: Record<string, { segs: Seg[]; start: { x: number; facing: 1 | -1; present: boolean }; emotions: { t: number; e: Emotion }[]; hits: number[] }>;
  props: Record<string, PropSeg[]>;
  fx: Fx[];
  sfx: SfxEvent[];
  shakes: { t: number; dur: number; amp: number }[];
  zooms: { t: number; zoom: number; actor?: string }[];
  effects: { t: number; kind: SceneEffect }[];
  /** grow/shrink aimed at a prop */
  propScale: Record<string, { t: number; s: number }[]>;
  /** beats that were dropped or rewritten, for logging */
  notes: string[];
}

const BASE_SCALE = 0.8;
/** cutout figures are drawn smaller (short legs/torso), so they start bigger to read at the same size */
const baseScale = (d: FigureDesign) => (d.style === 'cutout' ? 1.12 : d.style === 'rig' ? 1.0 : BASE_SCALE);
/** perspective: actors in the back lane are drawn smaller */
const laneScale = (w: SceneWorld, idx: number) => (laneY(w, idx) < 0 ? 0.76 : 1);
const SPEED = { walk: 300, run: 560, sneak: 150 };
/** minimum distance between two characters when either of them stops, px */
const MIN_GAP = 160;
const GRAVITY_OFF_FOR = 5;
const LIGHTS_OFF_FOR = 2.5;
const STRIDE = { walk: 70, run: 100, sneak: 50 };
const REACT_DUR: Record<Reaction, number> = { recoil: 0.6, spin: 0.9, faint: 1.2, shock: 0.8, cower: 1.0, cheer: 0.9, shrug: 0.8 };
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (x: number) => x * x * (3 - 2 * x);
const easeOutBack = (x: number) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2);
const easeOutBounce = (x: number) => {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};
/** y for a prop of `size` resting on a surface at `surfaceY` (drawn props leave ~10% empty margin) */
const restY = (surfaceY: number, size: number) => surfaceY - size * 0.4;
const MOUTH_CLOSED: MouthParams = { open: 0.04, width: 0.5, round: 0.2 };

export interface SceneWorld {
  /** voiced lines: per-actor mouth tracks and line windows */
  speech?: Record<string, { fps: number; open: Float32Array; width: Float32Array; round: Float32Array; level: Float32Array; lines: { t: number; dur: number }[] }>;
  /** rig timing style (see rig/perform) */
  motion?: 'smooth' | 'snappy' | 'loose';
  actors: SceneActor[];
  props: SceneProp[];
  set: ComposedSet;
}

// ---------- evaluation (used during compile and playback) ----------

function segAt(segs: Seg[], t: number): { seg?: Seg; prev?: Seg } {
  let prev: Seg | undefined;
  for (const s of segs) {
    if (t >= s.t0 && t < s.t1) return { seg: s, prev };
    if (s.t1 <= t) prev = s;
  }
  return { prev };
}

function segX(s: Seg, t: number): number {
  const u = clamp01((t - s.t0) / (s.t1 - s.t0));
  if (s.kind === 'move') return lerp(s.x0, s.x1, s.mode === 'run' ? u : easeInOut(u));
  if (s.kind === 'jump' || s.kind === 'sucked') return lerp(s.x0, s.x1, easeInOut(u));
  if (s.kind === 'teleport') return u < 0.5 ? s.x0 : s.x1;
  if (s.kind === 'react') return lerp(s.x0, s.x1, easeInOut(u));
  return s.x1;
}

function idlePose(x: number, facing: 1 | -1, scale: number, t: number, phase: number): Pose {
  const sway = Math.sin(t * 1.7 + phase) * 4;
  return {
    x,
    y: 0,
    facing,
    scale,
    rot: 0,
    pivot: 'hip',
    squash: 1 + Math.sin(t * 2.2 + phase) * 0.015,
    armB: [12 + sway, 10],
    armF: [12 - sway, 10],
    legB: [-3, 2],
    legF: [3, 2],
    headTilt: Math.sin(t * 0.9 + phase) * 2,
    emotion: 'neutral',
    mouth: { ...MOUTH_CLOSED },
    alpha: 1,
    glow: 0,
  };
}

/** Which prop (if any) this actor is holding at t — read from the props' own tracks. */
function heldBy(c: CompiledScene, id: string, t: number): string | undefined {
  for (const [key, segs] of Object.entries(c.props)) {
    let s = segs[0];
    for (const x of segs) if (x.t0 <= t) s = x;
    if (s?.kind === 'held' && s.actor === id) return key;
  }
  return undefined;
}

/** Half the drawn width of a figure (biggest of head, body, robe hem) at a given scale, px. */
export function halfWidth(d: FigureDesign, scale: number): number {
  const probe: Pose = { x: 0, y: 0, facing: 1, scale, rot: 0, pivot: 'hip', squash: 1, armB: [12, 10], armF: [12, 10], legB: [0, 0], legF: [0, 0], headTilt: 0, emotion: 'neutral', mouth: { open: 0, width: 0.5, round: 0.2 }, alpha: 1, glow: 0 };
  const sk = skeleton(d, probe);
  const hem = d.body.shape === 'robe' ? sk.torsoW * 1.35 : d.body.shape === 'pear' ? sk.torsoW * 1.05 : sk.torsoW;
  return (Math.max(sk.headW, hem) / 2) * scale;
}

/** 0 = normal gravity, 1 = fully weightless; ramps in over 1.2 s and drops out fast when gravity returns */
export function zeroG(c: CompiledScene, t: number): number {
  const off = c.effects.filter((e) => e.kind === 'gravity_off' && e.t <= t).pop();
  if (!off) return 0;
  const on = c.effects.find((e) => e.kind === 'gravity_on' && e.t > off.t && e.t <= t);
  const k = clamp01((t - off.t) / 1.2);
  return on ? k * (1 - clamp01((t - on.t) / 0.45)) : k;
}

export function lightsOut(c: CompiledScene, t: number): boolean {
  const last = c.effects.filter((e) => (e.kind === 'lights_off' || e.kind === 'lights_on') && e.t <= t).pop();
  return last?.kind === 'lights_off';
}

function walksOnLegs(d: FigureDesign): boolean {
  return d.legs === 'legs' && d.body.shape !== 'robe';
}

/** Pose of an actor at time t (feet y is filled in by the caller's floor). */
export function actorPose(c: CompiledScene, w: SceneWorld, id: string, t: number): Pose {
  const a = c.actors[id];
  const idx = w.actors.findIndex((x) => x.id === id);
  const d = w.actors[idx].design;
  const phase = idx * 1.3;
  const { seg, prev } = segAt(a.segs, t);
  const ref = seg ?? prev;
  const x = seg ? segX(seg, t) : prev ? prev.x1 : a.start.x;
  let facing = ref ? ref.facing : a.start.facing;
  // idle characters keep an eye on the other one (rigs first finish what they were looking at: ~2.5 s)
  if (!seg && !(d.style === 'rig' && prev && t - prev.t1 < 2.5 && prev.kind === 'move')) {
    const others = w.actors.filter((o) => o.id !== id).map((o) => {
      const os = segAt(c.actors[o.id].segs, t);
      return os.seg ? segX(os.seg, t) : os.prev ? os.prev.x1 : c.actors[o.id].start.x;
    });
    if (others.length) {
      const nearest = others.sort((p1, p2) => Math.abs(p1 - x) - Math.abs(p2 - x))[0];
      if (Math.abs(nearest - x) > 20) facing = nearest > x ? 1 : -1;
    }
  }
  const scale = seg ? lerp(seg.s0, seg.s1, seg.kind === 'resize' ? easeOutBack(clamp01((t - seg.t0) / (seg.t1 - seg.t0))) : 1) : prev ? prev.s1 : baseScale(d);
  const p = idlePose(x, facing, scale, t, phase);
  const holding = heldBy(c, id, t);
  if (holding && (!seg || seg.kind !== 'throw')) {
    p.armF = [95, -35];
    p.handF = 'grab';
  }

  if (!seg && !prev && !a.start.present) p.alpha = 0;
  if (a.segs.some((sg) => sg.goneAfter && sg.t1 <= t)) p.alpha = 0;
  if (!seg && prev?.lyingAfter) {
    p.rot = -88;
    p.pivot = 'feet';
    p.emotion = 'derpy';
    p.face = t - prev.t1 < 3 ? 'dizzy' : 'ko';
  }

  const rotBefore = p.rot;
  if (seg) {
    const u = clamp01((t - seg.t0) / (seg.t1 - seg.t0));
    switch (seg.kind) {
      case 'move': {
        const mode = seg.mode ?? 'walk';
        const dist = Math.abs(x - seg.x0);
        const ph = (dist / STRIDE[mode]) * Math.PI;
        const amp = mode === 'run' ? 42 : mode === 'sneak' ? 18 : 28;
        if (d.style === 'rig') {
          // the rig plants its own feet (perform)
        } else if (walksOnLegs(d)) {
          p.legF = [Math.sin(ph) * amp, -Math.max(0, -Math.sin(ph)) * amp * 1.4];
          p.legB = [-Math.sin(ph) * amp, -Math.max(0, Math.sin(ph)) * amp * 1.4];
          p.footF = p.legF[1] < -8 ? 'step' : 'stand';
          p.footB = p.legB[1] < -8 ? 'step' : 'stand';
          p.y -= Math.abs(Math.sin(ph)) * (mode === 'run' ? 10 : 5);
        } else p.y -= Math.sin(t * 6) * 6;
        if (!holding) {
          p.armF = [-Math.sin(ph) * amp * 0.9, 25];
          p.armB = [Math.sin(ph) * amp * 0.9, 25];
        }
        // hop over a character standing in the way instead of walking through them
        if (seg.hopX !== undefined && Math.abs(x - seg.hopX) < 150) {
          const k2 = 1 - Math.pow((x - seg.hopX) / 150, 2);
          p.y -= (seg.hopH ?? 150) * k2;
          if (walksOnLegs(d)) p.legF = p.legB = [40, -90];
          p.footF = p.footB = 'air';
          p.squash = 1.06;
        }
        if (mode === 'run') {
          if (!holding) p.handF = p.handB = 'fist';
          p.rot = 10;
          p.mouth = { open: 0.35, width: 0.5, round: 0.5 };
        }
        if (mode === 'sneak') {
          p.rot = 8;
          p.squash = 0.88;
          if (!holding) p.armF = p.armB = [70, -70];
          p.footF = p.footB = 'tiptoe';
          p.emotion = 'squint';
        }
        break;
      }
      case 'sucked': {
        if (d.style === 'rig') {
          // yanked off the feet toward the airlock: body stretches out horizontal, then shrinks into the dark
          p.rot = 82 * easeInOut(clamp01(u * 1.6));
          p.pivot = 'center';
          p.y -= 80 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.5);
          p.scale *= u > 0.6 ? 1 - (u - 0.6) * 1.6 : 1;
          p.alpha = u > 0.8 ? (1 - u) / 0.2 : 1;
          p.emotion = 'wide';
          p.mouth = { open: 0.95, width: 0.5, round: 0.9 };
          break;
        }
        p.rot = 900 * u * u;
        p.pivot = 'center';
        p.scale *= 1 - 0.6 * u;
        p.y -= 60 * Math.sin(u * Math.PI);
        p.alpha = u > 0.75 ? (1 - u) / 0.25 : 1;
        p.armF = p.armB = [150, 20];
        p.handF = p.handB = 'spread';
        p.footF = p.footB = 'air';
        p.emotion = 'wide';
        p.mouth = { open: 0.95, width: 0.5, round: 0.9 };
        break;
      }
      case 'jump': {
        const k = clamp01((u - 0.15) / 0.75);
        const h = d.style === 'rig' ? 170 * (1 - Math.pow(Math.abs(2 * k - 1), 2.8)) : 160 * 4 * u * (1 - u);
        p.y -= u > 0.15 && u < 0.9 ? h : 0;
        p.squash = u < 0.15 ? 0.82 : u > 0.9 ? 0.88 : 1.08;
        if (u > 0.15 && u < 0.9) {
          if (walksOnLegs(d)) p.legF = p.legB = [45, -95];
          p.footF = p.footB = 'air';
          if (!holding) {
            p.armF = p.armB = [160, -20];
            p.handF = p.handB = 'spread';
          }
        }
        p.mouth = { open: 0.5, width: 0.6, round: 0.6 };
        break;
      }
      case 'tug': {
        const saw = Math.sin((t - seg.t0) * 7 + phase * 3);
        p.rot = -10 + saw * 5;
        p.armF = [85, -5];
        p.armB = [80, -10];
        p.handF = p.handB = 'grab';
        p.emotion = 'angry';
        p.mouth = { open: 0.4, width: 0.9, round: 0.1 };
        break;
      }
      case 'pickup': {
        const bend = Math.sin(u * Math.PI);
        p.rot = 38 * bend;
        p.handF = 'grab';
        p.armF = u < 0.55 ? [lerp(12, -5, bend), 0] : [lerp(-5, 95, (u - 0.55) / 0.45), lerp(0, -35, (u - 0.55) / 0.45)];
        if (walksOnLegs(d)) p.legF = [20 * bend, -30 * bend];
        break;
      }
      case 'throw': {
        if (u < 0.5) {
          const k = easeInOut(u / 0.5);
          p.armF = [lerp(95, 205, k), lerp(-35, -50, k)];
          p.rot = -10 * k;
        } else {
          const k = easeInOut((u - 0.5) / 0.5);
          p.armF = [lerp(205, 55, Math.min(1, k * 1.6)), lerp(-50, 0, k)];
          p.rot = lerp(-10, 14, k);
        }
        p.handF = u < 0.62 ? 'grab' : 'spread';
        p.handB = 'fist';
        p.emotion = 'angry';
        p.mouth = { open: 0.45, width: 0.8, round: 0.1 };
        break;
      }
      case 'point': {
        const k = Math.sin(clamp01(u * 1.15) * Math.PI);
        const dy = (seg.aimY ?? 0) - (w.set.floorY - 200 * scale);
        const up = Math.max(-40, Math.min(60, -dy / 6));
        p.armF = [lerp(12, 90 + up, Math.min(1, k * 1.4)), lerp(10, -5, k)];
        p.rot = -4 * k;
        if (k > 0.3) p.handF = 'point';
        p.emotion = 'wide';
        p.mouth = { open: 0.3 * k, width: 0.6, round: 0.6 };
        p.headTilt = 6 * k;
        break;
      }
      case 'press': {
        const k = Math.sin(clamp01(u * 1.2) * Math.PI);
        p.armF = [lerp(12, 82, k), lerp(10, -5, k)];
        p.handF = 'point';
        p.rot = 6 * k;
        break;
      }
      case 'zap': {
        const charge = clamp01(u / 0.45);
        p.glow = u < 0.85 ? charge : (1 - u) / 0.15;
        p.armF = [lerp(15, 88, charge), -4];
        p.armB = [lerp(15, 80, charge), -8];
        p.handF = p.handB = 'spread';
        if (u > 0.45 && u < 0.85) {
          p.x += Math.sin(t * 90) * 2;
          p.mouth = { open: 0.6, width: 0.9, round: 0.1 };
        }
        p.emotion = 'angry';
        break;
      }
      case 'teleport': {
        p.alpha = u < 0.5 ? 1 - u / 0.5 : (u - 0.5) / 0.5;
        p.squash = 1 + (1 - Math.abs(u - 0.5) * 2) * 0.5;
        break;
      }
      case 'appear':
        p.alpha = u;
        p.squash = lerp(1.3, 1, u);
        break;
      case 'resize':
        p.mouth = { open: 0.5, width: 0.4, round: 0.9 };
        p.emotion = 'wide';
        break;
      case 'getup':
        p.rot = lerp(-88, 0, easeInOut(u));
        p.pivot = 'feet';
        if (u < 0.6) p.face = 'dizzy';
        break;
      case 'react':
        reactPose(p, seg.reaction!, u, t, d, !!holding);
        break;
    }
  }

  const segRot = p.rot - rotBefore;
  // emotion track overrides the default unless the segment set one explicitly
  if (p.emotion === 'neutral') {
    const e = [...a.emotions].reverse().find((x) => x.t <= t);
    if (e) p.emotion = e.e;
  }
  // being hit: a short jolt layered on top of whatever they're doing
  for (const h of a.hits) {
    const k = (t - h) / 0.5;
    if (k >= 0 && k < 1) {
      p.rot += Math.sin(k * 30) * 10 * (1 - k);
      p.emotion = 'wide';
      if (k < 0.6) p.face = 'ko';
      p.mouth = { open: 0.8, width: 0.6, round: 0.6 };
    }
  }
  // zero gravity: everyone drifts up and tumbles slowly (and drops when it comes back)
  const k = zeroG(c, t);
  if (k > 0.3) p.footF = p.footB = 'air';
  if (k > 0) {
    p.y -= k * (150 + Math.sin(t * 1.6 + phase) * 30);
    p.rot += k * Math.sin(t * 0.9 + phase) * 14;
    if (walksOnLegs(d)) {
      p.legF = [lerp(p.legF[0], 25 + Math.sin(t * 2 + phase) * 15, k), p.legF[1]];
      p.legB = [lerp(p.legB[0], -15 + Math.sin(t * 2.3 + phase) * 15, k), p.legB[1]];
    }
  }
  // voiced lines: lip-sync from the real audio overrides whatever mouth the action set
  const sp = w.speech?.[id];
  let talk: { level: number; speaking: boolean; since: number } | undefined;
  if (sp) {
    const line = sp.lines.find((l) => t >= l.t && t < l.t + l.dur);
    if (line) {
      const i = Math.min(sp.open.length - 1, Math.max(0, Math.round(t * sp.fps)));
      p.mouth = { open: sp.open[i], width: sp.width[i], round: sp.round[i] };
      talk = { level: sp.level[i], speaking: true, since: t - line.t };
    }
  }
  const listening = w.speech ? Object.entries(w.speech).some(([oid, o]) => oid !== id && o.lines.some((l) => t >= l.t && t < l.t + l.dur)) : false;
  if (d.style === 'rig') {
    // the rig leans and bends its own spine; drop the whole-body tilts the simpler styles use for walking/sneaking/throwing
    if (seg && ['move', 'throw', 'pickup', 'point', 'press'].includes(seg.kind)) {
      p.rot -= segRot;
      p.squash = 1;
    }
    p.rig = performFor(c, w, id, idx, t, p, d, seg, prev, holding, k, talk, listening);
  }
  // lying down: put the lowest point of the body exactly on the floor (no sinking, no hovering)
  if (p.pivot === 'feet' && Math.abs(p.rot) > 45 && k < 0.05) {
    const sk = skeleton(d, p);
    const hw = sk.headW / 2;
    const hh = sk.headH / 2;
    const pts = [
      { x: sk.headC.x - hw, y: sk.headC.y }, { x: sk.headC.x + hw, y: sk.headC.y }, { x: sk.headC.x, y: sk.headC.y - hh }, { x: sk.headC.x, y: sk.headC.y + hh },
      { x: -sk.torsoW / 2, y: sk.hipY }, { x: sk.torsoW / 2, y: sk.hipY }, { x: -sk.torsoW / 2, y: sk.hipY - sk.torsoH }, { x: sk.torsoW / 2, y: sk.hipY - sk.torsoH },
      sk.footB, sk.footF,
    ];
    const lowest = Math.max(...pts.map((q) => toStage(p, sk, q).y));
    p.y -= lowest - p.y;
  }
  p.y += w.set.floorY + laneY(w, idx);
  p.scale *= laneScale(w, idx);
  if (laneY(w, idx) < 0) {
    // never fully eclipsed: shift away from any front-lane actor that would cover us (side picked from a
    // moment earlier, so it doesn't flip mid-pass)
    for (let j = 0; j < w.actors.length; j++) {
      if (j === idx || laneY(w, j) < 0 || !c.actors[w.actors[j].id]) continue;
      const fx = (tt: number) => {
        const r2 = segAt(c.actors[w.actors[j].id].segs, tt);
        return r2.seg ? segX(r2.seg, tt) : r2.prev ? r2.prev.x1 : c.actors[w.actors[j].id].start.x;
      };
      const dx = p.x - fx(t);
      const side = Math.sign(p.x - fx(Math.max(0, t - 0.6))) || Math.sign(dx) || 1;
      const need = 165 * p.scale;
      if (Math.abs(dx) < need) p.x += side * (need - Math.abs(dx)) * 0.9;
    }
  }
  return p;
}

function reactPose(p: Pose, r: Reaction, u: number, t: number, d: FigureDesign, holding = false) {
  switch (r) {
    case 'recoil':
      p.handF = p.handB = 'spread';
      p.rot = -20 * Math.sin(u * Math.PI);
      p.armF = p.armB = [150, 30];
      p.emotion = 'wide';
      p.mouth = { open: 0.85, width: 0.6, round: 0.6 };
      break;
    case 'spin':
      if (u > 0.5) p.face = 'dizzy';
      p.handF = p.handB = 'spread';
      if (d.style === 'cutout') {
        // paper puppets spin by flipping, never by rotating their head through the floor
        if (Math.floor(u * 8) % 2) p.facing = (p.facing * -1) as 1 | -1;
        p.squash = 1 - 0.08 * Math.sin(u * Math.PI);
        p.y -= 40 * Math.sin(u * Math.PI);
        p.armF = p.armB = [100, 0];
        p.emotion = 'derpy';
        break;
      }
      p.rot = 360 * easeInOut(u);
      p.pivot = 'center';
      p.y -= 50 * Math.sin(u * Math.PI);
      p.armF = p.armB = [95, 0];
      p.emotion = 'derpy';
      break;
    case 'faint':
      p.face = u < 0.3 ? 'wide' : 'ko';
      p.handF = p.handB = 'open';
      if (d.style === 'rig') {
        // knees go first (rig crouch), then the body tips over and accelerates into the floor, one small bounce
        const fall = clamp01((u - 0.42) / 0.36);
        const bounce = u > 0.78 ? Math.sin(clamp01((u - 0.78) / 0.22) * Math.PI) * 7 * (1 - (u - 0.78) / 0.22) : 0;
        p.rot = u < 0.42 ? Math.sin(u * 22) * 3 * (u / 0.42) : -88 * fall * fall + bounce;
        if (u >= 0.42) p.pivot = 'feet';
        p.emotion = 'derpy';
        p.mouth = { open: 0.3, width: 0.4, round: 0.7 };
        break;
      }
      if (u < 0.3) p.rot = Math.sin(u * 40) * 10;
      else {
        p.rot = -88 * easeOutBounce((u - 0.3) / 0.7);
        p.pivot = 'feet';
      }
      p.emotion = 'derpy';
      p.mouth = { open: 0.3, width: 0.4, round: 0.7 };
      break;
    case 'shock':
      p.handF = p.handB = 'spread';
      p.x += Math.sin(t * 70) * 5;
      p.armF = p.armB = [115, 0];
      p.squash = 1.06;
      p.emotion = 'wide';
      p.mouth = { open: 0.95, width: 0.9, round: 0.3 };
      break;
    case 'cower':
      p.face = 'teary';
      p.handF = p.handB = 'open';
      p.squash = 0.75;
      p.x += Math.sin(t * 50) * 2;
      p.armF = p.armB = [170, -140];
      if (walksOnLegs(d)) p.legF = p.legB = [35, -60];
      p.footF = p.footB = 'tiptoe';
      p.emotion = 'squint';
      p.mouth = { open: 0.3, width: 0.9, round: 0 };
      break;
    case 'cheer':
      p.face = holding ? 'hearts' : 'happy';
      p.handF = p.handB = 'fist';
      p.armF = [165 + Math.sin(t * 14) * 15, -10];
      p.armB = [165 - Math.sin(t * 14) * 15, -10];
      p.y -= 30 * Math.abs(Math.sin(u * Math.PI * 2));
      p.emotion = 'wide';
      p.mouth = { open: 0.75, width: 0.95, round: 0 };
      break;
    case 'shrug':
      p.face = 'blink';
      p.handF = p.handB = 'open';
      p.armF = p.armB = [45, -115];
      p.headTilt = 14 * Math.sin(u * Math.PI);
      p.emotion = 'derpy';
      break;
  }
}

/** how strongly a bystander reacts when someone starts doing this */
const TAKE_SIZE: Record<string, number> = { zap: 1, teleport: 0.8, throw: 0.7, tug: 0.6, jump: 0.35, press: 0.3, sucked: 1, appear: 0.6 };
const REACT_TAKE: Record<string, number> = { shock: 0.6, recoil: 0.6, faint: 0.8, cheer: 0.35, spin: 0.5, cower: 0.4, shrug: 0.2 };

/** Build the acting context for a rigged actor and run the performance. */
function performFor(c: CompiledScene, w: SceneWorld, id: string, idx: number, t: number, p: Pose, d: FigureDesign, seg: Seg | undefined, prev: Seg | undefined, holding: string | undefined, zg: number, talk?: { level: number; speaking: boolean; since: number }, listening = false) {
  const a = c.actors[id];
  const xAt = (aid: string, tt: number) => {
    const r = segAt(c.actors[aid].segs, tt);
    return r.seg ? segX(r.seg, tt) : r.prev ? r.prev.x1 : c.actors[aid].start.x;
  };
  const next = a.segs.find((sg) => sg.t0 > t);
  const others = w.actors.filter((o) => o.id !== id && c.actors[o.id]);
  const nearest = others.map((o) => ({ id: o.id, x: xAt(o.id, t) })).sort((m, n) => Math.abs(m.x - p.x) - Math.abs(n.x - p.x))[0];
  const events: ActEvent[] = [];
  for (const o of others) {
    for (const sg of c.actors[o.id].segs) {
      if (sg.t0 > t || sg.t0 < t - 1.2) continue;
      const size = sg.kind === 'react' ? REACT_TAKE[sg.reaction ?? ''] ?? 0.3 : sg.kind === 'move' && sg.mode === 'run' ? 0.25 : TAKE_SIZE[sg.kind] ?? 0;
      if (size) events.push({ t: sg.t0, size, x: sg.x0 });
    }
    for (const h of c.actors[o.id].hits) if (h <= t && h > t - 1.2) events.push({ t: h, size: 0.8, x: xAt(o.id, h) });
  }
  for (const e of c.fx) if (e.t <= t && e.t > t - 1.2 && (e.kind === 'text' || e.kind === 'beam' || e.kind === 'poof') && Math.abs(e.x - p.x) < 700) events.push({ t: e.t, size: 0.7, x: e.x });
  for (const e of c.effects) if (e.t <= t && e.t > t - 1.2) events.push({ t: e.t, size: 0.8, x: p.x });
  return perform(rigFor(d).build, {
    t, seg, prev, next, x: p.x, xPast: [xAt(id, t - 0.06), xAt(id, t - 0.18)], facing: p.facing, scale: p.scale,
    floorY: w.set.floorY, y: w.set.floorY + p.y, holding: !!holding, phase: idx * 1.3, emotion: p.emotion, face: p.face, mouth: p.mouth,
    hands: { F: p.handF, B: p.handB }, other: nearest ? { x: nearest.x, y: w.set.floorY - 330 * p.scale } : undefined,
    events: events.filter((e) => !seg || e.t > seg.t0 - 0.1 || seg.kind === 'move'), hits: a.hits, zeroG: zg, motion: w.motion ?? 'snappy', end: c.duration, talk, listening,
    zapped: c.fx.filter((e) => e.kind === 'beam' && e.x2 !== undefined && Math.abs(e.x2 - p.x) < 90 && e.t <= t).map((e) => e.t),
  });
}

/** rigged rooms have depth: every other actor stands a little further back (higher on the floor) */
export function laneY(w: SceneWorld, idx: number): number {
  return w.actors[idx]?.design.style === 'rig' && idx % 2 === 1 ? -68 : 0;
}

/** What an actor is doing at t (for overlays like speed lines or dizzy stars), plus what they last did. */
export function actorActivity(c: CompiledScene, id: string, t: number): { seg?: Seg; prev?: Seg; u: number } {
  const { seg, prev } = segAt(c.actors[id].segs, t);
  return { seg, prev, u: seg ? clamp01((t - seg.t0) / (seg.t1 - seg.t0)) : 0 };
}

/** Stage position of a point on the actor (hand, head) at time t. */
function actorPoint(c: CompiledScene, w: SceneWorld, id: string, t: number, part: 'hand' | 'head'): P {
  const pose = actorPose(c, w, id, t);
  const d = w.actors.find((a) => a.id === id)!.design;
  const sk = skeleton(d, pose);
  return toStage(pose, sk, part === 'hand' ? sk.handF : sk.headC);
}

export function propState(c: CompiledScene, w: SceneWorld, key: string, t: number): { x: number; y: number; rot: number; visible: boolean; size: number } {
  const base = w.props.find((p) => p.key === key)?.size ?? 90;
  const sc = [...(c.propScale[key] ?? [])].filter((x) => x.t <= t).pop();
  const prevSc = sc ? [...(c.propScale[key] ?? [])].filter((x) => x.t < sc.t).pop()?.s ?? 1 : 1;
  const size = base * (sc ? lerp(prevSc, sc.s, easeOutBack(clamp01((t - sc.t) / 0.6))) : 1);
  const segs = c.props[key] ?? [];
  let s = segs[0];
  for (const x of segs) if (x.t0 <= t) s = x;
  if (!s || s.kind === 'gone') return { x: 0, y: 0, rot: 0, visible: false, size };
  const u = clamp01((t - s.t0) / Math.max(0.001, s.t1 - s.t0));
  const g = zeroG(c, t);
  switch (s.kind) {
    case 'rest': {
      const floorY = restY(w.set.floorY, size);
      if (s.supported) {
        const lift = g * (250 + Math.sin(t * 1.3 + base) * 45);
        // each floating prop takes its own lazy path (away from where people float)
        const sway = g * (Math.sin(t * 0.7 + base) * 45 + (s.x0 < 640 ? -50 : 50));
        const k = s.pressed ? clamp01((t - s.t0) / 0.6) : 1;
        const jiggle = k < 1 ? Math.sin(k * Math.PI * 4) * 14 * (1 - k) : 0;
        const squash = k < 1 ? 1 + 0.15 * Math.sin(k * Math.PI) * (1 - k) : 1;
        return { x: s.x0 + sway, y: s.y0 - lift, rot: (g ? Math.sin(t) * 25 * g : 0) + jiggle, visible: true, size: size * squash };
      }
      // left hanging in zero-g (drifting with whatever velocity it bounced off with): falls when gravity comes back
      const on = c.effects.find((e) => e.kind === 'gravity_on' && e.t > s.t0 && e.t <= t);
      const drift = (tt: number) => {
        const k = (1 - Math.exp(-Math.max(0, tt - s.t0) * 1.3)) / 1.3;
        return { x: Math.max(60, Math.min(1220, s.x0 + s.x1 * k)), y: Math.max(120, Math.min(floorY, s.y0 + s.y1 * k)) };
      };
      if (on) {
        const d0 = drift(on.t);
        return { x: d0.x, y: lerp(d0.y, floorY, easeOutBounce(clamp01((t - on.t) / 0.6))), rot: 0, visible: true, size };
      }
      const dd = drift(t);
      return { x: dd.x, y: dd.y + Math.sin(t * 1.4 + base) * 10, rot: (t - s.t0) * 140 * Math.exp(-(t - s.t0) * 0.8) + Math.sin(t * 0.8) * 20, visible: true, size };
    }
    case 'tug': {
      const h1 = actorPoint(c, w, s.actor!, t, 'hand');
      const h2 = actorPoint(c, w, s.actor2!, t, 'hand');
      const hp = actorPose(c, w, s.actor!, t);
      return { x: (h1.x + h2.x) / 2, y: (h1.y + h2.y) / 2, rot: Math.sin(t * 9) * 8, visible: true, size: Math.min(size, 84 * hp.scale) };
    }
    case 'held': {
      const h = actorPoint(c, w, s.actor!, t, 'hand');
      const holder = w.actors.find((a) => a.id === s.actor)!.design;
      const hs = actorPose(c, w, s.actor!, t).scale / baseScale(holder);
      // carried close to the chest, so turning around doesn't teleport the prop to the other side
      const hp = actorPose(c, w, s.actor!, t);
      const ax = hp.x;
      const head = actorPoint(c, w, s.actor!, t, 'head');
      const sk = skeleton(holder, hp);
      const headTop = head.y - sk.headH * 0.5 * hp.scale;
      // arms up (cheering, jumping): hold it overhead instead of in front of the face
      const raised = h.y < head.y + sk.headH * 0.3 * hp.scale;
      const sz = size * Math.min(1.6, hs);
      // rigs have real hands: the prop sits in the grip, sized to read as hand-held
      if (holder.style === 'rig') {
        const hsz = Math.min(sz, 84 * hp.scale);
        return { x: h.x + 4 * hp.facing * hp.scale, y: h.y + hsz * 0.05, rot: 0, visible: true, size: hsz };
      }
      return raised
        ? { x: ax + (h.x - ax) * 0.3, y: headTop - sz * 0.45, rot: 0, visible: true, size: sz }
        : { x: ax + (h.x - ax) * 0.45, y: h.y - size * 0.35 * hs, rot: 0, visible: true, size: sz };
    }
    case 'fly':
      return { x: lerp(s.x0, s.x1, u), y: lerp(s.y0, s.y1, u) - (g > 0.5 ? 30 : 140) * 4 * u * (1 - u), rot: 720 * u, visible: true, size };
    case 'fall':
      return { x: lerp(s.x0, s.x1, u), y: lerp(s.y0, s.y1, easeOutBounce(u)), rot: 200 * u, visible: true, size };
  }
}

// ---------- compile ----------

/** a tug's winner may be named loosely (id or name); anything else means the one who started it wins */
function resolveWinner(ref: string | undefined, a: string, b: string): string {
  if (!ref) return a;
  const r = ref.toLowerCase();
  return b.toLowerCase().includes(r) || r.includes(b.toLowerCase()) ? b : a;
}

export function compileScene(beats: Beat[], w: SceneWorld, targetSeconds: number): CompiledScene {
  const c: CompiledScene = { duration: targetSeconds, actors: {}, props: {}, fx: [], sfx: [], shakes: [], zooms: [], effects: [], propScale: {}, notes: [] };
  if (beats.length && (targetSeconds - 1.5) / Math.max(...beats.map((b) => b.t)) < 0.9) c.notes.push('timeline squeezed >10% to fit the target length');
  const floor = w.set.floorY;
  // writers often overshoot the length: squeeze the whole timeline proportionally instead of cutting the ending
  const raw = [...beats].filter((b) => Number.isFinite(b.t)).sort((a, b) => a.t - b.t);
  const lastT = raw.length ? raw[raw.length - 1].t : 0;
  const squeeze = lastT > targetSeconds - 1.5 ? (targetSeconds - 1.5) / lastT : 1;
  const sorted = raw.map((b) => ({ ...b, t: Math.max(0, b.t * squeeze) }));
  // a camera shot attached to any beat becomes its own camera beat
  for (const b of [...sorted]) if (b.do !== 'camera' && b.shot) sorted.push({ t: b.t, do: 'camera', shot: b.shot, target: b.actor });
  sorted.sort((a, b) => a.t - b.t);
  const anchorX = (name: string) => w.set.anchors[name]?.x;
  const consoles = Object.keys(w.set.anchors).filter((k) => k.startsWith('console'));
  const design = (id: string) => w.actors.find((a) => a.id === id)!.design;
  const clampX = (x: number) => Math.max(90, Math.min(1190, x));

  w.actors.forEach((a, i) => {
    const first = sorted.find((b) => b.actor === a.id);
    c.actors[a.id] = { segs: [], start: { x: i === 0 ? 330 : 950, facing: i === 0 ? 1 : -1, present: first?.do !== 'enter' }, emotions: [], hits: [] };
  });
  // don't start anyone standing on top of a prop (it hides the setup)
  const propXs = w.props.map((p) => (anchorX(p.at) ?? 640) + (p.at.startsWith('console') ? 30 : 0));
  for (const a of Object.values(c.actors)) {
    // step off toward the middle of the room, never into a corner
    for (const px of propXs) if (Math.abs(a.start.x - px) < 150) a.start.x = clampX(px + (px > 640 ? -170 : 170));
  }
  for (const p of w.props) {
    const ax = anchorX(p.at) ?? w.set.anchors.center.x;
    const onConsole = p.at.startsWith('console');
    const x = ax + (onConsole ? 30 : 0);
    const y = restY(onConsole ? floor - 170 : floor, p.size);
    c.props[p.key] = [{ t0: 0, t1: Infinity, kind: 'rest', supported: true, x0: x, y0: y, x1: x, y1: y }];
  }

  const end = (id: string) => c.actors[id].segs.reduce((m, s) => Math.max(m, s.t1), 0);
  const state = (id: string, t: number) => {
    const a = c.actors[id];
    const { seg, prev } = segAt(a.segs, t);
    const ref = seg ?? prev;
    return {
      x: seg ? segX(seg, t) : prev ? prev.x1 : a.start.x,
      facing: ref?.facing ?? a.start.facing,
      scale: ref ? ref.s1 : baseScale(design(id)),
      holding: heldBy(c, id, t),
      lying: !seg && !!prev?.lyingAfter,
      present: a.start.present || a.segs.some((s) => s.t0 <= t),
    };
  };
  const push = (id: string, seg: Omit<Seg, 's0' | 's1'> & Partial<Pick<Seg, 's0' | 's1'>>) => {
    const st = state(id, seg.t0);
    const full: Seg = { s0: st.scale, s1: st.scale, ...seg };
    c.actors[id].segs.push(full);
    c.actors[id].segs.sort((a, b) => a.t0 - b.t0);
    return full;
  };
  const propSegAt = (key: string, t: number) => {
    let s = c.props[key][0];
    for (const x of c.props[key]) if (x.t0 <= t) s = x;
    return s;
  };
  const setProp = (key: string, seg: PropSeg) => {
    const list = c.props[key];
    for (const s of list) if (s.t1 > seg.t0) s.t1 = seg.t0;
    list.push(seg);
    list.sort((a, b) => a.t0 - b.t0);
  };
  const posOf = (target: string, t: number): P | undefined => {
    if (c.actors[target]) return actorPoint(c, w, target, t, 'head');
    if (c.props[target]) {
      const s = propState(c, w, target, t);
      return s.visible ? { x: s.x, y: s.y } : undefined;
    }
    const ax = anchorX(target);
    return ax === undefined ? undefined : { x: ax, y: floor - 120 };
  };
  const others = (id: string, t: number) => w.actors.filter((a) => a.id !== id && state(a.id, t).present).map((a) => state(a.id, t).x);
  /** distance two characters need so neither covers the other: both half-widths plus breathing room */
  const gapBetween = (a: string, b: string, t: number) => Math.min(460, halfWidth(design(a), state(a, t).scale) + halfWidth(design(b), state(b, t).scale) + 40);
  // rigged rooms: actors in different depth lanes can stand much closer (one is further back), so only half the gap
  const laneOf = (aid: string) => laneY(w, w.actors.findIndex((x) => x.id === aid));
  const gapTo = (id: string, t: number) =>
    Math.max(0, ...w.actors.filter((o) => o.id !== id).map((o) => Math.max(MIN_GAP, gapBetween(id, o.id, t)) * (laneOf(o.id) !== laneOf(id) ? 0.5 : 1)));

  /** nudge a stopping point so it never lands on top of another character */
  const freeX = (id: string, x: number, t: number, prefer: number): number => {
    let out = clampX(x);
    for (let pass = 0; pass < 3; pass++) {
      const gap = gapTo(id, t);
      const clash = others(id, t).find((ox) => Math.abs(ox - out) < gap);
      if (clash === undefined) break;
      const dir = Math.sign(out - clash) || prefer || 1;
      let cand = clash + dir * gap;
      if (cand < 90 || cand > 1190) cand = clash - dir * gap;
      out = clampX(cand);
    }
    return out;
  };

  const gravityAt = (t: number) => zeroG(c, t) > 0.3;
  const steps = (t: number, dur: number, mode: 'walk' | 'run' | 'sneak') => {
    const every = mode === 'run' ? 0.17 : mode === 'sneak' ? 0.42 : 0.3;
    for (let s = t + every / 2; s < t + dur; s += every) if (!gravityAt(s)) c.sfx.push({ t: s, kind: 'step', gain: mode === 'sneak' ? 0.25 : mode === 'run' ? 0.55 : 0.4 });
  };
  const getUp = (id: string, t: number): number => {
    const st = state(id, t);
    if (!st.lying) return t;
    push(id, { t0: t, t1: t + 0.5, kind: 'getup', x0: st.x, x1: st.x, facing: st.facing });
    return t + 0.5;
  };
  /** move to (near) x; returns arrival time */
  const moveTo = (id: string, t: number, x: number, mode: 'walk' | 'run' | 'sneak' = 'walk', tolerance = 30): number => {
    t = getUp(id, t);
    const st = state(id, t);
    if (Math.abs(x - st.x) <= tolerance) return t;
    const speed = mode === 'walk' && Math.abs(x - st.x) > 450 ? SPEED.run : SPEED[mode];
    const m = mode === 'walk' && speed === SPEED.run ? 'run' : mode;
    let to = x;
    const dur0 = Math.abs(to - st.x) / speed + 0.12;
    to = freeX(id, to, t + dur0, Math.sign(st.x - to));
    if (Math.abs(to - x) > 40) {
      // someone's standing in the spot: if they're idle, they shuffle out of the way
      const blocker = w.actors.find((o) => o.id !== id && state(o.id, t + dur0).present && Math.abs(state(o.id, t + dur0).x - x) < gapTo(id, t + dur0));
      const free = blocker && !c.actors[blocker.id].segs.some((sg) => sg.t1 > t && sg.t0 < t + dur0 + 0.8);
      if (blocker && free) {
        const bx = state(blocker.id, t).x;
        const dir = Math.sign(bx - x) || 1;
        let nx = x + dir * gapTo(id, t + dur0);
        if (nx < 90 || nx > 1190) nx = x - dir * gapTo(id, t + dur0);
        const ts = t + Math.max(0, dur0 - 0.7);
        push(blocker.id, { t0: ts, t1: ts + 0.6, kind: 'move', mode: 'walk', x0: bx, x1: clampX(nx), facing: (nx > bx ? 1 : -1) as 1 | -1 });
        to = x;
      }
    }
    const dur = Math.abs(to - st.x) / speed + 0.12;
    if (Math.abs(to - st.x) < 5) return t;
    // passing an idle character on the way: hop over them
    // rigged rooms have depth lanes: people pass in front of / behind each other instead of hopping over
    const inWay = design(id).style === 'rig' ? undefined : w.actors.find((o) => o.id !== id && state(o.id, t + dur / 2).present && !c.actors[o.id].segs.some((sg) => sg.t0 < t + dur && sg.t1 > t) && Math.min(st.x, to) + 40 < state(o.id, t).x && state(o.id, t).x < Math.max(st.x, to) - 40);
    // clear the other character's whole height (head top), not a fixed amount
    const hopH = inWay ? floor - actorPoint(c, w, inWay.id, t, 'head').y + skeleton(design(inWay.id), actorPose(c, w, inWay.id, t)).headH * 0.5 * state(inWay.id, t).scale + 30 : undefined;
    push(id, { t0: t, t1: t + dur, kind: 'move', mode: m, x0: st.x, x1: to, facing: to > st.x ? 1 : -1, hopX: inWay ? state(inWay.id, t).x : undefined, hopH });
    if (inWay) c.sfx.push({ t: t + dur / 2 - 0.2, kind: 'boing', gain: 0.5 });
    steps(t, dur, m);
    if (m === 'run') c.sfx.push({ t, kind: 'whoosh', gain: 0.35 });
    return t + dur;
  };
  /** push everything an actor does at/after `from` later by `delta` (they got interrupted) */
  const delayActor = (id: string, from: number, delta: number) => {
    for (const sg of c.actors[id].segs) if (sg.t0 >= from) {
      sg.t0 += delta;
      sg.t1 += delta;
    }
    for (const segs of Object.values(c.props)) for (const ps of segs) if (ps.by === id && ps.t0 >= from) {
      ps.t0 += delta;
      if (Number.isFinite(ps.t1)) ps.t1 += delta;
    }
    for (const list of Object.values(c.props)) {
      list.sort((a, b) => a.t0 - b.t0);
      for (let i = 0; i < list.length - 1; i++) list[i].t1 = Math.min(list[i].t1 === Infinity ? list[i + 1].t0 : list[i].t1, list[i + 1].t0);
    }
  };
  /** a hit interrupts whatever the target is doing; their later actions slide back */
  const hit = (id: string, t: number, reaction: Reaction, fromX: number) => {
    const a = c.actors[id];
    const cover = a.segs.find((s) => s.t0 <= t && s.t1 > t);
    if (cover?.kind === 'react' || cover?.kind === 'teleport') {
      a.hits.push(t);
      return;
    }
    const dur = REACT_DUR[reaction];
    if (cover) {
      const x = segX(cover, t);
      cover.t1 = t;
      cover.x1 = x;
    }
    delayActor(id, t, dur);
    const st = state(id, t);
    const away = Math.sign(st.x - fromX) || 1;
    const landing = reaction === 'recoil' ? freeX(id, st.x + away * 70, t + dur, away) : st.x;
    push(id, { t0: t, t1: t + dur, kind: 'react', reaction, x0: st.x, x1: landing, facing: (fromX > st.x ? 1 : -1) as 1 | -1, lyingAfter: reaction === 'faint' });
    a.emotions.push({ t, e: 'wide' });
  };
  /** drop whatever the actor holds at t: it falls (or floats) at the hand */
  const drop = (id: string, t: number) => {
    const key = heldBy(c, id, t);
    if (!key) return;
    const h = actorPoint(c, w, id, t, 'hand');
    const size = w.props.find((p) => p.key === key)!.size;
    if (gravityAt(t)) setProp(key, { t0: t, t1: Infinity, kind: 'rest', supported: false, x0: h.x, y0: h.y, x1: h.x, y1: h.y, by: id });
    else {
      setProp(key, { t0: t, t1: t + 0.5, kind: 'fall', x0: h.x, y0: h.y, x1: h.x + 20, y1: restY(floor, size), by: id });
      setProp(key, { t0: t + 0.5, t1: Infinity, kind: 'rest', supported: true, x0: h.x + 20, y0: restY(floor, size), x1: 0, y1: 0, by: id });
    }
  };
  const pickup = (id: string, t: number, key: string): number | undefined => {
    const ps = propState(c, w, key, t);
    if (!ps.visible) return undefined;
    if (heldBy(c, id, t) === key) return t;
    const st0 = state(id, t);
    const side = Math.sign(st0.x - ps.x) || 1;
    t = moveTo(id, t, ps.x + side * 60, 'walk', 25);
    // can't reach from where we ended up: go around to the other side
    if (Math.abs(state(id, t).x - ps.x) > 130) t = moveTo(id, t, ps.x - side * 60, 'walk', 25);
    if (Math.abs(state(id, t).x - propState(c, w, key, t).x) > 140) {
      c.notes.push(`${id} couldn't reach ${key}`);
      push(id, { t0: t, t1: t + 0.8, kind: 'react', reaction: 'shrug', x0: state(id, t).x, x1: state(id, t).x, facing: state(id, t).facing });
      return undefined;
    }
    const at = propState(c, w, key, t + 0.35);
    if (!at.visible) {
      c.notes.push(`${id} reached for ${key} but it was gone`);
      push(id, { t0: t, t1: t + 0.8, kind: 'react', reaction: 'shrug', x0: state(id, t).x, x1: state(id, t).x, facing: state(id, t).facing });
      return undefined;
    }
    const s = state(id, t);
    push(id, { t0: t, t1: t + 0.6, kind: 'pickup', x0: s.x, x1: s.x, facing: (at.x >= s.x ? 1 : -1) as 1 | -1 });
    const grab = t + 0.35;
    drop(id, grab - 0.01);
    // if someone else is holding it, it's stolen: the prop track now says it's ours
    const holder = propSegAt(key, grab);
    if (holder.kind === 'held' && holder.actor && holder.actor !== id) c.actors[holder.actor].hits.push(grab);
    setProp(key, { t0: grab, t1: Infinity, kind: 'held', actor: id, x0: 0, y0: 0, x1: 0, y1: 0, by: id });
    c.sfx.push({ t: grab, kind: 'pop', gain: 0.6 });
    return t + 0.6;
  };
  /** where to send a zapped prop: somewhere else in the room (keep-away), never where it is */
  const elsewhere = (from: number, salt: number): { x: number; y: number; supported: boolean } => {
    const spots = [...consoles.map((k) => ({ x: anchorX(k)! + 30, y: floor - 230, supported: true })), { x: 160, y: floor - 60, supported: true }, { x: 1120, y: floor - 60, supported: true }, { x: anchorX('center')!, y: floor - 60, supported: true }];
    const far = spots.filter((p) => Math.abs(p.x - from) > 250);
    return (far.length ? far : spots)[salt % (far.length || spots.length)];
  };
  /** the airlock opens: loose props get sucked out; people near it either hang on, or (late in the scene) fly out */
  const airlock = (t: number, causer?: string) => {
    const dx = w.set.doorX;
    for (const p of w.props) {
      const seg = propSegAt(p.key, t);
      const ps = propState(c, w, p.key, t);
      if (!ps.visible || seg.kind === 'held' || Math.abs(ps.x - dx) > 560) continue;
      const at = t + 0.2 + Math.abs(ps.x - dx) / 1400;
      setProp(p.key, { t0: t + 0.2, t1: at, kind: 'fly', x0: ps.x, y0: ps.y, x1: dx, y1: floor - 150, by: '' });
      setProp(p.key, { t0: at, t1: Infinity, kind: 'gone', x0: 0, y0: 0, x1: 0, y1: 0, by: '' });
    }
    for (const a of w.actors) {
      const st = state(a.id, t);
      // whoever opened it is braced for it
      if (a.id === causer || !st.present || Math.abs(st.x - dx) > 320) continue;
      if (t > targetSeconds - 5) {
        // the payoff: out the airlock they go, along with whatever they were clutching
        const clutched = heldBy(c, a.id, t);
        if (clutched) {
          setProp(clutched, { t0: t + 0.15, t1: t + 1.3, kind: 'held', actor: a.id, x0: 0, y0: 0, x1: 0, y1: 0, by: '' });
          setProp(clutched, { t0: t + 1.3, t1: Infinity, kind: 'gone', x0: 0, y0: 0, x1: 0, y1: 0, by: '' });
        }
        const cover = c.actors[a.id].segs.find((sg) => sg.t0 <= t && sg.t1 > t);
        if (cover) {
          cover.x1 = segX(cover, t);
          cover.t1 = t;
        }
        c.actors[a.id].segs = c.actors[a.id].segs.filter((sg) => sg.t0 < t);
        push(a.id, { t0: t + 0.15, t1: t + 1.35, kind: 'sucked', x0: st.x, x1: dx, facing: (dx > st.x ? 1 : -1) as 1 | -1, goneAfter: true });
        c.fx.push({ t: t + 0.5, dur: 0.9, kind: 'text', x: dx, y: floor - 330, text: 'FWOOSH!', color: '#80ffdb' });
        c.shakes.push({ t: t + 0.4, dur: 0.6, amp: 12 });
      } else {
        // earlier on: dragged toward the door, clinging on
        hit(a.id, t + 0.15, 'cower', dx + (dx > st.x ? 400 : -400));
      }
    }
  };
  const startEffect = (t: number, effect: Effect, causer?: string) => {
    c.effects.push({ t, kind: effect });
    // effects triggered late are shorter, so they resolve before the scene ends
    const room = Math.max(1.6, targetSeconds - 0.6 - t);
    if (effect === 'alarm') c.sfx.push({ t, kind: 'alarm', dur: 4 });
    if (effect === 'door_open') {
      c.sfx.push({ t, kind: 'door' });
      c.sfx.push({ t: t + 0.2, kind: 'whoosh', gain: 0.9 });
      airlock(t, causer);
    }
    if (effect === 'gravity_off') {
      c.sfx.push({ t, kind: 'teleport', gain: 0.5 });
      const g = Math.min(GRAVITY_OFF_FOR, room);
      c.effects.push({ t: t + g, kind: 'gravity_on' });
      c.sfx.push({ t: t + g + 0.25, kind: 'thud' });
      c.shakes.push({ t: t + g + 0.25, dur: 0.4, amp: 10 });
    }
    if (effect === 'lights_off') {
      c.sfx.push({ t, kind: 'thud', gain: 0.5 });
      const l = Math.min(LIGHTS_OFF_FOR, room);
      c.effects.push({ t: t + l, kind: 'lights_on' });
      c.sfx.push({ t: t + l, kind: 'beep', gain: 0.6 });
    }
    c.effects.sort((a, b) => a.t - b.t);
  };
  let salt = 0;

  for (const b0 of sorted) {
    // an emote carrying a reaction is a reaction
    const b: Beat = b0.do === 'emote' && b0.reaction ? { ...b0, do: 'react' } : b0;
    if (b.t > targetSeconds + 1) {
      c.notes.push(`dropped beat at ${b.t}s (past the end)`);
      continue;
    }
    if (b.do === 'camera') {
      if (b.shot === 'shake') c.shakes.push({ t: b.t, dur: 0.5, amp: 12 });
      else {
        const recent = [...sorted].reverse().find((x) => x.t <= b.t && x.actor && c.actors[x.actor])?.actor;
        const focus = b.target && c.actors[b.target] ? b.target : b.actor && c.actors[b.actor] ? b.actor : recent;
        c.zooms.push({ t: b.t, zoom: b.shot === 'zoom_in' ? 1.35 : 1, actor: b.shot === 'zoom_in' ? focus : undefined });
      }
      continue;
    }
    const id = b.actor;
    if (!id || !c.actors[id]) {
      c.notes.push(`dropped ${b.do}: unknown actor ${id}`);
      continue;
    }
    const d = design(id);
    if (c.actors[id].segs.some((sg) => sg.goneAfter)) {
      c.notes.push(`dropped ${b.do} by ${id}: already out the airlock`);
      continue;
    }
    if (POWER_VERBS.includes(b.do) && !d.powers) {
      c.notes.push(`dropped ${b.do} by ${id}: no powers`);
      continue;
    }
    let t = Math.max(b.t, end(id));
    const st = state(id, t);
    const faceTo = (x: number): 1 | -1 => (x >= state(id, t).x ? 1 : -1);
    const nextTarget = () => sorted.find((x) => x.t > b.t && x.actor === id && x.target)?.target;

    switch (b.do) {
      case 'emote':
        if (b.emotion) c.actors[id].emotions.push({ t, e: b.emotion });
        break;
      case 'point': {
        const p = b.target ? posOf(b.target, t) : undefined;
        if (!p) {
          c.notes.push(`dropped point by ${id}: bad target ${b.target}`);
          break;
        }
        t = getUp(id, t);
        push(id, { t0: t, t1: t + 0.9, kind: 'point', x0: st.x, x1: st.x, facing: faceTo(p.x), aimX: p.x, aimY: p.y });
        c.actors[id].emotions.push({ t, e: 'wide' });
        break;
      }
      case 'enter': {
        // stop near where this actor is headed next, on the side it came in from
        const from = b.from ?? 'left';
        const entryX = from === 'left' ? -180 : from === 'right' ? 1460 : from === 'door' ? w.set.doorX : c.actors[id].start.x;
        const nt = nextTarget();
        const np = nt ? posOf(nt, t) : undefined;
        const side = Math.sign(entryX - (np?.x ?? 640)) || -1;
        // an explicit anchor wins (lets a scene stage an entrance followed by a long approach)
        const anchored = b.target && !c.actors[b.target] && !c.props[b.target] ? anchorX(b.target) : undefined;
        let dest = anchored ?? (np ? np.x + side * (c.actors[nt!] ? gapTo(id, t) : 90) : c.actors[id].start.x);
        dest = freeX(id, dest, t + 1, side);
        if (from === 'teleport') {
          push(id, { t0: t, t1: t + 0.5, kind: 'appear', x0: dest, x1: dest, facing: faceTo(640) });
          c.fx.push({ t, dur: 0.6, kind: 'poof', x: dest, y: floor - 180, color: d.palette.accent });
          c.sfx.push({ t, kind: 'teleport' });
        } else if (from === 'door') {
          push(id, { t0: t, t1: t + 0.4, kind: 'appear', x0: entryX, x1: entryX, facing: dest > entryX ? 1 : -1 });
          c.effects.push({ t, kind: 'door_open' });
          c.sfx.push({ t, kind: 'door' });
          c.actors[id].start.x = entryX;
          moveTo(id, t + 0.4, dest, 'walk', 10);
        } else {
          const dur = Math.abs(dest - entryX) / SPEED.run + 0.1;
          push(id, { t0: t, t1: t + dur, kind: 'move', mode: 'run', x0: entryX, x1: dest, facing: dest > entryX ? 1 : -1 });
          steps(t, dur, 'run');
        }
        break;
      }
      case 'walk':
      case 'run':
      case 'sneak': {
        const p = b.target ? posOf(b.target, t) : undefined;
        if (!p) {
          c.notes.push(`dropped ${b.do} by ${id}: bad target ${b.target}`);
          break;
        }
        const isActor = !!c.actors[b.target!];
        const gap = isActor ? gapTo(id, t) : c.props[b.target!] ? 60 : 0;
        const targetX = isActor ? state(b.target!, t).x : p.x;
        const dx = targetX - st.x;
        if (isActor && Math.abs(dx) <= gap + 25) {
          // already face to face: the move becomes a shove
          const dir = Math.sign(dx) || 1;
          push(id, { t0: t, t1: t + 0.3, kind: 'move', mode: 'run', x0: st.x, x1: st.x + dir * 45, facing: dir as 1 | -1 });
          push(id, { t0: t + 0.3, t1: t + 0.55, kind: 'move', mode: 'walk', x0: st.x + dir * 45, x1: st.x, facing: dir as 1 | -1 });
          hit(b.target!, t + 0.3, 'recoil', st.x);
          c.fx.push({ t: t + 0.3, dur: 0.6, kind: 'text', x: targetX, y: floor - 330, text: 'SHOVE!', color: '#ff006e' });
          c.sfx.push({ t: t + 0.3, kind: 'thud', gain: 0.7 });
          break;
        }
        let arrive = moveTo(id, t, Math.abs(dx) > gap ? targetX - Math.sign(dx) * gap : st.x, b.do, 10);
        // blocked on the near side of a prop or anchor: go around to the far side
        if (!isActor && Math.abs(state(id, arrive).x - targetX) > 130) arrive = moveTo(id, arrive, targetX + Math.sign(dx || 1) * Math.max(gap, 60), b.do, 10);
        if (Math.abs(state(id, arrive).x - targetX) > (isActor ? gap + 60 : 160)) c.notes.push(`${b.do} by ${id} to ${b.target} was blocked`);
        break;
      }
      case 'jump': {
        t = getUp(id, t);
        // a jump at something leaps toward it (up to 320 px)
        const jp = b.target ? posOf(b.target, t) : undefined;
        const from = state(id, t).x;
        let land = jp ? from + Math.max(-320, Math.min(320, jp.x - from - Math.sign(jp.x - from) * 60)) : from;
        land = freeX(id, land, t + 0.8, Math.sign(land - from));
        push(id, { t0: t, t1: t + 0.8, kind: 'jump', x0: from, x1: land, facing: land !== from ? ((land > from ? 1 : -1) as 1 | -1) : st.facing });
        c.sfx.push({ t: t + 0.1, kind: 'boing' });
        if (!gravityAt(t + 0.72)) c.sfx.push({ t: t + 0.72, kind: 'thud', gain: 0.4 });
        break;
      }
      case 'tug': {
        // both get a grip on the prop and see-saw; the winner yanks it free and the loser goes flying back
        const key = b.target && c.props[b.target] ? b.target : b.target && c.actors[b.target] ? heldBy(c, b.target, t) : undefined;
        // squeezed timelines can bring the tug forward past the moment the other one grabs the prop: wait for it
        const soon = key ? c.props[key].find((sg) => sg.kind === 'held' && sg.actor !== id && sg.t0 >= t && sg.t0 <= t + 2.5) : undefined;
        if (soon && propSegAt(key!, t).kind !== 'held') t = soon.t0 + 0.3;
        const holder = key ? propSegAt(key, t) : undefined;
        if (!key || holder?.kind !== 'held' || !holder.actor || holder.actor === id) {
          if (key && c.props[key]) pickup(id, t, key);
          else c.notes.push(`dropped tug by ${id}: nobody is holding ${b.target}`);
          break;
        }
        const other = holder.actor;
        // never stage the struggle at the frame edge: the holder backs into the room first
        if (state(other, t).x < 300 || state(other, t).x > 980) {
          const into = state(other, t).x < 640 ? 380 : 900;
          t = Math.max(t, moveTo(other, t, into, 'walk', 20));
        }
        const ox = state(other, t).x;
        const side = Math.sign(st.x - ox) || -1;
        t = moveTo(id, t, ox + side * 120 * state(id, t).scale, 'run', 20);
        const dur = 1.7;
        delayActor(other, t, dur + 0.1);
        const ax = state(id, t).x;
        push(id, { t0: t, t1: t + dur, kind: 'tug', x0: ax, x1: ax, facing: (ox > ax ? 1 : -1) as 1 | -1 });
        push(other, { t0: t, t1: t + dur, kind: 'tug', x0: ox, x1: ox, facing: (ax > ox ? 1 : -1) as 1 | -1 });
        setProp(key, { t0: t, t1: t + dur, kind: 'tug', actor: id, actor2: other, x0: 0, y0: 0, x1: 0, y1: 0, by: id });
        const winner = b.winner && (b.winner === id || b.winner === other) ? b.winner : resolveWinner(b.winner, id, other);
        const loser = winner === id ? other : id;
        setProp(key, { t0: t + dur, t1: Infinity, kind: 'held', actor: winner, x0: 0, y0: 0, x1: 0, y1: 0, by: winner });
        hit(loser, t + dur, b.reaction ?? 'recoil', state(winner, t + dur).x);
        // the yank flings the loser well clear, not a polite step back
        const fling = c.actors[loser].segs.find((sg) => sg.kind === 'react' && Math.abs(sg.t0 - (t + dur)) < 0.05);
        if (fling) {
          const away = Math.sign(fling.x0 - state(winner, t + dur).x) || 1;
          fling.x1 = Math.max(220, Math.min(1060, fling.x0 + away * 300));
          fling.t1 = Math.max(fling.t1, fling.t0 + 0.9);
        }
        c.sfx.push({ t: t + 0.2, kind: 'whoosh', gain: 0.4 }, { t: t + dur, kind: 'pop', gain: 0.8 }, { t: t + dur + 0.3, kind: 'thud', gain: 0.7 });
        c.shakes.push({ t: t + dur, dur: 0.3, amp: 5 });
        break;
      }
      case 'pickup': {
        if (!b.target || !c.props[b.target]) {
          c.notes.push(`dropped pickup by ${id}: no such prop ${b.target}`);
          break;
        }
        if (pickup(id, t, b.target) === undefined && !c.notes.some((n) => n.includes(`${id} reached for ${b.target}`))) c.notes.push(`dropped pickup by ${id}: ${b.target} not available`);
        break;
      }
      case 'throw': {
        let key = st.holding;
        if (!key) {
          // throwing without holding anything: grab the nearest free prop first
          const free = w.props.map((p) => ({ key: p.key, s: propState(c, w, p.key, t), seg: propSegAt(p.key, t) })).filter((x) => x.s.visible && x.seg.kind !== 'held' && x.key !== b.target);
          const nearest = free.sort((a, z) => Math.abs(a.s.x - st.x) - Math.abs(z.s.x - st.x))[0];
          if (!nearest) {
            c.notes.push(`dropped throw by ${id}: nothing to throw`);
            break;
          }
          const ready = pickup(id, t, nearest.key);
          if (ready === undefined) break;
          t = ready;
          key = nearest.key;
        }
        const target = b.target ?? '';
        const tp = posOf(target, t + 0.5);
        if (!tp) {
          c.notes.push(`throw by ${id}: bad target ${target}`);
          break;
        }
        const s2 = state(id, t);
        push(id, { t0: t, t1: t + 0.55, kind: 'throw', x0: s2.x, x1: s2.x, facing: (tp.x >= s2.x ? 1 : -1) as 1 | -1 });
        const release = t + 0.32;
        const from = actorPoint(c, w, id, release, 'hand');
        const flight = Math.hypot(tp.x - from.x, tp.y - from.y) / 1500 + 0.1;
        const arrive = release + flight;
        const dest = posOf(target, arrive) ?? tp;
        setProp(key, { t0: release, t1: arrive, kind: 'fly', x0: from.x, y0: from.y, x1: dest.x, y1: dest.y, by: id });
        const size = w.props.find((p) => p.key === key)!.size;
        const bounceX = clampX(dest.x + 50 * Math.sign(dest.x - from.x));
        if (gravityAt(arrive)) {
          // weightless: it caroms off and keeps drifting (x1/y1 carry the bounce velocity)
          setProp(key, { t0: arrive, t1: Infinity, kind: 'rest', supported: false, x0: dest.x, y0: dest.y, x1: -Math.sign(dest.x - from.x) * 320, y1: -170, by: id });
        } else {
          setProp(key, { t0: arrive, t1: arrive + 0.8, kind: 'fall', x0: dest.x, y0: dest.y, x1: bounceX, y1: restY(floor, size), by: id });
          setProp(key, { t0: arrive + 0.8, t1: Infinity, kind: 'rest', supported: true, x0: bounceX, y0: restY(floor, size), x1: 0, y1: 0, by: id });
        }
        c.sfx.push({ t: release, kind: 'whoosh', gain: 0.7 });
        if (c.actors[target]) {
          hit(target, arrive, 'recoil', from.x);
          c.fx.push({ t: arrive, dur: 0.7, kind: 'text', x: dest.x, y: dest.y - 70, text: 'BONK!', color: '#ffbe0b' });
          c.sfx.push({ t: arrive, kind: 'thud' });
          c.shakes.push({ t: arrive, dur: 0.35, amp: 9 });
        } else {
          c.fx.push({ t: arrive, dur: 0.5, kind: 'sparks', x: dest.x, y: dest.y, color: '#ffbe0b' });
          c.sfx.push({ t: arrive, kind: 'thud', gain: 0.6 });
          // hitting a prop knocks it loose
          if (c.props[target] && propSegAt(target, arrive).kind !== 'held') {
            const ts = propState(c, w, target, arrive);
            const tsz = w.props.find((p) => p.key === target)!.size;
            const kx = clampX(ts.x + 90 * Math.sign(ts.x - from.x));
            if (!gravityAt(arrive)) {
              setProp(target, { t0: arrive, t1: arrive + 0.7, kind: 'fall', x0: ts.x, y0: ts.y, x1: kx, y1: restY(floor, tsz), by: id });
              setProp(target, { t0: arrive + 0.7, t1: Infinity, kind: 'rest', supported: true, x0: kx, y0: restY(floor, tsz), x1: 0, y1: 0, by: id });
            }
          }
        }
        break;
      }
      case 'press': {
        const tgt = b.target;
        const effect = b.effect ?? 'alarm';
        if (tgt && c.props[tgt]) {
          // pressing a prop (a lever, a button): walk to it and use it
          const ps = propState(c, w, tgt, t);
          if (!ps.visible) {
            c.notes.push(`dropped press by ${id}: ${tgt} is gone`);
            break;
          }
          t = moveTo(id, t, ps.x - 70 * (Math.sign(ps.x - st.x) || 1), 'walk', 20);
          const s2 = state(id, t);
          push(id, { t0: t, t1: t + 0.6, kind: 'press', x0: s2.x, x1: s2.x, facing: (ps.x >= s2.x ? 1 : -1) as 1 | -1 });
          // the prop reacts to the poke (only when it's sitting somewhere, not mid-air or in a hand)
          const cur = propSegAt(tgt, t + 0.3);
          if (cur.kind === 'rest' && cur.supported) setProp(tgt, { ...cur, t0: t + 0.3, t1: Infinity, pressed: true, by: id });
          c.fx.push({ t: t + 0.35, dur: 0.4, kind: 'sparks', x: ps.x, y: ps.y, color: '#80ffdb' });
          c.sfx.push({ t: t + 0.3, kind: 'beep' });
          startEffect(t + 0.4, effect, id);
          break;
        }
        const anchor = tgt && consoles.includes(tgt) ? tgt : consoles.slice().sort((a, z) => Math.abs(anchorX(a)! - st.x) - Math.abs(anchorX(z)! - st.x))[0];
        if (!anchor) {
          c.notes.push(`dropped press by ${id}: no console`);
          break;
        }
        if (tgt && tgt !== anchor) c.notes.push(`press by ${id}: "${tgt}" isn't pressable, used ${anchor}`);
        const ax = anchorX(anchor)!;
        const side = Math.sign(st.x - ax) || -1;
        t = moveTo(id, t, ax + side * 75, 'walk', 20);
        const s2 = state(id, t);
        push(id, { t0: t, t1: t + 0.6, kind: 'press', x0: s2.x, x1: s2.x, facing: (ax >= s2.x ? 1 : -1) as 1 | -1 });
        c.sfx.push({ t: t + 0.3, kind: 'beep' });
        startEffect(t + 0.4, effect, id);
        break;
      }
      case 'zap': {
        const target = b.target ?? '';
        const tp = posOf(target, t + 0.6);
        if (!tp) {
          c.notes.push(`dropped zap by ${id}: bad target ${target}`);
          break;
        }
        t = getUp(id, t);
        push(id, { t0: t, t1: t + 0.9, kind: 'zap', x0: st.x, x1: st.x, facing: faceTo(tp.x) });
        c.sfx.push({ t, kind: 'charge' });
        const fire = t + 0.42;
        const hand = actorPoint(c, w, id, fire, 'hand');
        // arc the beam over anyone standing between caster and target, so it never reads as hitting them
        const between = w.actors.some((a) => a.id !== id && a.id !== target && Math.min(hand.x, tp.x) < state(a.id, fire).x && state(a.id, fire).x < Math.max(hand.x, tp.x));
        c.fx.push({ t: fire, dur: 0.38, kind: 'beam', x: hand.x, y: hand.y, x2: tp.x, y2: tp.y, color: d.palette.accent, arc: between });
        c.sfx.push({ t: fire, kind: 'zap' });
        c.shakes.push({ t: fire, dur: 0.4, amp: 7 });
        if (b.effect) startEffect(fire + 0.2, b.effect, id);
        if (c.actors[target]) hit(target, fire + 0.05, 'shock', hand.x);
        else if (c.props[target]) {
          const holder = propSegAt(target, fire);
          if (holder.kind === 'held' && holder.actor) hit(holder.actor, fire + 0.05, 'shock', hand.x);
          const at = fire + 0.35;
          const ps = propState(c, w, target, fire);
          c.fx.push({ t: at, dur: 0.6, kind: 'poof', x: ps.x, y: ps.y, color: d.palette.accent });
          c.sfx.push({ t: at, kind: 'pop' });
          if (at > targetSeconds - 3) {
            // the finale is allowed to destroy things
            setProp(target, { t0: at, t1: Infinity, kind: 'gone', x0: 0, y0: 0, x1: 0, y1: 0, by: id });
            c.fx.push({ t: at, dur: 0.7, kind: 'text', x: ps.x, y: ps.y - 60, text: 'POOF!', color: d.palette.accent });
          } else {
            // keep-away: the prop blinks to somewhere else in the room
            const to = elsewhere(ps.x, salt++);
            const psz = propState(c, w, target, at).size;
            const onConsole = to.y < floor - 120;
            const y = restY(onConsole ? floor - 170 : floor, psz);
            setProp(target, { t0: at, t1: Infinity, kind: 'rest', supported: true, x0: to.x, y0: y, x1: 0, y1: 0, by: id });
            c.fx.push({ t: at, dur: 0.6, kind: 'poof', x: to.x, y: to.y, color: d.palette.accent });
            c.fx.push({ t: at, dur: 0.7, kind: 'text', x: ps.x, y: ps.y - 60, text: 'BLINK!', color: d.palette.accent });
          }
        } else c.fx.push({ t: fire + 0.3, dur: 0.5, kind: 'sparks', x: tp.x, y: tp.y, color: d.palette.accent });
        break;
      }
      case 'teleport': {
        t = getUp(id, t);
        const p = b.target ? posOf(b.target, t) : undefined;
        let to: number;
        if (p) {
          // land beside the target, on whichever side is farther from where we are (and free)
          const off = c.actors[b.target!] ? gapTo(id, t) : 110;
          const cands = [p.x - off, p.x + off].map((x) => freeX(id, x, t + 0.7, Math.sign(x - p.x))).filter((x) => Math.abs(x - st.x) >= 120);
          to = cands.sort((a, z) => Math.abs(z - st.x) - Math.abs(a - st.x))[0] ?? freeX(id, 1280 - st.x, t + 0.7, 1);
        } else to = freeX(id, 1280 - st.x, t + 0.7, Math.sign(640 - st.x));
        // never "teleport" onto the spot you're already on
        if (Math.abs(to - st.x) < 120) to = freeX(id, st.x < 640 ? st.x + 520 : st.x - 520, t + 0.7, st.x < 640 ? 1 : -1);
        push(id, { t0: t, t1: t + 0.7, kind: 'teleport', x0: st.x, x1: to, facing: faceTo(640) });
        c.fx.push({ t, dur: 0.5, kind: 'poof', x: st.x, y: floor - 180, color: d.palette.accent });
        c.fx.push({ t: t + 0.35, dur: 0.5, kind: 'poof', x: to, y: floor - 180, color: d.palette.accent });
        c.sfx.push({ t, kind: 'teleport' });
        break;
      }
      case 'grow':
      case 'shrink': {
        const factor = b.do === 'grow' ? 1.45 : 0.55;
        const tgt = b.target;
        if (tgt && c.props[tgt]) {
          if (!propState(c, w, tgt, t).visible) {
            c.notes.push(`dropped ${b.do} by ${id}: ${tgt} is gone`);
            break;
          }
          const pp = propState(c, w, tgt, t + 0.42);
          push(id, { t0: t, t1: t + 0.9, kind: 'zap', x0: st.x, x1: st.x, facing: faceTo(pp.x) });
          const hand = actorPoint(c, w, id, t + 0.42, 'hand');
          c.fx.push({ t: t + 0.42, dur: 0.38, kind: 'beam', x: hand.x, y: hand.y, x2: pp.x, y2: pp.y, color: d.palette.accent });
          const list = (c.propScale[tgt] ??= []);
          const cur = list.length ? list[list.length - 1].s : 1;
          const next = Math.max(0.25, Math.min(3.5, cur * (b.do === 'grow' ? 2 : 0.45)));
          list.push({ t: t + 0.6, s: next });
          c.fx.push({ t: t + 0.6, dur: 0.6, kind: 'poof', x: pp.x, y: pp.y, color: d.palette.accent });
          c.fx.push({ t: t + 0.6, dur: 0.7, kind: 'text', x: pp.x, y: pp.y - 80, text: b.do === 'grow' ? 'FWOOMP!' : 'SHLINK!', color: d.palette.accent });
          c.sfx.push({ t: t + 0.6, kind: 'boing', gain: 0.9 });
          // too big to hold: the holder drops it
          const holder = propSegAt(tgt, t + 0.6);
          if (holder.kind === 'held' && holder.actor && next > 1.9) {
            drop(holder.actor, t + 0.9);
            hit(holder.actor, t + 0.9, 'recoil', pp.x);
          }
          break;
        }
        const who = tgt && c.actors[tgt] ? tgt : id;
        if (who !== id) {
          // resizing someone else is a visible spell: beam, poof, sound
          push(id, { t0: t, t1: t + 0.9, kind: 'zap', x0: st.x, x1: st.x, facing: faceTo(state(who, t).x) });
          c.sfx.push({ t, kind: 'charge' });
          const hand = actorPoint(c, w, id, t + 0.42, 'hand');
          const head = actorPoint(c, w, who, t + 0.42, 'head');
          c.fx.push({ t: t + 0.42, dur: 0.38, kind: 'beam', x: hand.x, y: hand.y, x2: head.x, y2: head.y, color: d.palette.accent });
          c.fx.push({ t: t + 0.6, dur: 0.6, kind: 'poof', x: head.x, y: head.y + 60, color: d.palette.accent });
          c.fx.push({ t: t + 0.6, dur: 0.7, kind: 'text', x: head.x, y: head.y - 90, text: b.do === 'grow' ? 'FWOOMP!' : 'SHLINK!', color: d.palette.accent });
          c.sfx.push({ t: t + 0.42, kind: 'zap' });
          t += 0.42;
        }
        const ws = state(who, t);
        const base = baseScale(design(who));
        const s1 = Math.max(base * 0.45, Math.min(base * 1.6, ws.scale * factor));
        if (who !== id) delayActor(who, t, 0.6);
        push(who, { t0: t, t1: t + 0.6, kind: 'resize', x0: ws.x, x1: ws.x, facing: ws.facing, s0: ws.scale, s1 });
        c.sfx.push({ t, kind: 'boing', gain: 0.8 });
        if (b.do === 'grow') c.shakes.push({ t: t + 0.4, dur: 0.4, amp: 10 });
        break;
      }
      case 'react': {
        const r = b.reaction ?? 'shrug';
        const recent = c.actors[id].segs.filter((sg) => sg.kind === 'react' && sg.t1 >= b.t - 0.6 && sg.t0 <= b.t + 1.2).pop();
        if (recent && (recent.reaction === r || (['shock', 'recoil'].includes(r) && ['shock', 'recoil'].includes(recent.reaction!)))) {
          c.notes.push(`merged duplicate ${r} by ${id}`);
          break;
        }
        if (st.lying && r !== 'faint') t = getUp(id, t);
        const x = state(id, t).x;
        push(id, { t0: t, t1: t + REACT_DUR[r], kind: 'react', reaction: r, x0: x, x1: x, facing: state(id, t).facing, lyingAfter: r === 'faint' });
        if (r === 'faint') drop(id, t + 0.4);
        if (r === 'faint' && !gravityAt(t + 0.9)) c.sfx.push({ t: t + 0.9, kind: 'thud', gain: 0.8 });
        if (r === 'spin') c.sfx.push({ t, kind: 'whoosh', gain: 0.6 });
        if (r === 'cheer') c.sfx.push({ t, kind: 'boing', gain: 0.4 });
        break;
      }
    }
  }

  // a zoom-in that nobody releases pulls back out after 2.5 s
  c.zooms.sort((a, b) => a.t - b.t);
  for (const z of [...c.zooms]) {
    if (z.zoom <= 1) continue;
    const next = c.zooms.find((x) => x.t > z.t);
    if (!next || next.t - z.t > 2.5) c.zooms.push({ t: z.t + 2.5, zoom: 1 });
  }
  c.zooms.sort((a, b) => a.t - b.t);

  const last = Math.max(
    ...c.effects.filter((e) => e.kind === 'gravity_on' || e.kind === 'lights_on').map((e) => e.t + 0.7),
    ...Object.values(c.actors).flatMap((a) => a.segs.map((s) => s.t1)),
    ...Object.values(c.props).flatMap((ps) => ps.map((p) => (Number.isFinite(p.t1) ? p.t1 : p.t0))),
    ...c.fx.map((f) => f.t + f.dur),
    0,
  );
  c.duration = Math.min(targetSeconds + 3, Math.max(targetSeconds, last + 0.8));
  return c;
}

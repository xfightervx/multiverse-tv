/**
 * Acting for rigged figures. Turns "what the choreography says this actor is doing" into a full RigPose:
 *  1. locomotion with planted feet (footprints derived from distance travelled, legs solved by IK, so feet
 *     never skate and the hips bob naturally when the stride opens),
 *  2. a keyframed clip per action (anticipation → action → follow-through),
 *  3. an acting layer that never stops: breathing, weight shifts, look-at, saccades, blinks, idle business,
 *     "takes" when the other character does something, flinches when hit, hair that lags behind motion.
 * Pure function of time: every frame is recomputed from the compiled scene.
 */
import type { Emotion } from '../director/types';
import type { HandShape } from '../assets/sprites';
import type { FaceShape } from '../assets/sprites';
import type { MouthParams } from '../engine/lipsync/types';
import { hipHeightFor, restPose, type FootTarget, type RigBuild, type RigPose } from './skeleton';
import type { HandPose, MouthShape } from './artist';

/** Minimal view of the choreography this module needs (kept structural to avoid an import cycle). */
export interface ActSeg {
  t0: number;
  t1: number;
  kind: string;
  x0: number;
  x1: number;
  mode?: 'walk' | 'run' | 'sneak';
  reaction?: string;
  lyingAfter?: boolean;
  aimX?: number;
  aimY?: number;
}
export interface ActEvent {
  t: number;
  /** how big a reaction it deserves, 0..1 */
  size: number;
  x: number;
}
export interface ActContext {
  t: number;
  seg?: ActSeg;
  prev?: ActSeg;
  next?: ActSeg;
  /** stage x of this actor at t, and a little earlier (for secondary motion) */
  x: number;
  xPast: [number, number];
  facing: 1 | -1;
  scale: number;
  /** feet y on stage (floor) and current pose y (after jumps / zero-g) */
  floorY: number;
  holding: boolean;
  phase: number;
  emotion: Emotion;
  face?: FaceShape;
  mouth: MouthParams;
  hands: { F?: HandShape; B?: HandShape };
  /** nearest other actor: stage x, head y */
  other?: { x: number; y: number };
  /** things the others did that this actor should react to */
  events: ActEvent[];
  hits: number[];
  zeroG: number;
  /** times this actor got zapped (electrocution spasm) */
  zapped: number[];
  /** scene length: the last second is the button (a look to camera) */
  end?: number;
  /** speaking right now: voice loudness 0..1 and seconds into the line */
  talk?: { level: number; speaking: boolean; since: number };
  /** someone else is speaking */
  listening?: boolean;
  /** stage y of the actor's feet before zero-g lift (for aim maths) */
  y: number;
  /** timing style: smooth (eased everything), snappy (pose-to-pose: fast snaps, long holds), loose (overlapping action) */
  motion?: 'smooth' | 'snappy' | 'loose';
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => x * x * (3 - 2 * x);
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** keyframed scalar: [[u, value], ...] sampled with smoothstep between keys */
function keys(u: number, k: [number, number][]): number {
  if (u <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (u <= k[i][0]) {
      const [u0, v0] = k[i - 1];
      const [u1, v1] = k[i];
      return lerp(v0, v1, ease((u - u0) / Math.max(1e-6, u1 - u0)));
    }
  }
  return k[k.length - 1][1];
}

const HAND_MAP: Record<HandShape, HandPose> = { open: 'relaxed', fist: 'fist', point: 'point', grab: 'grab', spread: 'spread' };

export interface Performance extends RigPose {
  handF: HandPose;
  handB: HandPose;
  /** 0..1 weightlessness (loose bits like hats drift) */
  float?: number;
  /** nose rotation in the picture plane, degrees (levers with head pitch, swings on fast moves) */
  nose?: number;
  /** hand view override (palm up for shrugs) */
  palmF?: boolean;
  palmB?: boolean;
  mouthShape: MouthShape;
}

// ---------------------------------------------------------------- locomotion

interface Gait {
  stride: number;
  stance: number;
  lift: number;
  bend: number;
  lean: number;
}
const gaitFor = (b: RigBuild, mode: 'walk' | 'run' | 'sneak'): Gait => {
  const L = b.thigh + b.shin;
  return mode === 'run'
    ? { stride: 0.55 * L, stance: 0.38, lift: 0.34 * L, bend: 0.95, lean: 13 }
    : mode === 'sneak'
      ? { stride: 0.34 * L, stance: 0.72, lift: 0.2 * L, bend: 0.84, lean: 20 }
      : { stride: 0.44 * L, stance: 0.6, lift: 0.1 * L, bend: 0.975, lean: 5 };
};

/** foot target while walking: planted during stance (moves back as the body passes), arcs forward in swing */
function footCycle(distL: number, g: Gait, offset: number): FootTarget & { swing: number; rel: number } {
  const S = g.stride;
  const cyc = distL / (2 * S) + offset;
  const n = Math.floor(cyc);
  const qph = cyc - n;
  const plant = (n - offset) * 2 * S + g.stance * S;
  if (qph < g.stance) {
    const k = qph / g.stance;
    // heel peels off at the end of stance
    const peel = clamp01((k - 0.72) / 0.28);
    return { x: plant - distL, y: -peel * 7, a: -peel * 22, swing: 0, rel: k };
  }
  const s = (qph - g.stance) / (1 - g.stance);
  // the foot leaves from behind, the heel kicks up early, then the leg reaches forward to land
  const x = lerp(plant, plant + 2 * S, Math.pow(ease(s), 1.35)) - distL;
  const kick = Math.sin(Math.pow(s, 0.75) * Math.PI);
  return { x, y: -kick * g.lift, a: lerp(-25, 10, s) * Math.sin(s * Math.PI) + (s > 0.8 ? 8 * (1 - s) : 0), swing: s, rel: s };
}

const STAND_F = 17;
const STAND_B = -19;

function performRaw(b: RigBuild, cx: ActContext): Performance {
  const L = b.thigh + b.shin;
  const p: Performance = { ...restPose(b), handF: 'relaxed', handB: 'relaxed', mouthShape: 'rest' };
  const { t, seg } = cx;
  const lin = seg ? clamp01((t - seg.t0) / Math.max(0.001, seg.t1 - seg.t0)) : 0;
  // snappy timing: the same keys, but the clock rushes through transitions and lingers on the poses
  const u = cx.motion === 'snappy' && seg && seg.kind !== 'move' ? ease(ease(lin)) : lin;
  const ph = cx.phase;

  // ---- standing base: weight shifts slowly from foot to foot
  const shift = Math.sin(t * 0.55 + ph) * 3 + Math.sin(t * 1.3 + ph * 2) * 1;
  p.footF = { x: STAND_F, y: 0, a: 0 };
  // contrapposto: weight sits over the front foot, the back heel lifts and that knee relaxes
  const hold = (t * 0.28 + ph * 0.17) % 1;
  const relax = ease(clamp01(hold < 0.5 ? hold / 0.08 : (1 - hold) / 0.08));
  p.footB = { x: STAND_B + 10 * relax, y: -9 * relax, a: -22 * relax };
  p.hipX = shift * 0.4 + 6 + 6 * relax;
  p.pelvis = 7 * relax;
  p.breath = (Math.sin(t * 1.7 + ph) + 1) / 2;
  p.spine = 2 + p.breath * 2.2 + Math.sin(t * 0.43 + ph) * 2.5;
  // house posture: heads carried slightly forward
  p.head = 8 + Math.sin(t * 0.9 + ph * 3) * 3 + Math.sin(t * 2.3 + ph) * 1.2;
  p.shrug = p.breath * 0.08;
  p.armF = { sh: -3 + Math.sin(t * 0.8 + ph) * 2, el: 14, wr: 5 };
  p.armB = { sh: 5 + Math.sin(t * 0.8 + ph + 1) * 2, el: 16, wr: 5 };
  let bend = 0.955;
  let hipDrop = 0;
  let airborne = false;

  // ---- locomotion
  if (seg?.kind === 'move') {
    const g = gaitFor(b, seg.mode ?? 'walk');
    const distL = Math.abs(cx.x - seg.x0) / cx.scale;
    const fF = footCycle(distL, g, 0);
    const fB = footCycle(distL, g, 0.5);
    const blend = Math.min(clamp01((t - seg.t0) / 0.1), clamp01((seg.t1 - t) / 0.1));
    const mix = (a: FootTarget, w: FootTarget): FootTarget => ({ x: lerp(a.x, w.x, blend), y: lerp(a.y, w.y, blend), a: lerp(a.a, w.a, blend) });
    p.footF = mix(p.footF, fF);
    p.footB = mix(p.footB, fB);
    bend = lerp(0.975, g.bend, blend);
    p.hipX = lerp(shift, 0, blend);
    p.pelvis = lerp(p.pelvis, (fF.x - fB.x) * 0.06, blend);
    p.spine = lerp(p.spine, g.lean + 2, blend);
    p.neck = lerp(p.neck, -g.lean * 0.6, blend);
    // arms counter-swing against the legs on the same side
    const swing = (fF.x - fB.x) / g.stride;
    if (seg.mode === 'run') {
      p.armF = { sh: lerp(p.armF.sh, -swing * 38 + 10, blend), el: lerp(14, 88 + swing * 10, blend), wr: 10 };
      p.armB = { sh: lerp(p.armB.sh, swing * 38 + 10, blend), el: lerp(16, 88 - swing * 10, blend), wr: 10 };
      p.handF = p.handB = 'fist';
    } else if (seg.mode === 'sneak') {
      p.armF = { sh: lerp(p.armF.sh, 48 - swing * 8, blend), el: lerp(14, 70, blend), wr: lerp(5, 75, blend) };
      p.armB = { sh: lerp(p.armB.sh, 40 + swing * 8, blend), el: lerp(16, 72, blend), wr: lerp(5, 75, blend) };
      p.shrug = 0.35 * blend;
      p.handF = p.handB = 'relaxed';
    } else {
      p.armF = { sh: lerp(p.armF.sh, -swing * 20, blend), el: lerp(14, 16 + Math.max(0, -swing) * 16, blend), wr: 6 };
      p.armB = { sh: lerp(p.armB.sh, swing * 20, blend), el: lerp(16, 16 + Math.max(0, swing) * 16, blend), wr: 6 };
    }
  }

  // ---- action clips
  const aimSh = (): number => {
    if (seg?.aimX === undefined) return 85;
    const dx = (seg.aimX - cx.x) * cx.facing;
    const shoulderY = cx.y - (L * 0.95 + b.torso - 10) * cx.scale;
    const dy = (seg.aimY ?? shoulderY) - shoulderY;
    return Math.max(30, Math.min(150, (Math.atan2(dx, dy) * 180) / Math.PI));
  };
  const rest = { ...p.armF };
  if (seg) {
    switch (seg.kind) {
      case 'point': {
        const a = aimSh();
        p.armF = { sh: keys(u, [[0, rest.sh], [0.12, -22], [0.32, a + 10], [0.42, a], [0.85, a], [1, rest.sh]]), el: keys(u, [[0, 14], [0.12, 30], [0.32, 2], [0.85, 4], [1, 14]]), wr: keys(u, [[0, 5], [0.32, -8], [0.85, -6], [1, 5]]) };
        p.spine = keys(u, [[0, 2], [0.12, -5], [0.32, 7], [0.85, 5], [1, 2]]);
        p.hipX = keys(u, [[0, shift], [0.12, -4], [0.32, 7], [0.85, 6], [1, shift]]);
        p.neck = keys(u, [[0, 4], [0.32, (90 - a) * 0.25], [0.85, (90 - a) * 0.2], [1, 4]]);
        if (u > 0.18 && u < 0.92) p.handF = 'point';
        p.browUp = keys(u, [[0, 0], [0.3, 0.6], [0.85, 0.5], [1, 0]]);
        break;
      }
      case 'press': {
        p.armF = { sh: keys(u, [[0, rest.sh], [0.25, 66], [0.45, 80], [0.62, 70], [1, rest.sh]]), el: keys(u, [[0, 14], [0.25, 42], [0.45, 2], [0.62, 18], [1, 14]]), wr: keys(u, [[0, 5], [0.45, -10], [1, 5]]) };
        p.spine = keys(u, [[0, 2], [0.25, 9], [0.45, 15], [0.7, 8], [1, 2]]);
        p.hipX = keys(u, [[0, shift], [0.45, 8], [1, shift]]);
        p.handF = u > 0.15 && u < 0.85 ? 'point' : 'relaxed';
        p.neck = keys(u, [[0, 4], [0.4, 14], [1, 4]]);
        break;
      }
      case 'pickup': {
        const lean = keys(u, [[0, 2], [0.42, 36], [0.58, 32], [1, 4]]);
        p.spine = lean;
        hipDrop = keys(u, [[0, 0], [0.42, 0.33 * L], [0.6, 0.26 * L], [1, 0]]);
        p.hipX = keys(u, [[0, shift], [0.42, -10], [1, 0]]);
        p.footF = { x: STAND_F + 14, y: 0, a: 0 };
        p.footB = { x: STAND_B - 6, y: keys(u, [[0, 0], [0.42, -6], [1, 0]]), a: keys(u, [[0, 0], [0.42, -25], [1, 0]]) };
        p.armF = { sh: keys(u, [[0, rest.sh], [0.42, -lean + 8], [0.6, -lean + 18], [1, 42]]), el: keys(u, [[0, 14], [0.42, 6], [0.6, 14], [1, 78]]), wr: 8 };
        p.armB = { sh: keys(u, [[0, 5], [0.42, -lean * 0.5], [1, 5]]), el: 20, wr: 5 };
        p.neck = keys(u, [[0, 4], [0.42, -22], [0.7, -10], [1, 4]]);
        p.handF = 'grab';
        break;
      }
      case 'throw': {
        p.armF = { sh: keys(u, [[0, 42], [0.42, 208], [0.56, 125], [0.74, 18], [1, 8]]), el: keys(u, [[0, 76], [0.42, -55], [0.56, -8], [0.74, 22], [1, 16]]), wr: keys(u, [[0, 8], [0.42, -30], [0.56, 20], [1, 6]]) };
        p.armB = { sh: keys(u, [[0, 5], [0.42, 70], [0.6, -36], [1, 5]]), el: keys(u, [[0, 16], [0.42, 30], [1, 16]]), wr: 5 };
        p.spine = keys(u, [[0, 2], [0.42, -15], [0.6, 22], [0.8, 26], [1, 6]]);
        p.bodyTurn = keys(u, [[0, 0.45], [0.42, 0.85], [0.6, 0.25], [1, 0.45]]);
        p.neck = keys(u, [[0, 4], [0.42, -8], [0.62, 6], [1, 4]]);
        p.footF = { x: keys(u, [[0, STAND_F], [0.45, STAND_F + 28], [0.85, STAND_F + 28], [1, STAND_F + 10]]), y: keys(u, [[0, 0], [0.3, -14], [0.45, 0]]), a: 0 };
        hipDrop = keys(u, [[0, 0], [0.42, 0.04 * L], [0.65, 0.1 * L], [1, 0.02 * L]]);
        p.hipX = keys(u, [[0, shift], [0.42, -10], [0.7, 16], [1, 6]]);
        p.handF = u < 0.55 ? 'grab' : 'spread';
        p.handB = 'open' as HandPose;
        p.browUp = -0.8;
        p.browTilt = -0.8;
        break;
      }
      case 'zap': {
        const fire = clamp01((u - 0.45) / 0.15);
        const kick = u > 0.45 ? Math.exp(-(u - 0.45) * 10) : 0;
        p.footF = { x: STAND_F + 22, y: 0, a: 0 };
        p.footB = { x: STAND_B - 26, y: 0, a: 0 };
        bend = 0.9;
        p.spine = keys(u, [[0, 2], [0.4, 12], [0.47, 4], [0.7, 8], [1, 2]]) - kick * 10;
        const reach = keys(u, [[0, rest.sh], [0.4, 82], [0.85, 84], [1, rest.sh]]);
        p.armF = { sh: reach + kick * 18, el: keys(u, [[0, 14], [0.4, -2], [1, 14]]), wr: -12 - fire * 10 };
        p.armB = { sh: reach - 10 + kick * 14, el: keys(u, [[0, 16], [0.4, 4], [1, 16]]), wr: -10 };
        p.handF = p.handB = 'spread';
        p.browUp = -1;
        p.browTilt = -1;
        p.hipX = -6 - kick * 8;
        break;
      }
      case 'jump': {
        if (u < 0.16) {
          const k = u / 0.16;
          hipDrop = 0.22 * L * ease(k);
          p.spine = 22 * k;
          p.armF = { sh: lerp(rest.sh, -45, k), el: 20, wr: 10 };
          p.armB = { sh: lerp(5, -40, k), el: 20, wr: 10 };
        } else if (u < 0.86) {
          airborne = true;
          const k = (u - 0.16) / 0.7;
          p.spine = lerp(-6, 12, k);
          p.armF = { sh: keys(k, [[0, 165], [0.4, 120], [1, 70]]), el: 18, wr: 10 };
          p.armB = { sh: keys(k, [[0, 160], [0.4, 110], [1, 60]]), el: 22, wr: 10 };
          const tuck = Math.sin(k * Math.PI);
          p.footF = { x: STAND_F + 18 * tuck, y: -0.32 * L * tuck, a: -20 * tuck };
          p.footB = { x: STAND_B + 6 * tuck, y: -0.22 * L * tuck, a: -30 * tuck };
          p.handF = p.handB = 'spread';
        } else {
          const k = (u - 0.86) / 0.14;
          hipDrop = 0.2 * L * Math.sin(k * Math.PI * 0.9 + 0.3);
          p.spine = 18 * (1 - k * 0.5);
          p.armF = { sh: lerp(60, 30, k), el: 30, wr: 8 };
          p.armB = { sh: lerp(50, 20, k), el: 30, wr: 8 };
        }
        break;
      }
      case 'tug': {
        // braced and leaning back, both arms out to the prop, see-sawing against the other one
        // three-plus swings that build: the struggle grows until the yank
        const amp = 0.45 + 0.55 * u;
        const saw = Math.sin((t - seg.t0) * 7.5 + ph * 3) * amp;
        p.footF = { x: STAND_F + 18, y: 0, a: 0 };
        p.footB = { x: STAND_B - 26, y: 0, a: 0 };
        bend = 0.88;
        p.spine = -18 + saw * 15;
        p.hipX = -14 + saw * 22;
        p.neck = 8;
        p.armF = { sh: 78 - saw * 6, el: 6, wr: -10 };
        p.armB = { sh: 72 - saw * 6, el: 10, wr: -10 };
        p.handF = p.handB = 'grab';
        p.browUp = -1;
        p.browTilt = -1;
        p.expr = 'grimace';
        p.lag = saw * 10;
        break;
      }
      case 'react':
        reaction(p, seg.reaction ?? 'shock', u, t, L, rest, cx);
        if (seg.reaction === 'cower') hipDrop = keys(u, [[0, 0], [0.15, 0.34 * L], [0.85, 0.34 * L], [1, 0.1 * L]]);
        if (seg.reaction === 'shock') hipDrop = keys(u, [[0, 0], [0.08, 0.07 * L], [0.22, -0.02 * L], [1, 0]]);
        if (seg.reaction === 'faint') hipDrop = keys(u, [[0, 0], [0.3, 0.22 * L], [0.5, 0.1 * L]]);
        if (seg.reaction === 'cheer') hipDrop = -Math.abs(Math.sin(u * Math.PI * 2)) * 0.06 * L;
        break;
      case 'sucked':
        p.armF = { sh: 150 + Math.sin(t * 22) * 35, el: 30 + Math.sin(t * 17) * 25, wr: 0 };
        p.armB = { sh: 140 + Math.sin(t * 19 + 1) * 35, el: 40, wr: 0 };
        p.footF = { x: 30 + Math.sin(t * 15) * 20, y: -30, a: -30 };
        p.footB = { x: -20, y: -50 + Math.sin(t * 13) * 20, a: -40 };
        p.handF = p.handB = 'spread';
        airborne = true;
        break;
      case 'getup':
        p.armF = { sh: keys(u, [[0, 60], [0.5, 30], [1, rest.sh]]), el: 40, wr: 30 };
        p.armB = { sh: keys(u, [[0, 70], [0.5, 40], [1, 5]]), el: 40, wr: 30 };
        p.spine = keys(u, [[0, 30], [0.6, 15], [1, 2]]);
        hipDrop = keys(u, [[0, 0.3 * L], [0.6, 0.15 * L], [1, 0]]);
        break;
      case 'teleport':
      case 'appear':
      case 'resize':
        p.armF = { sh: 30, el: 40, wr: 20 };
        p.armB = { sh: 25, el: 40, wr: 20 };
        p.handF = p.handB = 'spread';
        break;
    }
  }
  if (cx.holding && seg?.kind !== 'throw' && seg?.kind !== 'pickup') {
    // carry it in front of the belly, elbow bent, a little bob with the breath
    p.armF = { sh: 14 + Math.sin(t * 1.7 + ph) * 2, el: 74, wr: -6 };
    p.handF = 'grab';
  }
  if (!seg && cx.prev?.lyingAfter) {
    // flat out: limbs splayed, a slow twitch now and then
    // one arm flopped over the head, the other along the body, one knee up
    // arms flung out away from the face, face turned to camera so the expression reads
    p.armF = { sh: 28, el: 20, wr: 10 };
    p.armB = { sh: 118, el: 16, wr: 5 };
    p.turn = 0.2;
    const since = t - cx.prev.t1;
    const twitch = Math.max(0, Math.sin(since * 2.1)) ** 12;
    p.footF = { x: 46 + twitch * 8, y: -4 - twitch * 10, a: twitch * 20 };
    p.footB = { x: -2, y: 0, a: 0 };
    p.neck = -12 + Math.sin(since * 1.4) * 2;
    p.armF.wr += twitch * 40;
    p.breath = (Math.sin(since * 2.6) + 1) / 2;
    p.shrug = p.breath * 0.45;
    p.spine += (p.breath - 0.5) * 7;
    p.armB.sh += (p.breath - 0.5) * 8;
    p.handF = p.handB = 'relaxed';
  }

  // ---- idle business: when standing around long enough, do something with the hands
  const idleSince = !seg && cx.prev ? cx.prev.t1 : !seg ? 0 : Infinity;
  if (!seg && !cx.prev?.lyingAfter && t - idleSince > 1.0 && cx.zeroG < 0.1) {
    const slot = Math.floor((t - idleSince - 1.0) / 3.2);
    const local = (t - idleSince - 1.0) - slot * 3.2;
    const w = Math.min(clamp01(local / 0.45), clamp01((3.2 - local) / 0.45));
    const choice = Math.floor(hash(slot * 13 + ph * 7) * 5);
    const blendArm = (arm: 'armF' | 'armB', sh: number, el: number, wr: number) => {
      p[arm] = { sh: lerp(p[arm].sh, sh, w), el: lerp(p[arm].el, el, w), wr: lerp(p[arm].wr, wr, w) };
    };
    if (cx.holding) {
      // smug with the prize: admire it, give it a little toss, glance back over the shoulder
      if (choice % 3 === 0) {
        blendArm('armF', 40, 95, -20);
        p.gazeY = lerp(p.gazeY, 0.7, w);
        p.neck = lerp(p.neck, 10, w);
        p.expr = 'smirk';
      } else if (choice % 3 === 1) {
        const toss = Math.max(0, Math.sin((t - idleSince) * 7));
        blendArm('armF', 14 + toss * 20, 74 + toss * 25, -6);
        p.expr = 'smile';
      } else {
        p.turn = lerp(p.turn, 0.92, w);
        p.gazeX = lerp(p.gazeX, -0.9, w);
        p.browUp = Math.max(p.browUp, 0.4 * w);
      }
    } else if (choice === 4 && cx.other && Math.abs(cx.other.x - cx.x) > 300) {
      // nervous: look back over the shoulder, a half step away
      p.turn = lerp(p.turn, 0.9, w);
      p.gazeX = lerp(p.gazeX, -1, w);
      p.footF = { x: STAND_F - 10 * w, y: 0, a: 0 };
      p.browTilt = Math.max(p.browTilt, 0.8 * w);
      p.expr = 'grimace';
    } else {
      if (choice === 0) {
        // hand on hip
        blendArm('armF', -28, 118, 20);
        if (w > 0.6) p.handF = 'fist';
      } else if (choice === 1) {
        // arms crossed
        blendArm('armF', 22, 122, 10);
        blendArm('armB', 18, 126, 10);
        p.bodyTurn = lerp(p.bodyTurn, 0.3, w);
      } else if (choice === 2) {
        // scratch the back of the head
        blendArm('armF', 160, 128, 25 + Math.sin(t * 18) * 15 * w);
        p.neck = lerp(p.neck, 10, w);
        p.head = lerp(p.head, 6, w);
        p.handF = 'grab';
      } else if (choice === 3) {
        // check fingernails
        blendArm('armF', 55, 95, -40);
        p.neck = lerp(p.neck, 12, w);
        p.gazeY = lerp(p.gazeY, 0.8, w);
        p.handF = 'relaxed';
      } else {
        // impatient foot tap
        p.footF = { x: STAND_F + 4, y: -Math.max(0, Math.sin(t * 9)) * 6 * w, a: -Math.max(0, Math.sin(t * 9)) * 14 * w };
        blendArm('armB', -20, 110, 20);
      }
    }
  }

  // ---- zero gravity: limbs drift
  if (cx.zeroG > 0) {
    // weightless: a clumsy breaststroke with the arms, bicycling legs, head craning to stay oriented
    const k = cx.zeroG;
    airborne = airborne || k > 0.3;
    const sw = t * 2.6 + ph;
    const busyArms = seg && ['throw', 'zap', 'point', 'press', 'pickup', 'react'].includes(seg.kind);
    if (!busyArms) {
      p.armF = { sh: lerp(p.armF.sh, 95 + Math.sin(sw) * 55, k), el: lerp(p.armF.el, 40 + Math.cos(sw) * 35, k), wr: lerp(p.armF.wr, 15 + Math.sin(sw - 1) * 25, k) };
      p.armB = { sh: lerp(p.armB.sh, 85 + Math.sin(sw + 0.6) * 55, k), el: lerp(p.armB.el, 45 + Math.cos(sw + 0.6) * 35, k), wr: 15 };
      p.handF = p.handB = 'open' as HandPose;
    }
    const kick = t * 3.1 + ph;
    p.footF = { x: lerp(p.footF.x, 20 + Math.sin(kick) * 26, k), y: lerp(p.footF.y, -30 + Math.cos(kick) * 22, k), a: lerp(p.footF.a, -30 + Math.sin(kick) * 20, k) };
    p.footB = { x: lerp(p.footB.x, -10 + Math.sin(kick + Math.PI) * 26, k), y: lerp(p.footB.y, -24 + Math.cos(kick + Math.PI) * 22, k), a: lerp(p.footB.a, -20, k) };
    p.spine = lerp(p.spine, 8 + Math.sin(t * 0.8 + ph) * 10, k);
    p.neck = lerp(p.neck, -10 + Math.sin(t * 1.1 + ph) * 8, k);
    p.lag += Math.sin(t * 1.7 + ph) * 12 * k;
    p.browUp = Math.max(p.browUp, 0.5 * k);
  }

  // ---- hip height from the feet (IK), plus crouches
  const planted = [p.footF, p.footB].filter((ft) => ft.y > -4);
  const standH = hipHeightFor(b, p.hipX, [{ x: STAND_F, y: 0, a: 0 }, { x: STAND_B, y: 0, a: 0 }], bend);
  p.hipY = airborne ? restPose(b).hipY : Math.max(planted.length ? hipHeightFor(b, p.hipX, planted, bend) : standH, standH - 0.05 * L) + hipDrop;
  if (airborne) p.hipY += hipDrop;

  // ---- hit: an impact frame held for ~4 frames (the hit-stop), then the head whips back and recovers with overshoot
  for (const h of cx.hits) {
    const dt = t - h;
    if (dt < 0 || dt > 0.8) continue;
    const e = dt < 0.17 ? 1 : Math.exp(-(dt - 0.17) * 6) * Math.cos((dt - 0.17) * 14);
    p.spine -= 24 * e;
    p.neck -= 26 * e;
    p.head -= 14 * e;
    p.shrug = Math.max(p.shrug, 0.7 * Math.max(0, e));
    p.armF.sh += 30 * Math.max(0, e);
    p.armB.sh += 40 * Math.max(0, e);
    p.handF = p.handB = 'spread';
    p.lidTop = Math.max(p.lidTop, dt < 0.3 ? 1 : 0.15);
    p.expr = 'grimace';
    p.browTilt = 1;
    p.lag += 30 * Math.max(0, e);
  }
  // ---- zapped: electrocution spasm, two alternating poses on twos, then it lets go
  for (const z of cx.zapped) {
    const dt = t - z;
    if (dt < 0 || dt > 0.55) continue;
    const flip = Math.floor(dt * 12) % 2 ? 1 : -1;
    p.spine = -8 + flip * 7;
    p.neck = -14 + flip * 6;
    p.armF = { sh: 120 + flip * 25, el: 40 - flip * 30, wr: -30 };
    p.armB = { sh: 100 - flip * 25, el: 50 + flip * 30, wr: -30 };
    p.footF = { x: STAND_F + 8 * flip, y: -6 - 4 * flip, a: -10 };
    p.handF = p.handB = 'spread';
    p.lidTop = 0;
    p.pupil = 0.4;
    p.browUp = 1;
    p.expr = 'grimace';
    p.lag = 22 * flip;
    p.hipY -= 4;
  }

  actingLayer(p, cx, u);
  faceFrom(p, cx);
  if (cx.hands.F && p.handF === 'relaxed' && cx.hands.F !== 'open') p.handF = HAND_MAP[cx.hands.F];

  // ---- secondary motion: hair and loose bits trail the body's velocity
  const v1 = (cx.x - cx.xPast[0]) / 0.06;
  const v2 = (cx.xPast[0] - cx.xPast[1]) / 0.12;
  p.lag = Math.max(-28, Math.min(28, -(0.6 * v1 + 0.4 * v2) * 0.035 * cx.facing));
  p.float = cx.zeroG;
  const pitch = p.neck - 4 + p.head;
  p.nose = Math.max(-10, Math.min(10, pitch * 0.35 + p.lag * 0.2));
  return p;
}

function reaction(p: Performance, r: string, u: number, t: number, L: number, rest: { sh: number; el: number; wr: number }, cx: ActContext) {
  switch (r) {
    case 'recoil':
      p.spine = keys(u, [[0, 2], [0.15, -24], [0.6, -12], [1, 2]]);
      p.neck = keys(u, [[0, 4], [0.15, -14], [1, 4]]);
      p.hipX = keys(u, [[0, 0], [0.15, -14], [1, 0]]);
      p.footF = { x: keys(u, [[0, STAND_F], [0.2, STAND_F - 16], [1, STAND_F - 8]]), y: 0, a: 0 };
      p.armF = { sh: keys(u, [[0, rest.sh], [0.15, 135], [0.7, 120], [1, rest.sh]]), el: keys(u, [[0, 14], [0.15, 70], [1, 14]]), wr: -20 };
      p.armB = { sh: keys(u, [[0, 5], [0.15, 120], [0.7, 100], [1, 5]]), el: 70, wr: -20 };
      p.handF = p.handB = 'spread';
      p.turn = keys(u, [[0, 0.45], [0.15, 0.85], [0.8, 0.6], [1, 0.45]]);
      p.lidTop = u > 0.1 && u < 0.4 ? 0.85 : 0.05;
      p.browUp = 0.6;
      p.browTilt = 0.9;
      p.expr = 'grimace';
      break;
    case 'shock': {
      // the take: squash down, snap up, freeze facing the camera
      p.spine = keys(u, [[0, 2], [0.08, 12], [0.22, -10], [1, -6]]);
      p.neck = keys(u, [[0, 4], [0.08, 10], [0.22, -12], [1, -8]]);
      p.shrug = keys(u, [[0, 0], [0.22, 0.8], [1, 0.6]]);
      p.armF = { sh: keys(u, [[0, rest.sh], [0.22, 38], [1, 34]]), el: keys(u, [[0, 14], [0.22, 34], [1, 30]]), wr: -25 };
      p.armB = { sh: keys(u, [[0, 5], [0.22, -30], [1, -26]]), el: 30, wr: -25 };
      p.handF = p.handB = 'spread';
      p.turn = keys(u, [[0, 0.45], [0.22, 0.08], [1, 0.1]]);
      p.bodyTurn = keys(u, [[0, 0.45], [0.22, 0.2], [1, 0.25]]);
      p.hipX += Math.sin(t * 60) * 1.2 * (u > 0.22 ? 1 : 0);
      p.pupil = 0.55;
      p.lidTop = 0;
      p.browUp = 1;
      p.expr = 'shout';
      break;
    }
    case 'faint':
      p.armF = { sh: keys(u, [[0, rest.sh], [0.3, 0], [0.7, 45], [1, 28]]), el: 18, wr: 20 };
      p.armB = { sh: keys(u, [[0, 5], [0.3, 0], [0.7, 130], [1, 118]]), el: 15, wr: 20 };
      p.turn = keys(u, [[0, 0.45], [0.7, 0.2], [1, 0.2]]);
      p.neck = keys(u, [[0, 4], [0.3, -20], [0.6, 15], [1, 0]]);
      p.gazeY = -1;
      p.lidTop = keys(u, [[0, 0.1], [0.3, 0.55], [0.7, 1], [1, 1]]);
      p.footF = { x: keys(u, [[0, STAND_F], [0.3, STAND_F - 6], [1, 30]]), y: 0, a: 0 };
      p.expr = 'shout';
      p.browUp = 0.8;
      break;
    case 'spin':
      p.armF = { sh: 95, el: 10, wr: 0 };
      p.armB = { sh: 85, el: 10, wr: 0 };
      p.handF = p.handB = 'spread';
      p.gazeX = Math.sin(t * 9);
      p.gazeY = Math.cos(t * 9) * 0.7;
      p.expr = 'shout';
      break;
    case 'cower':
      p.spine = keys(u, [[0, 2], [0.15, 38], [0.85, 36], [1, 8]]);
      p.neck = keys(u, [[0, 4], [0.15, -24], [1, 4]]);
      p.armF = { sh: keys(u, [[0, rest.sh], [0.15, 168], [0.85, 165], [1, rest.sh]]), el: keys(u, [[0, 14], [0.15, 118], [1, 14]]), wr: 30 };
      p.armB = { sh: keys(u, [[0, 5], [0.15, 158], [0.85, 155], [1, 5]]), el: keys(u, [[0, 16], [0.15, 122], [1, 16]]), wr: 30 };
      p.hipX += Math.sin(t * 48) * 1.5;
      p.lidTop = 0.55;
      p.browUp = 0.4;
      p.browTilt = 1;
      p.expr = 'grimace';
      p.handF = p.handB = 'spread';
      break;
    case 'cheer': {
      const pump = Math.sin(u * Math.PI * 4);
      p.armF = { sh: 160 + pump * 14, el: keys(u, [[0, 14], [0.1, -10], [1, -10]]) + pump * 20, wr: 0 };
      p.armB = { sh: keys(u, [[0, 5], [0.12, 60], [1, 50]]), el: 70, wr: 0 };
      p.handF = 'fist';
      p.handB = 'fist';
      p.turn = 0.25;
      p.spine = -6 + pump * 3;
      p.lidLow = 0.6;
      p.browUp = 0.7;
      p.expr = cx.holding ? 'smile' : 'shout';
      break;
    }
    case 'shrug':
      p.shrug = Math.sin(u * Math.PI);
      p.armF = { sh: keys(u, [[0, rest.sh], [0.3, 22], [0.75, 22], [1, rest.sh]]), el: keys(u, [[0, 14], [0.3, -92], [0.75, -92], [1, 14]]), wr: keys(u, [[0, 5], [0.3, -40], [0.75, -40], [1, 5]]) };
      p.armB = { sh: keys(u, [[0, 5], [0.3, -18], [0.75, -18], [1, 5]]), el: keys(u, [[0, 16], [0.3, -80], [0.75, -80], [1, 16]]), wr: -40 };
      p.handF = p.handB = 'flat';
      p.palmF = p.palmB = true;
      p.head = 12 * Math.sin(u * Math.PI);
      p.turn = keys(u, [[0, 0.45], [0.3, 0.12], [0.8, 0.12], [1, 0.45]]);
      p.bodyTurn = keys(u, [[0, 0.45], [0.3, 0.15], [0.8, 0.15], [1, 0.45]]);
      p.browUp = 0.9;
      p.browTilt = 0.6;
      p.lidTop = 0.35;
      p.expr = 'smirk';
      break;
  }
  void L;
}

/** never-idle acting: look-at, takes, blinks, saccades, deadpan looks to camera */
function actingLayer(p: Performance, cx: ActContext, u: number) {
  const { t, seg, phase: ph } = cx;
  const bigAction = seg && ['react', 'throw', 'zap', 'jump', 'sucked', 'getup', 'pickup', 'tug'].includes(seg.kind);
  // look at the other character (head turns toward them, eyes do most of the work)
  if (cx.other && !bigAction) {
    const ahead = (cx.other.x - cx.x) * cx.facing > 0;
    const dyHead = cx.other.y - (cx.floorY - 330 * cx.scale);
    p.gazeX = ahead ? 0.55 : -0.5;
    p.gazeY = Math.max(-0.6, Math.min(0.6, dyHead / 300));
    if (!ahead) p.turn = Math.min(p.turn, 0.12);
    p.neck += Math.max(-8, Math.min(8, dyHead / 30));
  }
  // saccades: little eye jumps
  const sac = Math.floor(t / 0.7 + ph);
  p.gazeX += (hash(sac) - 0.5) * 0.18;
  p.gazeY += (hash(sac + 99) - 0.5) * 0.14;
  // deadpan look to camera now and then when idle
  if (!seg) {
    const slot = Math.floor(t / 6.5 + ph * 0.37);
    const local = t - (slot - ph * 0.37) * 6.5;
    if (hash(slot * 3.1) > 0.45 && local > 2 && local < 3.1) {
      const w = Math.min(clamp01((local - 2) / 0.15), clamp01((3.1 - local) / 0.15));
      p.turn = lerp(p.turn, 0.04, w);
      p.gazeX = lerp(p.gazeX, 0, w);
      p.gazeY = lerp(p.gazeY, 0, w);
      p.lidTop = Math.max(p.lidTop, 0.32 * w);
    }
  }
  // talking: the voice drives the body — head bobs on loudness, a beat gesture on stressed syllables, brows up,
  // a small lean in; the listener holds focus with small nods
  if (cx.talk?.speaking) {
    const lv = cx.talk.level;
    const beat = Math.max(0, Math.sin(cx.talk.since * 6.5)) * lv;
    p.neck += lv * 5 + Math.sin(cx.talk.since * 7) * 3 * lv;
    p.head += Math.sin(cx.talk.since * 4.3) * 4 * lv;
    p.spine += 3 * lv;
    p.browUp = Math.max(p.browUp, lv * 0.6);
    if (!bigAction && !cx.holding && seg?.kind !== 'point') {
      p.armF.sh += 22 * beat + 10 * lv;
      p.armF.el += 38 * beat + 15 * lv;
      p.armF.wr -= 20 * beat;
      if (lv > 0.35) p.handF = 'open' as HandPose;
    }
  } else if (cx.listening && !bigAction) {
    p.neck += Math.max(0, Math.sin(t * 2.6 + ph)) * 2.5;
    p.lidTop = Math.min(p.lidTop, 0.08);
  }
  // the button: in the final second, whoever is idle turns and looks straight down the lens
  if (!seg && cx.end !== undefined && t > cx.end - 1.1) {
    const w = clamp01((t - (cx.end - 1.1)) / 0.25);
    p.turn = lerp(p.turn, 0.02, w);
    p.bodyTurn = lerp(p.bodyTurn, 0.2, w);
    p.gazeX = lerp(p.gazeX, 0, w);
    p.gazeY = lerp(p.gazeY, 0, w);
    // a beat of deadpan, then the smug turn: one brow up, the smirk, a tiny tilt
    const smug = clamp01((t - (cx.end - 0.6)) / 0.2);
    p.lidTop = Math.max(p.lidTop, lerp(0.35, 0.45, smug) * w);
    p.browUp = lerp(p.browUp, lerp(0.1, 0.8, smug), w);
    p.browTilt = lerp(p.browTilt, -0.5 * smug, w);
    p.head += 6 * smug;
    if (smug > 0.5) p.expr = 'smirk';
  }
  // takes: react to what the other one just did
  let take = 0;
  for (const e of cx.events) {
    const k = (t - e.t - 0.1) / 0.75;
    if (k > 0 && k < 1) take = Math.max(take, e.size * Math.sin(Math.min(1, k * 4) * Math.PI * 0.5) * (1 - k) ** 1.4);
  }
  if (take > 0) {
    if (!bigAction) {
      p.spine -= 11 * take;
      p.neck -= 12 * take;
      p.head -= 6 * take;
      p.shrug = Math.max(p.shrug, 0.55 * take);
      p.hipX -= 9 * take;
      p.turn = lerp(p.turn, 0.62, take * 0.6);
      if (!cx.holding && seg?.kind !== 'point') {
        p.armF.sh += 22 * take;
        p.armF.el += 30 * take;
        p.armB.sh += 18 * take;
        p.armB.el += 30 * take;
      }
    }
    p.browUp = Math.max(p.browUp, take);
    p.lidTop = Math.min(p.lidTop, 0.12 * (1 - take));
    p.pupil = Math.min(p.pupil, 1 - 0.35 * take);
  }
  // anticipation: lean away a beat before a big move
  if (!seg && cx.next && ['throw', 'zap', 'jump', 'move'].includes(cx.next.kind)) {
    const k = clamp01(1 - (cx.next.t0 - t) / 0.25);
    p.spine -= 5 * ease(k);
    p.hipX -= 3 * ease(k);
  }
  // blinks every few seconds (sometimes a double blink)
  const bslot = Math.floor(t / 3.3 + ph * 0.61);
  const bt = t - (bslot - ph * 0.61) * 3.3 - hash(bslot) * 2;
  const blink = (x: number) => (x > 0 && x < 0.16 ? Math.sin((x / 0.16) * Math.PI) : 0);
  const b1 = Math.max(blink(bt), hash(bslot + 7) > 0.7 ? blink(bt - 0.24) : 0);
  p.lidTop = Math.max(p.lidTop, b1);
  void u;
}

function faceFrom(p: Performance, cx: ActContext) {
  const e = cx.emotion;
  if (e === 'wide') {
    p.lidTop = Math.min(p.lidTop, 0.02);
    p.pupil = Math.min(p.pupil, 0.7);
    p.browUp = Math.max(p.browUp, 0.8);
  } else if (e === 'squint') {
    p.lidTop = Math.max(p.lidTop, 0.42);
    p.lidLow = Math.max(p.lidLow, 0.35);
    p.browUp = Math.min(p.browUp, -0.3);
  } else if (e === 'angry') {
    p.browUp = Math.min(p.browUp, -0.9);
    p.browTilt = Math.min(p.browTilt, -1);
    p.lidTop = Math.max(p.lidTop, 0.28);
    if (p.expr === 'neutral') p.expr = 'frown';
  } else if (e === 'derpy') {
    p.lidTop = Math.max(p.lidTop, 0.38);
    p.gazeX = 0.9;
    p.gazeY = -0.5;
    if (p.expr === 'neutral') p.expr = 'smirk';
  }
  switch (cx.face) {
    case 'ko':
      p.lidTop = 1;
      p.browTilt = 1;
      p.expr = 'grimace';
      break;
    case 'dizzy':
      p.gazeX = Math.sin(cx.t * 8);
      p.gazeY = Math.cos(cx.t * 8) * 0.8;
      p.lidTop = 0.3;
      p.expr = 'smirk';
      break;
    case 'hearts':
    case 'happy':
      p.lidLow = 0.6;
      p.lidTop = Math.max(p.lidTop, 0.2);
      p.expr = 'smile';
      break;
    case 'teary':
      p.browTilt = 1;
      p.browUp = 0.4;
      p.expr = 'frown';
      break;
    case 'blink':
      p.lidTop = Math.max(p.lidTop, 0.55);
      break;
  }
  // mouth: lip-sync / action openness first, expression when closed
  const m = cx.mouth;
  if (m.open > 0.12) p.mouthShape = m.round > 0.62 ? 'O' : m.width > 0.82 && m.open < 0.6 ? 'E' : m.open > 0.72 ? 'shout' : 'A';
  else p.mouthShape = p.expr === 'neutral' ? (e === 'angry' ? 'M' : 'rest') : p.expr === 'shout' ? 'shout' : p.expr;
  if ((p.expr === 'shout' || p.expr === 'grimace') && !cx.talk?.speaking) p.mouthShape = p.expr;
}

/** numeric fields blend; discrete ones (hand poses, mouth) switch at the halfway point */
function blendPerf(a: Performance, z: Performance, w: number): Performance {
  const mix = (x: any, y: any): any => {
    if (typeof x === 'number' && typeof y === 'number') return x + (y - x) * w;
    if (x && typeof x === 'object' && y && typeof y === 'object') {
      const o: any = {};
      for (const k of Object.keys(y)) o[k] = mix(x[k], y[k]);
      return o;
    }
    return w < 0.5 ? x : y;
  };
  return mix(a, z);
}

/**
 * The performance with transitions: every action eases in from the pose the actor was in, and eases out
 * into whatever comes next, so nothing pops between clips.
 */
export function perform(b: RigBuild, cx: ActContext): Performance {
  const flailing = cx.hits.some((h) => cx.t - h > 0 && cx.t - h < 0.8) || cx.zapped.some((z) => cx.t - z > 0 && cx.t - z < 0.6) || cx.zeroG > 0.3 || cx.seg?.kind === 'sucked';
  // the torso leads and the head, forearms and hands follow a few frames behind (everything but 'smooth')
  const cur = cx.motion !== 'smooth' || flailing ? overlap(b, cx) : performRaw(b, cx);
  const { t, seg, prev } = cx;
  const IN = cx.motion === 'snappy' ? 0.07 : 0.16;
  const OUT = cx.motion === 'snappy' ? 0.14 : 0.3;
  if (seg && t - seg.t0 < IN) {
    const chained = prev && prev.t1 >= seg.t0 - 0.02;
    const before = performRaw(b, chained ? { ...cx, t: seg.t0 - 0.001, seg: prev, prev: undefined, next: seg } : { ...cx, seg: undefined, prev, next: seg });
    return blendPerf(before, cur, ease((t - seg.t0) / IN));
  }
  if (!seg && prev && t - prev.t1 < OUT && !prev.lyingAfter) {
    const end = performRaw(b, { ...cx, t: prev.t1 - 0.001, seg: prev, prev: undefined });
    return blendPerf(end, cur, ease((t - prev.t1) / OUT));
  }
  return cur;
}

/**
 * Overlapping action: the body leads, the extremities follow. Forearms lag the upper arms, hands lag the
 * forearms, the head lags the spine, so a move ripples outward instead of every joint arriving together.
 */
function overlap(b: RigBuild, cx: ActContext): Performance {
  const now = performRaw(b, cx);
  const at = (dt: number) => performRaw(b, { ...cx, t: Math.max(0, cx.t - dt) });
  const p1 = at(0.07);
  const p2 = at(0.14);
  const out = { ...now, armF: { ...now.armF }, armB: { ...now.armB } };
  for (const k of ['armF', 'armB'] as const) {
    out[k].el = now[k].el * 0.45 + p1[k].el * 0.55 + (now[k].sh - p1[k].sh) * -0.25;
    out[k].wr = now[k].wr * 0.3 + p2[k].wr * 0.7 + (now[k].el - p2[k].el) * -0.3;
  }
  out.neck = now.neck * 0.5 + p1.neck * 0.5 + (now.spine - p1.spine) * -0.4;
  out.head = now.head * 0.4 + p2.head * 0.6 + (now.spine - p2.spine) * -0.3;
  out.lag = now.lag + (now.spine - p2.spine) * -0.5;
  return out;
}

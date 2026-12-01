/**
 * The narrator's performance, built in layers on the vector skeleton (no capture of the narrator needed):
 *   1. seated base pose, hands resting in the lap
 *   2. breathing: an in-breath in every pause (people inhale where they stop talking), a slow out-breath over the phrase
 *   3. head + face texture: real micro-motion matched from captured speakers, calmed
 *   4. gestures: stroke lands on stressed syllables, at most one every few seconds; the shape comes from a
 *      storyteller vocabulary solved with arm IK, or from a snippet cut out of real capture
 *   5. blinks in pauses and at random, a small settle-nod after long pauses, sleepy heavy lids
 * Everything is deterministic for the same audio + seed.
 */
import type { AudioFeatures } from './audio';
import { ARM_BONES, speechEvents, type Gesture, type SpeechEvent } from './gesture';
import { fk } from './project';
import { blendDir, norm, rotateBetween } from './retarget';
import { BONES, BONE_INDEX, NEUTRAL_FACE, type SkelPose, type V3 } from './topology';

const ix = (name: string) => BONE_INDEX.get(name)!;
const n3 = (v: V3) => norm(v);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
/** rotate about the x axis (+a = top of a vertical bone tips toward the camera, i.e. a nod down) */
const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
/** rotate about the z axis (+a = roll toward the character's left / screen right) */
const rotZ = (v: V3, a: number): V3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];

/** seated in an armchair, slightly reclined, hands loosely together in the lap */
export function seatedPose(): SkelPose {
  const p: SkelPose = { dirs: BONES.map((b) => [...b.rest] as V3), face: { ...NEUTRAL_FACE } };
  const set = (b: string, d: V3) => (p.dirs[ix(b)] = n3(d));
  // leaning back into the chair (~8° more), the neck bringing the head forward again
  set('spine1', [0, -1, 0.3]);
  set('spine2', [0, -1, 0.24]);
  set('spine3', [0, -1, 0.14]);
  set('neck', [0, -1, -0.32]);
  set('head', [0, -1, -0.06]);
  set('gaze', [0, -0.3, -1]);
  for (const [s, k] of [['L', 1], ['R', -1]] as const) {
    // knees splay ~15°, shins angle forward, toes turn out toward the camera
    set(`thigh.${s}`, [k * 0.3, s === 'R' ? -0.06 : 0.08, -1]);
    set(`shin.${s}`, [k * 0.06, 1, -0.2]);
    set(`foot.${s}`, [k * 0.35, 0.45, -0.85]);
    set(`heel.${s}`, [0, 0.6, 0.8]);
    set(`toes.${s}`, [k * 0.1, 0.1, -1]);
  }
  for (const s of ['L', 'R'] as const) solveArm(p, s, lapWrist(p, s));
  for (const s of ['L', 'R'] as const) handShape(p, s, 0.15);
  return p;
}

/** where the wrist rests: on the thigh, a little toward the middle */
function lapWrist(p: SkelPose, s: 'L' | 'R'): V3 {
  const j = fk(p).joints;
  const knee = j[`knee.${s}`], hip = j[`hip.${s}`];
  const k = s === 'L' ? 1 : -1;
  return [hip[0] * 0.35 + knee[0] * 0.65 - k * 14, Math.min(hip[1], knee[1]) - 14, hip[2] * 0.4 + knee[2] * 0.6];
}

/** 2-bone IK: shoulder → wrist target (absolute), elbow pointing down, back and out */
export function solveArm(p: SkelPose, s: 'L' | 'R', target: V3, poleBias: V3 = [0, 0, 0]) {
  const j = fk(p).joints;
  const S = j[`shoulder.${s}`];
  const ua = BONES[ix(`upperArm.${s}`)].len, fa = BONES[ix(`foreArm.${s}`)].len;
  let reach: V3 = [target[0] - S[0], target[1] - S[1], target[2] - S[2]];
  const dist = clamp(Math.hypot(...reach), Math.abs(ua - fa) + 2, (ua + fa) * 0.985);
  const along = n3(reach);
  reach = [along[0] * dist, along[1] * dist, along[2] * dist];
  const k = s === 'L' ? 1 : -1;
  const want = n3([k * 0.55 + poleBias[0], 0.55 + poleBias[1], 0.6 + poleBias[2]]);
  const d = want[0] * along[0] + want[1] * along[1] + want[2] * along[2];
  const pole = n3([want[0] - along[0] * d, want[1] - along[1] * d, want[2] - along[2] * d]);
  const a1 = Math.acos(clamp((ua * ua + dist * dist - fa * fa) / (2 * ua * dist), -1, 1));
  const elbow: V3 = [along[0] * Math.cos(a1) * ua + pole[0] * Math.sin(a1) * ua, along[1] * Math.cos(a1) * ua + pole[1] * Math.sin(a1) * ua, along[2] * Math.cos(a1) * ua + pole[2] * Math.sin(a1) * ua];
  p.dirs[ix(`upperArm.${s}`)] = n3(elbow);
  p.dirs[ix(`foreArm.${s}`)] = n3([reach[0] - elbow[0], reach[1] - elbow[1], reach[2] - elbow[2]]);
}

/** hand bones carried by the forearm; open 0 = relaxed curl, 1 = fingers extended along the forearm */
function handShape(p: SkelPose, s: 'L' | 'R', open: number) {
  const fore = p.dirs[ix(`foreArm.${s}`)];
  const restFore = BONES[ix(`foreArm.${s}`)].rest;
  for (const b of BONES.filter((x) => x.chain === (s === 'L' ? 'handL' : 'handR'))) {
    const relaxed = rotateBetween(b.rest, restFore, fore);
    const seg = b.name.match(/(\d|tip)\./)?.[1];
    const thumb = b.name.startsWith('thumb');
    // outer finger segments curl more when relaxed
    const curl = thumb ? 0.2 : seg === '1' ? 0.15 : seg === '2' ? 0.45 : 0.7;
    const straight = blendDir(relaxed, fore, thumb ? 0.2 : 0.75);
    const shaped = blendDir(blendDir(relaxed, rotX(relaxed, -curl), 1 - open), straight, open * 0.65);
    // a living hand never locks straight: the wrist droops toward gravity, the fingers keep a soft curl
    const droop = blendDir(shaped, [0, 1, 0], 0.22 - open * 0.08);
    p.dirs[ix(b.name)] = seg === '1' || thumb ? droop : blendDir(droop, rotX(droop, -0.25), 0.6);
  }
}

/** storyteller gesture vocabulary: wrist offsets from the lap rest (character units, -y up, -z toward camera) */
type Shape = { name: string; peak: V3; open: number; both?: boolean; beat?: boolean };
const SHAPES: Shape[] = [
  { name: 'lift', peak: [0, -34, -22], open: 0.7 },
  { name: 'beat', peak: [0, -20, -16], open: 0.4, beat: true },
  { name: 'offer', peak: [22, -30, -34], open: 0.9 },
  { name: 'spread', peak: [30, -26, -18], open: 0.85, both: true },
  { name: 'chest', peak: [-26, -78, 4], open: 0.6 },
  /** wrist only, the hand rises < 25 px: most of a calm narrator's gestures */
  { name: 'small', peak: [0, -10, -10], open: 0.55 },
];

export type Emotion = 'calm' | 'curious' | 'wonder' | 'surprise' | 'joy' | 'tender' | 'tense' | 'sorrow' | 'sleepy';
/** a story moment (seconds) and its feeling; `accent` = the story points at it, so it gets a snapped, held emotion gesture */
export interface EmotionBeat { start: number; end: number; emotion: Emotion; accent?: boolean; intensity?: number }

/** what each feeling does to the body when it is accented (held at full strength, 40% as the beat's slow baseline):
 *  lean (rad, + forward), spine curl (rad, + hunch/slump, - chest up/arched), head pitch (rad, + down) and roll, brows, upper lid, gaze (x, y down), smile, and the
 *  gesture: how far the near hand rises (0 = keeps its grip and lets the body and eyes carry it; > 1 lifts from the
 *  shoulder). Only surprise/wonder/joy rise high: one raised open palm for every feeling read as a wave */
const FEEL: Record<Emotion, { lean: number; curl: number; pitch: number; roll: number; brow: number; tilt: number; lid: number; gaze: [number, number]; smile: number; size: number; open: number; hold: number }> = {
  calm: { lean: 0, curl: 0, pitch: 0, roll: 0, brow: 0, tilt: 0, lid: 0.45, gaze: [0, 0.05], smile: 0.15, size: 0.8, open: 0.7, hold: 1 },
  curious: { lean: 0.05, curl: 0.04, pitch: -0.01, roll: 0.07, brow: 0.35, tilt: 0.2, lid: 0.28, gaze: [0.05, 0], smile: 0.2, size: 0.55, open: 0.8, hold: 1.1 },
  // wonder looks up and out, but not under the lids: gaze y -0.5 with lid 0.22 hid the pupils and read as a wince
  wonder: { lean: 0.04, curl: -0.03, pitch: -0.07, roll: -0.02, brow: 0.45, tilt: 0, lid: 0.1, gaze: [0.35, -0.22], smile: 0.3, size: 1.15, open: 1, hold: 1.6 },
  surprise: { lean: -0.07, curl: -0.08, pitch: -0.05, roll: 0, brow: 0.6, tilt: 0, lid: 0.1, gaze: [0, -0.05], smile: 0, size: 1.35, open: 1, hold: 1.1 },
  joy: { lean: 0.03, curl: -0.04, pitch: -0.02, roll: 0.04, brow: 0.35, tilt: 0, lid: 0.32, gaze: [0, 0], smile: 0.7, size: 1.1, open: 1, hold: 1.3 },
  tender: { lean: 0.04, curl: 0.05, pitch: 0.05, roll: 0.07, brow: 0.2, tilt: 0.35, lid: 0.55, gaze: [0.1, 0.25], smile: 0.4, size: 0.35, open: 0.6, hold: 1.8 },
  tense: { lean: 0.08, curl: 0.07, pitch: 0.02, roll: 0, brow: -0.25, tilt: -0.2, lid: 0.3, gaze: [-0.45, 0.05], smile: 0, size: 0, open: 0.2, hold: 1.4 },
  sorrow: { lean: 0.02, curl: 0.1, pitch: 0.09, roll: -0.03, brow: 0.25, tilt: 0.5, lid: 0.62, gaze: [0.1, 0.55], smile: 0, size: 0.3, open: 0.4, hold: 1.8 },
  sleepy: { lean: -0.03, curl: 0.08, pitch: 0.04, roll: 0.03, brow: 0, tilt: 0, lid: 0.68, gaze: [0, 0.2], smile: 0.2, size: 0.3, open: 0.5, hold: 1.5 },
};

interface Planned {
  /** an emotion accent: snapped stroke, held feeling, slow release */
  accent?: { emotion: Emotion; intensity: number };
  start: number;
  stroke: number;
  end: number;
  side: 'L' | 'R' | 'both';
  shape?: Shape;
  snippet?: Gesture;
  amp: number;
  /** energy-model gain on the drawn gesture size (1 without an energy curve) */
  gain: number;
}

export interface NarrateOptions {
  seed?: number;
  /** 0 = lively storyteller, 1 = almost still (sleep stories ~0.55) */
  calm?: number;
  /** minimum seconds between gesture strokes */
  gap?: number;
  /** head/face texture from captured speakers (same length as feats), optional */
  texture?: SkelPose[];
  /** gesture snippets cut from capture, optional */
  snippets?: Gesture[];
  /** holding a book in the lap: the far (right) hand keeps it, every gesture is made by the near (left) hand */
  book?: boolean;
  /** speech→motion-energy curves (scripts/data_pipeline/04_predict_energy.py): per-frame z-scores at `fps`. A soft
   *  modulation, never a trigger (the model is weak, r ≈ 0.1): hands → which stresses get a gesture and how big;
   *  head → how much head texture and how deep the nods */
  energy?: { head: number[]; hands: number[] };
  /** acting style (all 1 = the default calm reader). head < 1 quietens head motion; body > 1 makes leans and gestures
   *  bigger; sustain > 1 makes gestures slower and held longer (charismatic delivery: slow, prevailing movement) */
  style?: { head?: number; body?: number; sustain?: number };
  /** the story's feelings over time; accented beats get emotion gestures, every beat sets a slow baseline lean/face */
  beats?: EmotionBeat[];
}

export interface Performance {
  poses: SkelPose[];
  /** 0 exhaled .. 1 full, per frame (the drawing swells the chest with it) */
  breath: Float32Array;
  /** how far the near hand is into a gesture, 0..1 per frame (book mode: the drawing places that hand itself) */
  nearGesture: Float32Array;
  events: SpeechEvent[];
  gestures: { stroke: number; side: string; kind: string }[];
  /** upper-body lean about the hips per frame (rad, + forward): gesture lean-ins + emotion beats */
  lean: Float32Array;
  /** spine bend for 2D rigs (rad, + curling forward, - arching): most of the lean, each feeling's curl, in-breaths
   *  straightening the back, a slow posture drift */
  spine: Float32Array;
}

export function narrate(feats: AudioFeatures, fps: number, opts: NarrateOptions = {}): Performance {
  const calm = opts.calm ?? 0.55;
  const headK = opts.style?.head ?? 1, bodyK = opts.style?.body ?? 1, sustain = opts.style?.sustain ?? 1;
  const gap = (opts.gap ?? 2.4 + calm * 3) * fps;
  const rand = rng(opts.seed ?? feats.length * 7919);
  const n = feats.length;
  const events = speechEvents(feats, fps);
  const base = seatedPose();
  const lap = { L: lapWrist(base, 'L'), R: lapWrist(base, 'R') };
  if (opts.book) {
    const j = fk(base).joints;
    const ch = j.spineUp;
    // far hand under the book, a forearm's length in front of the lower chest
    lap.R = [ch[0] - 6, ch[1] + 30, ch[2] - 48];
    // near hand on the near page's lower third, ≥ 30 px from the holding hand
    // near hand at the book's near edge: ~84 units left of the far grip on screen and ~20 lower (the spread is
    // tilted), i.e. back (+z) and toward its own side (+x) in 3D
    lap.L = [lap.R[0] + 40, lap.R[1] + 18, lap.R[2] + 82];
  }
  const free = (s: 'L' | 'R' | 'both') => !opts.book || s === 'L';
  // energy z-scores averaged over ±0.5 s and clamped, so a noisy frame never decides anything
  const zAt = (curve: number[] | undefined, i: number) => {
    if (!curve?.length) return 0;
    let sum = 0, c = 0;
    for (let j = Math.max(0, i - Math.round(fps / 2)); j <= Math.min(curve.length - 1, i + Math.round(fps / 2)); j++) { sum += curve[j]; c++; }
    return c ? clamp(sum / c, -1.5, 1.5) : 0;
  };

  // --- plan gestures: strongest stresses first, then keep those far enough apart
  // with an energy curve, stresses where the model expects more hand motion are considered first
  const handZ = (f: number) => zAt(opts.energy?.hands, f);
  const stresses = events.filter((e) => e.kind === 'stress').sort((a, b) => b.strength * (1 + 0.25 * handZ(b.frame)) - a.strength * (1 + 0.25 * handZ(a.frame)));
  const plan: Planned[] = [];
  let lastSide: 'L' | 'R' = 'L';
  // emotion accents first: on the strongest stress inside each accented beat (the story's pointing finger)
  for (const b of opts.beats ?? []) {
    if (!b.accent) continue;
    const a = Math.round(b.start * fps), z = Math.round(b.end * fps);
    const inside = events.filter((e) => e.kind === 'stress' && e.frame >= a && e.frame <= z).sort((x, y) => y.strength - x.strength);
    const stroke = Math.min(n - fps, inside[0]?.frame ?? a + Math.round(fps * 0.3));
    const f = FEEL[b.emotion];
    const intensity = clamp(b.intensity ?? 1, 0.3, 1.5);
    const prep = Math.round(fps * 0.3), hold = Math.round(fps * f.hold * (0.8 + 0.4 * intensity) * sustain), back = Math.round(fps * 1.1 * sustain);
    const shape: Shape = { name: `accent:${b.emotion}`, peak: [0, -34, -22], open: f.open };
    plan.push({ accent: { emotion: b.emotion, intensity }, start: stroke - prep, stroke, end: stroke + hold + back, side: free('R') ? 'R' : 'L', shape, amp: 1, gain: f.size * intensity });
  }
  for (const e of stresses) {
    if (plan.some((p) => Math.abs(p.stroke - e.frame) < gap) || e.frame < fps * 0.7 || e.frame > n - fps * 1.2) continue;
    // a calm narrator skips some stresses even when there is room
    const hz = handZ(e.frame);
    if (rand() < clamp(calm * 0.45 * (1 - 0.35 * hz), 0, 0.9)) continue;
    const amp = clamp((0.55 + (e.strength - 1.2) * 0.25) * (1 + 0.2 * hz) * bodyK, 0.4, 1.25) * (1 - calm * 0.45);
    const useSnippet = opts.snippets?.length && rand() < 0.35;
    if (useSnippet) {
      const pool = opts.snippets!.filter((g) => (opts.book ? g.side === 'L' : g.side !== lastSide));
      const g = pool[Math.floor(rand() * pool.length)] ?? opts.snippets![0];
      plan.push({ start: e.frame - g.stroke, stroke: e.frame, end: e.frame - g.stroke + g.frames.length, side: g.side, snippet: g, amp, gain: 1 + 0.2 * hz });
      lastSide = g.side;
    } else {
      // bigger shapes need stronger stresses; the chest gesture is rare
      const pool = SHAPES.filter((s) => (s.both ? e.strength > 1.9 && !opts.book : true) && (s.name !== 'chest' || rand() < 0.3) && s.name !== 'small');
      const shape = rand() < 0.3 ? SHAPES.find((x) => x.name === 'small')! : pool[Math.floor(rand() * pool.length)];
      let side: 'L' | 'R' | 'both' = shape.both ? 'both' : rand() < 0.7 ? (lastSide === 'L' ? 'R' : 'L') : lastSide;
      if (!free(side)) side = 'L';
      const prep = Math.round(fps * (0.62 + rand() * 0.2) * sustain);
      const hold = Math.round(fps * (shape.beat ? 0.1 : (0.35 + rand() * 0.3) * sustain * sustain));
      const back = Math.round(fps * (0.75 + calm * 0.4) * sustain);
      plan.push({ start: e.frame - prep, stroke: e.frame, end: e.frame + hold + back, side, shape, amp, gain: 1 + 0.2 * hz });
      if (side !== 'both') lastSide = side;
    }
  }
  plan.sort((a, b) => a.start - b.start);

  // --- breathing signal (0 = exhaled, 1 = full): inhale across each pause, exhale slowly while speaking
  const breath = new Float32Array(n);
  {
    const pauses = events.filter((e) => e.kind === 'pause');
    let level = 0.5;
    for (let i = 0; i < n; i++) {
      const inPause = pauses.find((p) => i >= p.frame && i < p.frame + p.strength);
      if (inPause) level = Math.min(1, level + 1 / (fps * 0.7));
      else level = Math.max(0, level - 1 / (fps * 4.5));
      // resting breathing cycle underneath (~4.5 s), so long stretches of speech never freeze
      breath[i] = level * 0.75 + 0.25 * (0.5 + 0.5 * Math.sin((i / fps) * 2 * Math.PI / 4.5));
    }
  }
  // --- blinks: at pause starts (after the last word), plus every 3–6 s
  const blinks: number[] = [];
  for (const e of events) if (e.kind === 'pause' && rand() < 0.7) blinks.push(e.frame + 1);
  for (let t = Math.round(fps * 2); t < n; t += Math.round(fps * (4 + rand() * 3))) if (!blinks.some((b) => Math.abs(b - t) < fps)) blinks.push(t);
  // never blink on an accent's peak (the look is the point): push it to just after the snap has landed
  for (const g of plan) if (g.accent) blinks.forEach((b, k) => { if (b >= g.stroke - 2 && b <= g.stroke + fps * 0.8) blinks[k] = g.stroke + Math.round(fps * 0.85); });
  // --- settle-nod: a small, slow nod after long pauses' first frames (finishing a thought)
  const longPauses = events.filter((e) => e.kind === 'pause' && e.strength > fps * 0.6);
  const glances = opts.book ? longPauses.filter(() => rand() < 0.6).map((e) => e.frame) : [];
  const nods = longPauses.map((e) => e.frame).filter((f) => !glances.includes(f));
  // emphasis nods on stresses (2-4°), peaking 3-4 frames before the stroke, so the head leads the hand
  const beats = events.filter((e) => e.kind === 'stress').map((e) => ({ f: e.frame - 4, a: Math.min(0.07, 0.035 + (e.strength - 1.2) * 0.02) }));

  const out: SkelPose[] = [];
  const nearG = new Float32Array(n);
  const leanOut = new Float32Array(n);
  const spineOut = new Float32Array(n);
  // accent envelope: tiny anticipation dip, snapped ease-out stroke, overshoot that settles, held, slow release
  const accentEnv = (g: Planned, j: number) => {
    if (j < g.start || j > g.end) return 0;
    if (j <= g.stroke) { const t = (j - g.start) / Math.max(1, g.stroke - g.start); return t < 0.3 ? -0.1 * Math.sin((t / 0.3) * Math.PI) : 1 - (1 - (t - 0.3) / 0.7) ** 3; }
    const releaseAt = g.end - Math.round(fps * 1.1 * sustain);
    const over = 0.08 * Math.exp(-(j - g.stroke) / (fps * 0.1));
    return j < releaseAt ? 1 + over : 1 - ease((j - releaseAt) / Math.max(1, g.end - releaseAt));
  };
  const accents = plan.filter((g) => g.accent);
  // the beat's baseline feeling: 40% of its accent pose, faded in and out over 1.5 s (slow, prevailing)
  const baseline = (i: number) => {
    const t = i / fps;
    let w = 0, emo: Emotion = 'calm';
    for (const b of opts.beats ?? []) {
      const k = Math.min(ease((t - b.start) / 1.5), ease((b.end + 0.8 - t) / 1.5));
      if (k > w) { w = k; emo = b.emotion; }
    }
    return { w: w * 0.4, f: FEEL[emo] };
  };
  const tex = opts.texture;
  for (let i = 0; i < n; i++) {
    const p: SkelPose = { dirs: base.dirs.map((d) => [...d] as V3), face: { ...base.face } };
    const b = breath[i];
    // breathing: chest lifts and tips back, shoulders rise a touch
    for (const [name, k] of [['spine2', 0.02], ['spine3', 0.035]] as const) p.dirs[ix(name)] = n3(rotX(p.dirs[ix(name)], -k * b));
    for (const s of ['L', 'R'] as const) { const c = p.dirs[ix(`clavicle.${s}`)]; p.dirs[ix(`clavicle.${s}`)] = n3([c[0], c[1] - 0.05 * b, c[2]]); }

    const headGain = 1 + 0.3 * zAt(opts.energy?.head, i);
    // head + face texture from real speakers, calmed toward the seated head
    if (tex?.[i]) {
      const k = 0.65 * (1 - calm * 0.6) * headGain * headK;
      for (const name of ['neck', 'head', 'gaze']) p.dirs[ix(name)] = blendDir(p.dirs[ix(name)], relHead(tex, i, ix(name), base), k);
      const f = tex[i].face;
      p.face.browUp = f.browUp * (1 - calm * 0.5);
      p.face.browTilt = f.browTilt * 0.6;
      p.face.smile = 0.12 + f.smile * 0.5;
      p.face.lidLow = 0.1 + f.lidLow * 0.5;
      p.face.gazeX = f.gazeX * 0.4;
      p.face.gazeY = 0.05 + f.gazeY * 0.4;
      p.face.jaw = f.jaw;
    }
    // nods (down 5° and back over ~0.8 s)
    let nod = 0;
    for (const f of nods) { const t = (i - f) / (fps * 0.8); if (t >= 0 && t <= 1) nod += Math.sin(t * Math.PI) * 0.09 * headK; }
    for (const bt of beats) { const t = (i - bt.f + 4) / 8; if (t >= 0 && t <= 1) nod += Math.sin(t * Math.PI) * bt.a * headGain * headK; }
    let glance = 0;
    for (const f of glances) { const t = (i - f) / (fps * 1.6); if (t >= 0 && t <= 1) glance = Math.max(glance, Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (t > 0.7 ? (1 - t) / 0.3 : 1)); }
    nod += glance * 0.12;
    // tiny lean-in on each gesture stroke
    let lean = 0;
    for (const g of plan) { if (g.accent) continue; const t = (i - g.start) / (g.end - g.start); if (t >= 0 && t <= 1) lean += Math.sin(t * Math.PI) * 0.03 * g.amp * bodyK; }
    // feelings: the beat's slow baseline, plus each accent at full strength. Eyes lead (2 frames), then the head
    // (1 frame), then the body and hand, so the look lands first
    const bl = baseline(i);
    let fLean = bl.f.lean * bl.w, fCurl = bl.f.curl * bl.w, fPitch = bl.f.pitch * bl.w, fRoll = bl.f.roll * bl.w;
    const face = { w: bl.w, f: bl.f, eyeW: bl.w };
    for (const g of accents) {
      const f = FEEL[g.accent!.emotion], k = g.accent!.intensity;
      const body = clamp(accentEnv(g, i), -0.2, 1.1) * k, headW = clamp(accentEnv(g, i + 1), -0.2, 1.1) * k, eyeW = clamp(accentEnv(g, i + 2), 0, 1) * k;
      fLean += f.lean * body * bodyK;
      fCurl += f.curl * body * bodyK;
      fPitch += f.pitch * headW;
      fRoll += f.roll * headW;
      if (eyeW > face.eyeW) { face.eyeW = eyeW; face.w = Math.max(face.w, headW); face.f = f; }
    }
    lean += fLean;
    leanOut[i] = lean;
    spineOut[i] = lean * 0.7 + fCurl - 0.012 * b + 0.012 * bodyK * Math.sin((i / fps) * 0.21 + 0.7);
    for (const name of ['head', 'gaze']) p.dirs[ix(name)] = n3(rotX(p.dirs[ix(name)], nod + lean * 0.5 * headK + fPitch));
    p.dirs[ix('spine3')] = n3(rotX(p.dirs[ix('spine3')], lean));
    // a slow, small head roll so a still narrator never looks frozen
    p.dirs[ix('head')] = n3(rotZ(p.dirs[ix('head')], 0.025 * headK * Math.sin((i / fps) * 0.37 + 1.3) + fRoll));

    // address the viewer; read the page during glances
    p.face.gazeX = (p.face.gazeX ?? 0) * (1 - glance) + 0.3 * glance;
    p.face.gazeY = (p.face.gazeY ?? 0) * (1 - glance) + 0.75 * glance;
    // sleepy lids + blinks
    // heavy, gentle lids (a sleep narrator never stares)
    p.face.lidTop = 0.34 + calm * 0.2;
    for (const e of events) if (e.kind === 'pause') { const t = (i - e.frame) / 11; if (t >= 0 && t <= 1) p.face.lidTop = Math.max(p.face.lidTop, 0.45 + 0.15 * Math.sin(t * Math.PI)); }
    for (const f of blinks) { const t = (i - f) / (fps * 0.3); if (t >= 0 && t <= 1) p.face.lidTop = Math.max(p.face.lidTop, Math.sin(t * Math.PI)); }

    // the feeling on the face: brows, lids (blinks still win), gaze, smile
    if (face.w > 0 || face.eyeW > 0) {
      const f = face.f, w = clamp(face.w, 0, 1), we = clamp(face.eyeW, 0, 1);
      p.face.browUp = (p.face.browUp ?? 0) * (1 - w) + f.brow * w;
      p.face.browTilt = (p.face.browTilt ?? 0) * (1 - w) + f.tilt * w;
      p.face.smile = (p.face.smile ?? 0) * (1 - w) + f.smile * w;
      const blink = blinks.some((b) => i >= b && i <= b + fps * 0.3);
      if (!blink) p.face.lidTop = p.face.lidTop * (1 - we) + f.lid * we;
      p.face.gazeX = (p.face.gazeX ?? 0) * (1 - we) + f.gaze[0] * we;
      p.face.gazeY = (p.face.gazeY ?? 0) * (1 - we) + f.gaze[1] * we;
    }
    // arms: lap rest, plus gestures
    const wrist = { L: [...lap.L] as V3, R: [...lap.R] as V3 };
    const open = { L: 0.15, R: 0.15 };
    const snip: { s: 'L' | 'R'; dirs: V3[]; first: V3[]; w: number }[] = [];
    let gestL = 0;
    for (const g of plan) {
      if (i < g.start || i > g.end) continue;
      if (g.snippet) {
        const k = i - g.start;
        const w = ease(k / Math.max(1, g.stroke * 0.6)) * ease((g.end - i) / (fps * 0.4)) * Math.min(1, g.amp * 1.8);
        snip.push({ s: g.snippet.side, dirs: g.snippet.frames[Math.min(g.snippet.frames.length - 1, k)], first: g.snippet.frames[0], w });
        continue;
      }
      const sh = g.shape!;
      // prep → stroke (overshoot a little, then settle) → hold → retract
      const envAt = (j: number) => (g.accent ? accentEnv(g, j) : j <= g.stroke ? ease((j - g.start) / (g.stroke - g.start)) : 1 - ease((j - g.stroke - (sh.beat ? 1 : 4)) / Math.max(1, g.end - g.stroke - 4)));
      const env = envAt(i);
      if (g.side !== 'R') {
        gestL = Math.max(gestL, env * g.amp);
        nearG[i] = Math.max(nearG[i], env * (g.accent ? 1 : sh.name === 'small' ? 0.3 : sh.name === 'beat' ? 0.6 : 1) * g.gain);
      }
      // during the hold the hand never freezes: slow drift (~0.5 Hz)
      // held feelings breathe slower (sustain) instead of freezing
      const drift = i > g.stroke ? env * Math.sin((i / fps) * Math.PI / (g.accent ? 1.6 * sustain : 1) + g.stroke) * 2.5 : 0;
      const settle = !g.accent && i > g.stroke ? Math.exp(-(i - g.stroke) / (fps * 0.12)) * 0.12 : 0;
      const beatDip = sh.beat && i >= g.stroke ? Math.sin(clamp((i - g.stroke) / (fps * 0.18)) * Math.PI) * 9 : 0;
      for (const s of g.side === 'both' ? (['L', 'R'] as const) : [g.side]) {
        const k = s === 'L' ? 1 : -1;
        const a = env * g.amp * (1 + settle);
        const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, env))) * (1 - env) * 1.8 * g.amp;
        if (opts.book) {
          // the near hand leaves the book's near edge and rises up and out to that side, palm up, beside the
          // book (never across it); small gestures are wrist-sized
          const size = g.accent ? g.gain : sh.name === 'small' ? 0.35 : sh.name === 'beat' ? 0.6 : 1;
          wrist[s] = [wrist[s][0] + 26 * size * a + 4 * arc + drift, wrist[s][1] - 44 * size * a + beatDip * g.amp - 8 * arc + drift * 0.6, wrist[s][2] + 8 * size * a];
        } else {
          wrist[s] = [wrist[s][0] + sh.peak[0] * k * a + k * 6 * arc + drift, wrist[s][1] + sh.peak[1] * a + beatDip * g.amp - 10 * arc + drift * 0.6, wrist[s][2] + sh.peak[2] * a];
        }
        // fingers open 2 frames after the arm leads, and relax 3 frames after the wrist on the way back
        const late = i <= g.stroke ? ease((i - 2 - g.start) / (g.stroke - g.start)) : envAt(i - 3);
        open[s] = Math.max(open[s], 0.15 + (sh.open - 0.15) * late);
      }
    }
    // the body takes part: the gesturing shoulder lifts a touch and the chest turns 2-3° toward it
    if (gestL > 0) {
      const c = p.dirs[ix('clavicle.L')];
      p.dirs[ix('clavicle.L')] = n3([c[0], c[1] - 0.09 * gestL, c[2] - 0.04 * gestL]);
      p.dirs[ix('spine3')] = n3(rotZ(p.dirs[ix('spine3')], 0.045 * gestL));
    }
    for (const s of ['L', 'R'] as const) {
      solveArm(p, s, wrist[s]);
      handShape(p, s, open[s]);
    }
    for (const sn of snip) {
      // captured snippet: its MOTION (rotation of each bone since the snippet's first frame) on top of the
      // lap pose, so a speaker with their hands at chest height still gestures from our lap; exaggerated 1.6×
      // (nlerp past 1 extrapolates), since captured talking-head gestures are small
      ARM_BONES(sn.s).forEach((bi, k) => (p.dirs[bi] = blendDir(p.dirs[bi], rotateBetween(p.dirs[bi], sn.first[k], sn.dirs[k]), sn.w * 1.6)));
    }
    out.push(p);
  }
  return {
    poses: out,
    breath,
    nearGesture: nearG,
    lean: leanOut,
    spine: spineOut,
    events,
    gestures: plan.map((g) => ({ stroke: g.stroke, side: g.side, kind: g.snippet ? `capture:${g.snippet.source}` : g.shape!.name })),
  };
}

/** a captured speaker's head motion relative to their own average (their camera framing is removed) */
const avgCache = new WeakMap<SkelPose[], Map<number, V3>>();
function relHead(tex: SkelPose[], i: number, bone: number, base: SkelPose): V3 {
  let m = avgCache.get(tex);
  if (!m) avgCache.set(tex, (m = new Map()));
  if (!m.has(bone)) {
    const s: V3 = [0, 0, 0];
    for (const p of tex) { s[0] += p.dirs[bone][0]; s[1] += p.dirs[bone][1]; s[2] += p.dirs[bone][2]; }
    m.set(bone, n3(s));
  }
  return rotateBetween(tex[i].dirs[bone], m.get(bone)!, base.dirs[bone]);
}

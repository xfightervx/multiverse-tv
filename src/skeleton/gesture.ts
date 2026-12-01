/**
 * Gestures without the narrator's own capture data. Audio decides WHEN (prosodic events), the captured
 * speakers decide WHAT a gesture looks like:
 *   - `speechEvents`: stressed syllables (loudness + pitch prominence), pause starts, phrase starts.
 *   - `mineGestures`: cut 1–1.5 s hand-gesture snippets from capture wherever a hand was really tracked,
 *     centred on the stroke (the wrist-speed peak), mirrored so every gesture exists for both hands.
 */
import { fk } from './project';
import { BONES, BONE_INDEX, type SkelPose, type V3 } from './topology';
import type { AudioFeatures } from './audio';

export interface SpeechEvent {
  frame: number;
  kind: 'stress' | 'pause' | 'phrase';
  /** stress: prominence z-score; pause: length in frames */
  strength: number;
}

const smooth = (x: ArrayLike<number>, w: number) => Float32Array.from(x as ArrayLike<number>, (_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(x.length - 1, i + w); j++) { s += x[j]; c++; } return s / c; });
function z(x: Float32Array, mask: (i: number) => boolean): Float32Array {
  let m = 0, c = 0;
  x.forEach((v, i) => { if (mask(i)) { m += v; c++; } });
  m /= c || 1;
  let s = 0;
  x.forEach((v, i) => { if (mask(i)) s += (v - m) ** 2; });
  s = Math.sqrt(s / (c || 1)) || 1;
  return x.map((v) => (v - m) / s);
}

export function speechEvents(feats: AudioFeatures, fps: number, opts: { minGap?: number; threshold?: number } = {}): SpeechEvent[] {
  const n = feats.length;
  const speaking = (i: number) => feats[i][6] > 0 || feats[i][7] > 0;
  const voiced = (i: number) => feats[i][4] > 0;
  const loud = z(smooth(feats.map((f) => f[0]), 1), speaking);
  const pitch = z(smooth(feats.map((f) => f[2]), 1), voiced);
  const prom = Float32Array.from({ length: n }, (_, i) => (voiced(i) ? loud[i] + 0.7 * pitch[i] : -9));
  const out: SpeechEvent[] = [];
  const win = Math.round(fps * 0.6);
  const thr = opts.threshold ?? 1.2;
  for (let i = 0; i < n; i++) {
    if (prom[i] < thr) continue;
    let peak = true;
    for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win) && peak; j++) if (prom[j] > prom[i]) peak = false;
    if (peak) out.push({ frame: i, kind: 'stress', strength: prom[i] });
  }
  for (let i = 1; i < n; i++) {
    if (speaking(i - 1) && !speaking(i)) {
      let len = 0;
      while (i + len < n && !speaking(i + len)) len++;
      if (len >= fps * 0.25) out.push({ frame: i, kind: 'pause', strength: len });
    }
    if (!speaking(i - 1) && speaking(i)) out.push({ frame: i, kind: 'phrase', strength: 1 });
  }
  return out.sort((a, b) => a.frame - b.frame);
}

const ARM_BONES = (s: 'L' | 'R') => BONES.map((b, i) => ({ b, i })).filter(({ b }) => b.name === `upperArm.${s}` || b.name === `foreArm.${s}` || b.chain === (s === 'L' ? 'handL' : 'handR')).map(({ i }) => i);

export interface Gesture {
  side: 'L' | 'R';
  /** per frame, directions for the side's upper arm, forearm and hand bones (ARM_BONES order) */
  frames: V3[][];
  /** frame index of the stroke inside `frames` */
  stroke: number;
  /** how far the wrist travels, in character units */
  size: number;
  source: string;
}

/** wrist position relative to the chest, per frame (character units) */
export function wristTrack(poses: SkelPose[], side: 'L' | 'R'): V3[] {
  return poses.map((p) => {
    const j = fk(p).joints;
    const w = j[`wrist.${side}`], c = j.chest;
    return [w[0] - c[0], w[1] - c[1], w[2] - c[2]];
  });
}

export function wristSpeed(track: V3[]): Float32Array {
  return smooth(track.map((p, i) => (i ? Math.hypot(p[0] - track[i - 1][0], p[1] - track[i - 1][1], p[2] - track[i - 1][2]) : 0)), 1);
}

export function mineGestures(name: string, poses: SkelPose[], tracked: { L: boolean[]; R: boolean[] }, fps: number): Gesture[] {
  const out: Gesture[] = [];
  const pre = Math.round(fps * 0.6), post = Math.round(fps * 0.75);
  for (const side of ['L', 'R'] as const) {
    const tr = wristTrack(poses, side);
    const sp = wristSpeed(tr);
    const ok = tracked[side];
    let last = -99;
    for (let i = pre; i < poses.length - post; i++) {
      // the stroke itself must be tracked; around it, 70% is enough (gaps are held from the last tracked frame)
      let core = true, count = 0;
      for (let k = i - 3; k <= i + 3 && core; k++) core = ok[k];
      for (let k = i - pre; k <= i + post; k++) if (ok[k]) count++;
      if (!core || count < (pre + post + 1) * 0.7 || i - last < pre + post) continue;
      let peak = true;
      for (let k = i - 4; k <= i + 4 && peak; k++) if (sp[k] > sp[i]) peak = false;
      if (!peak || sp[i] < 2) continue;
      const seg = tr.slice(i - pre, i + post + 1);
      const size = Math.max(...seg.map((p) => Math.hypot(p[0] - seg[0][0], p[1] - seg[0][1], p[2] - seg[0][2])));
      if (size < 12 || size > 90) continue; // too small to read, or a tracking jump
      const bones = ARM_BONES(side);
      let held = poses[i];
      const frames = poses.slice(i - pre, i + post + 1).map((p, k) => {
        if (ok[i - pre + k]) held = p;
        return bones.map((b) => [...held.dirs[b]] as V3);
      });
      out.push({ side, frames, stroke: pre, size, source: name });
      last = i;
    }
  }
  // mirror: every gesture also exists on the other hand
  const mirrored = out.map((g) => ({ ...g, side: (g.side === 'L' ? 'R' : 'L') as 'L' | 'R', frames: g.frames.map((f) => f.map((d) => [-d[0], d[1], d[2]] as V3)), source: g.source + ' (mirrored)' }));
  return [...out, ...mirrored];
}

export { ARM_BONES };
export const boneIx = (name: string) => BONE_INDEX.get(name)!;

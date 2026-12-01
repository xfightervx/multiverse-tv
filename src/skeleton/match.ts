/**
 * Audio → motion, version 1: motion matching over captured monologue data.
 * The library is (audio features, skeleton pose) per frame from real recordings. For new narration audio,
 * every half second we search the library for the stretch whose speech features best match the upcoming
 * speech, with a cost for pose discontinuity, then crossfade into it. The motion is always real human
 * motion; what the audio decides is WHICH motion, i.e. the timing of nods, tilts, brow raises and shrugs.
 * A learned model (MLP/GRU on the same features) can replace `search` later without changing the data.
 */
import { blendDir } from './retarget';
import { BONE_INDEX, type FaceControls, type SkelPose } from './topology';
import type { AudioFeatures } from './audio';

export interface MotionLibrary {
  fps: number;
  feats: AudioFeatures;
  poses: SkelPose[];
  /** frames where a person was actually captured */
  valid: boolean[];
  /** optional head-motion energy, already normalised per speaker (see joinClips); computed if absent */
  energy?: Float32Array;
}

const KEY_BONES = ['head', 'gaze', 'neck', 'spine3', 'clavicle.L', 'clavicle.R', 'upperArm.L', 'upperArm.R', 'foreArm.L', 'foreArm.R'].map((b) => BONE_INDEX.get(b)!);
const FW = [1.2, 0.8, 1.0, 0.6, 0.4, 1.0, 0.6, 0.8];

function poseDist(a: SkelPose, b: SkelPose): number {
  let s = 0;
  for (const i of KEY_BONES) {
    const p = a.dirs[i];
    const q = b.dirs[i];
    s += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  }
  return s;
}

function featDist(lib: AudioFeatures, s: number, q: AudioFeatures, j: number, len: number): number {
  let d = 0;
  for (let w = 0; w < len; w++) {
    const a = lib[s + w];
    const b = q[Math.min(q.length - 1, j + w)];
    for (let k = 0; k < a.length; k++) d += FW[k] * (a[k] - b[k]) ** 2;
  }
  return d / len;
}

function blendPose(a: SkelPose, b: SkelPose, k: number): SkelPose {
  const face = { ...a.face };
  for (const key of Object.keys(face) as (keyof FaceControls)[]) face[key] = a.face[key] * (1 - k) + b.face[key] * k;
  return { dirs: a.dirs.map((d, i) => blendDir(d, b.dirs[i], k)), face };
}

export interface MatchOptions {
  /** frames per matched chunk (0.53 s at 15 fps) */
  chunk?: number;
  /** crossfade frames */
  fade?: number;
  /** weight of pose continuity vs audio fit */
  continuity?: number;
  /** don't reuse a library stretch within this many frames of the last pick (keeps it from looping) */
  noRepeat?: number;
}

/** z-normalise features with the library's statistics (so no single feature's scale dominates) */
function normalizer(feats: AudioFeatures) {
  const d = feats[0].length;
  const mu = new Float32Array(d), sd = new Float32Array(d);
  for (const f of feats) for (let k = 0; k < d; k++) mu[k] += f[k] / feats.length;
  for (const f of feats) for (let k = 0; k < d; k++) sd[k] += (f[k] - mu[k]) ** 2 / feats.length;
  for (let k = 0; k < d; k++) sd[k] = Math.sqrt(sd[k]) || 1;
  return (fs: AudioFeatures) => fs.map((f) => Float32Array.from(f, (v, k) => (v - mu[k]) / sd[k]));
}

/** head motion energy per frame, smoothed (what the regression predicts from speech) */
export function motionEnergy(poses: SkelPose[], w = 7): Float32Array {
  const h = BONE_INDEX.get('head')!, g = BONE_INDEX.get('gaze')!;
  const raw = poses.map((p, i) => (i ? Math.hypot(...p.dirs[h].map((v, k) => v - poses[i - 1].dirs[h][k])) + Math.hypot(...p.dirs[g].map((v, k) => v - poses[i - 1].dirs[g][k])) : 0));
  return Float32Array.from(raw, (_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(raw.length - 1, i + w); j++) { s += raw[j]; c++; } return s / c; });
}

/** windowed features: mean of each feature over [i-back, i+ahead] (speech context, including look-ahead) */
function windowed(fs: AudioFeatures, back = 4, ahead = 8): AudioFeatures {
  return fs.map((_, i) => {
    const out = new Float32Array(fs[0].length);
    let c = 0;
    for (let j = Math.max(0, i - back); j <= Math.min(fs.length - 1, i + ahead); j++) { for (let k = 0; k < out.length; k++) out[k] += fs[j][k]; c++; }
    return out.map((v) => v / c);
  });
}

/** ridge regression: windowed speech features → head motion energy (fit on the library) */
function fitEnergy(X: AudioFeatures, y: Float32Array, valid: boolean[], lambda = 1): (x: Float32Array) => number {
  const d = X[0].length + 1;
  const A = Array.from({ length: d }, () => new Float64Array(d));
  const bv = new Float64Array(d);
  X.forEach((x, i) => {
    if (!valid[i]) return;
    const xv = [...x, 1];
    for (let a = 0; a < d; a++) { bv[a] += xv[a] * y[i]; for (let c = 0; c < d; c++) A[a][c] += xv[a] * xv[c]; }
  });
  for (let a = 0; a < d - 1; a++) A[a][a] += lambda;
  // Gauss-Jordan solve
  const M = A.map((row, i) => [...row, bv[i]]);
  for (let c = 0; c < d; c++) {
    let p = c;
    for (let r = c + 1; r < d; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const pv = M[c][c] || 1e-9;
    for (let k = c; k <= d; k++) M[c][k] /= pv;
    for (let r = 0; r < d; r++) if (r !== c) { const f = M[r][c]; for (let k = c; k <= d; k++) M[r][k] -= f * M[c][k]; }
  }
  const wv = M.map((row) => row[d]);
  return (x) => x.reduce((s, v, k) => s + v * wv[k], wv[d - 1]);
}

export function matchMotion(lib: MotionLibrary, query: AudioFeatures, opts: MatchOptions = {}): SkelPose[] {
  const chunk = opts.chunk ?? 8;
  const fade = opts.fade ?? 3;
  const lam = opts.continuity ?? 0.25;
  const noRepeat = opts.noRepeat ?? 20;
  const nz = normalizer(lib.feats);
  const libW = windowed(nz(lib.feats));
  const qW = windowed(nz(query));
  const energy = lib.energy ?? motionEnergy(lib.poses);
  const predict = fitEnergy(libW, energy, lib.valid);
  let emu = 0, ec = 0;
  energy.forEach((e, i) => { if (lib.valid[i]) { emu += e; ec++; } });
  emu /= ec || 1;
  let esd = 0;
  energy.forEach((e, i) => { if (lib.valid[i]) esd += (e - emu) ** 2 / ec; });
  esd = Math.sqrt(esd) || 1;
  lib = { ...lib, feats: libW };
  query = qW;
  const starts: number[] = [];
  for (let s = 0; s + chunk + fade < lib.poses.length; s++) {
    let ok = true;
    for (let w = 0; w < chunk + fade && ok; w++) ok = lib.valid[s + w];
    if (ok) starts.push(s);
  }
  const out: SkelPose[] = [];
  let cur = -1;
  let lastPicks: number[] = [];
  for (let j = 0; j < query.length; j += chunk) {
    let best = starts[0];
    let bestCost = Infinity;
    const here = out.length ? out[out.length - 1] : lib.poses[starts[0]];
    for (const s of starts) {
      if (lastPicks.some((p) => Math.abs(p - s) < noRepeat) && s !== cur) continue;
      // audio fit + "does this stretch move as much as the speech says it should" + continuity
      const want = predict(query[Math.min(query.length - 1, j + (chunk >> 1))]);
      const eDiff = (energy[s + (chunk >> 1)] - want) / esd;
      const cost = featDist(lib.feats, s, query, j, chunk) * 0.15 + 1.2 * eDiff * eDiff + lam * poseDist(here, lib.poses[s]) - (s === cur ? 0.15 : 0);
      if (cost < bestCost) { bestCost = cost; best = s; }
    }
    lastPicks = [...lastPicks.slice(-6), best];
    for (let w = 0; w < chunk && j + w < query.length; w++) {
      const target = lib.poses[best + w];
      const k = Math.min(1, (w + 1) / (fade + 1));
      out.push(out.length && w < fade ? blendPose(out[out.length - 1], target, k) : target);
    }
    cur = best + chunk;
  }
  return out;
}

/** sleep-story delivery: shrink every movement toward the clip's average pose, keep the face alive */
export function calm(poses: SkelPose[], amount = 0.5): SkelPose[] {
  if (!poses.length) return poses;
  const mean = poses[0].dirs.map((_, i) => {
    const s = poses.reduce((acc, p) => [acc[0] + p.dirs[i][0], acc[1] + p.dirs[i][1], acc[2] + p.dirs[i][2]], [0, 0, 0]);
    return blendDir(s as [number, number, number], s as [number, number, number], 0);
  });
  return poses.map((p) => ({ dirs: p.dirs.map((d, i) => blendDir(mean[i], d, 1 - amount)), face: p.face }));
}

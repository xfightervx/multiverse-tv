/**
 * Hold-out check for audio→motion. Leave-one-video-out when given several captures (each video is tested
 * with a library built from all the others), else a 75/25 split of one capture.
 *   npx tsx scripts/skeleton-eval.ts <capture-dir | parent-dir | a,b,c>
 */
import { BONE_INDEX, type SkelPose } from '../../src/skeleton/topology';
import { matchMotion, type MotionLibrary } from '../../src/skeleton/match';
import { captureDirs, joinClips, loadClip, type ClipData } from '../lib/library';

const clips = captureDirs(process.argv[2]).map(loadClip).filter((c) => c.valid.filter(Boolean).length > 60);
const head = BONE_INDEX.get('head')!;
const speed = (ps: SkelPose[]) => ps.map((p, i) => (i ? Math.hypot(...p.dirs[head].map((v, k) => v - ps[i - 1].dirs[head][k])) : 0));
const sm = (x: number[], w = 15) => x.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j < Math.min(x.length, i + w); j++) { s += x[j]; c++; } return s / c; });
const corr = (a: number[], b: number[]) => {
  const k = Math.min(a.length, b.length);
  if (k < 10) return 0;
  const ma = a.slice(0, k).reduce((x, y) => x + y, 0) / k, mb = b.slice(0, k).reduce((x, y) => x + y, 0) / k;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < k; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return sab / Math.sqrt(saa * sbb || 1);
};
function score(lib: MotionLibrary, test: ClipData) {
  const gen = matchMotion(lib, test.feats);
  const T = sm(speed(test.poses)), G = sm(speed(gen)), L = sm(test.feats.map((f) => f[0]));
  const keep = (x: number[]) => x.filter((_, i) => test.valid[i]);
  const tv = keep(T), gv = keep(G);
  let base = 0;
  for (let r = 0; r < 10; r++) { const off = 15 + Math.floor(Math.random() * Math.max(1, gv.length - 30)); base += corr(tv, [...gv.slice(off), ...gv.slice(0, off)]) / 10; }
  return { gen: corr(tv, gv), base, loud: corr(tv, keep(L)), n: tv.length };
}
const rows: { name: string; gen: number; base: number; loud: number; n: number }[] = [];
if (clips.length > 1) {
  for (let i = 0; i < clips.length; i++) {
    const lib = joinClips(clips.filter((_, j) => j !== i));
    rows.push({ name: clips[i].name, ...score(lib, clips[i]) });
  }
} else {
  const c = clips[0];
  const split = Math.floor(c.poses.length * 0.75);
  const lib: MotionLibrary = { fps: c.fps, feats: c.feats.slice(0, split), poses: c.poses.slice(0, split), valid: c.valid.slice(0, split) };
  rows.push({ name: c.name, ...score(lib, { ...c, feats: c.feats.slice(split), poses: c.poses.slice(split), valid: c.valid.slice(split) }) });
}
const w = rows.reduce((s, r) => s + r.n, 0);
const avg = (k: 'gen' | 'base' | 'loud') => rows.reduce((s, r) => s + r[k] * r.n, 0) / w;
for (const r of rows) console.log(`${r.name.slice(0, 44).padEnd(44)} r=${r.gen.toFixed(2)}  baseline ${r.base.toFixed(2)}  loudness ${r.loud.toFixed(2)}  (${(r.n / 15).toFixed(0)} s)`);
console.log(`\nweighted mean over ${(w / 15 / 60).toFixed(1)} min of held-out speech: generated↔real head activity r=${avg('gen').toFixed(2)} (baseline ${avg('base').toFixed(2)}, loudness alone ${avg('loud').toFixed(2)})`);

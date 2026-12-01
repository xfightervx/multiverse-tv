/**
 * Do the timing rules hold on real speakers? For every capture: average wrist speed (only where the hand
 * was tracked) near stressed syllables, and head speed near pauses, compared with the same speaker's
 * overall average and with randomly shifted event times.
 *   npx tsx scripts/skeleton-gesture-check.ts <capture dirs>
 */
import { speechEvents, wristSpeed, wristTrack, mineGestures } from '../../src/skeleton/gesture';
import { BONE_INDEX } from '../../src/skeleton/topology';
import { captureDirs, loadClip } from '../lib/library';

const clips = captureDirs(process.argv[2]).map(loadClip);
const head = BONE_INDEX.get('head')!;
type Acc = { near: number; nn: number; all: number; na: number; rnd: number; nr: number };
const acc = (): Acc => ({ near: 0, nn: 0, all: 0, na: 0, rnd: 0, nr: 0 });
const wrist = acc(), headP = acc();
let gestures = 0;
function tally(a: Acc, speed: Float32Array, ok: boolean[], frames: number[], lo: number, hi: number) {
  const n = speed.length;
  // per-speaker normalisation: divide by this clip's mean so loud movers don't dominate
  let m = 0, c = 0;
  for (let i = 0; i < n; i++) if (ok[i]) { m += speed[i]; c++; }
  if (c < 30) return;
  m /= c;
  a.all += c; a.na += c;
  const window = (f: number) => { let s = 0, k = 0; for (let i = f + lo; i <= f + hi; i++) if (i >= 0 && i < n && ok[i]) { s += speed[i] / m; k++; } return k ? s / k : NaN; };
  for (const f of frames) { const v = window(f); if (!isNaN(v)) { a.near += v; a.nn++; } }
  for (let r = 0; r < 20; r++) for (let e = 0; e < frames.length; e++) { const v = window(Math.floor(Math.random() * n)); if (!isNaN(v)) { a.rnd += v; a.nr++; } }
}
for (const c of clips) {
  const ev = speechEvents(c.feats, c.fps);
  const stress = ev.filter((e) => e.kind === 'stress').map((e) => e.frame);
  const pause = ev.filter((e) => e.kind === 'pause').map((e) => e.frame);
  for (const s of ['L', 'R'] as const) tally(wrist, wristSpeed(wristTrack(c.poses, s)), c.hands[s], stress, -6, 1);
  const hs = Float32Array.from(c.poses, (p, i) => (i ? Math.hypot(...p.dirs[head].map((v, k) => v - c.poses[i - 1].dirs[head][k])) : 0));
  tally(headP, hs, c.valid, pause, -4, 3);
  gestures += mineGestures(c.name, c.poses, c.hands, c.fps).length / 2;
}
const show = (label: string, a: Acc) => console.log(`${label}: ${(a.near / a.nn).toFixed(2)}× the speaker's average near events (random times: ${(a.rnd / a.nr).toFixed(2)}×), ${a.nn} events`);
show('wrist speed around stressed syllables (0.4 s before → stroke)', wrist);
show('head speed around pause starts', headP);
console.log(`gesture snippets mined: ${gestures} (×2 with mirroring)`);

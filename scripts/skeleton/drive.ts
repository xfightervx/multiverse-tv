/**
 * Drive the vector skeleton from narration audio.
 *   npx tsx scripts/skeleton-drive.ts <capture-dirs> <narration.wav> <name> [--calm 0.55] [--seed 1] [--raw]
 * Default: the layered narrator performance (`src/skeleton/narrate.ts`: seated, breathing, prosody-timed
 * gestures, head texture matched from the captures). --raw = plain motion matching (the old v1).
 * Output: director/videos/<name>.mp4 (45° hero view + front view, every bone a vector, event timeline, audio).
 */
import { join, resolve } from 'node:path';
import { readWav } from '../../src/director/wav';
import { audioFeatures } from '../../src/skeleton/audio';
import { calm, matchMotion } from '../../src/skeleton/match';
import { mineGestures } from '../../src/skeleton/gesture';
import { narrate } from '../../src/skeleton/narrate';
import { captureDirs, joinClips, loadClip } from '../lib/library';
import { drawSkeleton } from '../../src/skeleton/draw';
import { renderFrames } from '../lib/frames';

const ROOT = process.cwd();
const [capArg, wavArg, name] = process.argv.slice(2);
const flag = (k: string, d: number) => (process.argv.includes(k) ? +process.argv[process.argv.indexOf(k) + 1] : d);
const clips = captureDirs(capArg).map(loadClip);
const lib = joinClips(clips);
const fps = lib.fps;
console.log(`library: ${clips.length} captures, ${(lib.valid.filter(Boolean).length / fps / 60).toFixed(1)} min of usable motion`);
const narr = readWav(resolve(wavArg));
const q = audioFeatures(narr.samples, narr.sampleRate, fps);
const texture = matchMotion(lib, q);
let poses = calm(texture, flag('--calm', 0.35));
let timeline = '';
if (!process.argv.includes('--raw')) {
  const snippets = clips.flatMap((c) => mineGestures(c.name, c.poses, c.hands, fps));
  const perf = narrate(q, fps, { calm: flag('--calm', 0.55), seed: flag('--seed', 1), texture, snippets });
  poses = perf.poses;
  const X = (f: number) => 40 + (f / q.length) * 1200;
  timeline = perf.events.map((e) => e.kind === 'pause'
    ? `<rect x="${X(e.frame).toFixed(1)}" y="664" width="${((e.strength / q.length) * 1200).toFixed(1)}" height="10" fill="#3a5a8a"/>`
    : e.kind === 'stress' ? `<line x1="${X(e.frame).toFixed(1)}" y1="676" x2="${X(e.frame).toFixed(1)}" y2="688" stroke="#ffd166" stroke-width="2"/>` : '').join('')
    + perf.gestures.map((g) => `<circle cx="${X(g.stroke).toFixed(1)}" cy="700" r="5" fill="#f72585"/><text x="${(X(g.stroke) + 7).toFixed(1)}" y="704" font-size="10" font-family="monospace" fill="#f9a">${g.kind.startsWith('capture') ? 'capture' : g.kind}</text>`).join('');
  console.log(`${perf.events.filter((e) => e.kind === 'stress').length} stresses, ${perf.events.filter((e) => e.kind === 'pause').length} pauses, ${perf.gestures.length} gestures: ${perf.gestures.map((g) => `${g.kind.split(':')[0]}@${g.stroke}`).join(' ')}`);
  console.log(`gesture snippets available from capture: ${snippets.length}`);
}
console.log(`${(q.length / fps).toFixed(1)} s of narration → ${poses.length} poses`);
await renderFrames({
  root: ROOT, outDir: join(ROOT, '.cache/mocap/drive-frames'), mp4: join(ROOT, 'director/videos', `${name}.mp4`), n: poses.length, fps, audio: resolve(wavArg),
  svg: (i) => {
    const level = q[Math.min(q.length - 1, i)][0];
    const X = 40 + (i / q.length) * 1200;
    return `<rect width="1280" height="720" fill="#151821"/>
      <g>${drawSkeleton(poses[i], { yaw: 45, pitch: 8, scale: 1.9, x: 470, y: 430 }, { labels: false })}</g>
      <g>${drawSkeleton(poses[i], { yaw: 0, pitch: 8, scale: 0.8, x: 1000, y: 310 })}</g>
      <text x="40" y="44" font-family="monospace" font-size="16" fill="#ffd166">narrator skeleton · seated · driven by narration audio · t=${(i / fps).toFixed(2)}s</text>
      <rect x="40" y="60" width="200" height="8" fill="#2a2d3a"/><rect x="40" y="60" width="${(level * 200).toFixed(0)}" height="8" fill="#80ed99"/>
      <text x="250" y="68" font-family="monospace" font-size="11" fill="#aab">voice loudness</text>
      ${timeline}${timeline ? `<line x1="${X.toFixed(1)}" y1="658" x2="${X.toFixed(1)}" y2="712" stroke="#fff" stroke-width="1"/>
      <text x="40" y="652" font-family="monospace" font-size="10" fill="#aab">pauses (blue) · stressed syllables (yellow) · gesture strokes (pink)</text>` : ''}`;
  },
});
process.exit(0);

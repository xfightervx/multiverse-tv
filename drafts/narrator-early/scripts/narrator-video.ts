/**
 * The narrator, drawn: vector-skeleton performance (narrate.ts) → house-style rig (torig.ts) in the reading room,
 * lit by the floor lamp, lip-synced to the narration.
 *   npx tsx scripts/narrator-video.ts <capture-dirs> <narration.wav> <name> [--calm 0.55] [--seed 1] [--frames 0,40,80]
 *   --body: the one-continuous-body renderer (src/narrator/body.ts) instead of the part rig
 * Output: director/videos/<name>.mp4 (or, with --frames, just those frames as PNGs in .cache/narrator/frames/).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readWav } from '../src/director/wav';
import { buildSpeechTrack } from '../src/engine/lipsync/tokenize';
import { drawNarratorBody } from '../src/narrator/body';
import { roomBack, roomFront, roomLayout } from '../src/narrator/room';
import { renderRig, rigFor } from '../src/rig';
import { RIG_CSS } from '../src/rig/render';
import type { FigureDesign, Pose } from '../src/scene/design';
import { audioFeatures } from '../src/skeleton/audio';
import { mineGestures } from '../src/skeleton/gesture';
import { matchMotion } from '../src/skeleton/match';
import { narrate } from '../src/skeleton/narrate';
import { skelToRig } from '../src/skeleton/torig';
import { renderFrames } from './lib/frames';
import { captureDirs, joinClips, loadClip } from './lib/library';

const ROOT = process.cwd();
const [capArg, wavArg, name] = process.argv.slice(2);
const opt = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
const design = JSON.parse(readFileSync(join(ROOT, 'director/narrator/narrator.json'), 'utf8')) as FigureDesign;
const rig = rigFor(design);

const clips = captureDirs(capArg).map(loadClip);
const lib = joinClips(clips);
const fps = lib.fps;
const wav = readWav(resolve(wavArg));
const q = audioFeatures(wav.samples, wav.sampleRate, fps);
const perf = narrate(q, fps, {
  calm: +(opt('--calm') ?? 0.55), seed: +(opt('--seed') ?? 1),
  texture: matchMotion(lib, q), snippets: clips.flatMap((c) => mineGestures(c.name, c.poses, c.hands, fps)),
  book: process.argv.includes('--body') && !process.argv.includes('--no-book'),
});
const mouth = buildSpeechTrack(wav);
const mouthAt = (t: number) => { const i = Math.min(mouth.open.length - 1, Math.round(t * mouth.fps)); return { open: mouth.open[i], width: mouth.width[i], round: mouth.round[i], viseme: mouth.viseme[i] }; };
const rigPoses = perf.poses.map((p, i) => skelToRig(p, rig.build, mouthAt(i / fps)));
const oneBody = process.argv.includes('--body');
const L = roomLayout(oneBody ? drawNarratorBody(perf.poses[0], undefined, 'probe', { book: true }).seat : -rigPoses[0].hipY);
console.log(`${perf.gestures.length} gestures: ${perf.gestures.map((g) => `${g.kind.split(':')[0]}@${g.stroke}`).join(' ')}`);

const frame = (i: number) => {
  const t = i / fps;
  if (oneBody) {
    const b = drawNarratorBody(perf.poses[i], mouthAt(t), `nb${i}`, { book: !process.argv.includes('--no-book'), breath: perf.breath[i], prev: perf.poses[Math.max(0, i - 1)], gesture: perf.nearGesture[i] });
    // medium-wide shot: ~15% headroom, slippers and the lamp in frame, the narrator on the left third with his
    // eyes near the upper third; a very slow drift. Depth comes from value (a cool haze over the room), not blur.
    const z = 1.34 + 0.015 * Math.sin(t * 0.06), cx = 560 + 5 * Math.sin(t * 0.045);
    const cam = `translate(480 96) scale(${z.toFixed(4)}) translate(${(-cx).toFixed(2)} -222)`;
    // lamp light: a warm pool on the wall around the shade (screen blend), the far side of the room a step darker
    const lamp = `<defs><radialGradient id="lp" cx="${L.lamp.x}" cy="${L.lamp.y + 30}" r="260" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffb870" stop-opacity="0.18"/><stop offset="1" stop-color="#ffb870" stop-opacity="0"/></radialGradient>
      <linearGradient id="far" x1="0" x2="1" y1="0" y2="0"><stop offset="0.45" stop-color="#05060c" stop-opacity="0"/><stop offset="1" stop-color="#05060c" stop-opacity="0.18"/></linearGradient></defs>
      <rect x="-200" y="-200" width="1700" height="1100" fill="url(#lp)" style="mix-blend-mode:screen"/><rect x="-200" y="-200" width="1700" height="1100" fill="url(#far)"/>`;
    return `<g transform="${cam}">${roomBack(L, t)}<rect x="-200" y="-200" width="1700" height="1100" fill="#1b2440" opacity="0.2"/>${lamp}<g transform="translate(${L.x} ${L.y}) scale(${L.scale})">${b.svg}</g></g>${roomFront(L)}`;
  }
  const pose = { x: L.x, y: L.y, facing: 1, scale: L.scale, rot: 0, alpha: 1, rig: rigPoses[i] } as unknown as Pose;
  return `${RIG_CSS}${roomBack(L, t)}${renderRig(design, pose, 'nk', 0, { x: L.lamp.x, y: L.lamp.y, color: '#ffd8a0' })}${roomFront(L)}`;
};
const only = opt('--frames')?.split(',').map(Number);
await renderFrames({
  root: ROOT, outDir: join(ROOT, only ? '.cache/narrator/frames' : '.cache/narrator/video-frames'),
  mp4: join(ROOT, 'director/videos', `${name}${only ? '-frames' : ''}.mp4`),
  n: only ? only.length : rigPoses.length, fps, audio: only ? undefined : resolve(wavArg),
  svg: (i) => frame(only ? only[i] : i),
});
process.exit(0);

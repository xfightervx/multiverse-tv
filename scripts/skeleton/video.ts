/**
 * Debug video for the vector skeleton: source footage with the detected landmarks | the retargeted skeleton
 * (front view and the 45° hero view), every bone drawn as a vector, face controls as gauges.
 *   npx tsx scripts/skeleton-video.ts <capture-dir> <video> [seconds]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { retargetClip, type MocapFrame } from '../../src/skeleton/retarget';
import { drawSkeleton } from '../../src/skeleton/draw';
import { renderFrames } from '../lib/frames';

const ROOT = process.cwd();
const [capArg, video, secArg] = process.argv.slice(2);
const capDir = resolve(capArg);
const cap = JSON.parse(readFileSync(join(capDir, 'motion.json'), 'utf8')) as { fps: number; size: [number, number]; frames: (MocapFrame & { pose2d?: [number, number][] })[] };
const n = Math.min(cap.frames.length, Math.round((secArg ? +secArg : 30) * cap.fps));
const poses = retargetClip(cap.frames.slice(0, n), 0.45, cap.size);
const srcDir = join(capDir, 'src-frames');
if (!existsSync(join(srcDir, '00001.jpg'))) {
  mkdirSync(srcDir, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', video, '-t', String(n / cap.fps), '-vf', `fps=${cap.fps},scale=640:-2`, '-q:v', '4', join(srcDir, '%05d.jpg')]);
}
const EDGES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [0, 7], [0, 8]];
await renderFrames({
  root: ROOT, outDir: join(capDir, 'debug-frames'), mp4: join(ROOT, 'director/videos', 'skeleton-debug.mp4'), n, fps: cap.fps, audio: join(capDir, 'audio.wav'),
  svg: (i) => {
    const fr = cap.frames[i];
    const [w, h] = cap.size;
    const sy = 360 / h;
    const lm = fr.pose2d && fr.pose ? EDGES.filter(([a, b]) => fr.pose![a][3] > 0.5 && fr.pose![b][3] > 0.5).map(([a, b]) => `<line x1="${fr.pose2d![a][0] * w * sy}" y1="${fr.pose2d![a][1] * h * sy}" x2="${fr.pose2d![b][0] * w * sy}" y2="${fr.pose2d![b][1] * h * sy}" stroke="#7dff6a" stroke-width="3"/>`).join('') : '';
    return `<rect width="1280" height="720" fill="#151821"/>
      <image href="file://${join(srcDir, String(i + 1).padStart(5, '0'))}.jpg" x="0" y="0" width="${w * sy}" height="360"/>${lm}
      <text x="12" y="390" font-family="monospace" font-size="14" fill="#7dff6a">source + MediaPipe landmarks  t=${fr.t.toFixed(2)}s</text>
      <g>${drawSkeleton(poses[i], { yaw: 0, pitch: 4, scale: 1.25, x: 860, y: 330 })}</g>
      <g>${drawSkeleton(poses[i], { yaw: 45, pitch: 4, scale: 1.25, x: 1120, y: 330 }, { labels: false })}</g>
      <text x="760" y="700" font-family="monospace" font-size="14" fill="#ccd">front view</text><text x="1050" y="700" font-family="monospace" font-size="14" fill="#ccd">45° hero view</text>`;
  },
});
process.exit(0);

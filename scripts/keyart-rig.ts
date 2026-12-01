/**
 * Rig checks for the key-art narrator:
 *   1. replication: the rig at rest vs the key art, pixel by pixel (PSNR + changed-pixel share)
 *   2. pose sheet: breath, head tilt/nod, gesture in/out, blink, mouths — to inspect seams and swaps
 *   npx tsx scripts/keyart-rig.ts
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { keyArt, keyArtRig, REST, RIG_REST, type KeyState, type RigPose } from '../src/narrator/keyart/narrator';
import { roomBack, roomFront, roomLayout } from '../src/narrator/room';
import { renderFrames } from './lib/frames';

const ROOT = process.cwd();
const out = join(ROOT, 'director/reviews/keyart');
mkdirSync(out, { recursive: true });
const L = roomLayout(120);
const frame = (char: string) => `${roomBack(L, 3, false)}<rect width="1280" height="720" fill="#1b2440" opacity="0.18"/>${char}${roomFront(L)}`;
const poses: [string, KeyState, RigPose][] = [
  ['rest', REST, RIG_REST],
  ['breath-in', REST, { ...RIG_REST, breath: 1 }],
  ['head-tilt', { ...REST, mouth: 'O' }, { ...RIG_REST, head: 4, headDy: 2 }],
  ['gesture-mid', { ...REST, mouth: 'A', brow: 0.5 }, { ...RIG_REST, upper: -3, fore: -30, open: true }],
  ['gesture-full', { ...REST, mouth: 'E', brow: 0.6 }, { ...RIG_REST, upper: -6, fore: -62, open: true, head: -2 }],
  ['blink', { ...REST, lid: 1 }, RIG_REST],
  ['glance-down', { ...REST, look: [0.1, 0.9], lid: 0.6 }, { ...RIG_REST, head: 5, headDy: 3 }],
];
const svgs = [frame(keyArt()), ...poses.map(([, k, r]) => frame(keyArtRig(k, r)))];
await renderFrames({ root: ROOT, outDir: join(ROOT, '.cache/keyart-rig'), mp4: join(ROOT, '.cache/keyart-rig/x.mp4'), n: svgs.length, fps: 1, svg: (i) => svgs[i] });
const f = (i: number) => join(ROOT, '.cache/keyart-rig', `${String(i).padStart(5, '0')}.png`);
// 1. replication: key art (frame 0) vs rig at rest (frame 1)
const psnr = execFileSync('ffmpeg', ['-i', f(0), '-i', f(1), '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString();
let log = '';
try { execFileSync('ffmpeg', ['-i', f(0), '-i', f(1), '-lavfi', 'psnr', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { log = String(e); }
const err = execFileSync('sh', ['-c', `ffmpeg -i '${f(0)}' -i '${f(1)}' -lavfi psnr -f null - 2>&1 | grep -o 'average:[^ ]*'`], { encoding: 'utf8' }).trim();
const diff = execFileSync('sh', ['-c', `ffmpeg -i '${f(0)}' -i '${f(1)}' -lavfi "blend=all_mode=difference,format=gray,geq='gt(lum(X,Y),8)*255',signalstats" -f null - 2>&1 | grep -o 'YAVG:[0-9.]*' | tail -1`], { encoding: 'utf8' }).trim();
const db = err.replace('average:', '');
console.log(`replication (key art vs rig at rest): PSNR ${db} dB${db === 'inf' ? ' — pixel-identical' : ''}`);
void diff;
void psnr; void log;
// 2. pose sheet (character crops)
poses.forEach((_, k) => copyFileSync(f(k + 1), join(out, `rig-${poses[k][0]}.png`)));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...poses.flatMap((_, k) => ['-i', f(k + 1)]), '-filter_complex', poses.map((_, k) => `[${k}]crop=440:560:300:110[c${k}]`).join(';') + ';' + poses.map((_, k) => `[c${k}]`).join('') + `hstack=inputs=${poses.length}`, join(out, 'rig-poses.png')]);
console.log(join(out, 'rig-poses.png'));
process.exit(0);

/**
 * Review packet for the key-art narrator, so reviewers judge placement against measurements, not by eye:
 *   full.png            the frame
 *   face-grid.png       face 3×, with a 10 px grid labelled every 20 px in FULL-FRAME coordinates
 *   face-clean.png      the same crop without the grid
 *   hands-grid.png      hands + book 3× with the grid
 *   body.png            the whole character 1.5×
 *   npx tsx scripts/keyart-packet.ts <round-name>   →  director/reviews/keyart/<round-name>/
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { keyArt } from '../src/narrator/keyart/narrator';
import { roomBack, roomFront, roomLayout } from '../src/narrator/room';
import { renderFrames } from './lib/frames';

const ROOT = process.cwd();
const name = process.argv[2] ?? 'round';
const out = join(ROOT, 'director/reviews/keyart', name);
mkdirSync(out, { recursive: true });
const L = roomLayout(120);
const base = `${roomBack(L, 3, false)}<rect width="1280" height="720" fill="#1b2440" opacity="0.18"/>${keyArt()}${roomFront(L)}`;
const grid = (x0: number, y0: number, x1: number, y1: number) => {
  let g = '';
  for (let x = Math.ceil(x0 / 10) * 10; x <= x1; x += 10) g += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="${x % 20 ? '#00e5ff' : '#ff2bd6'}" stroke-width="${x % 20 ? 0.3 : 0.5}" opacity="0.55"/>`;
  for (let y = Math.ceil(y0 / 10) * 10; y <= y1; y += 10) g += `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="${y % 20 ? '#00e5ff' : '#ff2bd6'}" stroke-width="${y % 20 ? 0.3 : 0.5}" opacity="0.55"/>`;
  for (let x = Math.ceil(x0 / 20) * 20; x <= x1; x += 20) g += `<text x="${x + 0.8}" y="${y0 + 5}" font-size="4" font-family="monospace" fill="#ff2bd6">${x}</text>`;
  for (let y = Math.ceil(y0 / 20) * 20; y <= y1; y += 20) g += `<text x="${x0 + 0.8}" y="${y - 0.8}" font-size="4" font-family="monospace" fill="#ff2bd6">${y}</text>`;
  return g;
};
const FACE = [400, 120, 660, 400] as const;
const HANDS = [440, 350, 760, 500] as const;
const svgs = [base, base + grid(...FACE), base + grid(...HANDS)];
await renderFrames({ root: ROOT, outDir: join(ROOT, '.cache/keyart-packet'), mp4: join(ROOT, '.cache/keyart-packet/x.mp4'), n: svgs.length, fps: 1, svg: (i) => svgs[i], width: 1280, height: 720 });
const f = (i: number) => join(ROOT, '.cache/keyart-packet', `${String(i).padStart(5, '0')}.png`);
const crop = (src: string, [x0, y0, x1, y1]: readonly number[], k: number, dst: string) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', `crop=${x1 - x0}:${y1 - y0}:${x0}:${y0},scale=${(x1 - x0) * k}:${(y1 - y0) * k}:flags=lanczos`, join(out, dst)]);
execFileSync('cp', [f(0), join(out, 'full.png')]);
crop(f(1), FACE, 3, 'face-grid.png');
crop(f(0), FACE, 3, 'face-clean.png');
crop(f(2), HANDS, 3, 'hands-grid.png');
crop(f(0), [300, 100, 800, 710], 1.5, 'body.png');
console.log(out);
process.exit(0);

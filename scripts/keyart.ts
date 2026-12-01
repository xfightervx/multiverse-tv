/**
 * Render the narrator key art (and its room) to PNG for review.
 *   npx tsx scripts/keyart.ts [out-name]
 * Output: director/reviews/keyart/<name>.png (+ a 2× crop of the character)
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { keyArt } from '../src/narrator/keyart/narrator';
import { roomBack, roomFront, roomLayout } from '../src/narrator/room';
import { renderFrames } from './lib/frames';

const ROOT = process.cwd();
const name = process.argv[2] ?? 'draft';
const out = join(ROOT, 'director/reviews/keyart');
mkdirSync(out, { recursive: true });
const L = roomLayout(120);
const svg = `${roomBack(L, 3, false)}<rect width="1280" height="720" fill="#1b2440" opacity="0.18"/>${keyArt()}${roomFront(L)}`;
await renderFrames({ root: ROOT, outDir: join(ROOT, '.cache/keyart'), mp4: join(ROOT, '.cache/keyart/x.mp4'), n: 1, fps: 1, svg: () => svg });
execFileSync('cp', [join(ROOT, '.cache/keyart/00000.png'), join(out, `${name}.png`)]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(out, `${name}.png`), '-vf', 'crop=480:560:300:120,scale=960:1120', join(out, `${name}-zoom.png`)]);
console.log(join(out, `${name}.png`));
process.exit(0);

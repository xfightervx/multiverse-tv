/**
 * Work through the narrator notes pinned in annotate.html (director/reviews/keyart/notes.json).
 *   npx tsx scripts/notes.ts list [--all]                 open notes with state, place and text
 *   npx tsx scripts/notes.ts crop <n...> [--after]        3× crop of each note's spot in its state, pin + grid
 *                                                         → director/reviews/keyart/notes/<n>-before|after.png
 *   npx tsx scripts/notes.ts done <n> "<reply>" [--wontfix]  mark answered (links the before/after crops)
 * Notes are referenced by their display number (#n).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { frameSvg } from '../src/annotate/frame';
import { toCharFrame, type Note } from '../src/annotate/presets';
import { renderFrames } from './lib/frames';

const ROOT = process.cwd();
const FILE = join(ROOT, 'director/reviews/keyart/notes.json');
const OUT = join(ROOT, 'director/reviews/keyart/notes');
const read = (): Note[] => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')).notes ?? [] : []);
const write = (notes: Note[]) => writeFileSync(FILE, JSON.stringify({ notes }, null, 2));
const [cmd, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const args = rest.filter((a) => !a.startsWith('--'));

if (cmd === 'list' || !cmd) {
  const notes = read().filter((n) => flags.has('--all') || n.status === 'open');
  if (!notes.length) console.log('no open notes');
  for (const n of notes) {
    const c = toCharFrame(n.x, n.y);
    console.log(`#${n.n} [${n.status}${n.severity === 'major' ? ', MAJOR' : ''}] ${n.category} on "${n.state}" at full ${Math.round(n.x)},${Math.round(n.y)}${n.w ? ` box ${Math.round(n.w)}×${Math.round(n.h!)}` : ''} (char ${Math.round(c.x)},${Math.round(c.y)})\n    ${n.text || '(no text)'}${n.reply ? `\n    ↳ ${n.reply}` : ''}`);
  }
} else if (cmd === 'crop') {
  const notes = read();
  const pick = args.length ? notes.filter((n) => args.includes(String(n.n))) : notes.filter((n) => n.status === 'open');
  if (!pick.length) { console.log('nothing to crop'); process.exit(0); }
  mkdirSync(OUT, { recursive: true });
  const tag = flags.has('--after') ? 'after' : 'before';
  // one frame per note: its state, a pin/box marker and a 10 px grid around the spot (full-frame labels)
  const mark = (n: Note) => {
    const m = n.w && n.h
      ? `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="none" stroke="#ffb547" stroke-width="0.8" stroke-dasharray="3 2"/>`
      : `<circle cx="${n.x}" cy="${n.y}" r="3" fill="none" stroke="#ffb547" stroke-width="0.8"/><circle cx="${n.x}" cy="${n.y}" r="0.8" fill="#ffb547"/>`;
    let g = '';
    const [x0, y0, x1, y1] = box(n);
    for (let x = Math.ceil(x0 / 10) * 10; x <= x1; x += 10) g += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="${x % 20 ? '#00e5ff' : '#ff2bd6'}" stroke-width="${x % 20 ? 0.2 : 0.35}" opacity="0.45"/>`;
    for (let y = Math.ceil(y0 / 10) * 10; y <= y1; y += 10) g += `<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="${y % 20 ? '#00e5ff' : '#ff2bd6'}" stroke-width="${y % 20 ? 0.2 : 0.35}" opacity="0.45"/>`;
    for (let x = Math.ceil(x0 / 20) * 20; x <= x1; x += 20) g += `<text x="${x + 0.6}" y="${y0 + 4}" font-size="3.5" font-family="monospace" fill="#ff2bd6">${x}</text>`;
    for (let y = Math.ceil(y0 / 20) * 20; y <= y1; y += 20) g += `<text x="${x0 + 0.6}" y="${y - 0.6}" font-size="3.5" font-family="monospace" fill="#ff2bd6">${y}</text>`;
    return g + m;
  };
  const tmp = join(ROOT, '.cache/notes-crop');
  await renderFrames({ root: ROOT, outDir: tmp, mp4: join(tmp, 'x.mp4'), n: pick.length * 2, fps: 1, svg: (i) => frameSvg(pick[i >> 1].state) + (i % 2 ? mark(pick[i >> 1]) : '') });
  for (const [k, n] of pick.entries()) {
    const [x0, y0, x1, y1] = box(n);
    for (const [j, suffix] of [[0, ''], [1, '-grid']] as const) {
      const dst = join(OUT, `${n.n}-${tag}${suffix}.png`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(tmp, `${String(k * 2 + j).padStart(5, '0')}.png`), '-vf', `crop=${x1 - x0}:${y1 - y0}:${x0}:${y0},scale=${(x1 - x0) * 3}:${(y1 - y0) * 3}:flags=lanczos`, dst]);
    }
    const rel = `director/reviews/keyart/notes/${n.n}-${tag}.png`;
    if (tag === 'before') n.before = rel; else n.after = rel;
    console.log(`#${n.n} → ${rel} (+ -grid)`);
  }
  write(notes);
} else if (cmd === 'done') {
  const notes = read();
  const n = notes.find((o) => String(o.n) === args[0]);
  if (!n) { console.error(`no note #${args[0]}`); process.exit(1); }
  n.status = flags.has('--wontfix') ? 'wontfix' : 'done';
  n.reply = args[1] ?? n.reply;
  n.updated = new Date().toISOString();
  write(notes);
  console.log(`#${n.n} → ${n.status}`);
} else {
  console.error('usage: notes.ts list [--all] | crop <n...> [--after] | done <n> "<reply>" [--wontfix]');
  process.exit(1);
}
process.exit(0);

/** crop window around a note: the box with a margin, or 120×90 around a pin (inside the frame) */
function box(n: Note): [number, number, number, number] {
  const cx = n.x + (n.w ?? 0) / 2, cy = n.y + (n.h ?? 0) / 2;
  const hw = Math.max(60, (n.w ?? 0) / 2 + 25), hh = Math.max(45, (n.h ?? 0) / 2 + 20);
  const x0 = Math.round(Math.max(0, Math.min(1280 - 2 * hw, cx - hw))), y0 = Math.round(Math.max(0, Math.min(720 - 2 * hh, cy - hh)));
  return [x0, y0, Math.round(x0 + 2 * hw), Math.round(y0 + 2 * hh)];
}

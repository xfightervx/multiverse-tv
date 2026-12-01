/**
 * Builds review material for action scenes: two contact sheets (overview + interaction close-ups) and a
 * full timeline dump, in director/reviews/<clip-id>/.   npx tsx scripts/review-packet.ts <clip-id> [...]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadScene, renderScene, type ActionClip } from '../src/scene/render';
import { timelineReport } from '../src/scene/report';

const ROOT = process.cwd();
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dataUri = (file: string) => `data:image/svg+xml;base64,${readFileSync(join(ROOT, 'public', file)).toString('base64')}`;

function sheet(s: ReturnType<typeof loadScene>, frames: { t: number; label: string }[], cols: number, out: string) {
  const cache = new Map<string, string>();
  const href = (f: string) => cache.get(f) ?? (cache.set(f, dataUri(f)), cache.get(f)!);
  const cells = frames.map((fr) => `<div class="c"><svg viewBox="0 0 1280 720" width="480" height="270">${renderScene(s, fr.t, fr.t, { propHref: href })}</svg><b>t=${fr.t.toFixed(2)}s ${fr.label}</b></div>`).join('');
  const html = `<!doctype html><style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},480px)}.c{position:relative;width:480px;height:270px}b{position:absolute;left:4px;top:3px;background:#000c;color:#7dff6a;font:bold 13px monospace;padding:1px 4px}</style>${cells}`;
  const htmlFile = out.replace(/\.png$/, '.html');
  writeFileSync(htmlFile, html);
  const rows = Math.ceil(frames.length / cols);
  execFileSync(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${join(ROOT, '.cache/chrome')}`, '--hide-scrollbars', `--window-size=${cols * 480},${rows * 270}`, `--screenshot=${out}`, `file://${htmlFile}`], { stdio: 'ignore', timeout: 60_000 });
}

for (const id of process.argv.slice(2)) {
  const clip = JSON.parse(readFileSync(join(ROOT, 'public/clips', id, 'clip.json'), 'utf8')) as ActionClip;
  const s = loadScene(clip);
  const dir = join(ROOT, 'director/reviews', id);
  mkdirSync(dir, { recursive: true });
  const d = s.compiled.duration;
  sheet(s, Array.from({ length: 16 }, (_, i) => ({ t: (i * d) / 15.5, label: '' })), 4, join(dir, 'overview.png'));
  // close-ups around every interaction: just before and just after
  const events = [
    ...s.compiled.fx.map((e) => ({ t: e.t, label: e.kind + (e.text ? ` ${e.text}` : '') })),
    ...Object.entries(s.compiled.props).flatMap(([k, segs]) => segs.slice(1).map((sg) => ({ t: sg.t0, label: `${k} ${sg.kind}` }))),
    ...s.compiled.effects.map((e) => ({ t: e.t, label: e.kind })),
  ].sort((a, b) => a.t - b.t);
  const picked = events.filter((e, i) => i === 0 || e.t - events[i - 1].t > 0.25).slice(0, 8);
  sheet(s, picked.flatMap((e) => [{ t: Math.max(0, e.t - 0.25), label: `before ${e.label}` }, { t: e.t + 0.2, label: `after ${e.label}` }]), 4, join(dir, 'interactions.png'));
  writeFileSync(join(dir, 'timeline.txt'), timelineReport(s));
  console.log(`${id}: ${dir}`);
}

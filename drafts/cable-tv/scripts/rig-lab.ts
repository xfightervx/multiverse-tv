/**
 * Rig lab: model sheets and motion strips for rigged ('rig' style) characters.
 *   npx tsx scripts/rig-lab.ts sheet <clip-id>                 → every part drawing of each actor (asset sheet)
 *   npx tsx scripts/rig-lab.ts turn <clip-id>                  → turnaround + hand/mouth charts on the real rig
 *   npx tsx scripts/rig-lab.ts strip <clip-id> <t0> <t1> [n]   → n frames between t0 and t1 (motion review)
 * Output: director/rigs/<clip-id>/*.png
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadScene, renderScene, type ActionClip } from '../src/scene/render';
import { rigFor } from '../src/rig/index';
import { rigSheet } from '../src/rig/render';
import { drawHead, drawRigFigure, RIG_CSS } from '../src/rig/render';
import { restPose, solveRig } from '../src/rig/skeleton';
import { HAND_POSES, MOUTHS } from '../src/rig/artist';
import type { Performance } from '../src/rig/perform';

const ROOT = process.cwd();
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [cmd, id, ...rest] = process.argv.slice(2);
const clip = JSON.parse(readFileSync(join(ROOT, 'public/clips', id, 'clip.json'), 'utf8')) as ActionClip;
const dir = join(ROOT, 'director/rigs', id);
mkdirSync(dir, { recursive: true });
const dataUri = (file: string) => `data:image/svg+xml;base64,${readFileSync(join(ROOT, 'public', file)).toString('base64')}`;

function shot(html: string, w: number, h: number, name: string) {
  const file = join(dir, name + '.html');
  writeFileSync(file, `<!doctype html><body style="margin:0;background:#e9e4da">${html}`);
  execFileSync(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${join(ROOT, '.cache/chrome')}`, '--hide-scrollbars', `--window-size=${w},${h}`, `--screenshot=${join(dir, name + '.png')}`, `file://${file}`], { stdio: 'ignore', timeout: 90_000 });
  console.log(join(dir, name + '.png'));
}

if (cmd === 'sheet') {
  for (const a of clip.actors) {
    const svg = rigSheet(rigFor(a.design));
    const m = /width="(\d+)" height="(\d+)"/.exec(svg)!;
    console.log(`${a.id}: ${Object.values(rigFor(a.design).parts).filter(Boolean).length} drawings`);
    shot(svg, +m[1], +m[2], `sheet-${a.id}`);
  }
} else if (cmd === 'turn') {
  for (const a of clip.actors) {
    const r = rigFor(a.design);
    const base = (): Performance => ({ ...restPose(r.build), handF: 'relaxed', handB: 'relaxed', mouthShape: 'rest' });
    const fig = (p: Performance, x: number, y: number, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${drawRigFigure(r, p, solveRig(r.build, p), `${a.id}${x}${y}`)}</g>`;
    let out = '';
    [0, 0.5, 1].forEach((turn, i) => out += fig({ ...base(), turn, bodyTurn: turn }, 140 + i * 230, 470));
    const faces: Partial<Performance>[] = [
      { browUp: 1, pupil: 0.55, mouthShape: 'shout' }, { browUp: -1, browTilt: -1, lidTop: 0.3, mouthShape: 'grimace' }, { lidLow: 0.6, lidTop: 0.2, mouthShape: 'smile' },
      { browTilt: 1, browUp: 0.4, mouthShape: 'frown' }, { lidTop: 0.45, gazeX: 0.9, mouthShape: 'smirk' }, { lidTop: 1, mouthShape: 'M' },
    ];
    faces.forEach((fc, i) => (out += `<g transform="translate(${800 + (i % 3) * 170} ${110 + Math.floor(i / 3) * 190}) scale(1.6)">${drawHead(r, { ...base(), ...fc, turn: [0.1, 0.45, 0.85][i % 3] } as Performance, `${a.id}f${i}`)}</g>`));
    HAND_POSES.forEach((hp, i) => out += `<g transform="translate(${80 + i * 90} 620) scale(2.2)">${r.parts[`hand.F.${hp}.back`]}</g><g transform="translate(${80 + i * 90} 760) scale(2.2)">${r.parts[`hand.F.${hp}.palm`]}</g>`);
    MOUTHS.forEach((m, i) => out += `<g transform="translate(${760 + (i % 6) * 85} ${560 + Math.floor(i / 6) * 70}) scale(2.4)">${r.parts[`mouth.front.${m}`]}</g>`);
    shot(`<svg viewBox="0 0 1300 860" width="1300" height="860">${RIG_CSS}${out}</svg>`, 1300, 860, `turn-${a.id}`);
  }
} else if (cmd === 'strip') {
  const [t0, t1, n = '12'] = rest.map(Number) as unknown as [number, number, number];
  const s = loadScene(clip);
  const cache = new Map<string, string>();
  const href = (f: string) => cache.get(f) ?? (cache.set(f, dataUri(f)), cache.get(f)!);
  const N = +n;
  const cols = 4;
  const cells = Array.from({ length: N }, (_, i) => {
    const t = +t0 + ((+t1 - +t0) * i) / Math.max(1, N - 1);
    return `<div style="position:relative;width:480px;height:270px"><svg viewBox="0 0 1280 720" width="480" height="270">${renderScene(s, t, t, { propHref: href })}</svg><b style="position:absolute;left:4px;top:3px;background:#000c;color:#7dff6a;font:bold 13px monospace;padding:1px 4px">t=${t.toFixed(2)}</b></div>`;
  }).join('');
  shot(`<div style="display:grid;grid-template-columns:repeat(${cols},480px)">${cells}</div>`, cols * 480, Math.ceil(N / cols) * 270, `strip-${(+t0).toFixed(1)}-${(+t1).toFixed(1)}`);
}

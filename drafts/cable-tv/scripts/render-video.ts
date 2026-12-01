/**
 * Renders an action clip to MP4 (24 fps, with its clip.wav), by drawing each frame's SVG in headless Chrome
 * over the DevTools protocol and encoding with ffmpeg.   npx tsx scripts/render-video.ts <clip-id> [fps] [t0] [t1]
 * Output: director/videos/<clip-id>.mp4 (frames kept in director/videos/<clip-id>/ for review).
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadScene, renderScene, type ActionClip } from '../src/scene/render';

const ROOT = process.cwd();
const [id, fpsArg = '24', t0Arg, t1Arg] = process.argv.slice(2);
const fps = +fpsArg;
const clip = JSON.parse(readFileSync(join(ROOT, 'public/clips', id, 'clip.json'), 'utf8')) as ActionClip;
const s = loadScene(clip);
const t0 = t0Arg ? +t0Arg : 0;
const t1 = t1Arg ? +t1Arg : s.compiled.duration;
const out = join(ROOT, 'director/videos');
const frames = join(out, id);
rmSync(frames, { recursive: true, force: true });
mkdirSync(frames, { recursive: true });
const blank = join(frames, 'stage.html');
writeFileSync(blank, '<!doctype html><body style="margin:0;background:#000;overflow:hidden"><svg id="s" viewBox="0 0 1280 720" width="1280" height="720"></svg>');

const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--no-first-run', `--user-data-dir=${join(ROOT, '.cache/chrome-video')}`, `--remote-debugging-port=${port}`, '--allow-file-access-from-files', '--window-size=1280,720', '--hide-scrollbars', `file://${blank}`], { stdio: 'ignore' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let tabs: any[] = [];
for (let i = 0; i < 40 && !tabs.some((t) => t.type === 'page'); i++) {
  await sleep(250);
  tabs = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []);
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map<number, (v: any) => void>();
ws.addEventListener('message', (m) => {
  const d = JSON.parse(String(m.data));
  pending.get(d.id)?.(d);
  pending.delete(d.id);
});
const send = (method: string, params: object = {}) => new Promise<any>((r) => { pending.set(++seq, r); ws.send(JSON.stringify({ id: seq, method, params })); });
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

const href = (f: string) => `file://${join(ROOT, 'public', f)}`;
const n = Math.round((t1 - t0) * fps);
const started = Date.now();
for (let i = 0; i < n; i++) {
  const t = t0 + i / fps;
  const svg = renderScene(s, t, t, { propHref: href });
  await send('Runtime.evaluate', { expression: `document.getElementById('s').innerHTML = ${JSON.stringify(svg)}; document.fonts.ready.then(() => 1)`, awaitPromise: true });
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1280, height: 720, scale: 1 } });
  writeFileSync(join(frames, `${String(i).padStart(5, '0')}.png`), Buffer.from(shot.result.data, 'base64'));
  if (i % 48 === 0) process.stdout.write(`\r${i}/${n} frames`);
}
chrome.kill();
const wav = join(ROOT, 'public/clips', id, 'clip.wav');
const mp4 = join(out, `${id}${t0Arg ? `-${t0}-${t1}` : ''}.mp4`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(frames, '%05d.png'), ...(existsSync(wav) && !t0Arg ? ['-i', wav] : []), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', ...(existsSync(wav) && !t0Arg ? ['-c:a', 'aac', '-shortest'] : []), mp4]);
console.log(`\n${mp4}  (${n} frames in ${((Date.now() - started) / 1000).toFixed(1)}s)`);
process.exit(0);

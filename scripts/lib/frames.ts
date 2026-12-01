/** Render a sequence of SVG frames (1280×720) to PNGs in headless Chrome over the DevTools protocol, then MP4. */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export async function renderFrames(opts: { root: string; outDir: string; mp4: string; n: number; fps: number; svg: (i: number) => string; audio?: string; width?: number; height?: number }) {
  const W = opts.width ?? 1280;
  const H = opts.height ?? 720;
  rmSync(opts.outDir, { recursive: true, force: true });
  mkdirSync(opts.outDir, { recursive: true });
  const blank = resolve(opts.outDir, 'stage.html');
  writeFileSync(blank, `<!doctype html><body style="margin:0;background:#000;overflow:hidden"><svg id="s" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"></svg>`);
  const port = 9400 + Math.floor(Math.random() * 400);
  // a private Chrome profile per run: a shared one is locked whenever two renders overlap
  const profile = join(opts.root, '.cache', `chrome-frames-${process.pid}`);
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--allow-file-access-from-files', `--window-size=${W},${H}`, '--hide-scrollbars', `file://${blank}`], { stdio: 'ignore' });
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
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  for (let i = 0; i < opts.n; i++) {
    await send('Runtime.evaluate', { expression: `document.getElementById('s').innerHTML = ${JSON.stringify(opts.svg(i))}; 1` });
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
    writeFileSync(join(opts.outDir, `${String(i).padStart(5, '0')}.png`), Buffer.from(shot.result.data, 'base64'));
    if (i % 60 === 0) process.stdout.write(`\r${i}/${opts.n}`);
  }
  chrome.kill();
  // delete the per-run profile now: callers usually process.exit() right after, so a timer would never fire
  await sleep(400);
  rmSync(profile, { recursive: true, force: true });
  const audio = opts.audio && existsSync(opts.audio) ? ['-i', opts.audio] : [];
  // write beside the target, then rename: overwriting in place froze a player that had the old file open
  const tmp = opts.mp4.replace(/\.mp4$/, '') + `.tmp-${process.pid}.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(opts.fps), '-i', join(opts.outDir, '%05d.png'), ...audio, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', ...(audio.length ? ['-c:a', 'aac', '-shortest'] : []), tmp]);
  renameSync(tmp, opts.mp4);
  process.stdout.write(`\n${opts.mp4}\n`);
}

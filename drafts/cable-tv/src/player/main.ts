import { BACKGROUNDS, CHARACTERS, FORMATS, PROPS, byId, type CharacterAsset } from '../assets/manifest';
import { renderCharacter } from '../components/stage/rig';
import type { Action, ClipPackage, Emotion } from '../director/types';
import { sampleTrack, type MouthTrack } from '../engine/lipsync';
import { loadScene, renderScene, type ActionClip, type LoadedScene } from '../scene/render';

const W = 1280;
const H = 720;
const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
const stage = $<SVGSVGElement>('#stage');

interface TalkLoaded {
  kind: 'talk';
  pkg: ClipPackage;
  buffer: AudioBuffer;
  duration: number;
  tracks: Record<string, MouthTrack>;
  characters: Record<string, CharacterAsset>;
}

/** dialogue-free action scenes (src/scene): poses are recomputed from the beats on load */
interface ActionLoaded {
  kind: 'action';
  scene: LoadedScene;
  buffer: AudioBuffer;
  duration: number;
}

type Loaded = TalkLoaded | ActionLoaded;

let ctx: AudioContext | null = null;
let clip: Loaded | null = null;
let playing: { src: AudioBufferSourceNode; start: number } | null = null;
const cam = { zoom: 1, x: W / 2, y: H / 2 };
/** `?t=12.5` freezes the frame at that time (thumbnails, visual checks) */
const frozenT = new URLSearchParams(location.search).get('t');

function decodeChannel(b64: string): Float32Array {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return Float32Array.from(bytes, (v) => v / 255);
}

async function load(id: string): Promise<Loaded> {
  ctx ??= new AudioContext();
  const json = (await (await fetch(`/clips/${id}/clip.json`)).json()) as ClipPackage | ActionClip;
  // frozen-frame mode doesn't need sound; skipping the decode makes screenshots deterministic
  const buffer = frozenT !== null
    ? ctx.createBuffer(1, 1, ctx.sampleRate)
    : await ctx.decodeAudioData(await (await fetch(`/clips/${id}/${json.audio}`)).arrayBuffer());
  if ('kind' in json && json.kind === 'action') {
    const scene = loadScene(json);
    $<HTMLSpanElement>('#info').textContent = `SCENE · ${json.title} · ${scene.compiled.duration.toFixed(1)}s · ${json.beats.length} beats`;
    return { kind: 'action', scene, buffer, duration: scene.compiled.duration };
  }
  const pkg = json as ClipPackage;
  const tracks: Record<string, MouthTrack> = {};
  for (const [actorId, m] of Object.entries(pkg.mouth)) {
    const open = decodeChannel(m.open);
    tracks[actorId] = {
      fps: m.fps,
      duration: pkg.duration,
      open,
      width: decodeChannel(m.width),
      round: decodeChannel(m.round),
      level: decodeChannel(m.level),
      viseme: new Uint8Array(open.length),
      syllables: [],
    };
  }
  const characters = Object.fromEntries(pkg.cast.map((c) => [c.actorId, byId(CHARACTERS, c.characterId)]));
  $<HTMLSpanElement>('#info').textContent = `CH ${pkg.channel} · ${pkg.dimension} · ${pkg.duration.toFixed(1)}s · ${pkg.cues.length} lines`;
  return { kind: 'talk', pkg, buffer, duration: pkg.duration, tracks, characters };
}

function play() {
  if (!clip || !ctx) return;
  playing?.src.stop();
  void ctx.resume();
  const src = ctx.createBufferSource();
  src.buffer = clip.buffer;
  src.connect(ctx.destination);
  const start = ctx.currentTime + 0.1;
  src.start(start);
  playing = { src, start };
  $<HTMLButtonElement>('#start').hidden = true;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOutBack = (x: number) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);

/** Everything visible at time t, rebuilt every frame (cheap at this scale, trivial to reason about). */
function renderFrame(t: number, now: number) {
  if (!clip) return;
  if (clip.kind === 'action') {
    stage.innerHTML = renderScene(clip.scene, t, now);
    return;
  }
  const { pkg, tracks, characters } = clip;
  const bg = byId(BACKGROUNDS, pkg.backgroundId);
  const format = byId(FORMATS, pkg.formatId);

  const active = pkg.cues.find((c) => t >= c.t && t < c.t + c.dur);
  const lastStarted = [...pkg.cues].reverse().find((c) => c.t <= t);

  // per-actor emotion persists until changed; actions only last for the line (plus a short hold)
  const emotion: Record<string, Emotion> = {};
  const action: Record<string, Action> = {};
  for (const c of pkg.cues) {
    if (c.t > t) break;
    emotion[c.actorId] = c.emotion;
    action[c.actorId] = t < c.t + c.dur + 0.4 ? c.action : 'idle';
  }

  // camera: zoom eases toward the current cue's value and drifts toward the speaker
  const targetZoom = lastStarted?.cameraZoom ?? 1;
  const speaker = pkg.cast.find((c) => c.actorId === (active ?? lastStarted)?.actorId);
  const k = clamp01((targetZoom - 1) * 3);
  const fx = speaker ? (speaker.slot.x / 100) * W : W / 2;
  const fy = speaker ? (speaker.slot.y / 100) * H - 330 * speaker.slot.scale : H / 2;
  cam.zoom += (targetZoom - cam.zoom) * 0.08;
  cam.x += (W / 2 + (fx - W / 2) * k - cam.x) * 0.08;
  cam.y += (H / 2 + (fy - H / 2) * k - cam.y) * 0.08;
  // never pan past the edge of the set
  const hw = W / (2 * cam.zoom);
  const hh = H / (2 * cam.zoom);
  cam.x = Math.min(W - hw, Math.max(hw, cam.x));
  cam.y = Math.min(H - hh, Math.max(hh, cam.y));

  const actors = pkg.cast
    .map((c, i) => {
      const m = sampleTrack(tracks[c.actorId], Math.max(0, t), 'smooth', 1.1);
      const s = c.slot;
      const x = (s.x / 100) * W;
      const y = (s.y / 100) * H;
      const scale = s.scale * 0.92;
      return `<g transform="translate(${x} ${y}) scale(${scale * s.facing} ${scale})">${renderCharacter(characters[c.actorId], {
        mouth: m,
        level: m.level,
        emotion: emotion[c.actorId] ?? 'neutral',
        action: action[c.actorId] ?? 'idle',
        t: now,
        phase: i * 1.3,
        uid: c.actorId,
      })}</g>`;
    })
    .join('');

  // prop graphic: pops in with its line and lingers a moment after
  let prop = '';
  const propCue = [...pkg.cues].reverse().find((c) => c.propOverlay && t >= c.t && t < c.t + c.dur + 1.2);
  if (propCue?.propOverlay) {
    const file = propCue.propFile ?? byId(PROPS, propCue.propOverlay).file;
    const b = format.propBox;
    const appear = easeOutBack(clamp01((t - propCue.t) / 0.35));
    const leave = clamp01((propCue.t + propCue.dur + 1.2 - t) / 0.25);
    const sc = appear * leave;
    const bx = (b.x / 100) * W;
    const by = (b.y / 100) * H;
    const bw = (b.w / 100) * W;
    const bh = (b.h / 100) * H;
    prop = `<g transform="translate(${bx + bw / 2} ${by + bh / 2}) scale(${sc.toFixed(3)}) rotate(${((1 - appear) * -8).toFixed(1)})">
      <rect x="${-bw / 2 - 8}" y="${-bh / 2 - 8}" width="${bw + 16}" height="${bh + 16}" rx="10" fill="#fff" stroke="#111" stroke-width="5"/>
      <image href="${file}" x="${-bw / 2}" y="${-bh / 2}" width="${bw}" height="${bh}" preserveAspectRatio="xMidYMid slice"/></g>`;
  }

  // lower thirds: show title at the top of the clip, guest name strap on their first line
  let strap = '';
  const strapFor = (title: string, sub: string, start: number) => {
    const u = clamp01((t - start) / 0.4) * clamp01((start + 4.5 - t) / 0.4);
    if (u <= 0) return '';
    const x = -620 + u * 660;
    return `<g transform="translate(${x.toFixed(1)} 440)"><rect width="600" height="56" fill="#c1121f"/><rect y="56" width="600" height="34" fill="#111"/>
      <text x="20" y="39" font-family="Impact, Arial Black, sans-serif" font-size="32" fill="#fff">${esc(title)}</text>
      <text x="20" y="80" font-family="Arial, sans-serif" font-size="20" fill="#ddd">${esc(sub)}</text></g>`;
  };
  strap += strapFor(pkg.showTitle, pkg.episodeTitle, 0.3);
  for (const c of pkg.cast.filter((c) => c.slot !== pkg.cast[0].slot)) {
    const first = pkg.cues.find((q) => q.actorId === c.actorId);
    if (first) strap += strapFor(c.name.toUpperCase(), c.articulates ? 'LIVE' : 'LIVE · TRANSLATED FROM GLORPISH', first.t);
  }

  const subW = Math.min(1180, (active?.text.length ?? 0) * 14.5 + 60);
  const subtitle =
    active?.subtitle
      ? `<g><rect x="${W / 2 - subW / 2}" y="${H - 128}" width="${subW}" height="52" rx="6" fill="rgba(0,0,0,0.75)"/>
        <text x="${W / 2}" y="${H - 93}" text-anchor="middle" font-family="Arial, sans-serif" font-size="26" font-weight="bold" fill="#ffd60a">${esc(active.text)}</text></g>`
      : '';

  const tickerW = pkg.tickerText.length * 15;
  const tx = W - ((t * 140) % (tickerW + W));
  const ticker = pkg.formatId === 'news'
    ? `<rect y="${H - 44}" width="${W}" height="44" fill="#ffd60a"/><rect y="${H - 44}" width="150" height="44" fill="#c1121f"/>
      <svg x="150" y="${H - 44}" width="${W - 150}" height="44"><text x="${tx.toFixed(1)}" y="30" font-family="Arial, sans-serif" font-weight="bold" font-size="24" fill="#111">${esc(pkg.tickerText)}</text></svg>
      <text x="75" y="${H - 14}" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="24" fill="#fff">BREAKING</text>`
    : '';

  const osd = `<text x="${W - 30}" y="50" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="30" fill="#7dff6a" opacity="0.85">CH ${pkg.channel}</text>
    <text x="${W - 30}" y="76" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="16" fill="#7dff6a" opacity="0.7">${pkg.dimension}</text>`;

  stage.innerHTML = `
    <g transform="translate(${W / 2} ${H / 2}) scale(${cam.zoom.toFixed(4)}) translate(${(-cam.x).toFixed(1)} ${(-cam.y).toFixed(1)})">
      <image href="${bg.file}" width="${W}" height="${H}"/>
      ${actors}
      ${bg.foreground ? `<image href="${bg.foreground}" width="${W}" height="${H}"/>` : ''}
    </g>
    ${prop}${strap}${subtitle}${ticker}${osd}`;
}

function frame() {
  const now = performance.now() / 1000;
  if (clip && ctx) {
    if (frozenT !== null) {
      const t = Number(frozenT);
      for (let i = 0; i < 90; i++) renderFrame(t, t); // let the camera settle
      $<HTMLButtonElement>('#start').hidden = true;
      return;
    }
    const t = playing ? ctx.currentTime - playing.start - (ctx.outputLatency || ctx.baseLatency || 0) : 0;
    renderFrame(Math.min(t, clip.duration), now);
  }
  requestAnimationFrame(frame);
}

async function init() {
  const ids = (await (await fetch('/clips/index.json')).json()) as string[];
  const select = $<HTMLSelectElement>('#clips');
  select.innerHTML = ids.map((id) => `<option>${id}</option>`).join('');
  const wanted = new URLSearchParams(location.search).get('clip');
  if (wanted && ids.includes(wanted)) select.value = wanted;
  const open = async () => {
    playing?.src.stop();
    playing = null;
    clip = await load(select.value);
    $<HTMLButtonElement>('#start').hidden = false;
  };
  select.onchange = open;
  $<HTMLButtonElement>('#start').onclick = play;
  $<HTMLButtonElement>('#replay').onclick = play;
  await open();
  requestAnimationFrame(frame);
}

void init();

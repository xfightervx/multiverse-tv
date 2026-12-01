import {
  LiveLipSync,
  VISEMES,
  buildSpeechTrack,
  gibberishTrack,
  sampleTrack,
  synthGibberish,
  tokensFromSegments,
  tokensFromText,
  voicedSegments,
  type MouthParams,
  type MouthTrack,
  type PcmAudio,
  type PlaybackMode,
  type Viseme,
} from '../engine/lipsync';
import { MOUTH_STYLES, canArticulate, type MouthStyle } from './mouthStyles';

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;

interface Clip { label: string; pcm: PcmAudio; analysis: MouthTrack; expected?: number }
interface Show { audio: PcmAudio; track: MouthTrack; gibberish: boolean }

let ctx: AudioContext | null = null;
const audio = () => (ctx ??= new AudioContext());

let style: MouthStyle = MOUTH_STYLES[0];
let clip: Clip | null = null;
let textLine: string | null = null;
let show: Show | null = null;
let playing: { src: AudioBufferSourceNode; start: number } | null = null;
let live: LiveLipSync | null = null;
let recorder: MediaRecorder | null = null;
let mode: PlaybackMode = 'smooth';
let gain = 1.1;

const REST: MouthParams = { open: 0, width: 0.5, round: 0.2 };

const VISEME_COLORS: Record<Viseme, string> = {
  rest: '#2a3127', mbp: '#ff6b6b', etc: '#8d99ae', ee: '#4cc9f0', ai: '#7dff6a', o: '#ffd84a', u: '#f77fbe',
};

// ---------- face ----------

function faceSvg(p: MouthParams, level: number, now: number): string {
  const blink = now % 3.7 < 0.13;
  const bob = -level * 7;
  const eye = (x: number) =>
    `<ellipse cx="${x}" cy="150" rx="26" ry="${blink ? 2 : 30}" fill="#fff" stroke="#1b1b1b" stroke-width="3"/>` +
    (blink ? '' : `<circle cx="${x + 4}" cy="${156 - level * 4}" r="11" fill="#1b1b1b"/><circle cx="${x + 8}" cy="${151 - level * 4}" r="3.5" fill="#fff"/>`);
  return `<g transform="translate(0 ${bob.toFixed(1)})">
    <ellipse cx="200" cy="205" rx="150" ry="${(168 * (1 + level * 0.02)).toFixed(1)}" fill="${style.skin}" stroke="#1b1b1b" stroke-width="4"/>
    ${eye(145)}${eye(255)}
    <g transform="translate(200 290) scale(1.35)">${style.render(p, 'face')}</g>
  </g>`;
}

// ---------- style picker ----------

function renderStylePicker() {
  const box = $<HTMLDivElement>('#styles');
  box.innerHTML = '';
  for (const s of MOUTH_STYLES) {
    const b = document.createElement('button');
    b.className = s === style ? 'active' : '';
    b.innerHTML = `<svg viewBox="-90 -60 180 140">${s.render({ open: 0.55, width: 0.5, round: 0.2 }, `thumb-${s.id}`)}</svg>
      <span>${s.label}</span><span class="tag">${canArticulate(s) ? 'speaks words' : 'gibberish only'}</span>`;
    b.onclick = () => {
      style = s;
      renderStylePicker();
      if (clip || textLine) rebuild(true);
    };
    box.appendChild(b);
  }
  $<HTMLParagraphElement>('#rule').textContent = canArticulate(style)
    ? '✓ This mouth can spread (ee) and round (oo), so it can say words. The lips follow the audio.'
    : `✗ This mouth can only open and close, so it isn't allowed to say words. It speaks periodic “${style.gibberish.words.join(' / ')}” at ${style.gibberish.rate}/s.`;
}

// ---------- performance ----------

function buildShow(): Show | null {
  if (textLine !== null) {
    const { tokens, duration } = tokensFromText(textLine, style.gibberish);
    return { audio: synthGibberish(tokens, duration), track: gibberishTrack(tokens, duration), gibberish: true };
  }
  if (!clip) return null;
  if (canArticulate(style)) return { audio: clip.pcm, track: clip.analysis, gibberish: false };
  const d = clip.analysis.duration;
  const tokens = tokensFromSegments(voicedSegments(clip.analysis), style.gibberish);
  return { audio: synthGibberish(tokens, d), track: gibberishTrack(tokens, d), gibberish: true };
}

function rebuild(autoplay: boolean) {
  stop();
  show = buildShow();
  $<HTMLButtonElement>('#play').disabled = !show;
  drawTimelineBase();
  updateStatus();
  if (autoplay) play();
}

function updateStatus() {
  const el = $<HTMLDivElement>('#status');
  if (!show) return;
  const n = show.track.syllables.length;
  const dur = show.track.duration.toFixed(1);
  if (textLine !== null) {
    el.textContent = `Text → ${n} gibberish syllables (one per syllable the text would have had) · ${dur}s · audio and mouth come from the same schedule`;
  } else if (!show.gibberish && clip) {
    el.textContent = `${clip.label} · ${dur}s · ${n} syllables detected${clip.expected ? ` (transcript has ${clip.expected})` : ''} · lips follow the recording`;
  } else if (clip) {
    const segs = voicedSegments(clip.analysis).length;
    el.textContent = `${clip.label} · ${style.label} can't articulate, so the voice is replaced with ${n} periodic “${style.gibberish.words[0]}”s filling your ${segs} voiced span${segs === 1 ? '' : 's'}`;
  }
}

function play() {
  if (!show) return;
  stop();
  const ac = audio();
  void ac.resume();
  const buf = ac.createBuffer(1, show.audio.samples.length, show.audio.sampleRate);
  buf.getChannelData(0).set(show.audio.samples);
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.connect(ac.destination);
  const start = ac.currentTime + 0.05;
  src.start(start);
  src.onended = () => {
    if (playing?.src === src) playing = null;
  };
  playing = { src, start };
}

function stop() {
  if (!playing) return;
  playing.src.onended = null;
  playing.src.stop();
  playing = null;
}

// ---------- loading audio ----------

async function loadAudio(data: ArrayBuffer, label: string, expected?: number) {
  const ac = audio();
  const decoded = await ac.decodeAudioData(data);
  const samples = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < ch.length; i++) samples[i] += ch[i] / decoded.numberOfChannels;
  }
  const pcm = { samples, sampleRate: decoded.sampleRate };
  clip = { label, pcm, analysis: buildSpeechTrack(pcm), expected };
  textLine = null;
  rebuild(true);
}

async function toggleRecording() {
  const btn = $<HTMLButtonElement>('#rec');
  if (recorder) {
    recorder.stop();
    return;
  }
  stop();
  const ac = audio();
  await ac.resume();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    $<HTMLDivElement>('#status').textContent = `Microphone unavailable: ${(e as Error).message}`;
    return;
  }
  if ($<HTMLInputElement>('#live').checked) {
    const analyser = ac.createAnalyser();
    analyser.fftSize = 2048;
    ac.createMediaStreamSource(stream).connect(analyser);
    live = new LiveLipSync(analyser);
  }
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    recorder = null;
    live = null;
    btn.classList.remove('on');
    btn.textContent = '● Record';
    $<HTMLDivElement>('#status').textContent = 'Tokenizing…';
    const blob = new Blob(chunks, { type: rec.mimeType });
    await loadAudio(await blob.arrayBuffer(), 'Your recording');
  };
  rec.start();
  recorder = rec;
  btn.classList.add('on');
  btn.textContent = '■ Stop';
  $<HTMLDivElement>('#status').textContent = live ? 'Recording… the mouth mirrors your mic live.' : 'Recording…';
}

// ---------- timeline ----------

const base = document.createElement('canvas');

function drawTimelineBase() {
  const canvas = $<HTMLCanvasElement>('#timeline');
  const dpr = window.devicePixelRatio || 1;
  const W = (canvas.width = base.width = Math.round(canvas.clientWidth * dpr));
  const H = (canvas.height = base.height = Math.round(canvas.clientHeight * dpr));
  const g = base.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#0b0d0a';
  g.fillRect(0, 0, W, H);
  if (!show) {
    g.fillStyle = '#7d8f74';
    g.font = `${12 * dpr}px ui-monospace, monospace`;
    g.fillText('no audio yet', 10 * dpr, 20 * dpr);
  } else {
    const tr = show.track;
    const n = tr.open.length;
    const strip = 16 * dpr;
    const top = 14 * dpr;
    const plotH = H - strip - top - 4 * dpr;
    const x = (i: number) => (i / n) * W;
    g.fillStyle = 'rgba(125,255,106,0.18)';
    g.beginPath();
    g.moveTo(0, top + plotH);
    for (let i = 0; i < n; i++) g.lineTo(x(i), top + plotH - tr.level[i] * plotH);
    g.lineTo(W, top + plotH);
    g.fill();
    g.strokeStyle = '#ffd84a';
    g.lineWidth = 1.5 * dpr;
    g.beginPath();
    for (let i = 0; i < n; i++) g[i ? 'lineTo' : 'moveTo'](x(i), top + plotH - tr.open[i] * plotH);
    g.stroke();
    g.fillStyle = '#7dff6a';
    for (const s of tr.syllables) {
      const sx = (s.t / tr.duration) * W;
      g.fillRect(sx - dpr, 0, 2 * dpr, top - 4 * dpr);
    }
    for (let i = 0; i < n; i++) {
      g.fillStyle = VISEME_COLORS[VISEMES[tr.viseme[i]]];
      g.fillRect(x(i), H - strip, Math.ceil(W / n) + 1, strip);
    }
  }
  canvas.getContext('2d')!.drawImage(base, 0, 0);
}

function drawPlayhead(t: number) {
  const canvas = $<HTMLCanvasElement>('#timeline');
  const g = canvas.getContext('2d')!;
  g.drawImage(base, 0, 0);
  if (!show) return;
  const px = (t / show.track.duration) * canvas.width;
  g.fillStyle = '#fff';
  g.fillRect(px - 1, 0, 2, canvas.height);
}

function renderLegend() {
  $<HTMLDivElement>('#legend').innerHTML =
    '<span><i style="background:#7dff6a"></i>syllable token</span>' +
    '<span><i style="background:rgba(125,255,106,.4)"></i>loudness</span>' +
    '<span><i style="background:#ffd84a"></i>jaw open</span>' +
    VISEMES.map((v) => `<span><i style="background:${VISEME_COLORS[v]}"></i>${v}</span>`).join('');
}

// ---------- main loop ----------

function frame() {
  const now = performance.now() / 1000;
  let p: MouthParams = REST;
  let level = 0;
  let label = 'rest';
  if (playing && show && ctx) {
    const t = ctx.currentTime - playing.start - (ctx.outputLatency || ctx.baseLatency || 0);
    if (t >= 0) {
      const s = sampleTrack(show.track, t, mode, gain);
      p = s;
      level = s.level;
      label = `${s.viseme}  open ${s.open.toFixed(2)}  width ${s.width.toFixed(2)}  round ${s.round.toFixed(2)}`;
      drawPlayhead(t);
    }
  } else if (live) {
    const s = live.update();
    level = s.level;
    if (canArticulate(style)) {
      p = { ...s, open: Math.min(1, s.open * gain) };
      label = `LIVE ${s.viseme}`;
    } else {
      // gibberish mouths just flap periodically while you talk
      const flap = s.level > 0.12 ? Math.pow(Math.sin(Math.PI * ((now * style.gibberish.rate) % 1)), 1.5) : 0;
      p = { open: flap, width: 0.5, round: 0.3 };
      label = `LIVE flap (${style.gibberish.words[0]})`;
    }
  }
  $<SVGSVGElement>('#face').innerHTML = faceSvg(p, level, now);
  $<HTMLDivElement>('#readout').textContent = label;
  requestAnimationFrame(frame);
}

// ---------- wiring ----------

$<HTMLButtonElement>('#rec').onclick = () => void toggleRecording();
$<HTMLButtonElement>('#play').onclick = play;
$<HTMLButtonElement>('#say').onclick = () => {
  textLine = $<HTMLInputElement>('#text').value;
  rebuild(true);
};
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-sample]')) {
  b.onclick = async () => {
    const res = await fetch(`/samples/${b.dataset.sample}.wav`);
    await loadAudio(await res.arrayBuffer(), `Sample “${b.textContent}”`, Number(b.dataset.expected));
  };
}
$<HTMLInputElement>('#upload').onchange = async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) await loadAudio(await file.arrayBuffer(), file.name);
};
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
  r.onchange = () => (mode = r.value as PlaybackMode);
}
$<HTMLInputElement>('#gain').oninput = (e) => (gain = Number((e.target as HTMLInputElement).value));
window.addEventListener('resize', drawTimelineBase);

renderStylePicker();
renderLegend();
drawTimelineBase();
requestAnimationFrame(frame);

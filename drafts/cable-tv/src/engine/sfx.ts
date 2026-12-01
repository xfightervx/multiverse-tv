/**
 * Procedural sound effects for action scenes: every sound is synthesized from oscillators and noise,
 * so it's free, instant, and placed at exactly the frame its cue happens.
 */
import type { SfxEvent } from '../scene/choreo';
import { rng } from '../shared/rng';

type Writer = (out: Float32Array, at: number, sr: number, gain: number, dur: number, rand: () => number) => void;

const TAU = Math.PI * 2;

function add(out: Float32Array, i: number, v: number) {
  if (i >= 0 && i < out.length) out[i] += v;
}

/** RBJ band-pass, constant 0 dB peak gain. */
function bandpass(sr: number) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x: number, freq: number, q: number) => {
    const w = (TAU * freq) / sr;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const y = ((alpha * x - alpha * x2) - (-2 * Math.cos(w)) * y1 - (1 - alpha) * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

const sweep = (f0: number, f1: number, u: number) => f0 * Math.pow(f1 / f0, u);

const SOUNDS: Record<SfxEvent['kind'], Writer> = {
  step(out, at, sr, g, _d, rand) {
    const n = Math.round(0.07 * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      ph += sweep(110, 55, u) / sr;
      add(out, at + i, g * (Math.sin(TAU * ph) * 0.8 + (rand() * 2 - 1) * 0.15 * (1 - u)) * Math.pow(1 - u, 3));
    }
  },
  thud(out, at, sr, g, _d, rand) {
    const n = Math.round(0.28 * sr);
    const bp = bandpass(sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      ph += sweep(90, 38, u) / sr;
      add(out, at + i, g * (Math.sin(TAU * ph) + bp(rand() * 2 - 1, 300, 0.8) * 0.8) * Math.pow(1 - u, 2.5));
    }
  },
  boing(out, at, sr, g) {
    const n = Math.round(0.5 * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const f = 180 + 260 * u + Math.sin(TAU * 16 * u * 0.5) * 60 * (1 - u);
      ph += f / sr;
      add(out, at + i, g * 0.7 * Math.sin(TAU * ph) * (1 - u));
    }
  },
  whoosh(out, at, sr, g, _d, rand) {
    const n = Math.round(0.45 * sr);
    const bp = bandpass(sr);
    for (let i = 0; i < n; i++) {
      const u = i / n;
      add(out, at + i, g * 1.6 * bp(rand() * 2 - 1, 300 + 2200 * Math.sin(Math.PI * u), 1.2) * Math.sin(Math.PI * u));
    }
  },
  zap(out, at, sr, g, _d, rand) {
    const n = Math.round(0.38 * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      ph += sweep(1600, 120, u) / sr;
      const saw = 2 * (ph % 1) - 1;
      add(out, at + i, g * 0.5 * (saw + (rand() < 0.08 ? rand() * 2 - 1 : 0)) * (1 - u));
    }
  },
  charge(out, at, sr, g) {
    const n = Math.round(0.42 * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      ph += sweep(180, 1300, u) / sr;
      add(out, at + i, g * 0.35 * Math.sin(TAU * ph) * u * (0.6 + 0.4 * Math.sin(TAU * 30 * (i / sr))));
    }
  },
  beep(out, at, sr, g) {
    for (const [off, f] of [[0, 1050], [0.13, 760]] as const) {
      const n = Math.round(0.1 * sr);
      const start = at + Math.round(off * sr);
      for (let i = 0; i < n; i++) add(out, start + i, g * 0.3 * Math.sign(Math.sin((TAU * f * i) / sr)) * (1 - i / n) * 0.6);
    }
  },
  alarm(out, at, sr, g, dur) {
    const n = Math.round(dur * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / sr;
      const f = Math.floor(tt / 0.35) % 2 ? 660 : 880;
      ph += f / sr;
      const fade = Math.min(1, tt / 0.05, (dur - tt) / 0.3);
      add(out, at + i, g * 0.16 * Math.sign(Math.sin(TAU * ph)) * fade);
    }
  },
  teleport(out, at, sr, g) {
    const n = Math.round(0.6 * sr);
    const ph = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const u = i / n;
      let v = 0;
      for (let k = 0; k < 4; k++) {
        ph[k] += (sweep(500, 2400, u) * (1 + k * 0.5)) / sr;
        v += Math.sin(TAU * ph[k]) / (k + 1);
      }
      add(out, at + i, g * 0.25 * v * Math.sin(Math.PI * u) * (0.6 + 0.4 * Math.sin(TAU * 28 * (i / sr))));
    }
  },
  pop(out, at, sr, g) {
    const n = Math.round(0.06 * sr);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      ph += sweep(700, 180, i / n) / sr;
      add(out, at + i, g * 0.8 * Math.sin(TAU * ph) * (1 - i / n));
    }
  },
  door(out, at, sr, g, _d, rand) {
    const n = Math.round(0.7 * sr);
    const bp = bandpass(sr);
    for (let i = 0; i < n; i++) {
      const u = i / n;
      add(out, at + i, g * (bp(rand() * 2 - 1, 900 - 500 * u, 0.7) * 1.2 + Math.sin((TAU * 60 * i) / sr) * 0.2) * Math.sin(Math.PI * u));
    }
  },
};

/** Low spaceship hum under everything, so silence never sounds like dead air. */
function hum(out: Float32Array, sr: number, rand: () => number) {
  const bp = bandpass(sr);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const lfo = 0.8 + 0.2 * Math.sin(TAU * 0.25 * t);
    out[i] += (Math.sin(TAU * 55 * t) * 0.05 + Math.sin(TAU * 110.5 * t) * 0.025 + bp(rand() * 2 - 1, 180, 0.6) * 0.05) * lfo;
  }
}

export function renderSfx(events: SfxEvent[], duration: number, sampleRate = 22050): Float32Array {
  const out = new Float32Array(Math.ceil(duration * sampleRate));
  const rand = rng(99);
  hum(out, sampleRate, rand);
  for (const e of events) {
    if (e.t < 0 || e.t >= duration) continue;
    SOUNDS[e.kind](out, Math.round(e.t * sampleRate), sampleRate, e.gain ?? 1, e.dur ?? 1, rand);
  }
  let peak = 1e-9;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const k = Math.min(1, 0.85 / peak);
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

import type { PcmAudio } from './types';

/** Analysis hop: one feature frame every 10 ms. */
export const HOP_SECONDS = 0.01;

export interface FrameFeatures {
  rms: number;
  /** energy in the 300–2500 Hz band, where vowels live */
  vowel: number;
  lowRatio: number;
  /** share of energy above ~3 kHz: high for s / sh / f */
  highRatio: number;
  /** rough first/second formant estimates, Hz */
  f1: number;
  f2: number;
}

export interface FeatureFrames {
  hop: number;
  count: number;
  rms: Float32Array;
  vowel: Float32Array;
  lowRatio: Float32Array;
  highRatio: Float32Array;
  f1: Float32Array;
  f2: Float32Array;
}

/** Radix-2 FFT returning the power spectrum of a Hann-windowed frame. */
class PowerFFT {
  readonly n: number;
  private cos: Float32Array;
  private sin: Float32Array;
  private rev: Uint32Array;
  private win: Float32Array;
  private re: Float32Array;
  private im: Float32Array;

  constructor(n: number) {
    this.n = n;
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / n);
      this.sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.win = new Float32Array(n);
    for (let i = 0; i < n; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    this.re = new Float32Array(n);
    this.im = new Float32Array(n);
  }

  power(frame: Float32Array, out: Float32Array): void {
    const { n, re, im, cos, sin, rev, win } = this;
    for (let i = 0; i < n; i++) {
      re[rev[i]] = frame[i] * win[i];
      im[rev[i]] = 0;
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const a = i + j;
          const b = a + half;
          const tre = re[b] * cos[k] + im[b] * sin[k];
          const tim = im[b] * cos[k] - re[b] * sin[k];
          re[b] = re[a] - tre;
          im[b] = im[a] - tim;
          re[a] += tre;
          im[a] += tim;
        }
      }
    }
    for (let k = 0; k <= n / 2; k++) out[k] = re[k] * re[k] + im[k] * im[k];
  }
}

const nextPow2 = (x: number) => 2 ** Math.ceil(Math.log2(x));

/** Computes features for single frames of a given size. Reused by offline and live analysis. */
export class FrameAnalyzer {
  readonly size: number;
  private fft: PowerFFT;
  private buf: Float32Array;
  private spec: Float32Array;
  private smooth: Float32Array;

  constructor(readonly sampleRate: number, size = nextPow2(sampleRate * 0.03)) {
    this.size = size;
    this.fft = new PowerFFT(size);
    this.buf = new Float32Array(size);
    this.spec = new Float32Array(size / 2 + 1);
    this.smooth = new Float32Array(size / 2 + 1);
  }

  analyze(frame: Float32Array): FrameFeatures {
    const { size, buf, spec, smooth, sampleRate } = this;
    let sq = 0;
    for (let i = 0; i < size; i++) sq += frame[i] * frame[i];
    // Pre-emphasis flattens the spectral tilt so formant peaks stand out.
    buf[0] = frame[0];
    for (let i = 1; i < size; i++) buf[i] = frame[i] - 0.97 * frame[i - 1];
    this.fft.power(buf, spec);

    const binHz = sampleRate / size;
    const nyq = sampleRate / 2;
    const band = (lo: number, hi: number) => {
      let s = 0;
      const a = Math.max(1, Math.floor(lo / binHz));
      const b = Math.min(spec.length - 1, Math.ceil(Math.min(hi, nyq * 0.98) / binHz));
      for (let k = a; k <= b; k++) s += spec[k];
      return s;
    };
    const total = band(60, nyq) + 1e-12;
    const low = band(60, 300);
    const vowel = band(300, 2500);
    const high = band(nyq < 3500 ? 2500 : 3000, nyq);

    // Blur the spectrum by ~250 Hz so we find formant envelopes rather than pitch harmonics.
    const half = Math.max(1, Math.round(125 / binHz));
    for (let k = 0; k < spec.length; k++) {
      let s = 0;
      let c = 0;
      for (let j = Math.max(0, k - half); j <= Math.min(spec.length - 1, k + half); j++) {
        s += spec[j];
        c++;
      }
      smooth[k] = s / c;
    }
    const peakIn = (lo: number, hi: number) => {
      let best = lo;
      let bestVal = -1;
      const a = Math.max(1, Math.floor(lo / binHz));
      const b = Math.min(smooth.length - 1, Math.ceil(Math.min(hi, nyq * 0.95) / binHz));
      for (let k = a; k <= b; k++) {
        if (smooth[k] > bestVal) {
          bestVal = smooth[k];
          best = k * binHz;
        }
      }
      return best;
    };
    const f1 = peakIn(250, 950);
    const f2 = peakIn(Math.max(950, f1 + 250), 2700);

    return {
      rms: Math.sqrt(sq / size),
      vowel,
      lowRatio: low / total,
      highRatio: high / total,
      f1,
      f2,
    };
  }
}

/** Downmix is assumed done; decimate high sample rates to ~16 kHz, which is plenty for speech. */
export function prepareAudio(audio: PcmAudio): PcmAudio {
  const factor = Math.floor(audio.sampleRate / 16000);
  if (factor < 2) return audio;
  const out = new Float32Array(Math.floor(audio.samples.length / factor));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = 0; j < factor; j++) s += audio.samples[i * factor + j];
    out[i] = s / factor;
  }
  return { samples: out, sampleRate: audio.sampleRate / factor };
}

export function extractFeatures(audio: PcmAudio): FeatureFrames {
  const { samples, sampleRate } = audio;
  const analyzer = new FrameAnalyzer(sampleRate);
  const size = analyzer.size;
  const hop = Math.round(sampleRate * HOP_SECONDS);
  const count = Math.max(1, Math.ceil(samples.length / hop));
  const out: FeatureFrames = {
    hop: HOP_SECONDS,
    count,
    rms: new Float32Array(count),
    vowel: new Float32Array(count),
    lowRatio: new Float32Array(count),
    highRatio: new Float32Array(count),
    f1: new Float32Array(count),
    f2: new Float32Array(count),
  };
  const frame = new Float32Array(size);
  for (let i = 0; i < count; i++) {
    const start = i * hop - size / 2;
    for (let j = 0; j < size; j++) {
      const idx = start + j;
      frame[j] = idx >= 0 && idx < samples.length ? samples[idx] : 0;
    }
    const f = analyzer.analyze(frame);
    out.rms[i] = f.rms;
    out.vowel[i] = f.vowel;
    out.lowRatio[i] = f.lowRatio;
    out.highRatio[i] = f.highRatio;
    out.f1[i] = f.f1;
    out.f2[i] = f.f2;
  }
  return out;
}

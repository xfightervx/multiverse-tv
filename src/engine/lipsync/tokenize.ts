import { extractFeatures, prepareAudio } from './features';
import {
  VISEMES,
  VISEME_TARGETS,
  type MouthParams,
  type MouthTrack,
  type PcmAudio,
  type Syllable,
  type Viseme,
} from './types';

export interface SpeechTrackOptions {
  /** mouths move slightly before the sound is heard; seconds */
  lead?: number;
  /** minimum dB rise above neighbouring dips for an energy peak to count as a syllable */
  prominenceDb?: number;
  /** minimum spacing between syllables, seconds */
  minSyllableGap?: number;
  /** half-width of the loudness envelope smoothing, in 10 ms frames */
  envelopeSmoothing?: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Array.from(values).sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function movingAverage(x: Float32Array, half: number): Float32Array {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    let c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(x.length - 1, i + half); j++) {
      s += x[j];
      c++;
    }
    out[i] = s / c;
  }
  return out;
}

/** Peaks by topographic prominence (like scipy.signal.find_peaks), then thinned by min distance. */
export function findPeaks(x: Float32Array, minProminence: number, minDistance: number, minHeight: number): number[] {
  const candidates: number[] = [];
  for (let i = 1; i < x.length - 1; i++) {
    if (x[i] <= minHeight || x[i] <= x[i - 1] || x[i] < x[i + 1]) continue;
    let leftMin = x[i];
    for (let j = i - 1; j >= 0 && x[j] <= x[i]; j--) leftMin = Math.min(leftMin, x[j]);
    let rightMin = x[i];
    for (let j = i + 1; j < x.length && x[j] <= x[i]; j++) rightMin = Math.min(rightMin, x[j]);
    if (x[i] - Math.max(leftMin, rightMin) >= minProminence) candidates.push(i);
  }
  const kept: number[] = [];
  for (const i of [...candidates].sort((a, b) => x[b] - x[a])) {
    if (kept.every((k) => Math.abs(k - i) >= minDistance)) kept.push(i);
  }
  return kept.sort((a, b) => a - b);
}

/**
 * Maps acoustic features to a mouth pose.
 * Loudness drives the jaw, F1 (tongue height) adds openness, F2 (front/back) decides spread vs round.
 */
export function mapFeatures(level: number, f1: number, f2: number, highRatio: number): MouthParams {
  const f1n = clamp01((f1 - 280) / (750 - 280));
  const f2n = clamp01((f2 - 900) / (2200 - 900));
  const presence = clamp01(level * 3);
  let open = Math.pow(level, 0.75) * (0.45 + 0.55 * f1n);
  let width = mix(0.5, 0.2 + 0.75 * f2n, presence);
  let round = mix(0.2, clamp01(1 - f2n * 1.4), presence);
  if (highRatio > 0.35 && level < 0.5) {
    // fricatives: teeth together, lips slightly apart
    open = Math.min(open, 0.2);
    width = 0.6;
    round = 0;
  }
  return { open, width, round };
}

export function classifyViseme(p: MouthParams, level: number, highRatio: number): Viseme {
  if (level < 0.04) return 'rest';
  if (highRatio > 0.35 && p.open < 0.3) return 'etc';
  if (p.open < 0.12) return 'mbp';
  if (p.round > 0.55) return p.open > 0.45 ? 'o' : 'u';
  if (p.width > 0.75 && p.open < 0.6) return 'ee';
  if (p.open > 0.5) return 'ai';
  return 'etc';
}

/** Speech audio → syllable tokens + a per-frame mouth track. */
export function buildSpeechTrack(input: PcmAudio, opts: SpeechTrackOptions = {}): MouthTrack {
  const lead = opts.lead ?? 0.03;
  const prominenceDb = opts.prominenceDb ?? 1.5;
  const minGap = opts.minSyllableGap ?? 0.1;
  const smoothing = opts.envelopeSmoothing ?? 1;

  const audio = prepareAudio(input);
  const f = extractFeatures(audio);
  const n = f.count;
  const fps = 1 / f.hop;

  const env = movingAverage(f.vowel, smoothing);
  const envDb = env.map((v) => 10 * Math.log10(v + 1e-12));
  const noise = percentile(envDb, 0.1);
  const peak = percentile(envDb, 0.98);
  const threshold = noise + Math.max(6, (peak - noise) * 0.3);
  const floor = threshold - 3;
  const level = envDb.map((d) => clamp01((d - floor) / (peak - floor)));

  const f1 = movingAverage(f.f1, 1);
  const f2 = movingAverage(f.f2, 1);
  const hr = movingAverage(f.highRatio, 1);

  const raw = { open: new Float32Array(n), width: new Float32Array(n), round: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const p = mapFeatures(level[i], f1[i], f2[i], hr[i]);
    raw.open[i] = p.open;
    raw.width[i] = p.width;
    raw.round[i] = p.round;
  }

  // Fast attack, slower release keeps the jaw from chattering. Then shift earlier by `lead`.
  const leadFrames = Math.round(lead * fps);
  const track: MouthTrack = {
    fps,
    duration: input.samples.length / input.sampleRate,
    open: new Float32Array(n),
    width: new Float32Array(n),
    round: new Float32Array(n),
    viseme: new Uint8Array(n),
    level: new Float32Array(n),
    syllables: [],
  };
  let o = 0;
  let w = 0.5;
  let r = 0.2;
  const smoothed = { open: new Float32Array(n), width: new Float32Array(n), round: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    o += (raw.open[i] - o) * (raw.open[i] > o ? 0.6 : 0.35);
    w += (raw.width[i] - w) * 0.3;
    r += (raw.round[i] - r) * 0.3;
    smoothed.open[i] = o;
    smoothed.width[i] = w;
    smoothed.round[i] = r;
  }
  for (let i = 0; i < n; i++) {
    const src = Math.min(n - 1, i + leadFrames);
    track.open[i] = smoothed.open[src];
    track.width[i] = smoothed.width[src];
    track.round[i] = smoothed.round[src];
    track.level[i] = level[src];
    const v = classifyViseme(
      { open: track.open[i], width: track.width[i], round: track.round[i] },
      level[src],
      hr[src],
    );
    track.viseme[i] = VISEMES.indexOf(v);
  }

  const peaks = findPeaks(envDb, prominenceDb, Math.round(minGap * fps), threshold);
  track.syllables = peaks.map((pk, idx): Syllable => {
    const prev = idx > 0 ? peaks[idx - 1] : 0;
    const next = idx < peaks.length - 1 ? peaks[idx + 1] : n - 1;
    let start = pk;
    for (let j = pk; j > prev; j--) if (envDb[j] < envDb[start]) start = j;
    let end = pk;
    for (let j = pk; j < next; j++) if (envDb[j] < envDb[end]) end = j;
    const p = mapFeatures(1, f1[pk], f2[pk], hr[pk]);
    return { t: pk / fps, start: start / fps, end: end / fps, viseme: classifyViseme(p, 1, hr[pk]) };
  });
  return track;
}

export type PlaybackMode = 'smooth' | 'snap';

/** Cartoon "snap" mode holds discrete viseme shapes at 12 fps, like hand-drawn animation on twos. */
const SNAP_FPS = 12;

export function sampleTrack(track: MouthTrack, t: number, mode: PlaybackMode = 'smooth', gain = 1): MouthParams & { level: number; viseme: Viseme } {
  const n = track.open.length;
  if (mode === 'snap') {
    const tq = Math.floor(t * SNAP_FPS) / SNAP_FPS;
    const i = Math.max(0, Math.min(n - 1, Math.round(tq * track.fps)));
    const viseme = VISEMES[track.viseme[i]];
    const target = VISEME_TARGETS[viseme];
    return { ...target, open: clamp01(target.open * gain), level: track.level[i], viseme };
  }
  const x = Math.max(0, Math.min(n - 1, t * track.fps));
  const i = Math.floor(x);
  const j = Math.min(n - 1, i + 1);
  const a = x - i;
  return {
    open: clamp01(mix(track.open[i], track.open[j], a) * gain),
    width: mix(track.width[i], track.width[j], a),
    round: mix(track.round[i], track.round[j], a),
    level: mix(track.level[i], track.level[j], a),
    viseme: VISEMES[track.viseme[a < 0.5 ? i : j]],
  };
}

/**
 * Gibberish speech for mouths that can't articulate ("gwab gwab gwab").
 * The sound and the mouth track are both generated from the same token schedule and the same
 * per-token envelope (`tokenProfile`), so they are in sync by construction.
 */
import { classifyViseme } from './tokenize';
import { VISEMES, type MouthTrack, type PcmAudio } from './types';
import { rng } from '../../shared/rng';

export interface GibberishVoice {
  /** nonsense words cycled through, e.g. ['gwab'] */
  words: string[];
  /** syllables per second — the mouth flaps periodically at this rate */
  rate: number;
  /** base pitch, Hz */
  f0: number;
}

export interface GibberishToken {
  t: number;
  dur: number;
  word: string;
  pitch: number;
}

export const DEFAULT_GIBBERISH: GibberishVoice = { words: ['gwab'], rate: 5.5, f0: 120 };

interface Vowel { f1: number; f2: number; open: number; width: number; round: number }

const VOWELS: Record<string, Vowel> = {
  a: { f1: 750, f2: 1250, open: 1, width: 0.6, round: 0.1 },
  o: { f1: 520, f2: 880, open: 0.75, width: 0.25, round: 0.85 },
  u: { f1: 350, f2: 750, open: 0.4, width: 0.1, round: 1 },
  e: { f1: 500, f2: 1850, open: 0.6, width: 0.85, round: 0 },
  i: { f1: 300, f2: 2200, open: 0.35, width: 1, round: 0 },
};

interface WordShape { vowel: Vowel; onsetRound: number; closes: boolean; burst: boolean }

function shapeOf(word: string): WordShape {
  const w = word.toLowerCase();
  const v = w.match(/[aeiou]/)?.[0] ?? 'a';
  return {
    vowel: VOWELS[v],
    onsetRound: /^(gw|bw|w|qu)/.test(w) ? 1 : /^(bl|gl|ml|fl)/.test(w) ? 0.4 : 0.15,
    closes: /[bpm]$/.test(w),
    burst: /^[gbkpdt]/.test(w),
  };
}

export interface ProfileFrame { amp: number; f1: number; f2: number; open: number; width: number; round: number }

const ease = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Envelope of one nonsense syllable at phase u ∈ [0,1]: onset glide → vowel → (lip closure). */
export function tokenProfile(u: number, s: WordShape): ProfileFrame {
  const onset: ProfileFrame = {
    amp: 0,
    f1: 300,
    f2: lerp(1300, 700, s.onsetRound),
    open: 0.1,
    width: lerp(0.5, 0.2, s.onsetRound),
    round: lerp(0.2, 0.9, s.onsetRound),
  };
  const v: ProfileFrame = { amp: 1, ...s.vowel };
  if (u < 0 || u >= 0.88) return { ...onset, amp: 0, open: 0, round: 0.3, width: 0.5 };
  if (u < 0.14) return { ...onset, amp: 0.55 * (u / 0.14) };
  if (u < 0.32) {
    const k = ease((u - 0.14) / 0.18);
    return {
      amp: lerp(0.55, 1, k),
      f1: lerp(onset.f1, v.f1, k),
      f2: lerp(onset.f2, v.f2, k),
      open: lerp(onset.open, v.open, k),
      width: lerp(onset.width, v.width, k),
      round: lerp(onset.round, v.round, k),
    };
  }
  if (u < 0.68) return { ...v, amp: lerp(1, 0.85, (u - 0.32) / 0.36) };
  const k = ease((u - 0.68) / 0.2);
  return s.closes
    ? { ...v, amp: lerp(0.85, 0, k), f1: lerp(v.f1, 280, k), open: lerp(v.open, 0, k) }
    : { ...v, amp: lerp(0.85, 0, k), open: lerp(v.open, 0.15, k) };
}

export function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

function makeToken(t: number, period: number, voice: GibberishVoice, rand: () => number): GibberishToken {
  const word = rand() < 0.8 ? voice.words[0] : voice.words[Math.floor(rand() * voice.words.length)];
  return { t, dur: period * 0.92, word, pitch: voice.f0 * (0.92 + rand() * 0.16) };
}

/** Text → periodic gibberish: one token per syllable the text *would* have had, pauses at punctuation. */
export function tokensFromText(text: string, voice: GibberishVoice, seed = 1): { tokens: GibberishToken[]; duration: number } {
  const rand = rng(seed);
  const period = 1 / voice.rate;
  const tokens: GibberishToken[] = [];
  let t = 0.15;
  for (const m of text.matchAll(/([A-Za-z']+)|([,;:])|([.!?]+)/g)) {
    if (m[1]) {
      for (let i = 0; i < countSyllables(m[1]); i++) {
        tokens.push(makeToken(t, period, voice, rand));
        t += period;
      }
    } else t += m[2] ? 0.22 : 0.45;
  }
  return { tokens, duration: t + 0.3 };
}

/** Recorded speech → periodic gibberish that only fills the spans where the speaker was talking. */
export function tokensFromSegments(segments: [number, number][], voice: GibberishVoice, seed = 1): GibberishToken[] {
  const rand = rng(seed);
  const tokens: GibberishToken[] = [];
  for (const [s, e] of segments) {
    const k = Math.max(1, Math.round((e - s) * voice.rate));
    const period = (e - s) / k;
    for (let i = 0; i < k; i++) tokens.push(makeToken(s + i * period, period, voice, rand));
  }
  return tokens;
}

/** Voiced spans of an analysed recording, with short gaps bridged. */
export function voicedSegments(track: MouthTrack, minGap = 0.2, minLen = 0.08): [number, number][] {
  const segs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= track.level.length; i++) {
    const on = i < track.level.length && track.level[i] > 0.08;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const s = start / track.fps;
      const e = i / track.fps;
      const last = segs[segs.length - 1];
      if (last && s - last[1] < minGap) last[1] = e;
      else segs.push([s, e]);
      start = -1;
    }
  }
  return segs.filter(([s, e]) => e - s >= minLen);
}

/** Mouth track for a gibberish token schedule. */
export function gibberishTrack(tokens: GibberishToken[], duration: number, fps = 100, lead = 0.02): MouthTrack {
  const n = Math.ceil(duration * fps) + 1;
  const track: MouthTrack = {
    fps,
    duration,
    open: new Float32Array(n),
    width: new Float32Array(n).fill(0.5),
    round: new Float32Array(n).fill(0.3),
    viseme: new Uint8Array(n),
    level: new Float32Array(n),
    syllables: tokens.map((tk) => ({ t: tk.t + tk.dur * 0.45, start: tk.t, end: tk.t + tk.dur, viseme: 'ai' as const })),
  };
  const shapes = tokens.map((tk) => shapeOf(tk.word));
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fps + lead;
    while (k < tokens.length - 1 && t >= tokens[k].t + tokens[k].dur) k++;
    const tk = tokens[k];
    if (!tk || t < tk.t || t >= tk.t + tk.dur) {
      track.viseme[i] = VISEMES.indexOf('rest');
      continue;
    }
    const p = tokenProfile((t - tk.t) / tk.dur, shapes[k]);
    track.open[i] = p.open;
    track.width[i] = p.width;
    track.round[i] = p.round;
    track.level[i] = p.amp;
    track.viseme[i] = VISEMES.indexOf(classifyViseme(p, p.amp, 0));
  }
  return track;
}

/** Tiny formant synth: sawtooth glottal source through two swept resonators (F1, F2). */
export function synthGibberish(tokens: GibberishToken[], duration: number, sampleRate = 22050): PcmAudio {
  const n = Math.ceil(duration * sampleRate);
  const out = new Float32Array(n);
  const shapes = tokens.map((tk) => shapeOf(tk.word));
  const rand = rng(7);
  const res = [0, 0, 0, 0]; // y1, y2 for each of two resonators
  let phase = 0;
  let k = 0;
  const resonate = (x: number, freq: number, bw: number, slot: number) => {
    const r = Math.exp((-Math.PI * bw) / sampleRate);
    const b1 = 2 * r * Math.cos((2 * Math.PI * freq) / sampleRate);
    const b2 = -r * r;
    const y = (1 - r) * x + b1 * res[slot] + b2 * res[slot + 1];
    res[slot + 1] = res[slot];
    res[slot] = y;
    return y;
  };
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    while (k < tokens.length - 1 && t >= tokens[k].t + tokens[k].dur) k++;
    const tk = tokens[k];
    let src = 0;
    let f1 = 300;
    let f2 = 900;
    if (tk && t >= tk.t && t < tk.t + tk.dur) {
      const u = (t - tk.t) / tk.dur;
      const p = tokenProfile(u, shapes[k]);
      f1 = p.f1;
      f2 = p.f2;
      phase += (tk.pitch * (1.1 - 0.22 * u)) / sampleRate;
      if (phase >= 1) phase -= 1;
      src = (2 * phase - 1) * p.amp;
      if (shapes[k].burst && u < 0.05) src += (rand() * 2 - 1) * 0.6 * (1 - u / 0.05);
    }
    out[i] = resonate(src, f1, 90, 0) + 0.6 * resonate(src, f2, 130, 2);
  }
  let peak = 1e-9;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < n; i++) out[i] = (out[i] / peak) * 0.8;
  return { samples: out, sampleRate };
}

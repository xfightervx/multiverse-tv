/**
 * Speech → per-frame features that drive motion ("weights" for the audio→motion model):
 *   loudness and its change, pitch (speaker-normalised) and its change, voicing, syllable onsets,
 *   time since the phrase started and time to the next pause (narration is pre-rendered, so we can look ahead).
 */
export const FEATURES = ['loud', 'dLoud', 'pitch', 'dPitch', 'voiced', 'onset', 'phrase', 'toPause'] as const;
export type AudioFeatures = Float32Array[]; // one vector per frame, FEATURES order

function f0(frame: Float32Array, sr: number): number {
  // autocorrelation pitch in 70..400 Hz, 0 when unvoiced
  let energy = 0;
  for (const v of frame) energy += v * v;
  if (energy / frame.length < 1e-5) return 0;
  const minLag = Math.floor(sr / 400);
  const maxLag = Math.floor(sr / 70);
  let best = 0;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i + lag < frame.length; i++) s += frame[i] * frame[i + lag];
    if (s > best) { best = s; bestLag = lag; }
  }
  return best / energy > 0.35 && bestLag ? sr / bestLag : 0;
}

export function audioFeatures(samples: Float32Array, sr: number, fps: number): AudioFeatures {
  const hop = Math.round(sr / fps);
  const win = Math.round(sr * 0.04);
  const n = Math.floor(samples.length / hop);
  const loud = new Float32Array(n);
  const pitch = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const a = k * hop;
    let s = 0;
    for (let i = a; i < a + hop && i < samples.length; i++) s += samples[i] * samples[i];
    loud[k] = Math.max(0, (10 * Math.log10(s / hop + 1e-9) + 60) / 60);
    pitch[k] = f0(samples.subarray(a, Math.min(samples.length, a + win)), sr);
  }
  // normalise loudness to the clip, pitch to the speaker (z-score of voiced frames, in semitones)
  const lmax = Math.max(...loud) || 1;
  const voicedP = Array.from(pitch).filter((p) => p > 0).map((p) => 12 * Math.log2(p));
  const pm = voicedP.reduce((a, b) => a + b, 0) / Math.max(1, voicedP.length);
  const ps = Math.sqrt(voicedP.reduce((a, b) => a + (b - pm) ** 2, 0) / Math.max(1, voicedP.length)) || 1;
  const speaking = (k: number) => loud[k] / lmax > 0.55;
  const out: AudioFeatures = [];
  let phraseStart = -1;
  for (let k = 0; k < n; k++) {
    const l = loud[k] / lmax;
    const pz = pitch[k] > 0 ? (12 * Math.log2(pitch[k]) - pm) / ps : 0;
    const prevL = k ? loud[k - 1] / lmax : l;
    const prevP = k && pitch[k - 1] > 0 ? (12 * Math.log2(pitch[k - 1]) - pm) / ps : pz;
    if (speaking(k) && (k === 0 || !speaking(k - 1))) phraseStart = k;
    let toPause = 0;
    while (k + toPause < n && speaking(k + toPause) && toPause < fps * 3) toPause++;
    out.push(Float32Array.from([
      l, (l - prevL) * 4, Math.max(-2.5, Math.min(2.5, pz)), Math.max(-2, Math.min(2, (pz - prevP) * 2)),
      pitch[k] > 0 ? 1 : 0, Math.max(0, l - prevL) * 6,
      speaking(k) && phraseStart >= 0 ? Math.min(1, (k - phraseStart) / (fps * 2)) : 0, Math.min(1, toPause / (fps * 2)),
    ]));
  }
  return out;
}

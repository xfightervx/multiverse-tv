/**
 * Offline sanity check: run the lip-sync tokenizer on speech samples with known transcripts
 * and compare detected syllables against hand-counted ones. `npm run check:lipsync`
 */
import { existsSync } from 'node:fs';
import { buildSpeechTrack } from '../src/engine/lipsync/tokenize';
import { VISEMES } from '../src/engine/lipsync/types';
import { readWav } from '../src/director/wav';
import { synthGibberish, tokensFromText, type GibberishVoice } from '../src/engine/lipsync/gibberish';

const SAMPLES = [
  { file: 'public/samples/jfk.wav', expected: 29 },
  { file: 'public/samples/harvard.wav', expected: 90 },
  { file: 'public/samples/tts.wav', expected: 26 },
];

let worst = 0;
// the speech samples aren't in the repo (unclear licensing); put your own WAVs with known syllable counts here
for (const s of SAMPLES) {
  if (!existsSync(s.file)) { console.log(`${s.file.padEnd(28)} missing, skipped`); continue; }
  const audio = readWav(s.file);
  const t0 = performance.now();
  const track = buildSpeechTrack(audio);
  const ms = performance.now() - t0;
  const got = track.syllables.length;
  const err = (got - s.expected) / s.expected;
  worst = Math.max(worst, Math.abs(err));
  const visemeCounts: Record<string, number> = {};
  for (const v of track.viseme) visemeCounts[VISEMES[v]] = (visemeCounts[VISEMES[v]] ?? 0) + 1;
  console.log(
    `${s.file.padEnd(28)} ${track.duration.toFixed(1)}s  syllables ${String(got).padStart(3)} / ${s.expected}` +
      `  (${(err * 100).toFixed(0)}%)  ${ms.toFixed(0)}ms  visemes ${JSON.stringify(visemeCounts)}`,
  );
}
console.log(`worst syllable-count error: ${(worst * 100).toFixed(0)}%`);

// Gibberish round-trip: synthesized "gwab"s should be detected as exactly one syllable each.
const line = 'Good evening! Tonight, scientists confirm that gravity is tiny invisible hands.';
const voices: Record<string, GibberishVoice> = {
  gwab: { words: ['gwab'], rate: 5.5, f0: 110 },
  bweep: { words: ['bweep', 'glorp'], rate: 6.5, f0: 260 },
  mlem: { words: ['mlem', 'blorp'], rate: 4, f0: 85 },
};
for (const [name, voice] of Object.entries(voices)) {
  const { tokens, duration } = tokensFromText(line, voice);
  const audio = synthGibberish(tokens, duration);
  const got = buildSpeechTrack(audio).syllables.length;
  console.log(`gibberish ${name.padEnd(6)} tokens ${tokens.length}  re-detected ${got}  ${got === tokens.length ? 'OK' : 'MISMATCH'}`);
}

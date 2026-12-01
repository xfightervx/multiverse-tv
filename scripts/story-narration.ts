/**
 * Voice an emotion-tagged story line by line with macOS `say`, so every line's feeling has an exact time span.
 *   npx tsx scripts/story-narration.ts director/narrator/stories/<name>.json
 * Story: { voice, rate, lines: [{ text, emotion, accent?, intensity?, pause? (s after the line, default 0.55) }] }
 * Output: .cache/narration/<name>.wav + <name>.beats.json ([{ start, end, emotion, accent, intensity }] for narrate({ beats })).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { readWav, writeWav } from '../src/director/wav';
import type { EmotionBeat } from '../src/skeleton/narrate';

const storyPath = resolve(process.argv[2] ?? 'director/narrator/stories/lantern.json');
const name = basename(storyPath, '.json');
const story = JSON.parse(readFileSync(storyPath, 'utf8')) as {
  voice?: string; rate?: number;
  lines: { text: string; emotion: EmotionBeat['emotion']; accent?: boolean; intensity?: number; pause?: number }[];
};
const OUT = join(process.cwd(), '.cache/narration');
const tmp = join(OUT, `${name}-lines`);
mkdirSync(tmp, { recursive: true });
const RATE = 22050;
const lead = 0.6;
const parts: Float32Array[] = [new Float32Array(Math.round(lead * RATE))];
const beats: EmotionBeat[] = [];
let t = lead;
story.lines.forEach((line, k) => {
  const aiff = join(tmp, `${k}.aiff`), wav = join(tmp, `${k}.wav`);
  execFileSync('say', ['-v', story.voice ?? 'Daniel', '-r', String(story.rate ?? 150), '-o', aiff, line.text]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', aiff, '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', wav]);
  const pcm = readWav(wav).samples;
  // trim say's leading/trailing silence so the beat spans the words
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < 0.01) a++;
  while (b > a && Math.abs(pcm[b]) < 0.01) b--;
  const words = pcm.subarray(Math.max(0, a - 200), Math.min(pcm.length, b + 400));
  beats.push({ start: +t.toFixed(3), end: +(t + words.length / RATE).toFixed(3), emotion: line.emotion, accent: !!line.accent, intensity: line.intensity ?? 1 });
  parts.push(words);
  t += words.length / RATE;
  const gap = new Float32Array(Math.round((line.pause ?? 0.55) * RATE));
  parts.push(gap);
  t += gap.length / RATE;
});
const samples = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
let o = 0;
for (const p of parts) { samples.set(p, o); o += p.length; }
writeWav(join(OUT, `${name}.wav`), { samples, sampleRate: RATE });
writeFileSync(join(OUT, `${name}.beats.json`), JSON.stringify(beats, null, 1));
rmSync(tmp, { recursive: true, force: true });
console.log(`${story.lines.length} lines, ${t.toFixed(1)} s → .cache/narration/${name}.wav + ${name}.beats.json (${beats.filter((b) => b.accent).length} accents)`);

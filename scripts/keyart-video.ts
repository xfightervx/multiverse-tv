/**
 * The key-art narrator animated: the authored drawing as a cutout rig (keyArtRig), driven by the same
 * performance layer as before (narrate.ts: breathing, prosody-timed nods and gestures, blinks, glances at
 * the page) plus lip-sync visemes from the narration audio.
 *   npx tsx scripts/keyart-video.ts <capture-dirs> <narration.wav> <name> [--calm 0.55] [--seed 1] [--frames 0,40] [--energy <json>]
 * --energy: speech→motion-energy curves from scripts/data_pipeline/04_predict_energy.py (soft modulation of gestures + head).
 * --style charisma: quieter head, bigger slower body + hands. --beats <story.beats.json>: [{start, end, emotion, accent}] →
 *   snapped, held emotion accents (eyes lead, then head, then body + hand) and a slow baseline feeling per beat.
 * Output: director/videos/<name>.mp4 (or the listed frames as PNGs in .cache/keyart-video/).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readWav } from '../src/director/wav';
import { buildSpeechTrack } from '../src/engine/lipsync/tokenize';
import { keyArtRig, REST, type KeyState } from '../src/narrator/keyart/narrator';
import { roomBack, roomFront, roomLayout } from '../src/narrator/room';
import { audioFeatures } from '../src/skeleton/audio';
import { matchMotion } from '../src/skeleton/match';
import { narrate, seatedPose } from '../src/skeleton/narrate';
import { BONE_INDEX, type V3 } from '../src/skeleton/topology';
import { renderFrames } from './lib/frames';
import { captureDirs, joinClips, loadClip } from './lib/library';

const ROOT = process.cwd();
const [capArg, wavArg, name] = process.argv.slice(2);
const opt = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
const clips = captureDirs(capArg).map(loadClip);
const lib = joinClips(clips);
const fps = lib.fps;
const wav = readWav(resolve(wavArg));
const q = audioFeatures(wav.samples, wav.sampleRate, fps);
const energy = opt('--energy') ? JSON.parse(readFileSync(resolve(opt('--energy')!), 'utf8')) : undefined;
if (energy && energy.fps !== fps) throw new Error(`energy curve is ${energy.fps} fps, the performance runs at ${fps}`);
const STYLES: Record<string, { head: number; body: number; sustain: number }> = { reader: { head: 1, body: 1, sustain: 1 }, charisma: { head: 0.45, body: 1.6, sustain: 1.6 } };
const style = STYLES[opt('--style') ?? 'reader'];
if (!style) throw new Error(`unknown --style (${Object.keys(STYLES).join(', ')})`);
const beats = opt('--beats') ? JSON.parse(readFileSync(resolve(opt('--beats')!), 'utf8')) : undefined;
const perf = narrate(q, fps, { calm: +(opt('--calm') ?? 0.55), seed: +(opt('--seed') ?? 1), texture: matchMotion(lib, q), book: true, energy, style, beats });
const mouth = buildSpeechTrack(wav);
const L = roomLayout(120);

const H = BONE_INDEX.get('head')!;
const rest = seatedPose().dirs[H];
const pitch = (d: V3) => Math.atan2(-d[2], -d[1]);
const roll = (d: V3) => Math.atan2(d[0], -d[1]);
const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function frame(i: number): string {
  const t = i / fps;
  const p = perf.poses[i];
  const d = p.dirs[H];
  // head: nods (pitch toward camera) tilt the drawing forward and drop it a little; roll tilts it sideways
  const dp = pitch(d) - pitch(rest), dr = roll(d) - roll(rest);
  const head = clamp((dp * 0.5 + dr * 0.8) * (180 / Math.PI), -5, 5);
  const headDy = clamp(dp * 28, -2, 4);
  // mouth from the lip-sync track: visemes rest, mbp, etc, ee, ai, o, u
  const k = Math.min(mouth.open.length - 1, Math.round(t * mouth.fps));
  const vis = mouth.viseme[k], open = mouth.open[k];
  const talking = mouth.level[k] > 0.08;
  const m: KeyState['mouth'] = open < 0.1 ? (vis === 1 ? 'M' : talking ? 'rest' : 'smile') : vis === 1 ? 'M' : vis === 2 ? 'F' : vis === 3 ? 'E' : vis >= 5 ? 'O' : 'A';
  const f = p.face;
  const ng = perf.nearGesture[i] ?? 0;
  const g = ease(Math.min(1, ng) / 0.9);
  // accents past 1 lift from the shoulder (the whole arm rises), not by flapping the forearm further (62° read as a wave)
  const lift = clamp((ng - 1) / 0.4, 0, 1);
  const s: KeyState = {
    lid: clamp(f.lidTop, 0.25, 1),
    mouth: m,
    look: [clamp(REST.look[0] + f.gazeX * 0.6, -1, 1), clamp(REST.look[1] + f.gazeY * 0.9, -0.3, 1)],
    brow: clamp(f.browUp * 0.8, -0.3, 0.6),
  };
  // gestures: a calm storyteller's open hand, forearm raised at most ~35°
  // the body moves mostly through the spine (hips stay planted in the chair), a little at the hips
  const lean = clamp(perf.lean[i] * (180 / Math.PI) * 0.25, -2.5, 2.5);
  // soft limit: eases into ±10° instead of flattening against a hard clamp at strong accents
  const spine = 10 * Math.tanh((perf.spine[i] * (180 / Math.PI) * 1.3) / 10);
  const char = keyArtRig(s, { head, headDy, breath: perf.breath[i], upper: -4 * g - 10 * lift, fore: -35 * g - 4 * lift, open: g > 0.28, lean, spine });
  // a very slow camera drift so a still frame never looks frozen
  const z = 1.0 + 0.012 * Math.sin(t * 0.06);
  return `<g transform="translate(640 380) scale(${z.toFixed(4)}) translate(-640 -380)">${roomBack(L, t, false)}<rect width="1280" height="720" fill="#1b2440" opacity="0.18"/>${char}</g>${roomFront(L)}`;
}

const only = opt('--frames')?.split(',').map(Number);
await renderFrames({
  // one frame folder per output name: two renders sharing a folder overwrite each other's frames
  root: ROOT, outDir: join(ROOT, '.cache/keyart-video', `${name}${only ? '-frames' : ''}`),
  mp4: join(ROOT, 'director/videos', `${name}${only ? '-frames' : ''}.mp4`),
  n: only ? only.length : perf.poses.length, fps, audio: only ? undefined : resolve(wavArg),
  svg: (i) => frame(only ? only[i] : i),
});
console.log(`${perf.gestures.length} gestures: ${perf.gestures.map((g) => `${g.kind.split(':')[0]}@${g.stroke}`).join(' ')}`);
process.exit(0);

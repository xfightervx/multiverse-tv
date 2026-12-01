/** Build a motion library from one or more capture folders (each: motion.json + audio.wav). */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readWav } from '../../src/director/wav';
import { audioFeatures } from '../../src/skeleton/audio';
import { motionEnergy, type MotionLibrary } from '../../src/skeleton/match';
import { retargetClip, type MocapFrame } from '../../src/skeleton/retarget';

export interface ClipData extends MotionLibrary {
  name: string;
  /** frames where the hand model really saw each hand (the person's own left/right) */
  hands: { L: boolean[]; R: boolean[] };
}

/** a folder that holds motion.json, or a parent folder of several such folders (comma lists allowed) */
export function captureDirs(arg: string): string[] {
  return arg.split(',').flatMap((a) => {
    const d = resolve(a);
    if (existsSync(join(d, 'motion.json'))) return [d];
    return readdirSync(d).map((x) => join(d, x)).filter((x) => statSync(x).isDirectory() && existsSync(join(x, 'motion.json')));
  });
}

export function loadClip(dir: string): ClipData {
  const m = JSON.parse(readFileSync(join(dir, 'motion.json'), 'utf8')) as { fps: number; size: [number, number]; frames: MocapFrame[] };
  const wav = readWav(join(dir, 'audio.wav'));
  const feats = audioFeatures(wav.samples, wav.sampleRate, m.fps);
  const n = Math.min(feats.length, m.frames.length);
  const frames = m.frames.slice(0, n);
  // only frames where the speaker is on screen: body AND face (b-roll of other people doesn't match the voice-over)
  const valid = frames.map((f) => !!f.pose && !!f.head);
  const hands = { L: frames.map((f, i) => valid[i] && !!f.hand_left), R: frames.map((f, i) => valid[i] && !!f.hand_right) };
  return { name: dir.split('/').pop()!, fps: m.fps, feats: feats.slice(0, n), poses: retargetClip(frames, 0.45, m.size), valid, hands };
}

/** concatenate clips; a few frames at every seam are invalid so no matched window spans two videos */
export function joinClips(clips: ClipData[], seam = 12): MotionLibrary {
  const out: MotionLibrary = { fps: clips[0].fps, feats: [], poses: [], valid: [] };
  const energy: number[] = [];
  for (const c of clips) {
    // speakers move at different overall levels: learn WHEN someone moves more, not how much this person moves
    const e = motionEnergy(c.poses);
    const vals = Array.from(e).filter((_, i) => c.valid[i]);
    const mu = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, vals.length)) || 1;
    e.forEach((v) => energy.push((v - mu) / sd));
    c.valid.forEach((v, i) => out.valid.push(v && i >= seam && i < c.valid.length - seam));
    out.feats.push(...c.feats);
    out.poses.push(...c.poses);
  }
  // per-speaker normalised energy measured worse in leave-one-video-out (r -0.01 vs 0.08), so it's opt-in only
  if (process.env.NORM_ENERGY) out.energy = Float32Array.from(energy);
  return out;
}

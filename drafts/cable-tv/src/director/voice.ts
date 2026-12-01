/**
 * Voices an action scene's lines: a distinct TTS voice per character, real audio → mouth tracks (the same
 * lip-sync analysis as the talk shows), lines spaced so nobody talks over anyone, mixed with the scene's SFX.
 */
import type { TtsVoice } from '../assets/manifest';
import { buildSpeechTrack, type PcmAudio } from '../engine/lipsync';
import { renderSfx } from '../engine/sfx';
import { loadScene, type ActionClip } from '../scene/render';
import type { FigureDesign } from '../scene/design';
import type { TtsProvider } from './providers/tts';

const SR = 22050;
const FPS = 100;
const VOICES = ['Fred', 'Ralph', 'Albert', 'Junior', 'Daniel', 'Kathy', 'Karen'];

/** a stable, distinct voice per character (name-hashed), pitched by build so big guys sound big */
export function voiceFor(d: FigureDesign, taken: Set<string>): TtsVoice {
  let h = 0;
  for (const ch of d.name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  let voice = VOICES[Math.abs(h) % VOICES.length];
  for (let k = 1; taken.has(voice) && k < VOICES.length; k++) voice = VOICES[(Math.abs(h) + k) % VOICES.length];
  taken.add(voice);
  const big = d.body.w > 1.1 ? -0.12 : d.limbs.leg > 1.1 ? 0.04 : 0;
  const pitch = Math.max(0.78, Math.min(1.3, 1 + ((Math.abs(h >> 4) % 21) - 10) / 70 + big + (d.powers ? -0.06 : 0)));
  return { voice, rate: 185 + (Math.abs(h >> 8) % 30), pitch: +pitch.toFixed(3) };
}

function trim(pcm: PcmAudio, thr = 0.01): PcmAudio {
  const s = pcm.samples;
  let a = 0;
  let b = s.length - 1;
  while (a < b && Math.abs(s[a]) < thr) a++;
  while (b > a && Math.abs(s[b]) < thr) b--;
  const pad = Math.round(0.04 * pcm.sampleRate);
  return { samples: s.slice(Math.max(0, a - pad), Math.min(s.length, b + pad)), sampleRate: pcm.sampleRate };
}

const b64 = (x: Float32Array) => Buffer.from(Uint8Array.from(x, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255))).toString('base64');

/** fills clip.lines[].dur and clip.speech, and returns the final mix (SFX + voices) */
export async function voiceClip(clip: ActionClip, tts: TtsProvider): Promise<PcmAudio> {
  const lines = clip.lines ?? [];
  const taken = new Set<string>();
  const voices = new Map(clip.actors.map((a) => [a.id, voiceFor(a.design, taken)]));
  const pieces: { at: number; actor: string; pcm: Float32Array; track: ReturnType<typeof buildSpeechTrack> }[] = [];
  let free = 0;
  for (const line of lines.sort((a, b) => a.t - b.t)) {
    const base = voices.get(line.actor) ?? { voice: 'Fred', rate: 190, pitch: 1 };
    // delivery: reactions come out fast and high, comebacks slow and flat, the punchline gets room
    const v = line.kind === 'reaction' || line.kind === 'tussle' ? { ...base, rate: base.rate + 22, pitch: +(base.pitch * 1.06).toFixed(3) }
      : line.kind === 'counter' || line.kind === 'button' ? { ...base, rate: base.rate - 18, pitch: +(base.pitch * 0.97).toFixed(3) } : base;
    const pcm = trim(await tts.synthesize(line.text, v));
    // never talk over the previous line; a beat of silence before the punchline
    line.t = +Math.max(line.t, free + (line.kind === 'button' ? 0.55 : 0.12)).toFixed(2);
    line.dur = +(pcm.samples.length / SR).toFixed(2);
    free = line.t + line.dur;
    pieces.push({ at: line.t, actor: line.actor, pcm: pcm.samples, track: buildSpeechTrack(pcm) });
  }
  clip.lines = lines;
  const s = loadScene(clip);
  clip.duration = Math.max(s.compiled.duration, free + 1.2);
  const n = Math.ceil(clip.duration * SR);
  const mix = new Float32Array(n);
  const sfx = renderSfx(s.compiled.sfx, clip.duration);
  for (let i = 0; i < n && i < sfx.length; i++) mix[i] = sfx[i] * 0.7;
  for (const p of pieces) {
    let peak = 1e-9;
    for (const v of p.pcm) peak = Math.max(peak, Math.abs(v));
    const off = Math.round(p.at * SR);
    for (let j = 0; j < p.pcm.length && off + j < n; j++) mix[off + j] += (p.pcm[j] / peak) * 0.85;
  }
  // per-actor mouth tracks at 100 fps, like the talk-show clip packages
  const frames = Math.ceil(clip.duration * FPS);
  clip.speech = {};
  for (const a of clip.actors) {
    const open = new Float32Array(frames), width = new Float32Array(frames).fill(0.5), round = new Float32Array(frames).fill(0.2), level = new Float32Array(frames);
    for (const p of pieces.filter((q) => q.actor === a.id)) {
      const off = Math.round(p.at * FPS);
      for (let j = 0; j < p.track.open.length && off + j < frames; j++) {
        open[off + j] = p.track.open[j];
        width[off + j] = p.track.width[j];
        round[off + j] = p.track.round[j];
        level[off + j] = p.track.level[j];
      }
    }
    clip.speech[a.id] = { fps: FPS, open: b64(open), width: b64(width), round: b64(round), level: b64(level) };
  }
  let peak = 1e-9;
  for (const v of mix) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.98) for (let i = 0; i < n; i++) mix[i] *= 0.98 / peak;
  return { samples: mix, sampleRate: SR };
}

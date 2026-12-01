import { CHARACTERS, PROPS, byId, type PropAsset } from '../assets/manifest';
import { MOUTH_STYLES, canArticulate } from '../components/mouth/mouthStyles';
import {
  buildSpeechTrack,
  gibberishTrack,
  synthGibberish,
  tokensFromText,
  type MouthTrack,
  type PcmAudio,
} from '../engine/lipsync';
import type { TtsProvider } from './providers/tts';
import type { ClipPackage, ShowIdentity, ShowScript } from './types';

const SAMPLE_RATE = 22050;
const FPS = 100;
const DEFAULT_PAUSE = 0.3;
const LEAD_IN = 0.6;
const TAIL = 0.8;

export interface BuildTimings {
  ttsMs: number;
  lipsyncMs: number;
  gibberishMs: number;
  totalMs: number;
}

/** TTS engines pad lines with silence; strip it so pauses are controlled by the script. */
function trimSilence(pcm: PcmAudio, threshold = 0.01, keep = 0.04): PcmAudio {
  const s = pcm.samples;
  let a = 0;
  let b = s.length - 1;
  while (a < b && Math.abs(s[a]) < threshold) a++;
  while (b > a && Math.abs(s[b]) < threshold) b--;
  const pad = Math.round(keep * pcm.sampleRate);
  return { samples: s.slice(Math.max(0, a - pad), Math.min(s.length, b + pad)), sampleRate: pcm.sampleRate };
}

function normalize(samples: Float32Array, peak = 0.8): Float32Array {
  let max = 1e-9;
  for (const s of samples) max = Math.max(max, Math.abs(s));
  return samples.map((s) => (s / max) * peak);
}

const toB64 = (x: Float32Array) => Buffer.from(Uint8Array.from(x, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255))).toString('base64');

/** Script + identity → one mixed audio track, per-actor mouth tracks, and absolutely-timed cues. */
export async function buildClip(
  identity: ShowIdentity,
  script: ShowScript,
  tts: TtsProvider,
  episode: number,
  extraProps: PropAsset[] = [],
): Promise<{ pkg: ClipPackage; audio: PcmAudio; timings: BuildTimings }> {
  const t0 = performance.now();
  const timings: BuildTimings = { ttsMs: 0, lipsyncMs: 0, gibberishMs: 0, totalMs: 0 };
  const cast = identity.cast.map((c) => {
    const ch = byId(CHARACTERS, c.characterId);
    const mouth = byId(MOUTH_STYLES, ch.rig.mouth);
    return { ...c, character: ch, mouth, articulates: canArticulate(mouth) };
  });
  const actor = (id: string) => cast.find((c) => c.actorId === id)!;
  const propFile = (id?: string) => (id ? [...PROPS, ...extraProps].find((p) => p.id === id)?.file : undefined);

  const pieces: { at: number; audio: Float32Array }[] = [];
  const segments: { actorId: string; at: number; track: MouthTrack }[] = [];
  const cues: ClipPackage['cues'] = [];
  let cursor = LEAD_IN;
  let zoom = 1;

  for (const [i, cue] of script.timeline.entries()) {
    if ('beat' in cue) {
      cursor += cue.beat;
      continue;
    }
    const who = actor(cue.actorId);
    let audio: Float32Array;
    let track: MouthTrack;
    if (who.articulates) {
      let s = performance.now();
      const pcm = trimSilence(await tts.synthesize(cue.dialogue, who.character.tts));
      timings.ttsMs += performance.now() - s;
      if (pcm.sampleRate !== SAMPLE_RATE) throw new Error(`TTS returned ${pcm.sampleRate} Hz, expected ${SAMPLE_RATE}`);
      s = performance.now();
      track = buildSpeechTrack(pcm);
      timings.lipsyncMs += performance.now() - s;
      audio = pcm.samples;
    } else {
      const s = performance.now();
      const { tokens, duration } = tokensFromText(cue.dialogue, who.mouth.gibberish, identity.channel * 31 + i);
      audio = synthGibberish(tokens, duration, SAMPLE_RATE).samples;
      track = gibberishTrack(tokens, duration);
      timings.gibberishMs += performance.now() - s;
    }
    const dur = audio.length / SAMPLE_RATE;
    pieces.push({ at: cursor, audio: normalize(audio) });
    segments.push({ actorId: who.actorId, at: cursor, track });
    zoom = cue.cameraZoom ?? zoom;
    cues.push({
      t: cursor,
      dur,
      actorId: who.actorId,
      text: cue.dialogue,
      subtitle: !who.articulates,
      emotion: cue.emotion ?? 'neutral',
      action: cue.action ?? 'idle',
      cameraZoom: zoom,
      propOverlay: cue.propOverlay,
      propFile: propFile(cue.propOverlay),
    });
    cursor += dur + (cue.pauseAfter ?? DEFAULT_PAUSE);
  }

  const duration = cursor + TAIL;
  const mix = new Float32Array(Math.ceil(duration * SAMPLE_RATE));
  for (const p of pieces) {
    const off = Math.round(p.at * SAMPLE_RATE);
    for (let j = 0; j < p.audio.length && off + j < mix.length; j++) mix[off + j] += p.audio[j];
  }

  const frames = Math.ceil(duration * FPS);
  const mouth: ClipPackage['mouth'] = {};
  for (const c of cast) {
    const ch = { open: new Float32Array(frames), width: new Float32Array(frames).fill(0.5), round: new Float32Array(frames).fill(0.2), level: new Float32Array(frames) };
    for (const seg of segments.filter((s) => s.actorId === c.actorId)) {
      const off = Math.round(seg.at * FPS);
      for (let j = 0; j < seg.track.open.length && off + j < frames; j++) {
        ch.open[off + j] = seg.track.open[j];
        ch.width[off + j] = seg.track.width[j];
        ch.round[off + j] = seg.track.round[j];
        ch.level[off + j] = seg.track.level[j];
      }
    }
    mouth[c.actorId] = { fps: FPS, open: toB64(ch.open), width: toB64(ch.width), round: toB64(ch.round), level: toB64(ch.level) };
  }

  const pkg: ClipPackage = {
    version: 1,
    id: `ch${identity.channel}-ep${episode}`,
    channel: identity.channel,
    dimension: identity.dimension,
    formatId: identity.formatId,
    backgroundId: identity.backgroundId,
    showTitle: script.showTitle,
    episodeTitle: script.episodeTitle,
    tickerText: script.tickerText,
    duration,
    audio: 'clip.wav',
    cast: cast.map((c) => ({ actorId: c.actorId, characterId: c.characterId, name: c.character.name, slot: c.slot, articulates: c.articulates })),
    cues,
    mouth,
  };
  timings.totalMs = performance.now() - t0;
  return { pkg, audio: { samples: mix, sampleRate: SAMPLE_RATE }, timings };
}

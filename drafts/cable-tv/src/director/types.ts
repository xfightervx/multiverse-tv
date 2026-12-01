import type { Slot } from '../assets/manifest';

export type Emotion = 'neutral' | 'wide' | 'squint' | 'angry' | 'derpy';
export type Action = 'idle' | 'point' | 'wave' | 'shrug' | 'present';

export const EMOTIONS: Emotion[] = ['neutral', 'wide', 'squint', 'angry', 'derpy'];
export const ACTIONS: Action[] = ['idle', 'point', 'wave', 'shrug', 'present'];

/** What a channel number deterministically means: same seed → same show, new episodes. */
export interface ShowIdentity {
  channel: number;
  dimension: string;
  formatId: string;
  backgroundId: string;
  cast: { actorId: string; characterId: string; slot: Slot; role: 'host' | 'guest' }[];
}

/** One step of a script: a spoken line, or a silent beat for comedic timing. */
export type ScriptCue =
  | {
      actorId: string;
      dialogue: string;
      emotion?: Emotion;
      action?: Action;
      cameraZoom?: number;
      propOverlay?: string;
      /** silence after the line, seconds (default 0.3) */
      pauseAfter?: number;
    }
  | { beat: number; emotion?: Emotion; actorId?: string };

/** What the script writer (Claude now, Gemini later) produces for a given identity. */
export interface ShowScript {
  showTitle: string;
  episodeTitle: string;
  tickerText: string;
  timeline: ScriptCue[];
}

/** A finished, self-contained clip: everything the stage needs, no network calls during playback. */
export interface ClipPackage {
  version: 1;
  id: string;
  channel: number;
  dimension: string;
  formatId: string;
  backgroundId: string;
  showTitle: string;
  episodeTitle: string;
  tickerText: string;
  duration: number;
  /** path relative to clip.json */
  audio: string;
  cast: {
    actorId: string;
    characterId: string;
    name: string;
    slot: Slot;
    articulates: boolean;
  }[];
  cues: {
    t: number;
    dur: number;
    actorId: string;
    text: string;
    /** gibberish speakers get translated subtitles */
    subtitle: boolean;
    emotion: Emotion;
    action: Action;
    cameraZoom: number;
    propOverlay?: string;
    /** resolved image path for propOverlay, so channel-generated props need no manifest lookup */
    propFile?: string;
  }[];
  /** per-actor mouth performance at `fps`, channels quantized to bytes and base64-encoded */
  mouth: Record<string, { fps: number; open: string; width: string; round: string; level: string }>;
}

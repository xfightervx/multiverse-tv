/** Normalized mouth pose. Every mouth renderer consumes this, whatever it looks like. */
export interface MouthParams {
  /** 0 = lips closed, 1 = jaw fully dropped */
  open: number;
  /** 0 = narrow/puckered, 0.5 = neutral, 1 = stretched wide ("ee") */
  width: number;
  /** 0 = flat, 1 = rounded/pursed ("oo") */
  round: number;
}

/** Cartoon mouth shapes (a reduced Preston Blair set). */
export type Viseme = 'rest' | 'mbp' | 'etc' | 'ee' | 'ai' | 'o' | 'u';

export const VISEMES: Viseme[] = ['rest', 'mbp', 'etc', 'ee', 'ai', 'o', 'u'];

export const VISEME_TARGETS: Record<Viseme, MouthParams> = {
  rest: { open: 0, width: 0.5, round: 0.2 },
  mbp: { open: 0, width: 0.45, round: 0.35 },
  etc: { open: 0.25, width: 0.6, round: 0.1 },
  ee: { open: 0.35, width: 0.95, round: 0 },
  ai: { open: 1, width: 0.6, round: 0.1 },
  o: { open: 0.7, width: 0.25, round: 0.8 },
  u: { open: 0.25, width: 0.1, round: 1 },
};

export interface PcmAudio {
  samples: Float32Array;
  sampleRate: number;
}

export interface Syllable {
  /** time of the syllable nucleus (energy peak), seconds */
  t: number;
  start: number;
  end: number;
  viseme: Viseme;
}

/** A mouth performance sampled at a fixed frame rate, ready to be played back against audio. */
export interface MouthTrack {
  fps: number;
  duration: number;
  open: Float32Array;
  width: Float32Array;
  round: Float32Array;
  /** index into VISEMES */
  viseme: Uint8Array;
  /** normalized loudness 0..1, handy for head bob / squash */
  level: Float32Array;
  syllables: Syllable[];
}

/**
 * Named narrator states for annotating, shared by the annotation page (annotate.html) and scripts/notes.ts,
 * so a note pinned on "blink" is re-rendered in exactly that state when it is worked on.
 */
import { REST, RIG_REST, type KeyState, type RigPose } from '../narrator/keyart/narrator';

export interface Preset {
  label: string;
  key: KeyState;
  rig: RigPose;
}

export const PRESETS: Record<string, Preset> = {
  rest: { label: 'Rest (key art)', key: REST, rig: RIG_REST },
  blink: { label: 'Blink', key: { ...REST, lid: 1 }, rig: RIG_REST },
  'half-lid': { label: 'Sleepy (lid 0.7)', key: { ...REST, lid: 0.7 }, rig: RIG_REST },
  'glance-down': { label: 'Glance at the page', key: { ...REST, look: [0.1, 0.9], lid: 0.6 }, rig: { ...RIG_REST, head: 5, headDy: 3 } },
  'glance-camera': { label: 'Look at viewer', key: { ...REST, look: [-0.6, 0] }, rig: RIG_REST },
  'mouth-A': { label: 'Mouth A', key: { ...REST, mouth: 'A' }, rig: RIG_REST },
  'mouth-E': { label: 'Mouth E', key: { ...REST, mouth: 'E' }, rig: RIG_REST },
  'mouth-O': { label: 'Mouth O', key: { ...REST, mouth: 'O' }, rig: RIG_REST },
  'mouth-M': { label: 'Mouth M (closed)', key: { ...REST, mouth: 'M' }, rig: RIG_REST },
  'mouth-F': { label: 'Mouth F', key: { ...REST, mouth: 'F' }, rig: RIG_REST },
  'mouth-rest': { label: 'Mouth rest (talking pause)', key: { ...REST, mouth: 'rest' }, rig: RIG_REST },
  'brow-up': { label: 'Brows up (interest) + O', key: { ...REST, brow: 0.6, mouth: 'O' }, rig: RIG_REST },
  'brow-down': { label: 'Brows down (thoughtful) + M', key: { ...REST, brow: -0.3, mouth: 'M' }, rig: RIG_REST },
  breath: { label: 'Breath in', key: REST, rig: { ...RIG_REST, breath: 1 } },
  'head-tilt': { label: 'Head tilt / nod', key: { ...REST, mouth: 'O' }, rig: { ...RIG_REST, head: 4, headDy: 2 } },
  'gesture-mid': { label: 'Gesture (half)', key: { ...REST, mouth: 'A', brow: 0.4 }, rig: { ...RIG_REST, upper: -2, fore: -18, open: true } },
  'gesture-full': { label: 'Gesture (full, ~35°)', key: { ...REST, mouth: 'E', brow: 0.5 }, rig: { ...RIG_REST, upper: -4, fore: -35, open: true } },
};

export type NoteStatus = 'open' | 'done' | 'wontfix';

export interface Note {
  id: string;
  /** display number */
  n: number;
  /** pin (or box top-left) in FULL-FRAME coordinates (1280×720) */
  x: number;
  y: number;
  /** box size, when the note marks an area */
  w?: number;
  h?: number;
  /** state the note was made on (a PRESETS key) */
  state: string;
  category: string;
  severity: 'minor' | 'major';
  text: string;
  status: NoteStatus;
  /** Claude's answer when it works on the note, plus before/after crop paths (project-relative) */
  reply?: string;
  before?: string;
  after?: string;
  created: string;
  updated: string;
}

/** full-frame → the key art's character frame (narrator.ts: character drawn at translate(-42, 0) inside translate(0, -12)) */
export const toCharFrame = (x: number, y: number) => ({ x: x + 42, y: y + 12 });

export const CATEGORIES = ['face', 'eyes', 'brows', 'nose', 'mouth', 'beard', 'hair', 'ear', 'glasses', 'hands', 'arms', 'body', 'legs', 'book', 'chair', 'room', 'other'];

/** The 1280×720 review frame (room + narrator) for a preset; the same frame the review packets use. */
import { keyArtRig } from '../narrator/keyart/narrator';
import { roomBack, roomFront, roomLayout } from '../narrator/room';
import { PRESETS } from './presets';

export function frameSvg(state: string): string {
  const pr = PRESETS[state] ?? PRESETS.rest;
  const L = roomLayout(120);
  return `${roomBack(L, 3, false)}<rect width="1280" height="720" fill="#1b2440" opacity="0.18"/>${keyArtRig(pr.key, pr.rig)}${roomFront(L)}`;
}

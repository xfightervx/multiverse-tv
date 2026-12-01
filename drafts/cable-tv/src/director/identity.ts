import { CHARACTERS, FORMATS, byId } from '../assets/manifest';
import { MOUTH_STYLES, canArticulate } from '../components/mouth/mouthStyles';
import { hashSeed, pick, rng } from '../shared/rng';
import type { ShowIdentity } from './types';

const articulates = (characterId: string) =>
  canArticulate(byId(MOUTH_STYLES, byId(CHARACTERS, characterId).rig.mouth));

/** Channel number → show identity. Pure and deterministic: channel 482 is always the same show. */
export function identityFor(channel: number): ShowIdentity {
  const rand = rng(hashSeed(channel + 1));
  const format = pick(rand, FORMATS);
  const hosts = CHARACTERS.filter((c) => articulates(c.id));
  const host = pick(rand, hosts);
  const others = CHARACTERS.filter((c) => c.id !== host.id);
  const cast = format.slots.map((slot, i) => {
    const character = i === 0 ? host : others.splice(Math.floor(rand() * others.length), 1)[0];
    return { actorId: `${character.id}_${i}`, characterId: character.id, slot, role: i === 0 ? ('host' as const) : ('guest' as const) };
  });
  const dimension = `DIM-${Math.floor(rand() * 0xfff).toString(16).toUpperCase().padStart(3, '0')}${String.fromCharCode(65 + Math.floor(rand() * 26))}`;
  return { channel, dimension, formatId: format.id, backgroundId: pick(rand, format.backgrounds), cast };
}

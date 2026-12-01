import type { CharacterAsset } from '../../assets/manifest';
import type { Action, Emotion } from '../../director/types';
import type { MouthParams } from '../../engine/lipsync';
import { byId } from '../../assets/manifest';
import { MOUTH_STYLES } from '../mouth/mouthStyles';

export interface RigState {
  mouth: MouthParams;
  /** speech loudness 0..1 — drives head bob */
  level: number;
  emotion: Emotion;
  action: Action;
  /** seconds, for idle motion */
  t: number;
  /** per-actor phase offset so characters don't breathe/blink in unison */
  phase: number;
  uid: string;
}

const f = (n: number) => n.toFixed(1);
const STROKE = '#161616';

/** Where the head sits relative to the feet (origin), per body type. */
function headCenter(ch: CharacterAsset): { x: number; y: number } {
  if (ch.rig.body === 'none') return { x: 0, y: -175 };
  return { x: 0, y: ch.rig.head === 'tall' ? -350 : -330 };
}

function body(ch: CharacterAsset): string {
  const { outfit, skin } = ch.rig;
  if (ch.rig.body === 'suit') {
    return `<rect x="-22" y="-262" width="44" height="40" fill="${skin}" stroke="${STROKE}" stroke-width="4"/>
      <path d="M -88 -225 Q 0 -246 88 -225 L 78 0 L -78 0 Z" fill="${outfit}" stroke="${STROKE}" stroke-width="5" stroke-linejoin="round"/>
      <path d="M -30 -234 L 0 -150 L 30 -234 Z" fill="#f4f1ea" stroke="${STROKE}" stroke-width="3"/>
      <path d="M -9 -226 L 9 -226 L 14 -160 L 0 -140 L -14 -160 Z" fill="#c1121f" stroke="${STROKE}" stroke-width="3"/>`;
  }
  if (ch.rig.body === 'robe') {
    return `<rect x="-20" y="-262" width="40" height="40" fill="${skin}" stroke="${STROKE}" stroke-width="4"/>
      <path d="M -75 -228 Q 0 -250 75 -228 Q 105 -100 112 0 L -112 0 Q -105 -100 -75 -228 Z" fill="${outfit}" stroke="${STROKE}" stroke-width="5" stroke-linejoin="round"/>
      <path d="M 0 -236 L 0 0" stroke="${STROKE}" stroke-width="3" opacity="0.4"/>`;
  }
  return '';
}

function head(ch: CharacterAsset, t: number): string {
  const { skin } = ch.rig;
  const c = headCenter(ch);
  switch (ch.rig.head) {
    case 'round':
      return `<circle cx="${c.x}" cy="${c.y}" r="98" fill="${skin}" stroke="${STROKE}" stroke-width="5"/>`;
    case 'tall':
      return `<ellipse cx="${c.x}" cy="${c.y}" rx="78" ry="122" fill="${skin}" stroke="${STROKE}" stroke-width="5"/>`;
    case 'square':
      return `<rect x="${c.x - 92}" y="${c.y - 88}" width="184" height="176" rx="34" fill="${skin}" stroke="${STROKE}" stroke-width="5"/>`;
    case 'blob': {
      // wobbly felt blob: radius modulated around the outline
      const pts = Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2;
        const r = 150 + Math.sin(a * 3 + t * 2) * 6 + Math.cos(a * 5 - t * 1.5) * 4;
        return `${f(c.x + Math.cos(a) * r * 1.05)},${f(c.y + Math.sin(a) * r * 0.95)}`;
      });
      return `<polygon points="${pts.join(' ')}" fill="${skin}" stroke="${STROKE}" stroke-width="5" stroke-linejoin="round"/>`;
    }
  }
}

function accessory(ch: CharacterAsset, t: number): string {
  const c = headCenter(ch);
  const top = c.y - (ch.rig.head === 'tall' ? 122 : ch.rig.head === 'blob' ? 140 : 92);
  switch (ch.rig.accessory) {
    case 'antennae': {
      const sway = Math.sin(t * 3) * 8;
      return [-1, 1].map((s) => `<path d="M ${s * 30} ${top + 8} Q ${s * 40} ${top - 50} ${s * 55 + sway} ${top - 80}" fill="none" stroke="${STROKE}" stroke-width="5"/>
        <circle cx="${f(s * 55 + sway)}" cy="${top - 80}" r="12" fill="#ffd166" stroke="${STROKE}" stroke-width="4"/>`).join('');
    }
    case 'tophat':
      return `<rect x="-60" y="${top - 12}" width="120" height="18" rx="6" fill="#222" stroke="${STROKE}" stroke-width="3"/>
        <rect x="-40" y="${top - 100}" width="80" height="92" rx="6" fill="#222" stroke="${STROKE}" stroke-width="3"/>
        <rect x="-40" y="${top - 30}" width="80" height="12" fill="#c1121f"/>`;
    case 'horns':
      return [-1, 1].map((s) => `<path d="M ${s * 45} ${top + 22} Q ${s * 95} ${top - 20} ${s * 80} ${top - 75} Q ${s * 62} ${top - 20} ${s * 22} ${top + 10} Z" fill="#f4f1ea" stroke="${STROKE}" stroke-width="4" stroke-linejoin="round"/>`).join('');
    case 'hairdo':
      return `<path d="M -95 ${top + 40} Q -100 ${top - 40} -10 ${top - 40} Q 90 ${top - 50} 98 ${top + 30} Q 60 ${top - 5} 0 ${top + 5} Q -50 ${top - 5} -95 ${top + 40} Z" fill="#3d2b1f" stroke="${STROKE}" stroke-width="4" stroke-linejoin="round"/>`;
    default:
      return '';
  }
}

function eyes(ch: CharacterAsset, s: RigState): string {
  const c = headCenter(ch);
  const y = c.y - (ch.rig.body === 'none' ? 45 : 25);
  const spots: [number, number][] =
    ch.rig.eyes === 1 ? [[0, y]] : ch.rig.eyes === 2 ? [[-38, y], [38, y]] : [[-42, y + 6], [42, y + 6], [0, y - 42]];
  const blink = (s.t + s.phase * 1.7) % 3.4 < 0.12;
  const e = s.emotion;
  const rx = e === 'wide' ? 26 : 21;
  const ry = blink ? 2 : e === 'wide' ? 31 : e === 'squint' ? 8 : 25;
  const pupil = e === 'wide' ? 6 : 10;
  const look = 5;
  return spots
    .map(([x, yy], i) => {
      let out = `<ellipse cx="${x}" cy="${yy}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${STROKE}" stroke-width="4"/>`;
      if (!blink) {
        const dx = e === 'derpy' ? (i % 2 ? 9 : -7) : look;
        const dy = e === 'derpy' ? (i % 2 ? -8 : 6) : 0;
        out += `<circle cx="${x + dx}" cy="${yy + dy}" r="${Math.min(pupil, ry)}" fill="${STROKE}"/>`;
      }
      const lift = -s.level * 8;
      if (e === 'angry') {
        const side = x < 0 ? 1 : -1;
        out += `<path d="M ${x - 26 * side} ${yy - 38} L ${x + 22 * side} ${yy - 24}" stroke="${STROKE}" stroke-width="8" stroke-linecap="round"/>`;
      } else if (e !== 'squint') {
        out += `<path d="M ${x - 22} ${f(yy - 36 + lift)} Q ${x} ${f(yy - 46 + lift)} ${x + 22} ${f(yy - 36 + lift)}" fill="none" stroke="${STROKE}" stroke-width="6" stroke-linecap="round"/>`;
      }
      return out;
    })
    .join('');
}

/** Two-segment arm from a shoulder; angles in degrees from straight down, positive = outward. */
function arm(shoulder: { x: number; y: number }, side: 1 | -1, upper: number, elbow: number, color: string, skin: string): string {
  const a1 = (upper * Math.PI) / 180;
  const a2 = ((upper + elbow) * Math.PI) / 180;
  const ex = shoulder.x + side * Math.sin(a1) * 92;
  const ey = shoulder.y + Math.cos(a1) * 92;
  const hx = ex + side * Math.sin(a2) * 82;
  const hy = ey + Math.cos(a2) * 82;
  return `<path d="M ${f(shoulder.x)} ${f(shoulder.y)} L ${f(ex)} ${f(ey)} L ${f(hx)} ${f(hy)}" fill="none" stroke="${STROKE}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M ${f(shoulder.x)} ${f(shoulder.y)} L ${f(ex)} ${f(ey)} L ${f(hx)} ${f(hy)}" fill="none" stroke="${color}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${f(hx)}" cy="${f(hy)}" r="17" fill="${skin}" stroke="${STROKE}" stroke-width="4"/>`;
}

function arms(ch: CharacterAsset, s: RigState): string {
  const blob = ch.rig.body === 'none';
  const sy = blob ? -150 : -215;
  const sx = blob ? 135 : ch.rig.body === 'robe' ? 72 : 82;
  const color = ch.rig.outfit;
  const sway = Math.sin(s.t * 1.8 + s.phase) * 4;
  // [upper, elbow] for the front (+x) arm and back (−x) arm
  let front: [number, number] = [14 + sway, 8];
  let back: [number, number] = [14 - sway, 8];
  let raise = 0;
  switch (s.action) {
    case 'point':
      front = [98, -6];
      break;
    case 'wave':
      front = [150, -35 + Math.sin(s.t * 12) * 28];
      break;
    case 'shrug':
      front = back = [55, -115];
      raise = -12;
      break;
    case 'present':
      front = [68, -38 + Math.sin(s.t * 3) * 6];
      break;
  }
  return arm({ x: -sx, y: sy + raise }, -1, back[0], back[1], color, ch.rig.skin) + arm({ x: sx, y: sy + raise }, 1, front[0], front[1], color, ch.rig.skin);
}

/** Full character as SVG markup, origin at the feet, ~440 units tall, facing +x. */
export function renderCharacter(ch: CharacterAsset, s: RigState): string {
  const c = headCenter(ch);
  const mouthStyle = byId(MOUTH_STYLES, ch.rig.mouth);
  const breathe = Math.sin(s.t * 2.1 + s.phase) * 3;
  const bob = -s.level * 9;
  const tilt = Math.sin(s.t * 6 + s.phase) * s.level * 3;
  const mouthY = c.y + (ch.rig.body === 'none' ? 40 : 48);
  return `<g transform="translate(0 ${f(breathe * 0.4)})">
    ${body(ch)}
    <g transform="translate(0 ${f(bob + breathe)}) rotate(${f(tilt)} 0 ${c.y + 80})">
      ${head(ch, s.t)}
      ${accessory(ch, s.t)}
      ${eyes(ch, s)}
      <g transform="translate(0 ${mouthY}) scale(0.78)">${mouthStyle.render(s.mouth, s.uid)}</g>
    </g>
    ${arms(ch, s)}
  </g>`;
}

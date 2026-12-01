/**
 * Composed sets: a set is built from parametric parts (window + view, consoles, pipes, door) so every
 * scene gets a different room, and it exposes named anchors that choreography can target.
 */
import { rng } from '../shared/rng';
import { composeRoom } from './room';

export const WINDOWS = ['porthole', 'panorama'] as const;
export const VIEWS = ['stars', 'planet', 'nebula', 'wormhole'] as const;
export const DOOR_SIDES = ['left', 'right'] as const;

export interface SetParams {
  theme: 'spaceship';
  wall: string;
  trim: string;
  light: string;
  window: (typeof WINDOWS)[number];
  view: (typeof VIEWS)[number];
  consoles: 1 | 2 | 3;
  pipes: boolean;
  door: (typeof DOOR_SIDES)[number];
  seed: number;
  /** cutout = detailed construction-paper set; rig = lived-in perspective room */
  style?: 'toon' | 'cutout' | 'rig';
  /** rig rooms: flat TV lighting (default) or a moody key lamp */
  lighting?: 'flat' | 'lamp';
  /** rig rooms: which set kit (lab, galley, quarters, bridge, cargo); seeded when absent */
  room?: string;
}

export interface BlinkLight {
  x: number;
  y: number;
  color: string;
  rate: number;
}

export interface ComposedSet {
  /** key light for lit (rig) scenes: drives shading, rim light and cast shadows */
  key?: { x: number; y: number; color: string };
  back: string;
  front: string;
  floorY: number;
  /** named positions on the floor (x) choreography can walk to; `window`/`door` included */
  anchors: Record<string, { x: number; y: number }>;
  lights: BlinkLight[];
  doorX: number;
  /** the door's opening (x, y = top-left), for sets whose door isn't the default size and height */
  doorRect?: { x: number; y: number; w: number; h: number; color: string };
  /** per-frame layer drawn right after `back` (drifting stars, scrolling screens) */
  animate?: (t: number) => string;
}

const W = 1280;
const H = 720;
const FLOOR = 610;
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

export function normalizeSet(raw: any, seed: number, style: 'toon' | 'cutout' | 'rig' = 'toon'): SetParams {
  const r = raw ?? {};
  const consoles = Math.round(Number(r.consoles));
  return {
    theme: 'spaceship',
    wall: hex(r.wall, '#2b2d42'),
    trim: hex(r.trim, '#8d99ae'),
    light: hex(r.light, '#4cc9f0'),
    window: (WINDOWS as readonly string[]).includes(r.window) ? r.window : 'panorama',
    view: (VIEWS as readonly string[]).includes(r.view) ? r.view : 'planet',
    consoles: consoles === 1 || consoles === 2 || consoles === 3 ? consoles : 2,
    pipes: r.pipes !== false,
    door: r.door === 'left' ? 'left' : 'right',
    seed,
    style,
  };
}

function view(p: SetParams, x: number, y: number, w: number, h: number, rand: () => number): string {
  const stars = Array.from({ length: 60 }, () => `<circle cx="${(x + rand() * w).toFixed(0)}" cy="${(y + rand() * h).toFixed(0)}" r="${(0.8 + rand() * 1.8).toFixed(1)}" fill="#fff" opacity="${(0.4 + rand() * 0.6).toFixed(2)}"/>`).join('');
  let extra = '';
  if (p.view === 'planet') {
    const cx = x + w * (0.25 + rand() * 0.5);
    const cy = y + h * 0.6;
    const r = Math.min(w, h) * 0.38;
    extra = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e76f51"/><path d="M ${cx - r} ${cy - r * 0.2} Q ${cx} ${cy + r * 0.1} ${cx + r} ${cy - r * 0.25}" stroke="#f4a261" stroke-width="${r * 0.18}" fill="none" opacity="0.8"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${r * 1.7}" ry="${r * 0.3}" fill="none" stroke="#e9c46a" stroke-width="8" transform="rotate(-12 ${cx} ${cy})"/>`;
  } else if (p.view === 'nebula') {
    extra = Array.from({ length: 6 }, () => `<ellipse cx="${(x + rand() * w).toFixed(0)}" cy="${(y + rand() * h).toFixed(0)}" rx="${(60 + rand() * 120).toFixed(0)}" ry="${(30 + rand() * 60).toFixed(0)}" fill="${['#b5179e', '#7209b7', '#4361ee', '#4cc9f0'][Math.floor(rand() * 4)]}" opacity="0.35"/>`).join('');
  } else if (p.view === 'wormhole') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    extra = Array.from({ length: 7 }, (_, i) => `<ellipse cx="${cx}" cy="${cy}" rx="${(Math.min(w, h) * 0.45 * (1 - i / 8)).toFixed(0)}" ry="${(Math.min(w, h) * 0.3 * (1 - i / 8)).toFixed(0)}" fill="none" stroke="${i % 2 ? '#80ffdb' : '#7400b8'}" stroke-width="6" opacity="${(0.4 + i * 0.08).toFixed(2)}" transform="rotate(${i * 9} ${cx} ${cy})"/>`).join('');
  }
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#05051a"/>${stars}${extra}`;
}

export function composeSet(p: SetParams): ComposedSet {
  if (p.style === 'cutout') return composeCutoutShip(p);
  if (p.style === 'rig' && p.lighting !== 'lamp') return composeRoom(p);
  const rand = rng(p.seed);
  const lights: BlinkLight[] = [];
  const anchors: ComposedSet['anchors'] = {
    left: { x: 220, y: FLOOR },
    center: { x: W / 2, y: FLOOR },
    right: { x: 1060, y: FLOOR },
  };

  // wall + panel seams
  let back = `<rect width="${W}" height="${H}" fill="${p.wall}"/>
    <rect y="0" width="${W}" height="70" fill="${p.trim}" opacity="0.35"/>
    ${Array.from({ length: 9 }, (_, i) => `<line x1="${i * 160}" y1="70" x2="${i * 160}" y2="${FLOOR}" stroke="#000" stroke-opacity="0.25" stroke-width="3"/>`).join('')}
    <rect y="${FLOOR - 150}" width="${W}" height="6" fill="${p.light}" opacity="0.5"/>`;

  // window
  const doorX = p.door === 'left' ? 110 : W - 110;
  const winCx = p.door === 'left' ? 760 : 520;
  if (p.window === 'panorama') {
    const x = winCx - 300;
    back += `<rect x="${x - 12}" y="98" width="624" height="284" rx="40" fill="${p.trim}" stroke="#111" stroke-width="6"/>
      <clipPath id="win"><rect x="${x}" y="110" width="600" height="260" rx="30"/></clipPath>
      <g clip-path="url(#win)">${view(p, x, 110, 600, 260, rand)}</g>
      <line x1="${winCx}" y1="110" x2="${winCx}" y2="370" stroke="${p.trim}" stroke-width="10"/>`;
  } else {
    back += [-170, 0, 170].map((dx) => {
      const cx = winCx + dx;
      return `<circle cx="${cx}" cy="230" r="82" fill="${p.trim}" stroke="#111" stroke-width="6"/>
        <clipPath id="port${dx}"><circle cx="${cx}" cy="230" r="68"/></clipPath><g clip-path="url(#port${dx})">${view(p, cx - 68, 162, 136, 136, rand)}</g>
        ${Array.from({ length: 8 }, (_, i) => `<circle cx="${(cx + Math.cos((i / 8) * Math.PI * 2) * 76).toFixed(1)}" cy="${(230 + Math.sin((i / 8) * Math.PI * 2) * 76).toFixed(1)}" r="3.5" fill="#111"/>`).join('')}`;
    }).join('');
  }
  anchors.window = { x: winCx, y: FLOOR };

  // door
  back += `<rect x="${doorX - 85}" y="${FLOOR - 290}" width="170" height="290" rx="14" fill="${p.trim}" stroke="#111" stroke-width="6"/>
    <rect x="${doorX - 70}" y="${FLOOR - 275}" width="140" height="275" rx="8" fill="#1b1b2f" stroke="#111" stroke-width="4"/>
    <line x1="${doorX}" y1="${FLOOR - 275}" x2="${doorX}" y2="${FLOOR}" stroke="#000" stroke-width="4"/>
    <rect x="${doorX - 30}" y="${FLOOR - 320}" width="60" height="18" rx="4" fill="#111"/>`;
  lights.push({ x: doorX, y: FLOOR - 311, color: '#ff4d6d', rate: 1.2 });
  anchors.door = { x: doorX, y: FLOOR };

  // consoles, spread across the side away from the door
  const span = p.door === 'left' ? [330, 1180] : [100, 950];
  for (let i = 0; i < p.consoles; i++) {
    const cx = span[0] + ((i + 0.5) / p.consoles) * (span[1] - span[0]);
    if (Math.abs(cx - winCx) < 60 && p.consoles === 1) continue;
    back += `<g>
      <path d="M ${cx - 80} ${FLOOR} L ${cx - 70} ${FLOOR - 120} L ${cx + 70} ${FLOOR - 120} L ${cx + 80} ${FLOOR} Z" fill="${p.trim}" stroke="#111" stroke-width="6" stroke-linejoin="round"/>
      <path d="M ${cx - 75} ${FLOOR - 118} L ${cx - 55} ${FLOOR - 170} L ${cx + 55} ${FLOOR - 170} L ${cx + 75} ${FLOOR - 118} Z" fill="#1b1b2f" stroke="#111" stroke-width="5" stroke-linejoin="round"/>
      <rect x="${cx - 40}" y="${FLOOR - 162}" width="80" height="34" rx="4" fill="${p.light}" opacity="0.6"/>
      <circle cx="${cx - 25}" cy="${FLOOR - 98}" r="12" fill="#ff006e" stroke="#111" stroke-width="4"/>
    </g>`;
    for (let k = 0; k < 3; k++) lights.push({ x: cx + 10 + k * 18, y: FLOOR - 98, color: ['#80ffdb', '#ffbe0b', '#ff006e'][k], rate: 1.5 + rand() * 3 });
    anchors[`console${i + 1}`] = { x: cx, y: FLOOR };
  }

  // floor
  back += `<rect y="${FLOOR}" width="${W}" height="${H - FLOOR}" fill="#111827"/>
    ${Array.from({ length: 12 }, (_, i) => `<line x1="${i * 120 - 40}" y1="${FLOOR}" x2="${i * 140 - 200}" y2="${H}" stroke="${p.trim}" stroke-opacity="0.25" stroke-width="3"/>`).join('')}
    <rect y="${FLOOR - 4}" width="${W}" height="8" fill="${p.trim}"/>`;

  let front = '';
  if (p.pipes) {
    front += `<path d="M -10 668 Q 200 640 360 700 L 360 730 L -10 730 Z" fill="${p.trim}" stroke="#111" stroke-width="6"/>
      <path d="M ${W + 10} 40 L ${W - 60} 40 Q ${W - 90} 40 ${W - 90} 70 L ${W - 90} 140" fill="none" stroke="#111" stroke-width="34" stroke-linecap="round"/>
      <path d="M ${W + 10} 40 L ${W - 60} 40 Q ${W - 90} 40 ${W - 90} 70 L ${W - 90} 140" fill="none" stroke="${p.trim}" stroke-width="22" stroke-linecap="round"/>`;
    lights.push({ x: W - 90, y: 150, color: '#80ffdb', rate: 0.7 });
  }
  // rigged scenes are lit: a hanging work lamp is the key light (its position drives the characters' shading)
  let key: ComposedSet['key'];
  if (p.style === 'rig') {
    const lx = p.door === 'left' ? 900 : 380;
    const ly = 150;
    back += `<line x1="${lx}" y1="0" x2="${lx}" y2="${ly - 34}" stroke="#111" stroke-width="5"/>
      <path d="M ${lx - 46} ${ly} Q ${lx} ${ly - 70} ${lx + 46} ${ly} Z" fill="${p.trim}" stroke="#111" stroke-width="5" stroke-linejoin="round"/>
      <ellipse cx="${lx}" cy="${ly}" rx="44" ry="9" fill="#fff6dc" stroke="#111" stroke-width="4"/>`;
    key = { x: lx, y: ly + 6, color: '#ffe7b8' };
  }
  return { back, front, floorY: FLOOR, anchors, lights, doorX, key };
}

// ---------- detailed construction-paper spaceship ----------

const E = 'stroke="#1d1d1d" stroke-width="2.6" stroke-linejoin="round"';

function tint(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

const POSTERS = [
  ['SAFETY IS', 'A STATE', 'OF MIND'],
  ['DO NOT', 'LICK THE', 'REACTOR'],
  ['WEAR YOUR', 'HELMET', '(PROBABLY)'],
  ['NO SNACKS', 'ON THE', 'BRIDGE'],
];
const CONSOLE_LABELS = ['NAV', 'GRAVITY', 'ENGINE', 'COMMS', 'SNACKS', 'LASERS?'];

function cutoutView(p: SetParams, x: number, y: number, w: number, h: number, rand: () => number): string {
  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#0b0b2b"/>`;
  if (p.view === 'planet') {
    const cx = x + w * (0.3 + rand() * 0.4);
    const cy = y + h * 0.72;
    const r = Math.min(w, h) * 0.42;
    out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e76f51" ${E}/>
      <path d="M ${cx - r * 0.95} ${cy - r * 0.25} Q ${cx} ${cy - r * 0.05} ${cx + r * 0.95} ${cy - r * 0.3}" fill="none" stroke="#f4a261" stroke-width="${r * 0.16}"/>
      ${Array.from({ length: 5 }, () => `<circle cx="${(cx + (rand() - 0.5) * r * 1.2).toFixed(0)}" cy="${(cy + (rand() - 0.6) * r * 0.9).toFixed(0)}" r="${(r * (0.06 + rand() * 0.08)).toFixed(0)}" fill="#c45a3c"/>`).join('')}
      <circle cx="${x + w * 0.85}" cy="${y + h * 0.25}" r="${Math.min(w, h) * 0.08}" fill="#e9ecef" ${E}/>`;
  } else if (p.view === 'nebula') {
    out += Array.from({ length: 7 }, () => `<ellipse cx="${(x + rand() * w).toFixed(0)}" cy="${(y + rand() * h).toFixed(0)}" rx="${(50 + rand() * 110).toFixed(0)}" ry="${(25 + rand() * 50).toFixed(0)}" fill="${['#b5179e', '#7209b7', '#4361ee', '#4cc9f0'][Math.floor(rand() * 4)]}" opacity="0.45"/>`).join('');
  } else if (p.view === 'wormhole') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    out += Array.from({ length: 6 }, (_, i) => `<ellipse cx="${cx}" cy="${cy}" rx="${(Math.min(w, h) * 0.45 * (1 - i / 7)).toFixed(0)}" ry="${(Math.min(w, h) * 0.3 * (1 - i / 7)).toFixed(0)}" fill="${i % 2 ? '#80ffdb' : '#7400b8'}" ${E} transform="rotate(${i * 11} ${cx} ${cy})"/>`).join('');
  }
  // a tiny paper spaceship passing far away
  out += `<g transform="translate(${x + w * 0.15} ${y + h * 0.3}) scale(0.5)"><polygon points="0,0 40,8 0,16 8,8" fill="#ced4da" ${E}/></g>`;
  return out;
}

function composeCutoutShip(p: SetParams): ComposedSet {
  const rand = rng(p.seed);
  const wall = p.wall;
  const dark = tint(wall, 0.75);
  const light = tint(wall, 1.18);
  const trim = p.trim;
  const lights: BlinkLight[] = [];
  const anchors: ComposedSet['anchors'] = { left: { x: 220, y: FLOOR }, center: { x: W / 2, y: FLOOR }, right: { x: 1060, y: FLOOR } };
  const doorX = p.door === 'left' ? 115 : W - 115;
  const winCx = p.door === 'left' ? 760 : 520;
  const winW = p.window === 'panorama' ? 560 : 0;

  let back = `<rect width="${W}" height="${H}" fill="${wall}"/>`;
  // ceiling + beams
  back += `<rect width="${W}" height="78" fill="${dark}" ${E}/>`;
  for (let i = 0; i < 5; i++) back += `<polygon points="${i * 320 - 30},0 ${i * 320 + 30},0 ${i * 320 + 18},96 ${i * 320 - 18},96" fill="${trim}" ${E}/>`;
  // wall panels with rivets
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 2; j++) {
      const x = i * 160 + 8;
      const y = 100 + j * 175;
      back += `<rect x="${x}" y="${y}" width="144" height="160" rx="6" fill="${(i + j) % 2 ? wall : light}" ${E}/>`;
      for (const [rx, ry] of [[x + 10, y + 10], [x + 134, y + 10], [x + 10, y + 150], [x + 134, y + 150]]) back += `<circle cx="${rx}" cy="${ry}" r="3" fill="${dark}"/>`;
    }
  }
  // lower wall band + hazard stripes
  back += `<rect y="452" width="${W}" height="${FLOOR - 452}" fill="${dark}" ${E}/>`;
  back += `<rect y="${FLOOR - 26}" width="${W}" height="20" fill="#ffd60a" ${E}/>`;
  for (let x = -20; x < W; x += 36) back += `<polygon points="${x},${FLOOR - 26} ${x + 18},${FLOOR - 26} ${x + 36},${FLOOR - 6} ${x + 18},${FLOOR - 6}" fill="#1d1d1d"/>`;
  // vents
  for (const vx of [p.door === 'left' ? 1120 : 140, W / 2 + (p.door === 'left' ? -330 : 330)]) {
    back += `<rect x="${vx - 50}" y="470" width="100" height="56" rx="6" fill="${trim}" ${E}/>${[0, 1, 2, 3].map((k) => `<line x1="${vx - 40}" y1="${480 + k * 12}" x2="${vx + 40}" y2="${480 + k * 12}" stroke="#1d1d1d" stroke-width="4"/>`).join('')}`;
  }
  // window
  if (p.window === 'panorama') {
    const x = winCx - winW / 2;
    back += `<rect x="${x - 16}" y="104" width="${winW + 32}" height="262" rx="34" fill="${trim}" ${E}/>
      <clipPath id="cw"><rect x="${x}" y="118" width="${winW}" height="234" rx="24"/></clipPath>
      <g clip-path="url(#cw)">${cutoutView(p, x, 118, winW, 234, rand)}</g><rect x="${x}" y="118" width="${winW}" height="234" rx="24" fill="none" ${E}/>
      <rect x="${winCx - 6}" y="118" width="12" height="234" fill="${trim}" ${E}/>
      ${Array.from({ length: 10 }, (_, i) => `<circle cx="${x - 8 + (i / 9) * (winW + 16)}" cy="110" r="3.5" fill="#1d1d1d"/>`).join('')}`;
  } else {
    for (const dx of [-170, 0, 170]) {
      const cx = winCx + dx;
      back += `<circle cx="${cx}" cy="232" r="84" fill="${trim}" ${E}/><clipPath id="cp${dx}"><circle cx="${cx}" cy="232" r="66"/></clipPath>
        <g clip-path="url(#cp${dx})">${cutoutView(p, cx - 66, 166, 132, 132, rand)}</g><circle cx="${cx}" cy="232" r="66" fill="none" ${E}/>
        ${Array.from({ length: 10 }, (_, i) => `<circle cx="${(cx + Math.cos((i / 10) * Math.PI * 2) * 76).toFixed(1)}" cy="${(232 + Math.sin((i / 10) * Math.PI * 2) * 76).toFixed(1)}" r="3.5" fill="#1d1d1d"/>`).join('')}`;
    }
  }
  anchors.window = { x: winCx, y: FLOOR };
  // poster on the free wall
  const posterX = p.door === 'left' ? 1090 : 1000 - (p.window === 'panorama' ? 0 : 60);
  const lines = POSTERS[Math.floor(rand() * POSTERS.length)];
  back += `<g transform="translate(${posterX - 70} 128) rotate(${(rand() * 6 - 3).toFixed(1)} 70 90)"><rect width="140" height="180" fill="#fdf0d5" ${E}/>
    <circle cx="70" cy="58" r="28" fill="#e63946" ${E}/><path d="M 56 58 L 84 58" stroke="#fff" stroke-width="7"/>
    ${lines.map((l, i) => `<text x="70" y="${116 + i * 20}" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-size="15" fill="#1d1d1d">${l}</text>`).join('')}</g>`;
  // ceiling lights with soft cones
  for (const lx of [320, 640, 960]) {
    back += `<polygon points="${lx - 40},92 ${lx + 40},92 ${lx + 170},${FLOOR} ${lx - 170},${FLOOR}" fill="${p.light}" opacity="0.09"/>
      <rect x="${lx - 46}" y="78" width="92" height="18" rx="6" fill="#fefae0" ${E}/>`;
  }
  // drooping cables
  for (let i = 0; i < 3; i++) {
    const x0 = 160 + i * 380 + rand() * 60;
    const x1 = x0 + 160 + rand() * 80;
    const sag = 40 + rand() * 30;
    const col = ['#e63946', '#2a9d8f', '#ffb703'][i];
    back += `<path d="M ${x0} 80 Q ${(x0 + x1) / 2} ${80 + sag * 2} ${x1} 80" fill="none" stroke="#1d1d1d" stroke-width="10"/><path d="M ${x0} 80 Q ${(x0 + x1) / 2} ${80 + sag * 2} ${x1} 80" fill="none" stroke="${col}" stroke-width="6"/>`;
  }
  // door with frame, hazard frame, label and keypad
  back += `<rect x="${doorX - 96}" y="${FLOOR - 304}" width="192" height="304" rx="16" fill="${trim}" ${E}/>
    <rect x="${doorX - 80}" y="${FLOOR - 288}" width="160" height="288" rx="8" fill="#ffd60a" ${E}/>
    ${Array.from({ length: 9 }, (_, i) => `<polygon points="${doorX - 80},${FLOOR - 288 + i * 34} ${doorX - 80},${FLOOR - 270 + i * 34} ${doorX - 68},${FLOOR - 288 + i * 34}" fill="#1d1d1d"/>`).join('')}
    <rect x="${doorX - 66}" y="${FLOOR - 274}" width="132" height="274" rx="6" fill="#3d405b" ${E}/>
    <line x1="${doorX}" y1="${FLOOR - 274}" x2="${doorX}" y2="${FLOOR}" stroke="#1d1d1d" stroke-width="3"/>
    <rect x="${doorX - 48}" y="${FLOOR - 340}" width="96" height="26" rx="5" fill="#1d1d1d"/>
    <text x="${doorX}" y="${FLOOR - 321}" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-size="16" fill="#ffd60a">AIRLOCK</text>
    <rect x="${doorX + (p.door === 'left' ? 104 : -134)}" y="${FLOOR - 190}" width="30" height="46" rx="4" fill="#adb5bd" ${E}/>`;
  lights.push({ x: doorX + (p.door === 'left' ? 119 : -119), y: FLOOR - 178, color: '#ff006e', rate: 1.1 });
  anchors.door = { x: doorX, y: FLOOR };

  // consoles
  const span = p.door === 'left' ? [330, 1180] : [100, 950];
  const screens: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < p.consoles; i++) {
    const cx = span[0] + ((i + 0.5) / p.consoles) * (span[1] - span[0]);
    const label = CONSOLE_LABELS[Math.floor(rand() * CONSOLE_LABELS.length)];
    back += `<path d="M ${cx - 86} ${FLOOR} L ${cx - 76} ${FLOOR - 118} L ${cx + 76} ${FLOOR - 118} L ${cx + 86} ${FLOOR} Z" fill="${trim}" ${E}/>
      <path d="M ${cx - 82} ${FLOOR - 116} L ${cx - 60} ${FLOOR - 178} L ${cx + 60} ${FLOOR - 178} L ${cx + 82} ${FLOOR - 116} Z" fill="#2b2d42" ${E}/>
      <rect x="${cx - 46}" y="${FLOOR - 172}" width="92" height="44" rx="5" fill="#081c15" ${E}/>
      ${Array.from({ length: 10 }, (_, k) => `<rect x="${cx - 70 + (k % 5) * 30}" y="${FLOOR - 104 + Math.floor(k / 5) * 22}" width="18" height="13" rx="3" fill="${['#ff006e', '#ffbe0b', '#3a86ff', '#80ffdb', '#fb5607'][k % 5]}" ${E}/>`).join('')}
      <line x1="${cx + 60}" y1="${FLOOR - 112}" x2="${cx + 72}" y2="${FLOOR - 150}" stroke="#1d1d1d" stroke-width="6"/><circle cx="${cx + 72}" cy="${FLOOR - 150}" r="9" fill="#e63946" ${E}/>
      <rect x="${cx - 38}" y="${FLOOR - 52}" width="76" height="20" rx="3" fill="#fdf0d5" ${E}/>
      <text x="${cx}" y="${FLOOR - 37}" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-size="13" fill="#1d1d1d">${label}</text>`;
    screens.push({ x: cx - 46, y: FLOOR - 172, w: 92, h: 44 });
    for (let k = 0; k < 3; k++) lights.push({ x: cx - 61 + k * 30, y: FLOOR - 98, color: ['#ff006e', '#ffbe0b', '#3a86ff'][k], rate: 1 + rand() * 3 });
    anchors[`console${i + 1}`] = { x: cx, y: FLOOR };
  }

  // floor grate
  back += `<rect y="${FLOOR}" width="${W}" height="${H - FLOOR}" fill="#495057" ${E}/>`;
  for (let i = -2; i < 14; i++) back += `<line x1="${i * 110}" y1="${FLOOR}" x2="${i * 130 - 150}" y2="${H}" stroke="#343a40" stroke-width="3"/>`;
  for (const y of [640, 680]) back += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#343a40" stroke-width="3"/>`;

  // foreground: crate stack, extinguisher, pipe with valve
  const crateX = p.door === 'left' ? W - 150 : 40;
  let front = `<g>
    <rect x="${crateX}" y="${H - 96}" width="110" height="96" fill="#dda15e" ${E}/><path d="M ${crateX} ${H - 96} L ${crateX + 110} ${H}" stroke="#1d1d1d" stroke-width="3"/>
    <rect x="${crateX + 18}" y="${H - 150}" width="74" height="56" fill="#bc6c25" ${E}/>
    <text x="${crateX + 55}" y="${H - 116}" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-size="12" fill="#1d1d1d">FRAGILE?</text></g>`;
  const extX = p.door === 'left' ? 260 : W - 255;
  front += `<rect x="${extX}" y="${FLOOR - 96}" width="26" height="70" rx="10" fill="#d62828" ${E}/><rect x="${extX + 6}" y="${FLOOR - 110}" width="14" height="16" fill="#1d1d1d"/>`;
  if (p.pipes) {
    front += `<path d="M -10 690 L ${W + 10} 690" stroke="#1d1d1d" stroke-width="30"/><path d="M -10 690 L ${W + 10} 690" stroke="${trim}" stroke-width="24"/>
      <g transform="translate(${W / 2 + 200} 690)"><circle r="22" fill="none" stroke="#1d1d1d" stroke-width="12"/><circle r="22" fill="none" stroke="#e63946" stroke-width="7"/><line x1="-22" y1="0" x2="22" y2="0" stroke="#1d1d1d" stroke-width="5"/></g>`;
  }

  // animated: star drift in the window(s), scrolling screen graphs
  const stars = Array.from({ length: 40 }, () => ({ x: rand(), y: rand(), s: 0.6 + rand() * 1.8, v: 0.02 + rand() * 0.05 }));
  const animate = (t: number) => {
    let out = '';
    const regions = p.window === 'panorama' ? [{ clip: 'cw', x: winCx - winW / 2, y: 118, w: winW, h: 234 }] : [-170, 0, 170].map((dx) => ({ clip: `cp${dx}`, x: winCx + dx - 66, y: 166, w: 132, h: 132 }));
    for (const r of regions) {
      out += `<g clip-path="url(#${r.clip})">${stars.map((s) => `<circle cx="${(r.x + (((s.x - t * s.v) % 1) + 1) % 1 * r.w).toFixed(1)}" cy="${(r.y + s.y * r.h).toFixed(1)}" r="${s.s.toFixed(1)}" fill="#fff"/>`).join('')}</g>`;
    }
    for (const sc of screens) {
      const pts = Array.from({ length: 12 }, (_, k) => `${(sc.x + 4 + k * ((sc.w - 8) / 11)).toFixed(1)},${(sc.y + sc.h / 2 + Math.sin(k * 0.9 + t * 4 + sc.x) * sc.h * 0.3).toFixed(1)}`).join(' ');
      out += `<polyline points="${pts}" fill="none" stroke="#52b788" stroke-width="3"/>`;
    }
    return out;
  };
  return { back, front, floorY: FLOOR, anchors, lights, doorX, animate };
}

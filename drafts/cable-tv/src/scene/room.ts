/**
 * Lived-in rooms for rigged scenes, in the visual grammar of TV adult animation: a three-quarter perspective
 * room (back wall, one receding side wall, a floor that recedes to a vanishing point), dense clutter at three
 * depths (wall dressing, midground furniture behind the cast, foreground pieces framing the shot), muted
 * backgrounds drawn with thin lines in a darker shade of each object's own colour so the black-lined
 * characters pop. Everything is generated from SetParams + seed (an LLM only picks a few params), and the
 * whole thing is static, so a player can rasterise it once.
 */
import { rng } from '../shared/rng';
import type { BlinkLight, ComposedSet, SetParams } from './set';

const W = 1280;
const H = 720;
/** feet line of the cast (same as other sets, so choreography is unchanged) */
const FLOOR = 610;
/** where the back wall meets the floor */
const BASE = 470;
const VP = { x: 640, y: 250 };
const f = (n: number) => n.toFixed(1);

function mix(a: string, b: string, k: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${[16, 8, 0].map((s) => c(s).toString(16).padStart(2, '0')).join('')}`;
}
const shade = (hex: string, k: number) => mix(hex, '#000000', 1 - k);
/** background line: a darker shade of the fill, thin */
const bl = (fill: string, w = 1.6) => `fill="${fill}" stroke="${shade(fill, 0.55)}" stroke-width="${w}" stroke-linejoin="round"`;
const ln = (color: string, w = 1.4) => `fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"`;

/** a box standing on the floor in three-quarter view: front face, top, and the side facing the vanishing point */
function box(x: number, baseY: number, w: number, h: number, d: number, fill: string, extra = ''): string {
  const side = x + w / 2 < VP.x ? 1 : -1; // we see the side that faces the centre
  const top = shade(fill, 1.0);
  const sideC = shade(fill, 0.8);
  const fx0 = x;
  const fx1 = x + w;
  const ty = baseY - h;
  const dx = side * d * 0.55;
  const dy = -d * 0.35;
  const sx = side > 0 ? fx1 : fx0;
  return `<path d="M ${f(sx)} ${f(baseY)} L ${f(sx + dx)} ${f(baseY + dy)} L ${f(sx + dx)} ${f(ty + dy)} L ${f(sx)} ${f(ty)} Z" ${bl(sideC)}/>
    <path d="M ${f(fx0)} ${f(ty)} L ${f(fx0 + dx)} ${f(ty + dy)} L ${f(fx1 + dx)} ${f(ty + dy)} L ${f(fx1)} ${f(ty)} Z" ${bl(mix(top, '#ffffff', 0.18))}/>
    <rect x="${f(fx0)}" y="${f(ty)}" width="${f(w)}" height="${f(h)}" ${bl(fill)}/>${extra}`;
}

export function composeRoom(p: SetParams): ComposedSet {
  const r = rng(p.seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  // backgrounds are lighter and less saturated than the cast
  // set kits: same anchors (so choreography is unchanged), different room, wall/floor tint and furniture
  const KITS = ['lab', 'galley', 'quarters', 'bridge', 'cargo'] as const;
  const kit: (typeof KITS)[number] = (KITS as readonly string[]).includes(p.room ?? '') ? (p.room as (typeof KITS)[number]) : KITS[Math.floor(rng(p.seed ^ 0x5eed)() * KITS.length)];
  const kitTint = { lab: '#e6d8bf', galley: '#f0d9b5', quarters: '#d9c8d8', bridge: '#c9d3dc', cargo: '#d8cdb4' }[kit];
  const wall = mix(p.wall, kitTint, 0.68);
  const wall2 = mix(wall, '#000000', 0.08);
  const trim = mix(p.trim, '#9aa3ad', 0.5);
  const floor = mix({ lab: '#9a8670', galley: '#b8a68a', quarters: '#8a6f78', bridge: '#6f7a86', cargo: '#7d7366' }[kit], p.trim, 0.18);
  const accent = mix(p.light, '#ffffff', 0.15);
  // set dressing is muted (mixed toward the wall) so the cast stays the most saturated thing on screen
  const dressing = ['#c96f4a', '#6f9bb8', '#d9b35b', '#7fa66b', '#b07aa1', '#e0d6c4', '#8a8f99', '#c95b5b'].map((c) => mix(c, '#cbbfa8', 0.3));
  const lights: BlinkLight[] = [];
  const doorX = p.door === 'left' ? 150 : W - 150;
  const winCx = p.door === 'left' ? 760 : 520;
  const sideLeft = p.door !== 'left'; // the receding side wall sits opposite the door
  let back = '';

  // ---- shell: ceiling, back wall, side wall, floor
  back += `<rect width="${W}" height="${H}" fill="${wall}"/>`;
  back += `<path d="M 0 0 L ${W} 0 L ${W} 46 L 0 46 Z" ${bl(shade(trim, 0.85))}/>`;
  for (let i = 0; i < 6; i++) {
    const x = 90 + i * 220;
    back += `<rect x="${x}" y="14" width="120" height="16" rx="3" ${bl('#f6f2e4', 1.2)}/>`;
  }
  // wall panels + seams + rivets
  for (let x = 0; x <= W; x += 160) back += `<line x1="${x}" y1="46" x2="${x}" y2="${BASE}" ${ln(shade(wall, 0.78), 1.6)}/>`;
  for (let x = 20; x < W; x += 160) for (const y of [62, BASE - 16]) back += `<circle cx="${x}" cy="${y}" r="2.2" fill="${shade(wall, 0.7)}"/>`;
  // two-tone wall: a warmer wainscot under the trim rail
  back += `<rect y="${BASE - 64}" width="${W}" height="42" fill="${mix(wall, '#b98b5e', 0.28)}"/><rect y="${BASE - 64}" width="${W}" height="10" ${bl(trim, 1.2)}/>`;
  // hazard stripe along the base
  back += `<rect y="${BASE - 22}" width="${W}" height="22" ${bl('#d8b54a', 1.2)}/>` +
    Array.from({ length: 34 }, (_, i) => `<path d="M ${i * 40} ${BASE} l 22 -22 l 14 0 l -22 22 Z" fill="${shade('#d8b54a', 0.35)}"/>`).join('');
  // floor receding to the vanishing point (tiles)
  back += `<path d="M 0 ${BASE} L ${W} ${BASE} L ${W} ${H} L 0 ${H} Z" ${bl(floor, 1.2)}/>`;
  for (let i = -8; i <= 8; i++) {
    const x = VP.x + i * 170;
    const xb = VP.x + (x - VP.x) * ((H - VP.y) / (BASE - VP.y));
    back += `<line x1="${f(VP.x + (x - VP.x))}" y1="${BASE}" x2="${f(xb)}" y2="${H}" ${ln(shade(floor, 0.82), 1.2)}/>`;
  }
  for (const y of [BASE + 30, BASE + 72, BASE + 128, BASE + 200]) back += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" ${ln(shade(floor, 0.85), 1.1)}/>`;
  // receding side wall
  const sx = sideLeft ? 0 : W;
  const sw = sideLeft ? 110 : -110;
  back += `<path d="M ${sx} 0 L ${sx + sw} 46 L ${sx + sw} ${BASE} L ${sx} ${H} Z" ${bl(shade(wall, 0.86))}/>`;
  back += `<path d="M ${sx + sw * 0.25} 140 L ${sx + sw * 0.8} 160 L ${sx + sw * 0.8} 330 L ${sx + sw * 0.25} 352 Z" ${bl(shade(trim, 0.9))}/>`;

  const blockedHero: [number, number][] = [];
  // ---- the sky outside: a seeded body, so every episode's window looks different
  const sr = rng(p.seed ^ 0x51c7);
  const bodyC = ['#e07b55', '#6fb7c9', '#c9a76f', '#9b7fd1', '#7fbf7a', '#d96f8f'][Math.floor(sr() * 6)];
  // each kit has its own window: lab panel, small galley window, round quarters porthole, huge bridge viewport, cargo slit
  const [winW, winH, winR, winY] = ({ lab: [380, 200, 26, 96], galley: [250, 150, 20, 110], quarters: [190, 190, 95, 92], bridge: [600, 236, 18, 78], cargo: [340, 92, 14, 122] } as const)[kit];
  const bx = winCx + (sr() - 0.5) * winW * 0.45;
  const by = winY + winH * 0.5 + (sr() - 0.5) * winH * 0.25;
  const br = Math.min(winH * 0.36, 40 + sr() * 50);
  const sky = p.view === 'nebula' || p.view === 'wormhole'
    ? `<ellipse cx="${f(winCx)}" cy="${f(by)}" rx="${f(winW * 0.38)}" ry="${f(winH * 0.26)}" fill="${bodyC}" opacity="0.55"/><ellipse cx="${f(winCx + 40)}" cy="${f(by - 8)}" rx="${f(winW * 0.22)}" ry="${f(winH * 0.15)}" fill="${mix(bodyC, '#ffffff', 0.4)}" opacity="0.5"/>`
    : `<circle cx="${f(bx)}" cy="${f(by)}" r="${f(br)}" fill="${bodyC}" stroke="${shade(bodyC, 0.55)}" stroke-width="1.6"/>` +
      `<path d="M ${f(bx - br * 0.6)} ${f(by + br * 0.15)} q ${f(br * 0.6)} ${f(-br * 0.2)} ${f(br * 1.2)} 0" fill="none" stroke="${shade(bodyC, 0.75)}" stroke-width="4" opacity="0.6"/>` +
      (sr() > 0.5 ? `<ellipse cx="${f(bx)}" cy="${f(by + br * 0.3)}" rx="${f(br * 1.7)}" ry="${f(br * 0.3)}" fill="none" stroke="${mix(bodyC, '#f2e2b0', 0.6)}" stroke-width="5" transform="rotate(${f(-15 + sr() * 30)} ${f(bx)} ${f(by + br * 0.3)})"/>` : '') +
      (sr() > 0.4 ? `<circle cx="${f(bx + br * 1.6)}" cy="${f(by - br * 0.6)}" r="${f(br * 0.22)}" fill="#d8d2c4" stroke="#8a8478" stroke-width="1.2"/>` : '');

  // ---- window onto space
  back += `<rect x="${winCx - winW / 2}" y="${winY}" width="${winW}" height="${winH}" rx="${winR}" ${bl(trim)}/>
    <clipPath id="rwin"><rect x="${winCx - winW / 2 + 14}" y="${winY + 12}" width="${winW - 28}" height="${winH - 24}" rx="${Math.max(4, winR - 8)}"/></clipPath>
    <g clip-path="url(#rwin)"><rect x="${winCx - winW / 2}" y="${winY}" width="${winW}" height="${winH}" fill="#141a3a"/>
    ${Array.from({ length: 50 }, () => `<circle cx="${f(winCx - winW / 2 + r() * winW)}" cy="${f(winY + r() * winH)}" r="${f(0.7 + r() * 1.6)}" fill="#fff" opacity="${f(0.4 + r() * 0.6)}"/>`).join('')}
    ${sky}
    </g>${kit === 'lab' || kit === 'bridge' ? `<line x1="${winCx}" y1="${winY + 12}" x2="${winCx}" y2="${winY + winH - 12}" ${ln(shade(trim, 0.6), 5)}/>` : ''}`;

  // ---- the kit's hero piece: big, always present, so each kit reads at a glance
  const heroX = sideLeft ? Math.min(doorX - 380, winCx + winW / 2 + 40) : Math.max(150, winCx - winW / 2 - 360);
  let hero = '';
  let heroSpan: [number, number] = [-1, -1];
  if (kit === 'galley') {
    hero = `<rect x="${heroX}" y="170" width="112" height="${BASE - 22 - 170}" rx="10" ${bl('#ece7dd', 1.8)}/><line x1="${heroX}" y1="270" x2="${heroX + 112}" y2="270" ${ln('#a9a294', 1.6)}/>
      <rect x="${heroX + 92}" y="200" width="7" height="44" rx="3" fill="#8a8478"/><rect x="${heroX + 92}" y="290" width="7" height="60" rx="3" fill="#8a8478"/>
      ${[0, 1, 2].map((k) => `<rect x="${heroX + 16 + k * 22}" y="${196 + k * 16}" width="16" height="12" rx="2" fill="${pick(dressing)}"/>`).join('')}
      <rect x="${heroX + 120}" y="${BASE - 100}" width="200" height="78" ${bl('#b98b5e', 1.6)}/><rect x="${heroX + 116}" y="${BASE - 108}" width="208" height="12" ${bl('#e0d6c4', 1.3)}/>
      <rect x="${heroX + 134}" y="${BASE - 160}" width="74" height="50" rx="5" ${bl('#cfc6b3', 1.4)}/><rect x="${heroX + 140}" y="${BASE - 154}" width="48" height="38" fill="#3c4452"/>
      <path d="M ${heroX + 236} ${BASE - 108} q 22 -40 44 0" ${ln('#9aa3ad', 5)}/>${[0, 1, 2].map((k) => `<rect x="${heroX + 130 + k * 64}" y="${BASE - 88}" width="54" height="52" fill="none" stroke="${shade('#b98b5e', 0.6)}" stroke-width="1.4"/>`).join('')}`;
    heroSpan = [heroX - 10, heroX + 330];
  } else if (kit === 'quarters') {
    hero = `<rect x="${heroX}" y="200" width="250" height="${BASE - 22 - 200}" ${bl('#8a6f5a', 1.8)}/>
      <rect x="${heroX + 10}" y="212" width="230" height="56" ${bl(mix(pick(dressing), '#ffffff', 0.15), 1.4)}/><rect x="${heroX + 10}" y="${BASE - 92}" width="230" height="56" ${bl(mix(pick(dressing), '#ffffff', 0.15), 1.4)}/>
      <ellipse cx="${heroX + 48}" cy="222" rx="30" ry="11" ${bl('#f3efe6', 1.2)}/><ellipse cx="${heroX + 48}" cy="${BASE - 82}" rx="30" ry="11" ${bl('#f3efe6', 1.2)}/>
      <path d="M ${heroX + 236} 200 L ${heroX + 236} ${BASE - 22}" ${ln(shade('#8a6f5a', 0.6), 3)}/>${[0, 1, 2, 3, 4].map((k) => `<line x1="${heroX + 228}" y1="${280 + k * 22}" x2="${heroX + 244}" y2="${280 + k * 22}" ${ln(shade('#8a6f5a', 0.6), 2.4)}/>`).join('')}`;
    heroSpan = [heroX - 10, heroX + 260];
  } else if (kit === 'cargo') {
    for (const hx of [heroX + 40, heroX + 180]) back += `<path d="M ${hx} 46 L ${hx} 150" ${ln('#5a6068', 3)}/><path d="M ${hx} 150 q 0 16 13 16 q 11 0 11 -11" ${ln('#5a6068', 3.4)}/>`;
  }
  back += hero;
  if (heroSpan[0] >= 0) blockedHero.push(heroSpan);
  // ---- wall dressing: pack every free stretch of wall (two height bands) with modules from a library
  const blocked: [number, number][] = [[winCx - winW / 2 - 10, winCx + winW / 2 + 10], [doorX - 104, doorX + 104], sideLeft ? [-10, 120] : [W - 120, W + 10], ...blockedHero];
  const segments = (lo: number, hi: number): [number, number][] => {
    let segs: [number, number][] = [[lo, hi]];
    for (const [b0, b1] of blocked) segs = segs.flatMap(([s0, s1]) => (b1 <= s0 || b0 >= s1 ? [[s0, s1]] : ([[s0, b0], [b1, s1]] as [number, number][]).filter(([x0, x1]) => x1 - x0 > 30)));
    return segs;
  };
  const shelfItems = (x: number, y: number, w: number): string => {
    let out = `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="7" ${bl('#9b7a5a', 1.2)}/>`;
    let cx = x + 5;
    while (cx < x + w - 18) {
      const kind = Math.floor(r() * 5);
      const c = pick(dressing);
      const iw = Math.min(x + w - 5 - cx, 12 + r() * 24);
      const ih = 16 + r() * 30;
      if (kind === 0) out += `<rect x="${f(cx)}" y="${f(y - ih)}" width="${f(iw)}" height="${f(ih)}" rx="2" ${bl(c, 1.1)}/><rect x="${f(cx + 3)}" y="${f(y - ih * 0.7)}" width="${f(iw - 6)}" height="5" fill="${mix(c, '#ffffff', 0.5)}"/>`;
      else if (kind === 1) out += `<path d="M ${f(cx + iw * 0.35)} ${f(y - ih)} h ${f(iw * 0.3)} v ${f(ih * 0.25)} q ${f(iw * 0.35)} ${f(ih * 0.1)} ${f(iw * 0.35)} ${f(ih * 0.35)} v ${f(ih * 0.4)} h ${f(-iw)} v ${f(-ih * 0.4)} q 0 ${f(-ih * 0.25)} ${f(iw * 0.35)} ${f(-ih * 0.35)} Z" ${bl(mix(c, '#bfe3ff', 0.45), 1.1)}/>`;
      else if (kind === 2) for (let k = 0; k < 4; k++) out += `<rect x="${f(cx + k * 5.5)}" y="${f(y - ih + (k % 2) * 4)}" width="5.5" height="${f(ih - (k % 2) * 4)}" ${bl(pick(dressing), 0.9)}/>`;
      else if (kind === 3) out += `<ellipse cx="${f(cx + iw / 2)}" cy="${f(y - ih * 0.32)}" rx="${f(iw / 2)}" ry="${f(ih * 0.32)}" ${bl(c, 1.1)}/>`;
      else out += `<path d="M ${f(cx)} ${f(y)} l ${f(iw * 0.5)} ${f(-ih)} l ${f(iw * 0.5)} ${f(ih)} Z" ${bl(c, 1.1)}/>`;
      cx += iw + 3 + r() * 7;
    }
    return out;
  };
  const MODULES: { w: number; band: 'hi' | 'lo' | 'any'; shadow?: [number, number, number, number]; draw: (x: number, y0: number, y1: number) => string }[] = [
    { w: 190, band: 'hi', draw: (x, y0) => shelfItems(x, y0 + 60, 190) + shelfItems(x, y0 + 140, 190) },
    { w: 150, band: 'any', shadow: [0, 12, 150, -1], draw: (x, y0, y1) => `<rect x="${x}" y="${y0 + 12}" width="150" height="${y1 - y0 - 24}" ${bl('#c9b48a', 1.4)}/>` +
      Array.from({ length: 30 }, (_, i) => `<circle cx="${x + 12 + (i % 6) * 25}" cy="${y0 + 26 + Math.floor(i / 6) * ((y1 - y0 - 50) / 4)}" r="1.6" fill="${shade('#c9b48a', 0.6)}"/>`).join('') +
      // tools on the pegboard: wrench, hammer, screwdriver, saw
      `<path d="M ${x + 22} ${y0 + 34} l 0 54 m -7 -60 a 9 9 0 1 0 14 0" ${ln('#7d8794', 5)}/>
       <rect x="${x + 50}" y="${y0 + 30}" width="22" height="10" ${bl('#8a8f99', 1.2)}/><rect x="${x + 58}" y="${y0 + 40}" width="6" height="52" ${bl('#b07a4a', 1.2)}/>
       <rect x="${x + 88}" y="${y0 + 30}" width="8" height="24" ${bl(pick(dressing), 1.2)}/><path d="M ${x + 92} ${y0 + 54} l 0 34" ${ln('#7d8794', 2.4)}/>
       <path d="M ${x + 108} ${y0 + 32} l 30 0 l 0 14 l -30 50 Z" ${bl('#9aa3ad', 1.2)}/>` },
    { w: 156, band: 'lo', shadow: [0, 0, 154, -1], draw: (x, y0, y1) => [0, 1, 2].map((k) => `<rect x="${x + k * 52}" y="${y0}" width="50" height="${y1 - y0}" ${bl(mix(pick(dressing), '#7a8494', 0.55), 1.4)}/>
      ${[0, 1, 2, 3].map((v) => `<rect x="${x + k * 52 + 12}" y="${y0 + 10 + v * 6}" width="26" height="2.4" fill="#00000040"/>`).join('')}<rect x="${x + k * 52 + 38}" y="${(y0 + y1) / 2}" width="4" height="14" rx="1" fill="#2a2f38"/>`).join('') },
    { w: 96, band: 'any', shadow: [6, 10, 84, 108], draw: (x, y0) => {
      const c = pick(dressing);
      const kind = Math.floor(r() * 3);
      const frame = `<rect x="${x + 6}" y="${y0 + 10}" width="84" height="108" ${bl('#efe7d6', 1.2)}/><rect x="${x + 12}" y="${y0 + 16}" width="72" height="96" fill="${shade(c, 0.55)}"/>`;
      if (kind === 0) // star chart: dots joined into constellations
        return frame + Array.from({ length: 8 }, (_, i) => `<circle cx="${x + 20 + ((i * 37) % 56)}" cy="${y0 + 26 + ((i * 23) % 76)}" r="2" fill="#f3e9c6"/>`).join('') +
          `<path d="M ${x + 20} ${y0 + 26} L ${x + 57} ${y0 + 49} L ${x + 38} ${y0 + 72} L ${x + 75} ${y0 + 95}" ${ln('#f3e9c680', 1)}/>`;
      if (kind === 1) // planet ad: a ringed planet over a horizon
        return frame + `<circle cx="${x + 48}" cy="${y0 + 52}" r="20" fill="${mix(c, '#ffd28a', 0.5)}"/><ellipse cx="${x + 48}" cy="${y0 + 54}" rx="32" ry="7" fill="none" stroke="#f3e9c6" stroke-width="2.4"/>
          <path d="M ${x + 12} ${y0 + 112} L ${x + 12} ${y0 + 90} Q ${x + 48} ${y0 + 78} ${x + 84} ${y0 + 92} L ${x + 84} ${y0 + 112} Z" fill="${shade(c, 0.35)}"/>`;
      // creature print: a silhouette head with antennae
      return frame + `<ellipse cx="${x + 48}" cy="${y0 + 66}" rx="20" ry="24" fill="${mix(c, '#9fe0a0', 0.5)}"/><path d="M ${x + 40} ${y0 + 44} l -8 -20 M ${x + 56} ${y0 + 44} l 8 -20" ${ln(mix(c, '#9fe0a0', 0.5), 2.4)}/>
        <circle cx="${x + 41}" cy="${y0 + 62}" r="5" fill="#fff"/><circle cx="${x + 55}" cy="${y0 + 62}" r="5" fill="#fff"/><circle cx="${x + 42}" cy="${y0 + 63}" r="1.6" fill="#111"/><circle cx="${x + 56}" cy="${y0 + 63}" r="1.6" fill="#111"/>`;
    } },
    { w: 170, band: 'lo', draw: (x, y0, y1) => {
      // a wall desk with two chunky CRT monitors, a keyboard and a tangle of cable
      let o = `<rect x="${x}" y="${y1 - 34}" width="170" height="10" ${bl('#9b7a5a', 1.3)}/><path d="M ${x + 10} ${y1 - 24} l 0 24 M ${x + 160} ${y1 - 24} l 0 24" ${ln(shade('#9b7a5a', 0.6), 3)}/>`;
      for (const k of [0, 1]) {
        const mx = x + 14 + k * 78;
        const scr = pick(['#7fe0b8', '#8fb8ff', '#ffd98a']);
        o += `<path d="M ${mx} ${y1 - 92} l 64 0 l 4 52 l -72 0 Z" ${bl('#cfc6b3', 1.3)}/><rect x="${mx + 7}" y="${y1 - 86}" width="50" height="36" rx="5" fill="${scr}" stroke="${shade(scr, 0.5)}" stroke-width="1.2"/>
          <path d="M ${mx + 12} ${y1 - 62} h 14 M ${mx + 12} ${y1 - 70} h 30 M ${mx + 12} ${y1 - 78} h 22" ${ln(shade(scr, 0.5), 1.6)}/><rect x="${mx + 24}" y="${y1 - 40}" width="20" height="6" ${bl('#cfc6b3', 1)}/>`;
      }
      return o + `<rect x="${x + 40}" y="${y1 - 42}" width="70" height="8" rx="2" ${bl('#e9e2d2', 1)}/><path d="M ${x + 150} ${y1 - 34} q 20 30 -10 50 t 20 30" ${ln('#2f3540', 2.2)}/>`;
    } },
    { w: 80, band: 'any', draw: (x, y0) => `<rect x="${x + 8}" y="${y0 + 30}" width="64" height="44" rx="4" ${bl('#8a929e', 1.2)}/>` + [0, 1, 2, 3, 4].map((k) => `<rect x="${x + 14}" y="${y0 + 36 + k * 7}" width="52" height="3" fill="${shade('#8a929e', 0.6)}"/>`).join('') },
    { w: 70, band: 'lo', draw: (x, y0, y1) => `<rect x="${x + 24}" y="${y1 - 70}" width="22" height="58" rx="8" ${bl('#d44a3d', 1.4)}/><rect x="${x + 28}" y="${y1 - 80}" width="14" height="12" ${bl('#2f3540', 1.2)}/><path d="M ${x + 42} ${y1 - 76} q 14 4 10 24" ${ln('#2f3540', 2.4)}/>` },
    { w: 74, band: 'hi', draw: (x, y0) => `<path d="M ${x + 37} ${y0 + 30} l 30 52 l -60 0 Z" ${bl('#f2c94c', 1.6)}/><rect x="${x + 34}" y="${y0 + 50}" width="6" height="16" fill="#2f2f2f"/><circle cx="${x + 37}" cy="${y0 + 72}" r="3" fill="#2f2f2f"/>` },
    { w: 130, band: 'lo', shadow: [4, 8, 122, -1], draw: (x, y0, y1) => `<rect x="${x + 4}" y="${y0 + 8}" width="122" height="${y1 - y0 - 20}" ${bl('#b98b5e', 1.4)}/>` + Array.from({ length: 6 }, (_, k) => `<rect x="${x + 12 + (k % 3) * 38}" y="${y0 + 18 + Math.floor(k / 3) * 34}" width="30" height="26" transform="rotate(${(r() - 0.5) * 10} ${x + 27 + (k % 3) * 38} ${y0 + 31 + Math.floor(k / 3) * 34})" ${bl(pick(['#fff3b0', '#ffd6e0', '#cdeaff', '#ffffff']), 1)}/>`).join('') },
  ];
  const used = new Map<object, number>();
  // kit furniture (drawn on the wall band, like the generic modules)
  const KIT_MODULES: Record<string, typeof MODULES> = {
    galley: [
      { w: 110, band: 'lo', shadow: [0, 0, 104, -1], draw: (x, y0, y1) => `<rect x="${x}" y="${y0 - 120}" width="104" height="${y1 - y0 + 120}" rx="8" ${bl('#e9e4da', 1.6)}/><line x1="${x}" y1="${y0 - 20}" x2="${x + 104}" y2="${y0 - 20}" ${ln('#a9a294', 1.4)}/><rect x="${x + 86}" y="${y0 - 90}" width="6" height="40" rx="3" fill="#8a8478"/><rect x="${x + 86}" y="${y0}" width="6" height="40" rx="3" fill="#8a8478"/>` + [0, 1, 2].map((k) => `<circle cx="${x + 20 + k * 20}" cy="${y0 - 70 + k * 12}" r="6" fill="${pick(dressing)}"/>`).join('') },
      { w: 190, band: 'lo', draw: (x, y0, y1) => `<rect x="${x}" y="${y1 - 70}" width="190" height="70" ${bl('#b98b5e', 1.4)}/><rect x="${x - 4}" y="${y1 - 78}" width="198" height="10" ${bl('#e0d6c4', 1.2)}/><rect x="${x + 14}" y="${y1 - 128}" width="70" height="46" rx="5" ${bl('#cfc6b3', 1.3)}/><rect x="${x + 20}" y="${y1 - 122}" width="44" height="34" fill="#3c4452"/><circle cx="${x + 74}" cy="${y1 - 110}" r="3" fill="#7d8794"/><path d="M ${x + 120} ${y1 - 78} q 18 -30 36 0" ${ln('#9aa3ad', 4)}/>` },
      { w: 150, band: 'hi', draw: (x, y0) => `<line x1="${x}" y1="${y0 + 40}" x2="${x + 150}" y2="${y0 + 40}" ${ln('#7d8794', 3)}/>` + [0, 1, 2, 3].map((k) => `<path d="M ${x + 18 + k * 36} ${y0 + 40} l 0 14" ${ln('#7d8794', 2)}/><ellipse cx="${x + 18 + k * 36}" cy="${y0 + 74}" rx="14" ry="18" ${bl(pick(['#b07a4a', '#8a8f99', '#c95b5b']), 1.3)}/>`).join('') },
    ],
    quarters: [
      { w: 230, band: 'lo', shadow: [0, -40, 226, -1], draw: (x, y0, y1) => `<rect x="${x}" y="${y0 - 70}" width="226" height="${y1 - y0 + 70}" ${bl('#8a6f5a', 1.4)}/><rect x="${x + 8}" y="${y0 - 60}" width="210" height="44" ${bl(pick(dressing), 1.3)}/><rect x="${x + 8}" y="${y1 - 60}" width="210" height="44" ${bl(pick(dressing), 1.3)}/><ellipse cx="${x + 40}" cy="${y0 - 52}" rx="26" ry="10" ${bl('#f3efe6', 1.2)}/><ellipse cx="${x + 40}" cy="${y1 - 52}" rx="26" ry="10" ${bl('#f3efe6', 1.2)}/>` },
      { w: 70, band: 'lo', draw: (x, y0, y1) => `<rect x="${x + 10}" y="${y1 - 50}" width="50" height="50" ${bl('#9b7a5a', 1.3)}/><path d="M ${x + 35} ${y1 - 50} l 0 -40" ${ln('#4a4f58', 2.4)}/><path d="M ${x + 15} ${y1 - 90} l 40 0 l -8 -24 l -24 0 Z" ${bl('#f2d48a', 1.3)}/>` },
    ],
    bridge: [
      { w: 220, band: 'hi', shadow: [0, 20, 220, 150], draw: (x, y0) => `<rect x="${x}" y="${y0 + 20}" width="220" height="150" rx="10" ${bl('#3c4452', 1.6)}/><rect x="${x + 10}" y="${y0 + 30}" width="200" height="130" rx="6" fill="#1d2a3a"/><circle cx="${x + 110}" cy="${y0 + 95}" r="40" fill="none" stroke="#5fd1a8" stroke-width="2"/><path d="M ${x + 70} ${y0 + 95} h 80 M ${x + 110} ${y0 + 55} v 80" ${ln('#5fd1a8', 1.4)}/><circle cx="${x + 130}" cy="${y0 + 80}" r="4" fill="#ffcf6b"/>` },
      { w: 120, band: 'lo', draw: (x, y0, y1) => `<path d="M ${x + 20} ${y1} L ${x + 30} ${y1 - 60} L ${x + 90} ${y1 - 60} L ${x + 100} ${y1} Z" ${bl('#6d7684', 1.4)}/>` + [0, 1, 2, 3, 4].map((k) => `<rect x="${x + 34 + k * 11}" y="${y1 - 52}" width="7" height="7" fill="${['#e25b5b', '#f2c46b', '#5fd1a8', '#6fa8ff', '#e25b5b'][k]}"/>`).join('') },
    ],
    cargo: [
      // crates stand on the floor line, not on the wall band
      { w: 180, band: 'lo', draw: (x) => { const y1 = BASE; return [0, 1, 2].map((k) => `<rect x="${x + k * 60}" y="${y1 - 60}" width="56" height="56" ${bl('#b48a5c', 1.4)}/><path d="M ${x + k * 60 + 4} ${y1 - 56} l 48 48 M ${x + k * 60 + 52} ${y1 - 56} l -48 48" ${ln(shade('#b48a5c', 0.6), 1.4)}/>`).join('') + `<rect x="${x + 30}" y="${y1 - 116}" width="56" height="56" ${bl('#c99c6a', 1.4)}/><rect x="${x + 90}" y="${y1 - 116}" width="56" height="56" ${bl('#a87e52', 1.4)}/>`; } },
      { w: 130, band: 'hi', draw: (x, y0) => `<path d="M ${x + 20} ${y0} L ${x + 20} ${y0 + 120}" ${ln('#5a6068', 3)}/><path d="M ${x + 20} ${y0 + 120} q 0 14 12 14 q 10 0 10 -10" ${ln('#5a6068', 3)}/><path d="M ${x + 70} ${y0} q 30 60 60 0" ${ln('#7d8794', 2.4)}/>` + Array.from({ length: 6 }, (_, k) => `<path d="M ${x + 60 + k * 12} ${y0 + 40} l 0 60" ${ln('#9aa3ad', 1.2)}/>`).join('') },
    ],
  };
  if (KIT_MODULES[kit]) MODULES.unshift(...KIT_MODULES[kit]);
  const fill = (lo: number, hi: number, y0: number, y1: number, band: 'hi' | 'lo') => {
    for (const [s0, s1] of segments(lo, hi)) {
      let x = s0 + 6;
      let guard = 0;
      while (x < s1 - 40 && guard++ < 20) {
        const fits = MODULES.filter((m) => (m.band === band || m.band === 'any') && m.w <= s1 - x - 4);
        if (!fits.length) break;
        // variety: least-used modules first, bigger ones preferred, a little randomness
        const m = fits.map((mm) => ({ mm, score: (used.get(mm) ?? 0) * 2 - mm.w / 120 + r() * 0.8 })).sort((p1, p2) => p1.score - p2.score)[0].mm;
        used.set(m, (used.get(m) ?? 0) + 1);
        // a hard cast shadow behind panel-like wall pieces
        if (m.shadow) back += `<rect x="${f(x + m.shadow[0] + 5)}" y="${f(y0 + m.shadow[1] + 6)}" width="${f(m.shadow[2])}" height="${f(m.shadow[3] === -1 ? y1 - y0 - m.shadow[1] : m.shadow[3])}" fill="${shade(wall, 0.8)}"/>`;
        back += m.draw(x, y0, y1);
        x += m.w + 4 + r() * 12;
      }
    }
  };
  fill(130, W - 130, 88, 300, 'hi');
  fill(130, W - 130, 304, BASE - 70, 'lo');
  // pipes along the top of the wall
  back += `<path d="M 0 74 L ${W} 74" ${ln(shade(trim, 0.6), 12)}/><path d="M 0 74 L ${W} 74" ${ln(trim, 8)}/>`;
  for (let x = 120; x < W; x += 260) back += `<rect x="${x}" y="66" width="14" height="16" ${bl(shade(trim, 0.8), 1.2)}/>`;
  back += `<circle cx="${sideLeft ? 1150 : 140}" cy="130" r="22" ${bl('#efe7d6', 1.4)}/><path d="M ${sideLeft ? 1150 : 140} 130 l 0 -14 M ${sideLeft ? 1150 : 140} 130 l 10 4" ${ln('#333', 2)}/>`;

  // ---- the airlock door on the back wall
  back += `<rect x="${doorX - 92}" y="${BASE - 300}" width="184" height="300" rx="10" ${bl(shade(trim, 0.9))}/>
    <rect x="${doorX - 74}" y="${BASE - 282}" width="148" height="282" rx="6" ${bl('#56606e')}/>
    <line x1="${doorX}" y1="${BASE - 282}" x2="${doorX}" y2="${BASE}" ${ln(shade('#56606e', 0.5), 2.4)}/>
    ${[0, 1, 2, 3].map((i) => `<rect x="${doorX - 66}" y="${BASE - 260 + i * 60}" width="56" height="6" fill="${shade('#56606e', 0.7)}"/><rect x="${doorX + 10}" y="${BASE - 260 + i * 60}" width="56" height="6" fill="${shade('#56606e', 0.7)}"/>`).join('')}
    <rect x="${doorX - 30}" y="${BASE - 326}" width="60" height="18" rx="4" ${bl('#3a3f48', 1.2)}/>`;
  lights.push({ x: doorX, y: BASE - 317, color: '#ff4d6d', rate: 1.2 });

  // a worn rug in perspective, centre floor
  const rugC = mix(pick(['#8e4a4a', '#4a6a8e', '#6e8a4a', '#8a6a3a']), floor, 0.55);
  back += `<path d="M ${winCx - 230} ${BASE + 48} L ${winCx + 230} ${BASE + 48} L ${winCx + 300} ${BASE + 118} L ${winCx - 300} ${BASE + 118} Z" ${bl(rugC, 1.4)}/>
    <path d="M ${winCx - 210} ${BASE + 56} L ${winCx + 210} ${BASE + 56} L ${winCx + 272} ${BASE + 110} L ${winCx - 272} ${BASE + 110} Z" fill="none" stroke="${mix(rugC, '#f2e2c0', 0.5)}" stroke-width="3"/>`;
  if (kit === 'bridge') {
    const cx0 = winCx;
    back += `<path d="M ${cx0 - 50} ${BASE + 40} L ${cx0 - 40} ${BASE - 20} L ${cx0 + 40} ${BASE - 20} L ${cx0 + 50} ${BASE + 40} Z" ${bl('#6a3d3d', 1.6)}/>
      <path d="M ${cx0 - 44} ${BASE - 20} Q ${cx0 - 50} ${BASE - 120} ${cx0} ${BASE - 128} Q ${cx0 + 50} ${BASE - 120} ${cx0 + 44} ${BASE - 20} Z" ${bl('#8a4f4f', 1.6)}/>
      <rect x="${cx0 - 62}" y="${BASE - 30}" width="22" height="12" rx="4" ${bl('#3c4452', 1.2)}/><rect x="${cx0 + 40}" y="${BASE - 30}" width="22" height="12" rx="4" ${bl('#3c4452', 1.2)}/>
      <path d="M ${cx0} ${BASE + 40} L ${cx0} ${BASE + 60} M ${cx0 - 30} ${BASE + 62} L ${cx0 + 30} ${BASE + 62}" ${ln('#2f3540', 4)}/>`;
  }
  if (kit === 'cargo') {
    const tx = heroX + 60;
    back += box(tx, BASE + 50, 90, 70, 34, '#b48a5c') + box(tx + 96, BASE + 50, 80, 62, 30, '#a87e52') + box(tx + 20, BASE - 20, 80, 62, 30, '#c99c6a') + box(tx + 50, BASE - 82, 60, 50, 24, '#b48a5c');
  }
  // ---- consoles: three-quarter boxes on the floor, behind the cast
  const anchors: ComposedSet['anchors'] = { left: { x: 220, y: FLOOR }, center: { x: W / 2, y: FLOOR }, right: { x: 1060, y: FLOOR }, window: { x: winCx, y: FLOOR }, door: { x: doorX, y: FLOOR } };
  const span = p.door === 'left' ? [330, 1180] : [100, 950];
  for (let i = 0; i < p.consoles; i++) {
    const cx = span[0] + ((i + 0.5) / p.consoles) * (span[1] - span[0]);
    const cw = 150;
    const baseY = BASE + 70;
    const screen = `<rect x="${f(cx - cw / 2 + 14)}" y="${f(baseY - 118)}" width="${cw - 28}" height="34" rx="3" fill="${mix(p.light, '#ffffff', 0.25)}" stroke="${shade(p.light, 0.5)}" stroke-width="1.2"/>
      <path d="M ${f(cx - cw / 2 + 20)} ${f(baseY - 100)} q 14 -12 28 0 t 28 0 t 28 0 t 20 0" ${ln(shade(p.light, 0.45), 1.6)}/>
      ${[0, 1, 2, 3, 4].map((k) => `<circle cx="${f(cx - cw / 2 + 22 + k * 24)}" cy="${f(baseY - 62)}" r="5" fill="${['#e25b5b', '#f2c46b', '#5fd1a8', '#6fa8ff', '#e25b5b'][k]}" stroke="#2a2a2a" stroke-width="1"/>`).join('')}
      <rect x="${f(cx - cw / 2 + 16)}" y="${f(baseY - 40)}" width="${cw - 32}" height="10" rx="2" fill="${shade('#56606e', 0.8)}"/>`;
    back += box(cx - cw / 2, baseY, cw, 130, 40, '#6d7684', screen);
    for (let k = 0; k < 3; k++) lights.push({ x: cx - cw / 2 + 22 + (k + 1) * 24, y: baseY - 62, color: ['#80ffdb', '#ffbe0b', '#ff006e'][k], rate: 1.5 + r() * 3 });
    anchors[`console${i + 1}`] = { x: cx, y: FLOOR };
  }
  // midground floor clutter between the consoles and the walls: crate stacks, a barrel, a stool, a bin, papers
  const consoleXs = Object.entries(anchors).filter(([k]) => k.startsWith('console')).map(([, a]) => a.x);
  const floorSpots = [span[0] - 70, (span[0] + span[1]) / 2, span[1] + 40, winCx - 260, winCx + 120].filter((x) => x > 60 && x < W - 110 && Math.abs(x + 30 - doorX) > 150 && consoleXs.every((cx) => Math.abs(x + 30 - cx) > 130)).slice(0, 3);
  for (const x of floorSpots) {
    const kind = Math.floor(r() * 4);
    const by = BASE + 40 + r() * 26;
    if (kind === 0) back += box(x, by, 64, 50, 28, '#b48a5c', `<path d="M ${x + 6} ${by - 44} l 52 38 M ${x + 58} ${by - 44} l -52 38" ${ln(shade('#b48a5c', 0.6), 1.4)}/>`) + box(x + 10, by - 50, 46, 36, 22, '#c99c6a');
    else if (kind === 1) back += `<path d="M ${x} ${by - 70} L ${x} ${by - 6} Q ${x + 26} ${by + 4} ${x + 52} ${by - 6} L ${x + 52} ${by - 70} Z" ${bl('#4f7f9e', 1.4)}/><ellipse cx="${x + 26}" cy="${by - 70}" rx="26" ry="7" ${bl(mix('#4f7f9e', '#ffffff', 0.25), 1.4)}/><path d="M ${x} ${by - 46} Q ${x + 26} ${by - 38} ${x + 52} ${by - 46} M ${x} ${by - 26} Q ${x + 26} ${by - 18} ${x + 52} ${by - 26}" ${ln(shade('#4f7f9e', 0.55), 1.4)}/>`;
    else if (kind === 2) back += `<ellipse cx="${x + 26}" cy="${by - 52}" rx="26" ry="8" ${bl('#c95b5b', 1.4)}/><path d="M ${x + 8} ${by - 48} L ${x + 2} ${by} M ${x + 44} ${by - 48} L ${x + 50} ${by} M ${x + 26} ${by - 46} L ${x + 26} ${by - 2}" ${ln('#2f3540', 3)}/>`;
    else back += `<path d="M ${x + 4} ${by - 54} L ${x + 10} ${by} L ${x + 42} ${by} L ${x + 48} ${by - 54} Z" ${bl('#7d8794', 1.4)}/><path d="M ${x + 14} ${by - 58} l 8 -6 l 10 8 l 8 -4" ${ln('#e9e2d2', 3)}/>`;
  }
  back += `<ellipse cx="${winCx + 220}" cy="${BASE + 58}" rx="34" ry="10" ${ln('#2f3540', 4)}/><ellipse cx="${winCx + 220}" cy="${BASE + 54}" rx="26" ry="7" ${ln('#2f3540', 4)}/>`;
  // ---- foreground: pieces between the camera and the cast, at the frame edges only
  let front = '';
  const desk = '#8a6a4c';
  front += `<path d="M -10 646 L 170 640 L 190 ${H + 10} L -10 ${H + 10} Z" ${bl(desk, 2)}/><path d="M -10 646 L 170 640 L 172 652 L -10 658 Z" ${bl(mix(desk, '#ffffff', 0.2), 1.6)}/>
    <path d="M 60 612 l 30 0 l -3 30 l -24 0 Z" ${bl('#e9e2d2', 1.6)}/><path d="M 90 620 q 12 2 8 14 l -10 2" ${ln(shade('#e9e2d2', 0.6), 2.2)}/>
    <path d="M 108 640 l 46 -6 l 4 8 l -46 6 Z" ${bl('#f3efe6', 1.2)}/>`;
  front += `<path d="M ${W + 10} 668 C ${W - 80} 640 ${W - 140} 700 ${W - 260} ${H + 10}" ${ln('#2f3540', 9)}/><path d="M ${W + 10} 684 C ${W - 70} 664 ${W - 120} 712 ${W - 200} ${H + 10}" ${ln('#4a3f6b', 7)}/>`;
  if (p.pipes) front += `<path d="M ${W - 40} -10 L ${W - 40} 120 Q ${W - 40} 150 ${W - 70} 150 L ${W + 10} 150" ${ln(shade(trim, 0.5), 22)}/><path d="M ${W - 40} -10 L ${W - 40} 120 Q ${W - 40} 150 ${W - 70} 150 L ${W + 10} 150" ${ln(trim, 16)}/>`;
  void accent;
  void wall2;
  // ---- light pass (static, so it costs nothing per frame): ceiling glow, darker corners and floor edges
  back += `<defs><linearGradient id="rmFall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6dc" stop-opacity="0.16"/><stop offset="0.35" stop-color="#fff6dc" stop-opacity="0"/><stop offset="0.62" stop-color="#2a1f18" stop-opacity="0"/><stop offset="1" stop-color="#2a1f18" stop-opacity="0.3"/></linearGradient>
    <radialGradient id="rmCorners" gradientUnits="userSpaceOnUse" cx="640" cy="330" r="820"><stop offset="0.55" stop-color="#2a1f18" stop-opacity="0"/><stop offset="1" stop-color="#2a1f18" stop-opacity="0.32"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#rmFall)"/><rect width="${W}" height="${H}" fill="url(#rmCorners)"/>`;
  return { back, front, floorY: FLOOR, anchors, lights, doorX, doorRect: { x: doorX - 74, y: BASE - 282, w: 148, h: 282, color: '#56606e' } };
}

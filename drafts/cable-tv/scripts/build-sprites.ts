/**
 * Draws the shared sprite sheets: hand-inked FX (public/assets/fx/) and cartoon glove hands
 * (public/assets/sprites/). Every sheet is a video-game style grid of 256 px cells: rows are poses or
 * variants, columns are animation frames (or "line boil" redraws of the same pose, so lines shimmer like
 * hand-drawn animation). Output is deterministic; re-run after changing a drawing.
 *   npx tsx scripts/build-sprites.ts      → writes the SVGs + public/assets/sprites/library.html
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng as mulberry32 } from '../src/shared/rng';
import { SPRITES, type SpriteSheet } from '../src/assets/sprites';

const ROOT = process.cwd();
const C = 256;
const INK = '#141414';
const f = (n: number) => n.toFixed(1);

type Rng = () => number;
const jit = (r: Rng, a: number) => (r() * 2 - 1) * a;

/** closed wobbly blob through n points around (cx, cy), smoothed with quadratic midpoints */
function blob(r: Rng, cx: number, cy: number, rx: number, ry: number, n = 12, wob = 0.08, rot = 0): string {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + rot;
    const k = 1 + jit(r, wob);
    return { x: cx + Math.cos(a) * rx * k, y: cy + Math.sin(a) * ry * k };
  });
  const mid = (i: number) => {
    const p = pts[i % n];
    const q = pts[(i + 1) % n];
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  };
  let d = `M ${f(mid(0).x)} ${f(mid(0).y)}`;
  for (let i = 1; i <= n; i++) d += ` Q ${f(pts[i % n].x)} ${f(pts[i % n].y)} ${f(mid(i).x)} ${f(mid(i).y)}`;
  return d + ' Z';
}

/** jagged comic burst: alternating outer/inner radius with jitter */
function burst(r: Rng, cx: number, cy: number, ro: number, ri: number, spikes: number, rot = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 + rot + jit(r, 0.06);
    const rr = (i % 2 ? ri : ro) * (1 + jit(r, 0.12));
    pts.push(`${f(cx + Math.cos(a) * rr)},${f(cy + Math.sin(a) * rr)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

/** a slightly wobbly line from a to b (drawn as a 3-point quadratic) */
function wline(r: Rng, x1: number, y1: number, x2: number, y2: number, wob = 4): string {
  const mx = (x1 + x2) / 2 + jit(r, wob);
  const my = (y1 + y2) / 2 + jit(r, wob);
  return `M ${f(x1 + jit(r, 1.5))} ${f(y1 + jit(r, 1.5))} Q ${f(mx)} ${f(my)} ${f(x2 + jit(r, 1.5))} ${f(y2 + jit(r, 1.5))}`;
}

const inked = (d: string, fill: string, w = 7) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const stroke = (d: string, color: string, w: number, op = 1) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op < 1 ? ` opacity="${f(op)}"` : ''}/>`;

/** a "tube" (finger, bolt, streak): fat ink stroke under a thinner colored stroke, so tubes merge into one outline */
const tubeInk = (d: string, w: number) => stroke(d, INK, w + 13);
const tubeFill = (d: string, color: string, w: number) => stroke(d, color, w);

// ---------------------------------------------------------------- FX

type Draw = (r: Rng, row: number, col: number, u: number) => string;

const draws: Record<string, Draw> = {
  impact(r, _row, col, u) {
    const s = [0.45, 1, 0.9, 0.6][col];
    const out = burst(r, 128, 128, 118 * s, 62 * s, 11, col * 0.3);
    const inner = burst(r, 128, 128, 74 * s, 38 * s, 9, col * 0.3 + 0.2);
    const flecks = col > 1 ? Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const d0 = 95 + col * 10;
      return stroke(wline(r, 128 + Math.cos(a) * d0, 128 + Math.sin(a) * d0, 128 + Math.cos(a) * (d0 + 22), 128 + Math.sin(a) * (d0 + 22), 2), INK, 7);
    }).join('') : '';
    return `<g opacity="${f(col === 3 ? 0.75 : 1)}">${inked(out, '#ffbe0b', 8)}${inked(inner, col === 3 ? '#ff8f00' : '#fff6c9', 6)}${flecks}</g>` + (u < 0 ? '' : '');
  },
  smoke(r, _row, col) {
    const n = 6;
    const spread = [8, 30, 50, 68, 82][col];
    const rad = [50, 52, 46, 34, 22][col];
    const puffs = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + 0.3;
      return { x: 128 + Math.cos(a) * spread, y: 140 + Math.sin(a) * spread * 0.7 - col * 6, r: rad * (0.8 + r() * 0.4) };
    });
    const core = col < 2 ? [{ x: 128, y: 134, r: rad * 1.3 }] : [];
    const all = [...core, ...puffs];
    // ink pass then fill pass, so overlapping puffs read as one cloud
    return all.map((p) => `<path d="${blob(r, p.x, p.y, p.r + 6, p.r + 6, 9, 0.1)}" fill="${INK}"/>`).join('') +
      all.map((p) => `<path d="${blob(r, p.x, p.y, p.r, p.r, 9, 0.1)}" fill="#f4f1ea"/>`).join('') +
      all.map((p) => `<path d="${blob(r, p.x + p.r * 0.25, p.y + p.r * 0.3, p.r * 0.55, p.r * 0.4, 7, 0.1)}" fill="#c9c3b6"/>`).join('');
  },
  dust(r, _row, col) {
    const spread = [20, 50, 78, 98][col];
    const rad = [22, 26, 20, 11][col];
    const puffs = [-1, 1].flatMap((s) => [0, 1, 2].map((i) => ({ x: 128 + s * (spread - i * 18), y: 200 - i * 12 - col * 4, r: rad * (1 - i * 0.18) })));
    return puffs.map((p) => `<path d="${blob(r, p.x, p.y, p.r + 5, p.r * 0.8 + 5, 8, 0.12)}" fill="${INK}"/>`).join('') +
      puffs.map((p) => `<path d="${blob(r, p.x, p.y, p.r, p.r * 0.8, 8, 0.12)}" fill="#e3d5b8"/>`).join('');
  },
  zap(r) {
    // two crackling bolts; every frame is a fresh random path
    return [0, 1].map((k) => {
      let x = 128 + jit(r, 10);
      let y = 10;
      let d = `M ${f(x)} ${f(y)}`;
      while (y < 240) {
        x = 128 + jit(r, 46) * (k ? 0.7 : 1);
        y += 26 + r() * 18;
        d += ` L ${f(x)} ${f(Math.min(246, y))}`;
      }
      return k ? stroke(d, INK, 13) + stroke(d, '#80ffdb', 5) : stroke(d, INK, 22) + stroke(d, '#fff35c', 12) + stroke(d, '#fff', 4);
    }).join('');
  },
  sparkle(r, _row, col) {
    const star = (x: number, y: number, s: number) => {
      const k = 0.22;
      const d = `M ${f(x)} ${f(y - s)} Q ${f(x + s * k)} ${f(y - s * k)} ${f(x + s)} ${f(y)} Q ${f(x + s * k)} ${f(y + s * k)} ${f(x)} ${f(y + s)} Q ${f(x - s * k)} ${f(y + s * k)} ${f(x - s)} ${f(y)} Q ${f(x - s * k)} ${f(y - s * k)} ${f(x)} ${f(y - s)} Z`;
      return inked(d, '#fff6a8', 6);
    };
    const tw = (i: number) => Math.max(0.15, Math.sin(((col + i * 1.7) / 4) * Math.PI * 2) * 0.5 + 0.6);
    return star(128 + jit(r, 3), 120, 70 * tw(0)) + star(60, 70, 34 * tw(1)) + star(196, 190, 30 * tw(2)) + star(190, 60, 20 * tw(3));
  },
  speedlines(r, _row, col) {
    return Array.from({ length: 7 }, (_, i) => {
      const y = 30 + i * 32 + jit(r, 6);
      const len = 90 + r() * 110;
      const x0 = 250 - ((col * 37 + i * 53) % 60);
      return stroke(wline(r, x0, y, x0 - len, y + jit(r, 3), 2), INK, i % 2 ? 6 : 9, 0.85);
    }).join('');
  },
  dizzy(r, _row, col) {
    const star = (x: number, y: number, s: number) => inked(burst(r, x, y, s, s * 0.45, 5, -Math.PI / 2), '#ffe14d', 5);
    let out = `<ellipse cx="128" cy="140" rx="96" ry="30" fill="none" stroke="${INK}" stroke-width="4" stroke-dasharray="14 12" opacity="0.6"/>`;
    for (let i = 0; i < 3; i++) {
      const a = (col / 4) * Math.PI * 2 + (i / 3) * Math.PI * 2;
      const depth = Math.sin(a);
      out += star(128 + Math.cos(a) * 96, 140 + depth * 30, 22 + depth * 6);
    }
    return out;
  },
  sweat(r, _row, col) {
    const drop = (x: number, y: number, s: number, rot: number) =>
      `<g transform="rotate(${f(rot)} ${f(x)} ${f(y)})">${inked(`M ${f(x)} ${f(y - s * 1.5)} Q ${f(x + s * 1.1 + jit(r, 1))} ${f(y + s * 0.2)} ${f(x)} ${f(y + s)} Q ${f(x - s * 1.1 + jit(r, 1))} ${f(y + s * 0.2)} ${f(x)} ${f(y - s * 1.5)} Z`, '#8ee3ff', 5)}
      <path d="M ${f(x - s * 0.35)} ${f(y)} q 0 -${f(s * 0.5)} ${f(s * 0.3)} -${f(s * 0.7)}" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/></g>`;
    const k = col * 18;
    return drop(70 - k, 110 - k * 0.6, 22, -35) + drop(186 + k, 100 - k * 0.6, 20, 35) + (col > 0 ? drop(128, 60 - k, 16, 0) : '');
  },
  anger(r, _row, col) {
    const s = col ? 1.12 : 0.92;
    const arm = (rot: number) =>
      `<g transform="rotate(${rot} 128 128)">${stroke(`M ${f(128 - 22 * s)} ${f(128 - 70 * s)} Q ${f(128 + jit(r, 4))} ${f(128 - 22 * s)} ${f(128 + 22 * s)} ${f(128 - 70 * s)}`, INK, 26 * s)}${stroke(`M ${f(128 - 22 * s)} ${f(128 - 70 * s)} Q ${f(128 + jit(r, 4))} ${f(128 - 22 * s)} ${f(128 + 22 * s)} ${f(128 - 70 * s)}`, '#ff2e4d', 13 * s)}</g>`;
    return [0, 90, 180, 270].map(arm).join('');
  },
  exclaim(r, row, col) {
    const s = [0.5, 1.15, 1][col];
    const glyph = row === 0 ? '!' : '?';
    const color = row === 0 ? '#ff2e4d' : '#3a86ff';
    return `<g transform="translate(128 132) rotate(${f(jit(r, 8) + (row ? 8 : -6))}) scale(${f(s)})">
      <text text-anchor="middle" y="72" font-family="Impact, Arial Black, sans-serif" font-size="210" fill="${color}" stroke="${INK}" stroke-width="12" paint-order="stroke" stroke-linejoin="round">${glyph}</text></g>`;
  },
  teleport(r, _row, col) {
    const k = col / 4;
    const rings = [0, 1, 2].map((i) => {
      const rr = (110 - i * 28) * (1 - k * 0.8);
      return rr > 4 ? `<path d="${blob(r, 128, 128, rr, rr * 0.45, 14, 0.06, col * 0.5 + i)}" fill="none" stroke="${INK}" stroke-width="13"/><path d="${blob(r, 128, 128, rr, rr * 0.45, 14, 0.06, col * 0.5 + i)}" fill="none" stroke="${['#c77dff', '#80ffdb', '#fff'][i]}" stroke-width="6"/>` : '';
    }).join('');
    const flare = col === 4 ? inked(burst(r, 128, 128, 40, 12, 4), '#fff', 5) : '';
    return rings + flare;
  },
};

// ---------------------------------------------------------------- glove hands
// Wrist at (128, 44), hand pointing DOWN the cell (+y) so the renderer can rotate it along the forearm.
// Thumb is on the +x side, which is the figure's front.

const GLOVE = '#fdfdfb';
type Finger = [number, number, number, number, number?]; // x1 y1 x2 y2 [width]

function glove(r: Rng, fingers: Finger[], palm: { x: number; y: number; rx: number; ry: number }, creases: string[] = []): string {
  const j = (v: number) => v + jit(r, 2.2);
  const fpaths = fingers.map(([x1, y1, x2, y2, w]) => ({ d: wline(r, j(x1), j(y1), j(x2), j(y2), 3), w: w ?? 26 }));
  const palmD = blob(r, palm.x, palm.y, palm.rx, palm.ry, 10, 0.05);
  // flared rolled cuff that overlaps the top of the palm
  const cuffD = `M ${f(j(100))} ${f(j(46))} Q 128 ${f(j(38))} ${f(j(156))} ${f(j(46))} L ${f(j(166))} ${f(j(80))} Q 128 ${f(j(92))} ${f(j(90))} ${f(j(80))} Z`;
  return (
    // ink pass: everything's outline at once so fingers merge into the palm
    fpaths.map((p) => tubeInk(p.d, p.w)).join('') +
    `<path d="${palmD}" fill="${INK}" stroke="${INK}" stroke-width="13" stroke-linejoin="round"/>` +
    fpaths.map((p) => tubeFill(p.d, GLOVE, p.w)).join('') +
    `<path d="${palmD}" fill="${GLOVE}"/>` +
    // cuff in front, with the classic three stitch lines on the back of the glove
    `<path d="${cuffD}" fill="${GLOVE}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>` +
    stroke(wline(r, 96, 66, 160, 66, 2), INK, 3.5, 0.5) +
    [-12, 0, 12].map((dx) => stroke(wline(r, palm.x + dx, palm.y - palm.ry * 0.55, palm.x + dx * 1.1, palm.y - palm.ry * 0.05, 1.5), INK, 3.5, 0.55)).join('') +
    creases.map((d) => stroke(d, INK, 5)).join('')
  );
}

const hands: Record<string, (r: Rng) => string> = {
  // relaxed open hand, fingers slightly fanned
  open: (r) =>
    glove(r, [[100, 138, 76, 204, 22], [118, 148, 106, 224, 22], [138, 148, 142, 226, 22], [156, 138, 174, 206, 22], [162, 104, 202, 128, 24]], { x: 128, y: 118, rx: 44, ry: 42 }, [
      wline(r, 109, 166, 98, 196, 2), wline(r, 128, 170, 124, 204, 2), wline(r, 148, 166, 158, 196, 2),
    ]),
  // fist: knuckle bumps, thumb wrapped over the front
  fist: (r) => glove(r, [[106, 150, 110, 162, 30], [124, 156, 128, 166, 30], [142, 154, 148, 162, 30], [160, 122, 146, 148, 24]], { x: 128, y: 120, rx: 46, ry: 44 },
    [wline(r, 117, 146, 119, 160, 1), wline(r, 135, 148, 137, 162, 1)]),
  // pointing: fist with a long index finger
  point: (r) => glove(r, [[112, 148, 112, 160, 30], [134, 150, 138, 236, 26], [160, 120, 146, 146, 24]], { x: 126, y: 118, rx: 44, ry: 42 }),
  // grabbing: fingers curl forward into a C
  grab: (r) =>
    glove(r, [[110, 148, 132, 200], [132, 200, 168, 196, 24], [124, 150, 150, 196], [150, 196, 176, 182, 24], [158, 112, 198, 120, 24], [198, 120, 204, 146, 22]], { x: 124, y: 116, rx: 42, ry: 42 }),
  // jazz hands: every finger splayed
  spread: (r) => glove(r, [[106, 130, 62, 186], [116, 146, 98, 222], [134, 148, 148, 226], [150, 136, 192, 196], [156, 102, 208, 108, 24]], { x: 128, y: 116, rx: 42, ry: 40 }),
};

// ---------------------------------------------------------------- shoes
// Side view, toe pointing +x (the figure's front). The floor contact sits at (96, 200): the renderer
// anchors that point on the leg's foot joint. Rows are poses: stand, step (heel up), tiptoe, air (dangling).

interface ShoeLook { body: string; toe: string; sole: string; lace?: string; toeR: number; toeX: number; shaft?: number }
const SHOES: Record<string, ShoeLook> = {
  sneakers: { body: '#e63946', toe: '#fdfdfb', sole: '#fdfdfb', lace: '#fdfdfb', toeR: 34, toeX: 172 },
  boots: { body: '#7a4a2a', toe: '#5b351d', sole: '#2b1a10', toeR: 32, toeX: 166, shaft: 62 },
  clown: { body: '#ffbe0b', toe: '#ff006e', sole: '#3a86ff', toeR: 44, toeX: 200 },
};
const SHOE_POSE: Record<string, string> = {
  stand: '',
  step: 'rotate(-16 212 204)',
  tiptoe: 'rotate(-34 212 204)',
  air: 'rotate(24 96 130)',
};

function shoe(r: Rng, look: ShoeLook, pose: string): string {
  const j = (v: number) => v + jit(r, 2);
  const top = look.shaft ? 120 - look.shaft : 118;
  const body = `M ${f(j(58))} ${f(j(196))} Q ${f(j(50))} ${f(j(160))} ${f(j(70))} ${f(j(top + 6))} L ${f(j(124))} ${f(j(top))} Q ${f(j(128))} ${f(j(150))} ${f(j(look.toeX - 20))} ${f(j(150))} L ${f(j(look.toeX))} ${f(j(196))} Z`;
  const toe = blob(r, look.toeX, 172, look.toeR * 1.1, look.toeR * 0.85, 10, 0.05);
  const soleD = `M ${f(j(50))} ${f(j(190))} L ${f(j(look.toeX + look.toeR))} ${f(j(190))} Q ${f(look.toeX + look.toeR + 12)} 200 ${f(j(look.toeX + look.toeR))} ${f(j(210))} L ${f(j(52))} ${f(j(210))} Q ${f(42)} 200 ${f(j(50))} ${f(j(190))} Z`;
  const laces = look.lace ? [0, 1, 2].map((i) => stroke(wline(r, 110 + i * 14, 138 + i * 6, 132 + i * 14, 132 + i * 6, 1.5), INK, 4)).join('') : '';
  const cuff = look.shaft ? stroke(wline(r, 70, top + 18, 124, top + 14, 2), INK, 5) : `<path d="${blob(r, 97, top + 2, 30, 9, 8, 0.06)}" fill="${INK}"/>`;
  const shine = `<path d="M ${f(look.toeX - look.toeR * 0.3)} ${f(172 - look.toeR * 0.5)} q ${f(look.toeR * 0.3)} -6 ${f(look.toeR * 0.55)} 4" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.8"/>`;
  return `<g transform="${pose}">${inked(body, look.body, 8)}${inked(toe, look.toe, 8)}${inked(soleD, look.sole, 7)}${laces}${cuff}${shine}</g>`;
}

// ---------------------------------------------------------------- expression eyes
// One eye per cell, centered, pupil looking toward +x (the front). The renderer mirrors the back eye for
// faces that must be symmetric (angry, teary, derpy, squint). Lids are cut out of the eye's shape, so the
// sprite never needs to know the character's skin colour.

const EYE = { cx: 128, cy: 128, rx: 66, ry: 84 };
let clipN = 0;
function eyeWhite(r: Rng, rx = EYE.rx, ry = EYE.ry, clip = ''): string {
  const id = `ec${clipN++}`;
  const d = blob(r, EYE.cx, EYE.cy, rx, ry, 12, 0.03);
  return clip
    ? `<clipPath id="${id}"><path d="${clip}"/></clipPath><g clip-path="url(#${id})"><path d="${d}" fill="#fff" stroke="${INK}" stroke-width="18"/></g>`
    : `<path d="${d}" fill="#fff" stroke="${INK}" stroke-width="9"/>`;
}
const pupil = (x: number, y: number, rr: number) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr)}" fill="${INK}"/><circle cx="${f(x + rr * 0.35)}" cy="${f(y - rr * 0.4)}" r="${f(rr * 0.32)}" fill="#fff"/>`;
const heart = (x: number, y: number, s: number) => `M ${f(x)} ${f(y + s * 0.9)} C ${f(x - s * 1.4)} ${f(y)} ${f(x - s * 0.9)} ${f(y - s * 1.1)} ${f(x)} ${f(y - s * 0.35)} C ${f(x + s * 0.9)} ${f(y - s * 1.1)} ${f(x + s * 1.4)} ${f(y)} ${f(x)} ${f(y + s * 0.9)} Z`;

const eyes: Record<string, (r: Rng) => string> = {
  neutral: (r) => eyeWhite(r) + pupil(150 + jit(r, 1), 136, 24),
  wide: (r) => eyeWhite(r, 78, 100) + pupil(140, 130, 14) + [-1, 1].map((k) => stroke(wline(r, 128 + k * 70, 18, 128 + k * 92, 0, 2), INK, 6)).join(''),
  // lid cut flat across the top half
  squint: (r) => eyeWhite(r, EYE.rx, EYE.ry, 'M 0 132 Q 128 124 256 132 L 256 256 L 0 256 Z') + pupil(150, 160, 18) + stroke(wline(r, 50, 132, 206, 132, 2), INK, 11),
  // lid slants down toward the nose (-x)
  angry: (r) => eyeWhite(r, EYE.rx, EYE.ry, 'M 0 142 L 256 66 L 256 256 L 0 256 Z') + pupil(146, 150, 22) + stroke(wline(r, 44, 150, 214, 58, 3), INK, 16),
  // pupil drifts off up and away (mirrored on the other eye → wall-eyed)
  derpy: (r) => eyeWhite(r) + pupil(170, 92, 18),
  blink: (r) => stroke(`M 60 ${f(j2(r, 128))} Q 128 ${f(j2(r, 178))} 196 ${f(j2(r, 128))}`, INK, 13) + stroke(wline(r, 192, 132, 216, 112, 2), INK, 7) + stroke(wline(r, 172, 150, 190, 130, 2), INK, 6),
  happy: (r) => stroke(`M 60 ${f(j2(r, 150))} Q 128 ${f(j2(r, 70))} 196 ${f(j2(r, 150))}`, INK, 16),
  ko: (r) => stroke(wline(r, 76, 76, 180, 180, 4), INK, 20) + stroke(wline(r, 180, 76, 76, 180, 4), INK, 20),
  dizzy: (r) => eyeWhite(r) + stroke(`M 128 128 m -4 0 a 4 4 0 1 1 8 0 a 12 12 0 1 1 -24 0 a 22 22 0 1 1 44 0 a 32 32 0 1 1 -64 0 a 42 42 0 1 1 84 0`, INK, 8) + (jit(r, 1) > 2 ? '' : ''),
  hearts: (r) => eyeWhite(r) + inked(heart(140 + jit(r, 2), 126, 50), '#ff2e4d', 7) + `<circle cx="125" cy="104" r="9" fill="#fff"/>`,
  // big wobbly shiny pupil, droopy lid (slants up toward the nose), and a tear
  teary: (r) =>
    eyeWhite(r, EYE.rx, EYE.ry, 'M 0 70 L 256 128 L 256 256 L 0 256 Z') + pupil(144, 156, 34) + `<circle cx="128" cy="168" r="8" fill="#fff"/>` +
    stroke(wline(r, 50, 78, 210, 120, 3), INK, 12) +
    inked(`M 176 196 Q 200 228 188 246 Q 170 252 166 232 Q 166 214 176 196 Z`, '#8ee3ff', 6),
};
const j2 = (r: Rng, v: number) => v + jit(r, 3);

// ---------------------------------------------------------------- sheets

function cellSvg(sheet: SpriteSheet, inner: (row: number, col: number) => string): string {
  const cells: string[] = [];
  for (let row = 0; row < sheet.rows; row++)
    for (let col = 0; col < sheet.cols; col++) cells.push(`<g transform="translate(${col * C} ${row * C})">${inner(row, col)}</g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheet.cols * C} ${sheet.rows * C}" width="${sheet.cols * C}" height="${sheet.rows * C}">${cells.join('')}</svg>\n`;
}

for (const sheet of SPRITES) {
  const svg = cellSvg(sheet, (row, col) => {
    const r = mulberry32(row * 977 + col * 131 + sheet.id.length * 7919);
    if (sheet.kind === 'hand') return hands[sheet.rowNames![row]](r);
    if (sheet.kind === 'shoe') return shoe(r, SHOES[sheet.id], SHOE_POSE[sheet.rowNames![row]]);
    if (sheet.kind === 'eye') return eyes[sheet.rowNames![row]](r);
    return draws[sheet.id](r, row, col, col / Math.max(1, sheet.cols - 1));
  });
  const file = join(ROOT, 'public', sheet.file);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, svg);
}

// library contact sheet: every sheet with its grid and labels
const gallery = SPRITES.map((s) => {
  const w = s.cols * 128;
  const h = s.rows * 128;
  const grid = Array.from({ length: s.cols * s.rows }, (_, i) => `<rect x="${(i % s.cols) * 128}" y="${Math.floor(i / s.cols) * 128}" width="128" height="128" fill="none" stroke="#0002"/>`).join('');
  const rowLabels = (s.rowNames ?? []).map((n, i) => `<text x="-6" y="${i * 128 + 68}" text-anchor="end" font-size="13" fill="#555">${n}</text>`).join('');
  return `<section><h2>${s.id} <small>${s.kind} · ${s.cols}×${s.rows} · ${s.fps} fps${s.loop ? ' · loop' : ''}</small></h2>
    <svg viewBox="-80 0 ${w + 80} ${h}" width="${w + 80}" height="${h}"><image href="../${s.file.replace('/assets/', '')}" width="${w}" height="${h}"/>${grid}${rowLabels}</svg><p>${s.description}</p></section>`;
}).join('');
writeFileSync(
  join(ROOT, 'public/assets/sprites/library.html'),
  `<!doctype html><meta charset="utf-8"><title>Sprite library</title><style>body{font:14px system-ui;background:#f6f1e7;margin:24px;color:#222}section{display:inline-block;vertical-align:top;margin:0 28px 28px 0;background:#fff;padding:12px 16px;border:3px solid #141414;border-radius:10px;box-shadow:5px 6px 0 #141414}h2{margin:0 0 8px;font:900 20px Impact,sans-serif;letter-spacing:.5px}small{font:12px system-ui;color:#777}p{max-width:520px;color:#555;margin:6px 0 0}svg{display:block}</style><h1>Multiverse TV sprite library</h1>${gallery}`,
);
console.log(`wrote ${SPRITES.length} sheets`);

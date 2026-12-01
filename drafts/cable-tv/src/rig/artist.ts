/**
 * The rig artist: turns a RigDesign into ~100 small part drawings (SVG fragments in bone-local space) plus
 * the face-rig geometry. Runs at build time (or once at load) and outputs plain data; the renderer only
 * places, rotates and swaps these drawings, it never draws art itself (except the continuous face rig).
 *
 * Look: thin even ink lines, flat colour + one shadow tone, naturalistic proportions, real hands with
 * jointed fingers, shoes with soles and laces, three head views (front, three-quarter, profile).
 */
import type { FigureDesign } from '../scene/design';
import type { RigBuild } from './skeleton';

export const LINE = '#1a1414';
const LW = 2.0;
const f = (n: number) => n.toFixed(1);

export interface RigDesign {
  id: string;
  name: string;
  palette: { skin: string; hair: string; top: string; trim: string; bottom: string; shoes: string; iris: string; accent: string };
  build: 'lanky' | 'average' | 'stout' | 'short';
  head: {
    cranium: 'egg' | 'round' | 'long' | 'square' | 'pear' | 'bean';
    jaw: 'soft' | 'square' | 'pointed';
    nose: 'button' | 'long' | 'hook' | 'bulb' | 'snout' | 'none';
    ears: 'normal' | 'big' | 'pointy' | 'none';
    hair: 'bald' | 'tufts' | 'slick' | 'mop' | 'bob' | 'spiky' | 'mohawk' | 'ponytail' | 'tentacles';
    facial: 'none' | 'mustache' | 'beard' | 'stubble';
    eyes: { count: 1 | 2 | 3; size: number };
    bags: boolean;
    brows: 'thin' | 'thick' | 'none';
  };
  outfit: {
    top: 'tee' | 'jacket' | 'sweater' | 'polo' | 'jumpsuit' | 'robe';
    bottom: 'pants' | 'shorts';
    hat: 'none' | 'cap' | 'tophat' | 'beanie' | 'helmet' | 'halo' | 'antennae' | 'visor';
  };
}

export type View = 'front' | 'q' | 'side';
export const VIEWS: View[] = ['front', 'q', 'side'];
export const HAND_POSES = ['relaxed', 'fist', 'point', 'grab', 'open', 'flat', 'spread'] as const;
export type HandPose = (typeof HAND_POSES)[number];
export const MOUTHS = ['rest', 'smile', 'frown', 'smirk', 'grimace', 'shout', 'A', 'E', 'O', 'F', 'M'] as const;
export type MouthShape = (typeof MOUTHS)[number];

export interface EyeSpot {
  x: number;
  y: number;
  rx: number;
  ry: number;
}
export interface FaceView {
  eyes: EyeSpot[];
  mouth: { x: number; y: number };
}

export interface RigData {
  design: RigDesign;
  build: RigBuild;
  colors: { skin: string; skinShade: string; hair: string; iris: string; lid: string };
  face: Record<View, FaceView>;
  /** part id → SVG fragment in that part's bone-local frame */
  parts: Record<string, string>;
}

// ---------------------------------------------------------------- helpers

export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

type Pt = [number, number];
/** Catmull-Rom spline through points → cubic Bézier path */
function smooth(pts: Pt[], closed = true, tension = 1): string {
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M ${f(pts[0][0])} ${f(pts[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const k = tension / 6;
    d += ` C ${f(p1[0] + (p2[0] - p0[0]) * k)} ${f(p1[1] + (p2[1] - p0[1]) * k)} ${f(p2[0] - (p3[0] - p1[0]) * k)} ${f(p2[1] - (p3[1] - p1[1]) * k)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? d + ' Z' : d;
}
const filled = (d: string, fill: string, w = LW) => `<path d="${d}" fill="${fill}" stroke="${LINE}" stroke-width="${w}" stroke-linejoin="round"/>`;
const mix2 = (a: string, b2: string, k: number) => {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b2.slice(1), 16);
  const c = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${[16, 8, 0].map((s) => c(s).toString(16).padStart(2, '0')).join('')}`;
};
/** soft cel shadow down the far side of a limb (baked into the drawing: zero runtime cost) */
const coreShade = (L: number, w0: number, w1: number, color: string) =>
  `<path d="M ${f(-w0 / 2 + 0.6)} 2 C ${f(-w0 / 2)} ${f(L * 0.4)} ${f(-w1 / 2)} ${f(L * 0.75)} ${f(-w1 / 2 + 0.6)} ${f(L - 1)} L ${f(-w1 * 0.12)} ${f(L - 1)} L ${f(-w0 * 0.14)} 2 Z" fill="${shade(color, 0.74)}"/>`;
/** a part's main silhouette shape: the renderer merges these per limb chain (one outline, no joint seams) */
const basePart = (d: string, fill: string, w = LW) => `<path class="b" d="${d}" fill="${fill}" stroke="${LINE}" stroke-width="${w}" stroke-linejoin="round"/>`;
const fillOnly = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
const line = (d: string, w = LW * 0.8, color = LINE) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const q = (x1: number, y1: number, cx: number, cy: number, x2: number, y2: number) => `M ${f(x1)} ${f(y1)} Q ${f(cx)} ${f(cy)} ${f(x2)} ${f(y2)}`;

/** a limb tube along +y from 0 to L, widths w0 → w1, with round ends */
function tubePath(L: number, w0: number, w1: number, bulge = 0): string {
  const a = w0 / 2;
  const b = w1 / 2;
  return `M ${f(-a)} 0 C ${f(-a - bulge)} ${f(L * 0.35)} ${f(-b - bulge * 0.5)} ${f(L * 0.7)} ${f(-b)} ${f(L)} A ${f(b)} ${f(b * 0.9)} 0 0 0 ${f(b)} ${f(L)} C ${f(b + bulge * 0.5)} ${f(L * 0.7)} ${f(a + bulge)} ${f(L * 0.35)} ${f(a)} 0 A ${f(a)} ${f(a * 0.9)} 0 0 0 ${f(-a)} 0 Z`;
}
// ---------------------------------------------------------------- proportions

function buildFor(d: RigDesign): RigBuild {
  const k = { lanky: { h: 1.12, w: 0.86, belly: 0 }, average: { h: 1, w: 1, belly: 0.15 }, stout: { h: 0.92, w: 1.28, belly: 0.9 }, short: { h: 0.82, w: 1.05, belly: 0.4 } }[d.build];
  return {
    // TV-cartoon proportions: big head (about 1/3.8 of the height), thin neck, narrow rounded shoulders,
    // skinny tapered limbs, chunky shoes
    headH: 116 * (d.build === 'short' ? 1.1 : 1),
    headW: 102 * (d.head.cranium === 'long' ? 0.88 : d.head.cranium === 'square' ? 1.06 : 1),
    neck: 11 * k.h,
    torso: 96 * k.h,
    shoulderW: 66 * k.w,
    waistW: 60 * k.w * (1 + k.belly * 0.35),
    hipW: 56 * k.w,
    upperArm: 58 * k.h,
    foreArm: 52 * k.h,
    thigh: 67 * k.h,
    shin: 63 * k.h,
    limb: k.w,
    belly: k.belly,
  };
}

// ---------------------------------------------------------------- head

/** skull outline in head space (center 0,0; +x = face side) */
function skull(d: RigDesign, b: RigBuild, view: View): Pt[] {
  // house head base: every cast member's skull is blended with one shared shape (a soft, squarish bean with a
  // big cranium and a narrower jaw) so the cast reads as one family, whatever cranium the writer picked
  const own = skullRaw(d, b, view);
  const base = skullRaw({ ...d, head: { ...d.head, cranium: 'egg', jaw: 'soft' } }, b, view);
  return own.map((p, i) => [base[i][0] * 0.55 + p[0] * 0.45, base[i][1] * 0.55 + p[1] * 0.45 - Math.max(0, -base[i][1]) * 0.04] as Pt);
}

function skullRaw(d: RigDesign, b: RigBuild, view: View): Pt[] {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const n = 28;
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t); // s > 0 = bottom (y down)
    const sq = d.head.cranium === 'square' ? 2.6 : 2.1;
    let x = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / sq);
    let y = h * Math.sign(s) * Math.pow(Math.abs(s), 2 / sq);
    switch (d.head.cranium) {
      case 'egg': x *= 1 - 0.14 * s; break;
      case 'pear': x *= 1 + 0.14 * s; break;
      case 'long': x *= 1 - 0.1 * Math.max(0, s); break;
      case 'bean': x += a * 0.12 * Math.sin(t * 2); break;
    }
    if (s > 0) {
      if (d.head.jaw === 'pointed') x *= 1 - 0.35 * s * s;
      if (d.head.jaw === 'square') x *= 1 + 0.08 * s;
    }
    if (view === 'q') {
      if (s > 0.1 && c > -0.2) x += a * 0.14 * s; // jaw and chin come forward
      if (c < 0 && s < 0.4) x -= a * 0.08 * -c; // back of the skull
      x += a * 0.04;
    }
    if (view === 'side') {
      if (s > 0.1 && c > -0.3) x += a * 0.22 * s;
      if (c < 0) x -= a * 0.16 * -c;
      if (c > 0.6 && s < 0.1 && s > -0.5) x -= a * 0.06; // flatter brow and eye socket
      x *= 0.98;
    }
    pts.push([x, y]);
  }
  return pts;
}

function faceGeometry(d: RigDesign, b: RigBuild): Record<View, FaceView> {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const E = b.headW * 0.36 * d.head.eyes.size;
  const ey = -h * 0.1;
  const eye = (x: number, y: number, k = 1): EyeSpot => ({ x, y, rx: E * 0.5 * k, ry: E * 0.54 });
  const pick = (front: EyeSpot[], qv: EyeSpot[], side: EyeSpot[]) => ({ front, q: qv, side });
  const count = d.head.eyes.count;
  // eyes touch and share one outline (drawn merged by the renderer); in the hero 3/4 angle the far eye is a
  // little smaller and tucks in against the near one instead of sliding into it
  const rxN = E * 0.5;
  const rxF = rxN * 0.8;
  // 3/4 facing +x: the near eye sits toward the middle of the face (bigger); the far eye sits toward the
  // facing side, smaller, and bulges past the head outline (the house face)
  const farX = a * 0.8;
  const nearX = farX - (rxN + rxF) * 0.9;
  const eyes =
    count === 1
      ? pick([eye(0, ey, 1.5)], [eye(a * 0.2, ey, 1.3)], [eye(a * 0.42, ey, 0.9)])
      : pick(
          [eye(-rxN * 0.92, ey), eye(rxN * 0.92, ey)],
          [eye(nearX, ey), eye(farX, ey, 0.8)],
          [eye(a * 0.52, ey, 0.75)],
        );
  if (count === 3) {
    eyes.front.push(eye(0, ey - E * 1.25, 0.8));
    eyes.q.push(eye(a * 0.26, ey - E * 1.25, 0.7));
    eyes.side.push(eye(a * 0.44, ey - E * 1.25, 0.55));
  }
  return {
    front: { eyes: eyes.front, mouth: { x: 0, y: h * 0.52 } },
    q: { eyes: eyes.q, mouth: { x: a * 0.46, y: h * 0.56 } },
    side: { eyes: eyes.side, mouth: { x: a * 0.66, y: h * 0.5 } },
  };
}

function ear(d: RigDesign, b: RigBuild, x: number, y: number, mirror: boolean): string {
  if (d.head.ears === 'none') return '';
  const s = d.head.ears === 'big' ? 1.5 : 1;
  const sk = d.palette.skin;
  const m = mirror ? -1 : 1;
  const H = b.headH * 0.2 * s;
  const W = b.headW * 0.12 * s;
  const out: Pt[] =
    d.head.ears === 'pointy'
      ? [[x, y - H * 0.4], [x - m * W * 1.6, y - H * 1.5], [x - m * W * 1.2, y + H * 0.1], [x - m * W * 0.3, y + H * 0.5]]
      : [[x, y - H * 0.5], [x - m * W * 0.9, y - H * 0.55], [x - m * W * 1.1, y + H * 0.05], [x - m * W * 0.6, y + H * 0.55], [x, y + H * 0.4]];
  return filled(smooth(out, true, 0.9), sk) + line(q(x - m * W * 0.25, y - H * 0.25, x - m * W * 0.85, y - H * 0.1, x - m * W * 0.35, y + H * 0.3), LW * 0.7);
}

function nose(d: RigDesign, b: RigBuild, view: View): string {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const sk = d.palette.skin;
  const big = d.head.nose === 'long' ? 1.6 : d.head.nose === 'hook' ? 1.4 : d.head.nose === 'bulb' ? 1.2 : d.head.nose === 'snout' ? 1.3 : 1;
  if (d.head.nose === 'none') return line(`M ${f(view === 'front' ? -3 : a * 0.6)} ${f(h * 0.22)} l 6 0`, LW * 0.6);
  if (view === 'front') {
    const y = h * 0.2;
    if (d.head.nose === 'bulb' || d.head.nose === 'snout')
      return filled(smooth([[-10 * big, y - 4], [0, y - 12 * big], [10 * big, y - 4], [8 * big, y + 8], [-8 * big, y + 8]], true), shade(sk, 0.94)) +
        `<ellipse cx="${f(-4 * big)}" cy="${f(y + 3)}" rx="2" ry="1.4" fill="${LINE}"/><ellipse cx="${f(4 * big)}" cy="${f(y + 3)}" rx="2" ry="1.4" fill="${LINE}"/>`;
    // front: just the shadow side of the bridge near the tip, the tip, and the nostril wings
    return line(q(-1, y - 6 * big, -4 * big, y + 1, -3 * big, y + 5), LW * 0.7) +
      line(`M ${f(-7 * big)} ${f(y + 5)} Q ${f(-3 * big)} ${f(y + 10)} 0 ${f(y + 8)} Q ${f(3 * big)} ${f(y + 10)} ${f(7 * big)} ${f(y + 5)}`, LW * 0.75) +
      `<circle cx="${f(-3 * big)}" cy="${f(y + 6.5)}" r="1.1" fill="${LINE}"/><circle cx="${f(3 * big)}" cy="${f(y + 6.5)}" r="1.1" fill="${LINE}"/>`;
  }
  // three-quarter / profile: the nose sticks out past the face edge; filled closed, outlined only outside
  const x0 = view === 'q' ? a * 0.5 : a * 0.82;
  const y0 = view === 'q' ? h * 0.14 : -h * 0.04;
  const len = (view === 'q' ? 9 : 15) * big;
  const tipY = view === 'q' ? h * 0.32 : h * 0.25;
  const hook = d.head.nose === 'hook' ? 8 : 0;
  const tip: Pt = [x0 + len, tipY - hook * 0.3];
  const outer: Pt[] = [[x0 - 2, y0], [x0 + len * 0.55, y0 + (tipY - y0) * 0.45 - hook], tip, [x0 + len * 0.7, tipY + 8], [x0 + len * 0.2, tipY + 7]];
  const body = smooth([...outer, [x0 - 6, tipY + 2], [x0 - 6, y0 + 4]], true, 0.9);
  const contour = smooth(outer, false, 0.9);
  const bulb = d.head.nose === 'bulb' ? `<circle cx="${f(tip[0] - 4)}" cy="${f(tip[1] + 1)}" r="9" fill="${sk}" stroke="${LINE}" stroke-width="${LW}"/>` : '';
  return fillOnly(body, sk) + line(contour, LW) + bulb + line(q(x0 + len * 0.2, tipY + 2, x0 + len * 0.35, tipY - 3, x0 + len * 0.52, tipY + 3), LW * 0.7);
}

function hairShapes(d: RigDesign, b: RigBuild, view: View): { back: string; front: string } {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const hc = d.palette.hair;
  const dark = shade(hc, 0.78);
  const ox = view === 'front' ? 0 : view === 'q' ? -a * 0.08 : -a * 0.16;
  /** skull points in the top band (angle range), pushed out by `out` */
  const crown = (from: number, to: number, out: (i: number, k: number) => number, steps = 16): Pt[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = from + ((to - from) * i) / steps;
      const x = a * Math.cos(t);
      const y = h * Math.sin(t);
      const r = 1 + out(i, i / steps);
      return [x * r + ox * (1 - Math.abs(Math.cos(t))) * 0.6, y * r];
    });
  // hairline back along the skull, slightly inside
  const hairline = (from: number, to: number, drop: number): Pt[] =>
    Array.from({ length: 9 }, (_, i) => {
      const t = to + ((from - to) * i) / 8;
      return [a * Math.cos(t) * 0.97, h * Math.sin(t) * 0.97 + drop * Math.sin(((i / 8) * Math.PI))];
    });
  const startF = view === 'front' ? Math.PI * 1.02 : view === 'q' ? Math.PI * 0.98 : Math.PI * 0.9;
  const endF = view === 'front' ? Math.PI * 1.98 : view === 'q' ? Math.PI * 1.86 : Math.PI * 1.8;
  switch (d.head.hair) {
    case 'bald':
      return { back: '', front: line(q(-a * 0.3, -h * 0.7, 0, -h * 0.8, a * 0.25, -h * 0.72), LW * 0.5, shade(d.palette.skin, 0.8)) };
    case 'tufts': {
      const tuft = (x: number, y: number, m: number) => filled(smooth([[x, y - 16], [x - m * 12, y - 10], [x - m * 16, y + 4], [x - m * 8, y + 16], [x + m * 2, y + 10]], true), hc);
      const front = view === 'front' ? tuft(-a * 0.95, -h * 0.1, 1) + tuft(a * 0.95, -h * 0.1, -1) : tuft(-a * 0.62, -h * 0.12, 1) + tuft(-a * 0.92, -h * 0.02, 1);
      return { back: '', front: front + line(q(-a * 0.2, -h * 0.98, a * 0.05, -h * 1.12, a * 0.2, -h * 0.97), LW * 0.8) };
    }
    case 'slick': {
      const outline = [...crown(startF, endF, () => 0.08), ...hairline(startF, endF, h * 0.22)];
      return { back: '', front: filled(smooth(outline, true), hc) + line(smooth(crown(startF + 0.5, endF - 0.4, () => 0.03, 8), false), LW * 0.6, dark) };
    }
    case 'mop': {
      const outline = [...crown(Math.PI * 0.85, Math.PI * 2.12, (i) => 0.16 + (i % 2) * 0.09, 18), ...hairline(Math.PI * 0.85, Math.PI * 2.12, h * 0.35)];
      return { back: filled(smooth(crown(Math.PI * 0.75, Math.PI * 1.3, (i) => 0.2 + (i % 2) * 0.08, 8).concat([[-a * 0.6, h * 0.3]]), true), dark), front: filled(smooth(outline, true), hc) };
    }
    case 'bob': {
      const back = filled(smooth([...crown(Math.PI * 0.55, Math.PI * 2.0, () => 0.12, 18), [a * 0.9, h * 0.45], [-a * 1.05, h * 0.6]], true), dark);
      const fringe = [...crown(startF + 0.1, endF, () => 0.1), ...hairline(startF + 0.1, endF, h * 0.45)];
      return { back, front: filled(smooth(fringe, true), hc) };
    }
    case 'spiky': {
      const outline = [...crown(startF, endF, (i) => (i % 2 ? 0.08 : 0.32), 14), ...hairline(startF, endF, h * 0.18)];
      return { back: '', front: filled(`M ${outline.map((p) => `${f(p[0])} ${f(p[1])}`).join(' L ')} Z`, hc) };
    }
    case 'mohawk': {
      const outline = [...crown(Math.PI * 1.25, Math.PI * 1.75, (i) => (i % 2 ? 0.3 : 0.5), 10), ...hairline(Math.PI * 1.25, Math.PI * 1.75, 6)];
      return { back: '', front: filled(`M ${outline.map((p) => `${f(p[0])} ${f(p[1])}`).join(' L ')} Z`, hc) };
    }
    case 'ponytail': {
      const outline = [...crown(startF, endF, () => 0.07), ...hairline(startF, endF, h * 0.2)];
      return { back: '', front: filled(smooth(outline, true), hc) + `<circle cx="${f(-a * 0.92 + ox)}" cy="${f(-h * 0.3)}" r="7" fill="${d.palette.accent}" stroke="${LINE}" stroke-width="${LW}"/>` };
    }
    case 'tentacles': {
      const back = [0, 1, 2].map((i) => filled(smooth([[-a * 0.3 + i * a * 0.3, -h * 0.85], [-a * 0.5 + i * a * 0.35, -h * 1.35], [-a * 0.7 + i * a * 0.4, -h * 1.6], [-a * 0.55 + i * a * 0.4, -h * 1.3], [-a * 0.15 + i * a * 0.3, -h * 0.9]], true), hc)).join('');
      return { back, front: '' };
    }
  }
}

function hat(d: RigDesign, b: RigBuild, view: View): string {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const c = d.palette.accent;
  const dark = shade(c, 0.7);
  const fwd = view === 'front' ? 0 : view === 'q' ? 1 : 1.4;
  switch (d.outfit.hat) {
    case 'cap':
      return filled(smooth([[-a * 1.02, -h * 0.38], [-a * 0.9, -h * 0.95], [0, -h * 1.12], [a * 0.92, -h * 0.9], [a * 1.02, -h * 0.4]], true), c) +
        filled(`M ${f(a * (0.2 + fwd * 0.3))} ${f(-h * 0.42)} Q ${f(a * (0.9 + fwd * 0.6))} ${f(-h * 0.5)} ${f(a * (1.0 + fwd * 0.65))} ${f(-h * 0.3)} Q ${f(a * 0.6)} ${f(-h * 0.28)} ${f(-a * (0.6 - fwd * 0.4))} ${f(-h * 0.36)} Z`, dark) +
        `<circle cx="${f(-fwd * a * 0.1)}" cy="${f(-h * 1.1)}" r="3.5" fill="${dark}" stroke="${LINE}" stroke-width="1.6"/>`;
    case 'tophat':
      return filled(`M ${f(-a * 1.15)} ${f(-h * 0.82)} Q 0 ${f(-h * 0.92)} ${f(a * 1.15)} ${f(-h * 0.82)} L ${f(a * 1.1)} ${f(-h * 0.72)} Q 0 ${f(-h * 0.8)} ${f(-a * 1.1)} ${f(-h * 0.72)} Z`, '#24212b') +
        filled(`M ${f(-a * 0.68)} ${f(-h * 0.84)} L ${f(-a * 0.72)} ${f(-h * 1.95)} Q 0 ${f(-h * 2.05)} ${f(a * 0.72)} ${f(-h * 1.95)} L ${f(a * 0.68)} ${f(-h * 0.84)} Z`, '#2c2934') +
        fillOnly(`M ${f(-a * 0.69)} ${f(-h * 1.0)} L ${f(a * 0.69)} ${f(-h * 1.0)} L ${f(a * 0.7)} ${f(-h * 1.16)} L ${f(-a * 0.7)} ${f(-h * 1.16)} Z`, c);
    case 'beanie':
      return filled(smooth([[-a * 1.04, -h * 0.35], [-a * 0.95, -h * 0.9], [0, -h * 1.15], [a * 0.95, -h * 0.9], [a * 1.04, -h * 0.35]], true), c) +
        filled(`M ${f(-a * 1.06)} ${f(-h * 0.48)} L ${f(a * 1.06)} ${f(-h * 0.48)} L ${f(a * 1.07)} ${f(-h * 0.28)} L ${f(-a * 1.07)} ${f(-h * 0.28)} Z`, dark) +
        [-0.6, -0.3, 0, 0.3, 0.6].map((k) => line(`M ${f(a * k)} ${f(-h * 0.47)} l 0 ${f(h * 0.18)}`, 1.4)).join('');
    case 'helmet':
      return `<ellipse cx="0" cy="${f(-h * 0.05)}" rx="${f(a * 1.32)}" ry="${f(h * 1.28)}" fill="#bfe9ff" fill-opacity="0.22" stroke="${LINE}" stroke-width="${LW}"/>` +
        line(q(-a * 0.6, -h * 0.95, -a * 0.2, -h * 1.15, a * 0.25, -h * 1.1), 3, '#fff');
    case 'halo':
      return `<ellipse cx="0" cy="${f(-h * 1.3)}" rx="${f(a * 0.7)}" ry="${f(h * 0.13)}" fill="none" stroke="${LINE}" stroke-width="7"/><ellipse cx="0" cy="${f(-h * 1.3)}" rx="${f(a * 0.7)}" ry="${f(h * 0.13)}" fill="none" stroke="#ffd60a" stroke-width="3.5"/>`;
    case 'antennae':
      return [-1, 1].map((s) => line(q(a * 0.25 * s + fwd * 6, -h * 0.9, a * 0.4 * s, -h * 1.4, a * 0.55 * s + fwd * 8, -h * 1.6), 2.4) + `<circle cx="${f(a * 0.55 * s + fwd * 8)}" cy="${f(-h * 1.6)}" r="6" fill="${c}" stroke="${LINE}" stroke-width="${LW}"/>`).join('');
    case 'visor':
      return filled(`M ${f(-a * 0.95 + fwd * 10)} ${f(-h * 0.3)} Q ${f(a * 0.2)} ${f(-h * 0.45)} ${f(a * (1.05 + fwd * 0.15))} ${f(-h * 0.3)} L ${f(a * (1.0 + fwd * 0.12))} ${f(-h * 0.02)} Q ${f(a * 0.2)} ${f(-h * 0.12)} ${f(-a * 0.9 + fwd * 10)} ${f(-h * 0.02)} Z`, '#55d6ff') +
        line(q(-a * 0.5 + fwd * 10, -h * 0.25, 0, -h * 0.33, a * 0.4, -h * 0.26), 2, '#ffffffaa');
    default:
      return '';
  }
}

function facialHair(d: RigDesign, b: RigBuild, view: View): string {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const hc = d.palette.hair;
  const mx = view === 'front' ? 0 : view === 'q' ? a * 0.42 : a * 0.66;
  const sx = view === 'front' ? 1 : view === 'q' ? 0.8 : 0.55;
  switch (d.head.facial) {
    case 'mustache':
      return `<g transform="translate(${f(mx)} ${f(h * 0.36)}) scale(${f(sx)} 1)">${filled(`M -22 4 Q -14 -8 0 -3 Q 14 -8 22 4 Q 12 2 6 6 Q 0 3 -6 6 Q -12 2 -22 4 Z`, hc)}</g>`;
    case 'beard': {
      const jaw: Pt[] = view === 'front'
        ? [[-a * 0.9, h * 0.15], [-a * 0.75, h * 0.7], [0, h * 1.12], [a * 0.75, h * 0.7], [a * 0.9, h * 0.15], [a * 0.45, h * 0.62], [0, h * 0.78], [-a * 0.45, h * 0.62]]
        : [[-a * 0.25, h * 0.2], [-a * 0.1, h * 0.75], [a * 0.5, h * 1.12], [a * (view === 'q' ? 0.95 : 1.05), h * 0.75], [a * (view === 'q' ? 0.7 : 0.85), h * 0.62], [a * 0.3, h * 0.6]];
      return filled(smooth(jaw, true), hc);
    }
    case 'stubble': {
      // TV shorthand: a flat darker jaw shape, not stipple
      const jx = view === 'front' ? 0 : view === 'q' ? a * 0.3 : a * 0.45;
      const jw = view === 'front' ? a * 0.82 : a * 0.62;
      return `<path d="M ${f(jx - jw)} ${f(h * 0.55)} Q ${f(jx - jw * 0.9)} ${f(h * 0.95)} ${f(jx)} ${f(h * 0.97)} Q ${f(jx + jw * 0.9)} ${f(h * 0.95)} ${f(jx + jw)} ${f(h * 0.55)} Q ${f(jx)} ${f(h * 0.78)} ${f(jx - jw)} ${f(h * 0.55)} Z" fill="${shade(d.palette.skin, 0.92)}"/>`;
    }
    default:
      return '';
  }
}

function headParts(d: RigDesign, b: RigBuild, parts: Record<string, string>) {
  const a = b.headW / 2;
  const h = b.headH / 2;
  const sk = d.palette.skin;
  for (const v of VIEWS) {
    const hair = hairShapes(d, b, v);
    const s = skull(d, b, v);
    const ears = v === 'front' ? ear(d, b, -a * 0.96, h * 0.02, false) + ear(d, b, a * 0.96, h * 0.02, true) : ear(d, b, v === 'q' ? -a * 0.52 : -a * 0.2, h * 0.04, false);
    // cheek / jaw shadow on the side away from the light
    // soft crescent of shadow down the side of the face away from the light
    const shadow = fillOnly(smooth([[-a * 0.98, -h * 0.2], [-a * 0.96, h * 0.3], [-a * 0.7, h * 0.78], [-a * 0.4, h * 0.95], [-a * 0.62, h * 0.6], [-a * 0.84, h * 0.2], [-a * 0.88, -h * 0.15]], true), shade(sk, 0.88));
    const cheek = '';
    parts[`head.${v}.back`] = hair.back;
    parts[`head.${v}.ear`] = ears;
    // the head is the show's main silhouette: it gets the heavy outer line
    parts[`head.${v}.skull`] = filled(smooth(s, true), sk, LW * 1.45) + shadow + cheek;
    parts[`head.${v}.nose`] = nose(d, b, v);
    parts[`head.${v}.hair`] = hair.front + facialHair(d, b, v);
    parts[`head.${v}.hat`] = hat(d, b, v);
  }
}

// ---------------------------------------------------------------- mouths

function mouthParts(d: RigDesign, b: RigBuild, parts: Record<string, string>) {
  const M = b.headW * 0.2;
  const lip = shade(d.palette.skin, 0.72);
  const inside = '#4a1f27';
  const tongue = '#d86a78';
  const teeth = '#fbf8f0';
  const draw: Record<MouthShape, string> = {
    rest: line(`M ${-M} 0 Q 0 3 ${M} 0`, LW * 0.9) + line(`M ${-M - 2} -2 q 1 2 2 3`, LW * 0.6) + line(`M ${M + 2} -2 q -1 2 -2 3`, LW * 0.6),
    smile: line(`M ${-M * 1.1} -4 Q 0 ${M * 0.55} ${M * 1.1} -4`, LW) + line(`M ${-M * 1.2} -9 q -3 4 1 8`, LW * 0.6) + line(`M ${M * 1.2} -9 q 3 4 -1 8`, LW * 0.6),
    frown: line(`M ${-M} 4 Q 0 ${-M * 0.35} ${M} 4`, LW) + line(`M ${-M * 0.5} ${M * 0.45} Q 0 ${M * 0.55} ${M * 0.5} ${M * 0.45}`, LW * 0.5, lip),
    smirk: line(`M ${-M * 0.9} 1 Q ${M * 0.2} 3 ${M * 1.05} -5`, LW) + line(`M ${M * 1.05} -9 q 3 3 0 7`, LW * 0.6),
    grimace:
      filled(`M ${-M * 1.15} -5 Q 0 -8 ${M * 1.15} -5 L ${M * 1.05} 7 Q 0 10 ${-M * 1.05} 7 Z`, teeth) +
      line(`M ${-M * 1.1} 1 Q 0 2 ${M * 1.1} 1`, 1.4) + [-0.66, -0.33, 0, 0.33, 0.66].map((k) => line(`M ${f(M * k)} -6 L ${f(M * k)} 8`, 1.2)).join(''),
    shout:
      filled(`M ${-M * 1.0} -6 Q 0 -10 ${M * 1.0} -6 Q ${M * 0.9} ${M * 1.5} 0 ${M * 1.6} Q ${-M * 0.9} ${M * 1.5} ${-M * 1.0} -6 Z`, inside) +
      fillOnly(`M ${-M * 0.86} -4.5 Q 0 -8.5 ${M * 0.86} -4.5 L ${M * 0.78} 1 Q 0 -2 ${-M * 0.78} 1 Z`, teeth) +
      fillOnly(`M ${-M * 0.6} ${M * 1.3} Q 0 ${M * 0.7} ${M * 0.6} ${M * 1.3} Q 0 ${M * 1.6} ${-M * 0.6} ${M * 1.3} Z`, tongue),
    A:
      filled(`M ${-M * 0.85} -3 Q 0 -7 ${M * 0.85} -3 Q ${M * 0.7} ${M * 0.9} 0 ${M} Q ${-M * 0.7} ${M * 0.9} ${-M * 0.85} -3 Z`, inside) +
      fillOnly(`M ${-M * 0.7} -2.5 Q 0 -6 ${M * 0.7} -2.5 L ${M * 0.62} 1 Q 0 -1.5 ${-M * 0.62} 1 Z`, teeth) +
      fillOnly(`M ${-M * 0.45} ${M * 0.8} Q 0 ${M * 0.45} ${M * 0.45} ${M * 0.8} Q 0 ${M * 0.98} ${-M * 0.45} ${M * 0.8} Z`, tongue),
    E:
      filled(`M ${-M * 1.1} -3 Q 0 -6 ${M * 1.1} -3 Q ${M * 0.9} ${M * 0.45} 0 ${M * 0.5} Q ${-M * 0.9} ${M * 0.45} ${-M * 1.1} -3 Z`, inside) +
      fillOnly(`M ${-M * 0.95} -2.5 Q 0 -5.5 ${M * 0.95} -2.5 L ${M * 0.85} 1.5 Q 0 -0.5 ${-M * 0.85} 1.5 Z`, teeth),
    O: filled(`M 0 ${-M * 0.45} C ${M * 0.6} ${-M * 0.45} ${M * 0.6} ${M * 0.75} 0 ${M * 0.75} C ${-M * 0.6} ${M * 0.75} ${-M * 0.6} ${-M * 0.45} 0 ${-M * 0.45} Z`, inside) +
      fillOnly(`M ${-M * 0.25} ${M * 0.55} Q 0 ${M * 0.35} ${M * 0.25} ${M * 0.55} Q 0 ${M * 0.68} ${-M * 0.25} ${M * 0.55} Z`, tongue),
    F: line(`M ${-M * 0.9} 3 Q 0 7 ${M * 0.9} 3`, LW) + filled(`M ${-M * 0.55} -2 L ${M * 0.55} -2 L ${M * 0.5} 4 L ${-M * 0.5} 4 Z`, teeth) + line(`M 0 -2 L 0 4`, 1),
    M: line(`M ${-M * 0.95} 0 Q 0 -2 ${M * 0.95} 0`, LW * 1.1) + line(`M ${-M * 0.5} 4 Q 0 6 ${M * 0.5} 4`, LW * 0.6, lip),
  };
  for (const m of MOUTHS) {
    parts[`mouth.front.${m}`] = draw[m];
    // three-quarter: far half compressed toward the cheek; profile: only the near half shows
    parts[`mouth.q.${m}`] = `<g transform="translate(-2 0) scale(0.8 1) skewY(-3)">${draw[m]}</g>`;
    parts[`mouth.side.${m}`] = `<g transform="scale(0.5 1)"><clipPath id="ms-${d.id}-${m}"><rect x="${-M * 0.3}" y="-40" width="80" height="80"/></clipPath><g clip-path="url(#ms-${d.id}-${m})">${draw[m]}</g></g>`;
  }
}

// ---------------------------------------------------------------- hands

interface Finger {
  /** base x along the knuckle line, base y */
  bx: number;
  by: number;
  len: number;
  /** base angle (fan), curl of segment 1 and 2, all degrees (+ = curl toward +x / palm) */
  fan: number;
  c1: number;
  c2: number;
}

const HAND_SHAPES: Record<HandPose, { fingers: [number, number, number][]; thumb: [number, number]; spread: number }> = {
  // TV hands: three fingers and a thumb, chunky and simple
  relaxed: { fingers: [[18, 22, 8], [26, 30, 0], [34, 36, -8]], thumb: [28, 18], spread: 1 },
  fist: { fingers: [[95, 105, 5], [95, 108, 0], [92, 105, -5]], thumb: [70, 40], spread: 0.6 },
  point: { fingers: [[-2, 0, 6], [96, 108, 0], [92, 105, -5]], thumb: [55, 30], spread: 0.7 },
  grab: { fingers: [[62, 55, 7], [64, 58, 0], [60, 55, -8]], thumb: [38, 25], spread: 0.9 },
  open: { fingers: [[4, 4, 12], [2, 2, 0], [4, 6, -13]], thumb: [-28, 6], spread: 1.3 },
  flat: { fingers: [[0, 0, 5], [0, 0, 0], [0, 2, -5]], thumb: [-12, 0], spread: 1.05 },
  spread: { fingers: [[8, 10, 16], [6, 8, 0], [8, 10, -16]], thumb: [-34, 4], spread: 1.15 },
};

function handPart(d: RigDesign, b: RigBuild, pose: HandPose, view: 'back' | 'palm', far: boolean): string {
  const k = 0.95 * Math.sqrt(b.limb);
  const sk = far ? shade(d.palette.skin, 0.9) : d.palette.skin;
  const fw = 7.2 * k; // finger width (chunky: three fingers)
  const palmW = 21 * k;
  const palmL = 19 * k;
  const shape = HAND_SHAPES[pose];
  const mir = view === 'palm' ? -1 : 1; // thumb side flips when we see the palm
  // index finger next to the thumb (+x on the back of the hand), pinky on the far side
  const fingers: Finger[] = shape.fingers.map(([c1, c2, fan], i) => ({
    bx: (palmW / 2 - fw * 0.7 - i * ((palmW - fw * 1.4) / 2)) * mir,
    by: palmL,
    len: [22, 23, 20][i] * k,
    fan: fan * shape.spread * mir,
    c1,
    c2,
  }));
  // seen from the back or the palm, a curled finger foreshortens (it folds toward or away from us)
  const segs = (fg: Finger): string => {
    const a = (fg.fan * Math.PI) / 180;
    const r1 = Math.cos((Math.min(100, fg.c1) * Math.PI) / 180);
    const r2 = Math.cos((Math.min(170, fg.c1 + fg.c2) * Math.PI) / 180);
    const l1 = fg.len * 0.55 * Math.max(0.22, r1);
    const l2 = fg.len * 0.45 * r2;
    const j = { x: fg.bx + Math.sin(a) * l1, y: fg.by + Math.cos(a) * l1 };
    // fully curled: the tip folds back up under the knuckle, so the second segment points back
    const e = { x: j.x + Math.sin(a) * l2, y: j.y + Math.cos(a) * Math.max(-fg.len * 0.2, l2) };
    return `M ${f(fg.bx)} ${f(fg.by - 4)} L ${f(j.x)} ${f(j.y)}${Math.abs(l2) > 1.5 ? ` L ${f(e.x)} ${f(e.y)}` : ''}`;
  };
  const fpaths = fingers.map(segs);
  // thumb from the side of the palm: thumb[0] swings it across the palm, thumb[1] curls the tip
  const tb = { x: (palmW / 2 - 2) * mir, y: palmL * 0.3 };
  const t1 = ((mir * (38 - shape.thumb[0] * 0.75)) * Math.PI) / 180;
  const tj = { x: tb.x + Math.sin(t1) * 11 * k, y: tb.y + Math.cos(t1) * 11 * k };
  const t2 = t1 - (mir * shape.thumb[1] * 0.9 * Math.PI) / 180;
  const te = { x: tj.x + Math.sin(t2) * 9 * k, y: tj.y + Math.cos(t2) * 9 * k };
  const thumb = `M ${f(tb.x)} ${f(tb.y)} L ${f(tj.x)} ${f(tj.y)} L ${f(te.x)} ${f(te.y)}`;
  const palm = smooth([[-palmW / 2 + 1, -2], [palmW / 2 - 1, -2], [palmW / 2 + 1, palmL * 0.6], [palmW / 2 - 2, palmL + 2], [-palmW / 2 + 2, palmL + 2], [-palmW / 2 - 1, palmL * 0.6]], true, 0.8);
  const tube = (dd: string, w: number, c: string) => `<path d="${dd}" fill="none" stroke="${c}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const fingerInk = (dd: string, w: number) => tube(dd, w + LW * 1.6, LINE) + tube(dd, w, sk);
  // palm first, then fingers far-to-near, each with its own outline so the gaps between them read
  const order = mir > 0 ? [2, 1, 0] : [0, 1, 2];
  const curled = (i: number) => Math.abs(shape.fingers[i][0]) > 50;
  let out = `<path d="${palm}" fill="${sk}" stroke="${LINE}" stroke-width="${LW}" stroke-linejoin="round"/>`;
  // curled fingers sit in front of the palm, straight ones behind its edge
  out = order.filter((i) => !curled(i)).map((i) => fingerInk(fpaths[i], fw)).join('') + out + order.filter(curled).map((i) => fingerInk(fpaths[i], fw * 1.05)).join('');
  out += fingerInk(thumb, fw * 1.15);
  // details: knuckles and nails on the back, creases on the palm
  if (view === 'palm') out += line(`M ${f(-palmW * 0.3)} ${f(palmL * 0.6)} Q 0 ${f(palmL * 0.78)} ${f(palmW * 0.32)} ${f(palmL * 0.55)}`, 0.9);
  return out;
}

// ---------------------------------------------------------------- body

function torsoPart(d: RigDesign, b: RigBuild, view: View): string {
  const T = b.torso;
  const S = b.shoulderW / 2;
  const Wst = b.waistW / 2;
  const top = d.palette.top;
  const trim = d.palette.trim;
  const dark = shade(top, 0.74);
  const belly = b.belly;
  const sx = view === 'front' ? 1 : view === 'q' ? 0.74 : 0.6;
  const cx = view === 'front' ? 0 : view === 'q' ? S * 0.3 : S * 0.1;
  const fwdBelly = view === 'front' ? 0 : belly * 16;
  const robe = d.outfit.top === 'robe';
  const hem = robe ? 4 : 8;
  // outline: shoulders → chest → (belly) → waist/hem
  const pts: Pt[] = [
    [-S * sx * 0.92, -T + 6],
    [-S * sx * 0.55, -T - 2],
    [S * sx * 0.55 + cx * 0.4, -T - 2],
    [S * sx * 0.95 + cx * 0.3, -T + 8],
    [S * sx * 0.98 + cx * 0.3 + fwdBelly * 0.3, -T * 0.55],
    [Wst * sx + cx + fwdBelly, -T * 0.25],
    [Wst * sx * 0.98 + cx + fwdBelly * 0.4, hem],
    [-Wst * sx * 0.98 + cx * 0.6, hem],
    [-Wst * sx - (view === 'side' ? 4 : 0), -T * 0.3],
    [-S * sx * 0.98, -T * 0.6],
  ];
  let out = basePart(smooth(pts, true, 0.85), top);
  // shadow on the back side
  out += fillOnly(smooth([[-S * sx * 0.85, -T + 10], [-S * sx * 0.55, -T + 12], [-Wst * sx * 0.55, -T * 0.25], [-Wst * sx * 0.7, hem - 2], [-Wst * sx * 0.95, hem - 2], [-Wst * sx * 0.98, -T * 0.3], [-S * sx * 0.95, -T * 0.6]], true), dark);
  const mid = cx + (view === 'front' ? 0 : S * 0.05);
  switch (d.outfit.top) {
    case 'jacket':
      out += filled(`M ${f(mid - 9)} ${f(-T - 1)} L ${f(mid)} ${f(-T * 0.45)} L ${f(mid + 9)} ${f(-T - 1)} Z`, trim) +
        line(`M ${f(mid - 10)} ${f(-T)} L ${f(mid - 2)} ${f(-T * 0.5)} L ${f(mid - 2)} ${f(hem)}`, LW * 0.9) +
        line(`M ${f(mid + 10)} ${f(-T)} L ${f(mid + 3)} ${f(-T * 0.55)}`, LW * 0.9) +
        [0.35, 0.15].map((k) => `<circle cx="${f(mid + 4)}" cy="${f(-T * k)}" r="2.2" fill="${shade(top, 0.6)}" stroke="${LINE}" stroke-width="1"/>`).join('') +
        line(`M ${f(mid + 10)} ${f(-T * 0.28)} l ${f(14 * sx)} 0`, LW * 0.7);
      break;
    case 'polo':
      out += filled(`M ${f(mid - 12)} ${f(-T - 2)} L ${f(mid - 2)} ${f(-T + 10)} L ${f(mid - 14)} ${f(-T + 8)} Z`, trim) + filled(`M ${f(mid + 12)} ${f(-T - 2)} L ${f(mid + 2)} ${f(-T + 10)} L ${f(mid + 14)} ${f(-T + 8)} Z`, trim) +
        line(`M ${f(mid)} ${f(-T + 4)} L ${f(mid)} ${f(-T * 0.62)}`, LW * 0.7) + [0.82, 0.7].map((k) => `<circle cx="${f(mid + 2.5)}" cy="${f(-T * k)}" r="1.6" fill="${LINE}"/>`).join('') +
        filled(`M ${f(mid + 8)} ${f(-T * 0.72)} l ${f(16 * sx)} 0 l 0 9 l ${f(-16 * sx)} 0 Z`, '#f4efe6', 1.4);
      break;
    case 'sweater':
      out += filled(`M ${f(mid - 13)} ${f(-T - 1)} Q ${f(mid)} ${f(-T + 9)} ${f(mid + 13)} ${f(-T - 1)} Q ${f(mid)} ${f(-T + 3)} ${f(mid - 13)} ${f(-T - 1)} Z`, trim) +
        filled(`M ${f(-Wst * sx * 0.98 + cx * 0.6)} ${f(hem - 9)} L ${f(Wst * sx * 0.98 + cx + fwdBelly * 0.4)} ${f(hem - 9)} L ${f(Wst * sx * 0.98 + cx + fwdBelly * 0.4)} ${f(hem)} L ${f(-Wst * sx * 0.98 + cx * 0.6)} ${f(hem)} Z`, trim, 1.6) +
        [-0.6, -0.2, 0.2, 0.6].map((k) => line(`M ${f(cx + Wst * sx * k)} ${f(hem - 8)} l 0 7`, 1)).join('');
      break;
    case 'jumpsuit':
      out += line(`M ${f(mid)} ${f(-T + 4)} L ${f(mid)} ${f(hem)}`, LW * 0.8) + `<rect x="${f(mid - 2)}" y="${f(-T + 10)}" width="4" height="7" rx="1" fill="#ccc" stroke="${LINE}" stroke-width="1"/>` +
        filled(`M ${f(mid + 7)} ${f(-T * 0.78)} l ${f(17 * sx)} 0 l 0 13 l ${f(-17 * sx)} 0 Z`, trim, 1.6) +
        filled(`M ${f(-Wst * sx * 0.98 + cx * 0.6)} ${f(-6)} L ${f(Wst * sx + cx + fwdBelly * 0.5)} ${f(-6)} L ${f(Wst * sx + cx + fwdBelly * 0.5)} 2 L ${f(-Wst * sx * 0.98 + cx * 0.6)} 2 Z`, shade(top, 0.55), 1.6);
      break;
    case 'robe':
      out += line(`M ${f(mid - 10)} ${f(-T)} Q ${f(mid + 4)} ${f(-T * 0.5)} ${f(mid + 14)} ${f(hem)}`, LW * 0.9) + filled(`M ${f(mid - 12)} ${f(-T)} Q ${f(mid)} ${f(-T + 12)} ${f(mid + 12)} ${f(-T)}`, trim, 1.6);
      break;
    default: // tee
      out += line(`M ${f(mid - 12)} ${f(-T - 1)} Q ${f(mid)} ${f(-T + 9)} ${f(mid + 12)} ${f(-T - 1)}`, LW) + line(`M ${f(mid - 4)} ${f(-T * 0.45)} q 6 4 12 0`, 0.9, dark);
  }
  if (belly > 0.3 && view !== 'front') out += line(`M ${f(Wst * sx + cx + fwdBelly - 10)} ${f(-T * 0.38)} q 6 8 2 18`, 0.9, dark);
  return out;
}

function pelvisPart(d: RigDesign, b: RigBuild, view: View): string {
  const W = b.hipW / 2;
  const sx = view === 'front' ? 1 : view === 'q' ? 0.85 : 0.65;
  const c = d.outfit.top === 'jumpsuit' ? d.palette.top : d.palette.bottom;
  let out = basePart(smooth([[-W * sx, -8], [W * sx, -8], [W * sx * 1.02, 10], [W * sx * 0.6, 22], [-W * sx * 0.6, 22], [-W * sx * 1.02, 10]], true, 0.7), c);
  if (d.outfit.top !== 'jumpsuit' && d.outfit.top !== 'robe') out += filled(`M ${f(-W * sx)} -8 L ${f(W * sx)} -8 L ${f(W * sx)} -1 L ${f(-W * sx)} -1 Z`, '#3b2d24', 1.6) + `<rect x="${f(W * sx * 0.25)}" y="-8.5" width="9" height="8" rx="1.5" fill="#d9b44a" stroke="${LINE}" stroke-width="1.2"/>`;
  if (d.outfit.top === 'robe') {
    // the robe skirt hangs from the hips over the thighs
    out += basePart(smooth([[-W * sx * 1.05, -10], [W * sx * 1.05, -10], [W * sx * 1.35, b.thigh * 0.95], [-W * sx * 1.4, b.thigh * 0.95]], true, 0.4), d.palette.top);
  }
  return out;
}

function limbParts(d: RigDesign, b: RigBuild, parts: Record<string, string>) {
  const k = b.limb;
  const sleeveLong = d.outfit.top !== 'tee' && d.outfit.top !== 'polo';
  for (const side of ['B', 'F'] as const) {
    const far = side === 'B';
    const sh = (c: string) => (far ? shade(c, 0.86) : c);
    // sleeves sit a touch lighter than the torso so arms read against the body (dark suits especially)
    const top = sh(mix2(d.palette.top, '#ffffff', 0.12));
    const skin = sh(d.palette.skin);
    // upper arm: short sleeve over skin, or a full sleeve
    const ua = b.upperArm;
    const w0 = 17 * k;
    const w1 = 11.5 * k;
    let upper = basePart(tubePath(ua, w0, w1, 1.5), sleeveLong ? top : skin) + coreShade(ua, w0, w1, sleeveLong ? top : skin);
    if (!sleeveLong) upper += basePart(`M ${f(-w0 / 2 - 2)} -6 L ${f(w0 / 2 + 2)} -6 L ${f(w0 / 2 + 1)} ${f(ua * 0.42)} Q 0 ${f(ua * 0.48)} ${f(-w0 / 2 - 1)} ${f(ua * 0.42)} Z`, top) + line(`M ${f(-w0 / 2 - 1)} ${f(ua * 0.42)} Q 0 ${f(ua * 0.48)} ${f(w0 / 2 + 1)} ${f(ua * 0.42)}`, LW * 0.7);
    else upper += line(`M ${f(-w1 / 2 + 2)} ${f(ua * 0.82)} q ${f(w1 * 0.4)} 4 ${f(w1 * 0.8)} -1`, 0.9);
    parts[`upperArm.${side}`] = upper;
    const fa = b.foreArm;
    let fore = basePart(tubePath(fa, 12 * k, 7.5 * k, 0.6), sleeveLong ? top : skin) + coreShade(fa, 12 * k, 7.5 * k, sleeveLong ? top : skin);
    if (sleeveLong) fore += filled(`M ${f(-5.5 * k)} ${f(fa * 0.86)} L ${f(5.5 * k)} ${f(fa * 0.86)} L ${f(5 * k)} ${f(fa + 2)} L ${f(-5 * k)} ${f(fa + 2)} Z`, sh(d.palette.trim), 1.6);
    parts[`foreArm.${side}`] = fore;
    for (const hp of HAND_POSES) for (const view of ['back', 'palm'] as const) parts[`hand.${side}.${hp}.${view}`] = handPart(d, b, hp, view, far);

    // legs: thigh + shin (pants or shorts), feet
    const pants = sh(d.outfit.top === 'jumpsuit' ? d.palette.top : d.palette.bottom);
    const th = b.thigh;
    parts[`thigh.${side}`] = basePart(tubePath(th, 23 * k, 15.5 * k, 1.5), pants) + coreShade(th, 23 * k, 15.5 * k, pants) + line(`M ${f(4 * k)} ${f(th * 0.85)} q 3 3 6 1`, 0.9);
    const sn = b.shin;
    const shorts = d.outfit.bottom === 'shorts' && d.outfit.top !== 'jumpsuit';
    let shin = basePart(tubePath(sn, 15.5 * k, 10 * k, 1), shorts ? skin : pants) + coreShade(sn, 15.5 * k, 10 * k, shorts ? skin : pants);
    if (shorts) shin += filled(`M ${f(-7 * k)} ${f(sn * 0.82)} L ${f(7 * k)} ${f(sn * 0.82)} L ${f(7 * k)} ${f(sn + 2)} L ${f(-7 * k)} ${f(sn + 2)} Z`, '#f4f1ea', 1.4);
    else shin += line(`M ${f(-8 * k)} ${f(sn - 4)} Q 0 ${f(sn + 1)} ${f(8 * k)} ${f(sn - 4)}`, 0.9);
    parts[`shin.${side}`] = shin;
    if (shorts) parts[`thigh.${side}`] = basePart(tubePath(th, 22 * k, 16 * k, 1.5), skin) + basePart(`M ${f(-15 * k)} -4 L ${f(15 * k)} -4 L ${f(13 * k)} ${f(th * 0.55)} Q 0 ${f(th * 0.6)} ${f(-13 * k)} ${f(th * 0.55)} Z`, pants);
    // shoes (origin at ankle, toe toward +x, sole on y = 14)
    const shoe = sh(d.palette.shoes);
    const L = 52 * Math.sqrt(k);
    const flat = (toeUp: number) =>
      filled(smooth([[-12, -6], [6, -8], [L * 0.6, 0], [L, 6 - toeUp * 0.3], [L * 0.98, 13 - toeUp], [-13, 13], [-15, 3]], true, 0.8), shoe) +
      filled(`M -15 11 L ${f(L * 0.98)} ${f(11 - toeUp)} L ${f(L)} ${f(15 - toeUp)} L -14 15 Z`, '#efe9dc', 1.6) +
      line(`M ${f(L * 0.55)} ${f(-1)} q 5 6 3 12`, 0.9) + [0, 1, 2].map((i) => line(`M ${f(4 + i * 6)} ${f(-6 + i)} l 4 4`, 1.1)).join('');
    parts[`foot.${side}.flat`] = flat(0);
    parts[`foot.${side}.toe`] = `<g transform="rotate(-24 ${f(L * 0.6)} 14)">${flat(0)}</g>`;
  }
  parts.neck = basePart(`M -6 2 L 6 2 L 5.5 ${f(-b.neck - 12)} L -5.5 ${f(-b.neck - 12)} Z`, d.palette.skin) + fillOnly(`M -8 1 L -2 1 L -2 ${f(-b.neck - 8)} L -7 ${f(-b.neck - 8)} Z`, shade(d.palette.skin, 0.84));
  for (const v of VIEWS) {
    parts[`torso.${v}`] = torsoPart(d, b, v);
    parts[`pelvis.${v}`] = pelvisPart(d, b, v);
  }
}

/** characters pop off the set: a bit more saturation, and very dark cloth lifted so fold lines still read */
function vivid(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const l = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
  [r, g, b] = [r, g, b].map((v) => l + (v - l) * 1.18);
  const lum = 0.3 * r + 0.59 * g + 0.11 * b;
  if (lum < 0.2) [r, g, b] = [r, g, b].map((v) => v + (0.2 - lum));
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export function drawRig(design: RigDesign): RigData {
  const pal = design.palette;
  const d: RigDesign = { ...design, palette: { ...pal, top: vivid(pal.top), bottom: vivid(pal.bottom), trim: vivid(pal.trim), shoes: vivid(pal.shoes), hair: vivid(pal.hair) } };
  const b = buildFor(d);
  const parts: Record<string, string> = {};
  headParts(d, b, parts);
  mouthParts(d, b, parts);
  limbParts(d, b, parts);
  return {
    design: d,
    build: b,
    colors: { skin: d.palette.skin, skinShade: shade(d.palette.skin, 0.86), hair: d.palette.hair, iris: d.palette.iris, lid: shade(d.palette.skin, 0.93) },
    face: faceGeometry(d, b),
    parts,
  };
}

// ---------------------------------------------------------------- from scene designs

/** Map a scene FigureDesign (what Gemini writes) onto a rig design, so any cast can be drawn rigged. */
export function rigDesignFrom(fd: FigureDesign, id = fd.name): RigDesign {
  const hairMap: Record<string, RigDesign['head']['hair']> = { none: 'tufts', curly: 'mop', spiky: 'spiky', bowl: 'bob', mohawk: 'mohawk', tentacles: 'tentacles' };
  const craniumMap: Record<string, RigDesign['head']['cranium']> = { round: 'round', oval: 'egg', bean: 'bean', square: 'square', pear: 'pear', triangle: 'egg', blob: 'round' };
  const topMap: Record<string, RigDesign['outfit']['top']> = { torso: 'jacket', pear: 'sweater', bean: 'polo', robe: 'robe' };
  const hatMap: Record<string, RigDesign['outfit']['hat']> = { none: 'none', antennae: 'antennae', tophat: 'tophat', halo: 'halo', visor: 'visor', backpack: 'none', beanie: 'beanie', cap: 'cap', helmet: 'helmet' };
  let h = 0;
  for (const ch of fd.name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const pick = <T,>(xs: T[], salt: number) => xs[Math.abs(h + salt * 7919) % xs.length];
  return {
    id: id.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: fd.name,
    palette: { skin: fd.palette.skin, hair: fd.palette.hair, top: fd.palette.outfit, trim: shade(fd.palette.outfit, 0.7), bottom: pick(['#3b4a66', '#4a4038', '#2f3a33', '#5a5f6b'], 1), shoes: pick(['#5b3a29', '#2a2a2e', '#7a2e2e', '#d8d2c4'], 2), iris: fd.palette.accent, accent: fd.palette.accent },
    build: fd.body.w > 1.15 ? 'stout' : fd.limbs.leg > 1.15 ? 'lanky' : fd.body.h < 0.85 ? 'short' : 'average',
    head: {
      cranium: craniumMap[fd.head.shape] ?? 'round',
      jaw: fd.head.shape === 'triangle' ? 'pointed' : fd.head.shape === 'square' ? 'square' : 'soft',
      nose: fd.nose === 'none' ? 'none' : fd.nose === 'button' ? 'button' : fd.nose === 'long' ? 'long' : 'snout',
      ears: fd.ears === 'none' ? 'normal' : fd.ears === 'round' ? 'big' : 'pointy',
      hair: hairMap[fd.hair] ?? 'tufts',
      facial: pick(['none', 'none', 'mustache', 'stubble', 'beard'] as const, 3),
      eyes: { count: fd.eyes.count, size: Math.min(1.3, fd.eyes.size) },
      bags: pick([true, false], 4),
      brows: fd.brows ? 'thick' : 'thin',
    },
    outfit: { top: topMap[fd.body.shape] ?? 'tee', bottom: 'pants', hat: hatMap[fd.accessory] ?? 'none' },
  };
}

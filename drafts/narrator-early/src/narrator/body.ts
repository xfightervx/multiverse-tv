/**
 * The narrator drawn as ONE continuous body instead of a puppet of rigid parts.
 * Every frame: each bone of the 3D vector skeleton becomes a tapered soft shape (2D signed distance field),
 * shapes are merged with a smooth minimum so shoulders melt into arms, the neck into the jaw, the beard into
 * the chin; the merged field is traced (marching squares) into one outline, inked once, heavy outside line,
 * thin lines only where materials meet (sweater/pants hem, sleeve cuff, beard edge). Clothing is not a separate
 * drawing: each pixel belongs to whichever body shape is nearest, so hems and sleeves follow the body.
 * Depth layers (far arm, far leg, body, near hand, near arm) are each one shape; the near arm's outline fades
 * out where it grows from the shoulder. One cel-shadow pass per layer, from the lamp.
 * Local space: origin = ground under the pelvis, +y down, facing +x (the house 45° hero angle).
 */
import { fk } from '../skeleton/project';
import { BONE_INDEX } from '../skeleton/topology';
const BI = (n: string) => BONE_INDEX.get(n)!;
import type { SkelPose, V3 } from '../skeleton/topology';
import type { Mouth } from '../skeleton/torig';

type Mat = 'sweater' | 'pants' | 'skin' | 'hair' | 'shoe' | 'eye' | 'sock';
interface Prim { d: (x: number, y: number) => number; m: Mat }
type P2 = { x: number; y: number };

export interface BodyStyle {
  colors: Record<Mat, string>;
  ink: string;
  /** light direction in local space (unit vector pointing TOWARD the light) */
  light: P2;
}

export const NARRATOR_STYLE: BodyStyle = {
  colors: { sweater: '#5d7299', pants: '#5a4a3e', skin: '#dcbfa3', hair: '#d6cfc3', shoe: '#7a3434', eye: '#fbfaf5', sock: '#b9ad98' },
  ink: '#1a1414',
  light: { x: -0.85, y: -0.52 },
};

const f = (n: number) => n.toFixed(1);
function shade(hex: string, k: number) {
  const p = parseInt(hex.slice(1), 16);
  return `#${[16, 8, 0].map((s) => Math.round(((p >> s) & 255) * k).toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------- SDF primitives

/** tapered capsule between a (radius ra) and b (radius rb) — iq's "uneven capsule" */
function cone(a: P2, b: P2, ra: number, rb: number) {
  const bax = b.x - a.x, bay = b.y - a.y;
  const l2 = bax * bax + bay * bay;
  if (l2 < 1e-6) return (x: number, y: number) => Math.hypot(x - a.x, y - a.y) - Math.max(ra, rb);
  const rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x: number, y: number) => {
    const pax = x - a.x, pay = y - a.y;
    const yy = pax * bax + pay * bay, z = yy - l2;
    const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy;
    const x2 = qx * qx + qy * qy, y2 = yy * yy * l2, z2 = z * z * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  };
}
/** ellipse centred at c with radii along the unit axis u (rx) and its normal (ry); approximate distance */
function ellipse(c: P2, u: P2, rx: number, ry: number) {
  return (x: number, y: number) => {
    const dx = x - c.x, dy = y - c.y;
    const a = (dx * u.x + dy * u.y) / rx, b = (-dx * u.y + dy * u.x) / ry;
    return (Math.hypot(a, b) - 1) * Math.min(rx, ry);
  };
}
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// ---------------------------------------------------------------- contouring

interface Field { x0: number; y0: number; step: number; w: number; h: number; v: Float32Array }

function sample(prims: Prim[], box: { x0: number; y0: number; x1: number; y1: number }, step: number, k: number, only?: Mat): { total: Field; mats: Map<Mat, Field> } {
  const w = Math.ceil((box.x1 - box.x0) / step) + 3, h = Math.ceil((box.y1 - box.y0) / step) + 3;
  const x0 = box.x0 - step, y0 = box.y0 - step;
  const mk = () => ({ x0, y0, step, w, h, v: new Float32Array(w * h) });
  const total = mk();
  const mats = new Map<Mat, Field>();
  const used = [...new Set(prims.map((p) => p.m))];
  for (const m of used) mats.set(m, mk());
  const md = new Map<Mat, number>();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + i * step, y = y0 + j * step;
    let t = 1e9;
    for (const m of used) md.set(m, 1e9);
    for (const p of prims) {
      const d = p.d(x, y);
      t = smin(t, d, k);
      // inside a material, merge softly too (so a material region is one smooth shape)
      md.set(p.m, smin(md.get(p.m)!, d, k * 0.6));
    }
    const idx = j * w + i;
    // border cells always outside so every contour closes
    const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1;
    total.v[idx] = edge ? 1 : t;
    for (const m of used) {
      let other = 1e9;
      for (const o of used) if (o !== m) other = Math.min(other, md.get(o)!);
      // region of m: inside the whole body AND nearer to m than to any other material
      mats.get(m)!.v[idx] = edge ? 1 : Math.max(t, (md.get(m)! - other) * 0.5);
    }
  }
  if (only) for (const m of [...mats.keys()]) if (m !== only) mats.delete(m);
  return { total, mats };
}

/** marching squares → closed loops → smooth SVG path (quadratic curves through edge midpoints) */
function contour(F: Field): string {
  const { w, h, v, step, x0, y0 } = F;
  const val = (i: number, j: number) => v[j * w + i];
  // edge ids: horizontal edge from (i,j) → 2*(j*w+i); vertical edge from (i,j) → 2*(j*w+i)+1
  const pt = new Map<number, P2>();
  const lerp = (a: number, b: number) => a / (a - b);
  const hEdge = (i: number, j: number) => { const id = 2 * (j * w + i); if (!pt.has(id)) pt.set(id, { x: x0 + (i + lerp(val(i, j), val(i + 1, j))) * step, y: y0 + j * step }); return id; };
  const vEdge = (i: number, j: number) => { const id = 2 * (j * w + i) + 1; if (!pt.has(id)) pt.set(id, { x: x0 + i * step, y: y0 + (j + lerp(val(i, j), val(i, j + 1))) * step }); return id; };
  const next = new Map<number, number>();
  const link = (a: number, b: number) => next.set(a, b);
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const a = val(i, j) < 0 ? 1 : 0, b = val(i + 1, j) < 0 ? 2 : 0, c = val(i + 1, j + 1) < 0 ? 4 : 0, d = val(i, j + 1) < 0 ? 8 : 0;
    const cs = a | b | c | d;
    if (cs === 0 || cs === 15) continue;
    const T = () => hEdge(i, j), R = () => vEdge(i + 1, j), B = () => hEdge(i, j + 1), L = () => vEdge(i, j);
    // segments oriented so the inside is on the left; each edge id is entered once and left once
    switch (cs) {
      case 1: link(L(), T()); break;
      case 2: link(T(), R()); break;
      case 3: link(L(), R()); break;
      case 4: link(R(), B()); break;
      case 6: link(T(), B()); break;
      case 7: link(L(), B()); break;
      case 8: link(B(), L()); break;
      case 9: link(B(), T()); break;
      case 11: link(B(), R()); break;
      case 12: link(R(), L()); break;
      case 13: link(R(), T()); break;
      case 14: link(T(), L()); break;
      case 5: { const ctr = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 < 0; if (ctr) { link(L(), B()); link(R(), T()); } else { link(L(), T()); link(R(), B()); } break; }
      case 10: { const ctr = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 < 0; if (ctr) { link(T(), L()); link(B(), R()); } else { link(T(), R()); link(B(), L()); } break; }
    }
  }
  let d = '';
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: P2[] = [];
    let e: number | undefined = start;
    while (e !== undefined && !seen.has(e)) { seen.add(e); loop.push(pt.get(e)!); e = next.get(e); }
    if (loop.length < 4) continue;
    // drop every other point on long loops (they're dense), then curves through midpoints
    const pts = loop.length > 40 ? loop.filter((_, k) => k % 2 === 0) : loop;
    const m = (p: P2, q: P2) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const s = m(pts[pts.length - 1], pts[0]);
    d += `M${f(s.x)} ${f(s.y)}`;
    for (let k = 0; k < pts.length; k++) { const q = m(pts[k], pts[(k + 1) % pts.length]); d += `Q${f(pts[k].x)} ${f(pts[k].y)} ${f(q.x)} ${f(q.y)}`; }
    d += 'Z';
  }
  return d;
}

// ---------------------------------------------------------------- the figure

/**
 * 3D → this drawing's plane: orthographic, the body turned 50° toward the camera (40° off camera) (so the narrator addresses
 * the viewer); the head keeps the house 3/4 drawing and looks at the camera with its eyes.
 */
const VIEW = (40 * Math.PI) / 180;
const SV = Math.sin(VIEW), CV = Math.cos(VIEW);
/** head scale relative to the skeleton's head bone */
const HEAD = 1.2;
const to2 = (p: V3): P2 => ({ x: -p[2] * SV - p[0] * CV, y: p[1] });

export interface BodyFrame {
  svg: string;
  /** seat height (ground → bottom of the pelvis), local units */
  seat: number;
}

export function drawNarratorBody(pose: SkelPose, mouth: Mouth | undefined, uid: string, opts: { book?: boolean; breath?: number; prev?: SkelPose; gesture?: number } = {}, st: BodyStyle = NARRATOR_STYLE): BodyFrame {
  const J3 = fk(pose).joints;
  const raw = Object.fromEntries(Object.entries(J3).map(([k, v]) => [k, to2(v)])) as Record<string, P2>;
  // cartoon hand proportions: a big palm (knuckles pushed out from the wrist) with short, chunky fingers
  // (long fingers on a small palm read as a paddle)
  for (const s of ['L', 'R']) {
    const w3 = J3[`wrist.${s}`];
    const w2 = raw[`wrist.${s}`];
    // animator's cheat: a palm-down hand seen from the side is edge-on (fingers stack into a strip), so the
    // hand's sideways spread is also shown as up-down spread, turning its broad side toward the camera
    const off = (a: V3, b: V3, k: number) => {
      const v: V3 = [(a[0] - b[0]) * k, (a[1] - b[1]) * k, (a[2] - b[2]) * k];
      const p = to2(v);
      return { x: p.x, y: p.y + v[0] * (s === 'L' ? -0.75 : 0.75) };
    };
    for (const fg of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const kn3 = J3[`${fg}1.${s}`];
      const kn = off(kn3, w3, fg === 'thumb' ? 1.5 : 1.75);
      raw[`${fg}1.${s}`] = { x: w2.x + kn.x, y: w2.y + kn.y };
      for (const seg of ['2', '3', 'tip']) {
        const d = off(J3[`${fg}${seg}.${s}`], kn3, fg === 'thumb' ? 1.25 : 1.15);
        raw[`${fg}${seg}.${s}`] = { x: w2.x + kn.x + d.x, y: w2.y + kn.y + d.y };
      }
    }
  }
  // ground under the pelvis: the lowest foot point; origin x at the pelvis
  const ground = Math.max(...['heel.L', 'heel.R', 'toe.L', 'toe.R', 'ball.L', 'ball.R'].map((k) => raw[k].y)) + 6;
  const ox = raw.pelvis.x;
  const J: Record<string, P2> = {};
  for (const [k, v] of Object.entries(raw)) J[k] = { x: v.x - ox, y: v.y - ground };
  const mid = (a: P2, b: P2, t = 0.5): P2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const sub = (a: P2, b: P2): P2 => ({ x: a.x - b.x, y: a.y - b.y });
  const unit = (v: P2): P2 => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };

  // head frame: u = up the head bone, fw = facing direction (perpendicular, toward +x)
  const u = unit(sub(J.headTop, J.neckTop));
  const fw = { x: -u.y, y: u.x };
  // the house style carries a big head: everything in head space is scaled by HEAD
  const H = (a: number, b: number): P2 => ({ x: J.neckTop.x + (u.x * b + fw.x * a) * HEAD, y: J.neckTop.y + (u.y * b + fw.y * a) * HEAD });

  // ---- layers (back to front)
  const foreArmOnly = (s: 'L' | 'R'): Prim[] => [{ d: cone(J[`elbow.${s}`], mid(J[`elbow.${s}`], J[`wrist.${s}`], 0.92), 12, 11.5), m: 'sweater' }];
  const arm = (s: 'L' | 'R', ball = true): Prim[] => [
    ...(ball ? [{ d: (x: number, y: number) => Math.hypot(x - J[`shoulder.${s}`].x, y - J[`shoulder.${s}`].y) - 17, m: 'sweater' as Mat }] : []),
    { d: cone(J[`shoulder.${s}`], J[`elbow.${s}`], 15, 12), m: 'sweater' },
    { d: cone(J[`elbow.${s}`], mid(J[`elbow.${s}`], J[`wrist.${s}`], 0.92), 12, 11.5), m: 'sweater' },
  ];
  // ---- hands: authored cartoon poses (resting curl, open gesture, holding the book) in the hand's own frame,
  // blended by how open the captured/procedural hand is; drawn with the same soft-shape method as the body.
  // (Captured finger data is too noisy at this size and reads as a pile of sausages.)
  const openness = (s: 'L' | 'R') => {
    if (opts.book && s === 'L') return Math.max(0, Math.min(1, ((opts.gesture ?? 0) - 0.3) / 0.5));
    const fo = pose.dirs[BI(`foreArm.${s}`)], mf = pose.dirs[BI(`middle3.${s}`)];
    const c = fo[0] * mf[0] + fo[1] * mf[1] + fo[2] * mf[2];
    // only a clearly straightened hand opens (resting hands stay curled)
    // measured: resting ≈ 0.935, open gesture ≈ 0.998
    return Math.max(0, Math.min(1, (c - 0.955) / 0.04));
  };
  const handFrame = (s: 'L' | 'R', pose2: 'free' | 'hold') => {
    const w = J[`wrist.${s}`], e = J[`elbow.${s}`];
    const op = pose2 === 'hold' ? 0 : openness(s);
    let a = Math.atan2(w.y - e.y, w.x - e.x);
    // relaxed wrists droop toward gravity; open hands lift a little; a holding hand lies along the book
    // (its forearm points up, which would stand the thumb on end)
    if (pose2 === 'hold') a = -0.3;
    else a += (0.32 - op * 0.45) * (Math.cos(a) >= 0 ? 1 : -1);
    // book mode: the open gesture turns the hand outward and up (palm toward the listener), not drooping
    if (opts.book && s === 'L' && pose2 === 'free') {
      const g = Math.max(0, Math.min(1, ((opts.gesture ?? 0) - 0.25) / 0.5));
      const want = -Math.PI + 0.55;
      let d = want - a;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      a += d * g;
    }
    const ux = Math.cos(a), uy = Math.sin(a);
    // thumb side: toward the top of the hand on screen
    const flip = ux >= 0 ? 1 : -1;
    const HS = 0.8; // hand ≈ 75% of face height
    const at = (x: number, y: number): P2 => ({ x: w.x + (ux * x - uy * y * flip) * HS, y: w.y + (uy * x + ux * y * flip) * HS });
    return { at, op };
  };
  type HP = { fingers: [number, number][][]; thumb: [number, number][]; palm: [number, number, number] };
  const RELAX: HP = { palm: [14, 1, 12], thumb: [[6, -8], [15, -13], [22, -12]], fingers: [[[24, -7], [32, -4], [35, 3]], [[25, 0], [33, 4], [34, 11]], [[23, 7], [30, 10], [30, 16]]] };
  const OPEN: HP = { palm: [14, 0, 12], thumb: [[5, -9], [14, -16], [22, -20]], fingers: [[[25, -9], [35, -15], [42, -19]], [[26, -1], [38, -2], [46, -2]], [[24, 7], [34, 12], [40, 16]]] };
  const HOLD: HP = { palm: [13, 0, 12], thumb: [[6, -9], [16, -12], [25, -12]], fingers: [[[22, -6], [29, -12], [29, -19]], [[23, 1], [31, -4], [32, -11]], [[21, 8], [28, 4], [29, -2]]] };
  const lerpHP = (a: HP, b: HP, t: number): HP => ({
    palm: a.palm.map((v, k) => v + (b.palm[k] - v) * t) as [number, number, number],
    thumb: a.thumb.map(([x, y], k) => [x + (b.thumb[k][0] - x) * t, y + (b.thumb[k][1] - y) * t]),
    fingers: a.fingers.map((fg, i) => fg.map(([x, y], k) => [x + (b.fingers[i][k][0] - x) * t, y + (b.fingers[i][k][1] - y) * t])),
  });
  const handShape = (s: 'L' | 'R', pose2: 'free' | 'hold') => {
    const { at, op } = handFrame(s, pose2);
    return { at, hp: pose2 === 'hold' ? HOLD : lerpHP(RELAX, OPEN, op) };
  };
  const hand = (s: 'L' | 'R', pose2: 'free' | 'hold' = 'free'): Prim[] => {
    const { at, hp } = handShape(s, pose2);
    const w = J[`wrist.${s}`];
    const out: Prim[] = [
      { d: cone(mid(J[`elbow.${s}`], w, 0.82), at(4, 0), 7.5, 8.5), m: 'skin' },
      { d: (x: number, y: number) => { const c = at(hp.palm[0], hp.palm[1]); return Math.hypot(x - c.x, y - c.y) - hp.palm[2] * 0.8; }, m: 'skin' },
      { d: cone(at(6, 0), at(22, -4), 8, 6.4), m: 'skin' }, { d: cone(at(6, 2), at(21, 6), 8, 6), m: 'skin' },
    ];
    hp.fingers.forEach((fg, i) => {
      const r = (i === 2 ? [5.4, 5, 4.6] : [6, 5.6, 5.2]).map((v) => v * 0.92);
      out.push({ d: cone(at(...fg[0]), at(...fg[1]), r[0], r[1]), m: 'skin' }, { d: cone(at(...fg[1]), at(...fg[2]), r[1], r[2]), m: 'skin' });
    });
    return out;
  };
  /** the thumb is its own shape over the palm, so the hand breaks into thumb + fingers */
  const thumb = (s: 'L' | 'R', pose2: 'free' | 'hold' = 'free'): Prim[] => {
    const { at, hp } = handShape(s, pose2);
    const t = hp.thumb;
    return [{ d: cone(at(...t[0]), at(...t[1]), 5.2, 4.5), m: 'skin' }, { d: cone(at(...t[1]), at(...t[2]), 4.5, 4), m: 'skin' }];
  };
  const handLines = (s: 'L' | 'R', pose2: 'free' | 'hold' = 'free') => {
    const { at, hp } = handShape(s, pose2);
    const c = shade(st.colors.skin, 0.5);
    let o = '';
    for (let i = 0; i < hp.fingers.length - 1; i++) {
      const a = hp.fingers[i], b = hp.fingers[i + 1];
      const p0 = at((a[0][0] + b[0][0]) / 2 + 3, (a[0][1] + b[0][1]) / 2), p1 = at((a[1][0] + b[1][0]) / 2, (a[1][1] + b[1][1]) / 2), p2 = at((a[2][0] + b[2][0]) / 2 - 1, (a[2][1] + b[2][1]) / 2);
      o += `<path d="M${f(p0.x)} ${f(p0.y)} Q ${f(p1.x)} ${f(p1.y)} ${f(p2.x)} ${f(p2.y)}" stroke="${c}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
    }
    const k0 = at(18, -6), k1 = at(21, 0), k2 = at(18, 6);
    o += `<path d="M${f(k0.x)} ${f(k0.y)} Q ${f(k1.x)} ${f(k1.y)} ${f(k2.x)} ${f(k2.y)}" stroke="${c}" stroke-width="1.2" fill="none" stroke-linecap="round" opacity="0.7"/>`;
    return o;
  };
  const handBox = (s: 'L' | 'R') => { const w = J[`wrist.${s}`]; return [{ x: w.x - 50, y: w.y - 50 }, { x: w.x + 50, y: w.y + 50 }]; };
  const leg = (s: 'L' | 'R'): Prim[] => [
    { d: cone(J[`hip.${s}`], J[`knee.${s}`], 21, 17), m: 'pants' },
    { d: (x: number, y: number) => Math.hypot(x - J[`knee.${s}`].x - 2, y - J[`knee.${s}`].y + 2) - 16.5, m: 'pants' },
    { d: cone(J[`knee.${s}`], mid(J[`knee.${s}`], J[`ankle.${s}`], 0.8), 16, 12), m: 'pants' },
    // sock band between the trouser hem and the slipper
    { d: cone(mid(J[`knee.${s}`], J[`ankle.${s}`], 0.8), J[`ankle.${s}`], 10, 9), m: 'sock' },
    // slippers: a soft wedge from heel to toe
    { d: cone(J[`heel.${s}`], J[`ball.${s}`], 10, 10), m: 'shoe' },
    { d: cone(J[`ball.${s}`], J[`toe.${s}`], 10, 8), m: 'shoe' },
    { d: cone(J[`ankle.${s}`], J[`ball.${s}`], 9, 10), m: 'shoe' },
  ];
  const br = 1 + 0.015 * (opts.breath ?? 0.5);
  const torso: Prim[] = [
    // soft pear: narrow chest, fuller belly, hips; the chest swells ~1.5% with each breath
    { d: cone(J.spineUp, J.chest, 31 * br, 28 * br), m: 'sweater' },
    { d: cone(J.spineMid, J.spineUp, 36 * br, 32 * br), m: 'sweater' },
    { d: (x, y) => Math.hypot(x - (J.spineMid.x + 6), y - (J.spineMid.y + 10)) - 35, m: 'sweater' },
    { d: cone(J.pelvis, mid(J.pelvis, J.spineMid, 0.35), 32, 33), m: 'pants' },
    { d: cone(J[`hip.L`], J[`hip.R`], 24, 24), m: 'pants' },
    // shoulders: one soft yoke between them, so the far shoulder melts into the chest
    { d: cone(J['shoulder.L'], J['shoulder.R'], 18, 17), m: 'sweater' },
    // a real neck, its base hidden by a knitted collar band
    { d: cone(J.chest, J.neckTop, 12, 11), m: 'skin' },
    { d: cone(mid(J.chest, J.neckTop, -0.2), mid(J.chest, J.neckTop, 0.3), 19, 17), m: 'sweater' },
  ];
  // beard follow-through: it trails the head's motion a little (previous frame's head direction)
  let lagA = 0;
  if (opts.prev) {
    const hp = fk(opts.prev).joints;
    const pu = unit({ x: (hp.headTop[2] - hp.neckTop[2]) * -SV - (hp.headTop[0] - hp.neckTop[0]) * CV, y: hp.headTop[1] - hp.neckTop[1] });
    lagA = Math.max(-3, Math.min(3, (pu.x - u.x) * 60));
  }
  const B = (a: number, b: number) => H(a + lagA * (1 - b / 30), b);
  const head: Prim[] = [
    { d: ellipse(H(-2, 60), u, 35 * HEAD, 43 * HEAD), m: 'skin' }, // cranium: 20% lower than before
    { d: ellipse(H(5, 42), u, 30 * HEAD, 40 * HEAD), m: 'skin' },   // cheeks / jaw: full, so the skull doesn't pinch
    { d: ellipse(H(-20, 48), u, 12 * HEAD, 9 * HEAD), m: 'skin' },  // ear
    { d: (x, y) => { const c = H(38, 41); return Math.hypot(x - c.x, y - c.y) - 8 * HEAD; }, m: 'skin' }, // nose bulb
    // beard: its own silhouette hanging off the jaw, scalloped tufts along the bottom, overlapping the chest
    { d: ellipse(B(12, 28), u, 22 * HEAD, 36 * HEAD), m: 'hair' },
    { d: ellipse(B(22, 14), u, 15 * HEAD, 17 * HEAD), m: 'hair' },
    ...[[-8, 10, 9], [3, 4, 10], [14, 1, 10], [25, 2, 9], [33, 9, 7]].map(([a, b, r]) => ({ d: ellipse(B(a, b), u, r * HEAD, r * 0.85 * HEAD), m: 'hair' as Mat })),
    // grey tufts behind the ear

    // merged eyes, tall ovals; near eye toward the middle of the face, far eye bulging past the front edge
    { d: ellipse(H(17, 58), u, 18 * HEAD, 12 * HEAD), m: 'eye' },
    { d: ellipse(H(37, 59), u, 15 * HEAD, 9.5 * HEAD), m: 'eye' },
  ];

  // bounding box of everything (local units), with margin
  const all = Object.values(J);
  const box = (pts: P2[], m: number) => ({ x0: Math.min(...pts.map((p) => p.x)) - m, y0: Math.min(...pts.map((p) => p.y)) - m, x1: Math.max(...pts.map((p) => p.x)) + m, y1: Math.max(...pts.map((p) => p.y)) + m });
  const layer = (prims: Prim[], pts: P2[], k: number, step: number, opts: { far?: boolean; fadeAt?: P2; cast?: boolean; rimAbove?: number; noRim?: boolean; band?: number } = {}) => {
    const { total, mats } = sample(prims, box(pts, 40), step, k);
    const outline = contour(total);
    const id = `${uid}-${Math.random().toString(36).slice(2, 7)}`;
    const dim = opts.far ? 0.74 : 1;
    let fills = '';
    for (const [m, F] of mats) {
      const c = shade(st.colors[m], dim);
      fills += `<path d="${contour(F)}" fill="${c}" stroke="${shade(c, 0.5)}" stroke-width="1.7" stroke-linejoin="round"/>`;
    }
    // one cel shadow for the whole layer: the shape minus itself shifted toward the lamp
    const sh = opts.band ?? (step <= 1 ? 2.5 : 7);
    const shadow = `<mask id="m${id}"><path d="${outline}" fill="#fff"/><path d="${outline}" fill="#000" transform="translate(${f(st.light.x * sh)} ${f(st.light.y * sh)})"/></mask><path d="${outline}" fill="#2b2a6e" opacity="0.3" mask="url(#m${id})"/>`;
    // ink once around the outside; the near arm's line fades out where it grows from the shoulder
    const fade = opts.fadeAt ? `<radialGradient id="g${id}" cx="${f(opts.fadeAt.x)}" cy="${f(opts.fadeAt.y)}" r="34" gradientUnits="userSpaceOnUse"><stop offset="0.45" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient><mask id="f${id}"><rect x="-400" y="-700" width="900" height="900" fill="url(#g${id})"/></mask>` : '';
    const fm = opts.fadeAt ? ` mask="url(#f${id})"` : '';
    // line weight: a thin even line everywhere, plus a heavier crescent on the side away from the lamp
    // (the silhouette shifted away from the light, behind the fills)
    const ink = `<path d="${outline}" fill="none" stroke="${st.ink}" stroke-width="3.4" stroke-linejoin="round"${fm}/>`;
    // warm rim light on the lamp side: the shape minus itself shifted away from the light
    const rimClip = `<rect x="-600" y="-900" width="1200" height="${f(opts.rimAbove !== undefined ? 900 + opts.rimAbove : 1800)}" fill="#fff"/>`;
    const rim = opts.far || opts.noRim ? '' : `<mask id="r${id}"><path d="${outline}" fill="#fff"/><path d="${outline}" fill="#000" transform="translate(${f(-st.light.x * 2)} ${f(-st.light.y * 2)})"/></mask><clipPath id="rc${id}">${rimClip}</clipPath><path d="${outline}" fill="#ffc98a" opacity="0.38" mask="url(#r${id})" clip-path="url(#rc${id})"/>`;
    // a soft shadow this layer casts onto what's behind it (near arm/hand onto the body)
    return { svg: fade + fills + shadow + rim + ink, outline, mats };
  };
  const pts = (names: string[]) => names.map((n) => J[n]);
  const armPts = (s: string) => pts([`shoulder.${s}`, `elbow.${s}`, `wrist.${s}`]);
  const handPts = (s: 'L' | 'R') => handBox(s);
  const legPts = (s: string) => pts([`hip.${s}`, `knee.${s}`, `ankle.${s}`, `heel.${s}`, `toe.${s}`]);

  // contact shadow where the seat takes the weight: under the buttocks and along the thighs
  let svg = `<ellipse cx="${f(J.pelvis.x + 22)}" cy="${f(J.pelvis.y + 26)}" rx="62" ry="8" fill="#120a10" opacity="0.4"/>`;
  const farArmBehind = !opts.book;
  svg += layer(leg('R'), legPts('R'), 5, 2, { far: true }).svg;
  // book mode: the far upper arm sits behind the torso (a second shoulder bump in front read as two humps)
  if (opts.book) svg += layer(arm('R', false), armPts('R'), 10, 2, { far: true }).svg;
  if (farArmBehind) svg += layer(hand('R'), handPts('R'), 1.2, 1, { far: true }).svg + layer(thumb('R'), handPts('R'), 1, 1, { far: true }).svg + layer(arm('R'), armPts('R'), 10, 2, { far: true }).svg + sleeveCreases(J, 'R', st);
  const body = layer([...torso, ...head], all, 9, 1.7, { rimAbove: J.spineMid.y });
  svg += body.svg;
  svg += clothingDetails(J, uid, body.outline, st);
  svg += features(J, H, u, fw, pose, mouth, st);
  // near leg in front of the belly: the lap line shows, the knee keeps a corner
  svg += layer(leg('L'), legPts('L'), 5, 1.8, { fadeAt: J['hip.L'], noRim: true }).svg + legCreases(J, st);
  if (opts.book) {
    // Book and hands are ONE unit, built in the book's own frame: the spread is gripped at both edges, palms
    // behind the cover peeking out with knuckles wrapped round, thumbs lying on the pages in front. The far
    // hand's wrist IS the far grip (the book hangs from it); the near arm reaches the near grip, and only when
    // the near hand leaves for a gesture does it become a free hand.
    const th = ((-14 + 0) * Math.PI) / 180, ct = Math.cos(th), sn = Math.sin(th);
    const rot = (x: number, y: number): P2 => ({ x: x * ct - y * sn, y: x * sn + y * ct });
    const wr = J['wrist.R'];
    const fgr = rot(40, -12);
    const o = { x: wr.x - fgr.x, y: wr.y - fgr.y - (opts.breath ?? 0.5) * 1.6 };
    const B = (x: number, y: number): P2 => { const r = rot(x, y); return { x: o.x + r.x, y: o.y + r.y }; };
    const bu = unit(rot(0, -1));
    const nearGrip = B(-44, -10);
    // the near hand is placed here, in the drawing, relative to the grip: resting exactly on it, or rising up and
    // out beside the book with the palm up; the arm is solved in 2D from the shoulder so the forearm meets it
    const g = Math.max(0, Math.min(1, opts.gesture ?? 0));
    const lift = g;
    const target = { x: nearGrip.x - 24 * g, y: nearGrip.y - 50 * g };
    {
      const S = J['shoulder.L'];
      // the arm's projected (foreshortened) lengths, so a reach toward the camera doesn't fold into a chicken wing
      const l1 = Math.max(40, Math.hypot(J['elbow.L'].x - S.x, J['elbow.L'].y - S.y)) * 1.04;
      const l2 = Math.max(36, Math.hypot(J['wrist.L'].x - J['elbow.L'].x, J['wrist.L'].y - J['elbow.L'].y)) * 1.04;
      const dx = target.x - S.x, dy = target.y - S.y;
      const d = Math.min(Math.hypot(dx, dy), (l1 + l2) * 0.99);
      const a0 = Math.atan2(dy, dx);
      const a1 = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
      // of the two elbow solutions, take the one that hangs lower, without crossing in front of the chest
      // (an outward rule gave a chicken-wing elbow at rest and a raised one in gestures)
      const cand = [a0 + a1, a0 - a1].map((a) => ({ x: S.x + Math.cos(a) * l1, y: S.y + Math.sin(a) * l1 }));
      const score = (p: P2) => p.y - Math.max(0, p.x - S.x - 6) * 2.5;
      const el = cand.sort((p, q) => score(q) - score(p))[0];
      J['elbow.L'] = el;
      J['wrist.L'] = { x: el.x + ((target.x - el.x) / Math.hypot(target.x - el.x, target.y - el.y)) * Math.min(l2, Math.hypot(target.x - el.x, target.y - el.y)), y: el.y + ((target.y - el.y) / Math.hypot(target.x - el.x, target.y - el.y)) * Math.min(l2, Math.hypot(target.x - el.x, target.y - el.y)) };
    }
    const grip = (side: 1 | -1): Prim[] => {
      const ex = side * 40;
      return [
        { d: ellipse(B(ex + side * 2, -10), bu, 14, 10), m: 'skin' },
        ...[-19, -9, 1].map((y) => ({ d: ellipse(B(ex + side * 7, y), bu, 5.4, 5), m: 'skin' as Mat })),
      ];
    };
    const thumbOn = (side: 1 | -1): Prim[] => [
      { d: cone(B(side * 41, -6), B(side * 30, -12), 5, 4.5), m: 'skin' },
      { d: cone(B(side * 30, -12), B(side * 23, -14), 4.5, 4.1), m: 'skin' },
    ];
    const gripBox = (side: 1 | -1) => [B(side * 40 - 30, -40), B(side * 40 + 30, 20)];
    svg += layer(foreArmOnly('R'), armPts('R'), 10, 2, { fadeAt: J['elbow.R'] }).svg;
    svg += layer(grip(1), gripBox(1), 2, 1, { band: 2.5 }).svg;
    const nearArm = layer(arm('L'), armPts('L'), 10, 2, { fadeAt: J['shoulder.L'] }).svg + sleeveCreases(J, 'L', st);
    // a clean hand-off (a crossfade showed a ghost hand): gripping below 35% lift, a free hand above it
    const gripping = lift < 0.35;
    if (gripping) svg += layer(grip(-1), gripBox(-1), 2, 1, { band: 2.5 }).svg;
    if (lift < 0.5) svg += nearArm;
    svg += book(o, -14 + lift * 1.2, st);
    if (lift >= 0.5) svg += nearArm;
    svg += layer(thumbOn(1), gripBox(1), 1, 1, { band: 2 }).svg;
    if (gripping) svg += layer(thumbOn(-1), gripBox(-1), 1, 1, { band: 2 }).svg;
    else svg += layer(hand('L'), handPts('L'), 1.6, 1).svg + handLines('L') + layer(thumb('L'), handPts('L'), 1, 1).svg;
  } else {
    svg += layer(hand('L'), handPts('L'), 1.6, 1).svg + handLines('L') + layer(thumb('L'), handPts('L'), 1, 1).svg;
    svg += layer(arm('L'), armPts('L'), 10, 2, { fadeAt: J['shoulder.L'] }).svg + sleeveCreases(J, 'L', st);
  }
  return { svg, seat: -J.pelvis.y };
}

/** face details drawn over the merged head: lids, pupils, brows, mouth, nostril, ear line, beard strands */
function features(J: Record<string, P2>, H: (a: number, b: number) => P2, u: P2, fw: P2, pose: SkelPose, mouth: Mouth | undefined, st: BodyStyle): string {
  const fc = pose.face;
  // head-local group: x along facing, y = -up (so drawings read upright)
  const ang = (Math.atan2(fw.y, fw.x) * 180) / Math.PI;
  const g = (inner: string) => `<g transform="translate(${f(J.neckTop.x)} ${f(J.neckTop.y)}) rotate(${f(ang)}) scale(${HEAD})">${inner}</g>`;
  const ink = st.ink;
  const eye = (cx: number, cy: number, rx: number, ry: number, id: string) => {
    const lid = Math.max(0, Math.min(1, fc.lidTop));
    const top = cy - ry, lidY = top + 2 * ry * lid;
    const px = cx - rx * 0.12 + Math.max(-1, Math.min(1, fc.gazeX)) * rx * 0.3;
    const py = cy + 1 + Math.max(-1, Math.min(1, fc.gazeY)) * ry * 0.3;
    const low = Math.max(0, Math.min(1, fc.lidLow));
    return `<clipPath id="${id}"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></clipPath><g clip-path="url(#${id})">
      <ellipse cx="${f(px)}" cy="${f(py + 3)}" rx="${f(rx * 0.42)}" ry="${f(ry * 0.36)}" fill="${ink}"/><circle cx="${f(px + rx * 0.15)}" cy="${f(py)}" r="1.6" fill="#fff"/>
      <path d="M${cx - rx - 2} ${top - 2} L ${cx + rx + 2} ${top - 2} L ${cx + rx + 2} ${f(lidY + ry * 0.25)} Q ${cx} ${f(lidY - ry * 0.45)} ${cx - rx - 2} ${f(lidY + ry * 0.25)} Z" fill="${shade(st.colors.skin, 0.92)}"/>
      <rect x="${cx - rx - 2}" y="${f(cy + ry * (1 - low * 0.5))}" width="${rx * 2 + 4}" height="${ry}" fill="${st.colors.skin}"/></g>
      <clipPath id="${id}o"><path d="M${cx - rx - 4} ${f(lidY + ry * 0.25)} Q ${cx} ${f(lidY - ry * 0.45)} ${cx + rx + 4} ${f(lidY + ry * 0.25)} L ${cx + rx + 4} ${cy + ry * 2} L ${cx - rx - 4} ${cy + ry * 2} Z"/></clipPath>
      <clipPath id="${id}c"><path d="M${cx - rx - 4} ${top - 6} L ${cx + rx + 4} ${top - 6} L ${cx + rx + 4} ${f(lidY + ry * 0.25)} Q ${cx} ${f(lidY - ry * 0.45)} ${cx - rx - 4} ${f(lidY + ry * 0.25)} Z"/></clipPath>
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${shade(st.colors.skin, 0.55)}" stroke-width="1.5" clip-path="url(#${id}c)"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${ink}" stroke-width="2.2" clip-path="url(#${id}o)"/>
      <path d="M${cx - rx * 0.98} ${f(lidY + ry * 0.22)} Q ${cx} ${f(lidY - ry * 0.45)} ${cx + rx * 0.98} ${f(lidY + ry * 0.22)}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M${cx - rx * 0.7} ${f(cy + ry + 4)} Q ${cx} ${f(cy + ry + 7)} ${cx + rx * 0.6} ${f(cy + ry + 3)}" stroke="${shade(st.colors.skin, 0.62)}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
  };
  const uid = Math.random().toString(36).slice(2, 7);
  // eyes in head-local coords: (a, -b)
  let s = eye(17, -58, 12, 18, `e1${uid}`) + eye(37, -59, 9.5, 15, `e2${uid}`);
  // reading spectacles: the eye outlines are the lenses; a bridge between them, an arm back to the ear, a glint
  s += `<path d="M28 -60 q 0 -4 0 0" stroke="${ink}" stroke-width="2.4"/><path d="M5 -60 Q -4 -60 -14 -55" stroke="${ink}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  s += `<path d="M10 -70 q 3 -3 7 -3" stroke="#fff" stroke-width="2" opacity="0.7" fill="none" stroke-linecap="round"/>`;
  // brows: thick grey, raise with browUp, inner end lifts with browTilt (worry) or drops (stern)
  // brows rest 2 units low and rise at most 4 on stresses
  const by = -74 - Math.max(-0.4, Math.min(0.8, fc.browUp)) * 5;
  const tilt = fc.browTilt * 4;
  s += `<path d="M6 ${f(by + 3)} Q 16 ${f(by - 3 - tilt)} 28 ${f(by - tilt)}" stroke="${shade(st.colors.hair, 0.8)}" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M33 ${f(by - tilt)} Q 41 ${f(by - 4 - tilt * 0.5)} 48 ${f(by + 1)}" stroke="${shade(st.colors.hair, 0.8)}" stroke-width="4.4" fill="none" stroke-linecap="round"/>`;
  // nostril + ear crease
  s += `<ellipse cx="39" cy="-38" rx="9.5" ry="8.5" fill="${shade(st.colors.skin, 0.97)}" stroke="${ink}" stroke-width="2.2"/><ellipse cx="41.5" cy="-41" rx="3" ry="2" fill="#fff3e6" opacity="0.7"/>`;
  // forehead lines
  s += `<path d="M2 -88 q 14 -4 30 0 M6 -95 q 12 -3 24 0" stroke="${shade(st.colors.skin, 0.68)}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
  s += `<path d="M33 -36 q 3 3 7 1" stroke="${shade(st.colors.skin, 0.55)}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  // C-shaped ear with one interior line
  s += `<path d="M-14 -56 q -14 -2 -14 8 q 0 9 12 8" stroke="${shade(st.colors.skin, 0.5)}" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M-17 -52 q -5 2 -2 6" stroke="${shade(st.colors.skin, 0.55)}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
  // mouth, sitting in the beard: shapes from lip-sync
  const mx = 27, my = -26;
  const m = mouth;
  const vis = m?.viseme ?? -1;
  const lip = '#b0606a';
  if (m && m.open > 0.1 && vis !== 1) {
    // vowels: A open, E wide, O round, U small round; consonants (etc) a half-open with the upper teeth
    const shape = vis === 6 ? 'U' : vis === 5 || m.round > 0.62 ? 'O' : vis === 3 || m.width > 0.82 ? 'E' : vis === 2 ? 'F' : 'A';
    const rx = 1.4 * (shape === 'U' ? 3.6 : shape === 'O' ? 5 : shape === 'E' ? 9 : shape === 'F' ? 7 : 7.5);
    // sleep delivery: the jaw opens to at most 55% of a normal talker's
    const ry = 1.4 * (shape === 'U' ? 3.6 : shape === 'F' ? 3 : Math.min(7, 2.5 + m.open * 6) * 0.55 * (shape === 'E' ? 0.75 : 1));
    s += `<ellipse cx="${mx}" cy="${f(my + ry * 0.3)}" rx="${f(rx)}" ry="${f(ry)}" fill="#2a0f14" stroke="${ink}" stroke-width="2"/><path d="M${f(mx - rx * 0.7)} ${f(my + ry * 1.45)} Q ${mx} ${f(my + ry * 1.75)} ${f(mx + rx * 0.7)} ${f(my + ry * 1.45)}" stroke="${shade(st.colors.skin, 0.55)}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
    if (shape === 'F' || shape === 'E') s += `<rect x="${f(mx - rx * 0.6)}" y="${f(my + ry * 0.3 - ry)}" width="${f(rx * 1.2)}" height="${f(ry * 0.6)}" fill="#f4efe4"/>`;
  } else if (vis === 1 && m && m.open > 0.03) {
    // M/B/P: lips pressed, a little puffed
    s += `<path d="M${mx - 7} ${my} Q ${mx} ${f(my + 1.5)} ${mx + 7} ${my}" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M${mx - 4} ${my + 3} q 4 2 8 0" stroke="${lip}" stroke-width="1.6" fill="none"/>`;
  } else {
    // rest: the calm closed smile (the expression the whole performance is built on)
    const smile = fc.smile * 5 + 3;
    s += `<path d="M${mx - 10} ${my} Q ${mx} ${f(my + smile)} ${mx + 9} ${f(my - 1.2)}" stroke="${ink}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  }
  // moustache: lifts a little over the upper lip
  s += `<path d="M${mx - 15} ${my - 2} Q ${mx - 8} ${my - 10} ${mx} ${my - 7} Q ${mx + 8} ${my - 11} ${mx + 14} ${my - 3} Q ${mx + 6} ${my - 4} ${mx} ${my - 3} Q ${mx - 8} ${my - 4} ${mx - 15} ${my - 2} Z" fill="${shade(st.colors.hair, 0.92)}" stroke="${shade(st.colors.hair, 0.55)}" stroke-width="1.3" stroke-linejoin="round"/>`;
  // a few beard strands so it reads as hair, not a patch
  const strand = shade(st.colors.hair, 0.72);
  s += `<path d="M10 -14 q 2 6 0 10 M20 -8 q 1 6 -1 9 M30 -6 q 0 5 -2 8 M4 -26 q -2 6 0 10" stroke="${strand}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
  return g(s);
}

/**
 * Clothing that says "cardigan over a shirt": collar at the neck, the cardigan's front edge with buttons, a
 * hem band. All clipped
 * to the body outline so nothing pokes outside the silhouette.
 */
function clothingDetails(J: Record<string, P2>, uid: string, outline: string, st: BodyStyle): string {
  const unit = (v: P2): P2 => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
  const up = unit({ x: J.chest.x - J.pelvis.x, y: J.chest.y - J.pelvis.y });
  const fwd = { x: -up.y, y: up.x };
  const at = (along: number, front: number): P2 => ({ x: J.pelvis.x + up.x * along + fwd.x * front, y: J.pelvis.y + up.y * along + fwd.y * front });
  const line = shade(st.colors.sweater, 0.5);
  const len = Math.hypot(J.chest.x - J.pelvis.x, J.chest.y - J.pelvis.y);
  // cardigan front edge: from the collar down the front of the chest to the hem, bowing out over the belly
  const c0 = at(len + 2, 4), c1 = at(len * 0.55, 14), c2 = at(len * 0.12, 12);
  let s = `<path d="M${f(c0.x)} ${f(c0.y)} Q ${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)}" stroke="${line}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
  for (const t of [0.78, 0.55, 0.32]) {
    const p = at(len * t, 9 + Math.sin(t * Math.PI) * 5);
    s += `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="2.6" fill="${st.colors.hair}" stroke="${line}" stroke-width="1"/>`;
  }
  // ribbed hem band
  for (const [a0, a1] of [[0.12, 0.08], [0.2, 0.16]]) {
    const h0 = at(len * a0, -34), h1 = at(len * a1, 34);
    s += `<path d="M${f(h0.x)} ${f(h0.y)} L ${f(h1.x)} ${f(h1.y)}" stroke="${line}" stroke-width="1.4" fill="none"/>`;
  }
  // knit ribs on the waist band
  for (let k = -28; k <= 28; k += 7) { const r0 = at(len * 0.2 - 1, k), r1 = at(len * 0.1 + 1, k); s += `<path d="M${f(r0.x)} ${f(r0.y)} L ${f(r1.x)} ${f(r1.y)}" stroke="${line}" stroke-width="1" opacity="0.6"/>`; }
  return `<clipPath id="cl${uid}"><path d="${outline}"/></clipPath><g clip-path="url(#cl${uid})">${s}</g>`;
}

/** a crease behind the near knee and one across the lap */
function legCreases(J: Record<string, P2>, st: BodyStyle): string {
  const k = J['knee.L'], h = J['hip.L'], a = J['ankle.L'];
  const c = shade(st.colors.pants, 0.5);
  const kx = k.x - (k.x - h.x) * 0.12 + (a.x - k.x) * 0.12, ky = k.y - (k.y - h.y) * 0.12 + (a.y - k.y) * 0.12;
  const lx = h.x + (k.x - h.x) * 0.45, ly = h.y + (k.y - h.y) * 0.45;
  const hx = h.x + (k.x - h.x) * 0.15, hy = h.y + (k.y - h.y) * 0.15 - 6;
  return `<path d="M${f(kx - 2)} ${f(ky - 9)} q 9 3 3 15" stroke="${c}" stroke-width="1.7" fill="none" stroke-linecap="round"/><path d="M${f(hx)} ${f(hy)} Q ${f(lx)} ${f(ly - 6)} ${f(kx - 10)} ${f(ky - 8)}" stroke="${c}" stroke-width="1.5" fill="none" stroke-linecap="round" opacity="0.75"/>`;
}

/** creases on a sleeve (drawn with the arm layer) */
export function sleeveCreases(J: Record<string, P2>, s: 'L' | 'R', st: BodyStyle): string {
  const sh = J[`shoulder.${s}`], el = J[`elbow.${s}`], wr = J[`wrist.${s}`];
  const a = Math.atan2(sh.y - el.y, sh.x - el.x), b = Math.atan2(wr.y - el.y, wr.x - el.x);
  const mx = Math.cos(a) + Math.cos(b), my = Math.sin(a) + Math.sin(b);
  const l = Math.hypot(mx, my) || 1;
  const c = { x: el.x + (mx / l) * 6, y: el.y + (my / l) * 6 };
  const t = { x: -my / l, y: mx / l };
  return `<path d="M${f(c.x - t.x * 7)} ${f(c.y - t.y * 7)} Q ${f(c.x + (mx / l) * 4)} ${f(c.y + (my / l) * 4)} ${f(c.x + t.x * 7)} ${f(c.y + t.y * 7)}" stroke="${shade(st.colors.sweater, 0.5)}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
}

/** an open storybook held up by the far hand, the spread tilted ~35° toward the camera, cover edge visible */
function book(o: P2, angle: number, st: BodyStyle): string {
  const cover = '#6e2c34', page = '#fff4dc', pl = shade(page, 0.62);
  // spread seen from slightly below and to the side; the grips at x = ±40 hold its edges
  return `<g transform="translate(${f(o.x)} ${f(o.y)}) rotate(${f(angle)})">
    <path d="M-40 6 L 34 2 L 36 10 L -38 15 Z" fill="${cover}" stroke="${st.ink}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M-40 6 Q -38 -30 -36 -40 Q -14 -36 0 -30 L 0 8 Q -18 4 -40 6 Z" fill="${page}" stroke="${st.ink}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M0 8 L 0 -30 Q 14 -38 30 -36 Q 33 -20 34 2 Q 16 2 0 8 Z" fill="${shade(page, 0.9)}" stroke="${st.ink}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M0 -30 L 0 8" stroke="${shade(page, 0.45)}" stroke-width="1.6"/>
    ${[-26, -18, -10, -2, 6].map((y, i) => `<path d="M-32 ${y} Q -18 ${y + 2} -5 ${y + 4 + i * 0.3}" stroke="${pl}" stroke-width="1.1" fill="none"/>`).join('')}
    ${[-24, -16, -8, 0].map((y) => `<path d="M5 ${y + 3} Q 16 ${y} 28 ${y - 1}" stroke="${pl}" stroke-width="1.1" fill="none"/>`).join('')}
    <path d="M-36 -40 Q -14 -36 0 -30" stroke="${shade(page, 0.7)}" stroke-width="3" fill="none" opacity="0.5"/></g>`;
}

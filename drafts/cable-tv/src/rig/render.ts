/**
 * Places rig part drawings on the solved skeleton. Each part is pinned to a joint and rotates with its bone;
 * drawings are substituted by rotation (head view from turn, palm/back from the wrist angle, heel-up shoe
 * from the foot angle) and by state (hand pose, mouth shape). The face rig (lids, irises, brows) is the one
 * continuous deformer, because expressions need in-betweens that swapped drawings can't give.
 */
import { LINE, shade, type RigData, type View } from './artist';
import type { Performance } from './perform';
import type { RigJoints } from './skeleton';

const f = (n: number) => n.toFixed(2);
/**
 * One limb chain (e.g. thigh + shin): every part's silhouette is inked first as a single shape, then all the
 * fills go on top without outlines, so the joints read as one continuous body instead of bolted pieces.
 * Details (folds, hems, shading) stay. Separate chains still overlap with lines, which keeps depth readable.
 */
export const RIG_CSS = `<style>.rk-ink :not(.b):not(g){display:none}.rk-ink .b{fill:${LINE};stroke:${LINE};stroke-width:5.8px}.rk-fill .b{stroke:none}</style>`;
let CEL = '';
let DROP = '';
const lit = (inner: string) => (CEL && inner ? `<g filter="url(#${CEL})">${inner}</g>` : inner);
const cast = (inner: string) => (DROP && inner ? `<g filter="url(#${DROP})">${inner}</g>` : inner);
const chain = (inner: string) => `<g class="rk-ink">${inner}</g>${lit(`<g class="rk-fill">${inner}</g>`)}`;
const at = (x: number, y: number, rotDeg: number, inner: string) => (inner ? `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rotDeg)})">${inner}</g>` : '');

/** the 3/4 hero angle covers almost everything; front and profile are reserved for the extremes */
export const viewFor = (turn: number): View => (turn < 0.12 ? 'front' : turn < 0.9 ? 'q' : 'side');
const viewCenter: Record<View, number> = { front: 0, q: 0.5, side: 1 };

function eyes(r: RigData, v: View, p: Performance, shiftX: number, uid: string): string {
  const fv = r.face[v];
  const center = fv.mouth.x;
  const thick = r.design.head.brows === 'thick' ? 3.2 : r.design.head.brows === 'thin' ? 2.2 : 0;
  const browC = shade(r.colors.hair, 0.8);
  // one shared outline for the pair: ink both, then fill both whites, so touching eyes read as one shape
  const merged = fv.eyes.map((e) => `<ellipse cx="${f(e.x + shiftX)}" cy="${f(e.y)}" rx="${f(e.rx)}" ry="${f(e.ry)}" fill="${LINE}" stroke="${LINE}" stroke-width="4.2"/>`).join('') +
    fv.eyes.map((e) => `<ellipse cx="${f(e.x + shiftX)}" cy="${f(e.y)}" rx="${f(e.rx)}" ry="${f(e.ry)}" fill="#fbfaf6"/>`).join('');
  return merged + fv.eyes
    .map((e, i) => {
      const cx = e.x + shiftX;
      const cy = e.y;
      const { rx, ry } = e;
      const id = `${uid}-e${i}`;
      const gx = cx + Math.max(-1, Math.min(1, p.gazeX)) * rx * 0.42;
      const gy = cy + Math.max(-1, Math.min(1, p.gazeY)) * ry * 0.35;
      const lidY = cy - ry + Math.min(1, p.lidTop) * ry * 2;
      const lowY = cy + ry - p.lidLow * ry * 0.85;
      let out = `<clipPath id="${id}"><ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}"/></clipPath>
        <g clip-path="url(#${id})">
          <circle cx="${f(gx)}" cy="${f(gy)}" r="${f(ry * 0.14 * (0.6 + 0.4 * p.pupil))}" fill="${LINE}"/>
          <rect x="${f(cx - rx - 2)}" y="${f(cy - ry - 3)}" width="${f(rx * 2 + 4)}" height="${f(Math.max(0, lidY - (cy - ry - 3)))}" fill="${r.colors.lid}"/>
          <rect x="${f(cx - rx - 2)}" y="${f(lowY)}" width="${f(rx * 2 + 4)}" height="${f(ry * 2)}" fill="${r.colors.lid}"/>
        </g>`;
      // lid edge (thick ink), or a closed-eye curve
      if (p.lidTop > 0.88) out += `<path d="M ${f(cx - rx)} ${f(cy + ry * 0.1)} Q ${f(cx)} ${f(cy + ry * 0.55)} ${f(cx + rx)} ${f(cy + ry * 0.1)}" fill="none" stroke="${LINE}" stroke-width="2.4" stroke-linecap="round"/>`;
      else {
        const dy = Math.max(-1, Math.min(1, (lidY - cy) / ry));
        const hw = rx * Math.sqrt(Math.max(0, 1 - dy * dy)) + 1;
        if (p.lidTop > 0.06) out += `<path d="M ${f(cx - hw)} ${f(lidY + 0.5)} Q ${f(cx)} ${f(lidY - ry * 0.12)} ${f(cx + hw)} ${f(lidY + 0.5)}" fill="none" stroke="${LINE}" stroke-width="1.8" stroke-linecap="round"/>`;
        if (p.lidLow > 0.15) {
          const dl = Math.max(-1, Math.min(1, (lowY - cy) / ry));
          const lw = rx * Math.sqrt(Math.max(0, 1 - dl * dl));
          out += `<path d="M ${f(cx - lw)} ${f(lowY)} Q ${f(cx)} ${f(lowY + 2)} ${f(cx + lw)} ${f(lowY)}" fill="none" stroke="${LINE}" stroke-width="1.4" stroke-linecap="round"/>`;
        }
      }
      // crease above, bag below

      // brows: inner end toward the face centre
      if (thick > 0 && i < 2) {
        const inner = Math.sign(center - cx) || 1;
        const by = cy - ry * 1.55;
        const iy = by - p.browUp * 7 - p.browTilt * 6;
        const oy = by - p.browUp * 7 + p.browTilt * 2.5;
        const ix = cx + inner * rx * 0.95;
        const ox = cx - inner * rx * 1.05;
        out += `<path d="M ${f(ox)} ${f(oy)} Q ${f(cx)} ${f(Math.min(iy, oy) - 3.5)} ${f(ix)} ${f(iy)}" fill="none" stroke="${browC}" stroke-width="${f(thick)}" stroke-linecap="round"/>`;
      }
      return out;
    })
    .join('');
}

/**
 * The nose slides across the face continuously as the head turns (projection of a point on the head's
 * front, x = sin(turn)), and rotates in the picture plane around its root: it levers with the head's pitch
 * and swings a little on fast moves, which sells the turn far better than swapping drawings alone.
 */
function nose(r: RigData, v: View, p: Performance): string {
  const a = r.build.headW / 2;
  const h = r.build.headH / 2;
  const rootX = { front: 0, q: a * 0.5, side: a * 0.82 }[v];
  const rootY = v === 'front' ? h * 0.08 : v === 'q' ? h * 0.14 : -h * 0.04;
  const tr = Math.min(1, p.turn);
  const target = tr <= 0.5 ? (tr / 0.5) * a * 0.5 : a * 0.5 + ((tr - 0.5) / 0.5) * a * 0.32;
  const dx = target - rootX;
  return `<g transform="translate(${f(dx)} 0) rotate(${f(p.nose ?? 0)} ${f(rootX)} ${f(rootY)})">${r.parts[`head.${v}.nose`]}</g>`;
}

/** the hat lifts off the head and wobbles when weightless */
function hat(svg: string, p: Performance, h: number): string {
  const fl = p.float ?? 0;
  if (!svg || fl < 0.05) return svg;
  const lift = fl * (14 + Math.sin(p.breath * 6.28) * 6);
  return `<g transform="translate(0 ${f(-lift)}) rotate(${f(fl * 12 * Math.sin(p.lag * 0.2 + p.breath * 3))} 0 ${f(-h)})">${svg}</g>`;
}

export function drawHead(r: RigData, p: Performance, uid: string): string {
  const v = viewFor(p.turn);
  const a = r.build.headW / 2;
  const h = r.build.headH / 2;
  const shiftX = (p.turn - viewCenter[v]) * a * 0.45;
  const P = r.parts;
  const back = P[`head.${v}.back`] ? `<g transform="rotate(${f(p.lag)} 0 ${f(-h * 0.4)})">${P[`head.${v}.back`]}</g>` : '';
  const earFirst = v === 'front';
  const m = r.face[v].mouth;
  const mouth = `<g transform="translate(${f(m.x + shiftX)} ${f(m.y)})">${P[`mouth.${v}.${p.mouthShape}`] ?? ''}</g>`;
  const hairFront = P[`head.${v}.hair`] ? `<g transform="rotate(${f(p.lag * 0.25)} 0 ${f(-h)})">${P[`head.${v}.hair`]}</g>` : '';
  return back + (earFirst ? P[`head.${v}.ear`] : '') + P[`head.${v}.skull`] + (earFirst ? '' : P[`head.${v}.ear`]) +
    eyes(r, v, p, shiftX, uid) + nose(r, v, p) + mouth + hairFront + hat(P[`head.${v}.hat`], p, h);
}

/** One rigged figure in its local frame (the caller applies stage position, scale, facing and body rotation). */
export function drawRigFigure(r: RigData, p: Performance, j: RigJoints, uid: string, light?: { cel: string; drop: string }): string {
  CEL = light?.cel ?? '';
  DROP = light?.drop ?? '';
  const P = r.parts;
  const bodyView = viewFor(p.bodyTurn);
  const handPart = (side: 'B' | 'F') => {
    const ang = side === 'B' ? j.handAB : j.handAF;
    const palm = (side === 'B' ? p.palmB : p.palmF) || Math.cos((ang * Math.PI) / 180) < -0.3;
    const pose = side === 'B' ? p.handB : p.handF;
    const w = side === 'B' ? j.wristB : j.wristF;
    return lit(at(w.x, w.y, -ang, P[`hand.${side}.${pose}.${palm ? 'palm' : 'back'}`]));
  };
  const arm = (side: 'B' | 'F') => {
    const s = side === 'B' ? j.shoulderB : j.shoulderF;
    const e = side === 'B' ? j.elbowB : j.elbowF;
    const up = at(s.x, s.y, -(side === 'B' ? j.upperB : j.upperF), P[`upperArm.${side}`]);
    const fo = at(e.x, e.y, -(side === 'B' ? j.foreB : j.foreF), P[`foreArm.${side}`]);
    return side === 'B' ? handPart(side) + chain(fo + up) : cast(chain(up + fo) + handPart(side));
  };
  const leg = (side: 'B' | 'F') => {
    const ft = side === 'B' ? p.footB : p.footF;
    const ank = side === 'B' ? j.ankleB : j.ankleF;
    const peel = ft.a < -10 && ft.y > -9;
    const foot = lit(at(ank.x, ank.y, peel ? 0 : -ft.a, P[`foot.${side}.${peel ? 'toe' : 'flat'}`]));
    const shin = at(side === 'B' ? j.kneeB.x : j.kneeF.x, side === 'B' ? j.kneeB.y : j.kneeF.y, -(side === 'B' ? j.shinAB : j.shinAF), P[`shin.${side}`]);
    const thigh = at(side === 'B' ? j.hipB.x : j.hipF.x, side === 'B' ? j.hipB.y : j.hipF.y, -(side === 'B' ? j.thighAB : j.thighAF), P[`thigh.${side}`]);
    return { foot, limb: shin + thigh };
  };
  const lb = leg('B');
  const lf = leg('F');
  const pelvis = at(j.pelvis.x, j.pelvis.y, j.pelvisA, P[`pelvis.${bodyView}`]);
  return (
    arm('B') + lb.foot + chain(lb.limb) + lf.foot + chain(lf.limb + pelvis) +
    chain(at(j.chestTop.x, j.chestTop.y, j.neckA, P.neck) + at(j.pelvis.x, j.pelvis.y, j.chestA, P[`torso.${bodyView}`])) +
    cast(lit(at(j.headC.x, j.headC.y, j.headA, drawHead(r, p, uid)))) +
    arm('F')
  );
}

/** Model sheet: every drawing in the rig laid out in a grid (for review and the asset library). */
export function rigSheet(r: RigData): string {
  const ids = Object.keys(r.parts).filter((k) => r.parts[k]);
  const cell = 150;
  const cols = 12;
  const cells = ids.map((id, i) => {
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    const isTorso = id.startsWith('torso') || id === 'neck';
    const isLimb = /^(upperArm|foreArm|thigh|shin)/.test(id);
    const oy = isTorso ? 128 : isLimb ? 22 : id.startsWith('pelvis') ? 50 : id.startsWith('foot') ? 70 : id.startsWith('hand') ? 40 : 75;
    const ox = id.startsWith('foot') ? 50 : 75;
    return `<g transform="translate(${x} ${y})"><rect width="${cell}" height="${cell}" fill="#fff" stroke="#ddd"/><g transform="translate(${ox} ${oy}) scale(${id.startsWith('hand') ? 1.6 : id.startsWith('mouth') ? 2 : 1})">${r.parts[id]}</g><text x="4" y="${cell - 5}" font-size="10" font-family="monospace" fill="#888">${id}</text></g>`;
  });
  const rows = Math.ceil(ids.length / cols);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cols * cell} ${rows * cell}" width="${cols * cell}" height="${rows * cell}">${cells.join('')}</svg>`;
}

/**
 * Rigged figures ('rig' style): registry + the two hooks the scene engine needs (skeleton joints for props
 * and camera, and the figure SVG). Rig art is generated once per design and memoised.
 */
import type { FigureDesign, Pose, Skeleton } from '../scene/design';
import { drawRig, rigDesignFrom, type RigData, type RigDesign } from './artist';
import { drawRigFigure } from './render';
import { restPose, solveRig, type RigJoints } from './skeleton';
import type { Performance } from './perform';

const cache = new Map<string, RigData>();

export function rigDesignOf(d: FigureDesign): RigDesign {
  const base = rigDesignFrom(d);
  const o = d.rig ?? {};
  return { ...base, ...o, palette: { ...base.palette, ...o.palette }, head: { ...base.head, ...o.head, eyes: { ...base.head.eyes, ...o.head?.eyes } }, outfit: { ...base.outfit, ...o.outfit } } as RigDesign;
}

export function rigFor(d: FigureDesign): RigData {
  const key = JSON.stringify(d);
  let r = cache.get(key);
  if (!r) cache.set(key, (r = drawRig(rigDesignOf(d))));
  return r;
}

function perfOf(d: FigureDesign, pose: Pose): Performance {
  return (pose.rig as Performance | undefined) ?? { ...restPose(rigFor(d).build), handF: 'relaxed', handB: 'relaxed', mouthShape: 'rest' };
}

export function rigJoints(d: FigureDesign, pose: Pose): RigJoints {
  return solveRig(rigFor(d).build, perfOf(d, pose));
}

/** Skeleton-compatible joints, so props, camera and floor contact work the same as other styles. */
export function rigSkeleton(d: FigureDesign, pose: Pose): Skeleton {
  const r = rigFor(d);
  const b = r.build;
  const j = rigJoints(d, pose);
  const palm = (w: { x: number; y: number }, a: number) => ({ x: w.x + Math.sin((a * Math.PI) / 180) * 16, y: w.y + Math.cos((a * Math.PI) / 180) * 16 });
  return {
    hipY: j.pelvis.y, torsoH: b.torso, torsoW: b.shoulderW * 1.1, headC: j.headC, headW: b.headW, headH: b.headH,
    shoulderB: j.shoulderB, shoulderF: j.shoulderF, elbowB: j.elbowB, elbowF: j.elbowF, handB: palm(j.wristB, j.handAB), handF: palm(j.wristF, j.handAF),
    hipB: j.hipB, hipF: j.hipF, kneeB: j.kneeB, kneeF: j.kneeF, footB: j.ankleB, footF: j.ankleF, thick: 22 * b.limb,
  };
}

export interface KeyLight {
  x: number;
  y: number;
  color: string;
}

/**
 * Lighting filters for one figure, in its local space (so they're rebuilt per frame from where the figure
 * stands relative to the key light and which way it faces):
 *  - cel: a shadow band on the side of each shape away from the light (silhouette minus itself shifted toward
 *    the light), cooled toward the room's shadow colour, plus a thin warm rim on the lit edge;
 *  - drop: a soft contact shadow cast by the near arm onto the body and by the head onto the neck.
 */
function lightFilters(uid: string, pose: Pose, headY: number, key: KeyLight): string {
  const dx = key.x - pose.x;
  const dy = key.y - headY;
  const len = Math.hypot(dx, dy) || 1;
  // light direction in the figure's local frame (mirrored by facing, divided by its scale)
  const lx = ((dx / len) * pose.facing);
  const ly = dy / len;
  const k = 1 / Math.max(0.3, pose.scale);
  const sh = 9 * k;
  // exposure: brighter under the lamp, a touch darker out of its reach
  const near = Math.max(0, Math.min(1, 1 - len / 900));
  const far = 1 - near;
  // out of the lamp's reach a figure drops in value and cools toward the room's blue fill
  const ex = 0.66 + near * 0.48;
  const cool = far * 0.03;
  const rim = 1.3 * k;
  const f = (n: number) => n.toFixed(2);
  return `<defs>
    <filter id="cel-${uid}" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="matrix" result="exp" values="${f(ex - cool)} 0 0 0 0  0 ${f(ex - cool * 0.4)} 0 0 0  ${f(cool * 0.3)} 0 ${f(ex + cool * 0.6)} 0 ${f(cool * 0.08)}  0 0 0 1 0"/>
      <feOffset in="SourceAlpha" dx="${f(lx * sh)}" dy="${f(ly * sh)}" result="o"/>
      <feComposite in="SourceAlpha" in2="o" operator="out" result="band"/>
      <feFlood flood-color="#1f1450" flood-opacity="${f(0.4 + far * 0.12)}"/><feComposite in2="band" operator="in" result="shade"/>
      <feOffset in="SourceAlpha" dx="${f(lx * sh * 0.45)}" dy="${f(ly * sh * 0.45)}" result="o2"/>
      <feComposite in="SourceAlpha" in2="o2" operator="out" result="core"/>
      <feFlood flood-color="#12052e" flood-opacity="0.26"/><feComposite in2="core" operator="in" result="coreShade"/>
      <feOffset in="SourceAlpha" dx="${f(-lx * rim)}" dy="${f(-ly * rim)}" result="o3"/>
      <feComposite in="SourceAlpha" in2="o3" operator="out" result="rimBand"/>
      <feFlood flood-color="${key.color}" flood-opacity="${f(0.15 + near * 0.35)}"/><feComposite in2="rimBand" operator="in" result="rimLit"/>
      <feMerge><feMergeNode in="exp"/><feMergeNode in="shade"/><feMergeNode in="coreShade"/><feMergeNode in="rimLit"/></feMerge>
    </filter>
    <filter id="drop-${uid}" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="${f(-lx * 7 * k)}" dy="${f(-ly * 7 * k)}" stdDeviation="${f(1.6 * k)}" flood-color="#06050c" flood-opacity="0.3"/>
    </filter></defs>`;
}

export function renderRig(d: FigureDesign, pose: Pose, uid: string, pivotY: number, key?: KeyLight): string {
  const r = rigFor(d);
  const p = perfOf(d, pose);
  const j = solveRig(r.build, p);
  const lit = key ? lightFilters(uid, pose, pose.y + j.headC.y * pose.scale, key) : '';
  return `<g id="fig-${uid}" transform="translate(${pose.x.toFixed(1)} ${pose.y.toFixed(1)}) scale(${(pose.scale * pose.facing).toFixed(3)} ${pose.scale.toFixed(3)}) rotate(${pose.rot.toFixed(1)} 0 ${pivotY.toFixed(1)})" opacity="${pose.alpha.toFixed(2)}">${lit}${drawRigFigure(r, p, j, uid, key ? { cel: `cel-${uid}`, drop: `drop-${uid}` } : undefined)}</g>`;
}

/**
 * 3D vector skeleton → the house-style 2D bone rig (`src/rig/`), seen from the 45° hero angle.
 * Every 2D rig angle is the projected angle of the matching 3D bone, so the drawn character moves exactly
 * like the skeleton; head yaw picks the head drawing (turn), finger straightness picks the hand drawing,
 * and the mouth comes from lip-sync on the narration audio.
 * Hero view: the character faces screen right (+x in the rig), its LEFT side is nearest the camera, so
 * skeleton L = rig F (front) and R = rig B (back).
 */
import type { MouthShape } from '../rig/artist';
import type { Performance } from '../rig/perform';
import type { RigBuild } from '../rig/skeleton';
import { fk } from './project';
import { BONES, BONE_INDEX, type SkelPose, type V3 } from './topology';

const C = Math.SQRT1_2;
const ix = (n: string) => BONE_INDEX.get(n)!;
const deg = (r: number) => (r * 180) / Math.PI;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/**
 * 3D vector → the rig's plane (x = facing direction, y = down). The rig draws every limb at full length and
 * gets its 45° look from the drawings, so angles are measured in the body's own side plane (forward = -z),
 * not through the 45° camera: that would foreshorten forward-pointing thighs and fold the knees up.
 * A little of the near-side lateral component is kept so gestures out to the side still read.
 */
const proj = (v: V3) => ({ x: -v[2] - v[0] * 0.15 * C, y: v[1] });
const fromDown = (v: V3) => { const p = proj(v); return deg(Math.atan2(p.x, p.y)); };
const fromUp = (v: V3) => { const p = proj(v); return deg(Math.atan2(p.x, -p.y)); };
/** keep an angle difference in (-180, 180] */
const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
const angle = (a: V3, b: V3) => deg(Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1)));

export interface Mouth {
  open: number;
  width: number;
  round: number;
  /** lip-sync viseme index (VISEMES: rest, mbp, etc, ee, ai, o, u), when known */
  viseme?: number;
}

export function mouthShapeFor(m: Mouth | undefined, smile: number): MouthShape {
  if (m && m.open > 0.12) return m.round > 0.62 ? 'O' : m.width > 0.82 && m.open < 0.6 ? 'E' : 'A';
  if (m && m.open > 0.05) return 'M';
  return smile > 0.32 ? 'smile' : 'rest';
}

export function skelToRig(pose: SkelPose, b: RigBuild, mouth?: Mouth): Performance {
  const d = (n: string) => pose.dirs[ix(n)];
  const J = fk(pose).joints;
  const sub = (a: V3, c: V3): V3 => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];

  // spine: pelvis tilt from the lowest segment, the rest of the bend in the chest
  const pelvisA = fromUp(d('spine1'));
  const chestA = fromUp(sub(J.chest, J.pelvis));
  const neckA = fromUp(d('neck'));
  const headA = fromUp(d('head'));

  const arm = (s: 'L' | 'R') => {
    const up = fromDown(d(`upperArm.${s}`));
    const fo = fromDown(d(`foreArm.${s}`));
    const ha = fromDown(d(`middle1.${s}`));
    // finger straightness: middle finger tip segment vs the forearm
    const open = angle(d(`foreArm.${s}`), d(`middle3.${s}`)) < 38;
    return { pose: { sh: wrap(up - chestA), el: wrap(fo - up), wr: clamp(wrap(ha - fo), -50, 50) }, open };
  };
  const aF = arm('L');
  const aB = arm('R');

  // legs: ankle targets in rig units relative to the ground under the pelvis (seated → hips up off the floor)
  const k = (b.thigh + b.shin) / (BONES[ix('thigh.L')].len + BONES[ix('shin.L')].len);
  const rel = (j: string) => { const p = proj(sub(J[j], J.pelvis)); return { x: p.x * k, y: p.y * k }; };
  const ankF = rel('ankle.L'), ankB = rel('ankle.R');
  const hipY = -Math.max(ankF.y, ankB.y);

  // head yaw → which head drawing: 45° hero angle = 0.5, turning toward the camera → 0 (front)
  const g = d('gaze');
  const yaw = deg(Math.atan2(g[0], -g[2]));
  const turn = clamp(0.5 - yaw / 90, 0.15, 0.85);
  const clav = d('clavicle.L');
  const f = pose.face;
  const smile = f.smile;

  return {
    hipX: 0, hipY, pelvis: pelvisA, spine: wrap(chestA - pelvisA), neck: wrap(neckA - chestA), head: wrap(headA - neckA),
    turn, bodyTurn: 0.42, shrug: clamp((0.12 - clav[1]) * 4, 0, 1),
    armF: aF.pose, armB: aB.pose,
    footF: { x: ankF.x, y: ankF.y + hipY, a: 0 }, footB: { x: ankB.x, y: ankB.y + hipY, a: 0 },
    breath: 0,
    gazeX: clamp(0.5 + f.gazeX * 0.5, -1, 1), gazeY: clamp(f.gazeY * 0.6, -1, 1),
    lidTop: clamp(f.lidTop, 0, 1), lidLow: clamp(f.lidLow, 0, 1), pupil: 1,
    browUp: clamp(f.browUp, -1, 1), browTilt: clamp(f.browTilt, -1, 1),
    lag: 0, expr: smile > 0.32 ? 'smile' : 'neutral',
    handF: aF.open ? 'open' : 'relaxed', handB: aB.open ? 'open' : 'relaxed',
    palmF: aF.open, palmB: aB.open,
    // the nose levers with head pitch relative to the neck
    nose: clamp(wrap(headA - neckA) * 0.4, -12, 12),
    mouthShape: mouthShapeFor(mouth, smile),
  };
}

/**
 * Bone skeleton for 'rig' figures: forward kinematics for spine/neck/head/arms, 2-bone IK for legs (feet are
 * planted on targets, so they never slide), and the joint list every part drawing is pinned to.
 * Local space: origin = ground under the pelvis, +y down, facing +x. Angles in degrees.
 */
import type { P } from '../scene/design';

export interface RigBuild {
  /** body proportions, local units */
  headH: number;
  headW: number;
  neck: number;
  torso: number;
  shoulderW: number;
  waistW: number;
  hipW: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
  /** limb thickness multiplier */
  limb: number;
  belly: number;
}

export interface ArmPose {
  /** shoulder: angle of the upper arm from "down along the spine", + = forward */
  sh: number;
  /** elbow bend, + = forearm swings forward/up */
  el: number;
  /** wrist bend, + = fingers curl forward */
  wr: number;
}

export interface FootTarget {
  /** ankle position, local (x forward, y up negative) */
  x: number;
  y: number;
  /** sole angle, + = toe up */
  a: number;
}

/** Everything that drives the rig for one frame. */
export interface RigPose {
  /** pelvis position relative to the ground origin (y negative = up) */
  hipX: number;
  hipY: number;
  /** pelvis tilt */
  pelvis: number;
  /** chest lean relative to pelvis, + = forward */
  spine: number;
  neck: number;
  head: number;
  /** head view: 0 = facing camera, 0.5 = three-quarter toward facing, 1 = profile */
  turn: number;
  /** torso view, same scale */
  bodyTurn: number;
  /** shrug: 0..1 shoulders up */
  shrug: number;
  armB: ArmPose;
  armF: ArmPose;
  footB: FootTarget;
  footF: FootTarget;
  /** breathing 0..1 */
  breath: number;
  /** face rig */
  gazeX: number;
  gazeY: number;
  /** 0 open .. 1 closed */
  lidTop: number;
  /** lower lid push-up (squint/smile) 0..1 */
  lidLow: number;
  /** pupil size multiplier */
  pupil: number;
  /** brows: raise (-1 down/angry .. +1 up), and inner tilt (+ = worried, - = angry) */
  browUp: number;
  browTilt: number;
  /** secondary motion: hair/coat lag angle */
  lag: number;
  /** mouth expression override for the viseme picker */
  expr: 'neutral' | 'smile' | 'frown' | 'grimace' | 'shout' | 'smirk';
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface RigJoints {
  pelvis: P;
  pelvisA: number;
  chestTop: P;
  chestA: number;
  neckTop: P;
  neckA: number;
  headC: P;
  headA: number;
  shoulderB: P;
  shoulderF: P;
  elbowB: P;
  elbowF: P;
  wristB: P;
  wristF: P;
  /** world angles of upper arm / forearm / hand, measured from straight down */
  upperB: number;
  upperF: number;
  foreB: number;
  foreF: number;
  handAB: number;
  handAF: number;
  hipB: P;
  hipF: P;
  kneeB: P;
  kneeF: P;
  ankleB: P;
  ankleF: P;
  thighAB: number;
  thighAF: number;
  shinAB: number;
  shinAF: number;
}

/** direction for an angle measured from straight down (+ = toward +x) */
const down = (a: number): P => ({ x: Math.sin(rad(a)), y: Math.cos(rad(a)) });
const add = (p: P, d: P, k: number): P => ({ x: p.x + d.x * k, y: p.y + d.y * k });

/** 2-bone IK: hip → knee → ankle, knee bending toward +x. Returns knee and both bone angles (from down). */
function legIK(hip: P, target: P, l1: number, l2: number): { knee: P; a1: number; a2: number; ankle: P } {
  let dx = target.x - hip.x;
  let dy = target.y - hip.y;
  let dist = Math.hypot(dx, dy);
  const max = (l1 + l2) * 0.999;
  if (dist > max) {
    dx *= max / dist;
    dy *= max / dist;
    dist = max;
  }
  dist = Math.max(dist, Math.abs(l1 - l2) + 1);
  const base = Math.atan2(dx, dy); // angle from down
  const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const a1 = base + a; // knee forward
  const knee = { x: hip.x + Math.sin(a1) * l1, y: hip.y + Math.cos(a1) * l1 };
  const ankle = { x: hip.x + dx, y: hip.y + dy };
  const a2 = Math.atan2(ankle.x - knee.x, ankle.y - knee.y);
  return { knee, a1: deg(a1), a2: deg(a2), ankle };
}

export function solveRig(b: RigBuild, p: RigPose): RigJoints {
  const pelvis = { x: p.hipX, y: p.hipY };
  const pelvisA = p.pelvis;
  // spine points up: angle measured from straight up, + = lean forward
  const chestA = pelvisA + p.spine;
  const torso = b.torso * (1 + p.breath * 0.012);
  const chestTop = { x: pelvis.x + Math.sin(rad(chestA)) * torso, y: pelvis.y - Math.cos(rad(chestA)) * torso };
  const neckA = chestA + p.neck;
  const neckTop = { x: chestTop.x + Math.sin(rad(neckA)) * b.neck, y: chestTop.y - Math.cos(rad(neckA)) * b.neck };
  const headA = neckA + p.head;
  const headC = { x: neckTop.x + Math.sin(rad(headA)) * b.headH * 0.42, y: neckTop.y - Math.cos(rad(headA)) * b.headH * 0.42 };

  // shoulders sit just below the chest top; their spread narrows as the torso turns to profile
  const spread = b.shoulderW * 0.5 * (1 - 0.62 * p.bodyTurn);
  const along = (k: number): P => ({ x: chestTop.x - Math.sin(rad(chestA)) * k, y: chestTop.y + Math.cos(rad(chestA)) * k });
  const sBase = along(10 - p.shrug * 14);
  const perp = { x: Math.cos(rad(chestA)), y: Math.sin(rad(chestA)) };
  const shoulderF = add(sBase, perp, spread * 0.55 + p.bodyTurn * 4);
  const shoulderB = add(sBase, perp, -spread * 0.55 - p.bodyTurn * 10);

  const arm = (s: P, a: ArmPose) => {
    const upper = chestA + a.sh;
    const fore = upper + a.el;
    const hand = fore + a.wr;
    const elbow = add(s, down(upper), b.upperArm);
    const wrist = add(elbow, down(fore), b.foreArm);
    return { elbow, wrist, upper, fore, hand };
  };
  const aB = arm(shoulderB, p.armB);
  const aF = arm(shoulderF, p.armF);

  const hipSpread = b.hipW * 0.28 * (1 - 0.5 * p.bodyTurn);
  const hipPerp = { x: Math.cos(rad(pelvisA)), y: Math.sin(rad(pelvisA)) };
  const hipF = add(pelvis, hipPerp, hipSpread);
  const hipB = add(pelvis, hipPerp, -hipSpread);
  const lF = legIK(hipF, { x: p.footF.x, y: p.footF.y }, b.thigh, b.shin);
  const lB = legIK(hipB, { x: p.footB.x, y: p.footB.y }, b.thigh, b.shin);

  return {
    pelvis, pelvisA, chestTop, chestA, neckTop, neckA, headC, headA,
    shoulderB, shoulderF, elbowB: aB.elbow, elbowF: aF.elbow, wristB: aB.wrist, wristF: aF.wrist,
    upperB: aB.upper, upperF: aF.upper, foreB: aB.fore, foreF: aF.fore, handAB: aB.hand, handAF: aF.hand,
    hipB, hipF, kneeB: lB.knee, kneeF: lF.knee, ankleB: lB.ankle, ankleF: lF.ankle,
    thighAB: lB.a1, thighAF: lF.a1, shinAB: lB.a2, shinAF: lF.a2,
  };
}

/** Standing hip height for a pair of foot targets: as high as both legs allow, with a little knee bend. */
export function hipHeightFor(b: RigBuild, hipX: number, feet: FootTarget[], bend = 0.975): number {
  const L = (b.thigh + b.shin) * bend;
  let h = Infinity;
  for (const ft of feet) {
    const dx = ft.x - hipX;
    h = Math.min(h, Math.sqrt(Math.max(0, L * L - dx * dx)) - ft.y);
  }
  return -h;
}

export const restPose = (b: RigBuild): RigPose => {
  const footF: FootTarget = { x: 16, y: 0, a: 0 };
  const footB: FootTarget = { x: -18, y: 0, a: 0 };
  return {
    hipX: 0, hipY: hipHeightFor(b, 0, [footF, footB]), pelvis: 0, spine: 2, neck: 4, head: 0, turn: 0.5, bodyTurn: 0.42, shrug: 0,
    armB: { sh: 6, el: 14, wr: 4 }, armF: { sh: -4, el: 16, wr: 6 }, footB, footF, breath: 0,
    gazeX: 0.5, gazeY: 0, lidTop: 0.04, lidLow: 0, pupil: 1, browUp: 0, browTilt: 0, lag: 0, expr: 'neutral',
  };
};

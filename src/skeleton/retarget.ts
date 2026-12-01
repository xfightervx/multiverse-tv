/**
 * Motion capture → vector skeleton. MediaPipe gives 3D landmarks (body, hands) and a head-pose matrix plus
 * face blendshapes; we keep only bone DIRECTIONS (so a real person's motion fits the cartoon's proportions),
 * fall back smoothly to the rest pose wherever a joint isn't visible, and low-pass filter over time.
 */
import { BONES, BONE_INDEX, HAND_LM, NEUTRAL_FACE, restPose, type FaceControls, type SkelPose, type V3 } from './topology';

export interface MocapFrame {
  t: number;
  pose?: [number, number, number, number][];
  hand_left?: [number, number, number][];
  hand_right?: [number, number, number][];
  face?: Record<string, number>;
  head?: number[];
  pose2d?: [number, number][];
  hand_left2d?: [number, number];
  hand_right2d?: [number, number];
  /** image size (for aspect), filled in by retargetClip from the capture */
  size?: [number, number];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1));
const mid = (a: V3, b: V3): V3 => mul(add(a, b), 0.5);
/** blend two directions (nlerp) */
export const blendDir = (a: V3, b: V3, k: number): V3 => norm(add(mul(a, 1 - k), mul(b, k)));

/** rotate v by the rotation that takes unit vector a onto unit vector b (Rodrigues) */
export function rotateBetween(v: V3, a: V3, b: V3): V3 {
  const axis = cross(a, b);
  const s = Math.hypot(...axis);
  const c = dot(a, b);
  if (s < 1e-6) return c > 0 ? v : mul(v, -1);
  const k = mul(axis, 1 / s);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}

// MediaPipe pose indices
const P = { nose: 0, earL: 7, earR: 8, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28, heelL: 29, heelR: 30, toeL: 31, toeR: 32 };

/** blendshapes → the face rig's controls */
function faceFrom(bs: Record<string, number> | undefined): FaceControls {
  if (!bs) return { ...NEUTRAL_FACE };
  const g = (k: string) => bs[k] ?? 0;
  return {
    browUp: Math.max(-1, Math.min(1, g('browInnerUp') * 1.2 + (g('browOuterUpLeft') + g('browOuterUpRight')) * 0.4 - (g('browDownLeft') + g('browDownRight')) * 0.8)),
    browTilt: Math.max(-1, Math.min(1, g('browInnerUp') * 0.9 - (g('browDownLeft') + g('browDownRight')) * 0.6)),
    lidTop: Math.min(1, (g('eyeBlinkLeft') + g('eyeBlinkRight')) / 2),
    lidLow: Math.min(1, (g('eyeSquintLeft') + g('eyeSquintRight')) / 2 + (g('cheekSquintLeft') + g('cheekSquintRight')) / 4),
    jaw: Math.min(1, g('jawOpen') * 1.4),
    smile: Math.min(1, (g('mouthSmileLeft') + g('mouthSmileRight')) / 2 - (g('mouthFrownLeft') + g('mouthFrownRight')) / 3),
    gazeX: (g('eyeLookOutRight') + g('eyeLookInLeft') - g('eyeLookOutLeft') - g('eyeLookInRight')) / 2,
    gazeY: (g('eyeLookDownLeft') + g('eyeLookDownRight') - g('eyeLookUpLeft') - g('eyeLookUpRight')) / 2,
  };
}

/** one capture frame → skeleton pose (unsmoothed) */
export function retargetFrame(fr: MocapFrame): SkelPose {
  const pose = restPose();
  const set = (bone: string, dir: V3, k = 1) => {
    const i = BONE_INDEX.get(bone)!;
    pose.dirs[i] = blendDir(pose.dirs[i], norm(dir), Math.max(0, Math.min(1, k)));
  };
  const get = (bone: string) => pose.dirs[BONE_INDEX.get(bone)!];
  const lm = fr.pose;
  if (lm) {
    const p = (i: number): V3 => [lm[i][0], lm[i][1], lm[i][2]];
    const vis = (...ix: number[]) => Math.min(...ix.map((i) => lm[i][3]));
    const conf = (...ix: number[]) => Math.max(0, Math.min(1, (vis(...ix) - 0.35) / 0.4));
    const shMid = mid(p(P.shL), p(P.shR));
    // torso: from the hips when visible, else from the shoulder line's tilt
    const across = norm(sub(p(P.shL), p(P.shR)));
    const upFromShoulders: V3 = norm([across[1], -across[0], 0]);
    const torso = conf(P.hipL, P.hipR) > 0 ? blendDir(upFromShoulders, norm(sub(shMid, mid(p(P.hipL), p(P.hipR)))), conf(P.hipL, P.hipR)) : upFromShoulders;
    // spread the bend over three segments, a little more in the upper back
    set('spine1', blendDir([0, -1, 0], torso, 0.6));
    set('spine2', blendDir([0, -1, 0], torso, 0.9));
    set('spine3', torso);
    // clavicles follow the shoulder line (they carry shrugs)
    const chest = add(shMid, mul(torso, -0.02));
    set('clavicle.L', sub(p(P.shL), chest), conf(P.shL));
    set('clavicle.R', sub(p(P.shR), chest), conf(P.shR));
    set('neck', sub(mid(p(P.earL), p(P.earR)), shMid), conf(P.earL, P.earR) * 0.7);
    set('upperArm.L', sub(p(P.elL), p(P.shL)), conf(P.shL, P.elL));
    set('upperArm.R', sub(p(P.elR), p(P.shR)), conf(P.shR, P.elR));
    set('foreArm.L', sub(p(P.wrL), p(P.elL)), conf(P.elL, P.wrL));
    set('foreArm.R', sub(p(P.wrR), p(P.elR)), conf(P.elR, P.wrR));
    // talking-head framing: the hands are in shot but the elbows aren't. Reach the wrist with 2-bone IK
    // from the shoulder (target scaled from their shoulder width to ours), elbow bending down and out.
    const theirShoulders = Math.hypot(...sub(p(P.shL), p(P.shR)));
    for (const [s, sh, el, wr] of [['L', P.shL, P.elL, P.wrL], ['R', P.shR, P.elR, P.wrR]] as const) {
      // prefer the hand model's wrist (it sees hands in front of the torso that the body model misplaces)
      const h2 = s === 'L' ? fr.hand_left2d : fr.hand_right2d;
      let wristK = Math.max(0, Math.min(1, (lm[wr][3] - 0.3) / 0.3)) * (1 - conf(el));
      let wristPos = p(wr);
      if (h2 && fr.pose2d && fr.size) {
        const asp = fr.size[0] / fr.size[1];
        const s2 = fr.pose2d[sh];
        const sw2 = Math.hypot((fr.pose2d[P.shL][0] - fr.pose2d[P.shR][0]) * asp, fr.pose2d[P.shL][1] - fr.pose2d[P.shR][1]) || 1e-3;
        // image offset shoulder→wrist in shoulder-widths, hands assumed a little in front of the body
        const dx = ((h2[0] - s2[0]) * asp) / sw2;
        const dy = (h2[1] - s2[1]) / sw2;
        wristPos = add(p(sh), mul([dx, dy, -0.35 * Math.hypot(dx, dy)], theirShoulders));
        wristK = Math.max(wristK, 1 - conf(el, wr) * 0.5);
      }
      if (wristK <= 0 || theirShoulders < 1e-3) continue;
      const ua = BONES[BONE_INDEX.get(`upperArm.${s}`)!].len;
      const fa = BONES[BONE_INDEX.get(`foreArm.${s}`)!].len;
      const ourShoulders = BONES[BONE_INDEX.get('clavicle.L')!].len * 2;
      let reach = mul(sub(wristPos, p(sh)), ourShoulders / theirShoulders);
      const dist = Math.min(Math.hypot(...reach), (ua + fa) * 0.98);
      reach = mul(norm(reach), dist);
      const along = norm(reach);
      // elbow: down and slightly outward from the reach line
      const side = s === 'L' ? 1 : -1;
      const pole = norm(sub([side * 0.4, 1, 0.3] as V3, mul(along, dot(along, norm([side * 0.4, 1, 0.3])))));
      const a1 = Math.acos(Math.max(-1, Math.min(1, (ua * ua + dist * dist - fa * fa) / (2 * ua * dist))));
      const elbow = add(mul(along, Math.cos(a1) * ua), mul(pole, Math.sin(a1) * ua));
      set(`upperArm.${s}`, elbow, wristK);
      set(`foreArm.${s}`, sub(reach, elbow), wristK);
    }
    for (const [s, h, k, a, he, t] of [['L', P.hipL, P.knL, P.anL, P.heelL, P.toeL], ['R', P.hipR, P.knR, P.anR, P.heelR, P.toeR]] as const) {
      set(`thigh.${s}`, sub(p(k), p(h)), conf(h, k));
      set(`shin.${s}`, sub(p(a), p(k)), conf(k, a));
      set(`heel.${s}`, sub(p(he), p(a)), conf(a, he));
      set(`foot.${s}`, sub(p(t), p(a)), conf(a, t));
    }
  }
  // head: the face model's pose matrix (GL camera space → ours: flip y and z)
  if (fr.head) {
    const m = fr.head;
    const up: V3 = [m[1], -m[5], -m[9]];
    const fwd: V3 = [m[2], -m[6], -m[10]];
    set('head', up);
    set('gaze', blendDir(fwd, up, 0.2));
  }
  // hands: real finger directions when tracked; otherwise the rest hand carried by the forearm's rotation
  for (const side of ['L', 'R'] as const) {
    const hl = side === 'L' ? fr.hand_left : fr.hand_right;
    const fore = get(`foreArm.${side}`);
    const restFore = BONES[BONE_INDEX.get(`foreArm.${side}`)!].rest;
    for (const b of BONES.filter((x) => x.chain === (side === 'L' ? 'handL' : 'handR'))) {
      const i = BONE_INDEX.get(b.name)!;
      if (hl) {
        const from = b.from.startsWith('wrist') ? HAND_LM.wrist : HAND_LM[b.from.split('.')[0]];
        const to = HAND_LM[b.to.split('.')[0]];
        pose.dirs[i] = norm(sub(hl[to], hl[from]));
      } else pose.dirs[i] = rotateBetween(b.rest, restFore, fore);
    }
  }
  pose.face = faceFrom(fr.face);
  return pose;
}

/** retarget a whole capture with temporal smoothing (one-pole low-pass on every bone vector and face control) */
export function retargetClip(frames: MocapFrame[], smooth = 0.45, size?: [number, number]): SkelPose[] {
  const out: SkelPose[] = [];
  let prev: SkelPose | undefined;
  for (const fr of frames) {
    const cur = retargetFrame(size ? { ...fr, size } : fr);
    if (prev) {
      cur.dirs = cur.dirs.map((d, i) => blendDir(prev!.dirs[i], d, 1 - smooth));
      for (const k of Object.keys(cur.face) as (keyof FaceControls)[]) cur.face[k] = prev.face[k] * smooth + cur.face[k] * (1 - smooth);
    }
    out.push(cur);
    prev = cur;
  }
  return out;
}

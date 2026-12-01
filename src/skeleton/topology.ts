/**
 * The narrator's vector skeleton: 67 joints, 66 bones. Every bone is a vector from its parent joint to its
 * child joint: a unit direction (the pose) times a length (the character). Poses are therefore just
 * per-bone directions in 3D, which is exactly what motion capture gives us and what an audio model predicts.
 * Coordinates (character facing the camera, same as MediaPipe world space): +x = screen right = the
 * character's own LEFT side, +y = down, +z = away from the camera.
 */
export type V3 = [number, number, number];

export interface Bone {
  name: string;
  from: string;
  to: string;
  /** default length in character units (the narrator is ~400 units tall) */
  len: number;
  chain: 'spine' | 'head' | 'armL' | 'armR' | 'handL' | 'handR' | 'legL' | 'legR';
  /** rest direction (unit) used when nothing drives the bone */
  rest: V3;
}

const n = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
/** MediaPipe hand topology: wrist 0, then 4 joints per finger (thumb 1-4, index 5-8, middle 9-12, ring 13-16, pinky 17-20) */
export const HAND_LM: Record<string, number> = { wrist: 0 };
FINGERS.forEach((f, i) => ['1', '2', '3', 'tip'].forEach((k, j) => (HAND_LM[`${f}${k}`] = 1 + i * 4 + j)));

function hand(side: 'L' | 'R'): Bone[] {
  const s = side === 'L' ? 1 : -1;
  const out: Bone[] = [];
  FINGERS.forEach((f, i) => {
    const spread = f === 'thumb' ? 0.9 : (i - 2.5) * 0.18;
    const lens = f === 'thumb' ? [9, 7, 6, 5] : f === 'pinky' ? [17, 5.5, 4, 3.5] : [19, 7.5, 5, 4];
    const segs = ['1', '2', '3', 'tip'];
    segs.forEach((k, j) => {
      out.push({
        name: `${f}${k}.${side}`,
        from: j === 0 ? `wrist.${side}` : `${f}${segs[j - 1]}.${side}`,
        to: `${f}${k}.${side}`,
        len: lens[j],
        chain: side === 'L' ? 'handL' : 'handR',
        rest: n([s * Math.sin(spread) * 0.5, 1, f === 'thumb' ? -0.6 : -0.1]),
      });
    });
  });
  return out;
}

function arm(side: 'L' | 'R'): Bone[] {
  const s = side === 'L' ? 1 : -1;
  const c = side === 'L' ? 'armL' : 'armR';
  return [
    { name: `clavicle.${side}`, from: 'chest', to: `shoulder.${side}`, len: 34, chain: c, rest: n([s, 0.12, 0]) },
    { name: `upperArm.${side}`, from: `shoulder.${side}`, to: `elbow.${side}`, len: 62, chain: c, rest: n([s * 0.12, 1, 0.05]) },
    { name: `foreArm.${side}`, from: `elbow.${side}`, to: `wrist.${side}`, len: 56, chain: c, rest: n([s * 0.05, 1, -0.15]) },
  ];
}

function leg(side: 'L' | 'R'): Bone[] {
  const s = side === 'L' ? 1 : -1;
  const c = side === 'L' ? 'legL' : 'legR';
  return [
    { name: `hipBone.${side}`, from: 'pelvis', to: `hip.${side}`, len: 22, chain: c, rest: n([s, 0.15, 0]) },
    { name: `thigh.${side}`, from: `hip.${side}`, to: `knee.${side}`, len: 78, chain: c, rest: n([s * 0.04, 1, 0]) },
    { name: `shin.${side}`, from: `knee.${side}`, to: `ankle.${side}`, len: 74, chain: c, rest: n([0, 1, 0.02]) },
    { name: `heel.${side}`, from: `ankle.${side}`, to: `heel.${side}`, len: 10, chain: c, rest: n([0, 0.6, 0.8]) },
    { name: `foot.${side}`, from: `ankle.${side}`, to: `ball.${side}`, len: 26, chain: c, rest: n([0, 0.5, -0.86]) },
    { name: `toes.${side}`, from: `ball.${side}`, to: `toe.${side}`, len: 10, chain: c, rest: n([0, 0.1, -1]) },
  ];
}

export const BONES: Bone[] = [
  { name: 'spine1', from: 'pelvis', to: 'spineMid', len: 34, chain: 'spine', rest: [0, -1, 0] },
  { name: 'spine2', from: 'spineMid', to: 'spineUp', len: 32, chain: 'spine', rest: [0, -1, 0] },
  { name: 'spine3', from: 'spineUp', to: 'chest', len: 30, chain: 'spine', rest: [0, -1, 0] },
  { name: 'neck', from: 'chest', to: 'neckTop', len: 20, chain: 'head', rest: n([0, -1, -0.08]) },
  { name: 'head', from: 'neckTop', to: 'headTop', len: 92, chain: 'head', rest: [0, -1, 0] },
  /** points where the face looks (drives the 2D face views and the face rig) */
  { name: 'gaze', from: 'neckTop', to: 'nose', len: 40, chain: 'head', rest: n([0, -0.45, -1]) },
  ...arm('L'), ...arm('R'), ...hand('L'), ...hand('R'), ...leg('L'), ...leg('R'),
];

export const ROOT = 'pelvis';
export const BONE_INDEX = new Map(BONES.map((b, i) => [b.name, i]));
export const JOINTS = [ROOT, ...BONES.map((b) => b.to)];

/** a pose: one unit direction per bone (same order as BONES), plus face-rig controls */
export interface SkelPose {
  dirs: V3[];
  face: FaceControls;
}

export interface FaceControls {
  browUp: number;
  browTilt: number;
  lidTop: number;
  lidLow: number;
  jaw: number;
  smile: number;
  gazeX: number;
  gazeY: number;
}

export const NEUTRAL_FACE: FaceControls = { browUp: 0, browTilt: 0, lidTop: 0.05, lidLow: 0, jaw: 0, smile: 0, gazeX: 0, gazeY: 0 };
export const restPose = (): SkelPose => ({ dirs: BONES.map((b) => [...b.rest] as V3), face: { ...NEUTRAL_FACE } });

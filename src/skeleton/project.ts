/** Forward kinematics (sum of bone vectors from the root) and the 45° hero-camera projection. */
import { BONES, ROOT, type SkelPose, type V3 } from './topology';

export interface Placed {
  /** 3D joint positions */
  joints: Record<string, V3>;
}

export function fk(pose: SkelPose, root: V3 = [0, 0, 0], lengths?: Record<string, number>): Placed {
  const joints: Record<string, V3> = { [ROOT]: root };
  BONES.forEach((b, i) => {
    const p = joints[b.from];
    const d = pose.dirs[i];
    const L = lengths?.[b.name] ?? b.len;
    joints[b.to] = [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L];
  });
  return { joints };
}

export interface Camera {
  /** yaw in degrees: 0 = facing camera, +45 = the house 3/4 hero angle */
  yaw: number;
  pitch: number;
  scale: number;
  x: number;
  y: number;
}

/** orthographic projection: returns screen x, y and depth (bigger = further from camera) */
export function project(p: V3, cam: Camera): [number, number, number] {
  const a = (cam.yaw * Math.PI) / 180;
  const b = (cam.pitch * Math.PI) / 180;
  const x1 = p[0] * Math.cos(a) + p[2] * Math.sin(a);
  const z1 = -p[0] * Math.sin(a) + p[2] * Math.cos(a);
  const y2 = p[1] * Math.cos(b) - z1 * Math.sin(b);
  const z2 = p[1] * Math.sin(b) + z1 * Math.cos(b);
  return [cam.x + x1 * cam.scale, cam.y + y2 * cam.scale, z2];
}

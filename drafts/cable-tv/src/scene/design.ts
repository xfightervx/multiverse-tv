/**
 * Procedural character designs: a small, LLM-choosable parameter space (enums + clamped ranges)
 * that the figure renderer can always draw and animate. Variety comes from combining parts.
 */
import type { Emotion } from '../director/types';
import { SHOES, type FaceShape, type FootShape, type HandShape, type ShoeStyle } from '../assets/sprites';
import type { RigDesign } from '../rig/artist';
import { rigSkeleton } from '../rig/index';
import type { MouthParams } from '../engine/lipsync';
import { MOUTH_STYLES } from '../components/mouth/mouthStyles';

export const HEAD_SHAPES = ['round', 'oval', 'bean', 'square', 'pear', 'triangle', 'blob'] as const;
export const PUPILS = ['dot', 'slit', 'spiral', 'star'] as const;
export const NOSES = ['none', 'button', 'long', 'snout'] as const;
export const EARS = ['none', 'round', 'pointy'] as const;
export const HAIR = ['none', 'curly', 'spiky', 'bowl', 'mohawk', 'tentacles'] as const;
export const BODY_SHAPES = ['torso', 'pear', 'bean', 'robe'] as const;
export const LEGS = ['legs', 'float', 'tentacles'] as const;
export const AURAS = ['none', 'glow', 'sparkles', 'rings'] as const;
export const ACCESSORIES = ['none', 'antennae', 'tophat', 'halo', 'visor', 'backpack', 'beanie', 'cap', 'helmet'] as const;
export const STYLES = ['toon', 'cutout', 'rig'] as const;
export type FigureStyle = (typeof STYLES)[number];
export const MOUTHS = MOUTH_STYLES.map((m) => m.id);

export interface FigureDesign {
  name: string;
  /** toon = outlined rubber-hose figures; cutout = construction-paper figures (big heads, rigid limbs) */
  style: FigureStyle;
  /** can use zap / teleport / grow / shrink */
  powers: boolean;
  palette: { skin: string; outfit: string; accent: string; hair: string };
  head: { shape: (typeof HEAD_SHAPES)[number]; w: number; h: number };
  eyes: { count: 1 | 2 | 3; size: number; spacing: number; pupil: (typeof PUPILS)[number] };
  brows: boolean;
  nose: (typeof NOSES)[number];
  ears: (typeof EARS)[number];
  hair: (typeof HAIR)[number];
  mouth: string;
  body: { shape: (typeof BODY_SHAPES)[number]; w: number; h: number };
  limbs: { arm: number; leg: number; thick: number };
  legs: (typeof LEGS)[number];
  aura: (typeof AURAS)[number];
  accessory: (typeof ACCESSORIES)[number];
  /** shoe sprite sheet; older designs without one get a stable pick from their name (see shoeFor) */
  shoes?: ShoeStyle;
  /** 'rig' style: overrides on top of the rig design derived from the fields above */
  rig?: DeepPartial<RigDesign>;
}
type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** The design's shoes, or a stable pick from its name so saved scenes keep the same shoes. */
export function shoeFor(d: FigureDesign): ShoeStyle {
  if (d.shoes) return d.shoes;
  let h = 0;
  for (const ch of d.name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return SHOES[Math.abs(h) % SHOES.length];
}

/** Numeric ranges, shared with the LLM schema so the model sees the same limits we clamp to. */
export const RANGES = {
  headW: [0.7, 1.4], headH: [0.7, 1.5], eyeSize: [0.6, 1.6], eyeSpacing: [0.6, 1.4],
  bodyW: [0.7, 1.4], bodyH: [0.7, 1.3], arm: [0.7, 1.3], leg: [0.5, 1.4], thick: [0.7, 1.3],
} as const;

const num = (v: unknown, [lo, hi]: readonly [number, number], d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
const one = <T extends readonly string[]>(v: unknown, list: T, d: T[number]): T[number] =>
  (list as readonly unknown[]).includes(v) ? (v as T[number]) : d;

/** Coerce anything (LLM output) into a drawable design; never throws. */
export function normalizeDesign(raw: any, name = 'Someone', style: FigureStyle = 'toon'): FigureDesign {
  const r = raw ?? {};
  return {
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 40) : name,
    style: one(r.style, STYLES, style),
    powers: r.powers === true,
    palette: {
      skin: hex(r.palette?.skin, '#f2c29b'),
      outfit: hex(r.palette?.outfit, '#3a86ff'),
      accent: hex(r.palette?.accent, '#ffbe0b'),
      hair: hex(r.palette?.hair, '#5c4033'),
    },
    head: { shape: one(r.head?.shape, HEAD_SHAPES, 'round'), w: num(r.head?.w, RANGES.headW, 1), h: num(r.head?.h, RANGES.headH, 1) },
    eyes: {
      count: ([1, 2, 3] as const).includes(r.eyes?.count) ? r.eyes.count : 2,
      size: num(r.eyes?.size, RANGES.eyeSize, 1),
      spacing: num(r.eyes?.spacing, RANGES.eyeSpacing, 1),
      pupil: one(r.eyes?.pupil, PUPILS, 'dot'),
    },
    brows: r.brows !== false,
    nose: one(r.nose, NOSES, 'button'),
    ears: one(r.ears, EARS, 'none'),
    hair: one(r.hair, HAIR, 'none'),
    mouth: (MOUTHS as unknown[]).includes(r.mouth) ? r.mouth : 'toon_line',
    body: { shape: one(r.body?.shape, BODY_SHAPES, 'torso'), w: num(r.body?.w, RANGES.bodyW, 1), h: num(r.body?.h, RANGES.bodyH, 1) },
    limbs: { arm: num(r.limbs?.arm, RANGES.arm, 1), leg: num(r.limbs?.leg, RANGES.leg, 1), thick: num(r.limbs?.thick, RANGES.thick, 1) },
    legs: one(r.legs, LEGS, 'legs'),
    aura: one(r.aura, AURAS, 'none'),
    accessory: one(r.accessory, ACCESSORIES, 'none'),
    ...((SHOES as readonly unknown[]).includes(r.shoes) ? { shoes: r.shoes as ShoeStyle } : {}),
    ...(r.rig && typeof r.rig === 'object' ? { rig: r.rig } : {}),
  };
}

/** Everything that changes frame to frame. Angles in degrees; limb angles are from straight down, + = forward. */
export interface Pose {
  /** feet position on stage, px */
  x: number;
  y: number;
  facing: 1 | -1;
  scale: number;
  /** body rotation, degrees, around `pivot` */
  rot: number;
  pivot: 'hip' | 'feet' | 'center';
  /** vertical squash/stretch (1 = none) */
  squash: number;
  armB: [number, number];
  armF: [number, number];
  legB: [number, number];
  legF: [number, number];
  headTilt: number;
  emotion: Emotion;
  mouth: MouthParams;
  alpha: number;
  /** 0..1 power glow (charging a zap) */
  glow: number;
  /** glove sprite pose per hand (default 'open') */
  handF?: HandShape;
  handB?: HandShape;
  /** shoe sprite pose per foot (default 'stand') */
  footF?: FootShape;
  footB?: FootShape;
  /** expression-eye override (KO, dizzy, hearts…); otherwise the eyes follow `emotion` */
  face?: FaceShape;
  /** 'rig' style: the full bone pose computed by the acting system */
  rig?: unknown;
}

export interface P {
  x: number;
  y: number;
}

/** Joint positions in the figure's local space (origin = feet, +y down, facing +x, before rot/scale). */
export interface Skeleton {
  hipY: number;
  torsoH: number;
  torsoW: number;
  headC: P;
  headW: number;
  headH: number;
  shoulderB: P;
  shoulderF: P;
  elbowB: P;
  elbowF: P;
  handB: P;
  handF: P;
  hipB: P;
  hipF: P;
  kneeB: P;
  kneeF: P;
  footB: P;
  footF: P;
  thick: number;
}

const rad = (d: number) => (d * Math.PI) / 180;

function limb(from: P, a: number, b: number, l1: number, l2: number): [P, P] {
  const mid = { x: from.x + Math.sin(rad(a)) * l1, y: from.y + Math.cos(rad(a)) * l1 };
  const end = { x: mid.x + Math.sin(rad(a + b)) * l2, y: mid.y + Math.cos(rad(a + b)) * l2 };
  return [mid, end];
}

export function skeleton(d: FigureDesign, pose: Pose): Skeleton {
  if (d.style === 'cutout') return cutoutSkeleton(d, pose);
  if (d.style === 'rig') return rigSkeleton(d, pose);
  const legLen = 120 * d.limbs.leg;
  const hipY = d.legs === 'legs' && d.body.shape !== 'robe' ? -legLen : d.legs === 'tentacles' ? -85 : d.body.shape === 'robe' ? -40 : -55;
  const torsoH = 130 * d.body.h * pose.squash;
  const torsoW = 110 * d.body.w;
  const headW = 140 * d.head.w;
  const headH = 140 * d.head.h * (0.5 + 0.5 * pose.squash);
  const headC = { x: 0, y: hipY - torsoH - headH / 2 + 12 };
  const sy = hipY - torsoH + 18;
  const sx = torsoW * 0.42;
  const shoulderB = { x: -sx * 0.6, y: sy };
  const shoulderF = { x: sx * 0.6, y: sy };
  const ua = 75 * d.limbs.arm;
  const fa = 70 * d.limbs.arm;
  const [elbowB, handB] = limb(shoulderB, pose.armB[0], pose.armB[1], ua, fa);
  const [elbowF, handF] = limb(shoulderF, pose.armF[0], pose.armF[1], ua, fa);
  const hipB = { x: -torsoW * 0.18, y: hipY };
  const hipF = { x: torsoW * 0.18, y: hipY };
  const [kneeB, footB] = limb(hipB, pose.legB[0], pose.legB[1], legLen / 2, legLen / 2);
  const [kneeF, footF] = limb(hipF, pose.legF[0], pose.legF[1], legLen / 2, legLen / 2);
  return { hipY, torsoH, torsoW, headC, headW, headH, shoulderB, shoulderF, elbowB, elbowF, handB, handF, hipB, hipF, kneeB, kneeF, footB, footF, thick: 24 * d.limbs.thick };
}

/** Local → stage coordinates: rotate around the pivot, scale (mirrored by facing), translate. */
export function pivotY(pose: Pose, sk: Skeleton): number {
  return pose.pivot === 'hip' ? sk.hipY : pose.pivot === 'center' ? sk.hipY - sk.torsoH * 0.6 : 0;
}

export function toStage(pose: Pose, sk: Skeleton, p: P): P {
  const py = pivotY(pose, sk);
  const a = rad(pose.rot);
  const dx = p.x;
  const dy = p.y - py;
  const rx = dx * Math.cos(a) - dy * Math.sin(a);
  const ry = dx * Math.sin(a) + dy * Math.cos(a) + py;
  return { x: pose.x + rx * pose.scale * pose.facing, y: pose.y + ry * pose.scale };
}

/**
 * Cutout proportions: a huge head on a short jacket, stubby legs, and rigid one-piece arms
 * (paper limbs pivot at the shoulder; the "elbow" angle only nudges the arm a little).
 */
function cutoutSkeleton(d: FigureDesign, pose: Pose): Skeleton {
  const legLen = 44 * d.limbs.leg;
  const hipY = d.legs === 'legs' && d.body.shape !== 'robe' ? -legLen : d.legs === 'tentacles' ? -52 : d.body.shape === 'robe' ? -16 : -42;
  const torsoH = 94 * d.body.h * pose.squash;
  const torsoW = 120 * d.body.w;
  const headW = 168 * d.head.w;
  const headH = 152 * d.head.h * (0.6 + 0.4 * pose.squash);
  const headC = { x: 0, y: hipY - torsoH - headH * 0.36 };
  const sy = hipY - torsoH + 18;
  const sx = torsoW * 0.44;
  const armLen = 62 * d.limbs.arm;
  const rigid = (from: P, a: number, b: number): [P, P] => {
    const ang = rad(a + b * 0.25);
    const end = { x: from.x + Math.sin(ang) * armLen, y: from.y + Math.cos(ang) * armLen };
    return [{ x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 }, end];
  };
  const shoulderB = { x: -sx, y: sy };
  const shoulderF = { x: sx, y: sy };
  const [elbowB, handB] = rigid(shoulderB, pose.armB[0], pose.armB[1]);
  const [elbowF, handF] = rigid(shoulderF, pose.armF[0], pose.armF[1]);
  const hipB = { x: -torsoW * 0.22, y: hipY };
  const hipF = { x: torsoW * 0.22, y: hipY };
  const leg = (from: P, a: number): [P, P] => {
    const ang = rad(a * 0.6);
    const end = { x: from.x + Math.sin(ang) * legLen, y: from.y + Math.cos(ang) * legLen };
    return [{ x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 }, end];
  };
  const [kneeB, footB] = leg(hipB, pose.legB[0]);
  const [kneeF, footF] = leg(hipF, pose.legF[0]);
  return { hipY, torsoH, torsoW, headC, headW, headH, shoulderB, shoulderF, elbowB, elbowF, handB, handF, hipB, hipF, kneeB, kneeF, footB, footF, thick: 22 * d.limbs.thick };
}

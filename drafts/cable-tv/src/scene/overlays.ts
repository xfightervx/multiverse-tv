/**
 * Cartoon overlays drawn from the shared sprite library (src/assets/sprites.ts): impact bursts, smoke,
 * zaps, plus per-character "emanata" (dizzy stars, sweat, anger marks, !/?, speed lines, dust) derived from
 * what each actor is doing. Also the line-boil filters that make clean vectors shimmer like hand-drawn cels.
 */
import { drawSprite, sprite, spriteCol, spriteColOver } from '../assets/sprites';
import { actorActivity, type CompiledScene, type Fx, type SceneWorld } from './choreo';
import { skeleton, toStage, type Pose } from './design';

const f = (n: number) => n.toFixed(1);
const W = 1280;
const H = 720;
const INK = '#141414';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
type Href = ((file: string) => string) | undefined;

/** Three displacement filters with different noise seeds; cycling them redraws every edge slightly differently. */
export const BOIL_DEFS = `<defs>${[0, 1, 2]
  .map((i) => `<filter id="boil${i}" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="${i * 7 + 2}"/><feDisplacementMap in="SourceGraphic" scale="5.5" xChannelSelector="R" yChannelSelector="G"/></filter>`)
  .join('')}</defs>`;
export const boilId = (now: number) => `boil${Math.floor(now * 8) % 3}`;

/** One compiled Fx event at time t, drawn with library sprites (the old vector look underneath where it helps). */
export function fxSprite(e: Fx, t: number, href: Href): string {
  const u = (t - e.t) / e.dur;
  const age = t - e.t;
  const color = e.color ?? '#fff';
  switch (e.kind) {
    case 'beam': {
      const pts: string[] = [];
      const n = 12;
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        const jit = i === 0 || i === n ? 0 : Math.sin(Math.floor(t * 16) * 7.1 + i * 2.3) * 16;
        const lift = e.arc ? Math.sin(k * Math.PI) * 220 : 0;
        pts.push(`${f(e.x + (e.x2! - e.x) * k)},${f(e.y + (e.y2! - e.y) * k + jit - lift)}`);
      }
      const line = (stroke: string, w: number, op = 1) => `<polyline points="${pts.join(' ')}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${f(op)}"/>`;
      const zap = sprite('zap');
      return line(color, 34, 0.3 * (1 - u)) + line(INK, 20, 1 - u * 0.6) + line('#fff35c', 11, 1 - u * 0.6) + line('#fff', 4, 1 - u * 0.6) +
        drawSprite(zap, { x: e.x2!, y: e.y2!, size: 190, col: spriteCol(zap, age), href }) +
        drawSprite(sprite('sparkle'), { x: e.x, y: e.y, size: 110, col: spriteCol(sprite('sparkle'), age), href });
    }
    case 'sparks': {
      const s = sprite('impact');
      return drawSprite(s, { x: e.x, y: e.y, size: 190, col: spriteColOver(s, u), href });
    }
    case 'poof': {
      const smoke = sprite('smoke');
      const tp = sprite('teleport');
      return drawSprite(tp, { x: e.x, y: e.y + 150, size: 300, col: spriteColOver(tp, u), href }) + drawSprite(smoke, { x: e.x, y: e.y, size: 270, col: spriteColOver(smoke, u), href, opacity: Math.min(1, 2 - u * 2) });
    }
    case 'text': {
      const s = u < 0.2 ? 0.4 + (u / 0.2) * 0.8 : 1.2 - (u - 0.2) * 0.2;
      const imp = sprite('impact');
      const burst = u < 0.6 ? drawSprite(imp, { x: e.x, y: e.y - 18, size: 300, col: Math.min(2, Math.floor(age * imp.fps)), href, opacity: 0.95 }) : '';
      return `${burst}<g transform="translate(${f(e.x)} ${f(e.y - u * 30)}) rotate(-8) scale(${f(s)})" opacity="${f(u > 0.75 ? (1 - u) / 0.25 : 1)}">
        <text text-anchor="middle" y="8" font-family="Impact, Arial Black, sans-serif" font-size="58" fill="${color}" stroke="${INK}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${esc(e.text ?? '')}</text></g>`;
    }
    case 'flash':
      return `<rect width="${W}" height="${H}" fill="#fff" opacity="${f(1 - u)}"/>`;
  }
}

/**
 * Emanata for one actor, in stage coordinates. `pose` is the pose already computed for this frame.
 * `back` (speed lines, dust) goes behind the cast; `front` (marks around the head) goes over it.
 */
export function actorOverlay(c: CompiledScene, w: SceneWorld, id: string, pose: Pose, t: number, href: Href): { back: string; front: string } {
  if (pose.alpha < 0.3) return { back: '', front: '' };
  const d = w.actors.find((a) => a.id === id)!.design;
  const sk = skeleton(d, pose);
  const head = toStage(pose, sk, sk.headC);
  const top = { x: head.x, y: head.y - (sk.headH / 2 + 30) * pose.scale };
  const sc = pose.scale;
  const { seg, prev, u } = actorActivity(c, id, t);
  const out: string[] = [];
  const back: string[] = [];
  const BEHIND = ['speedlines', 'dust', 'teleport'];
  const at = (sheetId: string, o: { x: number; y: number; size: number; age?: number; row?: number; col?: number; flipX?: boolean; ay?: number; opacity?: number }) => {
    const s = sprite(sheetId);
    (BEHIND.includes(sheetId) ? back : out).push(drawSprite(s, { ...o, col: o.col ?? spriteCol(s, o.age ?? t), href }));
  };

  if (seg?.kind === 'react') {
    const age = t - seg.t0;
    switch (seg.reaction) {
      case 'shock':
        at('exclaim', { x: top.x + 40 * pose.facing, y: top.y - 30 * sc, size: 190 * sc, age, row: 0 });
        break;
      case 'recoil':
        at('exclaim', { x: top.x - 30 * pose.facing, y: top.y - 20 * sc, size: 160 * sc, age, row: 0 });
        at('sweat', { x: head.x, y: head.y - 30 * sc, size: 260 * sc });
        break;
      case 'shrug':
        at('exclaim', { x: top.x + 30 * pose.facing, y: top.y - 30 * sc, size: 170 * sc, age, row: 1 });
        break;
      case 'cower':
        at('sweat', { x: head.x, y: head.y - 40 * sc, size: 280 * sc });
        break;
      case 'cheer':
        at('sparkle', { x: top.x, y: top.y - 50 * sc, size: 260 * sc });
        break;
      case 'spin':
      case 'faint':
        if (u > 0.4) at('dizzy', { x: head.x, y: top.y + 10 * sc, size: 220 * sc });
        break;
    }
  }
  // still seeing stars for a while after fainting
  if (!seg && prev?.lyingAfter && t - prev.t1 < 3) at('dizzy', { x: head.x, y: head.y - 70 * sc, size: 220 * sc });
  if (seg?.kind === 'move' && seg.mode === 'run') {
    const behind = -pose.facing;
    at('speedlines', { x: pose.x + behind * 150 * sc, y: head.y + 90 * sc, size: 260 * sc, flipX: pose.facing < 0, opacity: 0.8 });
  }
  if (seg?.kind === 'jump' && (u < 0.25 || u > 0.85)) {
    const dust = sprite('dust');
    const k = u < 0.25 ? u / 0.25 : (u - 0.85) / 0.15;
    at('dust', { x: pose.x, y: w.set.floorY, size: 240 * sc, ay: 0.82, col: Math.min(dust.cols - 1, Math.floor(k * dust.cols)) });
  }
  if (seg?.kind === 'getup' || (seg?.kind === 'move' && seg.mode === 'run' && t - seg.t0 < 0.35)) {
    const dust = sprite('dust');
    at('dust', { x: pose.x - pose.facing * 40 * sc, y: w.set.floorY, size: 220 * sc, ay: 0.82, col: Math.min(dust.cols - 1, Math.floor(((t - seg.t0) / 0.35) * dust.cols)) });
  }
  if (seg?.kind === 'teleport') {
    const tp = sprite('teleport');
    at('teleport', { x: pose.x, y: head.y + 80 * sc, size: 320 * sc, col: Math.min(tp.cols - 1, Math.floor(((u * 2) % 1) * tp.cols)) });
  }
  // anger mark: throbs while throwing/zapping, or for 2 s after the emotion track turns angry (not forever)
  const lastEmotion = c.actors[id].emotions.filter((e) => e.t <= t).pop();
  const freshAnger = lastEmotion?.e === 'angry' && t - lastEmotion.t < 2;
  if (pose.emotion === 'angry' && (seg?.kind === 'throw' || seg?.kind === 'zap' || freshAnger))
    at('anger', { x: head.x + sk.headW * 0.32 * sc * pose.facing, y: head.y - sk.headH * 0.42 * sc, size: 80 * sc });
  return { back: back.join(''), front: out.join('') };
}

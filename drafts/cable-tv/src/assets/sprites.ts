/**
 * Shared sprite library: grid sprite sheets (256 px cells; rows = poses/variants, columns = frames) used by
 * the scene renderer for FX and glove hands. Any scene, style or future show format can draw from it.
 * Sheets are drawn by scripts/build-sprites.ts; adding a sprite = a drawing there + one entry here.
 * Browse them all at /assets/sprites/library.html.
 */

export interface SpriteSheet {
  id: string;
  file: string;
  kind: 'fx' | 'hand' | 'shoe' | 'eye';
  cols: number;
  rows: number;
  /** playback rate for animated sheets; for 'boil' sheets, how often the lines redraw */
  fps: number;
  /** loop the columns (otherwise hold the last frame until the effect ends) */
  loop: boolean;
  /** row names, for sheets whose rows are poses */
  rowNames?: string[];
  description: string;
}

export const SPRITES: SpriteSheet[] = [
  { id: 'impact', file: '/assets/fx/impact.svg', kind: 'fx', cols: 4, rows: 1, fps: 14, loop: false, description: 'Comic hit burst: pops big, then shrinks to an orange star.' },
  { id: 'smoke', file: '/assets/fx/smoke.svg', kind: 'fx', cols: 5, rows: 1, fps: 10, loop: false, description: 'Cartoon poof cloud that breaks into puffs (appear, vanish, explode).' },
  { id: 'dust', file: '/assets/fx/dust.svg', kind: 'fx', cols: 4, rows: 1, fps: 12, loop: false, description: 'Ground dust kick: landings, skids, fast starts. Anchored at the floor.' },
  { id: 'zap', file: '/assets/fx/zap.svg', kind: 'fx', cols: 4, rows: 1, fps: 16, loop: true, description: 'Crackling lightning bolt, a new jagged path every frame.' },
  { id: 'sparkle', file: '/assets/fx/sparkle.svg', kind: 'fx', cols: 4, rows: 1, fps: 8, loop: true, description: 'Twinkling stars: magic, shine, "ta-da".' },
  { id: 'speedlines', file: '/assets/fx/speedlines.svg', kind: 'fx', cols: 3, rows: 1, fps: 12, loop: true, description: 'Motion streaks trailing a running character (drawn moving right; mirror for left).' },
  { id: 'dizzy', file: '/assets/fx/dizzy.svg', kind: 'fx', cols: 4, rows: 1, fps: 8, loop: true, description: 'Stars orbiting a dazed head.' },
  { id: 'sweat', file: '/assets/fx/sweat.svg', kind: 'fx', cols: 3, rows: 1, fps: 8, loop: true, description: 'Nervous sweat drops flying off a head.' },
  { id: 'anger', file: '/assets/fx/anger.svg', kind: 'fx', cols: 2, rows: 1, fps: 6, loop: true, description: 'Throbbing anger vein mark.' },
  { id: 'exclaim', file: '/assets/fx/exclaim.svg', kind: 'fx', cols: 3, rows: 2, fps: 12, loop: false, rowNames: ['!', '?'], description: 'Pop-in "!" (row 0) and "?" (row 1) above a head.' },
  { id: 'teleport', file: '/assets/fx/teleport.svg', kind: 'fx', cols: 5, rows: 1, fps: 10, loop: false, description: 'Collapsing warp rings ending in a flare.' },
  {
    id: 'gloves',
    file: '/assets/sprites/gloves.svg',
    kind: 'hand',
    cols: 3,
    rows: 5,
    fps: 8,
    loop: true,
    rowNames: ['open', 'fist', 'point', 'grab', 'spread'],
    description: 'Cartoon glove hands, one row per pose, 3 line-boil redraws each. Wrist at top, fingers down, thumb to the front.',
  },
  ...(['sneakers', 'boots', 'clown'] as const).map((id) => ({
    id,
    file: `/assets/sprites/${id}.svg`,
    kind: 'shoe' as const,
    cols: 3,
    rows: 4,
    fps: 8,
    loop: true,
    rowNames: ['stand', 'step', 'tiptoe', 'air'],
    description: `Cartoon ${id === 'clown' ? 'clown shoes' : id}, side view, toe to the front. Rows: planted, heel-up step, tiptoe (sneaking), dangling in the air.`,
  })),
  {
    id: 'eyes',
    file: '/assets/sprites/eyes.svg',
    kind: 'eye',
    cols: 3,
    rows: 11,
    fps: 8,
    loop: true,
    rowNames: ['neutral', 'wide', 'squint', 'angry', 'derpy', 'blink', 'happy', 'ko', 'dizzy', 'hearts', 'teary'],
    description: 'Expression eyes, one eye per cell looking to the front; the back eye is mirrored for symmetric faces. Lids are cut from the eye shape, so they work on any skin colour.',
  },
];

export const SHOES = ['sneakers', 'boots', 'clown'] as const;
export type ShoeStyle = (typeof SHOES)[number];
export type FootShape = 'stand' | 'step' | 'tiptoe' | 'air';
export type FaceShape = 'neutral' | 'wide' | 'squint' | 'angry' | 'derpy' | 'blink' | 'happy' | 'ko' | 'dizzy' | 'hearts' | 'teary';
/** faces drawn mirrored on the back eye so both eyes agree (lids slanting toward the nose, wall-eyed pupils) */
export const MIRRORED_FACES: readonly FaceShape[] = ['angry', 'teary', 'derpy', 'squint'];

export type HandShape = 'open' | 'fist' | 'point' | 'grab' | 'spread';

const CELL = 256;
const f = (n: number) => n.toFixed(1);
const byId = new Map(SPRITES.map((s) => [s.id, s]));

export function sprite(id: string): SpriteSheet {
  const s = byId.get(id);
  if (!s) throw new Error(`unknown sprite ${id}`);
  return s;
}

/** Column to show `age` seconds into an effect (loops or holds the last frame). */
export function spriteCol(s: SpriteSheet, age: number): number {
  const n = Math.floor(Math.max(0, age) * s.fps);
  return s.loop ? n % s.cols : Math.min(s.cols - 1, n);
}

/** Column to show for an effect that must fit its frames into `dur` seconds. */
export const spriteColOver = (s: SpriteSheet, u: number) => (s.loop ? 0 : Math.min(s.cols - 1, Math.floor(Math.max(0, u) * s.cols)));

export interface SpriteDraw {
  /** where the cell's anchor lands (stage or local units) */
  x: number;
  y: number;
  /** drawn cell size */
  size: number;
  row?: number;
  col: number;
  rot?: number;
  flipX?: boolean;
  opacity?: number;
  /** anchor inside the cell, 0..1 (default: center) */
  ax?: number;
  ay?: number;
  href?: (file: string) => string;
}

/** One cell of a sheet as SVG: a clipped viewport onto the sheet image. */
export function drawSprite(s: SpriteSheet, o: SpriteDraw): string {
  const row = o.row ?? 0;
  const ax = (o.ax ?? 0.5) * o.size;
  const ay = (o.ay ?? 0.5) * o.size;
  const tf = `translate(${f(o.x)} ${f(o.y)})${o.rot ? ` rotate(${f(o.rot)})` : ''}${o.flipX ? ' scale(-1 1)' : ''} translate(${f(-ax)} ${f(-ay)})`;
  const href = o.href ? o.href(s.file) : s.file;
  return `<g transform="${tf}"${o.opacity !== undefined && o.opacity < 1 ? ` opacity="${f(o.opacity)}"` : ''}><svg width="${f(o.size)}" height="${f(o.size)}" viewBox="${o.col * CELL} ${row * CELL} ${CELL} ${CELL}" overflow="hidden"><image href="${href}" width="${s.cols * CELL}" height="${s.rows * CELL}"/></svg></g>`;
}

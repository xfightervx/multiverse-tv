import { byId } from '../assets/manifest';
import { drawSprite, MIRRORED_FACES, sprite, spriteCol, type FaceShape } from '../assets/sprites';
import { MOUTH_STYLES } from '../components/mouth/mouthStyles';
import { pivotY, shoeFor, skeleton, type FigureDesign, type P, type Pose, type Skeleton } from './design';
import { renderCutout } from './figureCutout';
import { renderRig, type KeyLight } from '../rig/index';

const f = (n: number) => n.toFixed(1);
const INK = '#141414';

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

function limbPath(a: P, b: P, c: P, color: string, w: number): string {
  const d = `M ${f(a.x)} ${f(a.y)} L ${f(b.x)} ${f(b.y)} L ${f(c.x)} ${f(c.y)}`;
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${f(w + 8)}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function headShape(d: FigureDesign, sk: Skeleton, t: number): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const h = sk.headH / 2;
  const fill = d.palette.skin;
  const st = `fill="${fill}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"`;
  switch (d.head.shape) {
    case 'round':
      return `<ellipse cx="${x}" cy="${f(y)}" rx="${f(w)}" ry="${f(Math.min(w, h) * 1.02)}" ${st}/>`;
    case 'oval':
      return `<ellipse cx="${x}" cy="${f(y)}" rx="${f(w * 0.85)}" ry="${f(h * 1.08)}" ${st}/>`;
    case 'square':
      return `<rect x="${f(x - w)}" y="${f(y - h)}" width="${f(w * 2)}" height="${f(h * 2)}" rx="${f(w * 0.3)}" ${st}/>`;
    case 'bean':
      return `<path d="M ${f(x - w)} ${f(y)} C ${f(x - w)} ${f(y - h * 1.4)} ${f(x + w * 1.1)} ${f(y - h * 1.2)} ${f(x + w)} ${f(y - h * 0.1)} C ${f(x + w * 0.9)} ${f(y + h * 0.5)} ${f(x + w * 0.2)} ${f(y + h * 0.2)} ${f(x)} ${f(y + h * 0.9)} C ${f(x - w * 0.6)} ${f(y + h * 1.2)} ${f(x - w)} ${f(y + h * 0.6)} ${f(x - w)} ${f(y)} Z" ${st}/>`;
    case 'pear':
      return `<path d="M ${f(x)} ${f(y - h)} C ${f(x + w * 0.7)} ${f(y - h)} ${f(x + w * 0.6)} ${f(y - h * 0.1)} ${f(x + w)} ${f(y + h * 0.45)} C ${f(x + w * 1.1)} ${f(y + h)} ${f(x - w * 1.1)} ${f(y + h)} ${f(x - w)} ${f(y + h * 0.45)} C ${f(x - w * 0.6)} ${f(y - h * 0.1)} ${f(x - w * 0.7)} ${f(y - h)} ${f(x)} ${f(y - h)} Z" ${st}/>`;
    case 'triangle':
      return `<path d="M ${f(x - w)} ${f(y - h * 0.8)} Q ${f(x)} ${f(y - h * 1.1)} ${f(x + w)} ${f(y - h * 0.8)} Q ${f(x + w * 0.5)} ${f(y + h * 0.6)} ${f(x)} ${f(y + h)} Q ${f(x - w * 0.5)} ${f(y + h * 0.6)} ${f(x - w)} ${f(y - h * 0.8)} Z" ${st}/>`;
    case 'blob': {
      const pts = Array.from({ length: 20 }, (_, i) => {
        const a = (i / 20) * Math.PI * 2;
        const r = 1 + Math.sin(a * 3 + t * 2) * 0.05 + Math.cos(a * 5 - t * 1.4) * 0.04;
        return `${f(x + Math.cos(a) * w * r)},${f(y + Math.sin(a) * h * r)}`;
      });
      return `<polygon points="${pts.join(' ')}" ${st}/>`;
    }
  }
}

function hair(d: FigureDesign, sk: Skeleton, t: number): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const top = y - sk.headH / 2;
  const c = d.palette.hair;
  const st = `fill="${c}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
  switch (d.hair) {
    case 'curly':
      return Array.from({ length: 7 }, (_, i) => {
        const a = Math.PI * (0.05 + (i / 6) * 0.9);
        return `<circle cx="${f(x - Math.cos(a) * w * 0.85)}" cy="${f(top + 14 - Math.sin(a) * 26)}" r="${f(w * 0.3)}" ${st}/>`;
      }).join('');
    case 'spiky': {
      const pts = Array.from({ length: 11 }, (_, i) => {
        const px = x - w + (i / 10) * w * 2;
        const py = i % 2 ? top - 40 : top + 12;
        return `${f(px)},${f(py)}`;
      });
      return `<polygon points="${f(x - w)},${f(top + 30)} ${pts.join(' ')} ${f(x + w)},${f(top + 30)}" ${st}/>`;
    }
    case 'bowl':
      return `<path d="M ${f(x - w * 1.05)} ${f(top + sk.headH * 0.38)} Q ${f(x - w * 1.1)} ${f(top - 22)} ${f(x)} ${f(top - 22)} Q ${f(x + w * 1.1)} ${f(top - 22)} ${f(x + w * 1.05)} ${f(top + sk.headH * 0.38)} L ${f(x + w * 0.6)} ${f(top + sk.headH * 0.22)} L ${f(x - w * 0.6)} ${f(top + sk.headH * 0.22)} Z" ${st}/>`;
    case 'mohawk': {
      const pts = Array.from({ length: 6 }, (_, i) => `${f(x - w * 0.5 + i * w * 0.2)},${f(top - 50 - (i % 2) * 18)} ${f(x - w * 0.4 + i * w * 0.2)},${f(top + 6)}`);
      return `<polygon points="${f(x - w * 0.55)},${f(top + 8)} ${pts.join(' ')}" ${st}/>`;
    }
    case 'tentacles':
      return Array.from({ length: 5 }, (_, i) => {
        const bx = x - w * 0.6 + i * w * 0.3;
        const sway = Math.sin(t * 3 + i) * 14;
        return `<path d="M ${f(bx)} ${f(top + 10)} Q ${f(bx + sway)} ${f(top - 40)} ${f(bx - sway * 0.6)} ${f(top - 75)}" fill="none" stroke="${INK}" stroke-width="16" stroke-linecap="round"/>
          <path d="M ${f(bx)} ${f(top + 10)} Q ${f(bx + sway)} ${f(top - 40)} ${f(bx - sway * 0.6)} ${f(top - 75)}" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round"/>`;
      }).join('');
    default:
      return '';
  }
}

function ears(d: FigureDesign, sk: Skeleton): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const st = `fill="${d.palette.skin}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
  if (d.ears === 'round') return [-1, 1].map((s) => `<circle cx="${f(x + s * w * 1.02)}" cy="${f(y)}" r="${f(w * 0.28)}" ${st}/>`).join('');
  if (d.ears === 'pointy')
    return [-1, 1].map((s) => `<polygon points="${f(x + s * w * 0.85)},${f(y - 22)} ${f(x + s * w * 1.55)},${f(y - 60)} ${f(x + s * w * 0.95)},${f(y + 18)}" ${st}/>`).join('');
  return '';
}

/** Expression eyes from the sprite library: used for every face override, and for plain dot-pupil eyes. */
export function spriteEyes(d: FigureDesign, pose: Pose, spots: P[], size: number, blink: boolean, t: number, href?: (file: string) => string): string | undefined {
  if (!pose.face && d.eyes.pupil !== 'dot') return undefined;
  const sheet = sprite('eyes');
  const face: FaceShape = pose.face ?? (blink ? 'blink' : pose.emotion);
  const row = sheet.rowNames!.indexOf(face);
  const col = spriteCol(sheet, t);
  return spots
    .map((s, i) => drawSprite(sheet, { x: s.x, y: s.y, size, row, col, flipX: MIRRORED_FACES.includes(face) && spots.length > 1 && i === 0, href }))
    .join('');
}

/** Cartoon shoe from the sprite library, planted on the foot joint. */
export function shoe(d: FigureDesign, pose: Pose, knee: P, foot: P, which: 'B' | 'F', size: number, t: number, href?: (file: string) => string): string {
  const sheet = sprite(shoeFor(d));
  const shape = (which === 'B' ? pose.footB : pose.footF) ?? 'stand';
  // dangling feet follow the shin a little; planted feet stay flat on the floor
  const rot = shape === 'air' ? ((Math.atan2(foot.y - knee.y, foot.x - knee.x) * 180) / Math.PI - 90) * 0.5 : 0;
  return drawSprite(sheet, { x: foot.x, y: foot.y, size, row: sheet.rowNames!.indexOf(shape), col: spriteCol(sheet, t), rot, ax: 96 / 256, ay: 200 / 256, href });
}

function eyes(d: FigureDesign, sk: Skeleton, pose: Pose, t: number, phase: number, href?: (file: string) => string): string {
  const { x, y } = sk.headC;
  const ey = y - sk.headH * 0.12;
  const gap = 38 * d.eyes.spacing * d.head.w;
  const spots: P[] =
    d.eyes.count === 1 ? [{ x: x + 6, y: ey }] : d.eyes.count === 2 ? [{ x: x - gap + 8, y: ey }, { x: x + gap + 8, y: ey }] : [{ x: x - gap + 8, y: ey + 8 }, { x: x + gap + 8, y: ey + 8 }, { x: x + 8, y: ey - 38 }];
  const e = pose.emotion;
  const blink = (t + phase * 1.7) % 3.6 < 0.12;
  const sprited = spriteEyes(d, pose, spots, 68 * d.eyes.size, blink, t, href);
  if (sprited !== undefined) {
    const browFace = pose.face ?? pose.emotion;
    if (!d.brows || !['neutral', 'wide', 'derpy'].includes(browFace)) return sprited;
    const lift = browFace === 'wide' ? 44 : 34;
    return sprited + spots.slice(0, 2).map((s) => `<path d="M ${f(s.x - 17)} ${f(s.y - lift * d.eyes.size + 3)} Q ${f(s.x)} ${f(s.y - lift * d.eyes.size - 7)} ${f(s.x + 17)} ${f(s.y - lift * d.eyes.size + 3)}" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`).join('');
  }
  const rx = 19 * d.eyes.size * (e === 'wide' ? 1.25 : 1);
  const ry = blink ? 2 : 23 * d.eyes.size * (e === 'wide' ? 1.3 : e === 'squint' ? 0.35 : 1);
  return spots
    .map((s, i) => {
      let out = `<ellipse cx="${f(s.x)}" cy="${f(s.y)}" rx="${f(rx)}" ry="${f(ry)}" fill="#fff" stroke="${INK}" stroke-width="5"/>`;
      if (!blink) {
        const dx = e === 'derpy' ? (i % 2 ? 7 : -6) : 6;
        const dy = e === 'derpy' ? (i % 2 ? -7 : 5) : 0;
        const px = s.x + dx;
        const py = s.y + dy;
        const r = Math.min(ry, 9 * d.eyes.size * (e === 'wide' ? 0.7 : 1));
        switch (d.eyes.pupil) {
          case 'slit':
            out += `<ellipse cx="${f(px)}" cy="${f(py)}" rx="${f(r * 0.35)}" ry="${f(Math.min(ry, r * 1.6))}" fill="${INK}"/>`;
            break;
          case 'spiral':
            out += `<path d="M ${f(px)} ${f(py)} m -2 0 a 2 2 0 1 1 4 0 a 4 4 0 1 1 -8 0 a 6 6 0 1 1 12 0" fill="none" stroke="${INK}" stroke-width="2.5"/>`;
            break;
          case 'star':
            out += `<polygon points="${Array.from({ length: 10 }, (_, k) => {
              const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
              const rr = k % 2 ? r * 0.45 : r * 1.1;
              return `${f(px + Math.cos(a) * rr)},${f(py + Math.sin(a) * rr)}`;
            }).join(' ')}" fill="${d.palette.accent}" stroke="${INK}" stroke-width="1.5"/>`;
            break;
          default:
            out += `<circle cx="${f(px)}" cy="${f(py)}" r="${f(r)}" fill="${INK}"/><circle cx="${f(px + r * 0.35)}" cy="${f(py - r * 0.35)}" r="${f(r * 0.3)}" fill="#fff"/>`;
        }
      }
      if (d.brows && i < 2) {
        const by = s.y - ry - 12;
        if (e === 'angry') out += `<path d="M ${f(s.x - 18)} ${f(by - (i ? -6 : 6))} L ${f(s.x + 18)} ${f(by + (i ? -6 : 6))}" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`;
        else if (e !== 'squint') out += `<path d="M ${f(s.x - 17)} ${f(by + 3)} Q ${f(s.x)} ${f(by - (e === 'wide' ? 12 : 6))} ${f(s.x + 17)} ${f(by + 3)}" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
      }
      return out;
    })
    .join('');
}

function nose(d: FigureDesign, sk: Skeleton): string {
  const { x, y } = sk.headC;
  const ny = y + sk.headH * 0.08;
  const st = `fill="${shade(d.palette.skin, 0.88)}" stroke="${INK}" stroke-width="4"`;
  switch (d.nose) {
    case 'button':
      return `<ellipse cx="${f(x + 14)}" cy="${f(ny)}" rx="10" ry="8" ${st}/>`;
    case 'long':
      return `<path d="M ${f(x + 4)} ${f(ny - 14)} Q ${f(x + 62)} ${f(ny - 4)} ${f(x + 58)} ${f(ny + 8)} Q ${f(x + 30)} ${f(ny + 12)} ${f(x + 6)} ${f(ny + 6)} Z" ${st}/>`;
    case 'snout':
      return `<rect x="${f(x - 6)}" y="${f(ny - 12)}" width="44" height="28" rx="12" ${st}/><circle cx="${f(x + 8)}" cy="${f(ny + 2)}" r="3.5" fill="${INK}"/><circle cx="${f(x + 24)}" cy="${f(ny + 2)}" r="3.5" fill="${INK}"/>`;
    default:
      return '';
  }
}

function accessory(d: FigureDesign, sk: Skeleton, t: number): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const top = y - sk.headH / 2;
  switch (d.accessory) {
    case 'antennae':
      return [-1, 1].map((s) => {
        const sway = Math.sin(t * 3 + s) * 7;
        return `<path d="M ${f(x + s * w * 0.35)} ${f(top + 8)} Q ${f(x + s * w * 0.5)} ${f(top - 40)} ${f(x + s * w * 0.7 + sway)} ${f(top - 70)}" fill="none" stroke="${INK}" stroke-width="5"/>
          <circle cx="${f(x + s * w * 0.7 + sway)}" cy="${f(top - 70)}" r="11" fill="${d.palette.accent}" stroke="${INK}" stroke-width="4"/>`;
      }).join('');
    case 'tophat':
      return `<rect x="${f(x - w * 0.8)}" y="${f(top - 12)}" width="${f(w * 1.6)}" height="16" rx="5" fill="#222" stroke="${INK}" stroke-width="3"/>
        <rect x="${f(x - w * 0.5)}" y="${f(top - 95)}" width="${f(w)}" height="86" rx="5" fill="#222" stroke="${INK}" stroke-width="3"/>
        <rect x="${f(x - w * 0.5)}" y="${f(top - 30)}" width="${f(w)}" height="11" fill="${d.palette.accent}"/>`;
    case 'halo':
      return `<ellipse cx="${x}" cy="${f(top - 34 + Math.sin(t * 2) * 4)}" rx="${f(w * 0.75)}" ry="14" fill="none" stroke="${d.palette.accent}" stroke-width="9" opacity="0.9"/>`;
    case 'visor':
      return `<rect x="${f(x - w * 0.95)}" y="${f(y - sk.headH * 0.28)}" width="${f(w * 1.9)}" height="${f(sk.headH * 0.3)}" rx="16" fill="#4cc9f0" opacity="0.45" stroke="${INK}" stroke-width="4"/>`;
    default:
      return '';
  }
}

function body(d: FigureDesign, sk: Skeleton): string {
  const { hipY, torsoH, torsoW } = sk;
  const top = hipY - torsoH;
  const w = torsoW / 2;
  const st = `fill="${d.palette.outfit}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"`;
  const neck = `<rect x="-16" y="${f(top - 22)}" width="32" height="34" fill="${d.palette.skin}" stroke="${INK}" stroke-width="5"/>`;
  let shape: string;
  switch (d.body.shape) {
    case 'pear':
      shape = `<path d="M ${f(-w * 0.6)} ${f(top)} Q 0 ${f(top - 14)} ${f(w * 0.6)} ${f(top)} Q ${f(w * 1.25)} ${f(hipY - 10)} ${f(w)} ${f(hipY + 8)} L ${f(-w)} ${f(hipY + 8)} Q ${f(-w * 1.25)} ${f(hipY - 10)} ${f(-w * 0.6)} ${f(top)} Z" ${st}/>`;
      break;
    case 'bean':
      shape = `<ellipse cx="0" cy="${f(hipY - torsoH / 2 + 6)}" rx="${f(w)}" ry="${f(torsoH / 2 + 10)}" ${st}/>`;
      break;
    case 'robe':
      shape = `<path d="M ${f(-w * 0.75)} ${f(top)} Q 0 ${f(top - 14)} ${f(w * 0.75)} ${f(top)} Q ${f(w * 1.1)} ${f(hipY - 20)} ${f(w * 1.35)} 0 L ${f(-w * 1.35)} 0 Q ${f(-w * 1.1)} ${f(hipY - 20)} ${f(-w * 0.75)} ${f(top)} Z" ${st}/>`;
      break;
    default:
      shape = `<rect x="${f(-w)}" y="${f(top)}" width="${f(w * 2)}" height="${f(torsoH + 8)}" rx="${f(w * 0.45)}" ${st}/>
        <rect x="${f(-w + 4)}" y="${f(hipY - 18)}" width="${f(w * 2 - 8)}" height="12" fill="${d.palette.accent}"/>`;
  }
  return neck + shape;
}

function legs(d: FigureDesign, sk: Skeleton, pose: Pose, t: number, which: 'B' | 'F', href?: (file: string) => string): string {
  if (d.legs === 'float' || d.body.shape === 'robe') return '';
  if (d.legs === 'tentacles') {
    if (which === 'F') return '';
    return Array.from({ length: 4 }, (_, i) => {
      const bx = -sk.torsoW * 0.35 + i * sk.torsoW * 0.23;
      const sw = Math.sin(t * 4 + i * 1.3) * 16;
      const d1 = `M ${f(bx)} ${f(sk.hipY)} Q ${f(bx + sw)} ${f(sk.hipY / 2)} ${f(bx - sw * 0.5 + (i - 1.5) * 12)} -4`;
      return `<path d="${d1}" fill="none" stroke="${INK}" stroke-width="${f(sk.thick + 8)}" stroke-linecap="round"/><path d="${d1}" fill="none" stroke="${d.palette.skin}" stroke-width="${f(sk.thick)}" stroke-linecap="round"/>`;
    }).join('');
  }
  const hip = which === 'B' ? sk.hipB : sk.hipF;
  const knee = which === 'B' ? sk.kneeB : sk.kneeF;
  const foot = which === 'B' ? sk.footB : sk.footF;
  const pants = which === 'B' ? shade(d.palette.accent, 0.8) : d.palette.accent;
  return limbPath(hip, knee, foot, pants, sk.thick) + shoe(d, pose, knee, foot, which, sk.thick * 3.6, t, href);
}

/** Cartoon glove from the shared sprite library, aimed along the forearm (elbow → hand). */
export function glove(pose: Pose, from: P, h: P, which: 'B' | 'F', size: number, t: number, href?: (file: string) => string): string {
  const sheet = sprite('gloves');
  const shape = (which === 'B' ? pose.handB : pose.handF) ?? 'open';
  const rot = (Math.atan2(h.y - from.y, h.x - from.x) * 180) / Math.PI - 90;
  return drawSprite(sheet, { x: h.x, y: h.y, size, row: sheet.rowNames!.indexOf(shape), col: spriteCol(sheet, t), rot, ax: 0.5, ay: 0.2, href });
}

function arm(d: FigureDesign, sk: Skeleton, pose: Pose, which: 'B' | 'F', t: number, href?: (file: string) => string): string {
  const s = which === 'B' ? sk.shoulderB : sk.shoulderF;
  const e = which === 'B' ? sk.elbowB : sk.elbowF;
  const h = which === 'B' ? sk.handB : sk.handF;
  const color = which === 'B' ? shade(d.palette.outfit, 0.82) : d.palette.outfit;
  return limbPath(s, e, h, color, sk.thick * 0.9) + glove(pose, e, h, which, sk.thick * 4.2, t, href);
}

function aura(d: FigureDesign, sk: Skeleton, pose: Pose, t: number, uid: string): string {
  const cy = (sk.headC.y + sk.hipY) / 2;
  const r = Math.max(sk.torsoH, sk.headH) * 1.3;
  const glow = d.aura === 'glow' || pose.glow > 0
    ? `<defs><radialGradient id="aura-${uid}"><stop offset="0" stop-color="${d.palette.accent}" stop-opacity="${f(0.55 + pose.glow * 0.4)}"/><stop offset="1" stop-color="${d.palette.accent}" stop-opacity="0"/></radialGradient></defs>
      <circle cx="0" cy="${f(cy)}" r="${f(r * (1 + pose.glow * 0.4))}" fill="url(#aura-${uid})"/>`
    : '';
  if (d.aura === 'sparkles') {
    return glow + Array.from({ length: 7 }, (_, i) => {
      const a = t * 0.8 + (i / 7) * Math.PI * 2;
      const px = Math.cos(a) * r * 0.9;
      const py = cy + Math.sin(a * 1.3) * r * 0.8;
      const s = 6 + (i % 3) * 3;
      return `<path d="M ${f(px)} ${f(py - s)} L ${f(px + s * 0.3)} ${f(py)} L ${f(px)} ${f(py + s)} L ${f(px - s * 0.3)} ${f(py)} Z M ${f(px - s)} ${f(py)} L ${f(px)} ${f(py + s * 0.3)} L ${f(px + s)} ${f(py)} L ${f(px)} ${f(py - s * 0.3)} Z" fill="${d.palette.accent}"/>`;
    }).join('');
  }
  if (d.aura === 'rings') {
    return glow + [0, 1].map((i) => `<ellipse cx="0" cy="${f(cy)}" rx="${f(r * (0.9 + i * 0.25))}" ry="${f(r * 0.22)}" fill="none" stroke="${d.palette.accent}" stroke-width="4" opacity="0.7" transform="rotate(${f(Math.sin(t + i) * 18 + (i ? 20 : -15))} 0 ${f(cy)})"/>`).join('');
  }
  return glow;
}

/** Full figure as SVG in stage coordinates. */
export function renderFigure(d: FigureDesign, pose: Pose, t: number, uid: string, phase = 0, href?: (file: string) => string, key?: KeyLight): string {
  if (d.style === 'cutout') return renderCutout(d, pose, t, uid, phase, href);
  if (d.style === 'rig') return renderRig(d, pose, uid, pivotY(pose, skeleton(d, pose)), key);
  const sk = skeleton(d, pose);
  const mouthStyle = byId(MOUTH_STYLES, d.mouth);
  const ms = 0.48 * d.head.w;
  const mouth = `<g transform="translate(${f(sk.headC.x + 10)} ${f(sk.headC.y + sk.headH * 0.27)}) scale(${f(ms)})">${mouthStyle.render(pose.mouth, uid)}</g>`;
  const headGroup = `<g transform="rotate(${f(pose.headTilt)} ${f(sk.headC.x)} ${f(sk.headC.y + sk.headH / 2)})">
    ${d.hair === 'tentacles' ? hair(d, sk, t) : ''}${ears(d, sk)}${headShape(d, sk, t)}${d.hair !== 'tentacles' ? hair(d, sk, t) : ''}
    ${eyes(d, sk, pose, t, phase, href)}${nose(d, sk)}${mouth}${accessory(d, sk, t)}</g>`;
  const backpack = d.accessory === 'backpack'
    ? `<rect x="${f(-sk.torsoW * 0.75)}" y="${f(sk.hipY - sk.torsoH + 10)}" width="${f(sk.torsoW * 0.5)}" height="${f(sk.torsoH * 0.7)}" rx="12" fill="${d.palette.accent}" stroke="${INK}" stroke-width="5"/>`
    : '';
  const py = pivotY(pose, sk);
  return `<g transform="translate(${f(pose.x)} ${f(pose.y)}) scale(${f(pose.scale * pose.facing)} ${f(pose.scale)}) rotate(${f(pose.rot)} 0 ${f(py)})" opacity="${f(pose.alpha)}">
    ${aura(d, sk, pose, t, uid)}${backpack}${arm(d, sk, pose, 'B', t, href)}${legs(d, sk, pose, t, 'B', href)}${legs(d, sk, pose, t, 'F', href)}${body(d, sk)}${headGroup}${arm(d, sk, pose, 'F', t, href)}
  </g>`;
}

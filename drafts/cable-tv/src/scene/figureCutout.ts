/**
 * Construction-paper cutout figures: flat paper shapes with thin dark edges, huge heads, two big eyes
 * that touch, mitten hands and rigid limbs. The paper look (offset shadow + grain) is applied by
 * filters defined in render.ts.
 */
import { byId } from '../assets/manifest';
import { MOUTH_STYLES } from '../components/mouth/mouthStyles';
import { pivotY, skeleton, type FigureDesign, type P, type Pose, type Skeleton } from './design';
import { glove, shoe, spriteEyes } from './figure';

const f = (n: number) => n.toFixed(1);
const EDGE = '#1d1d1d';
const ew = 'stroke="#1d1d1d" stroke-width="2.6" stroke-linejoin="round"';

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

/** a paper strip between two points (rigid limb) */
function strip(a: P, b: P, w: number, fill: string): string {
  return `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${EDGE}" stroke-width="${f(w + 5)}" stroke-linecap="round"/>
    <line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${fill}" stroke-width="${f(w)}" stroke-linecap="round"/>`;
}

function head(d: FigureDesign, sk: Skeleton, t: number): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const h = sk.headH / 2;
  const st = `fill="${d.palette.skin}" ${ew}`;
  switch (d.head.shape) {
    case 'oval':
      return `<ellipse cx="${x}" cy="${f(y)}" rx="${f(w * 0.86)}" ry="${f(h * 1.05)}" ${st}/>`;
    case 'square':
      return `<rect x="${f(x - w)}" y="${f(y - h)}" width="${f(w * 2)}" height="${f(h * 2)}" rx="${f(w * 0.42)}" ${st}/>`;
    case 'pear':
      return `<path d="M ${f(x)} ${f(y - h)} C ${f(x + w * 0.75)} ${f(y - h)} ${f(x + w * 0.7)} ${f(y - h * 0.15)} ${f(x + w)} ${f(y + h * 0.4)} C ${f(x + w * 1.05)} ${f(y + h)} ${f(x - w * 1.05)} ${f(y + h)} ${f(x - w)} ${f(y + h * 0.4)} C ${f(x - w * 0.7)} ${f(y - h * 0.15)} ${f(x - w * 0.75)} ${f(y - h)} ${f(x)} ${f(y - h)} Z" ${st}/>`;
    case 'bean':
      return `<path d="M ${f(x - w)} ${f(y)} C ${f(x - w)} ${f(y - h * 1.35)} ${f(x + w * 1.1)} ${f(y - h * 1.2)} ${f(x + w)} ${f(y)} C ${f(x + w * 0.95)} ${f(y + h * 0.9)} ${f(x - w)} ${f(y + h * 1.1)} ${f(x - w)} ${f(y)} Z" ${st}/>`;
    case 'triangle':
      return `<path d="M ${f(x - w)} ${f(y - h * 0.75)} Q ${f(x)} ${f(y - h * 1.15)} ${f(x + w)} ${f(y - h * 0.75)} Q ${f(x + w * 0.55)} ${f(y + h * 0.7)} ${f(x)} ${f(y + h)} Q ${f(x - w * 0.55)} ${f(y + h * 0.7)} ${f(x - w)} ${f(y - h * 0.75)} Z" ${st}/>`;
    case 'blob': {
      const pts = Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        const r = 1 + Math.sin(a * 3 + t * 2) * 0.05;
        return `${f(x + Math.cos(a) * w * r)},${f(y + Math.sin(a) * h * r)}`;
      });
      return `<polygon points="${pts.join(' ')}" ${st}/>`;
    }
    default:
      // the classic paper head: wider than tall, flat-ish bottom
      return `<path d="M ${f(x - w)} ${f(y + h * 0.1)} C ${f(x - w)} ${f(y - h * 1.3)} ${f(x + w)} ${f(y - h * 1.3)} ${f(x + w)} ${f(y + h * 0.1)} C ${f(x + w)} ${f(y + h * 1.05)} ${f(x - w)} ${f(y + h * 1.05)} ${f(x - w)} ${f(y + h * 0.1)} Z" ${st}/>`;
  }
}

function eyes(d: FigureDesign, sk: Skeleton, pose: Pose, t: number, phase: number, href?: (file: string) => string): string {
  const { x, y } = sk.headC;
  const e = pose.emotion;
  const rx = 23 * d.eyes.size * d.head.w * (e === 'wide' ? 1.12 : 1);
  const ry = 28 * d.eyes.size * (e === 'wide' ? 1.15 : 1);
  const ey = y - sk.headH * 0.1;
  const cx = x + 8;
  const spots: P[] =
    d.eyes.count === 1 ? [{ x: cx, y: ey }] : d.eyes.count === 2 ? [{ x: cx - rx * 0.92 * d.eyes.spacing, y: ey }, { x: cx + rx * 0.92 * d.eyes.spacing, y: ey }] : [{ x: cx - rx * 0.95, y: ey + 6 }, { x: cx + rx * 0.95, y: ey + 6 }, { x: cx, y: ey - ry * 1.5 }];
  const scale = d.eyes.count === 1 ? 1.35 : 1;
  const blink = (t + phase * 1.7) % 3.4 < 0.1;
  const lid = shade(d.palette.skin, 0.92);
  const sprited = spriteEyes(d, pose, spots, 83 * d.eyes.size * scale, blink, t, href);
  if (sprited !== undefined) return sprited;
  return spots
    .map((s, i) => {
      const erx = rx * scale;
      const ery = ry * scale;
      let out = `<ellipse cx="${f(s.x)}" cy="${f(s.y)}" rx="${f(erx)}" ry="${f(ery)}" fill="#fff" ${ew}/>`;
      if (blink) return out + `<ellipse cx="${f(s.x)}" cy="${f(s.y)}" rx="${f(erx + 1)}" ry="${f(ery + 1)}" fill="${lid}" ${ew}/><path d="M ${f(s.x - erx)} ${f(s.y)} Q ${f(s.x)} ${f(s.y + 6)} ${f(s.x + erx)} ${f(s.y)}" fill="none" stroke="${EDGE}" stroke-width="2.6"/>`;
      // pupils: tiny dots that look toward where the character faces; derpy ones wander off
      const pr = 5 * d.eyes.size * scale * (e === 'wide' ? 0.8 : 1);
      const dx = e === 'derpy' ? (i % 2 ? erx * 0.45 : -erx * 0.4) : i === 0 && d.eyes.count === 2 ? erx * 0.42 : erx * 0.3;
      const dy = e === 'derpy' ? (i % 2 ? -ery * 0.3 : ery * 0.25) : 0;
      if (d.eyes.pupil === 'slit') out += `<ellipse cx="${f(s.x + dx)}" cy="${f(s.y + dy)}" rx="${f(pr * 0.5)}" ry="${f(pr * 2.2)}" fill="${EDGE}"/>`;
      else if (d.eyes.pupil === 'star') out += `<circle cx="${f(s.x + dx)}" cy="${f(s.y + dy)}" r="${f(pr * 1.3)}" fill="${d.palette.accent}" stroke="${EDGE}" stroke-width="1.5"/>`;
      else if (d.eyes.pupil === 'spiral') out += `<path d="M ${f(s.x + dx)} ${f(s.y + dy)} m -2 0 a 2 2 0 1 1 4 0 a 4 4 0 1 1 -8 0 a 6 6 0 1 1 12 0" fill="none" stroke="${EDGE}" stroke-width="2"/>`;
      else out += `<circle cx="${f(s.x + dx)}" cy="${f(s.y + dy)}" r="${f(pr)}" fill="${EDGE}"/>`;
      // eyelids carry the emotion, like paper flaps laid over the eye
      const inner = i === 0 ? 1 : -1;
      if (e === 'angry' && i < 2) out += `<path d="M ${f(s.x - erx - 2)} ${f(s.y - ery - 4)} L ${f(s.x + erx + 2)} ${f(s.y - ery - 4)} L ${f(s.x + inner * erx)} ${f(s.y - ery * 0.15)} Z" fill="${lid}" ${ew}/>`;
      if (e === 'squint') out += `<path d="M ${f(s.x - erx - 1)} ${f(s.y - ery - 2)} L ${f(s.x + erx + 1)} ${f(s.y - ery - 2)} L ${f(s.x + erx + 1)} ${f(s.y - ery * 0.1)} Q ${f(s.x)} ${f(s.y + ery * 0.15)} ${f(s.x - erx - 1)} ${f(s.y - ery * 0.1)} Z" fill="${lid}" ${ew}/>`;
      if (d.brows && i < 2 && e !== 'angry' && e !== 'squint') {
        const by = s.y - ery - (e === 'wide' ? 16 : 9);
        out += `<path d="M ${f(s.x - erx * 0.7)} ${f(by + 3)} Q ${f(s.x)} ${f(by - 4)} ${f(s.x + erx * 0.7)} ${f(by + 3)}" fill="none" stroke="${EDGE}" stroke-width="4.5" stroke-linecap="round"/>`;
      }
      return out;
    })
    .join('');
}

function mouth(d: FigureDesign, sk: Skeleton, pose: Pose, uid: string): string {
  const { x, y } = sk.headC;
  const my = y + sk.headH * 0.27;
  const mx = x + 10;
  // creature mouths keep their own renderer; humanoid ones become paper mouths
  if (['beak', 'iris', 'muppet_flap'].includes(d.mouth)) {
    return `<g transform="translate(${f(mx)} ${f(my)}) scale(${f(0.42 * d.head.w)})">${byId(MOUTH_STYLES, d.mouth).render(pose.mouth, uid)}</g>`;
  }
  const m = pose.mouth;
  const w = 24 * (0.75 + 0.6 * m.width) * (1 - 0.45 * m.round) * d.head.w;
  if (m.open < 0.1) {
    const curve = d.mouth === 'big_grin' ? 10 : pose.emotion === 'angry' ? -6 : pose.emotion === 'squint' ? -2 : 4;
    return `<path d="M ${f(mx - w)} ${f(my)} Q ${f(mx)} ${f(my + curve)} ${f(mx + w)} ${f(my)}" fill="none" stroke="${EDGE}" stroke-width="3.2" stroke-linecap="round"/>`;
  }
  const h = 6 + 34 * m.open;
  const top = my - h * 0.25;
  const path = d.mouth === 'big_grin'
    ? `M ${f(mx - w * 1.2)} ${f(top)} L ${f(mx + w * 1.2)} ${f(top)} Q ${f(mx + w)} ${f(top + h)} ${f(mx)} ${f(top + h)} Q ${f(mx - w)} ${f(top + h)} ${f(mx - w * 1.2)} ${f(top)} Z`
    : `M ${f(mx - w)} ${f(top + h * 0.3)} Q ${f(mx - w)} ${f(top)} ${f(mx)} ${f(top)} Q ${f(mx + w)} ${f(top)} ${f(mx + w)} ${f(top + h * 0.3)} Q ${f(mx + w * 0.9)} ${f(top + h)} ${f(mx)} ${f(top + h)} Q ${f(mx - w * 0.9)} ${f(top + h)} ${f(mx - w)} ${f(top + h * 0.3)} Z`;
  const teeth = m.open > 0.3 ? `<rect x="${f(mx - w * 0.8)}" y="${f(top + 1)}" width="${f(w * 1.6)}" height="${f(Math.min(8, h * 0.25))}" fill="#fff"/>` : '';
  const tongue = m.open > 0.45 ? `<ellipse cx="${f(mx + 2)}" cy="${f(top + h * 0.78)}" rx="${f(w * 0.5)}" ry="${f(h * 0.18)}" fill="#e05a6f"/>` : '';
  return `<clipPath id="pm-${uid}"><path d="${path}"/></clipPath><path d="${path}" fill="#3b0d14"/><g clip-path="url(#pm-${uid})">${teeth}${tongue}</g><path d="${path}" fill="none" ${ew}/>`;
}

function nose(d: FigureDesign, sk: Skeleton): string {
  const { x, y } = sk.headC;
  const ny = y + sk.headH * 0.1;
  const c = shade(d.palette.skin, 0.86);
  switch (d.nose) {
    case 'button':
      return `<circle cx="${f(x + 12)}" cy="${f(ny)}" r="6" fill="${c}" ${ew}/>`;
    case 'long':
      return `<path d="M ${f(x + 8)} ${f(ny - 10)} L ${f(x + 40)} ${f(ny + 4)} L ${f(x + 8)} ${f(ny + 8)} Z" fill="${c}" ${ew}/>`;
    case 'snout':
      return `<rect x="${f(x - 4)}" y="${f(ny - 9)}" width="34" height="20" rx="9" fill="${c}" ${ew}/><circle cx="${f(x + 7)}" cy="${f(ny + 1)}" r="2.6" fill="${EDGE}"/><circle cx="${f(x + 19)}" cy="${f(ny + 1)}" r="2.6" fill="${EDGE}"/>`;
    default:
      return '';
  }
}

function ears(d: FigureDesign, sk: Skeleton): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const st = `fill="${d.palette.skin}" ${ew}`;
  if (d.ears === 'round') return [-1, 1].map((s) => `<ellipse cx="${f(x + s * w * 0.98)}" cy="${f(y + 4)}" rx="${f(w * 0.16)}" ry="${f(w * 0.22)}" ${st}/>`).join('');
  if (d.ears === 'pointy') return [-1, 1].map((s) => `<polygon points="${f(x + s * w * 0.88)},${f(y - 18)} ${f(x + s * w * 1.45)},${f(y - 52)} ${f(x + s * w * 0.95)},${f(y + 16)}" ${st}/>`).join('');
  return '';
}

function hairAndHat(d: FigureDesign, sk: Skeleton, t: number): string {
  const { x, y } = sk.headC;
  const w = sk.headW / 2;
  const h = sk.headH / 2;
  const top = y - h * 0.95;
  const hc = d.palette.hair;
  const st = `fill="${hc}" ${ew}`;
  let hair = '';
  switch (d.hair) {
    case 'spiky': {
      const pts = Array.from({ length: 9 }, (_, i) => `${f(x - w * 0.9 + (i / 8) * w * 1.8)},${f(i % 2 ? top - 30 : top + 8)}`);
      hair = `<polygon points="${f(x - w * 0.95)},${f(top + 26)} ${pts.join(' ')} ${f(x + w * 0.95)},${f(top + 26)}" ${st}/>`;
      break;
    }
    case 'curly':
      hair = Array.from({ length: 8 }, (_, i) => `<circle cx="${f(x - w * 0.85 + (i / 7) * w * 1.7)}" cy="${f(top + 10 - Math.sin((i / 7) * Math.PI) * 14)}" r="${f(w * 0.2)}" ${st}/>`).join('');
      break;
    case 'bowl':
      hair = `<path d="M ${f(x - w * 1.02)} ${f(y - h * 0.05)} C ${f(x - w * 1.05)} ${f(top - 30)} ${f(x + w * 1.05)} ${f(top - 30)} ${f(x + w * 1.02)} ${f(y - h * 0.05)} L ${f(x + w * 0.7)} ${f(y - h * 0.35)} L ${f(x - w * 0.7)} ${f(y - h * 0.35)} Z" ${st}/>`;
      break;
    case 'mohawk': {
      const pts = Array.from({ length: 5 }, (_, i) => `${f(x - w * 0.25 + i * w * 0.12)},${f(top - 42 - (i % 2) * 10)} ${f(x - w * 0.2 + i * w * 0.12)},${f(top + 4)}`);
      hair = `<polygon points="${f(x - w * 0.28)},${f(top + 6)} ${pts.join(' ')}" ${st}/>`;
      break;
    }
    case 'tentacles':
      hair = Array.from({ length: 5 }, (_, i) => {
        const bx = x - w * 0.55 + i * w * 0.27;
        const sw = Math.sin(t * 3 + i) * 10;
        const p = `M ${f(bx)} ${f(top + 12)} Q ${f(bx + sw)} ${f(top - 30)} ${f(bx - sw * 0.5)} ${f(top - 58)}`;
        return `<path d="${p}" fill="none" stroke="${EDGE}" stroke-width="15" stroke-linecap="round"/><path d="${p}" fill="none" stroke="${hc}" stroke-width="10" stroke-linecap="round"/>`;
      }).join('');
      break;
  }
  let hat = '';
  const acc = d.palette.accent;
  switch (d.accessory) {
    case 'beanie':
      hair = '';
      hat = `<path d="M ${f(x - w * 0.98)} ${f(y - h * 0.32)} C ${f(x - w)} ${f(top - 34)} ${f(x + w)} ${f(top - 34)} ${f(x + w * 0.98)} ${f(y - h * 0.32)} Z" fill="${d.palette.outfit}" ${ew}/>
        <rect x="${f(x - w * 1.02)}" y="${f(y - h * 0.42)}" width="${f(w * 2.04)}" height="${f(h * 0.2)}" rx="6" fill="${acc}" ${ew}/>
        <circle cx="${f(x)}" cy="${f(top - 26)}" r="${f(w * 0.17)}" fill="${acc}" ${ew}/>`;
      break;
    case 'cap':
      hat = `<path d="M ${f(x - w * 0.95)} ${f(y - h * 0.38)} C ${f(x - w)} ${f(top - 26)} ${f(x + w)} ${f(top - 26)} ${f(x + w * 0.95)} ${f(y - h * 0.38)} Z" fill="${acc}" ${ew}/>
        <path d="M ${f(x + w * 0.3)} ${f(y - h * 0.4)} Q ${f(x + w * 1.4)} ${f(y - h * 0.48)} ${f(x + w * 1.45)} ${f(y - h * 0.3)} L ${f(x + w * 0.4)} ${f(y - h * 0.3)} Z" fill="${shade(acc, 0.8)}" ${ew}/>`;
      break;
    case 'tophat':
      hat = `<rect x="${f(x - w * 0.75)}" y="${f(top - 6)}" width="${f(w * 1.5)}" height="13" rx="4" fill="#222" ${ew}/><rect x="${f(x - w * 0.48)}" y="${f(top - 78)}" width="${f(w * 0.96)}" height="74" rx="4" fill="#222" ${ew}/><rect x="${f(x - w * 0.48)}" y="${f(top - 22)}" width="${f(w * 0.96)}" height="10" fill="${acc}"/>`;
      break;
    case 'antennae':
      hat = [-1, 1].map((s) => {
        const sway = Math.sin(t * 3 + s) * 6;
        return `<path d="M ${f(x + s * w * 0.3)} ${f(top + 6)} L ${f(x + s * w * 0.55 + sway)} ${f(top - 52)}" stroke="${EDGE}" stroke-width="4"/><circle cx="${f(x + s * w * 0.55 + sway)}" cy="${f(top - 52)}" r="9" fill="${acc}" ${ew}/>`;
      }).join('');
      break;
    case 'halo':
      hat = `<ellipse cx="${x}" cy="${f(top - 30 + Math.sin(t * 2) * 3)}" rx="${f(w * 0.7)}" ry="12" fill="none" stroke="${EDGE}" stroke-width="12"/><ellipse cx="${x}" cy="${f(top - 30 + Math.sin(t * 2) * 3)}" rx="${f(w * 0.7)}" ry="12" fill="none" stroke="${acc}" stroke-width="7"/>`;
      break;
    case 'visor':
      hat = `<rect x="${f(x - w * 0.95)}" y="${f(y - h * 0.36)}" width="${f(w * 1.9)}" height="${f(h * 0.42)}" rx="14" fill="#4cc9f0" opacity="0.5" ${ew}/>`;
      break;
  }
  return hair + hat;
}

function helmet(d: FigureDesign, sk: Skeleton): string {
  if (d.accessory !== 'helmet') return '';
  const { x, y } = sk.headC;
  const r = Math.max(sk.headW, sk.headH) * 0.62;
  return `<circle cx="${x}" cy="${f(y)}" r="${f(r)}" fill="#bde0fe" fill-opacity="0.22" stroke="${EDGE}" stroke-width="3"/>
    <path d="M ${f(x - r * 0.6)} ${f(y - r * 0.55)} Q ${f(x - r * 0.2)} ${f(y - r * 0.85)} ${f(x + r * 0.25)} ${f(y - r * 0.75)}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity="0.8"/>
    <rect x="${f(x - r * 0.55)}" y="${f(y + r * 0.82)}" width="${f(r * 1.1)}" height="14" rx="5" fill="#adb5bd" ${ew}/>`;
}

function body(d: FigureDesign, sk: Skeleton): string {
  const { hipY, torsoH, torsoW } = sk;
  const top = hipY - torsoH;
  const w = torsoW / 2;
  const o = d.palette.outfit;
  const st = `fill="${o}" ${ew}`;
  const zip = `<line x1="0" y1="${f(top + 10)}" x2="0" y2="${f(hipY)}" stroke="${shade(o, 0.7)}" stroke-width="3"/>
    ${[0.35, 0.6, 0.85].map((k) => `<circle cx="6" cy="${f(top + torsoH * k)}" r="3.5" fill="${d.palette.accent}" stroke="${EDGE}" stroke-width="1.5"/>`).join('')}
    <path d="M ${f(-w * 0.5)} ${f(top + 2)} L 0 ${f(top + 18)} L ${f(w * 0.5)} ${f(top + 2)}" fill="${shade(o, 0.8)}" ${ew}/>`;
  switch (d.body.shape) {
    case 'pear':
      return `<path d="M ${f(-w * 0.62)} ${f(top)} L ${f(w * 0.62)} ${f(top)} Q ${f(w * 1.3)} ${f(hipY - 12)} ${f(w * 1.05)} ${f(hipY + 6)} L ${f(-w * 1.05)} ${f(hipY + 6)} Q ${f(-w * 1.3)} ${f(hipY - 12)} ${f(-w * 0.62)} ${f(top)} Z" ${st}/>${zip}`;
    case 'bean':
      return `<ellipse cx="0" cy="${f(hipY - torsoH / 2 + 6)}" rx="${f(w * 1.02)}" ry="${f(torsoH / 2 + 8)}" ${st}/>${zip}`;
    case 'robe':
      return `<path d="M ${f(-w * 0.7)} ${f(top)} L ${f(w * 0.7)} ${f(top)} L ${f(w * 1.35)} 0 L ${f(-w * 1.35)} 0 Z" ${st}/>
        <path d="M ${f(-w * 0.15)} ${f(top)} L ${f(-w * 0.3)} 0 M ${f(w * 0.15)} ${f(top)} L ${f(w * 0.3)} 0" stroke="${shade(o, 0.75)}" stroke-width="4"/>
        <rect x="${f(-w * 1.35)}" y="-12" width="${f(w * 2.7)}" height="12" fill="${d.palette.accent}" ${ew}/>`;
    default:
      return `<path d="M ${f(-w * 0.82)} ${f(top)} L ${f(w * 0.82)} ${f(top)} L ${f(w)} ${f(hipY + 6)} L ${f(-w)} ${f(hipY + 6)} Z" ${st}/>${zip}`;
  }
}

function legs(d: FigureDesign, sk: Skeleton, pose: Pose, t: number, href?: (file: string) => string): string {
  if (d.legs === 'float' || d.body.shape === 'robe') return '';
  if (d.legs === 'tentacles') {
    return Array.from({ length: 4 }, (_, i) => {
      const bx = -sk.torsoW * 0.36 + i * sk.torsoW * 0.24;
      const sw = Math.sin(t * 4 + i * 1.3) * 10;
      const p = `M ${f(bx)} ${f(sk.hipY)} Q ${f(bx + sw)} ${f(sk.hipY / 2)} ${f(bx - sw * 0.5 + (i - 1.5) * 10)} -3`;
      return `<path d="${p}" fill="none" stroke="${EDGE}" stroke-width="${f(sk.thick + 5)}" stroke-linecap="round"/><path d="${p}" fill="none" stroke="${d.palette.skin}" stroke-width="${f(sk.thick)}" stroke-linecap="round"/>`;
    }).join('');
  }
  const pants = shade(d.palette.accent, 0.75);
  return [
    [sk.hipB, sk.footB],
    [sk.hipF, sk.footF],
  ]
    .map(([h, ft], i) => strip(h, ft, sk.thick * 1.1, pants) + shoe(d, pose, h, ft, i ? 'F' : 'B', sk.thick * 3.4, t, href))
    .join('');
}

function arm(d: FigureDesign, sk: Skeleton, pose: Pose, which: 'B' | 'F', t: number, href?: (file: string) => string): string {
  const s = which === 'B' ? sk.shoulderB : sk.shoulderF;
  const h = which === 'B' ? sk.handB : sk.handF;
  const sleeve = which === 'B' ? shade(d.palette.outfit, 0.88) : d.palette.outfit;
  return strip(s, h, sk.thick, sleeve) + glove(pose, s, h, which, sk.thick * 4, t, href);
}

function aura(d: FigureDesign, sk: Skeleton, pose: Pose, t: number, uid: string): string {
  const cy = (sk.headC.y + sk.hipY) / 2;
  const r = Math.max(sk.torsoH, sk.headH) * (d.aura === 'none' ? 0.85 : 1.1);
  if (d.aura === 'none' && pose.glow <= 0) return '';
  let out = `<defs><radialGradient id="ca-${uid}"><stop offset="0" stop-color="${d.palette.accent}" stop-opacity="${f(0.45 + pose.glow * 0.45)}"/><stop offset="1" stop-color="${d.palette.accent}" stop-opacity="0"/></radialGradient></defs>
    <circle cx="0" cy="${f(cy)}" r="${f(r * (1 + pose.glow * 0.2))}" fill="url(#ca-${uid})"/>`;
  if (d.aura === 'sparkles' || d.aura === 'rings') {
    out += Array.from({ length: 6 }, (_, i) => {
      const a = t * 0.9 + (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * r * 0.85;
      const py = cy + Math.sin(a) * r * 0.35;
      return d.aura === 'sparkles'
        ? `<polygon points="${f(px)},${f(py - 9)} ${f(px + 3)},${f(py)} ${f(px)},${f(py + 9)} ${f(px - 3)},${f(py)}" fill="${d.palette.accent}" ${ew}/>`
        : `<circle cx="${f(px)}" cy="${f(py)}" r="5" fill="${d.palette.accent}" ${ew}/>`;
    }).join('');
  }
  return out;
}

export function renderCutout(d: FigureDesign, pose: Pose, t: number, uid: string, phase: number, href?: (file: string) => string): string {
  const sk = skeleton(d, pose);
  const backpack = d.accessory === 'backpack'
    ? `<rect x="${f(-sk.torsoW * 0.72)}" y="${f(sk.hipY - sk.torsoH + 8)}" width="${f(sk.torsoW * 0.42)}" height="${f(sk.torsoH * 0.75)}" rx="10" fill="${d.palette.accent}" ${ew}/>`
    : '';
  const headGroup = `<g transform="rotate(${f(pose.headTilt)} ${f(sk.headC.x)} ${f(sk.headC.y + sk.headH / 2)})">
    ${ears(d, sk)}${head(d, sk, t)}${hairAndHat(d, sk, t)}${eyes(d, sk, pose, t, phase, href)}${nose(d, sk)}${mouth(d, sk, pose, uid)}${helmet(d, sk)}</g>`;
  return `<g transform="translate(${f(pose.x)} ${f(pose.y)}) scale(${f(pose.scale * pose.facing)} ${f(pose.scale)}) rotate(${f(pose.rot)} 0 ${f(pivotY(pose, sk))})" opacity="${f(pose.alpha)}" filter="url(#paper)">
    ${aura(d, sk, pose, t, uid)}${backpack}${arm(d, sk, pose, 'B', t, href)}${legs(d, sk, pose, t, href)}${body(d, sk)}${headGroup}${arm(d, sk, pose, 'F', t, href)}
  </g>`;
}

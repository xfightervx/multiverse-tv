import { DEFAULT_GIBBERISH, type GibberishVoice, type MouthParams } from '../engine/lipsync';

/** Which MouthParams channels a mouth can physically show. */
export type MouthChannel = 'open' | 'width' | 'round';

export interface MouthStyle {
  id: string;
  label: string;
  channels: MouthChannel[];
  /** voice used when this mouth falls back to gibberish */
  gibberish: GibberishVoice;
  /** force gibberish even if the mouth could articulate (e.g. a creature that just shouldn't talk) */
  forceGibberish?: boolean;
  skin: string;
  /** SVG markup centred on (0,0), roughly 160×120 units */
  render(p: MouthParams, uid: string): string;
}

/**
 * The articulation rule: a mouth may speak real words only if it can form distinct visemes,
 * i.e. it can both spread ("ee") and round ("oo"). Hinges, beaks, sphincters etc. can only
 * open/close, so they speak periodic gibberish instead of a sentence they can't visibly say.
 */
export function canArticulate(style: MouthStyle): boolean {
  return !style.forceGibberish && style.channels.includes('width') && style.channels.includes('round');
}

const f = (n: number) => n.toFixed(1);

/** y of a cubic's control points so that the curve's midpoint lands on `mid` with endpoints at `corner`. */
const cp = (mid: number, corner: number) => (8 * mid - 2 * corner) / 6;

interface LipGeo { w: number; corner: number; up: number; low: number; k: number }

function lipGeometry(p: MouthParams, baseW: number, baseH: number, corner = 0): LipGeo {
  const w = baseW * (1 + 0.5 * (p.width - 0.5)) * (1 - 0.32 * p.round);
  const h = baseH * p.open;
  return { w, corner, up: corner - h * 0.3, low: corner + h * (0.7 + 0.1 * p.round), k: 0.55 + 0.4 * p.round };
}

const innerUpper = (g: LipGeo) =>
  `M ${f(-g.w)} ${f(g.corner)} C ${f(-g.w * g.k)} ${f(cp(g.up, g.corner))} ${f(g.w * g.k)} ${f(cp(g.up, g.corner))} ${f(g.w)} ${f(g.corner)}`;
const innerLowerBack = (g: LipGeo) =>
  `C ${f(g.w * g.k)} ${f(cp(g.low, g.corner))} ${f(-g.w * g.k)} ${f(cp(g.low, g.corner))} ${f(-g.w)} ${f(g.corner)} Z`;
const cavity = (g: LipGeo) => `${innerUpper(g)} ${innerLowerBack(g)}`;

function teethAndTongue(g: LipGeo, uid: string, lowerTeeth: boolean, tall = 10) {
  const span = g.w * 2;
  return `
    <clipPath id="cav-${uid}"><path d="${cavity(g)}"/></clipPath>
    <path d="${cavity(g)}" fill="#3b0b16"/>
    <g clip-path="url(#cav-${uid})">
      <ellipse cx="0" cy="${f(g.low + 6)}" rx="${f(g.w * 0.6)}" ry="${f(Math.max(4, (g.low - g.up) * 0.35))}" fill="#d9606f"/>
      <rect x="${f(-g.w)}" y="${f(g.up - 4)}" width="${f(span)}" height="${f(tall + 4)}" fill="#f4f1ea"/>
      ${lowerTeeth ? `<rect x="${f(-g.w)}" y="${f(g.low - tall + 2)}" width="${f(span)}" height="${f(tall)}" fill="#e9e4d8"/>` : ''}
    </g>`;
}

const classicLips: MouthStyle = {
  id: 'classic_lips',
  label: 'Classic lips',
  channels: ['open', 'width', 'round'],
  gibberish: DEFAULT_GIBBERISH,
  skin: '#f2c29b',
  render(p, uid) {
    const g = lipGeometry(p, 52, 46);
    const tu = 11 * (1 + 0.35 * p.round);
    const tl = 14 * (1 + 0.35 * p.round);
    const c = g.w + 3;
    const u = g.up;
    const upperOuter = `M ${f(-c)} 0 C ${f(-g.w * 0.85)} ${f(u - tu * 0.6)} ${f(-g.w * 0.4)} ${f(u - tu * 1.25)} ${f(-g.w * 0.12)} ${f(u - tu * 1.15)} Q 0 ${f(u - tu * 0.7)} ${f(g.w * 0.12)} ${f(u - tu * 1.15)} C ${f(g.w * 0.4)} ${f(u - tu * 1.25)} ${f(g.w * 0.85)} ${f(u - tu * 0.6)} ${f(c)} 0`;
    const upperLip = `${upperOuter} L ${f(g.w)} 0 C ${f(g.w * g.k)} ${f(cp(g.up, 0))} ${f(-g.w * g.k)} ${f(cp(g.up, 0))} ${f(-g.w)} 0 Z`;
    const lowerLip = `M ${f(-c)} 0 C ${f(-g.w * 0.8)} ${f(cp(g.low + tl, 0))} ${f(g.w * 0.8)} ${f(cp(g.low + tl, 0))} ${f(c)} 0 L ${f(g.w)} 0 ${innerLowerBack(g)}`;
    return `${teethAndTongue(g, uid, false)}
      <path d="${lowerLip}" fill="#c2455a"/>
      <path d="${upperLip}" fill="#a8364b"/>
      <path d="${innerUpper(g)}" fill="none" stroke="#5a1222" stroke-width="1.5" opacity="0.6"/>`;
  },
};

const toonLine: MouthStyle = {
  id: 'toon_line',
  label: 'Toon line',
  channels: ['open', 'width', 'round'],
  gibberish: DEFAULT_GIBBERISH,
  skin: '#8fd3a8',
  render(p, uid) {
    const g = lipGeometry(p, 48, 50);
    if (p.open < 0.04) {
      return `<path d="M ${f(-g.w)} 0 Q 0 ${f(7 - 6 * p.round)} ${f(g.w)} 0" fill="none" stroke="#1b1b1b" stroke-width="5" stroke-linecap="round"/>`;
    }
    return `${teethAndTongue(g, uid, false, 8)}
      <path d="${cavity(g)}" fill="none" stroke="#1b1b1b" stroke-width="5" stroke-linejoin="round"/>`;
  },
};

const bigGrin: MouthStyle = {
  id: 'big_grin',
  label: 'Big grin',
  channels: ['open', 'width', 'round'],
  gibberish: DEFAULT_GIBBERISH,
  skin: '#f7d774',
  render(p, uid) {
    // a grin never fully closes: clenched teeth at rest
    const g = lipGeometry({ ...p, open: 0.22 + 0.78 * p.open }, 70, 55, -10);
    g.up = g.corner + 4 - (g.low - g.corner) * 0.1;
    const teeth = Array.from({ length: 9 }, (_, i) => {
      const x = -g.w + ((i + 1) * 2 * g.w) / 10;
      return `<line x1="${f(x)}" y1="${f(g.up - 6)}" x2="${f(x)}" y2="${f(g.low + 6)}" stroke="#c9c2b0" stroke-width="1.5"/>`;
    }).join('');
    const tall = Math.max(8, (g.low - g.up) * 0.5);
    return `${teethAndTongue(g, uid, true, tall)}
      <g clip-path="url(#cav-${uid})">${teeth}</g>
      <path d="${cavity(g)}" fill="none" stroke="#5c3b0e" stroke-width="5" stroke-linejoin="round"/>`;
  },
};

const muppetFlap: MouthStyle = {
  id: 'muppet_flap',
  label: 'Puppet flap',
  channels: ['open'],
  gibberish: { words: ['gwab'], rate: 5.2, f0: 110 },
  skin: '#e58cc0',
  render(p, uid) {
    const d = 6 + 78 * p.open;
    const path = `M -72 0 Q 0 -10 72 0 C 62 ${f(d * 1.3)} -62 ${f(d * 1.3)} -72 0 Z`;
    return `<clipPath id="cav-${uid}"><path d="${path}"/></clipPath>
      <path d="${path}" fill="#2a0710"/>
      <ellipse cx="0" cy="${f(d * 0.85)}" rx="38" ry="${f(Math.max(3, d * 0.25))}" fill="#e2566f" clip-path="url(#cav-${uid})"/>
      <path d="${path}" fill="none" stroke="#8e1550" stroke-width="8" stroke-linejoin="round"/>`;
  },
};

const beak: MouthStyle = {
  id: 'beak',
  label: 'Beak',
  channels: ['open'],
  gibberish: { words: ['bweep', 'glorp'], rate: 6.5, f0: 260 },
  skin: '#6fb7e8',
  render(p) {
    const o = 36 * p.open;
    return `<polygon points="-32,-4 32,-4 0,${f(40 + o)}" fill="#2a0710"/>
      <polygon points="-30,${f(4 + o)} 30,${f(4 + o)} 0,${f(36 + o)}" fill="#d98a1c" stroke="#7a4a08" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="-44,-22 44,-22 0,${f(30 - 4 * p.open)}" fill="#f0a52a" stroke="#7a4a08" stroke-width="3" stroke-linejoin="round"/>
      <ellipse cx="-12" cy="-12" rx="3" ry="2" fill="#7a4a08"/><ellipse cx="12" cy="-12" rx="3" ry="2" fill="#7a4a08"/>`;
  },
};

const iris: MouthStyle = {
  id: 'iris',
  label: 'Iris sphincter',
  channels: ['open'],
  gibberish: { words: ['mlem', 'blorp'], rate: 4, f0: 85 },
  skin: '#b48ad8',
  render(p) {
    const r = 3 + 26 * p.open;
    const folds = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2 + p.open * 0.6;
      return `<line x1="${f(Math.cos(a) * r)}" y1="${f(Math.sin(a) * r)}" x2="${f(Math.cos(a + 0.5) * 38)}" y2="${f(Math.sin(a + 0.5) * 38)}" stroke="#5b2d7a" stroke-width="2.5" stroke-linecap="round"/>`;
    }).join('');
    const fangs = p.open > 0.3
      ? Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          const ix = Math.cos(a) * (r - 8);
          const iy = Math.sin(a) * (r - 8);
          const px = -Math.sin(a) * 4;
          const py = Math.cos(a) * 4;
          return `<polygon points="${f(x + px)},${f(y + py)} ${f(x - px)},${f(y - py)} ${f(ix)},${f(iy)}" fill="#f4f1ea"/>`;
        }).join('')
      : '';
    return `<circle r="40" fill="#8a52b3" stroke="#4a1f66" stroke-width="4"/>${folds}
      <circle r="${f(r)}" fill="#1a0010"/>${fangs}`;
  },
};

export const MOUTH_STYLES: MouthStyle[] = [classicLips, toonLine, bigGrin, muppetFlap, beak, iris];

/**
 * Episode palette: every rigged scene derives one complementary pair from its set colour, and the cast's
 * clothing is pulled toward it (and clamped: no raw primaries, saturation <= ~0.78, lightness in range), so
 * each episode has one coherent colour script instead of whatever colours the writer picked.
 */
import type { FigureDesign } from '../scene/design';
import { rigDesignOf } from './index';

function toHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function toHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const c = (n: number) => Math.round((l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))) * 255);
  return `#${[c(0), c(8), c(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
const lerpHue = (a: number, b: number, k: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;

/** clamp to the house range: no neon, no raw primaries */
export function tame(hex: string, maxS = 0.78, minL = 0.2, maxL = 0.84): string {
  const [h, s, l] = toHsl(hex);
  return toHex(h, Math.min(s, maxS), Math.max(minL, Math.min(maxL, l)));
}

export function harmonize(designs: FigureDesign[], setWall: string): FigureDesign[] {
  const [wh] = toHsl(setWall);
  const pair = [(wh + 180) % 360, (wh + 150) % 360];
  const out = designs.map((d, i) => harmonizeOne(d, i, pair));
  // the two leads' clothing must not merge: lift the second one's outfit if their values are too close
  const tops = out.map((d) => d.rig?.palette?.top as string | undefined);
  if (tops[0] && tops[1] && Math.abs(toHsl(tops[0])[2] - toHsl(tops[1])[2]) < 0.16) {
    const [h, s2, l] = toHsl(tops[1]);
    out[1] = { ...out[1], rig: { ...out[1].rig, palette: { ...out[1].rig!.palette, top: toHex(h, s2, l < 0.5 ? Math.min(0.72, l + 0.24) : Math.max(0.22, l - 0.24)) } } };
  }
  return out;
}

function harmonizeOne(d: FigureDesign, i: number, pair: number[]): FigureDesign {
  {
    if (d.style !== 'rig') return d;
    const rd = rigDesignOf(d);
    const toward = (hex: string, k: number) => {
      const [h, s, l] = toHsl(hex);
      return toHex(lerpHue(h, pair[i % 2], k), Math.min(s, 0.78), Math.max(0.28, Math.min(0.8, l)));
    };
    const pal = rd.palette;
    // readability: skin and clothing need clearly different values (a dark face on a dark suit disappears)
    const lum = (hex: string) => toHsl(hex)[2];
    let skin = tame(pal.skin, 0.45, 0.32, 0.84);
    let top = toward(pal.top, 0.45);
    if (Math.abs(lum(skin) - lum(top)) < 0.25) {
      const [h, s2, l] = toHsl(skin);
      skin = toHex(h, s2, lum(top) < 0.5 ? Math.min(0.82, lum(top) + 0.32) : Math.max(0.3, lum(top) - 0.3));
      if (Math.abs(lum(skin) - lum(top)) < 0.2) { const [th, ts, tl] = toHsl(top); void l; top = toHex(th, ts, tl > 0.5 ? tl - 0.25 : tl + 0.25); }
    }
    return {
      ...d,
      rig: {
        ...(d.rig ?? {}),
        palette: { ...pal, top, trim: toward(pal.trim, 0.3), bottom: tame(pal.bottom, 0.45), shoes: tame(pal.shoes, 0.5), skin, hair: tame(pal.hair, 0.6), iris: tame(pal.iris), accent: toward(pal.accent, 0.3) },
      },
    };
  }
}

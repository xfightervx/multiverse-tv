/**
 * The narrator's reading room at night: wall + floorboards, a window with the moon, a bookshelf, a floor lamp
 * (the key light), a side table with a candle and a mug, a rug, and the armchair built around the seated
 * figure. House background grammar: flat fills, thin lines in a darker shade of each fill, so the black-lined
 * narrator pops. Static apart from the candle flame and the window's drifting clouds (cheap to re-render).
 */
const f = (n: number) => n.toFixed(1);
function mix(a: string, b: string, k: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${[16, 8, 0].map((s) => c(s).toString(16).padStart(2, '0')).join('')}`;
}
const dark = (hex: string, k = 0.55) => mix(hex, '#000000', 1 - k);
const bl = (fill: string, w = 1.6) => `fill="${fill}" stroke="${dark(fill)}" stroke-width="${w}" stroke-linejoin="round"`;

export interface RoomLayout {
  /** figure ground point and scale on stage */
  x: number;
  y: number;
  scale: number;
  /** seat top, stage y */
  seatY: number;
  /** lamp shade (key light), stage */
  lamp: { x: number; y: number };
}

export function roomLayout(seatHeight: number): RoomLayout {
  const x = 560, y = 652, scale = 1.42;
  return { x, y, scale, seatY: y - seatHeight * scale + 10, lamp: { x: 258, y: 190 } };
}

/** everything behind the narrator */
export function roomBack(L: RoomLayout, t: number, chair = true): string {
  const wall = '#233250', floor = '#4a3428';
  let s = `<defs>
    <radialGradient id="pool" cx="${f(L.lamp.x)}" cy="${f(L.lamp.y + 40)}" r="520" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffcf8a" stop-opacity="0.42"/><stop offset="0.5" stop-color="#ffb060" stop-opacity="0.12"/><stop offset="1" stop-color="#ffb060" stop-opacity="0"/></radialGradient>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0e1630"/><stop offset="1" stop-color="#22305a"/></linearGradient>
  </defs>
  <rect width="1280" height="720" fill="${wall}"/>
  <rect y="0" width="1280" height="26" fill="${dark(wall, 0.8)}"/>`;
  // wallpaper: soft stripes with a small repeating sprig
  for (let x = 0; x < 1280; x += 40) s += `<rect x="${x}" y="26" width="18" height="414" fill="${mix(wall, '#3a4a70', 0.35)}" opacity="0.45"/>`;
  for (let x = 20; x < 1280; x += 80) for (let y = 70; y < 430; y += 90) s += `<path d="M${x} ${y + 10} q 4 -8 0 -16 M${x} ${y + 4} q -5 -2 -7 -7 M${x} ${y + 4} q 5 -2 7 -7" stroke="${mix(wall, '#8a9ac0', 0.25)}" stroke-width="1.2" fill="none"/>`;
  // a small framed painting of hills under a moon, picture rail above
  s += `<line x1="0" y1="64" x2="1280" y2="64" stroke="${dark(wall, 0.7)}" stroke-width="3"/><path d="M712 64 L 752 128 M792 64 L 752 128" stroke="#8a7a60" stroke-width="1"/>
    <g><rect x="700" y="128" width="104" height="130" rx="3" ${bl('#9a7a4a', 2)}/><rect x="712" y="140" width="80" height="106" fill="#2c3d66"/>
    <circle cx="772" cy="160" r="9" fill="#efe4c0"/><path d="M712 222 Q 740 196 766 214 Q 782 204 792 210 L 792 246 L 712 246 Z" fill="#3e5a4a"/><path d="M712 236 Q 746 220 792 232 L 792 246 L 712 246 Z" fill="#2f4638"/></g>`;
  // wainscot + floorboards
  s += `<rect y="440" width="1280" height="120" ${bl('#2c3b5c')}/><line x1="0" y1="452" x2="1280" y2="452" stroke="${dark('#2c3b5c')}" stroke-width="1.4"/>`;
  s += `<rect y="556" width="1280" height="164" fill="${floor}"/>`;
  for (let i = 0; i < 7; i++) { const y = 556 + i * i * 4 + i * 8; s += `<line x1="0" y1="${f(y)}" x2="1280" y2="${f(y)}" stroke="${dark(floor, 0.7)}" stroke-width="1.2"/>`; }
  for (let i = -6; i < 16; i++) s += `<line x1="${f(640 + i * 30)}" y1="556" x2="${f(640 + i * 140)}" y2="720" stroke="${dark(floor, 0.75)}" stroke-width="1"/>`;
  // window with moon, stars and a drifting cloud
  s += `<g><rect x="842" y="96" width="250" height="280" rx="4" ${bl('#6b5446', 2)}/><rect x="858" y="112" width="218" height="248" fill="url(#sky)"/>`;
  for (let i = 0; i < 14; i++) { const sx = 866 + ((i * 97) % 200), sy = 124 + ((i * 53) % 200); s += `<circle cx="${sx}" cy="${sy}" r="${i % 3 ? 1.2 : 2}" fill="#e8ecff" opacity="${f(0.5 + 0.4 * Math.sin(t * 1.3 + i))}"/>`; }
  s += `<circle cx="1014" cy="170" r="30" fill="#f4ecd0"/><circle cx="1026" cy="162" r="27" fill="url(#sky)" opacity="0.0"/><circle cx="1004" cy="178" r="5" fill="#e2d8b8"/><circle cx="1022" cy="160" r="3.5" fill="#e2d8b8"/>`;
  const cx = 860 + ((t * 6) % 260) - 40;
  s += `<clipPath id="win"><rect x="858" y="112" width="218" height="248"/></clipPath><g clip-path="url(#win)"><ellipse cx="${f(cx)}" cy="228" rx="54" ry="13" fill="#3a4672" opacity="0.8"/><ellipse cx="${f(cx + 26)}" cy="220" rx="30" ry="11" fill="#3a4672" opacity="0.8"/></g>`;
  s += `<line x1="967" y1="112" x2="967" y2="360" stroke="#6b5446" stroke-width="7"/><line x1="858" y1="236" x2="1076" y2="236" stroke="#6b5446" stroke-width="7"/><rect x="830" y="370" width="274" height="16" rx="3" ${bl('#7a604f')}/><line x1="862" y1="371" x2="944" y2="371" stroke="#ffd27a" stroke-width="2" stroke-linecap="round" opacity="${f(0.45 + 0.08 * Math.sin(t * 11))}"/>`;
  s += `<path d="M836 92 Q 852 240 828 392 L 808 392 Q 828 240 812 92 Z" ${bl('#7a3f4a')}/><path d="M1098 92 Q 1084 240 1106 392 L 1126 392 Q 1106 240 1120 92 Z" ${bl('#7a3f4a')}/><rect x="800" y="84" width="334" height="10" rx="5" ${bl('#5a4636')}/></g>`;
  // bookshelf
  s += `<g transform="translate(-90 0)"><rect x="40" y="150" width="210" height="410" ${bl('#5a3f30', 2)}/>`;
  const spines = ['#8a4b4b', '#4b6a8a', '#7a7048', '#5d4b7a', '#4b7a62', '#9a6a3a', '#6a4b5a'];
  for (let r = 0; r < 4; r++) {
    const sy = 170 + r * 98;
    s += `<rect x="52" y="${sy + 82}" width="186" height="8" fill="${dark('#5a3f30', 0.7)}"/>`;
    let bx = 58;
    for (let k = 0; bx < 228; k++) {
      const w = 12 + ((k * 7 + r * 5) % 11), h = 58 + ((k * 13 + r * 3) % 22);
      if (k === 3 + r) { s += `<rect x="${bx}" y="${sy + 82 - h + 6}" width="${h}" height="10" transform="rotate(${-8 + r * 3} ${bx} ${sy + 82})" ${bl(spines[(k + r) % 7], 1.2)}/>`; bx += 30; continue; }
      s += `<rect x="${bx}" y="${sy + 82 - h}" width="${w}" height="${h}" ${bl(spines[(k + r * 2) % 7], 1.2)}/>`;
      bx += w + 1;
    }
  }
  s += `</g>`;
  // floor lamp (the key light)
  s += `<g><rect x="${L.lamp.x - 32}" y="636" width="64" height="10" rx="5" ${bl('#3a3030')}/><line x1="${L.lamp.x}" y1="640" x2="${L.lamp.x}" y2="${L.lamp.y + 30}" stroke="#2a2424" stroke-width="5"/>
    <path d="M${L.lamp.x - 56} ${L.lamp.y + 40} L${L.lamp.x - 30} ${L.lamp.y - 30} L${L.lamp.x + 30} ${L.lamp.y - 30} L${L.lamp.x + 56} ${L.lamp.y + 40} Z" ${bl('#e9b872', 2)}/>
    <ellipse cx="${L.lamp.x}" cy="${L.lamp.y + 40}" rx="56" ry="9" fill="#fff0c8"/></g>`;
  s += `<rect width="1280" height="720" fill="url(#pool)"/>`;
  // rug
  s += `<ellipse cx="${f(L.x + 60)}" cy="${f(L.y + 6)}" rx="360" ry="44" ${bl('#7a4652', 2)}/><ellipse cx="${f(L.x + 60)}" cy="${f(L.y + 6)}" rx="320" ry="34" fill="none" stroke="#c99a6a" stroke-width="2" stroke-dasharray="10 8"/>`;
  // side table + candle + mug
  const tx = 870;
  s += `<g><rect x="${tx}" y="500" width="150" height="14" rx="4" ${bl('#7a5a44')}/><rect x="${tx + 12}" y="514" width="10" height="130" ${bl('#6a4a36')}/><rect x="${tx + 128}" y="514" width="10" height="130" ${bl('#6a4a36')}/>
    <rect x="${tx + 30}" y="462" width="18" height="38" ${bl('#efe6d0')}/><rect x="${tx + 22}" y="496" width="34" height="6" rx="3" ${bl('#b08a50')}/>
    <path d="M${tx + 39} ${f(442 + Math.sin(t * 9) * 1.5)} Q ${f(tx + 46 + Math.sin(t * 7) * 2)} 456 ${tx + 39} 462 Q ${f(tx + 32 + Math.sin(t * 8) * 2)} 456 ${tx + 39} ${f(442 + Math.sin(t * 9) * 1.5)} Z" fill="#ffd27a"/>
    <path d="M${tx + 84} 470 h32 v28 q0 6 -6 6 h-20 q-6 0 -6 -6 Z" ${bl('#8aa0b8')}/><path d="M${tx + 116} 476 q12 0 12 9 q0 9 -12 9" fill="none" stroke="${dark('#8aa0b8')}" stroke-width="4"/>
    <path d="M${tx + 94} 462 q-5 -10 2 -18 M${tx + 104} 462 q5 -10 -2 -20" fill="none" stroke="#c8d0e0" stroke-width="1.6" opacity="${f(0.35 + 0.25 * Math.sin(t * 2))}"/></g>`;
  s += `<radialGradient id="candle" cx="${tx + 39}" cy="452" r="140" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffd27a" stop-opacity="${f(0.22 + 0.04 * Math.sin(t * 11))}"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient><rect width="1280" height="720" fill="url(#candle)"/>`;
  return chair ? s + chairBack(L) : s;
}

/** armchair parts behind the figure: back, far arm, seat */
function chairBack(L: RoomLayout): string {
  const c = '#8a5a4a', x = L.x, sy = L.seatY;
  const back = `M${f(x - 118)} ${f(sy + 6)} Q ${f(x - 150)} ${f(sy - 150)} ${f(x - 128)} ${f(sy - 300)} Q ${f(x - 60)} ${f(sy - 340)} ${f(x + 8)} ${f(sy - 300)} Q ${f(x - 10)} ${f(sy - 150)} ${f(x + 0)} ${f(sy + 6)} Z`;
  const farArm = `M${f(x - 110)} ${f(sy - 118)} Q ${f(x - 10)} ${f(sy - 142)} ${f(x + 86)} ${f(sy - 128)} Q ${f(x + 124)} ${f(sy - 112)} ${f(x + 104)} ${f(sy - 84)} Q ${f(x + 96)} ${f(sy - 40)} ${f(x + 90)} ${f(sy + 4)} L ${f(x - 100)} ${f(sy - 30)} Z`;
  const seat = `M${f(x - 120)} ${f(sy - 6)} Q ${f(x - 10)} ${f(sy - 22)} ${f(x + 84)} ${f(sy - 10)} Q ${f(x + 98)} ${f(sy + 10)} ${f(x + 88)} ${f(sy + 34)} L ${f(x - 122)} ${f(sy + 40)} Z`;
  const skirt = `M${f(x - 122)} ${f(sy + 36)} L ${f(x + 88)} ${f(sy + 32)} L ${f(x + 84)} ${f(L.y - 26)} L ${f(x - 116)} ${f(L.y - 22)} Z`;
  const legs = [x - 108, x + 70].map((lx) => `<rect x="${f(lx)}" y="${f(L.y - 26)}" width="12" height="24" ${bl('#4a3428')}/>`).join('');
  return `<g>${legs}<path d="${skirt}" ${bl(dark(c, 0.85), 2)}/><path d="${back}" ${bl(c, 2.2)}/><path d="${farArm}" ${bl(dark(c, 0.8), 2)}/><path d="${seat}" ${bl(mix(c, '#ffd0a0', 0.12), 2)}/>
    <path d="M${f(x - 96)} ${f(sy - 270)} Q ${f(x - 60)} ${f(sy - 290)} ${f(x - 20)} ${f(sy - 268)}" fill="none" stroke="${dark(c)}" stroke-width="1.4"/></g>`;
}

/** in front of the figure: vignette only (a near armrest would hide the lap, where every gesture starts) */
export function roomFront(_L: RoomLayout): string {
  return `<defs><radialGradient id="vig" cx="640" cy="380" r="820" gradientUnits="userSpaceOnUse"><stop offset="0.55" stop-color="#05060c" stop-opacity="0"/><stop offset="1" stop-color="#05060c" stop-opacity="0.6"/></radialGradient></defs><rect width="1280" height="720" fill="url(#vig)"/>`;
}

/** mid-ground, in front of the haze: a broad-leaf floor plant (rubber-plant style) between the chair and the window */
export function roomMid(L: RoomLayout): string {
  const x = L.x + 610, y = L.y - 8;
  // wide oval leaves on short stems off one trunk (fan-shaped narrow leaves read as the wrong plant)
  const leaf = (sx: number, sy: number, a: number, l: number, c: string) => {
    const r = (a * Math.PI) / 180, ux = Math.sin(r), uy = -Math.cos(r), nx = -uy, ny = ux;
    const ex = sx + ux * l, ey = sy + uy * l, w = l * 0.36;
    const m1x = sx + ux * l * 0.5 + nx * w, m1y = sy + uy * l * 0.5 + ny * w, m2x = sx + ux * l * 0.5 - nx * w, m2y = sy + uy * l * 0.5 - ny * w;
    return `<path d="M${f(sx)} ${f(sy)} Q ${f(m1x)} ${f(m1y)} ${f(ex)} ${f(ey)} Q ${f(m2x)} ${f(m2y)} ${f(sx)} ${f(sy)} Z" ${bl(c, 1.6)}/><path d="M${f(sx)} ${f(sy)} L ${f(sx + ux * l * 0.85)} ${f(sy + uy * l * 0.85)}" stroke="${dark(c, 0.7)}" stroke-width="1.2"/>`;
  };
  let s = `<path d="M${x - 34} ${y - 70} L ${x + 34} ${y - 70} L ${x + 26} ${y} L ${x - 26} ${y} Z" ${bl('#7e5a46', 2)}/><rect x="${x - 38}" y="${y - 78}" width="76" height="12" rx="4" ${bl('#8a6450', 2)}/>`;
  s += `<path d="M${x} ${y - 74} Q ${x - 6} ${y - 150} ${x + 4} ${y - 230}" stroke="#5a4632" stroke-width="5" fill="none"/>`;
  const L2: [number, number, number, number, string][] = [
    [-8, -96, -78, 74, '#3d5a4a'], [6, -110, 72, 72, '#46624f'], [-4, -132, -52, 70, '#46624f'], [2, -150, 50, 68, '#3d5a4a'],
    [-6, -172, -82, 60, '#4f6b56'], [6, -180, 84, 58, '#3d5a4a'], [-2, -198, -28, 62, '#3d5a4a'], [4, -212, 26, 58, '#46624f'],
    [4, -226, -2, 52, '#4f6b56'],
  ];
  for (const [dx, dy, a, l, c] of L2) s += leaf(x + dx, y + dy, a, l, c);
  return s;
}

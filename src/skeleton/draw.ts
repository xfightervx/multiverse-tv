/** Debug view of the vector skeleton: every bone drawn as a vector (an arrow from joint to joint). */
import { fk, project, type Camera } from './project';
import { BONES, type SkelPose } from './topology';

const CHAIN_COLOR: Record<string, string> = { spine: '#ffd166', head: '#f8f8f2', armL: '#4cc9f0', armR: '#f72585', handL: '#90e0ef', handR: '#ff8fab', legL: '#80ed99', legR: '#c77dff' };
const f = (n: number) => n.toFixed(1);

export function drawSkeleton(pose: SkelPose, cam: Camera, opts: { labels?: boolean } = {}): string {
  const { joints } = fk(pose);
  const P = Object.fromEntries(Object.entries(joints).map(([k, v]) => [k, project(v, cam)]));
  // far bones first
  const order = BONES.map((b, i) => ({ b, i, z: (P[b.from][2] + P[b.to][2]) / 2 })).sort((a, c) => c.z - a.z);
  let out = '';
  for (const { b } of order) {
    const [x1, y1] = P[b.from];
    const [x2, y2] = P[b.to];
    const col = CHAIN_COLOR[b.chain];
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const hand = b.chain.startsWith('hand');
    const w = hand ? 1.6 : b.name === 'gaze' ? 1.4 : 3.2;
    const ah = hand ? 3.5 : 8;
    const tip = `${f(x2)},${f(y2)} ${f(x2 - Math.cos(ang - 0.45) * ah)},${f(y2 - Math.sin(ang - 0.45) * ah)} ${f(x2 - Math.cos(ang + 0.45) * ah)},${f(y2 - Math.sin(ang + 0.45) * ah)}`;
    out += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"${b.name === 'gaze' ? ' stroke-dasharray="4 4"' : ''}/><polygon points="${tip}" fill="${col}"/>`;
  }
  for (const [k, [x, y]] of Object.entries(P)) out += `<circle cx="${f(x)}" cy="${f(y)}" r="${k.includes('.') && /thumb|index|middle|ring|pinky/.test(k) ? 1.4 : 3}" fill="#11131a" stroke="#fff" stroke-width="1"/>`;
  if (opts.labels) for (const b of BONES.filter((x) => !x.chain.startsWith('hand'))) out += `<text x="${f(P[b.to][0] + 5)}" y="${f(P[b.to][1] - 4)}" font-size="9" font-family="monospace" fill="#ccd">${b.name}</text>`;
  // face controls readout
  const fc = pose.face;
  out += Object.entries(fc).map(([k, v], i) => `<g transform="translate(${f(cam.x + 150 * cam.scale)} ${f(cam.y - 200 * cam.scale + i * 14)})"><text font-size="10" font-family="monospace" fill="#aab">${k}</text><rect x="62" y="-8" width="80" height="8" fill="#2a2d3a"/><rect x="${v < 0 ? 102 + v * 40 : 102}" y="-8" width="${f(Math.abs(v) * 40)}" height="8" fill="#ffd166"/></g>`).join('');
  return out;
}

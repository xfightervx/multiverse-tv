import { actorPose, laneY, lightsOut, propState, zeroG, type Beat, type CompiledScene, type SceneActor, type SceneProp, type SceneWorld } from './choreo';
import { skeleton, toStage } from './design';
import { renderFigure } from './figure';
import { composeSet, type SetParams } from './set';
import { actorOverlay, BOIL_DEFS, boilId, fxSprite } from './overlays';
import { RIG_CSS } from '../rig/render';
import { harmonize } from '../rig/palette';
import { compileScene } from './choreo';

/** A finished action scene: everything is recomputed deterministically from these inputs. */
export interface ActionClip {
  kind: 'action';
  version: 2;
  id: string;
  title: string;
  logline: string;
  duration: number;
  targetSeconds: number;
  audio: string;
  /** visual style; cutout = construction-paper look with 12 fps stop-motion stepping */
  style?: 'toon' | 'cutout' | 'rig';
  /** rough (default) = hand-drawn: line boil + animation on twos (12 fps); clean = smooth vectors */
  look?: 'rough' | 'clean';
  /** rig timing style: smooth (default), snappy (pose-to-pose), loose (overlapping action) */
  motion?: 'smooth' | 'snappy' | 'loose';
  /** how this scene was generated (scene-lab method id) */
  method?: string;
  set: SetParams;
  actors: SceneActor[];
  props: SceneProp[];
  beats: Beat[];
  /** spoken lines (rigged sitcom scenes), timed by the voicing step */
  lines?: { t: number; actor: string; text: string; dur?: number; kind?: 'want' | 'plan' | 'counter' | 'reaction' | 'tussle' | 'button' }[];
  /** per-actor mouth tracks for the lines (100 fps, base64 bytes 0..255), like talk-show clip packages */
  speech?: Record<string, { fps: number; open: string; width: string; round: string; level: string }>;
}

export interface LoadedScene {
  clip: ActionClip;
  world: SceneWorld;
  compiled: CompiledScene;
}

export function loadScene(clip: ActionClip): LoadedScene {
  const rigged = (clip.style ?? clip.set.style) === 'rig';
  const props = rigged ? clip.props.map((p) => ({ ...p, size: Math.min(p.size, 92) })) : clip.props;
  const actors = rigged ? harmonize(clip.actors.map((a) => a.design), clip.set.wall).map((design, i) => ({ ...clip.actors[i], design })) : clip.actors;
  const world: SceneWorld = { motion: clip.motion, speech: decodeSpeech(clip), actors, props, set: composeSet({ ...clip.set, style: clip.style ?? clip.set.style }) };
  return { clip, world, compiled: compileScene(clip.beats, world, clip.targetSeconds) };
}

const W = 1280;
const H = 720;
const f = (n: number) => n.toFixed(1);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function fx(c: CompiledScene, t: number, href: (file: string) => string, rigged = false): string {
  return c.fx
    .filter((e) => t >= e.t && t < e.t + e.dur && !(rigged && e.kind === 'text'))
    .map((e) => fxSprite(e, t, href))
    .join('');
}

interface Shot {
  t0: number;
  t1: number;
  zoom: number;
  cx: number;
  cy: number;
}
const shotCache = new WeakMap<object, Shot[]>();

/**
 * TV camera grammar for rigged scenes: the scene is cut into shots (at zoom beats and big story events, at
 * least ~2 s apart). Each shot is framed once, around everything that happens during it (heads and feet,
 * kept inside title-safe), and then the camera is locked. Zoom beats become hard cuts to a medium close-up.
 */
function rigShots(s: LoadedScene): Shot[] {
  const cached = shotCache.get(s.compiled);
  if (cached) return cached;
  const { compiled: c, world } = s;
  const dur = c.duration;
  const big = new Set(['zap', 'throw', 'teleport', 'sucked', 'jump', 'tug']);
  const cuts = [0];
  const events = [
    ...c.zooms.map((z) => z.t),
    ...Object.values(c.actors).flatMap((a) => a.segs.filter((sg) => big.has(sg.kind) || (sg.kind === 'react' && sg.reaction === 'shock')).map((sg) => sg.t0 - 0.05)),
    ...c.effects.map((e) => e.t),
  ].sort((a, b) => a - b);
  // reaction inserts: a chest-up close-up for ~1.5 s right after someone gets hit, and the last 1.8 s (the button)
  const inserts: { t0: number; t1: number; actor: string }[] = [];
  for (const [id, a] of Object.entries(c.actors)) for (const h of a.hits) inserts.push({ t0: h + 0.35, t1: h + 1.85, actor: id });
  const lastActor = Object.entries(c.actors).filter(([id]) => actorPose(c, world, id, dur - 0.5).alpha > 0.5).sort((x, y) => Math.max(...y[1].segs.map((sg) => sg.t1), 0) - Math.max(...x[1].segs.map((sg) => sg.t1), 0))[0]?.[0];
  if (lastActor) inserts.push({ t0: dur - 1.8, t1: dur, actor: lastActor });
  const falls: { t0: number; t1: number; actor: string }[] = [];
  for (const [id, a] of Object.entries(c.actors)) for (const sg of a.segs) if (sg.kind === 'react' && sg.reaction === 'faint') falls.push({ t0: sg.t0 - 0.25, t1: sg.t1 + 0.6, actor: id });
  // a fall replaces any head close-up that would crop it
  for (let i = inserts.length - 1; i >= 0; i--) if (falls.some((fl) => fl.actor === inserts[i].actor && fl.t0 < inserts[i].t1 && fl.t1 > inserts[i].t0)) inserts.splice(i, 1);
  // two-shot inserts (tugs) and prop inserts (the first time someone points at a prop: the "want")
  const twoShots: { t0: number; t1: number; ids: string[] }[] = [];
  const propShots: { t0: number; t1: number; x: number; y: number }[] = [];
  for (const [id, a] of Object.entries(c.actors)) {
    for (const sg of a.segs) {
      if (sg.kind === 'tug' && id < Object.keys(c.actors).find((o) => o !== id && c.actors[o].segs.some((x) => x.kind === 'tug' && Math.abs(x.t0 - sg.t0) < 0.05))!) {
        const partner = Object.keys(c.actors).find((o) => o !== id && c.actors[o].segs.some((x) => x.kind === 'tug' && Math.abs(x.t0 - sg.t0) < 0.05))!;
        twoShots.push({ t0: sg.t0, t1: sg.t1 + 1.4, ids: [id, partner] });
      }
      if (sg.kind === 'point' && sg.aimX !== undefined && sg.t0 < 6 && !propShots.length) propShots.push({ t0: sg.t0 + 0.35, t1: sg.t0 + 1.85, x: sg.aimX, y: sg.aimY ?? 500 });
    }
  }
  for (const e of events) if (e - cuts[cuts.length - 1] >= 2.2 && dur - e >= 1.5) cuts.push(e);
  const shots: Shot[] = [];
  for (let i = 0; i < cuts.length; i++) {
    const t0 = cuts[i];
    const t1 = cuts[i + 1] ?? dur;
    const z = [...c.zooms].reverse().find((x) => x.t <= t0 + 0.06);
    const close = z && z.zoom > 1 && z.actor && c.actors[z.actor] ? z.actor : undefined;
    let lo = Infinity, hi = -Infinity, top = Infinity, bottom = -Infinity, eyeSum = 0, eyeN = 0;
    for (let k = 0; k <= 10; k++) {
      const tt = t0 + ((t1 - t0) * k) / 10;
      for (const a of world.actors) {
        if (close && a.id !== close) continue;
        const p = actorPose(c, world, a.id, tt);
        if (p.alpha <= 0.2) continue;
        const sk = skeleton(a.design, p);
        const head = toStage(p, sk, sk.headC);
        lo = Math.min(lo, p.x - 70 * p.scale, head.x - 70 * p.scale);
        hi = Math.max(hi, p.x + 70 * p.scale, head.x + 70 * p.scale);
        top = Math.min(top, head.y - sk.headH * 0.75 * p.scale);
        bottom = Math.max(bottom, p.y + 10);
        eyeSum += head.y;
        eyeN++;
      }
    }
    if (lo === Infinity) {
      shots.push({ t0, t1, zoom: 1, cx: W / 2, cy: H / 2 });
      continue;
    }
    // fit width and height with margins (title-safe ~6%), medium close-ups push in harder
    const fitW = W * 0.88 / Math.max(1, hi - lo);
    const fitH = H * 0.88 / Math.max(1, bottom - top);
    const zoom = Math.max(1, Math.min(close ? 1.75 : 1.4, fitW, fitH));
    const hw = W / (2 * zoom);
    const hh = H / (2 * zoom);
    const cx = Math.min(W - hw, Math.max(hw, (lo + hi) / 2));
    // composition: eyelines on the upper third of the frame (the framing rule below keeps feet in when needed)
    const eyeY = eyeSum / Math.max(1, eyeN);
    const thirds = eyeY + (0.5 - 0.36) * (H / zoom);
    const cy = Math.min(H - hh, Math.max(hh, close ? (top + bottom) / 2 + 30 : thirds));
    shots.push({ t0, t1, zoom, cx, cy });
  }
  // splice the inserts in: each replaces whatever shot was running, then the shot resumes
  const framed = (t0: number, t1: number, zoom: number, x: number, y: number): Shot => {
    const hw = W / (2 * zoom);
    const hh = H / (2 * zoom);
    return { t0, t1: Math.min(dur, t1), zoom, cx: Math.min(W - hw, Math.max(hw, x)), cy: Math.min(H - hh, Math.max(hh, y)) };
  };
  const all: Shot[] = [
    ...inserts.map((ins) => {
      const p = actorPose(c, world, ins.actor, (ins.t0 + ins.t1) / 2);
      const d = world.actors.find((a) => a.id === ins.actor)!.design;
      const sk = skeleton(d, p);
      const head = toStage(p, sk, sk.headC);
      return framed(ins.t0, ins.t1, 1.9, head.x, head.y + sk.headH * 0.55 * p.scale);
    }),
    ...twoShots.map((ts) => {
      const ps = ts.ids.flatMap((id) => [actorPose(c, world, id, ts.t0 + 0.5), actorPose(c, world, id, ts.t1 - 0.1)]);
      const lo = Math.min(...ps.map((p) => p.x)) - 170;
      const hi = Math.max(...ps.map((p) => p.x)) + 170;
      const zoom = Math.max(1, Math.min(1.6, (W * 0.9) / (hi - lo)));
      return framed(ts.t0, ts.t1, zoom, (lo + hi) / 2, Math.min(...ps.map((p) => p.y)) - 150);
    }),
    ...propShots.map((ps) => framed(ps.t0, ps.t1, 2.4, ps.x, ps.y - 10)),
    ...falls.map((fl) => {
      // frame the whole body over the fall (standing → on the floor) with headroom
      let lo = Infinity, hi = -Infinity, top = Infinity, bottom = -Infinity;
      const d = world.actors.find((a) => a.id === fl.actor)!.design;
      for (let k = 0; k <= 6; k++) {
        const p = actorPose(c, world, fl.actor, fl.t0 + ((fl.t1 - fl.t0) * k) / 6);
        const sk = skeleton(d, p);
        const head = toStage(p, sk, sk.headC);
        lo = Math.min(lo, p.x, head.x) ; hi = Math.max(hi, p.x, head.x);
        top = Math.min(top, head.y - sk.headH * 0.7 * p.scale); bottom = Math.max(bottom, p.y + 10);
      }
      const zoom = Math.max(1, Math.min(1.7, (W * 0.75) / (hi - lo + 200), (H * 0.8) / (bottom - top + 60)));
      return framed(fl.t0, fl.t1, zoom, (lo + hi) / 2, (top + bottom) / 2 - 10);
    }),
  ].filter((sh) => sh.t0 < dur);
  for (const close of all.sort((x, y) => x.t0 - y.t0)) {
    const out: Shot[] = [];
    for (const sh of shots) {
      if (sh.t1 <= close.t0 || sh.t0 >= close.t1) out.push(sh);
      else {
        if (sh.t0 < close.t0) out.push({ ...sh, t1: close.t0 });
        if (sh.t1 > close.t1) out.push({ ...sh, t0: close.t1 });
      }
    }
    out.push(close);
    shots.splice(0, shots.length, ...out.sort((x, y) => x.t0 - y.t0));
  }
  // framing rule: whoever is acting during a shot stays fully in frame (head + hat headroom to feet); a shot
  // that would crop them widens and recentres instead
  for (const sh of shots) {
    let lo = Infinity, hi = -Infinity, top = Infinity, bottom = -Infinity;
    for (let k = 0; k <= 8; k++) {
      const tt = sh.t0 + ((sh.t1 - sh.t0) * k) / 8;
      for (const a of world.actors) {
        const speaking = (s.clip.lines ?? []).some((l) => l.actor === a.id && tt >= l.t && tt < l.t + (l.dur ?? 0));
        const busyNow = speaking || c.actors[a.id].segs.some((sg) => sg.t0 <= tt && sg.t1 > tt);
        const p = actorPose(c, world, a.id, tt);
        if (!busyNow || p.alpha <= 0.25) continue;
        const sk = skeleton(a.design, p);
        const head = toStage(p, sk, sk.headC);
        lo = Math.min(lo, p.x - 60 * p.scale, head.x - 70 * p.scale);
        hi = Math.max(hi, p.x + 60 * p.scale, head.x + 70 * p.scale);
        top = Math.min(top, head.y - sk.headH * 1.15 * p.scale);
        bottom = Math.max(bottom, p.y + 8);
      }
    }
    if (lo === Infinity) continue;
    const hw = W / (2 * sh.zoom);
    const hh = H / (2 * sh.zoom);
    if (lo >= sh.cx - hw && hi <= sh.cx + hw && top >= sh.cy - hh && bottom <= sh.cy + hh) continue;
    // fit the union of the current framing's centre region and the acting bodies
    const zoom = Math.max(1, Math.min(sh.zoom, (W * 0.94) / Math.max(1, hi - lo), (H * 0.94) / Math.max(1, bottom - top)));
    const hw2 = W / (2 * zoom);
    const hh2 = H / (2 * zoom);
    sh.zoom = zoom;
    sh.cx = Math.min(W - hw2, Math.max(hw2, Math.min(Math.max(sh.cx, hi - hw2 + 10), lo + hw2 - 10)));
    sh.cy = Math.min(H - hh2, Math.max(hh2, Math.min(Math.max(sh.cy, bottom - hh2 + 10), top + hh2 - 10)));
  }
  shotCache.set(s.compiled, shots);
  return shots;
}

function camera(s: LoadedScene, t: number): { zoom: number; cx: number; cy: number; dx: number; dy: number } {
  const { compiled: c, world } = s;
  if ((s.clip.style ?? s.clip.set.style) === 'rig') {
    const shot = rigShots(s).find((sh) => t >= sh.t0 && t < sh.t1) ?? rigShots(s)[rigShots(s).length - 1];
    let dx = 0;
    let dy = 0;
    for (const sh of c.shakes) {
      const k = (t - sh.t) / sh.dur;
      if (k >= 0 && k < 1) {
        dx += Math.sin(t * 73) * sh.amp * (1 - k);
        dy += Math.cos(t * 61) * sh.amp * (1 - k);
      }
    }
    const { zoom, cx, cy } = shot;
    dx = Math.max(W / 2 - (W - cx) * zoom, Math.min(cx * zoom - W / 2, dx));
    dy = Math.max(H / 2 - (H - cy) * zoom, Math.min(cy * zoom - H / 2, dy));
    return { zoom, cx, cy, dx, dy };
  }
  let zoom = 1;
  let cx = W / 2;
  let cy = H / 2;
  const z = [...c.zooms].reverse().find((x) => x.t <= t);
  if (z) {
    const k = clamp01((t - z.t) / 0.5);
    const prev = [...c.zooms].reverse().find((x) => x.t < z.t);
    const z0 = prev?.zoom ?? 1;
    zoom = z0 + (z.zoom - z0) * k * k * (3 - 2 * k);
    if (z.actor && c.actors[z.actor]) {
      const headOf = (id: string) => {
        const pose = actorPose(c, world, id, t);
        const sk = skeleton(world.actors.find((a) => a.id === id)!.design, pose);
        return { ...toStage(pose, sk, sk.headC), visible: pose.alpha > 0.1 };
      };
      const head = headOf(z.actor);
      // keep the other character in the shot when they're close enough to share it
      const other = world.actors.filter((a) => a.id !== z.actor).map((a) => headOf(a.id)).filter((h) => h.visible).sort((a, b) => Math.abs(a.x - head.x) - Math.abs(b.x - head.x))[0];
      let fx = head.x;
      let fy = head.y + 60;
      if (other && Math.abs(other.x - head.x) < 700) {
        fx = (head.x + other.x) / 2;
        fy = (head.y + other.y) / 2 + 60;
        zoom = Math.min(zoom, 1 + (z.zoom - 1) * Math.max(0, 1 - Math.abs(other.x - head.x) / 700));
      }
      cx = W / 2 + (fx - W / 2) * k;
      cy = H / 2 + (fy - H / 2) * k;
    }
  }
  // rigged scenes: a two-shot that frames whoever is on stage (heads and feet, smoothed over ~0.6 s like an
  // operator), blended continuously with any zoom beat so the camera never pops between the two
  if ((s.clip.style ?? s.clip.set.style) === 'rig') {
    const spans: [number, number, number][] = [];
    for (const dt of [0, 0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56, 0.64, 0.72, 0.8]) {
      let lo = Infinity, hi = -Infinity, top = Infinity;
      for (const a of world.actors) {
        const p = actorPose(c, world, a.id, Math.max(0, t - dt));
        if (p.alpha <= 0.2) continue;
        const sk = skeleton(a.design, p);
        const head = toStage(p, sk, sk.headC);
        lo = Math.min(lo, p.x, head.x);
        hi = Math.max(hi, p.x, head.x);
        top = Math.min(top, head.y - sk.headH * p.scale);
      }
      if (lo < Infinity) spans.push([lo, hi, top]);
    }
    if (spans.length) {
      const avg = (i: number) => spans.reduce((m, sp) => m + sp[i], 0) / spans.length;
      const lo = avg(0), hi = avg(1), top = avg(2);
      let fit = Math.max(1.04, Math.min(1.32, W / (hi - lo + 440)));
      // keep headroom: the frame's top edge must stay above the highest head
      const midY = H / 2 + 40;
      fit = Math.min(fit, Math.max(1.04, H / 2 / Math.max(1, midY - top + 30)));
      // a zoom beat may push in, but never so far that it crops the other character out
      zoom = Math.min(zoom, Math.max(fit, W / (hi - lo + 360)));
      const w2 = clamp01((zoom - 1) / 0.3);
      const twoX = (lo + hi) / 2;
      cx = lerp(twoX, cx, w2);
      cy = lerp(midY, cy, w2);
      zoom = lerp(fit, Math.max(zoom, fit), w2);
    }
  }
  // shaking needs a little overscan or the set's edge shows
  const shaking = c.shakes.some((sh) => t >= sh.t && t < sh.t + sh.dur);
  if (shaking) zoom = Math.max(zoom, 1.04);
  const hw = W / (2 * zoom);
  const hh = H / (2 * zoom);
  cx = Math.min(W - hw, Math.max(hw, cx));
  cy = Math.min(H - hh, Math.max(hh, cy));
  let dx = 0;
  let dy = 0;
  for (const sh of c.shakes) {
    const k = (t - sh.t) / sh.dur;
    if (k >= 0 && k < 1) {
      dx += Math.sin(t * 73) * sh.amp * (1 - k);
      dy += Math.cos(t * 61) * sh.amp * (1 - k);
    }
  }
  // never show past the set's edges, even mid-shake
  dx = Math.max(W / 2 - (W - cx) * zoom, Math.min(cx * zoom - W / 2, dx));
  dy = Math.max(H / 2 - (H - cy) * zoom, Math.min(cy * zoom - H / 2, dy));
  return { zoom, cx, cy, dx, dy };
}

export interface RenderOptions {
  /** rewrite prop image URLs (e.g. to data: URIs for offline contact sheets) */
  propHref?: (file: string) => string;
  /** paper grain overlay (cutout style); costly per frame, so the player can draw it once instead */
  grain?: boolean;
  /** override the clip's look (e.g. to compare rough vs clean) */
  look?: 'rough' | 'clean';
}

/** Shared filter defs: the paper drop shadow every cutout figure uses, and a grain texture. */
export const PAPER_DEFS = `<defs><filter id="paper" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="4" dy="5" stdDeviation="0" flood-color="#000" flood-opacity="0.32"/></filter>
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.25  0 0 0 0 0.2  0 0 0 0.6 0"/></filter></defs>`;

/** World-space lighting for lit (rig) scenes: the lamp's cone and pool, cast-shadow filters, darker floor edge. */
const LIT_WORLD = (key: { x: number; y: number; color: string }, floorY: number) => `<defs>
  <filter id="castSil" x="-20%" y="-20%" width="140%" height="140%"><feFlood flood-color="#05030e"/><feComposite in2="SourceAlpha" operator="in"/><feGaussianBlur stdDeviation="3"/></filter>
  <filter id="castWall" x="-20%" y="-20%" width="140%" height="140%"><feFlood flood-color="#05030e"/><feComposite in2="SourceAlpha" operator="in"/><feGaussianBlur stdDeviation="3.5"/></filter>
  <radialGradient id="keyPool" gradientUnits="userSpaceOnUse" cx="${key.x}" cy="${key.y + 120}" r="760"><stop offset="0" stop-color="${key.color}" stop-opacity="0.75"/><stop offset="0.45" stop-color="${key.color}" stop-opacity="0.25"/><stop offset="1" stop-color="${key.color}" stop-opacity="0"/></radialGradient>
  <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${key.color}" stop-opacity="0.13"/><stop offset="1" stop-color="${key.color}" stop-opacity="0"/></linearGradient>
  <linearGradient id="floorFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#keyPool)" style="mix-blend-mode:soft-light"/>
  <radialGradient id="bulb" gradientUnits="userSpaceOnUse" cx="${key.x}" cy="${key.y}" r="120"><stop offset="0" stop-color="${key.color}" stop-opacity="0.8"/><stop offset="1" stop-color="${key.color}" stop-opacity="0"/></radialGradient>
  <radialGradient id="pool" gradientUnits="userSpaceOnUse" cx="${key.x}" cy="${floorY + 20}" r="330"><stop offset="0" stop-color="${key.color}" stop-opacity="0.42"/><stop offset="1" stop-color="${key.color}" stop-opacity="0"/></radialGradient>
  <circle cx="${key.x}" cy="${key.y}" r="120" fill="url(#bulb)" style="mix-blend-mode:screen"/>
  <ellipse cx="${key.x}" cy="${floorY + 20}" rx="330" ry="60" fill="url(#pool)" style="mix-blend-mode:screen"/>
  <rect y="${floorY}" width="${W}" height="${H - floorY}" fill="url(#floorFade)"/>
  <ellipse cx="${key.x}" cy="${floorY - 150}" rx="360" ry="70" fill="url(#bulb)" opacity="0.5" style="mix-blend-mode:screen"/>`;

/** Screen-space grade for lit scenes: vignette, cool shadows / warm highlights, and film grain (a cached image). */
const LIT_SCREEN = (grain: string) => `<defs><radialGradient id="vig" gradientUnits="userSpaceOnUse" cx="640" cy="330" r="860"><stop offset="0.42" stop-color="#050822" stop-opacity="0"/><stop offset="1" stop-color="#050822" stop-opacity="0.72"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#vig)"/>
  <rect width="${W}" height="${H}" fill="#2b2f7a" opacity="0.1" style="mix-blend-mode:multiply"/>
  <rect width="${W}" height="${H}" fill="#ffb86b" opacity="0.06" style="mix-blend-mode:soft-light"/>
  <image href="${grain}" width="${W}" height="${H}" opacity="0.1" style="mix-blend-mode:overlay"/>`;

function decodeSpeech(clip: ActionClip): SceneWorld['speech'] {
  if (!clip.speech) return undefined;
  const dec = (s: string) => {
    const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
    const out = new Float32Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) / 255;
    return out;
  };
  const out: NonNullable<SceneWorld['speech']> = {};
  for (const [id, tr] of Object.entries(clip.speech)) out[id] = { fps: tr.fps, open: dec(tr.open), width: dec(tr.width), round: dec(tr.round), level: dec(tr.level), lines: (clip.lines ?? []).filter((l) => l.actor === id).map((l) => ({ t: l.t, dur: l.dur ?? 0 })) };
  return out;
}

/** colour grade for lit scenes: more saturation and a little contrast, over the full frame */
const GRADE_OPEN = `<filter id="grade" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="1.3"/><feComponentTransfer><feFuncR type="gamma" amplitude="1.12" exponent="1.25" offset="-0.02"/><feFuncG type="gamma" amplitude="1.1" exponent="1.25" offset="-0.02"/><feFuncB type="gamma" amplitude="1.06" exponent="1.18" offset="-0.01"/></feComponentTransfer></filter><g filter="url(#grade)">`;

/** One frame of an action scene as SVG markup for a 1280×720 viewBox. */
export function renderScene(s: LoadedScene, t: number, now = t, opts: RenderOptions = {}): string {
  const { compiled: c, world, clip } = s;
  const set = world.set;
  const cutout = (clip.style ?? clip.set.style) === 'cutout';
  const rigged = (clip.style ?? clip.set.style) === 'rig';
  const rough = (opts.look ?? clip.look ?? (rigged ? 'clean' : 'rough')) === 'rough';
  // cutout and rough animation move "on twos": hold each pose for 1/12 s, like paper puppets and cel animation
  // rigged scenes animate on twos too: 12 drawings a second, the TV standard, instead of floaty 24 fps easing
  if (cutout || rough || rigged) {
    t = Math.floor(t * 12) / 12;
    now = Math.floor(now * 12) / 12;
  }
  const href = opts.propHref ?? ((f: string) => f);

  const lights = set.lights
    .map((l) => `<circle cx="${l.x}" cy="${l.y}" r="6" fill="${l.color}" opacity="${f(0.3 + 0.7 * (Math.sin(now * l.rate * Math.PI * 2) > 0 ? 1 : 0))}"/>`)
    .join('');

  const doorOpen = c.effects.filter((e) => e.kind === 'door_open' && e.t <= t).pop();
  let door = '';
  if (doorOpen) {
    const u = clamp01((t - doorOpen.t) / 0.4) * clamp01((doorOpen.t + 2.5 - t) / 0.4);
    if (u > 0) {
      const dr = set.doorRect ?? { x: set.doorX - 70, y: set.floorY - 275, w: 140, h: 275, color: '#1b1b2f' };
      const hw = dr.w / 2;
      const x = dr.x + hw;
      door = `<rect x="${dr.x}" y="${dr.y}" width="${dr.w}" height="${dr.h}" fill="#05060f"/>
        ${[0, 1, 2, 3, 4].map((i) => `<circle cx="${x - hw * 0.7 + i * hw * 0.35}" cy="${dr.y + 40 + ((i * 53) % (dr.h - 60))}" r="2" fill="#fff"/>`).join('')}
        <rect x="${f(dr.x - u * hw)}" y="${dr.y}" width="${hw}" height="${dr.h}" fill="${dr.color}" stroke="#2a2f38" stroke-width="2"/>
        <rect x="${f(x + u * hw)}" y="${dr.y}" width="${hw}" height="${dr.h}" fill="${dr.color}" stroke="#2a2f38" stroke-width="2"/>`;
    }
  }

  const props = world.props.map((p) => ({ p, st: propState(c, world, p.key, t) })).filter((x) => x.st.visible);
  const propImg = (x: (typeof props)[number]) =>
    `<image href="${href(x.p.file)}" x="${f(x.st.x - x.st.size / 2)}" y="${f(x.st.y - x.st.size / 2)}" width="${f(x.st.size)}" height="${f(x.st.size)}" transform="rotate(${f(x.st.rot)} ${f(x.st.x)} ${f(x.st.y)})"/>`;
  // lit scenes: props take the same key light as the cast (shade band away from the lamp, value falloff) and sit on contact shadows
  const propSvg = (x: (typeof props)[number]) => {
    if (rigged && !set.key) {
      const onFloor = Math.abs(x.st.y + x.st.size * 0.4 - set.floorY) < 12;
      return (onFloor ? `<ellipse cx="${f(x.st.x)}" cy="${f(set.floorY + 2)}" rx="${f(x.st.size * 0.42)}" ry="${f(x.st.size * 0.07)}" fill="#3a2f28" opacity="0.28"/>` : '') + propImg(x);
    }
    if (!(rigged && set.key)) return propImg(x);
    const k = set.key;
    const dx = k.x - x.st.x;
    const dy = k.y - x.st.y;
    const len = Math.hypot(dx, dy) || 1;
    const near = Math.max(0, Math.min(1, 1 - len / 900));
    const ex = (0.62 + near * 0.5).toFixed(2);
    const id = `pl-${x.p.key}`;
    const onFloor = Math.abs(x.st.y + x.st.size * 0.4 - set.floorY) < 12;
    const contact = onFloor ? `<ellipse cx="${f(x.st.x)}" cy="${f(set.floorY + 2)}" rx="${f(x.st.size * 0.42)}" ry="${f(x.st.size * 0.07)}" fill="#05030e" opacity="0.4"/>` : '';
    return `${contact}<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feColorMatrix in="SourceGraphic" type="matrix" values="${ex} 0 0 0 0 0 ${ex} 0 0 0 0 0 ${ex} 0 0 0 0 0 1 0" result="e"/><feOffset in="SourceAlpha" dx="${f((dx / len) * 7)}" dy="${f((dy / len) * 7)}" result="o"/><feComposite in="SourceAlpha" in2="o" operator="out" result="b"/><feFlood flood-color="#2a0f55" flood-opacity="0.45"/><feComposite in2="b" operator="in" result="s"/><feMerge><feMergeNode in="e"/><feMergeNode in="s"/></feMerge></filter><g filter="url(#${id})">${propImg(x)}</g>`;
  };
  const restingProps = props.filter((x) => c.props[x.p.key].findLast((sg) => sg.t0 <= t)?.kind === 'rest');
  const movingProps = props.filter((x) => !restingProps.includes(x));

  // whoever is acting right now is drawn in front, so overlaps never hide the action
  const busy = (id: string) => (c.actors[id].segs.some((sg) => sg.t0 <= t && sg.t1 > t) ? 1 : 0);
  const actors = world.actors
    .map((a, i) => ({ a, i }))
    .sort((x, y) => laneY(world, x.i) - laneY(world, y.i) || busy(x.a.id) - busy(y.a.id))
    .map(({ a, i }) => {
      const pose = actorPose(c, world, a.id, t);
      const rig = a.design.style === 'rig';
      // rigged figures act it out instead of using cartoon emanata; they get a contact shadow on the floor
      const ground = set.floorY + laneY(world, i);
      const lift = Math.max(0, ground - pose.y);
      const shadow = rig && pose.alpha > 0.2 ? `<ellipse cx="${f(pose.x)}" cy="${f(ground + 2)}" rx="${f(62 * pose.scale * Math.max(0.25, 1 - lift / 240))}" ry="${f(9 * pose.scale * Math.max(0.4, 1 - lift / 300))}" fill="#000" opacity="${f(0.24 * pose.alpha * Math.max(0.15, 1 - lift / 200) * (1 - zeroG(c, t)))}"/>` : '';
      // a few thin speed lines for six frames on launches and pulls (genre-standard, sparing)
      let speed = '';
      if (rig) {
        const seg = c.actors[a.id].segs.find((sg) => sg.t0 <= t && sg.t1 > t);
        const since = seg ? t - seg.t0 : 9;
        if (seg && ((seg.kind === 'jump' && since > 0.12 && since < 0.37) || (seg.kind === 'sucked' && since < 0.6))) {
          const dirX = seg.kind === 'sucked' ? Math.sign(seg.x1 - seg.x0) || pose.facing : 0;
          const cy0 = pose.y - 170 * pose.scale;
          speed = Array.from({ length: 4 }, (_, k) => {
            const off = (k - 1.5) * 34 * pose.scale;
            return dirX
              ? `<line x1="${f(pose.x - dirX * 60)}" y1="${f(cy0 + off)}" x2="${f(pose.x - dirX * 190)}" y2="${f(cy0 + off)}" stroke="#1a1414" stroke-width="3" stroke-linecap="round" opacity="0.65"/>`
              : `<line x1="${f(pose.x + off)}" y1="${f(pose.y + 20)}" x2="${f(pose.x + off)}" y2="${f(pose.y + 110)}" stroke="#1a1414" stroke-width="3" stroke-linecap="round" opacity="0.6"/>`;
          }).join('');
        }
      }
      // lit scenes: the figure itself, reused as a soft silhouette, is cast across the floor and onto the wall
      let casts = '';
      if (rig && set.key && pose.alpha > 0.2) {
        const s = Math.sign(pose.x - set.key.x) || 1;
        const fy = set.floorY;
        const lift = Math.max(0, fy - pose.y);
        const op = (0.34 * pose.alpha * Math.max(0, 1 - lift / 260)).toFixed(2);
        casts = `<use href="#fig-${a.id}" filter="url(#castSil)" opacity="${op}" transform="matrix(1 0 ${f(-s * 0.55)} -0.16 ${f(s * 0.55 * fy)} ${f(fy * 1.16)})"/>
          <use href="#fig-${a.id}" filter="url(#castWall)" opacity="${(0.26 * pose.alpha).toFixed(2)}" transform="matrix(1.06 0 ${f(-s * 0.12)} 1.02 ${f(s * 52 + s * 0.12 * fy - 0.06 * pose.x)} ${f(-14 - 0.02 * fy)})"/>`;
      }
      return { fig: renderFigure(a.design, pose, now, `${a.id}`, i * 1.3, href, set.key), over: rig ? { back: casts + shadow + speed, front: '' } : actorOverlay(c, world, a.id, pose, t, href) };
    });
  // line boil: characters and props are re-inked a little differently every 1/8 s (the set stays still, like a painted background)
  const inked = (svg: string) => (rough && svg ? `<g filter="url(#${boilId(now)})">${svg}</g>` : svg);

  // zero gravity reads through the room, not just the cast: loose papers, screws and a mug drift upward
  let debris = '';
  if (rigged) {
    const g = zeroG(c, t);
    if (g > 0.02) {
      const off = c.effects.filter((e) => e.kind === 'gravity_off' && e.t <= t).pop()!;
      const dt = t - off.t;
      debris = Array.from({ length: 9 }, (_, i) => {
        const x0 = 90 + ((i * 397) % 1100);
        const rise = Math.min(260, dt * (30 + (i % 4) * 14)) * g;
        const x = x0 + Math.sin(dt * 0.9 + i) * 30;
        const y = set.floorY - 10 - (i % 3) * 30 - rise;
        const rot = dt * (40 + i * 13);
        const shape = i % 3 === 0 ? `<rect x="-11" y="-7" width="22" height="14" fill="#f3efe6" stroke="#8a8170" stroke-width="1.2"/>` : i % 3 === 1 ? `<rect x="-3" y="-8" width="6" height="16" rx="2" fill="#8a929e" stroke="#4a515c" stroke-width="1"/>` : `<path d="M -8 -8 h 14 l -1 16 h -12 Z" fill="#e9e2d2" stroke="#7a7262" stroke-width="1.2"/>`;
        return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})" opacity="${f(Math.min(1, g * 1.5))}">${shape}</g>`;
      }).join('');
    }
  }
  const cam = camera(s, t);
  let out = `${rigged ? GRADE_OPEN : ''}<g transform="translate(${f(W / 2 + cam.dx)} ${f(H / 2 + cam.dy)}) scale(${cam.zoom.toFixed(4)}) translate(${f(-cam.cx)} ${f(-cam.cy)})">
    ${set.back}${rigged && set.key ? LIT_WORLD(set.key, set.floorY) : ''}${set.animate?.(now) ?? ''}${lights}${door}${debris}${actors.map((x) => x.over.back).join('')}${inked(restingProps.map(propSvg).join('') + actors.map((x) => x.fig).join('') + movingProps.map(propSvg).join(''))}${actors.map((x) => x.over.front).join('')}${fx(c, t, href, rigged)}${set.front}
  </g>${rigged ? '</g>' : ''}`;

  if (rigged && set.key) out += LIT_SCREEN(href('/assets/fx/grain.svg'));
  // depth: closer shots get one dark, out-of-focus foreground silhouette at a bottom corner (side alternates per shot)
  if (rigged && cam.zoom > 1.15) {
    const shots = rigShots(s);
    const idx = shots.findIndex((sh) => t >= sh.t0 && t < sh.t1);
    const left = idx % 2 === 0;
    const kind = Math.abs(idx * 7 + clip.set.seed) % 3;
    const fg = '#16131c';
    const rim = '#2e2838';
    const shape =
      kind === 0 // console edge with a knob row
        ? `<path d="M -10 ${H + 10} L -10 600 L 230 588 L 250 ${H + 10} Z"/><path d="M -10 600 L 230 588 L 236 604 L -10 616 Z" fill="${rim}"/>${[30, 70, 110, 150].map((x) => `<circle cx="${x}" cy="${640 - x * 0.03}" r="9" fill="${rim}"/>`).join('')}`
        : kind === 1 // chair back with slats
          ? `<path d="M 30 ${H + 10} L 40 600 Q 40 578 66 578 L 230 578 Q 256 578 256 600 L 262 ${H + 10} Z"/>${[90, 140, 190].map((x) => `<rect x="${x}" y="606" width="14" height="${H}" fill="${rim}"/>`).join('')}`
          : // potted plant: pot + three leaves
            `<path d="M 60 ${H + 10} L 70 650 L 200 650 L 210 ${H + 10} Z"/><path d="M 135 650 Q 60 600 40 560 Q 110 575 140 640 Z"/><path d="M 135 650 Q 150 590 200 568 Q 190 620 145 650 Z"/><path d="M 135 650 Q 120 600 132 572 Q 160 610 140 650 Z"/>`;
    out += `<g fill="${fg}" stroke="${rim}" stroke-width="3" stroke-linejoin="round" transform="${left ? '' : `translate(${W} 0) scale(-1 1)`}">${shape}</g>`;
  }
  // subtitles for voiced lines (screen space, TV style)
  const line = clip.lines?.find((l) => t >= l.t && t < l.t + (l.dur ?? 0) + 0.15);
  if (line) {
    const txt = esc(line.text);
    const w = Math.min(1180, 26 + txt.length * 17);
    // each speaker's subtitles take a light tint of their outfit colour, so two-shots read
    const idx = world.actors.findIndex((a) => a.id === line.actor);
    const tint = ['#ffd84a', '#5fd3ff', '#ff8fb8', '#9cf07a'][Math.max(0, idx) % 4];
    out += `<g transform="translate(${W / 2} ${H - 54})"><rect x="${-w / 2}" y="-30" width="${w}" height="44" rx="8" fill="#000" opacity="0.6"/>
      <text text-anchor="middle" y="1" font-family="Arial Rounded MT Bold, Arial, sans-serif" font-weight="700" font-size="30" fill="${tint}">${txt}</text></g>`;
  }
  // lights out: darkness with only eyes showing
  if (lightsOut(c, t)) {
    out += `<rect width="${W}" height="${H}" fill="#000" opacity="0.74"/>`;
    for (const a of world.actors) {
      const pose = actorPose(c, world, a.id, t);
      const sk = skeleton(a.design, pose);
      const head = toStage(pose, sk, sk.headC);
      const gap = 26 * a.design.eyes.spacing * pose.scale;
      const blink = (now + a.id.length) % 3 < 0.15;
      if (!blink) out += [-1, 1].map((k) => `<ellipse cx="${f(head.x + k * gap + 6 * pose.facing)}" cy="${f(head.y - 12 * pose.scale)}" rx="${f(10 * pose.scale)}" ry="${f(13 * pose.scale)}" fill="#fff"/>`).join('');
    }
  }
  // alarm: red pulse + spinning beacon
  const alarm = c.effects.find((e) => e.kind === 'alarm' && e.t <= t);
  if (alarm) {
    const k = clamp01((alarm.t + 4 - t) / 0.4);
    if (k > 0) {
      const pulse = Math.abs(Math.sin(((t - alarm.t) * Math.PI) / 0.7));
      out += `<rect width="${W}" height="${H}" fill="#ff0033" opacity="${f(0.22 * pulse * k)}"/>
        <g transform="translate(640 22)"><path d="M -40 0 L 40 0 L 30 -24 L -30 -24 Z" fill="#600" transform="scale(1 -1)"/>
        <circle r="20" cy="8" fill="#ff1744" opacity="${f(0.5 + 0.5 * pulse)}"/></g>`;
    }
  }
  // title card
  const tu = clamp01(t / 0.4) * clamp01((3 - t) / 0.4);
  if (tu > 0) {
    out += `<g transform="translate(${f(-620 + tu * 660)} ${rigged ? 34 : 600})"><rect width="600" height="64" fill="#111" opacity="0.85"/><rect width="10" height="64" fill="#80ffdb"/>
      <text x="26" y="44" font-family="Impact, Arial Black, sans-serif" font-size="34" fill="#fff">${esc(clip.title.toUpperCase())}</text></g>`;
  }
  if (cutout && opts.grain !== false) out += `<rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.22" style="mix-blend-mode:multiply"/>`;
  return (cutout ? PAPER_DEFS : '') + (rough ? BOIL_DEFS : '') + (rigged ? RIG_CSS : '') + out;
}

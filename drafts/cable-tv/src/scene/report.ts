/**
 * Text views of a compiled scene: world state at a time, a full timeline dump, and automatic lint.
 * Used to feed engine results back to an LLM (critique / improv methods) and to brief reviewers.
 */
import { actorPose, propState, type CompiledScene, type SceneWorld } from './choreo';
import type { LoadedScene } from './render';

const r0 = (n: number) => Math.round(n);
const r1 = (n: number) => Math.round(n * 10) / 10;

function holderAt(c: CompiledScene, key: string, t: number): string | undefined {
  let s = c.props[key]?.[0];
  for (const x of c.props[key] ?? []) if (x.t0 <= t) s = x;
  return s?.kind === 'held' ? s.actor : undefined;
}

export function stateAt(c: CompiledScene, w: SceneWorld, t: number) {
  return {
    t: r1(t),
    actors: w.actors.map((a) => {
      const p = actorPose(c, w, a.id, t);
      const busy = c.actors[a.id].segs.find((s) => s.t0 <= t && s.t1 > t);
      return {
        id: a.id,
        x: r0(p.x),
        airborne: r0(w.set.floorY - p.y),
        facing: p.facing > 0 ? 'right' : 'left',
        visible: p.alpha > 0.05,
        scale: r1(p.scale / (a.design.style === 'cutout' ? 1.12 : 0.8)),
        doing: busy ? `${busy.kind}${busy.reaction ? `:${busy.reaction}` : ''}${busy.mode ? `:${busy.mode}` : ''}` : 'idle',
        lyingDown: Math.abs(p.rot) > 70 && p.pivot === 'feet',
        emotion: p.emotion,
        holding: Object.keys(c.props).find((k) => holderAt(c, k, t) === a.id),
      };
    }),
    props: w.props.map((p) => {
      const s = propState(c, w, p.key, t);
      return { key: p.key, visible: s.visible, x: r0(s.x), y: r0(s.y), heldBy: holderAt(c, p.key, t) };
    }),
    effects: c.effects.filter((e) => e.t <= t).map((e) => e.kind),
  };
}

export function lintScene(s: LoadedScene): string[] {
  const { compiled: c, world: w, clip } = s;
  const issues: string[] = [...c.notes.map((n) => `engine: ${n}`)];
  for (const a of w.actors) {
    const segs = [...c.actors[a.id].segs].sort((x, y) => x.t0 - y.t0);
    let last = 0;
    for (const sg of segs) {
      if (sg.t0 - last > 3) issues.push(`${a.id} stands idle ${r1(last)}–${r1(sg.t0)}s (${r1(sg.t0 - last)}s)`);
      last = Math.max(last, sg.t1);
    }
    if (c.duration - last > 3) issues.push(`${a.id} idle for the last ${r1(c.duration - last)}s`);
    if (!segs.length) issues.push(`${a.id} never does anything`);
  }
  for (const p of w.props) {
    if (c.props[p.key].length <= 1) issues.push(`prop ${p.key} is never touched`);
  }
  const hits = Object.values(c.actors).reduce((n, a) => n + a.hits.length, 0) + Object.values(c.actors).reduce((n, a) => n + a.segs.filter((s) => s.kind === 'react' && (s.reaction === 'recoil' || s.reaction === 'shock')).length, 0);
  if (hits === 0) issues.push('no character ever hits/affects the other');
  if (c.duration > clip.targetSeconds + 1.5) issues.push(`runs ${r1(c.duration)}s, target ${clip.targetSeconds}s`);
  return issues;
}

/** Full plain-text dump for reviewers and critique prompts. */
export function timelineReport(s: LoadedScene, perSecond = true): string {
  const { compiled: c, world: w, clip } = s;
  const lines: string[] = [];
  lines.push(`TITLE: ${clip.title}`, `LOGLINE: ${clip.logline}`, `METHOD: ${clip.method ?? '-'}   STYLE: ${clip.style ?? 'toon'}   DURATION: ${r1(c.duration)}s (target ${clip.targetSeconds}s)`);
  lines.push('', 'CAST:');
  for (const a of w.actors) {
    const d = a.design;
    lines.push(`  ${a.id} "${d.name}" powers=${d.powers} head=${d.head.shape} body=${d.body.shape} legs=${d.legs} hair=${d.hair} accessory=${d.accessory} mouth=${d.mouth} eyes=${d.eyes.count}/${d.eyes.pupil} aura=${d.aura}`);
  }
  lines.push('', 'PROPS:', ...w.props.map((p) => `  ${p.key} (size ${p.size}px) starts at ${p.at}`));
  lines.push('', `SET: ${JSON.stringify({ ...clip.set, seed: undefined })}`, `ANCHORS: ${Object.entries(w.set.anchors).map(([k, v]) => `${k}@x${v.x}`).join(', ')}`);
  lines.push('', 'BEATS AS WRITTEN (t = requested start; actors queue, so actual start can be later):');
  for (const b of clip.beats) lines.push(`  ${String(b.t).padStart(5)}  ${(b.actor ?? '-').padEnd(10)} ${b.do.padEnd(8)} ${[b.target && `target=${b.target}`, b.from && `from=${b.from}`, b.effect && `effect=${b.effect}`, b.reaction && `reaction=${b.reaction}`, b.emotion && `emotion=${b.emotion}`, b.shot && `shot=${b.shot}`].filter(Boolean).join(' ')}`);
  lines.push('', 'COMPILED ACTOR SEGMENTS (actual timing):');
  for (const a of w.actors) {
    for (const sg of [...c.actors[a.id].segs].sort((x, y) => x.t0 - y.t0)) {
      lines.push(`  ${a.id.padEnd(10)} ${r1(sg.t0).toFixed(1).padStart(5)}–${r1(sg.t1).toFixed(1).padEnd(5)} ${sg.kind}${sg.reaction ? `:${sg.reaction}` : ''}${sg.mode ? `:${sg.mode}` : ''} x ${r0(sg.x0)}→${r0(sg.x1)}${sg.s0 !== sg.s1 ? ` scale ${r1(sg.s0)}→${r1(sg.s1)}` : ''}`);
    }
    if (c.actors[a.id].hits.length) lines.push(`  ${a.id.padEnd(10)} jolted (hit while busy) at ${c.actors[a.id].hits.map(r1).join(', ')}s`);
  }
  lines.push('', 'PROP TRACKS:');
  for (const [k, segs] of Object.entries(c.props)) {
    lines.push(`  ${k}: ${segs.map((sg) => `${sg.kind}${sg.actor ? `(${sg.actor})` : ''}@${r1(sg.t0)}`).join(' → ')}`);
  }
  lines.push('', 'EFFECTS: ' + (c.effects.map((e) => `${e.kind}@${r1(e.t)}`).join(', ') || 'none'));
  lines.push('VISUAL FX: ' + (c.fx.map((e) => `${e.kind}${e.text ? `"${e.text}"` : ''}@${r1(e.t)}`).join(', ') || 'none'));
  lines.push('CAMERA: ' + ([...c.zooms.map((z) => `zoom ${z.zoom}${z.actor ? ` on ${z.actor}` : ''}@${r1(z.t)}`), ...c.shakes.map((s) => `shake@${r1(s.t)}`)].join(', ') || 'none'));
  lines.push('SOUNDS: ' + c.sfx.filter((e) => e.kind !== 'step').map((e) => `${e.kind}@${r1(e.t)}`).join(', ') + ` (+${c.sfx.filter((e) => e.kind === 'step').length} footsteps)`);
  if (perSecond) {
    lines.push('', 'STATE EVERY 0.5s (x = feet position, airborne = px above floor):');
    for (let t = 0; t <= c.duration + 0.01; t += 0.5) {
      const st = stateAt(c, w, t);
      lines.push(`  t=${st.t.toFixed(1).padStart(4)} ` + st.actors.map((a) => `${a.id}[x${a.x}${a.airborne > 5 ? ` up${a.airborne}` : ''} ${a.facing[0]} ${a.visible ? '' : 'INVISIBLE '}${a.doing}${a.lyingDown ? ' LYING' : ''} ${a.emotion}${a.holding ? ` holds:${a.holding}` : ''}${a.scale !== 1 ? ` size×${a.scale}` : ''}]`).join(' ') + '  props:' + st.props.map((p) => `${p.key}${p.visible ? `@${p.x},${p.y}${p.heldBy ? `(held:${p.heldBy})` : ''}` : '(gone)'}`).join(' ') + (st.effects.length ? `  fx:${st.effects.join(',')}` : ''));
    }
  }
  const lint = lintScene(s);
  lines.push('', 'AUTOMATIC LINT:', ...(lint.length ? lint.map((l) => `  - ${l}`) : ['  (none)']));
  return lines.join('\n');
}

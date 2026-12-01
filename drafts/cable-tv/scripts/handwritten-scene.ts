/** Hand-written scene: beats (and optionally cast/set/props) on an existing scene's world. npx tsx scripts/handwritten-scene.ts director/scenes/m11-handwritten.json */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeWav } from '../src/director/wav';
import { renderSfx } from '../src/engine/sfx';
import { loadScene, type ActionClip } from '../src/scene/render';
import { lintScene } from '../src/scene/report';
import { normalizeDesign } from '../src/scene/design';
import { storyboardScript, type Storyboard } from '../src/director/storyboard';
import { voiceClip } from '../src/director/voice';
import { MacSayTts } from '../src/director/providers/tts';
import { composeSet } from '../src/scene/set';
import type { SceneDraft } from '../src/director/scene';

/** `base` supplies the world; a spec may also bring its own cast, props, set, style or method. */
type Spec = { base: string; id: string; title: string; logline: string; beats: ActionClip['beats']; storyboard?: Storyboard } & Partial<Pick<ActionClip, 'actors' | 'props' | 'set' | 'style' | 'look' | 'motion' | 'targetSeconds' | 'method'>>;
const spec = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Spec;
const root = process.cwd();
const base = JSON.parse(readFileSync(join(root, 'public/clips', spec.base, 'clip.json'), 'utf8')) as ActionClip;
const style = spec.style ?? base.style ?? base.set.style ?? 'toon';
const clip: ActionClip = {
  ...base,
  id: spec.id,
  title: spec.title,
  logline: spec.logline,
  beats: spec.beats,
  method: spec.method ?? 'm11 handwritten: beats written by hand (control for the engine ceiling)',
  style,
  ...(spec.look ? { look: spec.look } : {}),
  ...(spec.motion ? { motion: spec.motion } : {}),
  ...(spec.targetSeconds ? { targetSeconds: spec.targetSeconds } : {}),
  ...(spec.set ? { set: { ...base.set, ...spec.set } } : {}),
  ...(spec.props ? { props: spec.props } : {}),
  ...(spec.actors ? { actors: spec.actors.map((a) => ({ id: a.id, design: normalizeDesign(a.design, a.design?.name, style) })) } : {}),
};
// a storyboard (instead of raw beats) is expanded by the same code the LLM storyboard method uses
if (spec.storyboard) {
  const set = composeSet({ ...clip.set, style: clip.style ?? clip.set.style });
  const draft = { actors: clip.actors.map((a) => ({ id: a.id, personality: '', design: a.design })), props: clip.props, anchors: Object.keys(set.anchors) } as unknown as SceneDraft;
  const sc = storyboardScript(spec.storyboard, draft);
  clip.beats = sc.beats;
  if (sc.lines.length) {
    clip.lines = sc.lines;
    // the script decides the length (squeezing the action would desync it from the dialogue)
    clip.targetSeconds = Math.max(clip.targetSeconds, sc.seconds);
  }
  clip.title = spec.storyboard.title || clip.title;
  clip.logline = spec.storyboard.logline || clip.logline;
}
const s = loadScene(clip);
clip.duration = s.compiled.duration;
const dir = join(root, 'public/clips', spec.id);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'clip.json'), JSON.stringify(clip, null, 1));
if (clip.lines?.length) {
  // voiced: lines get real TTS, mouth tracks and a mix with the SFX
  const mix = await voiceClip(clip, new MacSayTts(join(root, '.cache/tts')));
  writeFileSync(join(dir, 'clip.json'), JSON.stringify(clip, null, 1));
  writeWav(join(dir, 'clip.wav'), mix);
} else writeWav(join(dir, 'clip.wav'), { samples: renderSfx(s.compiled.sfx, clip.duration), sampleRate: 22050 });
const indexFile = join(root, 'public/clips/index.json');
const index: string[] = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : [];
if (!index.includes(spec.id)) writeFileSync(indexFile, JSON.stringify([...index, spec.id].sort()));
console.log(`${spec.id}: ${clip.duration.toFixed(1)}s · notes: ${s.compiled.notes.join(' | ') || 'none'} · lint: ${lintScene(s).join(' | ') || 'clean'}`);

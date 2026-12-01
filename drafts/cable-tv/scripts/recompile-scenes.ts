/** Recompile action clips with the current engine (no API calls): refresh duration and sound. npx tsx scripts/recompile-scenes.ts <id>... */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeWav } from '../src/director/wav';
import { renderSfx } from '../src/engine/sfx';
import { loadScene, type ActionClip } from '../src/scene/render';
import { lintScene } from '../src/scene/report';

for (const id of process.argv.slice(2)) {
  const dir = join(process.cwd(), 'public/clips', id);
  const clip = JSON.parse(readFileSync(join(dir, 'clip.json'), 'utf8')) as ActionClip;
  const s = loadScene(clip);
  clip.duration = s.compiled.duration;
  writeFileSync(join(dir, 'clip.json'), JSON.stringify(clip, null, 1));
  writeWav(join(dir, 'clip.wav'), { samples: renderSfx(s.compiled.sfx, clip.duration), sampleRate: 22050 });
  console.log(`${id}: ${clip.duration.toFixed(1)}s · ${lintScene(s).join(' | ') || 'clean'}`.slice(0, 230));
}

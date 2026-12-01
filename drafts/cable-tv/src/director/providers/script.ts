import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACTIONS, EMOTIONS, type ShowIdentity, type ShowScript } from '../types';
import { PROPS, type PropAsset } from '../../assets/manifest';

export interface WriteOptions {
  episode: number;
  /** titles of earlier episodes on this channel, for continuity */
  previousTitles?: string[];
  /** keep the recurring show name stable once a channel has aired */
  showTitle?: string;
  /** feedback from the director, e.g. "last draft ran 41s, cut it down" */
  notes?: string;
  /** from a season bible: the episode to write */
  plan?: { title: string; logline: string; props: string[] };
  /** channel-specific generated props, allowed in addition to the shared ones */
  extraProps?: PropAsset[];
}

/** Writes the episode for a show identity: hand-written files (Claude) or an LLM (Gemini). */
export interface ScriptProvider {
  write(identity: ShowIdentity, opts: WriteOptions): Promise<ShowScript>;
}

/** Reads scripts from `director/scripts/ch<channel>-ep<episode>.json`, falling back to ep1. */
export class FileScriptProvider implements ScriptProvider {
  constructor(private dir: string) {}

  async write(identity: ShowIdentity, { episode }: WriteOptions): Promise<ShowScript> {
    const candidates = [`ch${identity.channel}-ep${episode}.json`, `ch${identity.channel}-ep1.json`];
    const file = candidates.map((c) => join(this.dir, c)).find(existsSync);
    if (!file) throw new Error(`no script for channel ${identity.channel} in ${this.dir}`);
    const script = JSON.parse(readFileSync(file, 'utf8')) as ShowScript;
    validateScript(script, identity);
    return script;
  }
}

/** Rejects scripts that reference things the stage can't render (the LLM-hallucinated-prop problem). */
export function validateScript(script: ShowScript, identity: ShowIdentity, propIds = PROPS.map((p) => p.id)): void {
  const actors = new Set(identity.cast.map((c) => c.actorId));
  const props = new Set(propIds);
  script.timeline.forEach((cue, i) => {
    const where = `cue ${i}`;
    if ('beat' in cue) return;
    if (!actors.has(cue.actorId)) throw new Error(`${where}: unknown actor ${cue.actorId}`);
    if (cue.emotion && !EMOTIONS.includes(cue.emotion)) throw new Error(`${where}: bad emotion ${cue.emotion}`);
    if (cue.action && !ACTIONS.includes(cue.action)) throw new Error(`${where}: bad action ${cue.action}`);
    if (cue.propOverlay && !props.has(cue.propOverlay)) throw new Error(`${where}: unknown prop ${cue.propOverlay}`);
  });
}

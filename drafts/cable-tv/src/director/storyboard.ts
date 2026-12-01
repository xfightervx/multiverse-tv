/**
 * Storyboard method: the LLM fills a fixed comedy structure instead of writing raw beats, and code expands
 * it into timed engine beats. The structure is what TV-style shorts are built on and what the LLM kept
 * breaking when it wrote beats freely:
 *   opening (who wants what) → three escalating attempts, each = plan → counter → reaction
 *   → a staged tussle over the prop (tug) → a button ending.
 * Reactions are forced to escalate; reaction close-ups and cuts are added by the camera, not the writer.
 */
import type { Beat, Reaction } from '../scene/choreo';
import type { SceneDraft } from './scene';

export const PLANS = ['sneak_grab', 'run_grab', 'distract_point', 'throw_at_rival', 'press_console'] as const;
export const COUNTERS = ['zap_prop', 'zap_hero', 'teleport_grab', 'snatch_back', 'loom', 'hero_trips', 'press_console'] as const;
export const SB_REACTIONS = ['shrug', 'recoil', 'shock', 'cower', 'spin', 'faint'] as const;
export const BUTTONS = ['shrug', 'cheer', 'faint', 'deadpan', 'airlock', 'prize_snatched', 'winner_trips', 'reversal'] as const;
export const EFFECTS_SB = ['alarm', 'lights_off', 'gravity_off'] as const;

export interface Storyboard {
  title: string;
  logline: string;
  hero: string;
  rival: string;
  prop: string;
  want: string;
  opening: { hero: 'sneak_in' | 'walk_in' | 'door' | 'teleport'; rival: 'back_turned' | 'guarding' | 'teleport' };
  attempts: { plan: (typeof PLANS)[number]; counter: (typeof COUNTERS)[number]; reaction: (typeof SB_REACTIONS)[number]; effect?: (typeof EFFECTS_SB)[number] }[];
  tussle: { winner: 'hero' | 'rival'; loserReaction: (typeof SB_REACTIONS)[number] };
  button: { who: 'hero' | 'rival'; beat: (typeof BUTTONS)[number] };
  /** spoken lines (short; the comedy is in them). Optional so older storyboards still expand. */
  lines?: {
    want: string;
    attempts: { plan: string; counter: string; reaction: string }[];
    tussle: string;
    button: string;
  };
}

/** a spoken line placed on the scene timeline (duration filled in by the voicing step) */
export interface ScriptLine {
  t: number;
  actor: string;
  text: string;
  dur?: number;
  /** what the line does (drives delivery: reactions fast and high, comebacks slow and flat, a pause before the punchline) */
  kind?: 'want' | 'plan' | 'counter' | 'reaction' | 'tussle' | 'button';
}

export const CRITIQUE_SYSTEM = `You are a comedy punch-up writer for a dialogue-light adult animated sitcom. You get a storyboard's spoken lines. Rewrite every line that merely describes the action, states the obvious or has no joke, so that it becomes a reversal, an understatement, an over-specific detail or a callback. Keep the good ones word for word. Max 8 words each. The closing punchline must call back to the want line. Keep it broadcast-safe: no slurs, sexual content, real people, brands, companies, governments or agencies (invent fictional ones), no real-world violence. Return the same JSON shape.`;

const LINE_MAX_WORDS = 9;
const REAL_WORLD = /\b(IRS|FBI|CIA|NSA|NASA|FDA|DMV|IKEA|Google|Apple|Amazon|Netflix|Disney|McDonald'?s|Starbucks|Coca[- ]?Cola|Pepsi|Nike|Tesla|Twitter|Facebook|TikTok|YouTube|Walmart)\b/gi;
/** keep lines short and printable; anything odd is dropped rather than voiced on a public stream */
export function cleanLine(s: unknown): string | undefined {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/[\u0000-\u001f]/g, ' ').replace(/[*_#<>{}\[\]\\|`~^]/g, '').replace(/\s+/g, ' ').trim();
  if (!t || !/[a-zA-Z]/.test(t)) return undefined;
  // last line of defence for a public stream: real-world institutions and obvious brands are swapped out
  if (REAL_WORLD.test(t)) {
    const fixed = t.replace(new RegExp(`\\b(?:an?|the)\\s+${REAL_WORLD.source}`, 'gi'), 'a Bureau').replace(REAL_WORLD, 'Bureau');
    return (fixed.charAt(0).toUpperCase() + fixed.slice(1)).split(' ').slice(0, LINE_MAX_WORDS).join(' ');
  }
  return t.split(' ').slice(0, LINE_MAX_WORDS).join(' ');
}
export const estimateLine = (text: string) => 0.36 * text.split(' ').length + 0.4;

const INTENSITY: Record<string, number> = { shrug: 1, recoil: 2, shock: 2, cower: 3, spin: 3, faint: 4 };
const BY_LEVEL: Reaction[] = ['shrug', 'recoil', 'cower', 'faint'];

export function storyboardSchema() {
  const s = (xs: readonly string[]) => ({ type: 'string', enum: xs });
  return {
    type: 'object',
    properties: {
      title: { type: 'string' },
      logline: { type: 'string', description: 'one sentence: the want, the escalation, the twist' },
      hero: { type: 'string', description: 'actor id who wants the prop' },
      rival: { type: 'string', description: 'actor id who keeps it from them' },
      prop: { type: 'string', description: 'prop key both want' },
      want: { type: 'string', description: 'why the hero wants it, one line' },
      opening: { type: 'object', properties: { hero: s(['sneak_in', 'walk_in', 'door', 'teleport']), rival: s(['back_turned', 'guarding', 'teleport']) }, required: ['hero', 'rival'] },
      attempts: {
        type: 'array', minItems: 3, maxItems: 3,
        items: { type: 'object', properties: { plan: s(PLANS), counter: s(COUNTERS), reaction: s(SB_REACTIONS), effect: s(EFFECTS_SB) }, required: ['plan', 'counter', 'reaction'] },
      },
      tussle: { type: 'object', properties: { winner: s(['hero', 'rival']), loserReaction: s(SB_REACTIONS) }, required: ['winner', 'loserReaction'] },
      button: { type: 'object', properties: { who: s(['hero', 'rival']), beat: s(BUTTONS) }, required: ['who', 'beat'] },
      lines: {
        type: 'object',
        description: 'spoken lines, each at most 8 words; this is where the jokes are',
        properties: {
          want: { type: 'string', description: 'hero, at the start: says what they want and why (funny, specific)' },
          attempts: {
            type: 'array', minItems: 3, maxItems: 3,
            items: { type: 'object', properties: { plan: { type: 'string', description: 'hero, as the plan starts' }, counter: { type: 'string', description: 'rival, as they foil it (a deadpan comeback)' }, reaction: { type: 'string', description: 'hero, after it backfires' } }, required: ['plan', 'counter', 'reaction'] },
          },
          tussle: { type: 'string', description: 'hero, mid-struggle' },
          button: { type: 'string', description: 'the button character: the last line of the episode, the punchline' },
        },
        required: ['want', 'attempts', 'tussle', 'button'],
      },
    },
    required: ['title', 'logline', 'hero', 'rival', 'prop', 'want', 'opening', 'attempts', 'tussle', 'button', 'lines'],
  };
}

export const STORYBOARD_SYSTEM = `You are a story editor for a dialogue-free 25-second cartoon short. Fill the storyboard structure:
- One character (hero) wants one prop; the other (rival) keeps it from them.
- Exactly three attempts. Each attempt is the hero's PLAN, the rival's COUNTER, and the hero's REACTION. Each attempt must be bigger and more desperate than the last, and the reactions must escalate (shrug < recoil/shock < cower/spin < faint).
- Then the TUSSLE: both grab the prop and fight over it; pick the winner that is funnier (often the one we least expect).
- Then a BUTTON: one last beat that lands the joke.
Plans: sneak_grab, run_grab, distract_point (point at something so the rival looks away, then grab), throw_at_rival (throw the prop at the rival), press_console (hit a console button; set effect alarm|lights_off|gravity_off).
Counters: zap_prop / zap_hero / teleport_grab / loom (only if the rival has powers), snatch_back, hero_trips (the hero's own plan backfires), press_console.
Buttons (vary them; airlock is the most overused, pick it only if nothing else is funnier): shrug, cheer, faint, deadpan (stares at the camera), airlock (the loser gets sucked out the airlock), prize_snatched (the winner gloats and the loser zaps/teleports the prize away at the last second — needs powers, else they snatch it back), winner_trips (the winner celebrates too hard, leaps and knocks themselves out), reversal (the winner gloats and the loser zaps the winner instead).
The 'want' must be visible: the hero points at the prop at the start. Use only the one prop; ignore other props.
LINES: this is an adult animated sitcom, so the jokes live in the dialogue. Every line at most 8 words.
Joke rule: every line is a reversal, an understatement, an over-specific detail or a callback. NEVER describe what is happening on screen ("I'm spinning", "Gravity is back", "I got the donut" are banned).
The hero's desperation escalates; the rival stays smug and deadpan. The closing punchline calls back to the hero's want line.
Examples of the tone (do not reuse them): want "Last snack cube on the ship. Mine." / plan "Nobody move. Especially you, snack." / comeback "Finders keepers. Zappers, also keepers." / reaction "I hate physics." / tussle "Let go of my emotional support cube!" / button "Airlock's open. Snack time's closed." Broadcast-safe for a public stream: no slurs, no sexual content, no real people, brands, products, companies, governments or agencies (invent fictional ones), no real-world violence or self-harm.
Use the given actor ids and prop keys exactly.`;

/** Expand a storyboard into timed beats for the engine. */
export function storyboardBeats(sb: Storyboard, d: SceneDraft): Beat[] {
  return storyboardScript(sb, d).beats;
}

/** Expand a storyboard into timed beats and spoken lines. */
export function storyboardScript(sb: Storyboard, d: SceneDraft): { beats: Beat[]; lines: ScriptLine[]; seconds: number } {
  const lines: ScriptLine[] = [];
  const talk = !!sb.lines;
  const say = (t: number, actor: string, text: unknown, kind?: ScriptLine['kind']) => {
    const c = cleanLine(text);
    if (c) lines.push({ t: +t.toFixed(2), actor, text: c, kind });
    return c ? estimateLine(c) : 0;
  };
  const ids = d.actors.map((a) => a.id);
  const pickId = (ref: string, fallback: string) => ids.find((i) => i === ref) ?? ids.find((i) => d.actors.find((a) => a.id === i)!.design.name.toLowerCase().includes(ref.toLowerCase())) ?? fallback;
  const hero = pickId(sb.hero, ids[0]);
  const rival = pickId(sb.rival, ids.find((i) => i !== hero)!);
  const prop = d.props.find((p) => p.key === sb.prop)?.key ?? d.props[0].key;
  const powered = (id: string) => !!d.actors.find((a) => a.id === id)?.design.powers;
  const consoles = d.anchors.filter((a) => a.startsWith('console'));
  const beats: Beat[] = [];
  const B = (t: number, b: Omit<Beat, 't'>) => beats.push({ t: +t.toFixed(2), ...b });

  // opening: establish who's where and who wants what
  const o = sb.opening;
  if (o.hero === 'door' || o.hero === 'teleport') B(0, { actor: hero, do: 'enter', from: o.hero === 'door' ? 'door' : 'teleport' });
  else B(0, { actor: hero, do: 'enter', from: 'left', target: 'left' });
  if (o.rival === 'teleport') B(0.3, { actor: rival, do: 'enter', from: 'teleport' });
  if (o.rival === 'back_turned') B(0.8, { actor: rival, do: 'walk', target: 'door' });
  else B(0.6, { actor: rival, do: 'emote', emotion: 'squint' });
  B(1.4, { actor: hero, do: 'point', target: prop });
  const wantDur = talk ? say(1.7, hero, sb.lines!.want, 'want') : 0;

  // three attempts (~5.6 s each, ~7.4 s with dialogue), reactions forced to escalate
  let level = 0;
  let t = Math.max(3.0, 1.7 + wantDur + 0.4);
  const lead = talk ? 0.5 : 0;
  const slot = talk ? 6.4 : 5.6;
  /** when gravity was last switched off (the tussle has to wait until things have landed) */
  let gravityOff = -99;
  sb.attempts.slice(0, 3).forEach((a, i) => {
    let reaction = a.reaction as Reaction;
    if ((INTENSITY[reaction] ?? 1) <= level) reaction = BY_LEVEL[Math.min(BY_LEVEL.length - 1, level)];
    level = INTENSITY[reaction] ?? level + 1;
    const effect = a.effect ?? (['alarm', 'lights_off', 'gravity_off'] as const)[i % 3];
    const al = sb.lines?.attempts?.[i];
    if (talk) say(t, hero, al?.plan, 'plan');
    t += lead;
    const con = consoles[i % Math.max(1, consoles.length)] ?? 'center';
    switch (a.plan) {
      case 'sneak_grab': B(t, { actor: hero, do: 'sneak', target: prop }); B(t + 2.4, { actor: hero, do: 'pickup', target: prop }); break;
      case 'run_grab': B(t, { actor: hero, do: 'run', target: prop }); B(t + 1.2, { actor: hero, do: 'pickup', target: prop }); break;
      case 'distract_point': B(t, { actor: hero, do: 'point', target: 'window' }); B(t + 1.0, { actor: rival, do: 'walk', target: 'window' }); B(t + 1.6, { actor: hero, do: 'pickup', target: prop }); break;
      case 'throw_at_rival': B(t, { actor: hero, do: 'pickup', target: prop }); B(t + 1.0, { actor: hero, do: 'throw', target: rival }); break;
      case 'press_console': B(t, { actor: hero, do: 'run', target: con }); B(t + 1.2, { actor: hero, do: 'press', target: con, effect }); if (effect === 'gravity_off') gravityOff = t + 1.6; break;
    }
    const tc = t + 2.9 + (talk ? 0.3 : 0);
    if (talk) say(tc - 0.1, rival, al?.counter, 'counter');
    const counter = !powered(rival) && ['zap_prop', 'zap_hero', 'teleport_grab', 'loom'].includes(a.counter) ? 'snatch_back' : a.counter;
    switch (counter) {
      case 'zap_prop': B(tc, { actor: rival, do: 'zap', target: prop }); break;
      case 'zap_hero': B(tc, { actor: rival, do: 'zap', target: hero }); break;
      case 'teleport_grab': B(tc, { actor: rival, do: 'teleport', target: prop }); B(tc + 0.8, { actor: rival, do: 'pickup', target: prop }); break;
      case 'snatch_back': B(tc, { actor: rival, do: 'run', target: prop }); B(tc + 0.9, { actor: rival, do: 'pickup', target: prop }); break;
      case 'loom': B(tc, { actor: rival, do: 'grow' }); break;
      case 'press_console': B(tc, { actor: rival, do: 'press', target: consoles[(i + 1) % Math.max(1, consoles.length)] ?? 'center', effect }); if (effect === 'gravity_off') gravityOff = tc + 0.6; break;
      case 'hero_trips': break;
    }
    B(tc + 1.3, { actor: hero, do: 'react', reaction });
    if (talk) say(tc + 2.3, hero, al?.reaction, 'reaction');
    // no dead air: the rival rubs it in
    B(tc + (talk ? 3.6 : 2.5), { actor: rival, do: 'point', target: hero });
    t += slot - lead;
  });

  // the tussle: make sure the rival has it, then the hero grabs on and they fight over it
  const tt = Math.max(t + 0.2, gravityOff + 5.6);
  B(tt - 1.4, { actor: rival, do: 'pickup', target: prop });
  const winner = sb.tussle.winner === 'hero' ? hero : rival;
  B(tt, { actor: hero, do: 'tug', target: prop, winner, reaction: sb.tussle.loserReaction as Reaction });
  if (talk) say(tt + 0.6, hero, sb.lines!.tussle, 'tussle');

  // the button
  const tb = tt + 3.4;
  const who = sb.button.who === 'hero' ? hero : rival;
  const loser = winner === hero ? rival : hero;
  switch (sb.button.beat) {
    case 'airlock': {
      const con = consoles[consoles.length - 1];
      if (con && d.anchors.includes('door')) {
        // the loser's fall (+ getting up) runs first, then they head for the door, then the winner hits the button
        const fall = 2.2 + (INTENSITY[sb.tussle.loserReaction] ?? 2) * 0.45;
        B(tt + fall, { actor: loser, do: 'run', target: 'door' });
        B(tt + fall + 1.8, { actor: winner, do: 'press', target: con, effect: 'door_open' });
        break;
      }
      B(tb, { actor: who, do: 'react', reaction: 'cheer' });
      break;
    }
    case 'deadpan': B(tb, { actor: who, do: 'emote', emotion: 'squint' }); break;
    case 'prize_snatched':
      B(tb - 1.2, { actor: winner, do: 'react', reaction: 'cheer' });
      if (powered(loser)) B(tb, { actor: loser, do: 'zap', target: prop });
      else { B(tb - 0.2, { actor: loser, do: 'run', target: prop }); B(tb + 0.8, { actor: loser, do: 'pickup', target: prop }); }
      B(tb + 1.6, { actor: winner, do: 'react', reaction: 'shock' });
      break;
    case 'winner_trips':
      B(tb - 1.2, { actor: winner, do: 'react', reaction: 'cheer' });
      B(tb, { actor: winner, do: 'jump' });
      B(tb + 0.9, { actor: winner, do: 'react', reaction: 'faint' });
      break;
    case 'reversal':
      B(tb - 1.2, { actor: winner, do: 'react', reaction: 'cheer' });
      if (powered(loser)) B(tb, { actor: loser, do: 'zap', target: winner });
      else { B(tb - 0.2, { actor: loser, do: 'run', target: prop }); B(tb + 0.8, { actor: loser, do: 'pickup', target: prop }); B(tb + 1.6, { actor: winner, do: 'react', reaction: 'shock' }); }
      break;
    default: B(tb, { actor: who, do: 'react', reaction: sb.button.beat as Reaction });
  }
  // the punchline: after the button beat lands
  if (talk) {
    const last = Math.max(...beats.map((b) => b.t));
    say(last + 1.4, who, sb.lines!.button, 'button');
  }
  return { beats: beats.sort((a, b) => a.t - b.t), lines: lines.sort((a, b) => a.t - b.t), seconds: Math.ceil(Math.max(...beats.map((b) => b.t), ...lines.map((l) => l.t + estimateLine(l.text))) + 1.2) };
}

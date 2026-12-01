/**
 * Asset registry shared by the Director (Node) and the stage (browser).
 * Adding a background/prop = drop an SVG in public/assets/ and add an entry here.
 * Adding a character = add a rig entry; parts are drawn by src/components/stage/rig.ts.
 */

export interface BackgroundAsset {
  id: string;
  file: string;
  /** optional layer drawn in front of the cast (e.g. a news desk) */
  foreground?: string;
}

export interface PropAsset {
  id: string;
  file: string;
  /** what it depicts — given to the script writer so it can pick props that fit */
  description: string;
}

export interface Slot {
  /** feet position, % of stage width/height */
  x: number;
  y: number;
  scale: number;
  facing: 1 | -1;
}

export interface ShowFormat {
  id: string;
  label: string;
  /** brief for the script writer */
  brief: string;
  backgrounds: string[];
  /** slot 0 is always the host and is filled by a character that can speak words */
  slots: Slot[];
  /** where prop graphics pop up, % of stage */
  propBox: { x: number; y: number; w: number; h: number };
}

export type HeadShape = 'round' | 'tall' | 'square' | 'blob';
export type BodyShape = 'suit' | 'robe' | 'none';
export type Accessory = 'none' | 'antennae' | 'tophat' | 'horns' | 'hairdo';

export interface TtsVoice {
  /** macOS `say` voice for now; other TTS providers map this however they like */
  voice: string;
  rate: number;
  /** pitch multiplier applied after synthesis (duration preserved) */
  pitch: number;
}

export interface CharacterAsset {
  id: string;
  name: string;
  rig: {
    head: HeadShape;
    body: BodyShape;
    skin: string;
    outfit: string;
    eyes: 1 | 2 | 3;
    accessory: Accessory;
    /** id from MOUTH_STYLES; decides via canArticulate() whether they speak words or gibberish */
    mouth: string;
  };
  /** used when the mouth can articulate */
  tts: TtsVoice;
  personality: string;
}

export const BACKGROUNDS: BackgroundAsset[] = [
  { id: 'bg_newsroom', file: '/assets/bg/newsroom.svg', foreground: '/assets/bg/newsdesk.svg' },
  { id: 'bg_infomercial', file: '/assets/bg/infomercial.svg' },
  { id: 'bg_talkshow', file: '/assets/bg/talkshow.svg', foreground: '/assets/bg/talkshow-couch.svg' },
];

export const PROPS: PropAsset[] = [
  { id: 'prop_gravity_hands', file: '/assets/props/gravity-hands.svg', description: 'diagram: invisible hands pulling a pair of pants down' },
  { id: 'prop_stock_crash', file: '/assets/props/stock-crash.svg', description: 'stock chart crashing through the floor' },
  { id: 'prop_three_nostrils', file: '/assets/props/three-nostrils.svg', description: 'a nose with three nostrils' },
  { id: 'prop_mystery_box', file: '/assets/props/mystery-box.svg', description: 'a product box with a question mark, "AS SEEN ON TV"' },
  { id: 'prop_planet', file: '/assets/props/planet.svg', description: 'a ringed planet with a worried face' },
];

export const FORMATS: ShowFormat[] = [
  {
    id: 'news',
    label: 'Breaking news',
    brief: 'A deadpan news anchor reports absurd breaking news, then throws to a field correspondent.',
    backgrounds: ['bg_newsroom'],
    slots: [
      { x: 32, y: 96, scale: 1, facing: 1 },
      { x: 70, y: 96, scale: 0.95, facing: -1 },
    ],
    propBox: { x: 41, y: 5, w: 21, h: 33 },
  },
  {
    id: 'infomercial',
    label: 'Infomercial',
    brief: 'An over-excited salesperson pitches a useless product; a sidekick reacts.',
    backgrounds: ['bg_infomercial'],
    slots: [
      { x: 36, y: 98, scale: 1.05, facing: 1 },
      { x: 72, y: 98, scale: 0.9, facing: -1 },
    ],
    propBox: { x: 45, y: 5, w: 17, h: 31 },
  },
  {
    id: 'talkshow',
    label: 'Late-night talk show',
    brief: 'A talk-show host interviews a bizarre celebrity guest about their new project.',
    backgrounds: ['bg_talkshow'],
    slots: [
      { x: 30, y: 92, scale: 0.95, facing: 1 },
      { x: 68, y: 92, scale: 0.95, facing: -1 },
    ],
    propBox: { x: 40, y: 8, w: 22, h: 26 },
  },
];

export const CHARACTERS: CharacterAsset[] = [
  {
    id: 'gloria',
    name: 'Gloria Vantablack',
    rig: { head: 'round', body: 'suit', skin: '#76c893', outfit: '#2b3a67', eyes: 2, accessory: 'antennae', mouth: 'classic_lips' },
    tts: { voice: 'Kathy', rate: 185, pitch: 1.08 },
    personality: 'unflappable veteran anchor, treats everything as perfectly normal',
  },
  {
    id: 'dale',
    name: 'Dale Hornsby',
    rig: { head: 'square', body: 'suit', skin: '#f2c29b', outfit: '#6b2737', eyes: 2, accessory: 'hairdo', mouth: 'toon_line' },
    tts: { voice: 'Fred', rate: 205, pitch: 0.95 },
    personality: 'sweaty, overconfident, slightly too loud',
  },
  {
    id: 'chip',
    name: 'Chip Megadeal',
    rig: { head: 'square', body: 'suit', skin: '#f7d774', outfit: '#d62828', eyes: 2, accessory: 'none', mouth: 'big_grin' },
    tts: { voice: 'Ralph', rate: 200, pitch: 1.15 },
    personality: 'infomercial salesman who has not blinked since 1994',
  },
  {
    id: 'kevork',
    name: 'Kevork the Correspondent',
    rig: { head: 'tall', body: 'robe', skin: '#6fb7e8', outfit: '#f4a261', eyes: 2, accessory: 'tophat', mouth: 'beak' },
    tts: { voice: 'Trinoids', rate: 180, pitch: 1.2 },
    personality: 'bird-like field reporter, extremely passionate, speaks only Glorpish',
  },
  {
    id: 'mort',
    name: 'Mort',
    rig: { head: 'blob', body: 'none', skin: '#e58cc0', outfit: '#e58cc0', eyes: 2, accessory: 'none', mouth: 'muppet_flap' },
    tts: { voice: 'Junior', rate: 190, pitch: 1.3 },
    personality: 'felt blob sidekick, enthusiastic about everything',
  },
  {
    id: 'xelthar',
    name: 'Xelthar the Eternal',
    rig: { head: 'round', body: 'robe', skin: '#b48ad8', outfit: '#3c096c', eyes: 3, accessory: 'horns', mouth: 'iris' },
    tts: { voice: 'Zarvox', rate: 150, pitch: 0.7 },
    personality: 'ancient cosmic being promoting a podcast',
  },
];

export const byId = <T extends { id: string }>(items: T[], id: string): T => {
  const found = items.find((i) => i.id === id);
  if (!found) throw new Error(`unknown asset id: ${id}`);
  return found;
};

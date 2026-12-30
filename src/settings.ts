import { HUNTERS, type HunterId } from './sim/arsenal';
import { plainLayout, readLayout, type Layout, type Way } from './input/layout';
import type { Skill } from './sim/bots';
import { ARENAS, type ArenaId } from './sim/room';

const KEY = 'peak-fowler-settings';

/** The choices offered for each option in the menu. The first save picks from `DEFAULTS`. */
export const CHOICES = {
  hunter: Object.keys(HUNTERS) as HunterId[],
  opponents: ['1', '2', '3', 'none'],
  arena: Object.keys(ARENAS) as ArenaId[],
  skill: ['easy', 'medium', 'hard'] as Skill[],
};

/** What each part of the picture can be set to, from the lightest to the best looking. */
export const GRAPHICS = {
  resolution: ['low', 'medium', 'high'],
  shadows: ['off', 'soft', 'sharp'],
  surfaces: ['simple', 'deep'],
  /** `interactive` is mist that hunters and spells stir. No preset picks it, because it asks the most. */
  mist: ['off', 'light', 'full', 'interactive'],
  castle: ['off', 'simple', 'full'],
  reflections: ['off', 'on'],
  /** Whether spells light up the walls, floors and hunters around them. */
  spellLight: ['off', 'on'],
  /** Whether hot air bends what is behind Ember's fire. */
  shimmer: ['off', 'on'],
} as const;
export type Graphics = { -readonly [K in keyof typeof GRAPHICS]: (typeof GRAPHICS)[K][number] };

/** Ready-made picks for all of them. */
export const PRESETS: Record<'low' | 'medium' | 'high', Graphics> = {
  low: { resolution: 'low', shadows: 'off', surfaces: 'simple', mist: 'off', castle: 'simple', reflections: 'off', spellLight: 'off', shimmer: 'off' },
  medium: { resolution: 'medium', shadows: 'soft', surfaces: 'simple', mist: 'light', castle: 'simple', reflections: 'on', spellLight: 'off', shimmer: 'off' },
  high: { resolution: 'high', shadows: 'sharp', surfaces: 'deep', mist: 'full', castle: 'full', reflections: 'on', spellLight: 'on', shimmer: 'on' },
};

export interface Settings {
  sensitivity: number;
  aimHelp: boolean;
  /** Auto fire: whether spells cast themselves on touchscreens while the crosshair is on someone. */
  autoCast: boolean;
  /** Whether to load everything a match can show before it starts, so that nothing holds up the game later. */
  optimize: boolean;
  /** Whether a line under the crosshair names whoever you have just eliminated. */
  killText: boolean;
  /** Whether the game lies on its side on a phone that is held upright. */
  sideways: boolean;
  /** Whether a touchscreen shows the button for seeing yourself from outside. */
  debugViews: boolean;
  /** Where the player put the touch controls. */
  layouts: Record<Way, Layout>;
  /** Volumes, from 0 to 1. */
  music: number;
  effects: number;
  voices: number;
  hunter: HunterId;
  /** How many bots to fight. "none" is practice with still targets. */
  opponents: string;
  /** Where matches are held. Practice has its own room. */
  arena: ArenaId;
  skill: Skill;
  graphics: Graphics;
}

const DEFAULTS: Settings = { sensitivity: 1, aimHelp: true, autoCast: true, optimize: false, killText: true, sideways: true, debugViews: false, layouts: { landscape: plainLayout(), portrait: plainLayout() }, music: 0.5, effects: 1, voices: 1, hunter: 'kestrel', opponents: '3', arena: 'castle', skill: 'easy', graphics: PRESETS.high };

/** `phone` starts with slightly lighter graphics. */
export function loadSettings(phone: boolean): Settings {
  const settings = { ...DEFAULTS, graphics: { ...PRESETS[phone ? 'medium' : 'high'] }, layouts: { ...DEFAULTS.layouts } };
  // Storage can be missing or blocked, for example in a private window.
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (saved.sensitivity >= 0.3 && saved.sensitivity <= 2.5) settings.sensitivity = saved.sensitivity;
    // Older saves have an "autoFire" from when it was off at first, which most players never chose. It is left behind.
    for (const key of ['aimHelp', 'autoCast', 'optimize', 'killText', 'sideways', 'debugViews'] as const) if (typeof saved[key] === 'boolean') settings[key] = saved[key];
    for (const way of ['landscape', 'portrait'] as const) settings.layouts[way] = readLayout(saved.layouts?.[way]);
    // Older saves only had sound on or off.
    if (saved.sound === false) settings.music = settings.effects = 0;
    const read = (key: 'music' | 'effects' | 'voices') => {
      if (typeof saved[key] === 'number' && saved[key] >= 0 && saved[key] <= 1) settings[key] = saved[key];
    };
    read('music');
    read('effects');
    // In older saves the voices were among the effects.
    settings.voices = settings.effects;
    read('voices');
    if (CHOICES.hunter.includes(saved.hunter)) settings.hunter = saved.hunter;
    if (CHOICES.opponents.includes(saved.opponents)) settings.opponents = saved.opponents;
    if (CHOICES.arena.includes(saved.arena)) settings.arena = saved.arena;
    if (CHOICES.skill.includes(saved.skill)) settings.skill = saved.skill;
    for (const key of Object.keys(GRAPHICS) as (keyof Graphics)[]) {
      if ((GRAPHICS[key] as readonly string[]).includes(saved.graphics?.[key])) Object.assign(settings.graphics, { [key]: saved.graphics[key] });
    }
    // Older saves say nothing about surfaces or heat distortion. Those who had turned the graphics down get the light ones.
    if (saved.graphics && settings.graphics.shadows !== 'sharp') {
      if (!saved.graphics.surfaces) settings.graphics.surfaces = 'simple';
      if (!saved.graphics.shimmer) settings.graphics.shimmer = 'off';
    }
  } catch {}
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {}
}

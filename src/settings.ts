import { HUNTERS, type HunterId } from './sim/arsenal';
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

export interface Settings {
  sensitivity: number;
  aimHelp: boolean;
  /** Whether to load everything a match can show before it starts, so that nothing holds up the game later. */
  optimize: boolean;
  /** Volumes, from 0 to 1. */
  music: number;
  effects: number;
  hunter: HunterId;
  /** How many bots to fight. "none" is practice with still targets. */
  opponents: string;
  /** Where matches are held. Practice has its own room. */
  arena: ArenaId;
  skill: Skill;
}

const DEFAULTS: Settings = { sensitivity: 1, aimHelp: true, optimize: false, music: 0.5, effects: 1, hunter: 'kestrel', opponents: '3', arena: 'castle', skill: 'easy' };

export function loadSettings(): Settings {
  const settings = { ...DEFAULTS };
  // Storage can be missing or blocked, for example in a private window.
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (saved.sensitivity >= 0.3 && saved.sensitivity <= 2.5) settings.sensitivity = saved.sensitivity;
    for (const key of ['aimHelp', 'optimize'] as const) if (typeof saved[key] === 'boolean') settings[key] = saved[key];
    // Older saves only had sound on or off.
    if (saved.sound === false) settings.music = settings.effects = 0;
    for (const key of ['music', 'effects'] as const) if (typeof saved[key] === 'number' && saved[key] >= 0 && saved[key] <= 1) settings[key] = saved[key];
    if (CHOICES.hunter.includes(saved.hunter)) settings.hunter = saved.hunter;
    if (CHOICES.opponents.includes(saved.opponents)) settings.opponents = saved.opponents;
    if (CHOICES.arena.includes(saved.arena)) settings.arena = saved.arena;
    if (CHOICES.skill.includes(saved.skill)) settings.skill = saved.skill;
  } catch {}
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {}
}

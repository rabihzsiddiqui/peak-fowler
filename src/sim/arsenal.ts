// Numbers for every spell and hunter in one place, for easy tuning.

export type SpellId = 'bolt' | 'ember' | 'ray';
export type HunterId = 'kestrel' | 'tusk';

export interface Spell {
  name: string;
  damage: number;
  interval: number; // seconds between shots
  ammo: number; // casts gained from a pickup; a hunter's own spell never runs out
}

export const SPELL_ORDER: SpellId[] = ['bolt', 'ember', 'ray'];

export const SPELLS: Record<SpellId, Spell> = {
  bolt: { name: 'Bolt', damage: 8, interval: 0.11, ammo: 60 },
  ember: { name: 'Ember', damage: 38, interval: 0.7, ammo: 10 },
  ray: { name: 'Ray', damage: 60, interval: 1.1, ammo: 5 },
};

/** A hunter's own spell type hits harder in their hands. */
export const OWN_SPELL_BONUS = 1.25;

export const BOLT = { speed: 70, life: 1.2, chargeTime: 0.9, chargedDamage: 48, chargedSize: 0.3 };
export const EMBER = { speed: 24, lift: 3, gravity: 16, life: 4, radius: 2.8 };
export const RAY = { range: 80 };

export interface Form {
  name: string;
  height: number;
  speed: number;
  accel: number;
  /** Jumps in a row, counting the one from the ground. */
  jumps: number;
  attack: 'mine' | 'ram';
}

export interface Hunter {
  name: string;
  summary: string;
  spell: SpellId;
  speed: number;
  form: Form;
}

export const HUNTERS: Record<HunterId, Hunter> = {
  kestrel: {
    name: 'Kestrel',
    summary: 'Fast. Casts Bolt. Turns into a blue bird that skims the ground, jumps three times and drops bursting seeds.',
    spell: 'bolt',
    speed: 8.5,
    form: { name: 'Bird', height: 0.7, speed: 13, accel: 32, jumps: 3, attack: 'mine' },
  },
  tusk: {
    name: 'Tusk',
    summary: 'Heavy. Casts Ember. Turns into a boar that charges through anyone in the way.',
    spell: 'ember',
    speed: 7.2,
    form: { name: 'Boar', height: 1.1, speed: 9, accel: 45, jumps: 1, attack: 'ram' },
  },
};

export const MINE = { fuse: 1, max: 3, interval: 0.35, damage: 35, radius: 2.4 };
export const RAM = { speed: 21, time: 0.35, cooldown: 1.2, damage: 50, reach: 0.9 };

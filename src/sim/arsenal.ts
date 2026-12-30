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
/** What Bolt becomes when Kestrel, whose own spell it is, keeps holding for `time` seconds past a full charge. */
export const OVERCHARGE = { time: 0.4, damage: 72, size: 0.6 };
/**
 * An overcharged Bolt is drawn to an opponent who was within `cone` of the crosshair, measured from the edge of their body.
 * It turns at most `turn` radians a second, so it forgives a near miss, but running on or jumping still dodges it.
 */
export const PULL = { cone: 0.08, turn: 0.4, giveUp: 0.35 };
export const EMBER = {
  speed: 24, lift: 3, gravity: 16, life: 4, radius: 2.8, size: 0.12,
  selfDamage: 6, // what the caster takes from their own blast, whoever they are
  launch: 11, // how fast their own blast throws the caster, in metres a second, for a blast jump
  // Only Tusk, whose own spell it is, can charge it.
  chargeTime: 1, chargedDamage: 46, chargedRadius: 3.8, chargedSize: 0.34, chargedLaunch: 15, chargedSelfDamage: 9,
};
/** Set off by a charged Ember. A partial charge burns for a shorter time. */
export const BURN = { time: 3, interval: 0.5, damage: 2 };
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
  /** What they are called in their other colours. */
  alternate: string;
  summary: string;
  spell: SpellId;
  speed: number;
  form: Form;
}

export const HUNTERS: Record<HunterId, Hunter> = {
  kestrel: {
    name: 'Kestrel',
    alternate: 'Hawk',
    summary: 'Fast. Casts Bolt, and can overcharge it to gold. Turns into a bird that jumps three times and drops bursting seeds.',
    spell: 'bolt',
    speed: 8.5,
    form: { name: 'Bird', height: 0.7, speed: 13, accel: 32, jumps: 3, attack: 'mine' },
  },
  tusk: {
    name: 'Tusk',
    alternate: 'Ivory',
    summary: 'Heavy. Casts Ember, and can charge it into a bigger blast that burns. Turns into a boar that charges through anyone in the way, and sends out a shockwave when he hits a wall head-on or dives to the ground.',
    spell: 'ember',
    speed: 7.2,
    form: { name: 'Boar', height: 1.1, speed: 9, accel: 45, jumps: 1, attack: 'ram' },
  },
};

export const MINE = { fuse: 1, max: 3, interval: 0.35, damage: 35, radius: 2.4 };
/**
 * The boar's charge. Whoever it hits is thrown ahead of him at `push` and up at `lift`, in metres a second, and he keeps
 * the share `after` of his speed, so that they fly clear of him.
 */
export const RAM = { speed: 21, time: 0.35, cooldown: 1.2, damage: 50, reach: 0.9, push: 13, lift: 5, after: 0.4 };
/**
 * The shockwave of a charge that ends in a wall. It takes a run-up of `runUp` metres, and a charge that meets the wall
 * within `angle` of straight on, in radians. Any more slanted than that, he only scrapes along it.
 */
export const CRASH = { angle: (35 * Math.PI) / 180, runUp: 1, damage: 26, radius: 3.4, push: 8, lift: 4.5, back: 5, hop: 2.5 };
/**
 * The boar's charge from the air, aimed down by at least `aim` radians while he is at least `clear` metres up. He dives
 * where he aims, and the shockwave where he lands grows with the height he dived from: `least` up to `low` metres, `most`
 * from `high` metres.
 */
export const POUND = {
  aim: (35 * Math.PI) / 180, clear: 0.5, speed: 26, time: 2, low: 1, high: 5.5,
  least: { damage: 14, radius: 2.4, push: 5, lift: 3.5 }, most: { damage: 45, radius: 5.6, push: 11, lift: 7 },
};

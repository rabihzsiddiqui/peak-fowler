// Numbers for every weapon and hunter in one place, for easy tuning.

export type WeaponId = 'pulse' | 'lob' | 'beam';
export type HunterId = 'kestrel' | 'tusk';

export interface Weapon {
  name: string;
  damage: number;
  interval: number; // seconds between shots
  ammo: number; // carried after a pickup; a hunter's own weapon never runs out
}

export const WEAPON_ORDER: WeaponId[] = ['pulse', 'lob', 'beam'];

export const WEAPONS: Record<WeaponId, Weapon> = {
  pulse: { name: 'Pulse', damage: 12, interval: 0.15, ammo: 60 },
  lob: { name: 'Lob', damage: 40, interval: 0.7, ammo: 10 },
  beam: { name: 'Beam', damage: 60, interval: 1.1, ammo: 5 },
};

/** A hunter's own weapon type hits harder in their hands. */
export const OWN_WEAPON_BONUS = 1.25;

export const PULSE = { speed: 60, life: 1.2, chargeTime: 0.9, chargedDamage: 60, chargedSize: 0.3 };
export const LOB = { speed: 24, lift: 3, gravity: 16, life: 4, radius: 2.8 };
export const BEAM = { range: 80 };

export interface Form {
  name: string;
  height: number;
  speed: number;
  accel: number;
  attack: 'mine' | 'ram';
}

export interface Hunter {
  name: string;
  summary: string;
  weapon: WeaponId;
  speed: number;
  form: Form;
}

export const HUNTERS: Record<HunterId, Hunter> = {
  kestrel: {
    name: 'Kestrel',
    summary: 'Fast. Pulse cannon. Skimmer form glides low and drops mines.',
    weapon: 'pulse',
    speed: 8.5,
    form: { name: 'Skimmer', height: 0.7, speed: 13, accel: 32, attack: 'mine' },
  },
  tusk: {
    name: 'Tusk',
    summary: 'Heavy. Lob cannon. Rammer form charges through targets.',
    weapon: 'lob',
    speed: 7.2,
    form: { name: 'Rammer', height: 1.1, speed: 9, accel: 45, attack: 'ram' },
  },
};

export const MINE = { fuse: 1, max: 3, interval: 0.35, damage: 35, radius: 2.4 };
export const RAM = { speed: 21, time: 0.35, cooldown: 1.2, damage: 60, reach: 0.9 };

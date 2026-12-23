import type { SpellId } from './arsenal';
import type { Vec3 } from './vec';

export type SolidStyle = 'floor' | 'wall' | 'platform' | 'crate';

/** A solid box. With `rise`, its top slopes from `min.y` up to `max.y` towards that side. */
export interface Solid {
  min: Vec3;
  max: Vec3;
  rise?: '+x' | '-x' | '+z' | '-z';
  style: SolidStyle;
}

/** Throws anyone who steps on it, at this velocity. */
export interface Pad {
  pos: Vec3;
  vel: Vec3;
}

export interface Room {
  solids: Solid[];
  spawns: { pos: Vec3; yaw: number }[];
  /** A high place in the moonlight where the menu shows your hunter. */
  stage: Vec3;
  targets: Vec3[];
  pickups: { kind: SpellId | 'health'; pos: Vec3 }[];
  pads: Pad[];
}

function box(
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  style: SolidStyle,
  rise?: Solid['rise'],
): Solid {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, style, rise };
}

/** Practice with still targets. Units are metres. The spawn is at the south end, looking north along -z. */
export const testRoom: Room = {
  solids: [
    box(-13, -1, -17, 13, 0, 17, 'floor'),
    box(-13, 0, -17, -12, 7, 17, 'wall'),
    box(12, 0, -17, 13, 7, 17, 'wall'),
    box(-12, 0, -17, 12, 7, -16, 'wall'),
    box(-12, 0, 16, 12, 7, 17, 'wall'),

    // Centre block with a ramp on its south side and a tunnel that only movement forms fit through.
    box(-3, 0, -1, 3, 1.8, 1, 'platform'),
    box(-3, 0, -5, 3, 1.8, -3, 'platform'),
    box(-3, 1.25, -3, 3, 1.8, -1, 'platform'),
    box(-1.5, 0, 1, 1.5, 1.8, 6, 'platform', '-z'),

    // North balcony, reached by a side ramp or by double jumping from the centre block.
    box(-12, 0, -16, 12, 3, -11, 'platform'),
    box(9, 0, -11, 12, 3, -2, 'platform', '-z'),

    // Cover and jumping crates.
    box(-9, 0, 3, -7, 1, 5, 'crate'),
    box(-9, 0, -3, -7, 2, -1, 'crate'),
    box(6, 0, 5, 8, 1, 7, 'crate'),
    box(-5, 3, -14, -3, 4, -12.5, 'crate'),
    box(3, 3, -14, 5, 4, -12.5, 'crate'),
  ],
  spawns: [{ pos: { x: 0, y: 0, z: 13 }, yaw: 0 }],
  stage: { x: 0, y: 1.8, z: 0 },
  pads: [],
  targets: [
    { x: -5, y: 1.4, z: 2 },
    { x: 5, y: 1.4, z: 1 },
    { x: 0, y: 3.4, z: -3 },
    { x: -8, y: 3.4, z: -2 },
    { x: -9, y: 4.6, z: -14 },
    { x: 0, y: 4.6, z: -14 },
    { x: 9, y: 4.6, z: -14 },
    { x: 10.5, y: 1.4, z: 9 },
  ],
  pickups: [
    { kind: 'bolt', pos: { x: -10, y: 0, z: 10 } },
    { kind: 'ember', pos: { x: 5, y: 0, z: -8 } },
    { kind: 'ray', pos: { x: 0, y: 0, z: -2 } },
  ],
};

/**
 * The first match arena: a central tower with a tunnel through it, two balconies joined to it by bridges,
 * and more tunnels under the balconies. The layout is the same after half a turn, so no corner is favoured.
 */
export const arena: Room = {
  solids: [
    box(-21, -1, -21, 21, 0, 21, 'floor'),
    box(-21, 0, -21, -20, 9, 21, 'wall'),
    box(20, 0, -21, 21, 9, 21, 'wall'),
    box(-20, 0, -21, 20, 9, -20, 'wall'),
    box(-20, 0, 20, 20, 9, 21, 'wall'),

    // Tower, with a tunnel from east to west and ramps to the north and south.
    box(-4, 0, 1, 4, 3.2, 4, 'platform'),
    box(-4, 0, -4, 4, 3.2, -1, 'platform'),
    box(-4, 1.25, -1, 4, 3.2, 1, 'platform'),
    box(-2, 0, 4, 1, 3.2, 12, 'platform', '-z'),
    box(-1, 0, -12, 2, 3.2, -4, 'platform', '+z'),
    box(-3, 3.2, 2, -1, 4.2, 3, 'crate'),
    box(1, 3.2, -3, 3, 4.2, -2, 'crate'),

    // Bridges from the tower to the balconies.
    box(4, 2.9, -1, 14, 3.2, 1, 'platform'),
    box(-14, 2.9, -1, -4, 3.2, 1, 'platform'),

    // East balcony, its tunnel and ramp.
    box(14, 0, -12, 16, 3.2, 12, 'platform'),
    box(18, 0, -12, 20, 3.2, 12, 'platform'),
    box(16, 1.25, -12, 18, 3.2, 12, 'platform'),
    box(6, 0, 8, 14, 3.2, 11, 'platform', '+x'),
    box(14, 3.2, 3, 15, 4.3, 6, 'crate'),

    // West balcony, its tunnel and ramp.
    box(-16, 0, -12, -14, 3.2, 12, 'platform'),
    box(-20, 0, -12, -18, 3.2, 12, 'platform'),
    box(-18, 1.25, -12, -16, 3.2, 12, 'platform'),
    box(-14, 0, -11, -6, 3.2, -8, 'platform', '-x'),
    box(-15, 3.2, -6, -14, 4.3, -3, 'crate'),

    // Ledges and cover on the ground.
    box(-5, 0, 17, 5, 1, 20, 'platform'),
    box(-5, 0, -20, 5, 1, -17, 'platform'),
    box(8, 0, -6, 10, 2, -4, 'crate'),
    box(-10, 0, 4, -8, 2, 6, 'crate'),
    box(7, 0, 14, 10, 1, 16, 'crate'),
    box(-10, 0, -16, -7, 1, -14, 'crate'),
    box(-9, 0, 11, -7, 2, 14, 'crate'),
    box(7, 0, -14, 9, 2, -11, 'crate'),
  ],
  stage: { x: 2.5, y: 3.2, z: 2.5 },
  spawns: [
    { pos: { x: 17, y: 0, z: 17 }, yaw: Math.PI / 4 },
    { pos: { x: -17, y: 0, z: -17 }, yaw: (-3 * Math.PI) / 4 },
    { pos: { x: -17, y: 0, z: 17 }, yaw: -Math.PI / 4 },
    { pos: { x: 17, y: 0, z: -17 }, yaw: (3 * Math.PI) / 4 },
    { pos: { x: 0, y: 1, z: 18.5 }, yaw: 0 },
    { pos: { x: 0, y: 1, z: -18.5 }, yaw: Math.PI },
  ],
  targets: [],
  pickups: [
    { kind: 'ray', pos: { x: 0, y: 0, z: 0 } },
    { kind: 'ember', pos: { x: 17.5, y: 3.2, z: -9 } },
    { kind: 'ember', pos: { x: -17.5, y: 3.2, z: 9 } },
    { kind: 'bolt', pos: { x: 12, y: 0, z: 5 } },
    { kind: 'bolt', pos: { x: -12, y: 0, z: -5 } },
    { kind: 'health', pos: { x: 17, y: 0, z: 0 } },
    { kind: 'health', pos: { x: -17, y: 0, z: 0 } },
    { kind: 'health', pos: { x: 0, y: 1, z: 19 } },
    { kind: 'health', pos: { x: 0, y: 1, z: -19 } },
  ],
  pads: [
    { pos: { x: 10.5, y: 0, z: -8.5 }, vel: { x: 7, y: 12.5, z: 0 } },
    { pos: { x: -10.5, y: 0, z: 8.5 }, vel: { x: -7, y: 12.5, z: 0 } },
  ],
};

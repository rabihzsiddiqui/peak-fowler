import type { WeaponId } from './arsenal';
import type { Vec3 } from './vec';

export type SolidStyle = 'floor' | 'wall' | 'platform' | 'crate';

/** A solid box. With `rise`, its top slopes from `min.y` up to `max.y` towards that side. */
export interface Solid {
  min: Vec3;
  max: Vec3;
  rise?: '+x' | '-x' | '+z' | '-z';
  style: SolidStyle;
}

export interface Room {
  solids: Solid[];
  spawn: { pos: Vec3; yaw: number };
  targets: Vec3[];
  pickups: { weapon: WeaponId; pos: Vec3 }[];
}

function box(
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  style: SolidStyle,
  rise?: Solid['rise'],
): Solid {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, style, rise };
}

/** Units are metres. The spawn is at the south end, looking north along -z. */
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
  spawn: { pos: { x: 0, y: 0, z: 13 }, yaw: 0 },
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
    { weapon: 'pulse', pos: { x: -10, y: 0, z: 10 } },
    { weapon: 'lob', pos: { x: 5, y: 0, z: -8 } },
    { weapon: 'beam', pos: { x: 0, y: 0, z: -2 } },
  ],
};

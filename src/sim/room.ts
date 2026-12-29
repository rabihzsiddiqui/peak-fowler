import type { SpellId } from './arsenal';
import type { Vec3 } from './vec';

export type SolidStyle = 'floor' | 'wall' | 'platform' | 'crate';

/** A solid box. With `rise`, it is a flight of stairs that climbs from `min.y` to `max.y` towards that side. */
export interface Solid {
  min: Vec3;
  max: Vec3;
  rise?: '+x' | '-x' | '+z' | '-z';
  style: SolidStyle;
  /** A low part of a wall that can be stepped on, and is drawn in the wall's own stone. */
  sill?: boolean;
}

/** Throws anyone who steps on it, at this velocity. */
export interface Pad {
  pos: Vec3;
  vel: Vec3;
}

/** Which stonework, fires and ornaments a room is dressed in. */
export type Theme = 'castle' | 'mews';

export interface Room {
  theme: Theme;
  solids: Solid[];
  spawns: { pos: Vec3; yaw: number }[];
  /** A high place in the moonlight where the menu shows your hunter. */
  stage: Vec3;
  targets: Vec3[];
  /** Those with `crowd` only appear when at least that many play, so a duel stays a fight over a few. */
  pickups: { kind: SpellId | 'health'; pos: Vec3; crowd?: number }[];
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
  theme: 'castle',
  solids: [
    box(-13, -1, -17, 13, 0, 17, 'floor'),
    box(-13, 0, -17, -12, 7, 17, 'wall'),
    box(12, 0, -17, 13, 7, 17, 'wall'),
    box(-12, 0, -17, 12, 7, -16, 'wall'),
    box(-12, 0, 16, 12, 7, 17, 'wall'),

    // Centre block with stairs on its south side and a tunnel that only movement forms fit through.
    box(-3, 0, -1, 3, 1.8, 1, 'platform'),
    box(-3, 0, -5, 3, 1.8, -3, 'platform'),
    box(-3, 1.25, -3, 3, 1.8, -1, 'platform'),
    box(-1.5, 0, 1, 1.5, 1.8, 6, 'platform', '-z'),

    // North balcony, reached by stairs at its side or by double jumping from the centre block.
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
  theme: 'castle',
  solids: [
    box(-21, -1, -21, 21, 0, 21, 'floor'),
    box(-21, 0, -21, -20, 9, 21, 'wall'),
    box(20, 0, -21, 21, 9, 21, 'wall'),
    box(-20, 0, -21, 20, 9, -20, 'wall'),
    box(-20, 0, 20, 20, 9, 21, 'wall'),

    // Tower, with a tunnel from east to west and stairs to the north and south.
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

    // East balcony, its tunnel and stairs.
    box(14, 0, -12, 16, 3.2, 12, 'platform'),
    box(18, 0, -12, 20, 3.2, 12, 'platform'),
    box(16, 1.25, -12, 18, 3.2, 12, 'platform'),
    box(6, 0, 8, 14, 3.2, 11, 'platform', '+x'),
    box(14, 3.2, 3, 15, 4.3, 6, 'crate'),

    // West balcony, its tunnel and stairs.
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

const OPPOSITE = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' } as const;

/** Adds a copy of each solid, turned half way round the middle of the arena. */
const bothEnds = (solids: Solid[]): Solid[] =>
  solids.flatMap((s) => [
    s,
    { ...s, ...box(-s.max.x, s.min.y, -s.max.z, -s.min.x, s.max.y, -s.min.z, s.style, s.rise && OPPOSITE[s.rise]) },
  ]);

const sill = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ ...box(x0, y0, z0, x1, y1, z1, 'platform'), sill: true });

const turned = ({ x, y, z }: Vec3): Vec3 => ({ x: -x, y, z: -z });

const ROOF = 11;
const LOFT = 4; // height of the roosts and the bridge
const BURROW = 1.5; // headroom for animals, too low to stand in

/** The rising part of a burrow, whose ceiling climbs with the stairs in steps of its own. */
function risingBurrow(x0: number, x1: number, from: number, to: number): Solid[] {
  const solids = [box(x0, 0, from, x1, LOFT, to, 'platform', '+z')];
  for (let z = from; z < to; z++) {
    solids.push(box(x0, ((z + 1 - from) / (to - from)) * LOFT + BURROW, z, x1, ROOF, z + 1, 'wall'));
  }
  return solids;
}

/**
 * The Mews: a long ruined hall where great hunting birds were kept. High roosts at both ends look down on it,
 * with a broken bridge between them over a well. Burrows climb to the roosts inside the thick walls,
 * and covered galleries with casting slits run down both sides. Like the castle, it is the same after half a turn.
 * Only the south roost and the east side are written out.
 */
export const mews: Room = {
  theme: 'mews',
  solids: [
    box(-17, -1, -23, 17, 0, 23, 'floor'),
    // The bridge comes from both roosts, misses in the middle, and is joined by one last beam.
    box(-1, 3.4, -1, 1, LOFT, 1, 'platform'),
    ...bothEnds([
      box(16, 0, -23, 17, ROOF, 23, 'wall'),
      box(-16, 0, 22, 16, ROOF, 23, 'wall'),

      // South roost, on two pillars, with stairs and part of a parapet.
      box(-9, 3.4, 14, 9, LOFT, 22, 'platform'),
      box(-5, 0, 15, -4, 3.4, 16, 'platform'),
      box(4, 0, 15, 5, 3.4, 16, 'platform'),
      box(6, 0, 4, 9, LOFT, 14, 'platform', '+z'),
      box(0, LOFT, 14, 5, 5.1, 14.5, 'platform'),
      box(-7, LOFT, 18, -5, 5.1, 20, 'crate'),
      box(-4, 3.4, -2, -1, LOFT, 14, 'platform'),
      box(-3, 0, 7, -2, 3.4, 8, 'platform'),

      // Thin wall between the hall and the east gallery's wide room: two doorways and two slits.
      box(9, 0, -22, 10, ROOF, -20, 'wall'),
      box(9, 3, -20, 10, ROOF, -17, 'wall'),
      box(9, 0, -17, 10, ROOF, -14, 'wall'),
      sill(9, 0, -14, 10, 0.9, -12),
      box(9, 2.1, -14, 10, ROOF, -12, 'wall'),
      box(9, 0, -12, 10, ROOF, -9, 'wall'),
      sill(9, 0, -9, 10, 0.9, -7),
      box(9, 2.1, -9, 10, ROOF, -7, 'wall'),
      box(9, 0, -7, 10, ROOF, -4, 'wall'),
      box(9, 3, -4, 10, ROOF, -1, 'wall'),
      box(9, 0, -1, 10, ROOF, 0, 'wall'),

      // Thick wall with the burrow in it. It starts at a low crossing and comes out on the roost.
      box(9, BURROW, 0, 13, ROOF, 2, 'wall'),
      box(9, 0, 2, 10, ROOF, 15, 'wall'),
      box(12, 0, 2, 13, ROOF, 17, 'wall'),
      ...risingBurrow(10, 12, 2, 14),
      box(10, 0, 14, 12, LOFT, 17, 'platform'),
      sill(9, 0, 15, 10, LOFT, 17),
      box(9, LOFT + BURROW, 15, 10, ROOF, 17, 'wall'),
      box(10, LOFT + BURROW, 14, 12, ROOF, 17, 'wall'),
      box(9, 3, 17, 13, ROOF, 20, 'wall'),
      box(9, 0, 20, 13, ROOF, 22, 'wall'),

      // Gallery ceilings.
      box(10, 3.6, -22, 16, ROOF, 0, 'wall'),
      box(13, 3.6, 0, 16, ROOF, 22, 'wall'),

      // The rim of the well, open on all four sides, and cover on the ground.
      box(-3, 0, 2.4, -1.2, 0.9, 3, 'platform'),
      box(-3, 0, 1.2, -2.4, 0.9, 2.4, 'platform'),
      box(1.2, 0, 2.4, 3, 0.9, 3, 'platform'),
      box(2.4, 0, 1.2, 3, 0.9, 2.4, 'platform'),
      box(2, 0, 8, 4, 2, 10, 'crate'),
      box(-8, 0, 5, -6, 1, 7, 'crate'),
      box(14, 0, -13, 16, 1, -11, 'crate'),
    ]),
  ],
  stage: { x: -2.5, y: LOFT, z: 3 },
  spawns: [
    { pos: { x: 1, y: LOFT, z: 19 }, yaw: 0 },
    { pos: { x: -6.5, y: 0, z: 19 }, yaw: 0 },
    { pos: { x: 14.5, y: 0, z: 20 }, yaw: 0 },
  ].flatMap(({ pos, yaw }) => [{ pos, yaw }, { pos: turned(pos), yaw: yaw + Math.PI }]),
  targets: [],
  pickups: [
    { kind: 'ray', pos: { x: 0, y: 0, z: 0 } },
    ...([
      { kind: 'ember', pos: { x: 13, y: 0, z: -17.5 } },
      { kind: 'health', pos: { x: 11, y: LOFT, z: 15.5 } },
      { kind: 'health', pos: { x: 14.5, y: 0, z: 8.5 }, crowd: 3 },
      { kind: 'bolt', pos: { x: 0, y: 0, z: 17.5 }, crowd: 3 },
    ] satisfies Room['pickups']).flatMap((p) => [p, { ...p, pos: turned(p.pos) }]),
  ],
  pads: [
    { pos: { x: -6.5, y: 0, z: 9.5 }, vel: { x: 0, y: 13.5, z: 6.5 } },
    { pos: { x: 6.5, y: 0, z: -9.5 }, vel: { x: 0, y: 13.5, z: -6.5 } },
  ],
};

export type ArenaId = 'castle' | 'mews';

/** The arenas to choose from for a match. */
export const ARENAS: Record<ArenaId, Room> = { castle: arena, mews };

import type { Solid } from './room';
import { clamp, vec, type Vec3 } from './vec';

export const PLAYER_RADIUS = 0.4;

const STEP_GROUNDED = 0.4;
const STEP_AIRBORNE = 0.15;
const EPS = 1e-6;

/** How high one step of a flight of stairs is, or as near to it as fits a whole number of them. */
const STEP = 0.16;
export const stepsIn = (s: Solid): number => Math.round((s.max.y - s.min.y) / STEP);

/** How far up a flight of stairs a point is, from 0 to 1. */
function climbed(s: Solid, x: number, z: number): number {
  const tx = (clamp(x, s.min.x, s.max.x) - s.min.x) / (s.max.x - s.min.x);
  const tz = (clamp(z, s.min.z, s.max.z) - s.min.z) / (s.max.z - s.min.z);
  return { '+x': tx, '-x': 1 - tx, '+z': tz, '-z': 1 - tz }[s.rise!];
}

/**
 * Height of a solid's top surface at a point, clamped to the solid's footprint. On stairs it is the even slope through the
 * middle of every step, which everyone follows, so that nobody's view or aim jolts on the way up.
 */
export function topAt(s: Solid, x: number, z: number): number {
  return s.rise ? s.min.y + (s.max.y - s.min.y) * climbed(s, x, z) : s.max.y;
}

/** The same with the steps themselves, never more than half a step above or below that slope. */
export function treadAt(s: Solid, x: number, z: number): number {
  if (!s.rise) return s.max.y;
  const steps = stepsIn(s);
  return s.min.y + ((s.max.y - s.min.y) * Math.floor(climbed(s, x, z) * steps + 0.5)) / steps;
}

function overlapsFootprint(s: Solid, x: number, z: number): boolean {
  return (
    x + PLAYER_RADIUS > s.min.x + EPS && x - PLAYER_RADIUS < s.max.x - EPS &&
    z + PLAYER_RADIUS > s.min.z + EPS && z - PLAYER_RADIUS < s.max.z - EPS
  );
}

export interface Body {
  pos: Vec3; // feet
  vel: Vec3;
  height: number;
  grounded: boolean;
}

/** Whether a body of this height would stand clear of every solid. */
export function fitsAt(pos: Vec3, height: number, solids: Solid[]): boolean {
  return !solids.some(
    (s) =>
      overlapsFootprint(s, pos.x, pos.z) &&
      s.min.y < pos.y + height - EPS &&
      topAt(s, pos.x, pos.z) > pos.y + STEP_AIRBORNE,
  );
}

/** Moves a player-sized body through the solids for one tick, sliding along walls and following stairs. */
export function moveBody(body: Body, solids: Solid[], dt: number): void {
  const { pos, vel } = body;
  const step = body.grounded ? STEP_GROUNDED : STEP_AIRBORNE;

  for (const axis of ['x', 'z'] as const) {
    const before = pos[axis];
    pos[axis] += vel[axis] * dt;
    for (const s of solids) {
      if (!overlapsFootprint(s, pos.x, pos.z)) continue;
      // Outer walls have no top, so nobody can jump out.
      const blocks = (s.style === 'wall' || topAt(s, pos.x, pos.z) > pos.y + step) && s.min.y < pos.y + body.height - EPS;
      if (!blocks) continue;
      if (s.rise) pos[axis] = before;
      else if (vel[axis] > 0) pos[axis] = Math.max(before, s.min[axis] - PLAYER_RADIUS);
      else if (vel[axis] < 0) pos[axis] = Math.min(before, s.max[axis] + PLAYER_RADIUS);
      vel[axis] = 0;
    }
  }

  const feet = pos.y;
  let ground = -Infinity;
  let ceiling = Infinity;
  for (const s of solids) {
    if (!overlapsFootprint(s, pos.x, pos.z)) continue;
    const top = topAt(s, pos.x, pos.z);
    if (top <= feet + step + EPS) ground = Math.max(ground, top);
    if (s.min.y >= feet + body.height - EPS) ceiling = Math.min(ceiling, s.min.y);
  }

  pos.y += vel.y * dt;
  if (pos.y + body.height > ceiling) {
    pos.y = ceiling - body.height;
    vel.y = Math.min(0, vel.y);
  }
  // Staying glued to the ground within a step's height keeps walking down stairs smooth.
  const snap = body.grounded ? STEP_GROUNDED : 0;
  if ((vel.y <= 0 && pos.y <= ground + snap) || pos.y < ground) {
    pos.y = ground;
    vel.y = Math.max(0, vel.y);
    body.grounded = vel.y === 0;
  } else {
    body.grounded = false;
  }
}

/**
 * What of a flight of stairs is in the way: the slope that everyone walks on, every single step, or only the slope below them
 * all, which leaves out what stands proud of it.
 */
export type Stairs = 'slope' | 'steps' | 'core';

/** Fraction (0 to 1) along the segment where it first enters the solid, or null when it misses. */
export function segmentVsSolid(from: Vec3, to: Vec3, s: Solid, stairs: Stairs = 'slope'): number | null {
  const { min, max } = s;
  // Nearly all solids lie wholly to one side of the segment, which is quick to tell.
  if ((from.x < min.x && to.x < min.x) || (from.x > max.x && to.x > max.x)) return null;
  if ((from.z < min.z && to.z < min.z) || (from.z > max.z && to.z > max.z)) return null;
  if ((from.y < min.y && to.y < min.y) || (from.y > max.y && to.y > max.y)) return null;
  return crossing(from, to, s, stairs);
}

/** The same, for the few that are close enough to work it out. */
function crossing(from: Vec3, to: Vec3, s: Solid, stairs: Stairs): number | null {
  let enter = 0;
  let exit = 1;
  // Each plane is given as signed distances of both ends; positive is outside.
  const clip = (a: number, b: number): boolean => {
    if (a > 0 && b > 0) return false;
    if (a > 0) enter = Math.max(enter, a / (a - b));
    else if (b > 0) exit = Math.min(exit, a / (a - b));
    return enter <= exit;
  };
  for (const axis of ['x', 'y', 'z'] as const) {
    if (!clip(s.min[axis] - from[axis], s.min[axis] - to[axis])) return null;
    if (!clip(from[axis] - s.max[axis], to[axis] - s.max[axis])) return null;
  }
  if (!s.rise) return enter;
  // topAt clamps to the footprint, so work out the slope plane without clamping.
  const axis = s.rise[1] as 'x' | 'z', high = s.max.y - s.min.y, long = s.max[axis] - s.min[axis], steps = stepsIn(s);
  const along = (p: Vec3) => (s.rise![0] === '+' ? p[axis] - s.min[axis] : s.max[axis] - p[axis]);
  const above = (p: Vec3) => p.y - s.min.y - (high / long) * along(p), half = high / steps / 2;
  const lift = { slope: 0, steps: half, core: -half }[stairs];
  if (!clip(above(from) - lift, above(to) - lift)) return null;
  if (stairs !== 'steps') return enter;
  // Step number k fills everything up to its height, from its front to the far end.
  const far = [along(from), along(to)] as const, up = [from.y - s.min.y, to.y - s.min.y] as const;
  let best: number | null = null;
  const start = enter, end = exit;
  for (let k = 1; k <= steps; k++) {
    enter = start;
    exit = end;
    const front = ((k - 0.5) * long) / steps, top = (k * high) / steps;
    if (clip(front - far[0], front - far[1]) && clip(up[0] - top, up[1] - top) && (best === null || enter < best)) best = enter;
  }
  return best;
}

/** Fraction (0 to 1) along the segment where it first touches the sphere, or null when it misses. */
export function segmentVsSphere(from: Vec3, to: Vec3, centre: Vec3, radius: number): number | null {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const ox = from.x - centre.x, oy = from.y - centre.y, oz = from.z - centre.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy + dz * dz;
  const b = ox * dx + oy * dy + oz * dz;
  const disc = b * b - a * c;
  if (a === 0 || b >= 0 || disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  return t <= 1 ? t : null;
}

export function firstSolidHit(from: Vec3, to: Vec3, solids: Solid[], stairs: Stairs = 'slope'): number | null {
  let best: number | null = null;
  for (const s of solids) {
    const t = segmentVsSolid(from, to, s, stairs);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** Free space around a small animal, in metres from its middle. */
export interface Space {
  left: number;
  right: number;
  ahead: number;
  behind: number;
  above: number;
  /** From the floor to the ceiling, where both are in reach. */
  headroom: number;
}

/** How far out `spaceAround` looks. Anything further away counts as this far. */
export const SPACE_REACH = 1.6;
const ANIMAL_HEIGHT = 0.45;

/** How far the nearest walls and the ceiling are around an animal, now and over the next moment on its way. */
export function spaceAround(all: Solid[], pos: Vec3, vel: Vec3, yaw: number): Space {
  const middle = vec(pos.x, pos.y + ANIMAL_HEIGHT, pos.z);
  // Nothing further away than this can be met on the way to any place below.
  const near = SPACE_REACH + 0.5 + 0.24 * Math.hypot(vel.x, vel.z);
  const solids = all.filter(({ min, max }) =>
    min.x <= middle.x + near && max.x >= middle.x - near && min.z <= middle.z + near && max.z >= middle.z - near && min.y <= middle.y + SPACE_REACH && max.y >= middle.y - SPACE_REACH);
  const back = vec(Math.sin(yaw), 0, Math.cos(yaw)), right = vec(back.z, 0, -back.x);
  const from = (start: Vec3, way: Vec3, far: number) => vec(start.x + way.x * far, start.y, start.z + way.z * far);
  const look = (start: Vec3, way: Vec3, far = SPACE_REACH) => (firstSolidHit(start, from(start, way, far), solids) ?? 1) * far;
  // Ahead and behind, count the distance it will have covered in a moment.
  const along = (way: Vec3) => {
    const moving = Math.max(0, vel.x * way.x + vel.z * way.z) * 0.2;
    const far = Math.min(...[-0.1, 0.1].map((side) => look(from(middle, right, side), way, SPACE_REACH + moving))) - moving;
    return Math.max(PLAYER_RADIUS, far);
  };
  const space: Space = { left: SPACE_REACH, right: SPACE_REACH, ahead: along(vec(-back.x, 0, -back.z)), behind: along(back), above: SPACE_REACH, headroom: SPACE_REACH * 2 };
  for (const ahead of [0, 0.08, 0.16, 0.24]) {
    for (const along of [-0.15, 0.15, 0.45]) {
      const at = from(from(middle, vel, ahead), back, along);
      // Behind a wall it cannot pass, there is nothing to make room for.
      if (firstSolidHit(middle, at, solids) !== null) continue;
      space.left = Math.min(space.left, look(at, vec(-right.x, 0, -right.z)));
      space.right = Math.min(space.right, look(at, right));
    }
    const at = from(middle, vel, ahead);
    if (firstSolidHit(middle, at, solids) !== null) continue;
    const [above, below] = [1, -1].map((way) => firstSolidHit(at, vec(at.x, at.y + way * SPACE_REACH, at.z), solids)) as [number | null, number | null];
    if (above === null) continue;
    space.above = Math.min(space.above, above * SPACE_REACH);
    // Only a floor and a ceiling together make a tunnel. Stairs rise towards the animal under open sky, too.
    if (below !== null) space.headroom = Math.min(space.headroom, (above + below) * SPACE_REACH);
  }
  return space;
}

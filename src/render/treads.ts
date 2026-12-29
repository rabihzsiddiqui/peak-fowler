import { topAt, treadAt } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';

// Everyone walks on the even slope through the middle of a flight of stairs, as collision.ts explains, but is seen on the
// steps themselves. So whoever is on them has every foot lifted or lowered to the step below it.

/** A flight of stairs with somebody on it, where they are and which way they face. */
export interface Climb {
  stairs: Solid;
  pos: Vec3;
  yaw: number;
}

/** How near somebody has to be to the stairs for a foot to reach them, and how far off their height may be, in metres. */
const NEAR = 0.8;
const LEVEL = 0.35;
/** A foot in the air passes this far above the slope, clear of the edges of the steps, but follows only some of the climb, so that knees come up no higher than on the flat. */
const CLEAR = 0.06;
const FOLLOWS = 0.4;

const { sin, cos, abs, exp, max } = Math;

/** The flight of stairs that somebody is on, or is about to step onto. */
export const stairsBy = (flights: Solid[], { x, y, z }: Vec3): Solid | undefined =>
  flights.find((s) => x > s.min.x - NEAR && x < s.max.x + NEAR && z > s.min.z - NEAR && z < s.max.z + NEAR && abs(topAt(s, x, z) - y) < LEVEL);

/** How steeply the stairs climb the way somebody goes: metres up for each metre, below zero on the way down. `right` and `back` are that way, as they see it. */
export function gradeOf({ stairs, pos, yaw }: Climb, right: number, back: number): number {
  const x = (right * cos(yaw) + back * sin(yaw)) * 0.35, z = (back * cos(yaw) - right * sin(yaw)) * 0.35;
  return (topAt(stairs, pos.x + x, pos.z + z) - topAt(stairs, pos.x - x, pos.z - z)) / 0.7;
}

/** One foot, and what it stands on. */
export class Sole {
  /** How far it is on the stairs instead of beside them, and how far its step is above the slope. */
  private on = 0;
  private proud = 0;

  /** The foot reaches from `heel` behind its ankle to `toe` ahead of it, in metres. */
  constructor(private toe: number, private heel: number) {}

  /**
   * How far the ground below the foot is above the height its owner is at. `right` and `back` of them is where its ankle is,
   * it points to the left of where they look by `turned`, and `lifted` is how far it is off the ground, from 0 to 1.
   */
  under(climb: Climb | undefined, right: number, back: number, turned: number, lifted: number, dt: number): number {
    const near = 1 - exp(-dt * 40);
    if (!climb) {
      this.on -= this.on * near;
      return 0;
    }
    const { stairs, pos, yaw } = climb, { min, max: far } = stairs;
    const x = pos.x + right * cos(yaw) + back * sin(yaw), z = pos.z + back * cos(yaw) - right * sin(yaw);
    const beside = stairs.rise!.endsWith('x') ? z < min.z - 0.05 || z > far.z + 0.05 : x < min.x - 0.05 || x > far.x + 0.05;
    const slope = topAt(stairs, x, z), aheadX = -sin(yaw + turned), aheadZ = -cos(yaw + turned);
    // It stands on the higher of the two steps that its toes and its heel are over.
    const step = max(treadAt(stairs, x + aheadX * this.toe, z + aheadZ * this.toe), treadAt(stairs, x - aheadX * this.heel, z - aheadZ * this.heel));
    const proud = step - slope;
    this.on += ((beside ? 0 : 1) - this.on) * near;
    this.proud += (proud + (max(proud, CLEAR) - proud) * lifted - this.proud) * near;
    return ((slope - pos.y) * (1 - (1 - FOLLOWS) * lifted) + this.proud) * this.on;
  }
}

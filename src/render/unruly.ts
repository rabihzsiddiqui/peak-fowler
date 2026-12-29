import { Spring } from './spring';

/*
 * Tusk's magic is wild, and he can barely hold it. It bucks in his hand at uneven moments, more often and harder the more
 * there is of it. That throws the hand back from it, any way it likes, and jerks his claws open, all of them at once. Its
 * light lashes out at the same moments.
 */

/** How quickly each part of him springs back, how soon it settles, and how hard it is jerked at most: metres or radians a second. */
const PLACE = [22, 0.42, 0.25], ROLL = [21, 0.4, 3.2], WRIST = [19, 0.42, 3.4], CLAW = [26, 0.45, 10.5];
/** To the right, up and towards the eye, how the hand turns, how the wrist bends back and to the side, and then his claws, from the thumb on. */
const PARTS = [PLACE, PLACE, PLACE, ROLL, WRIST, WRIST, CLAW, CLAW, CLAW, CLAW, CLAW] as [number, number, number][];
const CLAWS = 6;

const { exp, max } = Math;
/** Away from the magic, and any way at all. */
const away = () => 0.3 + 0.7 * Math.random(), aside = () => Math.random() * 2 - 1;

/** When his magic bucks, and how hard. */
export class Fits {
  /** How hard it lashes out right now, from 0 to 1. It leaps up with every fit, and dies away. */
  flare = 0;
  private wait = 1;

  /** `power` is how much magic he holds, from 0 to 1. Gives back how hard a fit is that begins now, and otherwise 0. */
  update(power: number, dt: number): number {
    this.flare *= exp(-dt * 9);
    this.wait -= dt * (0.4 + 2.8 * power);
    if (this.wait > 0) return 0;
    // Some come right after one another, and then it seems calm for a while.
    this.wait = 0.2 + 1.9 * Math.random() ** 2;
    const hard = (0.12 + 0.88 * power) * (0.4 + 0.6 * Math.random());
    this.flare = max(this.flare, hard);
    return hard;
  }
}

/** What those fits do to his hand. */
export class Unruly {
  private fits = new Fits();
  private springs = PARTS.map(([quick, settle]) => new Spring(quick, settle));

  /** `power` is how much magic he holds, from 0 to 1. */
  update(power: number, dt: number): void {
    const hard = this.fits.update(power, dt);
    if (hard) {
      const ways = [aside(), away(), away(), aside(), away(), aside() * 0.6, ...PARTS.slice(CLAWS).map(() => -0.5 - 0.5 * Math.random())];
      this.springs.forEach((spring, i) => spring.push(ways[i]! * PARTS[i]![2] * hard));
    }
    for (const spring of this.springs) spring.follow(0, dt);
  }

  /** How hard it lashes out right now, from 0 to 1, as in Fits. */
  get flare(): number {
    return this.fits.flare;
  }

  /** Where it has thrown his hand, as changes to its gesture. */
  get swung(): { place: [number, number, number]; roll: number; wrist: [number, number] } {
    const [x, y, z, roll, bend, lean] = this.springs.map(({ at }) => at) as [number, number, number, number, number, number];
    return { place: [x, y, z], roll, wrist: [bend, lean] };
  }

  /** How far it has jerked a digit, in radians. Below zero that is open. */
  claw(digit: number): number {
    return this.springs[CLAWS + digit]!.at;
  }
}

import type { HunterId } from '../sim/arsenal';
import { follow, type Keys } from './lob';

/*
 * How a hand in first person throws a quick Bolt. Nothing in it moves at the same time: the arm reaches out first, the
 * wrist drags behind and then snaps the palm open towards the enemy, and the fingers unroll after it, one by one. The arm
 * goes out over the top and comes back underneath, and everything settles in the same order.
 *
 * Shots in quick succession don't start over. The hand stays out there with its fingers open, and swings to the other
 * side with each of them. Closing the fingers in between would look like squeezing.
 *
 * A charged Bolt is thrown the same way with the whole arm behind it. The hand coils back and closes around the light,
 * drives out and turns as it goes, and the fingers burst open one after another. Then the force of it throws the hand
 * back and up.
 *
 * An overcharged Bolt is not thrown at all. Its light has already forced the hand open, so the palm pushes it straight
 * out and stays there, trembling, while the rest of the light pours after it.
 */

/** Seconds from the cast until the palm is open and the light leaves it. The rules cast at once, so it is only drawn later. */
export const RELEASE = 0.034;

/** How hard a Bolt is thrown: tapped, charged, or overcharged. */
export type Force = 'quick' | 'full' | 'gold';
/** The same for charged Bolts, which take longer to leave. */
const LOOSE: Record<Force, number> = { quick: RELEASE, full: 0.055, gold: 0.045 };

/** How a Bolt with this much charge is thrown, and when the light leaves the hand. */
export const forceOf = (charge: number, over: boolean): Force => (over ? 'gold' : charge >= 0.5 ? 'full' : 'quick');
export const releaseOf = (force: Force) => LOOSE[force];

/** How the first shot begins, how one begins while the hand is still out, and how both go on from there. */
interface Movement {
  first: Keys;
  linked: Keys;
  rest: Keys;
}

/** The arm, as changes from its usual place: metres ahead, up and towards the middle, then how far the forearm tips up, swings to the middle and turns. */
const ARM: Movement = {
  first: [
    [0, 0, 0, 0, 0, 0, 0],
    [0.038, 0.062, 0.014, 0.014, -0.05, 0.03, 0.1],
  ],
  linked: [
    [0, 0.05, -0.004, 0, -0.05, 0, 0],
    [0.038, 0.07, 0.01, 0.016, -0.065, 0.035, 0.15],
  ],
  rest: [
    [0.08, 0.085, 0.012, 0.024, -0.08, 0.06, 0.26],
    [0.16, 0.07, -0.006, 0.016, -0.06, 0.045, 0.24],
    [0.27, 0.024, -0.02, -0.002, 0, 0, 0.08],
    [0.38, -0.004, -0.009, -0.004, 0.02, -0.01, -0.03],
    [0.52, 0, 0, 0, 0, 0, 0],
  ],
};
/** How far the wrist bends back, and towards the thumb. */
const WRIST: Movement = {
  first: [
    [0, 0, 0],
    [0.022, -0.2, 0.02],
  ],
  linked: [
    [0, 0.24, 0],
    [0.022, 0.1, 0.02],
  ],
  rest: [
    [0.07, 0.3, -0.05],
    [0.12, 0.38, -0.07],
    [0.22, 0.16, -0.02],
    [0.33, -0.1, 0.03],
    [0.44, -0.03, 0.01],
    [0.55, 0, 0],
  ],
};
/** How far a finger has opened, from 0 to 1, and fanned out. Below zero it closes. */
const FINGER: Movement = {
  first: [
    [0, 0, 0],
    [0.02, -0.16, -0.1],
  ],
  linked: [
    [0, 0.9, 0.7],
    [0.02, 0.8, 0.5],
  ],
  rest: [
    [0.07, 0.9, 0.85],
    [0.125, 1, 1],
    [0.25, 0.74, 0.6],
    [0.38, 0.2, 0.1],
    [0.48, -0.05, 0],
    [0.6, 0, 0],
  ],
};
/** A whole movement. Fingers have a third number here: how far they close around the light, in radians. */
interface Throw {
  arm: Keys;
  wrist: Keys;
  finger: Keys;
}
const FULL: Throw = {
  arm: [
    [0, 0, 0, 0, 0, 0, 0],
    [0.026, -0.03, -0.014, -0.008, -0.05, -0.03, -0.14],
    [0.055, 0.06, 0.004, 0.012, -0.1, 0.03, 0.08],
    [0.1, 0.15, 0.016, 0.03, -0.17, 0.08, 0.36],
    [0.155, 0.135, 0.028, 0.026, -0.05, 0.06, 0.38],
    [0.25, 0.022, 0.046, 0.002, 0.22, -0.02, 0.2],
    [0.36, -0.016, 0.034, -0.01, 0.17, -0.04, 0.04],
    [0.52, -0.012, 0.004, -0.006, 0.03, -0.02, -0.05],
    [0.72, 0, 0, 0, 0, 0, 0],
  ],
  wrist: [
    [0, 0, 0],
    [0.026, -0.36, 0.04],
    [0.055, -0.12, 0.02],
    [0.095, 0.24, -0.06],
    [0.16, 0.28, -0.09],
    [0.26, 0.32, -0.02],
    [0.38, 0.04, 0.05],
    [0.55, -0.1, 0.02],
    [0.74, 0, 0],
  ],
  finger: [
    [0, 0, 0, 0],
    [0.026, 0, -0.5, 0.5],
    [0.042, 0, -0.4, 0.42],
    [0.08, 0.7, 1.1, -0.05],
    [0.14, 1, 1.35, -0.09],
    [0.3, 0.9, 0.95, -0.04],
    [0.46, 0.35, 0.3, 0.08],
    [0.6, 0, 0, 0.04],
    [0.76, 0, 0, 0],
  ],
};
/** The open hand never closes for this one. It pushes straight ahead, holds against the light, and slides back the way it came. */
const GOLD: Throw = {
  arm: [
    [0, 0, 0, 0, 0, 0, 0],
    [0.02, -0.012, 0, 0, 0.01, 0, 0],
    [0.045, 0.06, 0.004, 0.004, -0.03, 0.01, 0.02],
    [0.085, 0.152, 0.01, 0.01, -0.08, 0.025, 0.06],
    [0.13, 0.166, 0.012, 0.012, -0.09, 0.03, 0.07],
    [0.4, 0.182, 0.014, 0.014, -0.1, 0.034, 0.08],
    [0.58, 0.07, 0.006, 0.006, -0.04, 0.014, 0.03],
    [0.76, 0, 0, 0, 0, 0, 0],
  ],
  wrist: [
    [0, 0, 0],
    [0.045, 0.06, 0],
    [0.1, 0.16, -0.02],
    [0.4, 0.2, -0.03],
    [0.6, 0.04, 0],
    [0.78, 0, 0],
  ],
  finger: [
    [0, 0, 0, 0],
    [0.04, 0.4, 0.5, 0],
    [0.09, 1, 1, 0],
    [0.4, 1, 1.15, 0],
    [0.62, 0.3, 0.3, 0],
    [0.8, 0, 0, 0],
  ],
};
const quick = (begin: 'first' | 'linked'): Throw => ({
  arm: [...ARM[begin], ...ARM.rest],
  wrist: [...WRIST[begin], ...WRIST.rest],
  finger: [...FINGER[begin], ...FINGER.rest].map((key) => [...key, 0]),
});
/** Each kind of throw, from rest and as one of several in a row. */
const MOVES: Record<Force, readonly [Throw, Throw]> = {
  quick: [quick('first'), quick('linked')],
  full: [FULL, FULL],
  gold: [GOLD, GOLD],
};

/**
 * How the rest of a body throws a charged Bolt, seen from outside: how far the charge still draws the arm back, how far
 * the arm has struck out, how far the hips lunge after it, and how far its force then throws the arm up.
 */
const BODIES: Record<Exclude<Force, 'quick'>, Keys> = {
  full: [
    [0, 1, 0, 0, 0],
    [0.03, 1.2, 0, 0, 0],
    [0.1, 0.4, 0.94, 0.8, 0],
    [0.17, 0, 1, 1, 0.1],
    [0.29, 0, 0.8, 0.6, 1],
    [0.48, 0, 0.36, 0.2, 0.45],
    [0.75, 0, 0, 0, 0],
  ],
  // Pushed out and held there, with nothing thrown back.
  gold: [
    [0, 1, 0, 0, 0],
    [0.025, 1.08, 0, -0.1, 0],
    [0.09, 0.2, 0.94, 1, 0],
    [0.15, 0, 1, 1.3, 0],
    [0.42, 0, 1, 1.5, 0],
    [0.64, 0, 0.5, 0.6, 0],
    [0.92, 0, 0, 0, 0],
  ],
};
export const throwBody = (force: Exclude<Force, 'quick'>, t: number) => {
  const [coil, strike, lunge, kick] = follow(BODIES[force], t) as [number, number, number, number];
  return { coil, strike, lunge, kick };
};
/** Seconds until a charged Bolt no longer moves the body. */
export const throwEnd = (force: Exclude<Force, 'quick'>) => BODIES[force].at(-1)![0]!;

/** Seconds until the slowest cast has come to rest. */
const OVER = 1.1;
/** Seconds that light pours from the hand after an overcharged Bolt. */
const POURS = 0.38;

/** Seconds that each finger follows behind the first, from the thumb to the little finger. */
const LATE = [0.024, 0, 0.012, 0.026, 0.042];

/** Tusk's hand is heavier, so it takes longer and turns less. */
const STYLE: Record<HunterId, { pace: number; reach: number; turn: number }> = {
  kestrel: { pace: 1, reach: 1, turn: 1 },
  tusk: { pace: 0.82, reach: 1.15, turn: 0.75 },
};

/** Another shot within this many seconds swings to the other side. */
const LINKED = 0.34;
/** How quickly the place that a new shot finds the hand in gives way to its own movement. */
const CARRY = 22;

const COUNT = 6 + 2 + LATE.length * 3;

export class Flick {
  private time = Infinity;
  private side = 1;
  private linked = 0;
  private how: Force = 'quick';
  /** How much of the movement a shot gets, and how far it goes across, since no two are quite the same. */
  private share = 1;
  private force = 1;
  /** Where every part is now, and how far that was from where the latest shot begins. */
  private now: number[] = new Array(COUNT).fill(0);
  private left: number[] = new Array(COUNT).fill(0);

  constructor(private hunter: HunterId) {}

  /** `share` is below 1 for a Bolt that was charged a little. */
  start(share = 1, how: Force = 'quick'): void {
    this.share = share;
    this.linked = how === 'quick' && this.how === 'quick' && this.time < LINKED ? 1 : 0;
    this.how = how;
    this.side = this.linked ? -this.side : 1;
    this.force = 0.9 + Math.random() * 0.2;
    this.time = 0;
    const from = this.at(0);
    this.left = this.now.map((value, i) => value - from[i]!);
  }

  /** Whether the hand is still under the force of a shot. */
  get moving(): boolean {
    return this.time < OVER;
  }

  update(dt: number): void {
    this.time += dt;
    if (!this.moving) {
      this.now.fill(0);
      return;
    }
    const fade = Math.exp(-this.time * CARRY);
    this.now = this.at(this.time).map((value, i) => value + this.left[i]! * fade);
  }

  /** Whether a charged Bolt has just been thrown and the hand is still under its force. */
  get strong(): boolean {
    return this.how !== 'quick' && this.moving;
  }

  /** Whether the hand is still out there with the light of an overcharged Bolt pouring from it. */
  get pouring(): boolean {
    return this.how === 'gold' && this.time < POURS;
  }

  /** How hard the hand shakes under an overcharged Bolt, from 0 to 1. */
  get tremor(): number {
    return this.how === 'gold' && this.time > LOOSE.gold ? Math.exp(-(this.time - LOOSE.gold) * 5) : 0;
  }

  /** Every part of the hand at a time since the shot. */
  private at(time: number): number[] {
    const { pace, reach, turn } = STYLE[this.hunter], { side, linked, force } = this, t = time * pace;
    const { arm, wrist, finger } = MOVES[this.how][linked]!;
    const [ahead, up, across, tip, swing, roll] = follow(arm, t) as [number, number, number, number, number, number];
    const [bend, lean] = follow(wrist, t) as [number, number];
    // The way out and back is the same on either side. Only what goes across is turned round.
    const over = side * force;
    return [ahead * reach, up * reach, across * reach * over, tip, swing * over, roll * turn * over, bend * turn, lean * over, ...LATE.flatMap((late) => follow(finger, t - late))].map((value) => value * this.share);
  }

  get arm() {
    const [ahead, up, across, tip, swing, roll] = this.now as [number, number, number, number, number, number];
    return { ahead, up, across, tip, swing, roll };
  }

  get wrist(): [number, number] {
    return [this.now[6]!, this.now[7]!];
  }

  finger(i: number) {
    return { open: this.now[8 + i * 3]!, fan: this.now[9 + i * 3]!, grip: this.now[10 + i * 3]! };
  }
}

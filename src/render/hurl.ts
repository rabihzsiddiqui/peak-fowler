import type { HandPose } from './limbs';
import { follow, type Keys } from './lob';
import type { Stance } from './stance';
import { type Wind, windOf } from './windup';

/*
 * How a heavy body handles fire, seen from outside. A whole flame burns on the palm, a metre tall by the time it is fully
 * charged, so the hand stays out to the side with nothing but air above it, and the fire never touches him.
 *
 * Charging, he bends down, heaves the fire up beside his shoulder like a boulder and holds the other claw out at his target.
 * The more fire there is, the deeper it presses him into his knees. Then he hurls it with everything he has: the hips go
 * first, the chest and the elbow after them, and the hand last, over the top. The free arm pulls back against it.
 */

/** A moment of a movement. Both hands are told as how far they are rolled, how far the wrist bends and how far the fingers close. */
export interface Moment extends Stance {
  hand: [number, number, number];
  free: [number, number, number];
  /** How far the arm with the fire and the free arm follow their aim, and not the chest, from 0 to 1. */
  aim: [number, number];
  /** How many metres the weight goes forwards, how far the back foot steps out and how far its heel lifts, both from 0 to 1. */
  legs: [number, number, number];
}
/** The same, so many seconds after the cast. */
export type Beat = Moment & { at: number };

export interface Hurl {
  /**
   * Carrying it on a run, out at the side where the wind blows it past them. This much is left of a running arm's swing, and of how
   * hard it beats down in a second jump in the air: a hand that points down would have the fire burn up along its arm.
   */
  carry: { right: Stance['right']; hand: Moment['hand']; pump: number; beat: number };
  /** Holding the fire, ready to throw it. Every throw ends here. */
  ready: Moment;
  /** Charging: getting under it, holding it up, and holding all there is. */
  scoop: Moment;
  hold: Moment;
  full: Moment;
  /** What changes in the pose as they sway under a full charge. */
  sway: Stance;
  /** Throwing a little fire from `ready`, and all there is from `full`. */
  toss: Beat[];
  hurl: Beat[];
  /** How hard a charge is on them: how much the arms shake, how deep they breathe, and how far the back foot steps out. */
  effort: { shake: number; heave: number; brace: number };
}

const PARTS = [['right', 4], ['left', 4], ['body', 4], ['hand', 3], ['free', 3], ['aim', 2], ['legs', 3]] as const;
const flat = (moment: Moment): number[] => PARTS.flatMap(([part]) => [...moment[part]]);
const whole = (values: number[]): Moment => {
  let from = 0;
  return Object.fromEntries(PARTS.map(([part, size]) => [part, values.slice(from, (from += size))])) as unknown as Moment;
};
const between = (a: number[], b: number[], t: number) => a.map((value, i) => value + (b[i]! - value) * t);

/** How quickly the place that a throw finds the body in gives way to the throw itself. */
const CARRY = 24;

/** Where a body is in all of this. */
export class Hurler {
  now: Moment;
  /** How far they are into a charge, from 0 to 1, and how hard it is to hold. */
  drawn = 0;
  strain = 0;
  private wind: Wind = windOf(0, 0);
  /** Seconds since the last throw, and how much of all their strength went into it. */
  private since = Infinity;
  private power = 0;
  private values: number[];
  /** How far the body was from where the last throw begins. */
  private left: number[];
  private stages: Record<'ready' | 'scoop' | 'hold' | 'full', number[]>;
  private sway: number[];
  private throws: Record<'toss' | 'hurl', Keys>;
  private over: number;

  constructor({ ready, scoop, hold, full, sway, toss, hurl }: Hurl) {
    this.stages = { ready: flat(ready), scoop: flat(scoop), hold: flat(hold), full: flat(full) };
    this.sway = [...sway.right, ...sway.left, ...sway.body];
    const keys = (beats: Beat[]): Keys => beats.map((beat) => [beat.at, ...flat(beat)]);
    this.throws = { toss: keys(toss), hurl: keys(hurl) };
    this.over = Math.max(toss.at(-1)!.at, hurl.at(-1)!.at);
    this.values = this.stages.ready;
    this.left = this.values.map(() => 0);
    this.now = whole(this.values);
  }

  /** The fire is thrown. What has been charged decides how. */
  throw(): void {
    this.power = this.drawn * this.wind.closed;
    const begin = this.thrown(0);
    this.left = this.values.map((value, i) => value - begin[i]!);
    this.since = this.drawn = 0;
  }

  /** `beyond` is how far they have held a full charge, from 0 to 1. */
  update(charge: number, beyond: number, time: number, dt: number): void {
    this.since += dt;
    if (charge > 0) this.wind = windOf(charge, beyond);
    this.drawn += ((charge > 0 ? this.wind.begun : 0) - this.drawn) * (1 - Math.exp(-dt * 30));
    const { stages, since, drawn, wind } = this;
    this.strain = wind.strain * drawn;
    let values = stages.ready;
    if (since < this.over) {
      const fade = Math.exp(-since * CARRY);
      values = this.thrown(since).map((value, i) => value + this.left[i]! * fade);
    }
    if (drawn > 0.001) {
      const swayed = Math.sin(time * 2.4) * wind.strain;
      const held = between(between(stages.scoop, stages.hold, wind.closed), stages.full, wind.grown).map((value, i) => value + (this.sway[i] ?? 0) * swayed);
      values = between(values, held, drawn);
    }
    this.values = values;
    this.now = whole(values);
  }

  private thrown(t: number): number[] {
    const { toss, hurl } = this.throws, { power } = this;
    return power < 0.001 ? follow(toss, t) : between(follow(toss, t), follow(hurl, t), power);
  }
}

/** The fingers of a hand that has closed this far: 0 is wide open, a little above 1 is a fist. */
export const clenched = (curl: number): Omit<HandPose, 'roll' | 'wrist' | 'palm'> => ({ thumb: curl * 0.7 - 0.15, index: curl - 0.02, middle: curl, ring: curl + 0.04, pinky: curl + 0.1 });

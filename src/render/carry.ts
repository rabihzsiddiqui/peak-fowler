import type { HunterId } from '../sim/arsenal';
import type { Vec3 } from '../sim/vec';
import { between, Spring } from './spring';

/*
 * How the body carries the casting hand along in first person. On the run the arm swings with the steps: the hand goes
 * round in a leaning loop, reaches forward and draws back, and lands with each foot. The rest comes from its weight. It
 * trails behind when you set off, stop, change direction or turn, sinks as you jump, floats up as you fall and drops as
 * you land. The forearm, the wrist and the fingers follow one after another, so nothing moves in one piece.
 */

const { sin, cos, tanh, exp, abs, min, max, hypot, PI } = Math;

/** How a hand is carried. Lengths are in metres and turns in radians, at a full run. */
interface Weight {
  /** Metres covered in two steps. A little more than their legs need, because a hand that keeps up with those looks hectic. */
  cycle: number;
  /** Speed of a full run. */
  run: number;
  /** The swing of the steps: to the side, up and down, and to and fro. */
  side: number;
  up: number;
  reach: number;
  /** How far the forearm nods and turns with it, how far it rolls and how far the wrist bends. */
  nod: number;
  turn: number;
  roll: number;
  wrist: number;
  /** How suddenly the hand drops with each foot, against how slowly it rises again. 0 is an even wave. */
  thud: number;
  /** How quickly the hand catches up with the body, and how soon it comes to rest: below 1 it swings past its place. */
  quick: number;
  settle: number;
}

const WEIGHTS: Record<HunterId, Weight> = {
  kestrel: { cycle: 5.2, run: 8.5, side: 0.011, up: 0.0075, reach: 0.017, nod: 0.045, turn: 0.04, roll: 0.085, wrist: 0.075, thud: 0.35, quick: 15, settle: 0.5 },
  tusk: { cycle: 5, run: 7.2, side: 0.016, up: 0.013, reach: 0.02, nod: 0.05, turn: 0.03, roll: 0.06, wrist: 0.05, thud: 0.75, quick: 12, settle: 0.55 },
};

/** What the body does right now, as the player sees it. */
export interface Moving {
  vel: Vec3;
  yaw: number;
  pitch: number;
  grounded: boolean;
  /** Where your legs are in two steps, while you look down at them, in radians: at 0 your right knee is furthest ahead, at half a turn your left one. */
  inStep?: number;
}

/** Changes to a hand at rest. The numbers mean the same as in a gesture in arm.ts. */
export interface Carried {
  /** To the right, up and towards the eye. */
  place: [number, number, number];
  arm: [number, number];
  roll: number;
  wrist: [number, number];
  /** For each finger, from the thumb on, how much further it bends. */
  fingers: number[];
  /** How far the view leans to the left and sinks, in radians and metres. */
  lean: number;
  sink: number;
  /** Whether the hunter is on the move. */
  walking: boolean;
  /** How fast the hand moves through the air, for its fire: to the right, up and towards the eye, in metres a second. */
  moves: [number, number, number];
  /** How far they look up, in radians. */
  pitch: number;
}

export const STILL: Carried = { place: [0, 0, 0], arm: [0, 0], roll: 0, wrist: [0, 0], fingers: [0, 0, 0, 0, 0], lean: 0, sink: 0, walking: false, moves: [0, 0, 0], pitch: 0 };

/** How fast someone falls when a landing jolts the hand fully, in metres a second. */
const HARD = 11;
/** How far the hand can trail behind a turn, in radians, and how quickly it catches up. */
const TRAILS = 0.3, CATCHES = 11;
/**
 * Looking down at yourself, you see both of your arms swing. How quickly this hand falls in step with the legs then, how far ahead of them
 * it aims to make up for being late, and how far it goes ahead and back, in metres. It never does so together with the other hand.
 */
const IN_STEP = { soon: 9, early: 0.5, swing: 0.03 };
/** How far from the eye the hand is swept through the air by a turn: to the right, up and ahead, in metres. */
const SWEPT = [0.25, -0.15, 0.7] as const;

export class Carry {
  now: Carried = STILL;
  private weight: Weight;
  /** Where they are in their run, in radians for every two steps, and how much of the run shows. */
  private phase = 0;
  private running = 0;
  private calm = 1;
  /** Speed to the right, ahead and up, as the hand feels it: from -1 to 1. */
  private across: Spring;
  private ahead: Spring;
  private rising: Spring;
  /** How far a turn has left the hand behind, and then the wrist. */
  private yawed: Spring;
  private pitched: Spring;
  private flicked: Spring;
  private knees = new Spring(17, 0.62);
  /** How much they look down at themselves. */
  private downcast = 0;
  private last?: { yaw: number; pitch: number; fall: number; grounded: boolean };
  private drag = { yaw: 0, pitch: 0 };

  constructor(hunter: HunterId) {
    const { quick, settle } = (this.weight = WEIGHTS[hunter]);
    this.across = new Spring(quick * 0.8, settle);
    this.ahead = new Spring(quick * 0.8, settle);
    this.rising = new Spring(quick, settle * 0.85);
    this.yawed = new Spring(quick * 1.5, 0.7);
    this.pitched = new Spring(quick * 1.5, 0.7);
    this.flicked = new Spring(quick, 0.5);
  }

  /** `calm` is how much of it shows: less with a charge in hand, or for anyone who wants less motion. */
  update({ vel, yaw, pitch, grounded, inStep }: Moving, calm: number, dt: number): Carried {
    if (!dt) return this.now;
    const { weight: w, last } = this;
    // A charge lets go in an instant, and the hand must not jump with it.
    calm = this.calm += (calm - this.calm) * (1 - exp(-dt * 8));
    const right = (vel.x * cos(yaw) - vel.z * sin(yaw)) / w.run, front = -(vel.x * sin(yaw) + vel.z * cos(yaw)) / w.run;
    const speed = min(1.2, hypot(right, front)), walking = speed > 0.03;

    // The steps go on where they left off, and fade as the hunter stops or leaves the ground.
    const steps = grounded ? speed : 0;
    this.running += (min(1, steps) - this.running) * (1 - exp(-dt * (steps > this.running ? 9 : 7)));
    if (grounded) this.phase = (this.phase + (speed * w.run * dt * 2 * PI) / w.cycle) % (2 * PI);
    // A hand that keeps a slower time than the legs only looks right while they are out of view. It goes ahead with the left leg.
    const soon = 1 - exp(-dt * IN_STEP.soon);
    if (inStep !== undefined) this.phase += between(this.phase, inStep + PI / 2 + IN_STEP.early) * soon;
    this.downcast += ((inStep === undefined ? 0 : max(0, -sin(pitch))) - this.downcast) * soon;

    // Weight.
    const across = this.across.follow(tanh(right), dt), ahead = this.ahead.follow(tanh(front), dt);
    if (last && grounded && !last.grounded && last.fall < -2) {
      const hard = min(1, -last.fall / HARD);
      this.rising.push(hard * 20);
      this.knees.push(-hard * 1.15);
    }
    const rising = this.rising.follow(grounded ? 0 : tanh(vel.y / 9), dt), knees = this.knees.follow(0, dt);
    // A turn of the view leaves the hand behind, but never by much.
    const turned = last ? between(last.yaw, yaw) : 0, tipped = last ? pitch - last.pitch : 0;
    // Spread over the frame, so that a slow frame does not count for more.
    const fade = exp(-dt * CATCHES), share = (1 - fade) / (dt * CATCHES);
    this.drag.yaw = this.drag.yaw * fade + turned * share;
    this.drag.pitch = this.drag.pitch * fade + tipped * share;
    const behind = this.yawed.follow(TRAILS * tanh(this.drag.yaw / 0.5), dt), below = this.pitched.follow(TRAILS * tanh(this.drag.pitch / 0.5), dt);
    const flicked = this.flicked.follow(behind, dt);
    this.last = { yaw, pitch, fall: grounded ? 0 : vel.y, grounded };

    // One wave for every two steps, and one for each. Every part comes a little later than the one before it.
    const { phase, running } = this;
    const swing = (late: number) => sin(phase - late) * running;
    const step = (late: number) => {
      const t = 2 * (phase - late);
      return -cos(t + w.thud * sin(t)) * running;
    };
    // Running to the side sways more and reaches less than running ahead.
    const sideways = min(1, abs(across)), sway = 0.75 + sideways * 0.5, reach = 1 - sideways * 0.6;
    // Seen from above, a hand that goes ahead moves up the picture and not away from the eye.
    const above = this.downcast * max(0, ahead), level = reach * (1 - above);
    const air = max(-1, min(1, rising));

    this.now = {
      place: [
        (swing(0) * w.side * sway - across * 0.014 + behind * 0.075) * calm,
        (step(0) * w.up * (1 - above) - swing(0) * IN_STEP.swing * above - ahead * 0.008 - air * 0.034 - below * 0.06) * calm,
        (swing(0.9) * w.reach * level + step(0.5) * w.reach * 0.25 + ahead * 0.016 - abs(air) * 0.008) * calm,
      ],
      arm: [
        (swing(1.4) * w.nod * level + step(0.35) * w.nod * 0.55 - air * 0.12 - below * 0.35) * calm,
        (swing(0.5) * w.turn * sway + across * 0.035 - behind * 0.32) * calm,
      ],
      roll: (swing(0.8) * w.roll * sway - across * 0.13 + behind * 0.4) * calm,
      wrist: [
        (step(0.75) * w.wrist * 0.7 - swing(1.9) * w.wrist * 0.6 * level + air * 0.2 - below * 0.3) * calm,
        (-swing(1.2) * w.wrist * 0.7 * sway - across * 0.05 - flicked * 0.45) * calm,
      ],
      // The fingers only trail along. They never open and close with the steps.
      fingers: Array.from({ length: 5 }, (_, i) => (swing(1.7 + i * 0.35) * 0.028 - max(0, -air) * 0.07 + air * 0.03) * calm),
      lean: -across * 0.011 * calm,
      sink: min(0, knees) * calm + step(0) * 0.006 * calm,
      walking,
      // The way they go, as seen along their gaze, and the way a turn swings the hand round their eyes.
      moves: [
        right * w.run - (turned / dt) * SWEPT[2],
        vel.y * cos(pitch) - front * w.run * sin(pitch) + (tipped / dt) * SWEPT[2],
        -front * w.run * cos(pitch) - vel.y * sin(pitch) + (tipped / dt) * SWEPT[1] - (turned / dt) * SWEPT[0],
      ],
      pitch,
    };
    return this.now;
  }
}

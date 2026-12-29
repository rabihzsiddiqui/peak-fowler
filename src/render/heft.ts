import type { Force } from './flick';
import { follow, type Keys, LOB } from './lob';
import { Spring } from './spring';

/*
 * How Tusk's hand moves in first person. It is far heavier than Kestrel's, so it has movements of its own. He puts his
 * whole arm behind a cast: it sinks back, drives out as it turns, and the force of the shot throws it back. The wrist gives
 * way and snaps after it. His claws come last, one after another and each from its knuckle to its point, and they stay
 * hooked: he never holds out a flat hand. Then all of it sinks a little too far, and comes to rest.
 *
 * Nothing about it is neat. No two of his casts are the same, and the magic he holds bucks in his hand, see unruly.ts.
 */

/** What he casts: a tapped Bolt, one more while his hand is still out there, a charged Bolt, Ember, a charged Ember, or Ray. */
export type Blow = 'tap' | 'next' | 'full' | 'throw' | 'hurl' | 'ray';

interface Act {
  /** The arm, as changes to its gesture: metres ahead, up and towards the middle, then how far the forearm tips up, swings to the middle and turns its thumb down. */
  arm: Keys;
  /** How far the wrist bends back, and towards the thumb. */
  wrist: Keys;
  /** How far the claws have burst open, and how far they have closed, from 0 to 1. */
  claws: Keys;
  /** They open from the index finger on, but close from the little finger on. This is when that turns round, in seconds. */
  turns: readonly [number, number];
}

/** A tap goes on from here, whether his hand was at rest or still out there. */
const SHOVE = {
  arm: [
    [0.072, 0.058, 0.004, 0.004, -0.07, 0.02, 0.2],
    [0.13, 0.064, 0.012, 0.005, -0.03, 0.02, 0.25],
    [0.23, 0.014, 0.018, 0.001, 0.08, 0.005, 0.1],
    [0.36, -0.014, -0.002, -0.003, 0.05, -0.012, -0.04],
    [0.54, -0.004, -0.009, -0.001, -0.015, -0.004, -0.015],
    [0.8, 0, 0, 0, 0, 0, 0],
  ],
  wrist: [
    [0.078, 0.2, -0.04],
    [0.14, 0.32, -0.08],
    [0.24, 0.1, -0.02],
    [0.37, -0.14, 0.03],
    [0.55, -0.02, 0.01],
    [0.8, 0, 0],
  ],
  claws: [
    [0.074, 0.85, 0],
    [0.135, 1, 0],
    [0.3, 0.7, 0],
    [0.48, 0.18, 0],
    [0.68, -0.03, 0],
    [0.86, 0, 0],
  ],
} satisfies Record<string, Keys>;

const ACTS: Record<Blow, Act> = {
  // The heel of his hand shoves the light away.
  tap: {
    arm: [[0, 0, 0, 0, 0, 0, 0], [0.024, -0.009, -0.01, -0.002, -0.05, -0.01, -0.09], ...SHOVE.arm],
    wrist: [[0, 0, 0], [0.028, -0.18, 0.03], ...SHOVE.wrist],
    claws: [[0, 0, 0], [0.024, -0.05, 0.08], ...SHOVE.claws],
    turns: [0.2, 0.4],
  },
  // Each further one jolts the hand back, and he leans into it again. His claws stay open all the while.
  next: {
    arm: [[0, 0.046, 0.01, 0, -0.02, 0, 0.02], [0.022, 0.004, 0.014, 0.002, 0.07, 0.012, 0.05], ...SHOVE.arm],
    wrist: [[0, 0.24, 0], [0.026, 0.02, 0.01], ...SHOVE.wrist],
    claws: [[0, 0.9, 0], [0.026, 0.8, 0], ...SHOVE.claws],
    turns: [0.2, 0.4],
  },
  // He draws back, closes his claws round the light, and rams it out. It throws his whole arm back, with the hand hanging after it.
  full: {
    arm: [
      [0, 0, 0, 0, 0, 0, 0],
      [0.03, -0.034, -0.016, -0.008, -0.06, -0.04, -0.3],
      [0.06, 0.03, -0.012, 0.002, -0.14, 0.01, 0.02],
      [0.11, 0.145, -0.004, 0.01, -0.24, 0.03, 0.46],
      [0.17, 0.158, 0.004, 0.012, -0.17, 0.03, 0.54],
      [0.25, 0.1, 0.012, 0.004, 0.04, 0.01, 0.36],
      [0.35, -0.004, 0, -0.006, 0.26, -0.03, 0.04],
      [0.5, -0.034, -0.034, -0.014, 0.18, -0.05, -0.12],
      [0.72, -0.01, -0.03, -0.004, -0.02, -0.02, -0.05],
      [1, 0, 0, 0, 0, 0, 0],
    ],
    wrist: [
      [0, 0, 0],
      [0.03, -0.42, 0.06],
      [0.065, -0.14, 0.02],
      [0.115, 0.26, -0.08],
      [0.18, 0.34, -0.1],
      [0.27, 0.08, -0.04],
      [0.38, -0.34, 0.06],
      [0.55, -0.18, 0.05],
      [0.76, 0.05, 0],
      [1, 0, 0],
    ],
    claws: [
      [0, 0, 0],
      [0.028, 0, 0.75],
      [0.048, 0, 0.7],
      [0.085, 0.8, 0],
      [0.14, 1.15, 0],
      [0.3, 1, 0],
      [0.46, 0.5, 0.1],
      [0.66, 0.06, 0.1],
      [0.9, 0, 0],
    ],
    turns: [0.28, 0.5],
  },
  // An underarm throw. His hand sinks under the fire, heaves it up, and turns over as it goes on without it. Then it falls back, and comes up for the next one.
  throw: {
    arm: [
      [0, 0, 0, 0, 0, 0, 0],
      [0.045, -0.026, -0.024, -0.008, -0.1, -0.05, -0.08],
      [LOB.release, 0.095, 0.042, 0.01, 0.1, 0.05, 0.2],
      [0.18, 0.15, 0.07, 0.012, 0.18, 0.07, 0.75],
      [0.27, 0.115, 0.035, 0.008, 0.08, 0.05, 1],
      [0.4, 0.028, -0.034, 0, -0.1, 0.01, 0.52],
      [0.56, -0.012, -0.026, -0.006, -0.05, -0.03, 0.06],
      [0.74, -0.002, -0.004, 0, 0.01, 0, -0.04],
      [0.95, 0, 0, 0, 0, 0, 0],
    ],
    wrist: [
      [0, 0, 0],
      [0.045, 0.24, 0],
      [LOB.release, -0.16, -0.01],
      [0.185, -0.46, 0.02],
      [0.28, -0.32, 0.04],
      [0.43, 0.2, 0],
      [0.6, 0.06, 0],
      [0.78, -0.04, 0],
      [0.95, 0, 0],
    ],
    claws: [
      [0, 0, 0],
      [0.045, 0.1, 0],
      [0.11, 0.85, 0],
      [0.165, 1.05, 0],
      [0.25, 0.4, 0.45],
      [0.36, 0, 0.6],
      [0.52, 0, 0.2],
      [0.72, 0, 0],
      [0.95, 0, 0],
    ],
    turns: [0.14, 0.26],
  },
  // The same with all he has.
  hurl: {
    arm: [
      [0, 0, 0, 0, 0, 0, 0],
      [0.045, -0.04, -0.03, -0.012, -0.14, -0.07, -0.14],
      [LOB.release, 0.12, 0.05, 0.012, 0.12, 0.06, 0.24],
      [0.18, 0.2, 0.09, 0.014, 0.24, 0.08, 0.9],
      [0.28, 0.17, 0.05, 0.01, 0.12, 0.06, 1.25],
      [0.42, 0.045, -0.036, 0, -0.12, 0.01, 0.72],
      [0.6, -0.018, -0.032, -0.01, -0.08, -0.04, 0.12],
      [0.82, -0.004, -0.008, 0, 0.01, 0, -0.06],
      [1.08, 0, 0, 0, 0, 0, 0],
    ],
    wrist: [
      [0, 0, 0],
      [0.045, 0.3, 0],
      [LOB.release, -0.2, -0.01],
      [0.19, -0.56, 0.02],
      [0.3, -0.38, 0.05],
      [0.46, 0.26, 0],
      [0.66, 0.08, 0],
      [0.86, -0.05, 0],
      [1.08, 0, 0],
    ],
    claws: [
      [0, 0, 0],
      [0.045, 0.1, 0],
      [0.11, 0.9, 0],
      [0.17, 1.15, 0],
      [0.27, 0.5, 0.45],
      [0.4, 0, 0.7],
      [0.58, 0, 0.25],
      [0.8, 0, 0],
      [1.08, 0, 0],
    ],
    turns: [0.15, 0.28],
  },
  // Ray hurts to cast. It kicks his finger up, then the hand and the whole arm, and bursts his claws open. They stay hooked and shaking, until he forces them shut again.
  ray: {
    arm: [
      [0, 0, 0, 0, 0, 0, 0],
      [0.035, -0.03, 0.004, -0.002, 0.08, -0.02, 0.04],
      [0.085, -0.085, 0.01, -0.012, 0.2, -0.06, 0.2],
      [0.17, -0.1, -0.006, -0.016, 0.17, -0.08, 0.3],
      [0.34, -0.086, -0.026, -0.014, 0.07, -0.06, 0.22],
      [0.56, -0.046, -0.03, -0.006, -0.04, -0.02, 0.08],
      [0.78, 0.004, -0.012, 0, -0.05, 0.01, -0.04],
      [1.02, 0, 0, 0, 0, 0, 0],
    ],
    wrist: [
      [0, 0, 0],
      [0.035, 0.12, 0],
      [0.09, 0.4, -0.02],
      [0.19, 0.34, -0.04],
      [0.36, 0.12, -0.05],
      [0.58, -0.08, -0.02],
      [0.8, -0.04, 0.01],
      [1.02, 0, 0],
    ],
    claws: [
      [0, 0, 0],
      [0.045, 0.55, 0],
      [0.1, 1.08, 0],
      [0.18, 1, 0],
      [0.36, 0.94, 0],
      [0.6, 0.45, 0],
      [0.82, 0.05, 0],
      [1.02, 0, 0],
    ],
    turns: [0.14, 0.36],
  },
};
/** Seconds until a cast no longer moves his hand. */
const over = ({ arm, wrist, claws }: Act) => Math.max(...[arm, wrist, claws].map((keys) => keys.at(-1)![0]!)) + 0.06;

/** Seconds that each digit opens behind the index finger, and closes ahead of it, from the thumb to the little finger. */
const LATE = [0.03, 0, 0.012, 0.026, 0.042], EARLY = [-0.03, 0, 0.035, 0.07, 0.105];
/** Seconds that the middle joint and the last one are behind the knuckle. */
const ALONG = [0, 0.014, 0.03];

/** A tap within this many seconds of the last one goes on from where the hand is. */
const LINKED = 0.36;
/** How quickly the place that a new cast finds the hand in gives way to its own movement. */
const CARRY = 20;

const { sin, cos, exp, min, max, PI } = Math;
const smooth = (t: number, from: number, to: number) => {
  const s = min(1, max(0, (t - from) / (to - from)));
  return s * s * (3 - 2 * s);
};

/** Numbers for the arm and the wrist, and then two for every joint of every digit. */
const ARM = 6, WRIST = 2, JOINTS = 3, COUNT = ARM + WRIST + LATE.length * JOINTS * 2;

/** Where a cast has taken his hand, as changes to its gesture. */
export interface Swung {
  /** Metres to the right, up and towards the eye. */
  place: [number, number, number];
  arm: [number, number];
  roll: number;
  wrist: [number, number];
}

export class Heft {
  private act: Blow = 'tap';
  private time = Infinity;
  private side = 1;
  private share = 1;
  private force = 1;
  /** What is different about this cast, from -1 to 1: how far the hand goes up, tips and turns, how far the wrist bends, and how far each digit opens and closes. */
  private whims: number[] = new Array(4 + LATE.length).fill(0);
  private now: number[] = new Array(COUNT).fill(0);
  private left: number[] = new Array(COUNT).fill(0);
  private fading = 1;

  /** `share` is how much of the movement shows. */
  start(blow: Exclude<Blow, 'next'>, share = 1): void {
    const linked = blow === 'tap' && this.act !== 'full' && this.time < LINKED;
    this.act = linked ? 'next' : blow;
    this.side = linked ? -this.side : 1;
    this.share = share;
    this.fading = 1;
    this.force = 0.9 + Math.random() * 0.2;
    this.whims = this.whims.map(() => Math.random() * 2 - 1);
    this.time = 0;
    const from = this.at(0);
    this.left = this.now.map((value, i) => value - from[i]!);
  }

  /** `cut` is whether another spell in hand cuts it short. */
  update(dt: number, cut = false): void {
    this.time += dt * (cut ? 2 : 1);
    if (cut) this.fading *= exp(-dt * 11);
    if (!this.moving) {
      this.now.fill(0);
      return;
    }
    const fade = exp(-this.time * CARRY);
    this.now = this.at(this.time).map((value, i) => (value + this.left[i]! * fade) * this.fading);
  }

  get moving(): boolean {
    return this.time < over(ACTS[this.act]);
  }

  /** Whether a charged Bolt still has hold of the hand. */
  get strong(): boolean {
    return this.act === 'full' && this.moving;
  }

  /** How hard his hand shakes after a blow that hurt, from 0 to 1. */
  get shaken(): number {
    if (!this.moving || (this.act !== 'ray' && this.act !== 'full')) return 0;
    const t = this.time - (this.act === 'full' ? 0.09 : 0.02);
    return t < 0 ? 0 : min(1, t * 16) * exp(-t * (this.act === 'full' ? 8 : 4.5)) * (this.act === 'full' ? 0.6 : 1);
  }

  private at(t: number): number[] {
    const { arm, wrist, claws, turns } = ACTS[this.act], { side, force, whims } = this, own = (part: number, much: number) => 1 + whims[part]! * much;
    const [ahead, up, across, tip, swing, roll] = follow(arm, t) as [number, number, number, number, number, number], [bend, lean] = follow(wrist, t) as [number, number];
    // Taps in a row go to either side. Only what goes across is turned round.
    const round = side * force, closing = smooth(t, ...turns);
    const digits = LATE.flatMap((late, i) => ALONG.flatMap((along) => follow(claws, t - (late + along) * (1 - closing) + EARLY[i]! * closing).map((value) => value * own(4 + i, 0.12))));
    return [ahead * force, up * own(0, 0.4), across * round * (this.act === 'next' ? 1.5 : 1), tip * own(1, 0.3), swing * round, roll * (side < 0 ? -0.15 : 1) * own(2, 0.3), bend * own(3, 0.25), lean * round, ...digits].map((value) => value * this.share);
  }

  get swung(): Swung {
    const [ahead, up, across, tip, swing, roll, bend, lean] = this.now as [number, number, number, number, number, number, number, number];
    return { place: [-across, up, -ahead], arm: [tip, swing], roll, wrist: [bend, lean] };
  }

  /** How far a joint of a digit has burst open, and how far it has closed. */
  claw(digit: number, joint: number): [number, number] {
    const i = ARM + WRIST + (digit * JOINTS + joint) * 2;
    return [this.now[i]!, this.now[i + 1]!];
  }
}

/** Which movement a cast makes. */
export const blowOf = (spell: 'bolt' | 'ember' | 'ray', force: Force, charge: number): Exclude<Blow, 'next'> => (spell === 'ray' ? 'ray' : spell === 'ember' ? (charge > 0.3 ? 'hurl' : 'throw') : force === 'quick' ? 'tap' : 'full');

/** The unsteady shaking of a strained muscle, around 0. Parts that are `late` follow the others. */
export const quiver = (time: number, late = 0) => 0.6 * sin(time * 58 - late) + 0.4 * sin(time * 91 + late * 1.7);

/** How far the longest fingers reach from the wrist, in metres, on the screen. */
const REACH = 0.3;
/** How quickly each joint of a finger catches up with the hand, how much it swings past, and how far it gives way. */
const GIVES = [[34, 0.55, 0.34], [28, 0.5, 0.3], [23, 0.46, 0.26]] as const;
/** Lighter fingers give way further, from the thumb to the little finger. */
const LOOSE = [0.5, 0.9, 1, 1.1, 1.25];
/** The furthest that a joint gives way, in radians. */
const MOST = 0.3;

/**
 * His fingers hang on a heavy hand. Whenever it is jerked up, down or to the side they stay behind, joint after joint,
 * and then swing past.
 */
export class Trailing {
  private joints = GIVES.map(([quick, settle]) => new Spring(quick, settle));
  private aside = new Spring(30, 0.55);
  private lifted = 0;
  private turned = 0;
  private last?: number[];

  /** `place` and `arm` are where the hand is and how the forearm faces, as in arm.ts, with its `roll` and how the `wrist` bends. */
  update([x, y]: readonly [number, number], [tip, swing]: readonly [number, number], roll: number, [bend, lean]: readonly [number, number], dt: number): void {
    const now = [x, y, tip, swing, bend, lean], last = this.last ?? now, [dx, dy, dt1, ds, db, dl] = now.map((v, i) => v - last[i]!) as [number, number, number, number, number, number];
    this.last = now;
    const c = cos(roll), s = sin(roll), { lifted, turned } = this;
    // How far the back of the hand has come up, and how far the hand has gone towards its thumb.
    this.lifted += db + dt1 * c + ds * s + (dy * c - dx * s) / REACH;
    this.turned += dl + ds * c - dt1 * s - (dx * c + dy * s) / REACH;
    // The hand moves all through a frame, so in steps they stay behind as far at any frame rate.
    const steps = max(1, Math.ceil(dt * 120));
    for (let i = 1; i <= steps; i++) {
      for (const joint of this.joints) joint.follow(lifted + ((this.lifted - lifted) * i) / steps, dt / steps);
      this.aside.follow(turned + ((this.turned - turned) * i) / steps, dt / steps);
    }
  }

  /** How much further a joint of a digit bends. */
  bends(digit: number, joint: number): number {
    const by = (this.lifted - this.joints[joint]!.at) * GIVES[joint]![2] * LOOSE[digit]!;
    return MOST * Math.tanh(by / MOST);
  }

  /** How far the digits lean towards the thumb. */
  get leans(): number {
    return -MOST * Math.tanh(((this.turned - this.aside.at) * 0.3) / MOST);
  }
}

/** How quickly each part of him takes up another gesture, and how soon it settles. His arm leads, and his claws come last. */
const TAKES = { place: [17, 0.74], arm: [18, 0.7], roll: [17, 0.72], wrist: [15.5, 0.64], digits: [[17, 0.66], [22, 0.62], [20.5, 0.62], [19, 0.62], [17.5, 0.62]] } as const;

/** Every number of a gesture, each on a spring of its own, so that nothing starts or stops at once. */
export class Taken {
  private springs: Spring[];

  constructor(from: readonly number[]) {
    const { place, arm, roll, wrist, digits } = TAKES, of = ([quick, settle]: readonly [number, number], n: number, slower = 0) => Array.from({ length: n }, (_, i) => new Spring(quick * (1 - i * slower), settle));
    // Knuckles lead the joints after them.
    this.springs = [...of(place, 3), ...of(arm, 2), ...of(roll, 1), ...of(wrist, 2), ...digits.flatMap((digit) => [...of(digit, 3, 0.08), ...of(digit, 2)])];
    this.springs.forEach((spring, i) => (spring.at = from[i]!));
  }

  follow(goal: readonly number[], dt: number): number[] {
    return this.springs.map((spring, i) => spring.follow(goal[i]!, dt));
  }

  /** Drops the hand a little, before it comes up in another gesture. */
  drop(): void {
    this.springs[1]!.push(-0.55);
    this.springs[6]!.push(-2.6);
  }
}

/**
 * How his claws hold a charge. They close round it at first, and then it forces them open, one after another. Gives how far
 * a digit has opened and closed, from the thumb, 0, to the little finger, 4.
 */
export function forced(charge: number, digit: number): [number, number] {
  const t = charge * 1.14 - digit * 0.035;
  return [smooth(t, 0.26, 0.74), 0.42 * sin(PI * smooth(t, 0.09, 0.42))];
}

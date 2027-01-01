import type { HunterId, SpellId } from '../sim/arsenal';
import { follow, type Keys } from './lob';

/*
 * What hands and bodies do while nothing else is going on. They always breathe and drift a little, and the wrist and the
 * fingers follow the arm a moment later. After a while without moving, aiming or casting they play with the spell in
 * hand: Bolt's light hops onto the fingertips and rolls along them and back, Ember is tossed up and caught, and Ray
 * draws a loop of light in the air. Tusk plays rougher. He turns his palm up and weighs Bolt's light in it, and
 * closes his claws on empty air instead of drawing. Anything they do cuts this short.
 */

/** Seconds that playing with each spell takes. Tusk takes longer. */
const LENGTH: Record<SpellId, number> = { bolt: 2.8, ember: 1.5, ray: 2.9 };
const PACE: Record<HunterId, number> = { kestrel: 1, tusk: 1.25 };
/** For anyone who asked their device for less motion, only the breathing is left. */
const LESS = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

const { sin, cos, PI, max, min } = Math;
/** Rises smoothly from 0 to 1 between two moments. */
const rise = (t: number, from: number, to: number) => {
  const s = min(1, max(0, (t - from) / (to - from)));
  return s * s * (3 - 2 * s);
};

/** Decides when to play, and how much of it shows. */
export class Idle {
  /** How much of the idle movement shows: 1 at rest, less on the move, 0 while casting. */
  calm = 1;
  /** How far they are through playing with a spell, from 0 to 1, which spell it is, and how much of it shows. */
  at = 0;
  spell: SpellId = 'bolt';
  shown = 0;
  private playing = false;
  private quiet = 0;
  private wait: number;

  /** They first play after `first` seconds of rest, and then about every `every` seconds. */
  constructor(private hunter: HunterId, private first: number, private every: number) {
    this.wait = first;
  }

  /** `busy` is whether they do anything at all, and `calm` how much of the breathing and drifting should show. */
  update(spell: SpellId, busy: boolean, calm: number, dt: number): void {
    this.calm += (calm - this.calm) * (1 - Math.exp(-dt * (calm < this.calm ? 14 : 4)));
    if (busy) {
      this.quiet = 0;
      this.wait = this.first;
      this.playing = false;
      // What was begun fades from where it is.
      this.shown *= Math.exp(-dt * 16);
      return;
    }
    if (this.playing) {
      this.at += dt / (LENGTH[this.spell] * PACE[this.hunter]);
      if (this.at < 1) return;
      this.playing = false;
      this.shown = this.quiet = 0;
      this.wait = this.every * (0.75 + Math.random() * 0.5);
      return;
    }
    this.shown *= Math.exp(-dt * 16);
    this.quiet += dt;
    if (this.quiet < this.wait || LESS?.matches) return;
    this.playing = true;
    this.spell = spell;
    this.at = 0;
    this.shown = 1;
  }
}

/** Changes to a hand in first person. The numbers mean the same as in a gesture in arm.ts. */
export interface HandIdle {
  place: [number, number, number];
  arm: [number, number];
  roll: number;
  wrist: [number, number];
  /** For each finger, how much further its first and its middle joint bend, and how far it leans towards the thumb. */
  fingers: [number, number, number][];
  /** Where the light has gone, in metres: across the palm, off it, and towards the fingertips. */
  light: [number, number, number];
  /** How much nearer to the eye the light is drawn, in metres, for a palm that has turned up. */
  nearer: number;
  /** How bright a line the light draws behind it, from 0 to 1. */
  trail: number;
}

/** Tossing a flame: the time, how far the hand is up, how far it tips back, and how far the fingers open. */
const TOSS: Keys = [[0, 0, 0, 0], [0.2, -0.028, 0.06, -0.12], [0.36, 0.03, -0.14, 0.5], [0.5, 0.012, -0.05, 0.6], [0.66, 0.004, 0, 0.4], [0.76, -0.022, 0.07, -0.1], [0.88, 0.005, -0.01, 0.05], [1, 0, 0, 0]];
/** When the flame leaves the hand and lands in it again. */
const TOSSED = [0.33, 0.7] as const;
const aloft = (t: number) => {
  const s = (t - TOSSED[0]) / (TOSSED[1] - TOSSED[0]);
  return s > 0 && s < 1 ? 4 * s * (1 - s) : 0;
};
/** How far along the fingers the rolling light has come: from the thumb, over to the little finger, and back. */
const ROLL: Keys = [[0, 0], [0.16, 0.08], [0.46, 1], [0.56, 1], [0.84, 0.08], [1, 0]];
/** Tusk weighs a light: the time, how far his palm has turned up, how far the hand is up, and how far the light has hopped off it. */
const WEIGH: Keys = [[0, 0, 0, 0], [0.1, 0.2, -0.008, 0], [0.24, 0.96, 0.004, 0.2], [0.33, 1.03, -0.012, 0.1], [0.4, 1, 0.02, 0.6], [0.47, 0.98, 0.008, 1], [0.55, 1, -0.012, 0.15], [0.62, 1, 0.012, 0.5], [0.68, 0.98, 0.004, 0.65], [0.75, 0.96, -0.008, 0.1], [0.9, 0.1, -0.004, 0], [1, 0, 0, 0]];
/** The loop that Ray draws lies on its side. This is the way round it, from 0 to 1. */
const drawn = (t: number) => rise(t, 0.08, 0.92);

export function handIdle({ calm, at, spell: played, shown }: Idle, hunter: HunterId, spell: SpellId, time: number): HandIdle {
  const heavy = hunter === 'tusk', slow = heavy ? 0.8 : 1;
  const t = time * slow, breath = (late: number) => sin(t * 1.7 - late), drift = (late: number) => sin(t * 0.83 - late) + 0.5 * sin(t * 0.47 + 1.3 - late);
  // Every part follows the one before it a little later.
  const deep = heavy ? 1.35 : 1;
  const now: HandIdle = {
    place: [drift(0) * 0.0032 * calm * deep, breath(0) * (0.0025 + 0.003 * calm) * deep, breath(0.6) * 0.003 * calm * deep],
    arm: [breath(0.4) * 0.011 * calm * deep, drift(0.4) * 0.011 * calm * deep],
    roll: drift(0.8) * 0.028 * calm,
    wrist: [breath(1) * 0.032 * calm, drift(1.1) * 0.026 * calm],
    fingers: Array.from({ length: 5 }, (_, i) => [sin(t * 1.25 - i * 0.62) * (0.02 + 0.035 * calm), sin(t * 1.25 - i * 0.62 - 0.7) * 0.05 * calm, sin(t * 0.7 + i) * 0.018 * calm]),
    light: [0, 0, 0],
    nearer: 0,
    trail: 0,
  };
  if (spell === 'ray') {
    // Kestrel's other fingers stay closed, while Tusk's claws keep working. The one that points sways as if it felt for something in the air.
    for (const [i, finger] of now.fingers.entries()) if (i > 1 && !heavy) finger[0] *= 0.5, finger[1] *= 0.4;
    now.fingers[1] = [sin(t * 1.35) * 0.045 * calm, sin(t * 1.35 - 0.5) * 0.03 * calm, cos(t * 1.35) * 0.035 * calm];
  }
  if (shown < 0.001) return now;

  const size = shown * (heavy ? 0.8 : 1);
  const add = (to: number[], by: number[]) => by.forEach((v, i) => (to[i]! += v * size));
  if (played === 'ember') {
    const [up, tip, open] = follow(TOSS, at) as [number, number, number];
    add(now.place, [0, up, 0]);
    add(now.arm, [up * 1.6, 0]);
    add(now.wrist, [tip * 1.4, 0]);
    for (const finger of now.fingers) add(finger, [-open * 0.3, -open * 0.25, 0]);
    now.light[1] = aloft(at) * 0.085 * shown;
  } else if (played === 'bolt' && heavy) {
    // His claws come up round it as the palm turns, and give way whenever it lands.
    const [over, up, off] = follow(WEIGH, at) as [number, number, number], [late] = follow(WEIGH, at - 0.03) as [number];
    now.roll -= over * 2.35 * shown;
    add(now.place, [over * 0.02, up - over * 0.02, 0]);
    add(now.arm, [up * 1.5 - over * 0.12, over * 0.06]);
    add(now.wrist, [late * -0.72 - up * 1.4, late * -0.1]);
    for (const [i, finger] of now.fingers.entries()) add(finger, i ? [late * (0.2 + i * 0.05) - up * 2, late * 0.06, 0] : [late * 0.12, 0, 0]);
    now.light = [0.018 * late * shown, (late * 0.006 + off * 0.04) * shown, -0.012 * late * shown];
    now.nearer = late * 0.16 * shown;
  } else if (played === 'bolt') {
    // The light hops up onto the fingertips. The hand tips, so that it rolls along them, and each gives way as it passes.
    const [along] = follow(ROLL, at) as [number], [ahead] = follow(ROLL, min(1, at + 0.09)) as [number];
    const tilt = (ahead - along) * 1.5 + along * 0.35, over = rise(at, 0.05, 0.2) * (1 - rise(at, 0.82, 0.96));
    now.roll -= tilt * 0.55 * size;
    add(now.wrist, [-over * 0.12, -tilt * 0.12]);
    add(now.place, [along * 0.006, over * 0.006, 0]);
    now.fingers.forEach((finger, i) => {
      const near = Math.exp(-(((along * 3.4 + 0.75 - i) / 0.75) ** 2)) * rise(at, 0, 0.14) * (1 - rise(at, 0.86, 1));
      add(finger, i ? [-near * 0.34, near * 0.12, 0] : [near * 0.12, 0, 0]);
    });
    now.light = [along * 0.07 * shown, over * -0.035 * shown, over * (0.06 - along * 0.022) * shown];
  } else if (heavy) {
    // He holds the finger on his prey and closes his other claws slowly, as if round a throat, until they shake. Then they spring open again.
    const grip = (i: number) => rise(at, 0.06 + i * 0.03, 0.4 + i * 0.03) * (1 - rise(at, 0.64 + (4 - i) * 0.02, 0.86 + (4 - i) * 0.02)), firm = grip(2), strain = sin(at * PI * 2 * 17) * firm ** 4;
    now.fingers.forEach((finger, i) => {
      const held = grip(i ? i - 1 : 3), shaking = strain * (i % 2 ? 0.02 : -0.02);
      if (i !== 1) add(finger, i ? [held * 0.4 + shaking, held * 0.24, held * (3 - i) * -0.05] : [held * 0.1 + shaking, held * 0.22, held * -0.05]);
    });
    add(now.place, [firm * -0.004, firm * -0.004, firm * -0.022]);
    add(now.wrist, [firm * -0.07 + strain * 0.006, firm * 0.03]);
    now.roll -= firm * 0.1 * shown;
  } else {
    const turn = drawn(at) * PI * 2, late = max(0, drawn(at - 0.05)) * PI * 2, width = rise(at, 0.02, 0.2) * (1 - rise(at, 0.82, 0.98));
    add(now.wrist, [sin(turn * 2) * 0.13 * width, sin(turn) * 0.27 * width]);
    add(now.arm, [sin(late * 2) * 0.03 * width, sin(late) * 0.07 * width]);
    now.roll += sin(late) * 0.12 * width * size;
    add(now.fingers[1]!, [-sin(turn * 2) * 0.12 * width, 0, sin(turn) * 0.06 * width]);
    now.trail = rise(at, 0.06, 0.16) * (1 - rise(at, 0.88, 0.96)) * shown;
  }
  return now;
}

/** Changes to a body while it stands. The numbers mean the same as in a stance in fighter.ts. */
export interface BodyIdle {
  right: [number, number, number, number];
  left: [number, number, number, number];
  /** Hips turned left, chest turned left, chest leaning forwards, how low the hips sink. */
  body: [number, number, number, number];
  /** The casting hand rolled and its wrist bent, and how much further its fingers close. */
  hand: [number, number, number];
  /** Where the head turns: up, then left. */
  look: [number, number];
}

/** Moments of a movement of the body: the time, the right arm, the left arm, the body, the hand and the head. */
type Moves = Record<SpellId, Keys>;
const REST = Array.from({ length: 17 }, () => 0);
/** She stays light on her feet: a turn of the shoulders, a glance, and one easy move of the casting hand. */
const LIGHT: Moves = {
  bolt: [
    [0, ...REST],
    [0.2, 0.12, 0.1, 0, 0.12, -0.08, 0.05, 0, 0, 0.05, 0.12, -0.03, -0.015, -0.9, -0.2, 0.1, -0.03, -0.12],
    [0.45, 0.2, 0.16, 0.05, 0.2, -0.14, 0.1, 0, -0.1, 0.1, 0.2, -0.05, -0.03, -2.2, -0.5, 0.15, -0.12, -0.2],
    [0.65, 0.22, 0.12, 0.05, 0.16, -0.12, 0.08, 0, -0.1, 0.06, 0.14, -0.04, -0.02, -2, -0.4, -0.05, -0.1, -0.12],
    [0.85, 0.05, 0.02, 0, 0.04, -0.02, 0.02, 0, 0, 0, 0.02, 0.01, 0.006, -0.3, 0, 0, 0, 0.02],
    [1, ...REST],
  ],
  ember: [
    [0, ...REST],
    [0.2, -0.1, 0.02, 0, -0.14, 0.05, 0, 0, 0.05, 0, -0.05, 0.03, 0.02, 0, 0, 0.1, -0.08, 0],
    [0.36, 0.14, 0.02, 0, 0.3, -0.06, 0.06, 0, 0, 0, 0.05, -0.03, -0.015, 0, 0, -0.15, 0.08, 0],
    [0.52, 0.06, 0, 0, 0.12, -0.04, 0.04, 0, 0, 0, 0.03, -0.02, -0.01, 0, 0, -0.1, 0.12, 0],
    [0.76, -0.08, 0, 0, -0.1, 0.03, 0, 0, 0.03, 0, -0.03, 0.02, 0.015, 0, 0, 0.1, -0.06, 0],
    [1, ...REST],
  ],
  ray: [
    [0, ...REST],
    [0.18, 0.2, -0.16, 0, -0.1, -0.06, 0.05, 0, 0, 0.03, 0.1, -0.02, -0.01, 0.1, 0, 0, 0, 0.06],
    [0.34, 0.05, -0.28, 0.05, -0.05, -0.1, 0.08, 0, 0, 0.05, 0.14, -0.02, -0.01, 0.2, 0, 0, -0.02, 0.1],
    [0.5, 0.14, 0, 0, -0.14, -0.06, 0.06, 0, 0, 0.02, 0.04, -0.02, -0.015, 0, 0, 0, 0, 0],
    [0.66, 0.22, 0.26, 0, -0.1, 0, 0.05, 0, 0, -0.03, -0.1, -0.02, -0.01, -0.2, 0, 0, 0, -0.08],
    [0.82, 0.03, 0.2, 0, 0, 0, 0.02, 0, 0, -0.02, -0.06, 0, 0, -0.1, 0, 0, 0, -0.04],
    [1, ...REST],
  ],
};
/** He heaves: his shoulders rise and roll back one after the other, his head goes from side to side, and he sinks in again. */
const HEAVY: Moves = {
  bolt: [
    [0, ...REST],
    [0.22, -0.1, 0.16, 0, 0.1, -0.1, 0.2, 0, 0.12, 0, 0.1, -0.16, -0.04, -0.3, 0, 0.25, 0.14, 0.22],
    [0.42, -0.16, 0.26, 0, 0.16, -0.14, 0.12, 0, 0.1, 0.04, -0.14, -0.18, -0.045, -0.4, -0.2, 0.4, 0.1, -0.24],
    [0.62, -0.04, 0.12, 0, 0.06, -0.04, 0.05, 0, 0.04, 0, -0.05, 0.03, 0.03, -0.1, 0, 0, -0.1, -0.06],
    [0.8, 0.02, 0, 0, 0, 0.02, 0, 0, 0, 0, 0, 0.05, 0.03, 0, 0, 0, -0.06, 0],
    [1, ...REST],
  ],
  ember: [
    [0, ...REST],
    [0.2, -0.1, 0.03, 0, -0.12, 0, 0.03, 0, 0, 0, -0.05, 0.06, 0.03, 0, 0, 0.12, -0.1, 0],
    [0.36, 0.14, 0.04, 0, 0.28, -0.06, 0.08, 0, 0, 0, 0.06, -0.08, -0.03, 0, 0, -0.15, 0.1, 0],
    [0.52, 0.06, 0.02, 0, 0.1, -0.05, 0.06, 0, 0, 0, 0.04, -0.06, -0.02, 0, 0, -0.1, 0.16, 0],
    [0.76, -0.09, 0, 0, -0.1, 0, 0, 0, 0, 0, -0.04, 0.05, 0.03, 0, 0, 0.12, -0.08, 0],
    [1, ...REST],
  ],
  ray: [
    [0, ...REST],
    [0.2, -0.12, 0.12, 0, 0.12, -0.08, 0.16, 0, 0.1, 0, 0.08, -0.12, -0.03, 0.2, 0.2, -0.8, 0.12, 0.2],
    [0.34, -0.06, 0.16, 0, 0.18, -0.1, 0.12, 0, 0.1, 0, 0.02, -0.14, -0.035, -0.25, 0.3, -1, 0.1, 0],
    [0.46, -0.12, 0.16, 0, 0.12, -0.1, 0.12, 0, 0.1, 0.03, -0.1, -0.12, -0.03, 0.25, 0.2, -0.9, 0.08, -0.2],
    [0.68, 0, 0.05, 0, 0.04, 0, 0.03, 0, 0, 0, -0.02, 0.04, 0.02, 0, 0, 0, -0.06, 0],
    [1, ...REST],
  ],
};

/** `pace` is how quickly they breathe. */
export function bodyIdle({ calm, at, spell: played, shown }: Idle, hunter: HunterId, time: number, pace: number): BodyIdle {
  const breath = (late: number) => sin(time * pace - late) * calm, slow = (late: number) => sin(time * pace * 0.37 - late) * calm;
  const now: BodyIdle = {
    right: [breath(0.7) * 0.025, breath(0.5) * 0.02, 0, breath(1.2) * 0.035 + slow(0) * 0.03],
    left: [breath(0.9) * 0.03, breath(0.5) * 0.025, 0, breath(1.5) * 0.05 + slow(1) * 0.05],
    body: [slow(0.5) * 0.03, slow(1) * -0.04, breath(0) * -0.018, 0],
    hand: [slow(0.6) * 0.1, breath(1.6) * 0.06, breath(1.9) * 0.05],
    look: [breath(0.4) * 0.012, slow(0.2) * 0.04],
  };
  if (shown < 0.001) return now;
  const moves = follow((hunter === 'tusk' ? HEAVY : LIGHT)[played], at);
  let next = 0;
  for (const part of [now.right, now.left, now.body, now.hand, now.look]) for (let i = 0; i < part.length; i++) part[i]! += moves[next++]! * shown;
  return now;
}

import type { Stance } from './stance';

/*
 * How the arms swing on a run. The shoulder leads, the elbow is driven back past the ribs, and in front the forearm comes in towards the
 * middle of the chest. An arm that goes back opens at the elbow as its hand passes the hip, and stays bent on its way forwards.
 */

type Limb = Stance['left'];

/** The arm when it is furthest ahead, as it passes the body, and when it is furthest behind. */
export interface Arc {
  ahead: Limb;
  past: Limb;
  behind: Limb;
  /** How much more the elbow is bent on the way forwards, and how much less on the way back. */
  bends: number;
}

export interface Swing extends Arc {
  /** How far the hand trails behind at the wrist. */
  trails: number;
  /** How far the shoulder goes forwards and back with the arm, and how far it is drawn up while the elbow is behind. */
  shoulder: { ahead: number; up: number };
}

/** The arm at one moment: `at` is how far ahead it is, from -1 to 1, and `going` how fast it moves forwards, from -1 to 1. */
export function swung({ ahead, past, behind, bends }: Arc, at: number, going = 0): Limb {
  const limb = past.map((middle, i) => middle + (at * (ahead[i]! - behind[i]!)) / 2 + at * at * ((ahead[i]! + behind[i]!) / 2 - middle)) as Limb;
  limb[3] += bends * going;
  return limb;
}

/** How far the arm is swung from the middle to either end. */
export const reach = ({ ahead, behind }: Arc) => (ahead[0] - behind[0]) / 2;

import type { HandPose } from './limbs';
import { mix, type Stance } from './stance';

/*
 * How a body gathers light for a charged Bolt, seen from outside. It opens its arms and calls the light in, closes its hands
 * around it, and then has to hold on to it: the more there is, the further it forces the hands apart and the more they shake.
 *
 * All of this is told from the chest, not from the way they aim, so that both hands stay with the light.
 */

/** The poses on the way: calling the light, holding a little of it, and holding all of it. */
export interface Windup {
  call: Stance;
  hold: Stance;
  full: Stance;
  /** What turning the light over changes in each arm. */
  knead: { right: Stance['right']; left: Stance['left'] };
  hands: { right: Grasp; left: Grasp };
  /** How hard it is on them: how much the arms shake, how deep they breathe, and how far the back foot steps out to brace them. */
  effort: { shake: number; heave: number; brace: number };
}

/** A hand as it calls the light and as it holds it, and how turning the light over rolls it and bends its wrist. */
interface Grasp {
  call: HandPose;
  hold: HandPose;
  knead: [number, number];
}

/** How far along they are, each from 0 to 1. */
export interface Wind {
  /** They have let go of their aim. */
  begun: number;
  /** Their hands have closed around the light. */
  closed: number;
  /** It has grown between them. */
  grown: number;
  /** How hard it is to hold. */
  strain: number;
}

const rise = (t: number, from: number, to: number) => {
  const s = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return s * s * (3 - 2 * s);
};

/** `beyond` is how far they have gone past a full charge. A tap is over before any of this begins. */
export const windOf = (charge: number, beyond: number): Wind => ({
  begun: rise(charge, 0.06, 0.28),
  closed: rise(charge, 0.26, 0.62),
  grown: rise(charge, 0.5, 1) * 0.6 + beyond * 0.4,
  strain: rise(charge, 0.55, 1) * 0.5 + beyond * 0.5,
});

/** The pose at that point. `turned` is how far the light is turned over in the hands, from -1 to 1. */
export function woundUp({ call, hold, full, knead }: Windup, { closed, grown }: Wind, turned: number): Stance {
  const { right, left, body } = mix(mix(call, hold, closed), full, grown), more = turned * closed;
  const add = (to: Stance['right'], by: Stance['right']) => to.map((v, i) => v + by[i]! * more) as Stance['right'];
  return { right: add(right, knead.right), left: add(left, knead.left), body };
}

/** One part of a hand's pose at that point. */
export const handAround = ({ call, hold, knead }: Grasp, part: keyof HandPose, { closed }: Wind, turned: number): number => {
  const turn = part === 'roll' ? knead[0] : part === 'wrist' ? knead[1] : 0;
  return call[part] + (hold[part] + turn * turned - call[part]) * closed;
};

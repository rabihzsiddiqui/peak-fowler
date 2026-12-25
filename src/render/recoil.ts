import { follow, type Keys } from './lob';

/**
 * Ray hurts to cast. The shot throws the hand back and bursts it open, and it stays there for a moment, tense and shaking.
 * Then the fingers close one after another, from the little one on, and the hand comes forward to point again just before
 * the light is back. Seconds since the shot, then how far the hand is to the right, up and back in metres, how far the
 * forearm tips up and swings to the right, how far the hand rolls over, how far the wrist bends up and to the right, and
 * how far the hand is open.
 */
const RECOIL: Keys = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0.045, 0.004, 0.006, 0.045, 0.06, 0.02, 0.08, 0.16, 0, 0.6],
  [0.1, 0.008, 0.012, 0.08, 0.12, 0.05, 0.2, 0.32, 0.02, 1],
  [0.18, 0.01, 0.008, 0.086, 0.12, 0.06, 0.24, 0.3, 0.04, 1],
  [0.34, 0.01, -0.004, 0.072, 0.07, 0.05, 0.18, 0.18, 0.04, 0.92],
  [0.6, 0.004, -0.014, 0.036, 0, 0.02, 0.06, 0.02, 0.02, 0.45],
  [0.82, 0, -0.007, 0.008, -0.02, 0, 0, -0.03, 0, 0.05],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];
/** Seconds until the hand is back. */
export const RECOILED = RECOIL.at(-1)![0]!;
/** Seconds between one finger closing and the next. */
const CLOSING = 0.05;

export interface Recoil {
  right: number;
  up: number;
  back: number;
  tip: number;
  swing: number;
  roll: number;
  wrist: number;
  aside: number;
}

/** How far Ray's shot has thrown the hand. */
export function recoilOf(t: number): Recoil {
  const [right, up, back, tip, swing, roll, wrist, aside] = follow(RECOIL, t) as [number, number, number, number, number, number, number, number];
  return { right, up, back, tip, swing, roll, wrist, aside };
}

/** How far it has burst a finger open, from 0 to 1. They count from the thumb, 0, to the little finger, 4. */
export function burst(t: number, finger: number): number {
  const closing = Math.min(1, Math.max(0, (t - 0.12) / 0.22));
  return follow(RECOIL, t + Math.max(0, finger - 1) * CLOSING * closing)[8]!;
}

/** The shaking of a strained hand, around 0, which dies away. Parts that are `late` follow the others. */
export function pain(t: number, late: number): number {
  if (t >= RECOILED) return 0;
  return Math.min(1, t * 14) * Math.exp(-t * 5.5) * (Math.sin(t * 88 - late) + 0.6 * Math.sin(t * 139 + late * 2));
}

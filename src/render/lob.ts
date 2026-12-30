import * as THREE from 'three';

/*
 * The timing of Ember's throw, shared by the arm in first person, both hunters' bodies and the fireball itself. Seen from
 * the side the hand goes round in a circle: forwards and up, over the top with a flick of the wrist that lets the fireball
 * go, down, and back to where it began. There it makes a new flame.
 *
 * The rules cast at once. The fireball is only drawn in the hand until the moment it is let go.
 */

export const LOB = {
  /** Seconds from the cast until the fireball is let go, until the hand is free to turn to another spell, and until it is back. */
  release: 0.12, through: 0.28, back: 0.6,
};

/** Seconds that sparks take to gather over the palm, and that the flame they light takes to grow. */
const GATHER = 0.2, GROW = 0.24;

/** Moments of a movement: the time, then every value at that time. */
export type Keys = readonly (readonly number[])[];

/** Goes smoothly through the keys, without stopping at any but the first and last. */
export function follow(keys: Keys, t: number): number[] {
  const last = keys.length - 1;
  if (t <= keys[0]![0]! || t >= keys[last]![0]!) return keys[t <= keys[0]![0]! ? 0 : last]!.slice(1);
  const i = keys.findIndex((key) => key[0]! > t) - 1;
  const from = keys[i]!, to = keys[i + 1]!, span = to[0]! - from[0]!, s = (t - from[0]!) / span;
  const slope = (k: number, v: number) => (k === 0 || k === last ? 0 : (keys[k + 1]![v]! - keys[k - 1]![v]!) / (keys[k + 1]![0]! - keys[k - 1]![0]!));
  return from.slice(1).map((a, j) => {
    const b = to[j + 1]!, u = 1 - s;
    return a * (1 + 2 * s) * u * u + b * s * s * (3 - 2 * s) + span * (slope(i, j + 1) * s * u * u - slope(i + 1, j + 1) * s * s * u);
  });
}

/** Kestrel's hand in first person, as changes from rest: how far ahead and up it is in metres, how far the forearm and the wrist tip up, and how far the fingers open. */
const HAND: Keys = [
  [0, 0, 0, 0, 0, 0],
  [0.07, 0.055, 0.045, 0.2, -0.3, 0],
  [LOB.release, 0.125, 0.06, 0.1, 0.05, 0.4],
  [0.18, 0.175, 0.005, -0.12, 0.74, 1],
  [0.25, 0.14, -0.04, -0.2, 0.62, 0.9],
  [0.37, 0.045, -0.055, -0.16, 0.2, 0.4],
  [0.48, 0.005, -0.025, -0.06, 0, 0.05],
  [LOB.back, 0, 0, 0, 0, 0],
];
export function lobHand(t: number) {
  const [ahead, up, arm, wrist, open] = follow(HAND, t) as [number, number, number, number, number];
  return { ahead, up, arm, wrist, open };
}

/** The casting arm of a body, as changes from its ready stance: the upper arm swung forwards, the elbow bent and the wrist flicked down. */
const ARM: Keys = [
  [0, 0, 0, 0],
  [0.07, 0.6, 0.3, -0.4],
  [LOB.release, 1, -0.35, 0],
  [0.18, 0.75, -1.05, 1.05],
  [0.25, 0.35, -1.05, 0.9],
  [0.37, -0.2, -0.6, 0.3],
  [0.48, -0.15, -0.12, 0],
  [LOB.back, 0, 0, 0],
];
export function lobArm(t: number) {
  const [swing, elbow, wrist] = follow(ARM, t) as [number, number, number];
  return { swing, elbow, wrist };
}

/** How far the rest of the body has thrown itself into it, from 0 to 1. */
export const lobPush = (t: number) => follow([[0, 0], [0.15, 1], [0.24, 1], [LOB.back, 0]], t)[0]!;

/** How much is left of the way a charge had drawn the hand back, from 1 at the cast to 0 before it lets go. */
export const lobDrawn = (t: number) => 1 - THREE.MathUtils.smoothstep(t, 0, LOB.release * 0.7);

/** Seconds since a new flame began, for a time since the cast. Below zero while the hand is still empty. */
export const lobKindled = (t: number) => t - LOB.through;

/** How high Tusk's flame is as it catches: it shoots up, all but goes out, and shoots up again before it burns. */
const SPUTTERS: Keys = [[GATHER, 0], [0.255, 1.35], [0.325, 0.3], [0.41, 1.3], [0.49, 0.75], [0.58, 1]];

/**
 * How a flame comes to be, `t` seconds after it begins. Sparks are drawn in (`gather` runs from 0 to 1), they catch with a
 * `flare`, and the `flame` grows out of them from 0 to 1, leaping a little too high before it settles. A `wild` one sputters.
 */
export function kindle(t: number, wild = false): { gather: number; flare: number; flame: number } {
  const { clamp } = THREE.MathUtils;
  const grown = clamp((t - GATHER) / GROW, 0, 1), left = 1 - grown;
  return { gather: clamp(t / GATHER, 0, 1), flare: Math.exp(-(((t - GATHER) / 0.045) ** 2)), flame: wild ? follow(SPUTTERS, t)[0]! : 1 - left * left * (1 - 2.2 * grown) };
}

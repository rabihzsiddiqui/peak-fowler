import * as THREE from 'three';

/*
 * The timing of Ember's underarm throw, shared by the arm in first person, both hunters' bodies and the fireball itself.
 * The hand dips back, swings through and lets go on the way up, carries on for a moment, and comes back down to cup a
 * new flame. The rules cast at once. The fireball is only drawn in the hand until the moment it is let go.
 */

/** Seconds from the cast until the hand has dipped back, until it lets go, until it starts to come down, and until it is back. */
const DIPPED = 0.04, RELEASE = 0.125, HANG = 0.27, BACK = 0.64;
/** Where on its swing the hand lets go. */
const LET_GO = 0.3;
/** How fast it swings at that moment, which decides how quickly it slows down afterwards. */
const HURRY = 1.6, PACE = ((1 + LET_GO) * HURRY) / (RELEASE - DIPPED);

export const LOB = { release: RELEASE, through: HANG, back: BACK };

/** Where the hand is on its swing at a time since the cast: -1 is drawn back, 0 at rest and 1 followed through. `from` is where it began. */
export function lobSwing(t: number, from: number): number {
  const { lerp, smoothstep } = THREE.MathUtils;
  if (t < DIPPED) return lerp(from, -1, smoothstep(t, 0, DIPPED));
  if (t < RELEASE) return -1 + (1 + LET_GO) * ((t - DIPPED) / (RELEASE - DIPPED)) ** HURRY;
  const through = 1 - (1 - LET_GO) * Math.exp((-(t - RELEASE) * PACE) / (1 - LET_GO));
  return through * (1 - smoothstep(t, HANG, BACK));
}

/** How much of the flame is in the hand: all of it until it is let go, then none until a new one has grown. */
export const lobHeld = (t: number) => (t < RELEASE ? 1 : THREE.MathUtils.smoothstep(t, HANG + 0.08, BACK));

/** A value on the swing, given how much it differs from rest when drawn back and when followed through. */
export const along = (swing: number, back: number, through: number) => (swing * (through - back)) / 2 + (swing * swing * (through + back)) / 2;

import * as THREE from 'three';
import type { Change, Path } from './change';
import { type ArmPose, type HandPose, POSE_PARTS } from './limbs';
import { follow, type Keys } from './lob';

/*
 * How Tusk jumps into his boar and back out of it.
 *
 * Into the boar he pounces: he crouches with his arms swung back, throws them forwards and springs off after them,
 * turns into the boar in the air and comes down on his front legs. Back out of it he pushes off with his front legs,
 * comes upright in a hop and lands on his feet with his knees bent. Backwards, or when he is in the air already, he
 * goes over in a tuck instead, and sideways in the air he goes over like a wheel.
 *
 * One arm always leads, and within an arm the elbow and the hand follow the shoulder, so that nothing starts or stops together.
 */

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const { PI, sin, cos, abs, sign, max, min, atan2 } = Math;

/** When he is off the ground, counted from the start in either direction as a share of the whole change. */
export const AIRBORNE = { into: { off: 0.2, down: 0.76 }, back: { off: 0.16, down: 0.72 } };
/** Metres from hip to ankle. */
const LEG = 0.83;
/** How high the middle of each shape is when standing. */
const MIDDLE = { hunter: 0.95, boar: 0.55 };

type Way = 'jump' | 'tuck' | 'wheel';
type Shares = Record<Way, number>;

/** How much of each way he goes about it. They add up to 1. */
export function waysOf({ flip, tumble }: Change): Shares {
  const wheel = flip * tumble.x ** 2;
  return { jump: 1 - flip, tuck: flip - wheel, wheel };
}

/** Counts from 0 to 1 in the direction he changes. */
const along = ({ amount, back }: Change) => (back ? 1 - amount : amount);
const spanOf = ({ back }: Change) => (back ? AIRBORNE.back : AIRBORNE.into);
const moving = ({ tumble }: Change) => min(1, tumble.x ** 2 + tumble.z ** 2);
/** From a run he takes off with his next step, instead of from a deep crouch. */
export const running = ({ flip, run }: Change) => (flip ? 0 : run);

/** How far he turns towards the way he is going, to the right. The boar runs turned the same way. */
export function headingOf(change: Change): number {
  const { tumble, back, amount } = change, forth = back ? -1 : 1, way = atan2(tumble.x * forth, -tumble.z * forth);
  // Going backwards he keeps facing ahead.
  return clamp((abs(way) > 2.05 ? way - sign(way) * PI : way) * 0.8, -1.15, 1.15) * running(change) * smoothstep(amount, 0.04, 0.3);
}

/** How high the jump itself takes him. */
const heightOf = (change: Change) => (change.back ? 0.42 : 0.72) * lerp(1, 0.6, change.air);

/** Whether the jump has him off the ground, and how fast it takes him up. `time` is how long the whole change takes. */
export function flightOf(change: Change, time: number): { aloft: boolean; up: number } {
  const { off, down } = spanOf(change), s = (along(change) - off) / (down - off);
  if (s <= 0 || s >= 1) return { aloft: false, up: 0 };
  return { aloft: true, up: (4 * heightOf(change) * (1 - 2 * s)) / ((down - off) * time) };
}

/** How far his knees are bent while his feet are on the ground. */
const KNEES = {
  into: [[0, 0.2], [0.1, 1.8], [0.21, 0.15]],
  back: [[0.68, 0.4], [0.8, 1.45], [1, 0.2]],
} satisfies Record<string, Keys>;
const kneesOf = (change: Change) => follow(KNEES[change.back ? 'back' : 'into'], along(change))[0]! * (1 - change.air) * (change.back ? 1 : lerp(1, 0.4, running(change)));

/** How far he is tipped: upright is 0 and along the ground is a quarter turn below that. */
const PITCH: Record<'into' | 'back', Keys> = {
  into: [[0, 0], [0.1, -0.5], [0.19, -0.5], [0.3, -0.85], [0.44, -1.42], [0.6, -1.78], [0.76, -1.66], [0.87, -1.53], [1, -PI / 2]],
  back: [[0, -PI / 2], [0.1, -1.66], [0.2, -1.36], [0.38, -0.62], [0.56, 0.1], [0.7, -0.06], [0.81, -0.32], [1, 0]],
};

export function pathOfTusk(change: Change, shine: number): Path {
  const { amount: t, air, tumble, back } = change, { jump, tuck, wheel } = waysOf(change), at = along(change), { off, down } = spanOf(change);
  const s = clamp((at - off) / (down - off), 0, 1), knees = kneesOf(change);
  // On his way out of the boar he first sinks onto his front legs.
  const sunk = back ? 0.09 * sin(PI * clamp(at / off, 0, 1)) * (1 - air) : LEG * (1 - cos(knees / 2));
  const settled = back ? LEG * (1 - cos(knees / 2)) : 0;
  const lying = back ? 1 - smoothstep(at, off, down) : smoothstep(at, 0.3, down);
  // Going over, his head tips in the direction he moves. Without one he goes over forwards.
  const over = tuck + wheel, ahead = moving(change) ? tumble : { x: 0, z: back ? 1 : -1 };
  const round = back ? smoothstep(t, lerp(1 - down - 0.02, 0.1, air), 0.9) : smoothstep(t, lerp(0.16, 0.04, air), lerp(down + 0.01, 0.86, air));
  return {
    height: lerp(MIDDLE.hunter, MIDDLE.boar, lying) + 4 * s * (1 - s) * heightOf(change) * (1 + over * 0.15) - sunk - settled,
    pitch: jump * follow(PITCH[back ? 'back' : 'into'], at)[0]! * (back ? 1 : lerp(1, smoothstep(at, 0, off) * 0.5 + 0.5, running(change))) - over * (PI / 2) * smoothstep(t, 0.24, 0.6),
    roll: 0,
    spin: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ahead.z, 0, -ahead.x), over ? PI * 2 * round : 0),
    size: lerp(1, 0.86, smoothstep(t, 0.25, 0.54)),
    shine,
  };
}

/** A leg at a moment in the air: the hip bent forwards, the knee, the foot tipped up, and how far out it is. */
const LEGS: Record<'into' | 'pushing' | 'driving' | 'back' | 'tuck' | 'untuck' | 'wheel', Keys> = {
  into: [
    [0.19, -0.05, -0.15, -0.75, 0.06],
    [0.28, -0.32, -0.3, -0.95, 0.08],
    [0.38, -0.05, -0.75, -0.8, 0.1],
    [0.5, 0.95, -1.2, -0.2, 0.12],
    [0.62, 1.25, -1.15, 0.1, 0.12],
  ],
  // From a run one leg pushes and the other knee is driven up ahead.
  pushing: [
    [0.08, 0.35, -0.5, 0, 0.06],
    [0.19, -0.35, -0.12, -0.7, 0.06],
    [0.3, -0.5, -0.45, -0.95, 0.08],
    [0.42, 0.05, -1, -0.7, 0.1],
    [0.53, 1, -1.25, -0.2, 0.12],
    [0.64, 1.25, -1.15, 0.1, 0.12],
  ],
  driving: [
    [0.06, 0.2, -0.9, -0.2, 0.04],
    [0.17, 1.25, -1.55, -0.3, 0.06],
    [0.27, 1, -1.3, -0.5, 0.08],
    [0.4, 0.15, -0.7, -0.8, 0.1],
    [0.52, 0.95, -1.2, -0.2, 0.12],
    [0.62, 1.25, -1.15, 0.1, 0.12],
  ],
  back: [
    [0.2, 1.25, -1.15, 0.1, 0.12],
    [0.36, 1.15, -1.45, -0.2, 0.12],
    [0.52, 0.95, -1.35, -0.35, 0.14],
    [0.66, 0.4, -0.6, -0.1, 0.16],
    [0.76, 0.35, -0.5, 0, 0.16],
  ],
  tuck: [
    [0, 0.2, -0.6, -0.5, 0.05],
    [0.16, 0.5, -0.9, -0.5, 0.08],
    [0.34, 1.95, -2.15, -0.3, 0.1],
    [0.5, 1.4, -1.4, 0, 0.12],
    [0.62, 1.25, -1.15, 0.1, 0.12],
  ],
  untuck: [
    [0.2, 1.25, -1.15, 0.1, 0.12],
    [0.42, 1.9, -2.1, -0.3, 0.1],
    [0.58, 1.15, -1.35, -0.4, 0.12],
    [0.71, 0.5, -0.65, -0.1, 0.16],
    [1, 0.2, -0.5, -0.4, 0.08],
  ],
  wheel: [
    [0, 0.2, -0.5, -0.4, 0.08],
    [0.2, 0.15, -0.35, -0.7, 0.5],
    [0.38, 0.35, -0.5, -0.6, 0.5],
    [0.6, 1.25, -1.15, 0.1, 0.12],
  ],
};

/** Where a leg is during a change. `side` is 1 for the right one, and `pitch` is how far his whole body is tipped. */
export function legOf(change: Change, side: number, pitch: number): { hip: number; knee: number; foot: number; out: number } {
  const { back, amount, tumble } = change, ways = waysOf(change), at = along(change), { off, down } = spanOf(change);
  const out = [0, 0, 0, 0], add = (keys: Keys, when: number, share: number) => share && follow(keys, when).forEach((v, i) => (out[i]! += v * share));
  // The left leg pushes off last.
  const late = side < 0 ? 0.03 * sin(PI * clamp(at, 0, 1)) : 0, run = back ? 0 : running(change);
  add(LEGS[back ? 'back' : 'into'], at - late, ways.jump * (1 - run));
  add(LEGS[side < 0 ? 'pushing' : 'driving'], at, ways.jump * run);
  add(back ? LEGS.untuck : LEGS.tuck, at, ways.tuck);
  // Going over sideways, the leg on the far side is thrown up first.
  add(LEGS.wheel, amount + 0.05 * side * -sign(tumble.x || 1), ways.wheel);
  const [hip, knee, foot, wide] = out as [number, number, number, number];
  // With his feet on the ground he folds up over them.
  const bend = kneesOf(change), stood = (back ? smoothstep(at, down - 0.04, down + 0.03) : 1 - smoothstep(at, off - 0.04, off + 0.04)) * (1 - change.air) * (1 - run);
  const push = back ? 0 : smoothstep(at, off - 0.07, off) * 0.7;
  return {
    hip: lerp(hip, bend / 2 - pitch, stood),
    knee: lerp(knee, -bend, stood),
    foot: lerp(foot, bend / 2 - push, stood),
    out: lerp(wide, 0.16, stood),
  };
}

/** An arm at a moment: swung forwards, splayed outwards, forearm turned inwards, elbow bent, and which hand it is near: his own, a fist, claws or a paw. */
const ARMS: Record<'into' | 'back' | 'tuck' | 'untuck' | 'thrown' | 'wheel', Keys> = {
  into: [
    [0, 0.55, 0.35, 0.5, 1.4, 0],
    [0.05, 0, 0.42, 0.25, 1.05, 0.6],
    [0.115, -1, 0.42, 0, 0.4, 1],
    [0.18, 0, 0.35, 0.1, 0.75, 1.2],
    [0.25, 1.5, 0.5, 0.1, 0.95, 1.8],
    [0.33, 2.5, 0.55, 0, 0.32, 2],
    [0.43, 2.75, 0.22, 0, 0.08, 2.2],
    [0.54, 2.15, 0.1, 0, 0.15, 2.8],
    [0.66, 1.6, 0.06, 0, 0.1, 3],
    [0.78, 1.55, 0.1, 0, 0.12, 3],
    [1, 1.62, 0.1, 0, 0.2, 3],
  ],
  back: [
    [0, 1.62, 0.1, 0, 0.2, 3],
    [0.2, 1.5, 0.1, 0, 0.05, 3],
    [0.34, 1, 0.16, 0, 0.1, 2.9],
    [0.46, 0.1, 0.45, 0, 0.3, 2.1],
    [0.57, -0.5, 0.85, 0, 0.5, 1.9],
    [0.68, 0.25, 1.15, 0.1, 0.65, 1.8],
    [0.79, 0.95, 0.75, 0.35, 1, 1.3],
    [0.9, 0.7, 0.45, 0.55, 1.5, 0.6],
    [1, 0.55, 0.35, 0.5, 1.4, 0],
  ],
  tuck: [
    [0, 0.55, 0.35, 0.5, 1.4, 0],
    [0.05, 0.9, 0.5, 0.4, 1.2, 1],
    [0.13, 2.6, 0.5, 0, 0.45, 2],
    [0.23, 1.9, 0.25, 0.5, 1.2, 1.5],
    [0.33, 1.2, 0.05, 1, 1.9, 1],
    [0.44, 1.7, 0.15, 0.3, 0.8, 2.4],
    [0.54, 1.8, 0.1, 0, 0.1, 3],
    [0.66, 1.62, 0.1, 0, 0.2, 3],
  ],
  untuck: [
    [0, 1.62, 0.1, 0, 0.2, 3],
    [0.2, 1.65, 0.12, 0, 0.3, 2.6],
    [0.4, 1.3, 0.1, 0.8, 1.7, 1],
    [0.57, 0.95, 0.85, 0.2, 0.9, 1.9],
    [0.7, 0.35, 1.2, 0.05, 0.55, 1.9],
    [0.82, 0.85, 0.8, 0.3, 0.95, 1.4],
    [0.91, 0.7, 0.45, 0.5, 1.45, 0.6],
    [1, 0.55, 0.35, 0.5, 1.4, 0],
  ],
  // Throwing himself backwards off the ground.
  thrown: [
    [0, 0.55, 0.35, 0.5, 1.4, 0],
    [0.05, 0, 0.42, 0.25, 1.05, 0.6],
    [0.1, -0.75, 0.42, 0, 0.45, 1],
    [0.18, 0.8, 0.4, 0.1, 0.8, 1.6],
    [0.27, 2.6, 0.4, 0, 0.3, 2],
    [0.35, 2.45, 0.3, 0.2, 0.5, 1.8],
    [0.43, 1.6, 0.1, 0.7, 1.4, 1.6],
    [0.52, 1.7, 0.1, 0.1, 0.4, 2.8],
    [0.64, 1.62, 0.1, 0, 0.2, 3],
  ],
  wheel: [
    [0, 0.55, 0.35, 0.5, 1.4, 0],
    [0.05, 0.4, 0.3, 0.6, 1.6, 1],
    [0.13, 1.5, 1.35, 0, 0.5, 2],
    [0.22, 2.5, 0.8, 0, 0.12, 2.5],
    [0.35, 2.4, 0.35, 0, 0.1, 3],
    [0.5, 1.62, 0.1, 0, 0.2, 3],
  ],
};
/** How far ahead of the change one arm is and the other behind it, and how much later than the shoulder the elbow and the hand move. */
const LEAD = 0.022, WHEEL_LEAD = 0.05, ELBOW_LAG = 0.016, HAND_LAG = 0.03;

/** Which arm goes first: 1 is the right one. Going to a side, it is the one on that side. */
const leaderOf = ({ tumble, back }: Change) => (abs(tumble.x) > 0.3 ? sign(tumble.x) * (back ? -1 : 1) : 1);

/** Where an arm is during a change, with the hand as a place in the row for `handOf`. `side` is 1 for the right arm. */
export function armOf(change: Change, side: number): ArmPose & { hand: number } {
  const ways = waysOf(change), first = side === leaderOf(change), out = { swing: 0, splay: 0, twist: 0, elbow: 0, hand: 0 };
  const add = (keys: Keys, t: number, lead: number, share: number) => {
    if (!share) return;
    // Both start and end together, so that the lead only shows on the way.
    const apart = sin(PI * clamp(t, 0, 1)), at = t + (first ? lead : -lead) * apart, lag = min(1, apart * 3);
    const arm = follow(keys, at), later = follow(keys, at - ELBOW_LAG * lag), last = follow(keys, at - HAND_LAG * lag);
    out.swing += share * arm[0]!;
    // The arm that trails goes a little wider.
    out.splay += share * arm[1]! * (first ? 1 : 1 + 0.15 * apart);
    out.twist += share * later[2]!;
    out.elbow += share * max(0, later[3]!);
    out.hand += share * clamp(last[4]!, 0, 3);
  };
  add(ARMS[change.back ? 'back' : 'into'], along(change), LEAD, ways.jump);
  const thrown = change.back ? 0 : 1 - change.air;
  add(change.back ? ARMS.untuck : ARMS.tuck, along(change), LEAD, ways.tuck * (1 - thrown));
  add(ARMS.thrown, change.amount, LEAD, ways.tuck * thrown);
  add(ARMS.wheel, change.amount, WHEEL_LEAD, ways.wheel);
  return out;
}

/** His chest at a moment: arched back, turned towards the arm that trails, and the head lifted beyond looking ahead. */
const CHEST: Record<'into' | 'back', Keys> = {
  into: [[0, 0, 0, 0], [0.1, -0.5, -0.2, 0.1], [0.22, 0, 0, 0.1], [0.32, 0.5, 0.3, 0.2], [0.46, 0.2, 0.12, 0], [0.6, -0.1, -0.05, -0.15], [0.76, 0, 0, 0]],
  back: [[0.1, 0, 0, 0], [0.3, 0.25, 0.1, 0.15], [0.56, 0.4, -0.22, 0.1], [0.7, 0, -0.1, 0], [0.82, -0.32, 0.16, 0], [1, 0, 0, 0]],
};
export function chestOf(change: Change): { arch: number; turn: number; lift: number } {
  const [arch, turned, lift] = follow(CHEST[change.back ? 'back' : 'into'], along(change)) as [number, number, number];
  const { jump, tuck } = waysOf(change);
  // Going over he is rolled up, and opens out as he takes the other shape.
  return { arch: arch * jump - 0.7 * tuck * sin(PI * clamp((change.amount - 0.08) / 0.44, 0, 1)), turn: turned * jump * leaderOf(change), lift: lift * jump };
}

/** How far the boar is stretched out in the jump, with his front legs ahead and his hind legs behind him. */
export const stretchOf = (change: Change) => (change.back ? 0 : (1 - change.flip) * sin(PI * clamp((change.amount - AIRBORNE.into.off) / (AIRBORNE.into.down - AIRBORNE.into.off), 0, 1)));

/** Blends the hands in a row: 0 is the first, and halfway between two is half of each. */
export function handOf(hands: readonly HandPose[], place: number, out: HandPose): HandPose {
  const i = min(hands.length - 2, Math.floor(place)), from = hands[i]!, to = hands[i + 1]!;
  for (const part of POSE_PARTS) out[part] = lerp(from[part], to[part], place - i);
  return out;
}

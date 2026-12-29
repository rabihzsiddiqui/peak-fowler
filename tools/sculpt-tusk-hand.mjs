// The shape of Tusk's own right hand, as seen in first person: thick fingers, heavy knuckles and claws, after the HAND
// and EMBER ORB pictures on his sheet. It lies palm down, fingers along -z, thumb at -x, with the wrist at the origin.
// Lengths are in metres. tools/bake-tusk-hand.mjs makes the model from it.
import * as THREE from 'three';
import { ball, bar, blend, path } from './clay.mjs';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const turned = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const melt = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };

export const DIGITS = ['thumb', 'index', 'middle', 'ring', 'little'];

/**
 * Each digit when straight: where it starts, which way it points, how long its three parts are (the last one to the end
 * of the pad) and how thick it is. `rest` is how it is bent while it is sculpted: three curls, spread and twist.
 */
export const BUILD = [
  { at: [-0.0305, -0.0175, -0.031], long: [0.0365, 0.0375, 0.031], thick: 0.0162, rest: [0.02, 0.2, 0.22, 0.1, 0.1] },
  { at: [-0.036, -0.0065, -0.0965], long: [0.0475, 0.0295, 0.0262], thick: 0.0149, yaw: 0.06, roll: 0.04, rest: [0.3, 0.42, 0.28, 0.12, 0] },
  { at: [-0.007, -0.0025, -0.1015], long: [0.0505, 0.0325, 0.0272], thick: 0.0153, yaw: -0.01, roll: 0, rest: [0.32, 0.46, 0.28, 0.03, 0] },
  { at: [0.0215, -0.005, -0.0955], long: [0.047, 0.031, 0.0262], thick: 0.0145, yaw: -0.09, roll: -0.08, rest: [0.36, 0.48, 0.28, -0.07, 0] },
  { at: [0.0465, -0.0125, -0.084], long: [0.037, 0.024, 0.0235], thick: 0.0129, yaw: -0.18, roll: -0.18, rest: [0.4, 0.46, 0.28, -0.18, 0] },
];
/** The way the three parts of the thumb face when it is straight. */
const THUMB = [
  [[-0.521, -0.466, -0.715], [-0.85, 0.208, 0.483]],
  [[-0.65, -0.278, -0.707], [-0.745, 0.417, 0.52]],
  [[-0.739, -0.35, -0.576], [-0.671, 0.305, 0.676]],
].map(([along, up]) => {
  const back = V(...along).normalize().negate(), side = V(...up).cross(back).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, back.clone().cross(side), back));
});

/** The way each part of a digit faces when straight, seen from the part before it. The first is seen from the hand. */
export const STRAIGHT = BUILD.map(({ yaw = 0, roll = 0 }, d) => d ? [turned(0, yaw, roll), turned(0, 0, 0), turned(0, 0, 0)]
  : [THUMB[0], THUMB[0].clone().invert().multiply(THUMB[1]), THUMB[1].clone().invert().multiply(THUMB[2])]);

/** Where the parts of a digit are for a bend: three curls, spread and twist, as `bend` in src/render/hand.ts reads them. */
export function posed(d, [a, b, c, spread, twist]) {
  const { at, long } = BUILD[d], p = V(...at), q = new THREE.Quaternion(), out = [];
  [a, b, c].forEach((curl, i) => {
    q.multiply(STRAIGHT[d][i]).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-curl, i ? 0 : spread, i ? 0 : twist, 'YXZ')));
    out.push({ p: p.clone(), q: q.clone(), long: long[i] });
    p.addScaledVector(V(0, 0, -1).applyQuaternion(q), long[i]);
  });
  return out;
}

/** A shape made in the space of a bone. */
export function within({ p, q }, shape) {
  const e = new THREE.Matrix4().makeRotationFromQuaternion(q).elements;
  return (x, y, z) => {
    x -= p.x; y -= p.y; z -= p.z;
    return shape(e[0] * x + e[1] * y + e[2] * z, e[4] * x + e[5] * y + e[6] * z, e[8] * x + e[9] * y + e[10] * z);
  };
}

/** How deep a claw is against its width. */
export const FLAT = 0.8;

/** The line of a claw in the space of the last part of its digit, as [x, y, z, half its width], from inside the flesh to the point. */
export const clawLine = (d) => {
  const r = BUILD[d].thick, l = BUILD[d].long[2], w = d ? 1 : 1.04;
  return [[0.08, -0.02, 0.42], [0.4, 0.18, 0.6], [0.58, 0.4, 0.66], [0.64, 0.64, 0.63], [0.55, 0.88, 0.53], [0.34, 1.1, 0.39], [0.04, 1.3, 0.22], [-0.27, 1.47, 0.02]]
    .map(([y, z, wide]) => [0, y * r, -z * l, wide * r * w]);
};

/** The flesh of one digit in a pose. Far away it only tells roughly how far. */
export function digit(d, frames) {
  const r = BUILD[d].thick, [l1, l2, l3] = BUILD[d].long, thumb = d === 0;
  const first = thumb
    ? blend(0.008, bar([0, 0, 0.002], [0, 0, -l1], 1.1 * r, 0.98 * r), ball([0, 0.07 * r, -l1], [1.09 * r, 1.04 * r, 1.12 * r]))
    : blend(0.008, bar([0, 0, 0], [0, 0, -l1], 1.02 * r, 0.97 * r), ball([0, -0.3 * r, -0.6 * l1], [1.0 * r, 0.82 * r, 0.46 * l1]));
  const second = blend(0.006,
    ball([0, 0.03 * r, 0.02 * r], [1.03 * r, 0.985 * r, 1.0 * r]),
    bar([0, 0, 0], [0, 0, -l2], (thumb ? 0.98 : 0.96) * r, (thumb ? 0.95 : 0.93) * r),
    ball([0, -0.22 * r, -0.52 * l2], [0.965 * r, 0.8 * r, 0.46 * l2]));
  const last = blend(0.006,
    ball([0, 0.02 * r, 0], [(thumb ? 1.03 : 0.985) * r, (thumb ? 0.97 : 0.94) * r, 0.92 * r]),
    bar([0, 0, 0], [0, 0, -0.52 * l3], 0.94 * r, 0.9 * r),
    ball([0, -0.13 * r, -0.55 * l3], [(thumb ? 1.04 : 0.985) * r, 0.86 * r, 0.46 * l3]));
  // The flesh rises in a fold around the root of the claw, and thins out where it ends.
  const root = clawLine(d), flat = root.slice(0, 6).map(([x, y, z, w]) => [x * FLAT, y, z + 0.0006, w * FLAT]), horn = path(flat, 0.003), end = 0.36 * l3;
  const lip = (x, y, z) => {
    const past = (-z - end + Math.max(0, y) * 0.1 - 0.12 * Math.abs(x)) / 0.0042, t = Math.min(1, Math.max(0, past + 1));
    return horn(x * FLAT, y, z) - 0.0015 * (1 - t * t) + 0.0005 * t * t + Math.max(0, past) * 0.004;
  };
  const tip = blend(0.003, last, lip);
  const parts = [within(frames[0], first), within(frames[1], second), within(frames[2], tip)];
  const line = frames.map(({ p }) => p).concat(frames[2].p.clone().addScaledVector(V(0, 0, -1).applyQuaternion(frames[2].q), l3 * 0.6));
  const near = [0, 1, 2].map((i) => bar(line[i].toArray(), line[i + 1].toArray(), 1.5 * r));
  return (x, y, z) => {
    const far = Math.min(near[0](x, y, z), near[1](x, y, z), near[2](x, y, z));
    return far > 0.012 ? far : melt(melt(parts[0](x, y, z), parts[1](x, y, z), 0.006), parts[2](x, y, z), 0.005);
  };
}

/** A claw: a horn that hooks down from the top of its digit. */
export const claw = (d, frame) => {
  const horn = path(clawLine(d).map(([x, y, z, w]) => [x * FLAT, y, z, w * FLAT]), 0.003);
  return within(frame, (x, y, z) => horn(x * FLAT, y, z));
};

/** The palm, the back of the hand and the wrist. */
export function palm() {
  const [, ...fingers] = BUILD, k = fingers.map(({ at }) => at);
  const bones = blend(0.012,
    bar([-0.019, 0.001, -0.01], k[0], 0.0185, 0.0152),
    bar([-0.005, 0.003, -0.01], k[1], 0.0188, 0.0156),
    bar([0.01, 0.002, -0.01], k[2], 0.0185, 0.0147),
    bar([0.024, -0.003, -0.01], k[3], 0.0175, 0.0133));
  const heel = blend(0.014,
    ball([0, -0.006, -0.01], [0.043, 0.028, 0.028]),
    ball([0.029, -0.0145, -0.038], [0.0178, 0.0162, 0.04], [0, -0.14, 0]));
  const thenar = blend(0.012,
    bar([-0.024, -0.016, -0.012], [-0.0425, -0.0275, -0.052], 0.0182, 0.018),
    ball([-0.0235, -0.021, -0.041], [0.02, 0.0165, 0.031], [0.12, 0.32, 0]));
  const pads = path([[-0.0365, -0.016, -0.108, 0.0121], [-0.007, -0.0135, -0.1135, 0.0125], [0.0215, -0.0155, -0.107, 0.0119], [0.0465, -0.021, -0.094, 0.0104]], 0.007);
  // Skin stretched between the thumb and the index finger.
  const web = path([[-0.042, -0.0225, -0.053, 0.012], [-0.039, -0.0135, -0.073, 0.0096], [-0.0365, -0.0095, -0.088, 0.012]], 0.007);
  // The wrist is as thick as the heel of the hand and widens into the forearm.
  const front = ball([0, -0.004, -0.004], [0.0455, 0.0275, 0.04]);
  const wrist = (x, y, z) => {
    const t = Math.min(1, Math.max(0, (z + 0.004) / 0.075)), a = 0.0455 + 0.008 * t * t, b = 0.0275 + 0.007 * t * t;
    return z < -0.004 ? front(x, y, z) : (Math.hypot(x / a, (y + 0.004) / b) - 1) * b;
  };
  // The muscle that shows between the thumb and the index finger.
  const between = ball([-0.0325, -0.0015, -0.066], [0.0125, 0.0118, 0.027], [0.06, 0.16, 0]);
  const flesh = blend(0.011, bones, heel, thenar, web, pads, wrist, between);
  // Sinews rise from the back of the hand and run up onto the knuckles, which stand out as domes with dips between them.
  const sinews = k.map(([x, y, z], i) => path([[x * 0.44, 0.0138 - Math.abs(x) * 0.05, -0.03, 0.0042], [x * 0.72, y + 0.0128 + [0.0008, 0.0014, 0.0012, 0.0004][i], z * 0.6, 0.0048], [x * 0.97, y + 0.0138, z + 0.007, 0.0056]], 0.004));
  const knuckles = k.map(([x, y, z], i) => ball([x, y + 0.0052, z + 0.0012], [0.0142, 0.0146, 0.0162].map((r) => r * [1, 1.03, 0.97, 0.88][i])));
  return blend(0.005, blend(0.0065, flesh, ...knuckles), ...sinews);
}

/** The hand in a pose: the shape of all of it, and the parts it is made of. */
export function hand(rests = BUILD.map(({ rest }) => rest)) {
  const frames = BUILD.map((_, d) => posed(d, rests[d]));
  const middle = palm(), digits = BUILD.map((_, d) => digit(d, frames[d]));
  const claws = BUILD.map((_, d) => claw(d, frames[d][2]));
  /** The palm with one digit only. Digits melt into the palm, never into each other. */
  const joined = digits.map((shape) => (x, y, z) => melt(middle(x, y, z), shape(x, y, z), 0.007));
  const all = (x, y, z) => {
    const m = middle(x, y, z);
    let d = Infinity;
    for (const shape of digits) d = Math.min(d, melt(m, shape(x, y, z), 0.007));
    return d;
  };
  return { frames, palm: middle, digits, joined, claws, all };
}

// The boar Tusk turns into, measured on his reference sheet: about 1.1 m tall and 1.5 m long, small enough for the low tunnels.
// He wears the same stone, strap, belt and ember. He faces -z with his feet at y = 0, so his right side is +x.
import * as THREE from 'three';
import { ball, bar, blend, gradient, mesh as clay, pair, path, press } from './clay.mjs';
import { clip, join, normals } from './mesh.mjs';
import { refine, simplify } from './simplify.mjs';
import { badge, beltAt, cling, COLOURS, cone, ear, emberSetting, eye, goldRing, hex, hollows, mix, noise, paint, random, reach, scatter, shade, solid, strapAt, strapOf, stud, tufts, tusk, V, wrapped } from './tusk-parts.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const { DEEP, PINK, MANE, IVORY, SLATE } = COLOURS;
const FUR = hex(0x7a5c47), DARK = hex(0x4a362a), HAIR = hex(0x19130f), TIP = hex(0x3d2f26);
const bump = (x, width) => Math.exp(-((x / width) ** 2));

/** Every bone with the one it hangs from, and where it starts and ends. */
const LINKS = [
  ['body', null, [0, 0.55, 0.12], [0, 0.55, 0.5]],
  // His back bends in two places: behind the shoulders and before the hips.
  ['chest', 'body', [0, 0.6, 0.06], [0, 0.6, -0.28]],
  ['rump', 'body', [0, 0.6, 0.2], [0, 0.58, 0.6]],
  ['belly', 'body', [0, 0.42, 0.17], [0, 0.26, 0.17]],
  ['head', 'chest', [0, 0.62, -0.28], [0, 0.42, -0.8]],
  ...[['r', 1], ['l', -1]].flatMap(([s, side]) => [
    [`f${s}_upper`, 'chest', [side * 0.2, 0.52, -0.12], [side * 0.205, 0.26, -0.145]],
    [`f${s}_lower`, `f${s}_upper`, [side * 0.205, 0.26, -0.145], [side * 0.208, 0.09, -0.15]],
    [`f${s}_hoof`, `f${s}_lower`, [side * 0.208, 0.09, -0.15], [side * 0.208, 0, -0.17]],
    [`b${s}_upper`, 'rump', [side * 0.18, 0.54, 0.42], [side * 0.19, 0.24, 0.585]],
    [`b${s}_lower`, `b${s}_upper`, [side * 0.19, 0.24, 0.585], [side * 0.2, 0.09, 0.545]],
    [`b${s}_hoof`, `b${s}_lower`, [side * 0.2, 0.09, 0.545], [side * 0.2, 0, 0.525]],
    [`ear_${s}`, 'head', [side * 0.145, 0.745, -0.39], [side * 0.31, 0.985, -0.34]],
  ]),
  ['tail', 'rump', [0, 0.66, 0.65], [0.005, 0.55, 0.745]],
  ['tail_tip', 'tail', [0.005, 0.55, 0.745], [0.03, 0.35, 0.77]],
  // The tips of his mane hang from these, one after another from his brow to his back.
  ['mane_1', 'head', [0, 0.85, -0.46], [0, 1, -0.4]],
  ['mane_2', 'chest', [0, 0.98, -0.12], [0, 1.12, -0.02]],
  ['mane_3', 'body', [0, 0.9, 0.25], [0, 1, 0.34]],
];
const number = (name) => LINKS.findIndex(([n]) => n === name);
const BONES = LINKS.map(([name, parent, ...ends]) => [name, parent ? number(parent) : -1, ...ends]);
const only = (name) => new Map([[number(name), 1]]);

/** Which bones move a point on his hide. */
function follow({ x, y, z }) {
  const w = new Map();
  let left = 1;
  const take = (name, share) => {
    if (share <= 0) return;
    w.set(number(name), (w.get(number(name)) ?? 0) + left * share);
    left *= 1 - share;
  };
  take('head', 1 - smoothstep(z, -0.48, -0.28));
  const back = z > 0.16, middle = back ? 0.5 : -0.14, out = smoothstep(Math.abs(x), 0.03, 0.12);
  const near = (1 - smoothstep(Math.abs(z - middle), 0.14, 0.24)) * out;
  const name = (back ? 'b' : 'f') + (x > 0 ? 'r' : 'l'), leg = near * smoothstep(0.52 - y, 0, back ? 0.24 : 0.2);
  // Above the joint, shoulders and thighs slide a little under the hide as a leg swings.
  const muscle = (1 - smoothstep(Math.abs(z - middle), 0.08, 0.22)) * smoothstep(Math.abs(x), 0.1, 0.2) * smoothstep(0.8 - y, 0, 0.26) * (back ? 0.3 : 0.2);
  const share = Math.max(leg, muscle), low = smoothstep((back ? 0.29 : 0.31) - y, 0, 0.1), hoof = smoothstep(0.125 - y, 0, 0.05);
  if (share > 0) {
    w.set(number(`${name}_upper`), left * share * (1 - low));
    w.set(number(`${name}_lower`), left * share * low * (1 - hoof));
    w.set(number(`${name}_hoof`), left * share * low * hoof);
    left *= 1 - share;
  }
  take('belly', 0.8 * smoothstep(0.46 - y, 0, 0.16) * (1 - smoothstep(Math.abs(z - 0.16), 0.1, 0.27)));
  const front = 1 - smoothstep(z, -0.12, 0.2), rear = smoothstep(z, 0.1, 0.42);
  w.set(number('chest'), left * front);
  w.set(number('rump'), left * rear);
  w.set(number('body'), left * Math.max(0, 1 - front - rear));
  for (const [bone, much] of w) if (much < 0.004) w.delete(bone);
  return w;
}

/** Which bones pull at the tip of a tuft of his mane. */
function sway({ z }) {
  const first = 1 - smoothstep(z, -0.44, -0.24), last = smoothstep(z, -0.02, 0.2);
  return new Map([[number('mane_1'), first], [number('mane_2'), 1 - first - last], [number('mane_3'), last]].filter(([, much]) => much > 0));
}

// ---- Shape ----
const nose = blend(0.018, ball([0, 0.404, -0.768], [0.086, 0.072, 0.034], [-0.5, 0, 0]), ball([0, 0.372, -0.752], [0.092, 0.042, 0.035], [-0.5, 0, 0]));
const nostril = pair(ball([0.036, 0.396, -0.803], [0.0175, 0.03, 0.04], [-0.5, 0, 0.28]));
const mouth = pair(path([[0, 0.318, -0.742, 0.006], [0.056, 0.324, -0.718, 0.0055], [0.108, 0.352, -0.64, 0.005], [0.138, 0.362, -0.565, 0.004]]));
const leg = pair(blend(0.05,
  path([[0.19, 0.5, -0.13, 0.15], [0.205, 0.34, -0.13, 0.108], [0.21, 0.2, -0.15, 0.08], [0.21, 0.09, -0.15, 0.068]], 0.04),
  // Behind, his thigh is broad and his heel stands out.
  path([[0.17, 0.47, 0.44, 0.17], [0.185, 0.33, 0.52, 0.112], [0.19, 0.245, 0.592, 0.066], [0.19, 0.09, 0.545, 0.062]], 0.04)), 0.02);
const trunk = blend(0.07,
  ball([0, 0.65, -0.1], [0.302, 0.325, 0.29]), ball([0, 0.57, 0.2], [0.285, 0.325, 0.36]), ball([0, 0.54, 0.43], [0.255, 0.275, 0.235]),
  ball([0, 0.615, -0.33], [0.215, 0.305, 0.2]), ball([0, 0.615, -0.46], [0.142, 0.195, 0.15]), pair(ball([0.118, 0.475, -0.46], [0.072, 0.125, 0.12])),
  // His forehead runs straight down to a narrow snout.
  bar([0, 0.565, -0.54], [0, 0.42, -0.705], 0.112, 0.078), bar([0, 0.42, -0.5], [0, 0.35, -0.66], 0.112, 0.06), leg);
/** His head before his eyes, mouth and wrinkles are cut into it. */
const face = blend(0.008,
  blend(0.02,
    press(0.02, trunk, pair(ball([0.1, 0.63, -0.6], [0.04, 0.021, 0.04], [0, 0.45, 0.2]))),
    // Heavy brows that come down to the bridge of his snout.
    pair(path([[0.024, 0.632, -0.612, 0.022], [0.064, 0.661, -0.598, 0.028], [0.12, 0.694, -0.535, 0.023]]), 0.024),
    pair(bar([0.066, 0.43, -0.725], [0.12, 0.425, -0.6], 0.028, 0.038)), nose),
  // Lids above and below his eyes, and the bags under them.
  pair(path([[0.07, 0.6215, -0.605, 0.0075], [0.099, 0.6155, -0.592, 0.0095], [0.128, 0.627, -0.562, 0.0075]])),
  pair(path([[0.072, 0.602, -0.61, 0.006], [0.106, 0.595, -0.59, 0.009], [0.14, 0.61, -0.55, 0.006]])));
/** Where a line straight ahead from a place on his face comes out of it. */
const ahead = (x, y) => { let z = -0.9; while (face(x, y, z) > 0) z += 0.0005; return z; };
const EYE = [0.099, 0.634], LOOKS = [0.36, -0.08, -1];
const slit = pair(ball([EYE[0], EYE[1] - 0.001, ahead(...EYE)], [0.0215, 0.0092, 0.05], [0, 0.35, 0.22]));
const shape = press(0.006, face, nostril, mouth, slit);
/** Wrinkles over his snout, between his brows and under his eyes. They are only painted. */
const lines = blend(0.001, ...[0, 1, 2, 3].map((i) => pair(path([[0, 0.505 + i * 0.03, -0.735 + i * 0.031, 0.002], [0.05, 0.494 + i * 0.03, -0.715 + i * 0.031, 0.001]]))),
  pair(path([[0.02, 0.68, -0.6, 0.002], [0.016, 0.63, -0.64, 0.002]])), pair(path([[0.07, 0.585, -0.62, 0.002], [0.11, 0.572, -0.6, 0.002], [0.145, 0.585, -0.55, 0.001]])), pair(path([[0.062, 0.49, -0.71, 0.002], [0.115, 0.468, -0.655, 0.003], [0.15, 0.415, -0.59, 0.001]])));

/** An old scar over the bridge of his snout, down to the tusk that broke. */
const SCAR = [[-0.056, 0.594], [-0.024, 0.606], [0.01, 0.602], [0.042, 0.586], [0.072, 0.56], [0.098, 0.526], [0.116, 0.488]].map(([x, y]) => {
  let z = -0.9;
  while (shape(x, y, z) > 0) z += 0.001;
  return [x, y, z, 0.0025];
});
const scar = path(SCAR);

/** The mane along his back: where its middle lies under the hair, and how far it reaches to each side and up. */
const RIDGE = [[0.768, -0.522, 0.075, 0.022], [0.832, -0.445, 0.142, 0.046], [0.9, -0.34, 0.158, 0.068], [0.94, -0.2, 0.15, 0.066], [0.95, -0.05, 0.132, 0.058], [0.93, 0.1, 0.11, 0.045], [0.885, 0.24, 0.092, 0.035], [0.822, 0.38, 0.066, 0.026], [0.765, 0.48, 0.036, 0.016]];
const bulk = blend(0.03, ...RIDGE.map(([y, z, wide, tall], i) => {
  const [a, b] = [RIDGE[Math.max(0, i - 1)], RIDGE[Math.min(RIDGE.length - 1, i + 1)]];
  return ball([0, y, z], [wide, tall, 0.11], [Math.atan2(a[0] - b[0], b[1] - a[1]), 0, 0]);
}));

export function buildBoar() {
  const horn = [], fur = [], gold = [], X = V(1, 0, 0);
  // ---- Hide ----
  const solidShape = (x, y, z) => Math.max(shape(x, y, z), 0.05 - y);
  const onFace = ({ z, y }) => z < -0.5 && y > 0.28 && y < 0.76;
  let hide = refine(clay(solidShape, [-0.42, 0.02, -0.88], [0.42, 1.06, 0.76], 0.0148), onFace);
  hide = refine(hide, (p) => scar(p.x, p.y, p.z) < 0.01 || slit(p.x, p.y, p.z) < 0.014 || lines(p.x, p.y, p.z) < 0.006);
  for (const v of hide.verts) {
    // The new points lie on straight sides, so they are drawn onto the curve.
    if (onFace(v.p)) for (let k = 0; k < 3; k++) v.p.addScaledVector(gradient(solidShape, v.p).normalize(), -solidShape(v.p.x, v.p.y, v.p.z) * 0.9);
    v.w = follow(v.p);
  }
  normals(hide);
  const hollow = hollows(hide), near = (s, p, far) => 1 - smoothstep(s(p.x, p.y, p.z), 0, far), socket = pair(ball([EYE[0], EYE[1], -0.59], [0.036, 0.022, 0.04])), brow = pair(path([[0.028, 0.658, -0.63, 0.008], [0.07, 0.69, -0.605, 0.011], [0.124, 0.717, -0.535, 0.009]]));
  paint(hide, (p, v, i) => {
    const streaks = noise(V(p.x, p.y, p.z * 0.35), 42);
    let c = shade(FUR, DARK, 0.5 * streaks + 0.35 * noise(p, 9) + clamp(hollow[i] * 14, 0, 0.6) - 0.15);
    // Lighter on his forehead and flanks, darker towards his feet, on his cheeks and under him.
    c = mix(c, DARK, 0.75 * (1 - smoothstep(p.y, 0.08, 0.3)) + 0.45 * (1 - smoothstep(p.y, 0.3, 0.5)) * smoothstep(p.z, -0.6, -0.4) * (1 - smoothstep(p.z, -0.4, -0.2)));
    c = mix(c, HAIR, 0.85 * (1 - smoothstep(bulk(p.x, p.y, p.z), 0, 0.02)));
    c = mix(c, PINK, 0.95 * near(nose, p, 0.01));
    c = mix(c, hex(0x1c0f0d), Math.max(near(nostril, p, 0.006), near(mouth, p, 0.004)));
    c = mix(c, DEEP, 0.7 * near(socket, p, 0.012));
    c = mix(c, DEEP, 0.65 * near(lines, p, 0.008));
    c = mix(c, MANE, 0.75 * near(brow, p, 0.012));
    c = mix(c, DEEP, 0.5 * near(scar, p, 0.012));
    return mix(c, hex(0xb9745a), near(scar, p, 0.0045));
  });
  const skin = simplify(hide, 0.0022, ({ y, z }) => (z < -0.5 && y < 0.76 ? 3 : bulk(0, y, z) < 0 ? 0.6 : 1));

  // ---- Mane ----
  const outside = ({ x, y, z }) => (shape(x, y, z) > -0.004 ? 1 : 0);
  const shell = clay(bulk, [-0.2, 0.62, -0.7], [0.2, 1.1, 0.74], 0.016);
  for (const v of shell.verts) v.w = follow(v.p);
  const under = simplify(shell, 0.003);
  fur.push(paint(under, (p) => shade(HAIR, TIP, 0.35 * noise(V(p.x, p.y, p.z * 0.3), 40))));
  // Locks lie over each other like feathers. They rise from his forehead, stand tallest over his shoulders and run out along his back.
  fur.push(tufts(scatter(shell, 470, outside, 0.0175).filter(({ n }) => n.y > -0.25).map((v) => {
    const { x, z } = v.p, middle = bump(x, 0.05), tall = lerp(0.62, 1, smoothstep(z, -0.56, -0.32)) * lerp(1, 0.42, smoothstep(z, 0, 0.52));
    return { ...v, size: tall * lerp(0.62, 1.1, middle), sway: sway(v.p), way: v.n.clone().multiplyScalar(lerp(0.5, 0.75, middle)).add(V(-x * 1.1, lerp(0.62, 0.1, smoothstep(z, -0.3, 0.3)), lerp(0.45, 1, smoothstep(z, -0.55, -0.1)))) };
  }), { length: 0.165, width: 0.028, root: HAIR, tip: TIP, bend: 0.2, rings: [[0, 0.8], [0.4, 1]] }));

  // Where his forehead ends they stand close together, so no edge shows.
  fur.push(tufts(scatter(shell, 130, (p) => (p.z < -0.4 ? outside(p) : 0), 0.0125).filter(({ n }) => n.z < 0.3).map((v) => ({ ...v, size: lerp(0.8, 1.15, bump(v.p.x, 0.06)) * lerp(0.7, 1, smoothstep(v.p.z, -0.58, -0.48)), sway: sway(v.p), way: v.n.clone().multiplyScalar(0.4).add(V(-v.p.x * 1.2, 0.8, 0.5)) })), { length: 0.085, width: 0.017, root: HAIR, tip: TIP, bend: 0.12, fine: true }));

  // ---- Coat ----
  // Bristles on his cheeks and jaw, and short ones along his outline: under him, and down the back of his legs.
  const jowl = ({ x, y, z }) => (z < -0.27 && z > -0.56 && y < 0.66 && y > 0.24 && (Math.abs(x) > 0.12 || y < 0.36) ? 1 : 0);
  const lying = (v, out) => V(0, -0.55, 0.8).addScaledVector(v.n, out - V(0, -0.55, 0.8).dot(v.n));
  fur.push(tufts(scatter(hide, 330, jowl, 0.0165).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.42).add(V(0, -0.75, 0.7)) })), { length: 0.066, width: 0.0112, root: DARK, tip: mix(FUR, DARK, 0.35), fine: true }));
  const coat = ({ y, z }) => (z < -0.28 || y < 0.1 || y > 0.4 ? 0 : 1 - smoothstep(y, 0.3, 0.4));
  fur.push(tufts(scatter(hide, 620, coat, 0.0205).map((v) => ({ ...v, way: lying(v, 0.26) })), { length: 0.05, width: 0.0098, root: mix(FUR, DARK, 0.65), tip: mix(FUR, DARK, 0.3), bend: 0.12, fine: true }));

  // ---- Hooves and tail ----
  for (const [name, side, z] of [['fr', 1, -0.15], ['fl', -1, -0.15], ['br', 1, 0.545], ['bl', -1, 0.545]]) {
    // Two broad toes, and two small ones behind that don't reach the ground.
    const hoof = blend(0.004, ...[-1, 1].map((s) => blend(0.018, ball([s * 0.038, 0.03, -0.038], [0.036, 0.034, 0.062], [0, s * 0.12, 0]), ball([s * 0.034, 0.06, 0.002], [0.04, 0.034, 0.05]))), ...[-1, 1].map((s) => ball([s * 0.034, 0.05, 0.062], [0.014, 0.024, 0.014])));
    const m = simplify(clay((x, y, zz) => Math.max(hoof(x, y, zz), 0.002 - y), [-0.1, -0.03, -0.13], [0.1, 0.12, 0.1], 0.011), 0.001);
    paint(m, (p) => shade(hex(0x2b2523), hex(0x5a4c44), 0.6 * noise(p, 40) * smoothstep(p.y, 0, 0.04)));
    for (const v of m.verts) { v.p.add(V(side * 0.208, 0, z)); v.w = only(`${name}_hoof`); }
    horn.push(m);
    const cuff = Array.from({ length: 34 }, (_, i) => { const a = (i / 34) * Math.PI * 2, n = V(Math.sin(a), 0, Math.cos(a)); return { p: V(side * 0.208, 0.078 + random() * 0.05, z).addScaledVector(n, 0.058), n, way: n.clone().multiplyScalar(0.42).add(V(0, -1, 0)), w: only(`${name}_hoof`) }; });
    fur.push(tufts(cuff, { length: 0.055, width: 0.012, root: DARK, tip: mix(FUR, DARK, 0.3), fine: true }));
  }
  const tail = cone([V(0, 0.65, 0.54), V(0, 0.655, 0.62), V(0, 0.625, 0.7), V(0.01, 0.53, 0.755), V(0.03, 0.43, 0.77)], [0.05, 0.036, 0.025, 0.017, 0.013], FUR, DARK);
  const tip = (y) => { const low = smoothstep(0.6 - y, 0, 0.1); return new Map([[number('tail'), 1 - low], [number('tail_tip'), low]]); };
  for (const v of tail.verts) v.w = tip(v.p.y);
  // A brush of long hair at its end, which comes to a point.
  fur.push(tufts(Array.from({ length: 34 }, (_, i) => { const a = i * 2.4, n = V(Math.cos(a), 0.2, Math.sin(a)).normalize(), far = i / 34; return { p: V(lerp(0.012, 0.03, far), lerp(0.52, 0.43, far), lerp(0.757, 0.77, far)).addScaledVector(n, 0.01), n, size: lerp(0.7, 1.1, far), way: n.clone().multiplyScalar(0.3 - 0.18 * far).add(V(0.12, -1, 0.1)), w: only('tail_tip') }; }), { length: 0.15, width: 0.015, root: HAIR, tip: TIP, bend: 0.1 }));

  // ---- Face ----
  const headOnly = (m) => { for (const v of m.verts) v.w = only('head'); return m; };
  const ears = [1, -1].map((side) => {
    const m = ear({ base: V(0.128, 0.745, -0.4), tip: V(0.345, 1.0, -0.335), front: V(0.42, -0.2, -0.88), width: 0.096, cup: 0.6, taper: 0.7, side, outside: FUR, inside: hex(0x634737), edge: DARK });
    for (const v of m.verts) v.w = only(side > 0 ? 'ear_r' : 'ear_l');
    return m;
  });
  const eyes = headOnly(join(...[1, -1].map((side) => eye(V(side * EYE[0], EYE[1], ahead(...EYE)).addScaledVector(V(side * -LOOKS[0], -LOOKS[1], -LOOKS[2]).normalize(), 0.0255), 0.0245, V(side * LOOKS[0], LOOKS[1], LOOKS[2]), hex(0x6e3410), hex(0xc8741f), hex(0x6a5042), 0.6))));
  fur.push(headOnly(tufts(scatter(hide, 90, (p) => (Math.abs(p.x) > 0.022 && near(brow, p, 0.004) ? 1 : 0), 0.009).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.25).add(V(Math.sign(v.p.x) * 0.9, 0.35, 0.35)) })), { length: 0.034, width: 0.0072, root: MANE, tip: hex(0x4a352b), fine: true })));
  // As on Tusk himself, the long tusk is on his left and the one on his right broke off.
  horn.push(headOnly(tusk([[-0.112, 0.352, -0.66], [-0.163, 0.394, -0.706], [-0.192, 0.474, -0.752], [-0.19, 0.566, -0.782], [-0.163, 0.65, -0.788]], [0.033, 0.036, 0.03, 0.018, 0.001], IVORY, hex(0x8a6238))));
  horn.push(headOnly(tusk([[0.112, 0.355, -0.65], [0.158, 0.396, -0.685], [0.182, 0.45, -0.703], [0.189, 0.492, -0.705]], [0.032, 0.0365, 0.034, 0.026], IVORY, hex(0x7c5a35), true)));
  for (const side of [1, -1]) horn.push(headOnly(tusk([[side * 0.082, 0.356, -0.722], [side * 0.098, 0.4, -0.752], [side * 0.1, 0.438, -0.762]], [0.0165, 0.0145, 0.001], IVORY, hex(0x8a6238))));
  const hoop = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, n = V(Math.cos(a) * 0.7, Math.sin(a), Math.cos(a) * -0.7); return { p: V(-0.222, 0.742, -0.402).addScaledVector(n, 0.036), n }; });
  const earring = goldRing(hoop, 0.015, 0.0085);
  for (const v of earring.verts) v.w = only('ear_l');
  gold.push(earring);

  // ---- What he wears ----
  // Straps pass between his front legs, and not round them.
  const body = solid(clip(skin, ({ x, y }) => Math.max(y - 0.35, 0.1 - Math.abs(x)))), long = (rows) => rows.reduce((sum, row, i) => sum + row[2].p.distanceTo(rows[(i + 1) % rows.length][2].p), 0);
  const strapLine = wrapped(body, V(0, 0.6, -0.09), V(0, 0.87, 0.49), X, { half: 0.046, count: 60, rounds: 40, limit: 0.6, raise: 0.012 });
  const strap = cling(strapOf(strapLine, 0.012, strapAt(long(strapLine))), skin);
  /** A belt round him, painted like the one Tusk wears, from its own front round to the back. */
  const belt = (rows, closed = true) => cling(strapOf(rows, 0.012, (_, s, i) => beltAt(0.12 + 0.86 * Math.abs(1 - (i / rows.length) * 2), s), closed), skin);
  gold.push(belt(wrapped(body, V(0, 0.57, 0.085), V(0, 1, 0.06), X, { half: 0.032, count: 48, rounds: 40, limit: 0.6, raise: 0.016 })));
  // The breast band runs from the girth on each side through the buckles and across his chest.
  const sash = wrapped(body, V(0, 0.46, -0.13), V(0, 0.6, 0.8), X, { half: 0.027, count: 48, rounds: 40, limit: 0.6, raise: 0.015 });
  const start = sash.findIndex((row) => row[2].p.z > 0.1), open = [];
  for (let i = 0; i < sash.length; i++) { const row = sash[(i + start) % sash.length]; if (row[2].p.z < 0.1) open.push(row); else if (open.length) break; }
  gold.push(belt(open, false));
  const place = (m, at, facing, size = 1) => {
    const level = V(facing.x, 0, facing.z).normalize(), turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), level), lean = new THREE.Quaternion().setFromUnitVectors(level, facing);
    for (const v of m.verts) { v.p.multiplyScalar(size).applyQuaternion(turn).applyQuaternion(lean).add(at); v.n.applyQuaternion(turn).applyQuaternion(lean); }
    return m;
  };
  /** The point on his side at a height and distance along him, with the way it faces. */
  const flank = (side, y, z) => {
    const from = V(0, y, z), out = V(side, 0, 0), p = from.clone().addScaledVector(out, reach(body, from, out, 0.7) ?? 0.1);
    const n = hide.verts.reduce((a, b) => (a.p.distanceToSquared(p) < b.p.distanceToSquared(p) ? a : b)).n.clone().lerp(out, 0.4).normalize();
    return { p, n };
  };
  for (const side of [1, -1]) {
    const { p, n } = flank(side, 0.53, -0.07), end = open[side > 0 === open[0][2].p.x > 0 ? 0 : open.length - 1][2];
    for (const m of [place(badge(), p.addScaledVector(n, 0.024), n, 1.2), stud(end.p.clone().addScaledVector(end.n, 0.004), end.n, 0.018)]) {
      for (const v of m.verts) v.w = only('chest');
      gold.push(m);
    }
  }
  const { p: at, n: facing } = flank(-1, 0.695, -0.08);
  at.addScaledVector(facing, 0.026);
  const setting = place(emberSetting(), at.clone(), facing, 1.05);
  for (const v of setting.verts) v.w = only('chest');
  gold.push(setting);
  let since = 0;
  strapLine.forEach((row, i) => {
    since += i ? row[2].p.distanceTo(strapLine[i - 1][2].p) : 0;
    if (since < 0.11 || row[2].p.distanceTo(at) < 0.1) return;
    since = 0;
    const n = row[2].p.clone().sub(V(0, row[2].p.y * 0.4 + 0.36, row[2].p.z)).normalize();
    gold.push(cling(stud(row[2].p.clone().addScaledVector(n, 0.002), n, 0.0105), skin));
  });

  // ---- Shards of his collar ----
  /**
   * A crystal on the side of his neck. Its corners and the ridge that stands out in its middle are [height, z, how far it stands
   * out], in order round it, and lie on his hide. `neck` is how far it goes along with his head. Its cut edges are lighter, as on Tusk's collar.
   */
  const stone = { verts: [], faces: [] }, pale = hex(0xc6d4d8), dark = hex(0x5e7683);
  const crystal = (side, corners, ridge, neck) => {
    const on = ([y, z, out]) => { const { p, n } = flank(side, y, z); return p.addScaledVector(n, out); };
    const rim = corners.map(on), top = ridge.map(on), low = corners.map(([y, z, out]) => on([y, z, out - 0.045])), heart = [...rim, ...low].reduce((sum, p) => sum.add(p), V()).divideScalar(rim.length * 2);
    const facet = (list, tints) => {
      const t = list.map((p) => p.clone()), m = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).normalize();
      if (m.dot(t[0].clone().add(t[1]).add(t[2]).divideScalar(3).sub(heart)) < 0) { t.reverse(); tints = [...tints].reverse(); m.negate(); }
      const first = stone.verts.length;
      t.forEach((p, i) => stone.verts.push({ p, n: m, w: new Map([[number('chest'), 1 - neck], [number('head'), neck]]), c: tints[i] }));
      for (let k = 1; k + 1 < t.length; k++) stone.faces.push([first, first + k, first + k + 1]);
    };
    const tone = (p, by) => shade(SLATE, dark, clamp(by + 0.3 * noise(p, 14), 0, 1));
    rim.forEach((a, i) => {
      const b = rim[(i + 1) % rim.length], nearest = (p) => top.reduce((x, y) => (x.distanceTo(p) < y.distanceTo(p) ? x : y)), [m, k] = [nearest(a), nearest(b)], own = 0.55 * noise(a.clone().add(b), 6);
      // A narrow worn edge catches the light round each face.
      const [c, d] = [a.clone().lerp(m, 0.07), b.clone().lerp(k, 0.07)];
      facet([a, b, d, c], [pale, pale, pale, pale]);
      facet(m === k ? [c, d, m] : [c, d, k, m], (m === k ? [c, d, m] : [c, d, k, m]).map((p) => tone(p, own)));
      facet([a, b, low[(i + 1) % rim.length], low[i]], [tone(a, 0.5), tone(b, 0.5), dark, dark]);
    });
  };
  for (const side of [1, -1]) {
    // A tall one behind his ear that points back over his shoulder, one at the side of his neck, and one that hangs to his chest.
    crystal(side, [[0.99, -0.15, 0.03], [0.82, -0.17, 0.02], [0.65, -0.29, 0.03], [0.79, -0.37, 0.06], [0.905, -0.315, 0.05]], [[0.81, -0.268, 0.095]], 0.1);
    crystal(side, [[0.75, -0.26, 0.035], [0.61, -0.21, 0.025], [0.45, -0.295, 0.035], [0.62, -0.355, 0.055]], [[0.61, -0.285, 0.095]], 0.2);
    crystal(side, [[0.52, -0.315, 0.035], [0.39, -0.255, 0.03], [0.225, -0.345, 0.05], [0.4, -0.392, 0.055]], [[0.4, -0.325, 0.09]], 0.3);
  }

  return [
    { bones: BONES.map(([name, parent, position, end]) => ({ name, parent, position, end })), jewel: { at: at.toArray(), facing: facing.toArray() } },
    { flesh: join(skin, simplify(tail, 0.0008), ...ears), fur: join(...fur), cloth: strap, gold: join(...gold), stone, horn: join(...horn), eyes },
  ];
}

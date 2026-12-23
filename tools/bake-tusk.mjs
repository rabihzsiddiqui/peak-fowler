// Shapes Tusk and his boar, and writes src/assets/tusk/tusk.bin and boar.bin.
// His body starts from the MakeHuman base body (CC0, see bake-body.mjs for how to get it), made into a brute six heads
// tall. His head, his feet and the boar are sculpted here. Run: node tools/bake-tusk.mjs <folder>/anny/data/mpfb2
// Lengths are in metres. He faces -z with his feet at y = 0, so his right side is +x.
import * as THREE from 'three';
import { ball, bar, blend, mesh as clay, pair, path, press } from './clay.mjs';
import { buildBoar } from './sculpt-boar.mjs';
import { both, clip, join, normals, pick, readHuman, writeModel } from './mesh.mjs';
import { badge, band, cling, COLOURS, cone, ear, emberSetting, eye, goldRing, hex, hollows, leatherStrap, mix, noise, paint, random, reach, ring, scatter, shade, solid, stud, tufts, tusk, V } from './tusk-parts.mjs';

const SOURCE = process.argv[2];
if (!SOURCE) throw new Error('Pass the folder that holds the MakeHuman data');
const OUT = new URL('../src/assets/tusk/', import.meta.url);
const { smoothstep, lerp, clamp } = THREE.MathUtils;
const bump = (x, width) => Math.exp(-((x / width) ** 2));

const { SKIN, DEEP, PINK, MANE, HORN, IVORY, WRAP, GOLD, SLATE } = COLOURS;

// ---- Body ----
const human = readHuman(SOURCE, {
  'macrodetails/african-male-young': 0.4, 'macrodetails/caucasian-male-young': 0.6,
  'macrodetails/universal-male-young-maxmuscle-averageweight': 0.55, 'macrodetails/universal-male-young-maxmuscle-maxweight': 0.45,
  'torso/torso-muscle-pectoral-incr': 0.5, 'torso/torso-muscle-dorsi-incr': 0.4,
  ...both('arms', { 'upperarm-muscle-incr': 0.7, 'upperarm-shoulder-muscle-incr': 0.6, 'lowerarm-muscle-incr': 0.5 }),
  ...both('hands', { 'hand-fingers-diameter-incr': 1.8, 'hand-fingers-length-decr': 0.4 }),
});
const { points, groups, weights, NAMES } = human;
const lowest = Math.min(...[...new Set(groups.body.flat())].map((i) => points[i].y));
for (const p of points) p.y -= lowest;
const bones = human.skeleton();
const rest = Object.fromEntries(bones.map((b) => [b.name, { start: V(...b.position), end: V(...b.end) }]));

/** A smooth line through [height, value] pairs. */
const profile = (list) => (y) => {
  const i = clamp(list.findIndex(([at]) => at > y), 1, list.length - 1) || list.length - 1;
  const [a, b] = y >= list.at(-1)[0] ? [list.at(-1), list.at(-1)] : [list[i - 1], list[i]];
  return a === b ? a[1] : lerp(a[1], b[1], smoothstep(y, a[0], b[0]));
};
/** How the trunk is reshaped by height: how much wider and deeper, and how far forward its middle moves. */
const WIDE = profile([[0.8, 1.22], [1, 1.42], [1.15, 1.52], [1.3, 1.26], [1.45, 1.3], [1.6, 1.5]]);
const DEEP_BY = profile([[0.8, 1.3], [1, 1.6], [1.15, 1.75], [1.32, 1.72], [1.45, 1.5], [1.6, 1.3]]);
const AHEAD = profile([[0.8, 0], [1.1, -0.05], [1.35, -0.03], [1.6, -0.02]]);
const HEIGHT = profile([[1.3, 0], [1.44, -0.02], [1.54, -0.06]]);
const trunk = (p) => {
  const middle = -0.03;
  return V(p.x * WIDE(p.y), p.y + HEIGHT(p.y), middle + (p.z - middle) * DEEP_BY(p.y) + AHEAD(p.y) - 0.05 * bump(p.y - 1.17, 0.09) * bump(p.x, 0.12) * (p.z < 0 ? 1 : 0));
};
/** Where the ends of each limb move to, and how much thicker each part gets. */
const LIMBS = {};
for (const [s, side] of [['r', 1], ['l', -1]]) {
  const at = (x, y, z) => V(x * side, y, z);
  const from = (name) => rest[`${name}_${s}`].start;
  const way = (a, b, length) => from(b).clone().sub(from(a)).setLength(length);
  const shoulder = at(0.285, 1.4, -0.015), elbow = shoulder.clone().add(way('upperarm', 'lowerarm', 0.285)), wrist = elbow.clone().add(way('lowerarm', 'hand', 0.27));
  const hip = at(0.135, 0.93, -0.01), knee = at(0.19, 0.5, -0.035), ankle = at(0.235, 0.1, 0.005);
  LIMBS[`upperarm_${s}`] = { start: shoulder, end: elbow, old: [from('upperarm'), from('lowerarm')], thick: [1.35, 1.5] };
  LIMBS[`lowerarm_${s}`] = { start: elbow, end: wrist, old: [from('lowerarm'), from('hand')], thick: [1.5, 1.5] };
  LIMBS[`thigh_${s}`] = { start: hip, end: knee, old: [from('thigh'), from('calf')], thick: [1.25, 1.5] };
  LIMBS[`calf_${s}`] = { start: knee, end: ankle, old: [from('calf'), from('foot')], thick: [1.5, 1.45] };
  LIMBS[`hand_${s}`] = { start: wrist, scale: 1.42, old: [from('hand')] };
}
const move = (name, p) => {
  const s = name.slice(-1);
  const limb = LIMBS[name] ?? (/_(r|l)$/.test(name) && /thumb|index|middle|ring|pinky/.test(name) ? LIMBS[`hand_${s}`] : name.startsWith('foot') ? LIMBS[`calf_${s}`] : null);
  if (!limb) return trunk(p);
  if (limb.scale) return p.clone().sub(limb.old[0]).multiplyScalar(limb.scale).add(limb.start);
  const axis = limb.old[1].clone().sub(limb.old[0]), length = axis.length();
  axis.normalize();
  const t = p.clone().sub(limb.old[0]).dot(axis) / length;
  const off = p.clone().sub(limb.old[0]).addScaledVector(axis, -t * length).multiplyScalar(lerp(...limb.thick, clamp(t, 0, 1)));
  const goal = limb.end.clone().sub(limb.start);
  return off.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, goal.clone().normalize())).add(limb.start).addScaledVector(goal, t);
};
points.forEach((p, i) => {
  const moved = V();
  let total = 0;
  for (const [b, w] of weights[i]) { moved.addScaledVector(move(NAMES[b], p), w); total += w; }
  if (total) p.copy(moved.divideScalar(total));
});
for (const b of bones) {
  b.position = move(b.name, V(...b.position)).toArray();
  b.end = move(b.name, V(...b.end)).toArray();
}
const bone = (name) => { const b = bones.find((x) => x.name === name); return { index: bones.indexOf(b), start: V(...b.position), end: V(...b.end) }; };
Object.assign(bones[bone('head').index], { position: [0, 1.56, -0.05], end: [0, 1.8, -0.1] });
Object.assign(bones[bone('neck_01').index], { position: [0, 1.46, 0], end: [0, 1.56, -0.05] });
// The two halves of his collar lift out of the way of his arms.
for (const [s, side] of [['l', -1], ['r', 1]]) bones.push({ name: `mantle_${s}`, parent: bone('spine_03').index, position: [side * 0.15, 1.56, 0], end: [side * 0.45, 1.47, 0] });
for (const b of bones) for (const k of ['position', 'end']) b[k] = b[k].map((x) => +x.toFixed(5));
const only = (name, amount = 1) => new Map([[bone(name).index, amount]]);
const between = (a, b, t) => new Map([[bone(a).index, 1 - t], [bone(b).index, t]]);

// ---- Head ----
const NECK = blend(0.05, path([[0, 1.67, -0.03, 0.105], [0, 1.52, 0.01, 0.135], [0, 1.4, 0.03, 0.15]], 0.02), pair(bar([0.03, 1.5, 0.03], [0.24, 1.415, 0.01], 0.085, 0.06), 0.03));
const lowerLip = pair(path([[0, 1.581, -0.298, 0.012], [0.045, 1.58, -0.288, 0.013], [0.082, 1.583, -0.254, 0.013], [0.1, 1.589, -0.212, 0.009]]));
const upperLip = pair(path([[0, 1.602, -0.287, 0.01], [0.05, 1.604, -0.28, 0.011], [0.086, 1.606, -0.244, 0.011], [0.103, 1.599, -0.208, 0.007]]));
const disc = blend(0.012, ball([0, 1.631, -0.306], [0.056, 0.052, 0.024], [-0.28, 0, 0]), ball([0, 1.612, -0.302], [0.058, 0.034, 0.024], [-0.28, 0, 0]));
const face = blend(0.03,
  ball([0, 1.7, -0.1], [0.103, 0.108, 0.125]),
  pair(ball([0.066, 1.655, -0.155], [0.05, 0.058, 0.07])),
  bar([0, 1.66, -0.19], [0, 1.634, -0.285], 0.064, 0.048),
  ball([0, 1.565, -0.185], [0.106, 0.05, 0.1]),
  ball([0, 1.535, -0.195], [0.088, 0.04, 0.078]),
  pair(ball([0.078, 1.595, -0.13], [0.046, 0.075, 0.07])),
  NECK);
const head = press(0.004,
  blend(0.006,
    press(0.014,
      blend(0.016, face,
        pair(path([[0.014, 1.71, -0.236, 0.019], [0.045, 1.728, -0.232, 0.021], [0.085, 1.742, -0.186, 0.019]]), 0.02),
        bar([0, 1.712, -0.222], [0, 1.668, -0.286], 0.027, 0.022),
        pair(bar([0.03, 1.664, -0.262], [0.088, 1.628, -0.232], 0.014, 0.02))),
      pair(ball([0.055, 1.7, -0.245], [0.027, 0.011, 0.03], [0, 0, 0.16]))),
    disc, lowerLip, upperLip,
    pair(path([[0.033, 1.692, -0.226, 0.005], [0.055, 1.688, -0.224, 0.006], [0.079, 1.697, -0.205, 0.005]])),
    pair(path([[0.032, 1.7, -0.23, 0.005], [0.055, 1.711, -0.228, 0.007], [0.08, 1.711, -0.207, 0.006]]))),
  pair(ball([0.0225, 1.63, -0.335], [0.0125, 0.024, 0.028], [-0.28, 0, 0.18])),
  pair(path([[0, 1.5925, -0.306, 0.0035], [0.05, 1.5935, -0.301, 0.0035], [0.09, 1.596, -0.258, 0.0035], [0.107, 1.597, -0.21, 0.003]])),
  ...[1.688, 1.7, 1.676].map((y, i) => pair(path([[0, y, -0.292 + (y - 1.676) * 1.5, 0.0035], [0.025, y - 0.005 + i * 0.001, -0.283 + (y - 1.676) * 1.5, 0.002]]))),
  pair(path([[0.012, 1.745, -0.236, 0.004], [0.01, 1.722, -0.254, 0.004]])),
  pair(path([[0.062, 1.65, -0.27, 0.004], [0.098, 1.625, -0.232, 0.005], [0.112, 1.592, -0.2, 0.004]])),
  pair(path([[0, 1.772, -0.215, 0.003], [0.04, 1.768, -0.209, 0.003], [0.075, 1.775, -0.18, 0.002]])),
);
const headMesh = clip(clay(head, [-0.27, 1.34, -0.37], [0.27, 1.83, 0.19], 0.007), (p) => p.y - 1.365);
normals(headMesh);
for (const v of headMesh.verts) {
  v.w = v.p.y > 1.56 ? only('head') : between('spine_03', v.p.y > 1.5 ? 'head' : 'neck_01', smoothstep(v.p.y, 1.4, v.p.y > 1.5 ? 1.52 : 1.5));
}
paint(headMesh, (p, v) => {
  const near = (shape, reach) => 1 - smoothstep(shape(p.x, p.y, p.z), 0, reach);
  let c = shade(SKIN, DEEP, 0.35 * noise(p, 30) + 0.25 * noise(p, 90));
  c = mix(c, PINK, 0.85 * Math.max(near(disc, 0.006), near(lowerLip, 0.006), 0.7 * near(upperLip, 0.004)));
  c = mix(c, hex(0x2a1512), Math.max(near(pair(ball([0.0225, 1.63, -0.33], [0.011, 0.021, 0.03], [-0.28, 0, 0.18])), 0.003), near(pair(path([[0, 1.5925, -0.302, 0.003], [0.05, 1.5935, -0.296, 0.003], [0.09, 1.596, -0.253, 0.003]])), 0.003)));
  c = mix(c, DEEP, 0.7 * near(pair(ball([0.055, 1.706, -0.23], [0.03, 0.017, 0.02])), 0.012));
  // Stubble under the beard.
  c = mix(c, MANE, 0.75 * beard(p));
  // An old scar from his left cheek over the snout, with stitches.
  const scar = path([[0.03, 1.703, -0.25, 0.002], [0, 1.69, -0.268, 0.002], [-0.04, 1.665, -0.26, 0.002], [-0.075, 1.635, -0.245, 0.002]]);
  return mix(c, hex(0xd39a86), near(scar, 0.004 + 0.004 * (Math.sin(p.x * 900) > 0.5)));
});
/** How much beard grows at a point: along the jaw, up to the ears, and under the chin. */
function beard({ x, y, z }) {
  const a = Math.abs(x);
  // It starts further back the higher it grows, so the cheeks and mouth stay bare.
  const front = lerp(-0.235, -0.15, smoothstep(y, 1.55, 1.7));
  const jaw = smoothstep(a, 0.07, 0.088) * smoothstep(1.735 - y, 0, 0.05) * smoothstep(z, front - 0.01, front + 0.02) * (1 - smoothstep(z, -0.09, -0.05)) * smoothstep(y, 1.47, 1.5);
  const chin = smoothstep(1.56 - y, 0, 0.018) * (1 - smoothstep(z, -0.12, -0.08)) * smoothstep(y, 1.47, 1.5);
  return clamp(Math.max(jaw, chin), 0, 1);
}

// ---- Skin ----
const whole = pick({ verts: points.map((p, i) => ({ p, w: new Map(weights[i]) })) }, groups.body);
normals(whole);
const skin = clip(whole, (p) => Math.min(p.y > 1.38 && Math.abs(p.x) < 0.24 ? NECK(p.x, p.y, p.z) + 0.012 : 1, p.y - 0.17, 1.56 - p.y));
normals(skin);
const cavity = hollows(skin);
paint(skin, (p, v, i) => {
  const a = Math.abs(p.x);
  let c = shade(SKIN, DEEP, 0.35 * noise(p, 22) + 0.2 * noise(p, 70) + clamp(cavity[i] * 26, 0, 0.9));
  c = mix(c, hex(0xad7a5e), clamp(-cavity[i] * 14, 0, 0.35));
  // Hair on the chest and down the belly, and on the forearms.
  const front = v.n.z < 0 ? 1 : 0;
  const hair = front * Math.max(bump(a, 0.035) * smoothstep(p.y, 0.98, 1.06) * (1 - smoothstep(p.y, 1.42, 1.5)), 0.8 * bump(a, 0.1) * bump(p.y - 1.33, 0.07), 0.7 * bump(a, 0.12) * bump(p.y - 1.04, 0.07), smoothstep(a, 0.4, 0.46) * 0.7);
  return mix(c, MANE, 0.55 * hair * (0.45 + 0.55 * noise(V(p.x, p.y * 0.35, p.z), 160)));
});

// ---- Feet: three broad toes ----
const foot = (() => {
  const toes = [[-0.068, -0.155, 0.034], [0.002, -0.185, 0.038], [0.07, -0.15, 0.033]];
  const shape = blend(0.03,
    bar([0, 0.3, 0.0], [0, 0.1, 0.012], 0.075, 0.068), ball([0, 0.05, 0.045], [0.066, 0.052, 0.062]),
    bar([0, 0.09, -0.01], [0, 0.052, -0.1], 0.066, 0.05), ball([0, 0.045, -0.09], [0.095, 0.045, 0.06]));
  const all = blend(0.014, shape, ...toes.flatMap(([x, z, r]) => [path([[x * 0.75, 0.05, -0.08, r], [x, 0.05, z + 0.02, r * 1.05], [x * 1.05, r * 0.85, z - 0.02, r * 0.92]], 0.008)]));
  const m = clay((x, y, z) => { const d = all(x, y, z); return Math.max(d, 0.002 - y); }, [-0.13, -0.01, -0.26], [0.13, 0.2, 0.13], 0.0125);
  const claws = toes.map(([x, z, r]) => cone([V(x * 1.05, r * 0.95, z - r * 0.55), V(x * 1.08, r * 1.02, z - r * 1.35), V(x * 1.1, r * 0.55, z - r * 2.1), V(x * 1.1, 0.004, z - r * 2.45)], [r * 0.6, r * 0.56, r * 0.36, 0.002], HORN, hex(0x7d6f5a)));
  return { m, claws };
})();
const feet = [], claws = [];
for (const [s, side] of [['r', 1], ['l', -1]]) {
  const ankle = bone(`foot_${s}`).start;
  const put = (m) => {
    const turn = new THREE.Matrix4().makeRotationY(-0.2);
    const verts = m.verts.map((v) => {
      const p = v.p.clone().applyMatrix4(turn), n = v.n.clone().applyMatrix4(turn);
      p.x *= side; n.x *= side;
      return { ...v, p: p.add(V(ankle.x, 0, ankle.z)), n, w: between(`foot_${s}`, `calf_${s}`, smoothstep(p.y, 0.09, 0.15)) };
    });
    return { verts, faces: side > 0 ? m.faces : m.faces.map((f) => [...f].reverse()) };
  };
  feet.push(paint(put(foot.m), (p) => shade(SKIN, DEEP, 0.4 * noise(p, 30) + 0.7 * bump(p.y, 0.03))));
  claws.push(...foot.claws.map(put));
  // Fingers end in claws.
  for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    const { start, end } = bone(`${finger}_03_${s}`), before = bone(`${finger}_02_${s}`).start;
    const way = end.clone().sub(start).normalize(), hand = bone(`hand_${s}`).start;
    // Claws hook towards the palm, which faces down and in with the arms held out.
    const palm = V().crossVectors(bone(`index_01_${s}`).start.clone().sub(hand), bone(`pinky_01_${s}`).start.clone().sub(hand)).multiplyScalar(-side).normalize();
    const r = finger === 'thumb' ? 0.0125 : finger === 'pinky' ? 0.009 : 0.0108;
    const at = (f, d) => end.clone().addScaledVector(way, f).addScaledVector(palm, d);
    claws.push(Object.assign(cone([at(-0.012, -r * 0.55), at(0.008, -r * 0.4), at(0.026, r * 0.1), at(0.042, r * 1.3)], [r * 0.95, r * 0.95, r * 0.6, 0.001], HORN, hex(0x6d6150)), {}));
    for (const v of claws.at(-1).verts) v.w = only(`${finger}_03_${s}`);
  }
}
const flesh = join(skin, headMesh, ...feet);

const bodySolid = solid(clip(skin, (p) => 0.3 - Math.abs(p.x)));
// ---- Leather wraps on the forearms and shins ----
/** Overlapping bandages around a limb. `size` gives the least radius by how far along it is. */
function wraps(from, to, size, turns, slant, body) {
  const axis = to.clone().sub(from), length = axis.length(), COLUMNS = 32, ROWS = 46;
  axis.normalize();
  const a = V().crossVectors(axis, V(0, 0, 1)).normalize(), b = V().crossVectors(axis, a);
  const verts = [], faces = [];
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c < COLUMNS; c++) {
    const t = r / ROWS, angle = (c / COLUMNS) * Math.PI * 2;
    const out = a.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b, Math.sin(angle));
    const at = from.clone().addScaledVector(axis, t * length);
    const wind = t * turns + slant * Math.sin(angle + 1.3) + 0.12 * Math.sin(angle * 2 + t * 9);
    const layer = ((wind % 1) + 1) % 1;
    const edge = smoothstep(t, 0, 0.03) * smoothstep(1 - t, 0, 0.03);
    const skinAt = reach(body, at, out, 0.16) ?? 0;
    const radius = Math.max(size(t), skinAt + 0.006) - 0.006 * (1 - edge) + 0.0075 * layer ** 0.6 * (layer > 0.94 ? (1 - layer) / 0.06 : 1);
    const c0 = shade(WRAP, hex(0x1c1513), 0.9 * (1 - smoothstep(layer, 0, 0.22)) + 0.4 * noise(at.clone().addScaledVector(out, radius), 60));
    verts.push({ p: at.addScaledVector(out, radius), c: mix(c0, hex(0x6b5748), 0.4 * smoothstep(layer, 0.75, 0.93)), w: new Map() });
    if (r < ROWS) { const i = r * COLUMNS + c, j = r * COLUMNS + ((c + 1) % COLUMNS); faces.push([i, j, j + COLUMNS, i + COLUMNS]); }
  }
  const m = { verts, faces };
  normals(m);
  // Turned the wrong way round, the sides would be invisible.
  if (verts[ROWS * COLUMNS / 2].n.dot(verts[ROWS * COLUMNS / 2].p.clone().sub(from.clone().addScaledVector(axis, length / 2))) < 0) { m.faces = faces.map((f) => [...f].reverse()); normals(m); }
  return m;
}
const leather = [], gold = [], fur = [], cloth = [], stone = [], ivory = [];
for (const s of ['r', 'l']) {
  const elbow = bone(`lowerarm_${s}`).start, wrist = bone(`hand_${s}`).start;
  const at = (t) => elbow.clone().lerp(wrist, t);
  const arm = solid(pick(skin, skin.faces.filter((f) => f.every((i) => Math.sign(skin.verts[i].p.x) === Math.sign(wrist.x) && Math.abs(skin.verts[i].p.x) > 0.33))));
  const cuff = wraps(at(0.2), at(1.02), (t) => lerp(0.079, 0.056, t), 6, 0.35, arm);
  const hand = (p) => smoothstep(p.clone().sub(elbow).dot(wrist.clone().sub(elbow)) / wrist.distanceToSquared(elbow), 0.9, 1.08);
  for (const v of cuff.verts) v.w = between(`lowerarm_${s}`, `hand_${s}`, hand(v.p) * 0.7);
  leather.push(cuff);
  const axis = wrist.clone().sub(elbow).normalize(), a = V().crossVectors(axis, V(0, 0, 1)).normalize(), b = V().crossVectors(axis, a);
  const gild = goldRing(ring(solid(cuff), at(0.27), a, b, 40, 0).map(({ p, n }) => ({ p: p.addScaledVector(n, 0.002), n })), 0.0075, 0.004);
  for (const v of gild.verts) v.w = only(`lowerarm_${s}`);
  gold.push(gild);

  const knee = bone(`calf_${s}`).start, ankle = bone(`foot_${s}`).start;
  const down = (t) => V(lerp(knee.x, ankle.x, t), lerp(knee.y, ankle.y, t), lerp(knee.z, ankle.z, t) + 0.018 * (1 - t));
  const leg = solid(pick(skin, skin.faces.filter((f) => f.every((i) => Math.sign(skin.verts[i].p.x) === Math.sign(ankle.x) && skin.verts[i].p.y < 0.5))));
  const greave = wraps(down(0.3), down(0.94), (t) => lerp(0.112, 0.09, t), 6, 0.4, leg);
  for (const v of greave.verts) v.w = only(`calf_${s}`);
  // One wrap crosses the instep and passes under the heel.
  const footSolid = solid(feet[s === 'r' ? 0 : 1]);
  const cross = [-0.45, 0.4].map((turn) => {
    const over = V(Math.sin(turn) * 0.6, 0.8, -Math.cos(turn) * 0.6);
    const m = ring(footSolid, V(ankle.x, 0.06, ankle.z - 0.035), over, V(Math.cos(turn), 0, Math.sin(turn)), 40, 10, 0.2).map(({ p, n }) => ({ p: p.addScaledVector(n, 0.004).setY(Math.max(0.006, p.y)), n }));
    return paint(band(m, 0.022, 0.006, true), (p) => shade(WRAP, hex(0x1c1513), 0.6 * noise(p, 60)));
  });
  for (const m of cross) for (const v of m.verts) v.w = only(`foot_${s}`);
  leather.push(greave, ...cross);
  // Fur spills over the top of the wraps on his shins.
  const top = ring(solid(greave), down(0.37), V(0, 0, -1), V(1, 0, 0), 40, 0, 0.16);
  fur.push(tufts(top.flatMap((v) => [0, 1, 2].map(() => ({ p: v.p.clone().addScaledVector(v.n, -0.012).add(V(random() * 0.016 - 0.008, random() * 0.02 - 0.012, random() * 0.016 - 0.008)), n: v.n, way: v.n.clone().multiplyScalar(0.9).add(V(0, random() * 1.1 - 0.25, 0)), w: only(`calf_${s}`) }))), { length: 0.034, width: 0.009, root: MANE, tip: hex(0x55423a) }));
}

// ---- Belt, strap and collar ----
const waist = ring(bodySolid, V(0, 1.035, -0.05), V(0, -0.05, -1), V(1, 0, 0)).map(({ p, n }) => ({ p: p.addScaledVector(n, 0.016), n }));
const belt = goldRing(waist, 0.034, 0.0075);
for (const v of belt.verts) v.w = between('pelvis', 'spine_01', 0.4);
gold.push(belt);
const FRONT = waist[0].p.clone();
const buckle = badge(head);
const tilt = new THREE.Matrix4().makeRotationX(0.06);
for (const v of buckle.verts) { v.p.applyMatrix4(tilt).add(FRONT).add(V(0, -0.012, -0.006)); v.n.applyMatrix4(tilt); v.w = between('pelvis', 'spine_01', 0.4); }
gold.push(buckle);

// From his left shoulder to his right hip, all the way round.
const slope = V(0.34, -0.4, 0).normalize();
const strapLine = ring(bodySolid, V(0.055, 1.25, -0.05), V(0, 0, -1), slope, 90, 60).map(({ p, n }) => ({ p: p.addScaledVector(n, 0.006), n }));
const strap = cling(leatherStrap(strapLine, 0.034), skin);
cloth.push(strap);
const nearest = (x, y) => strapLine.filter(({ n }) => n.z < 0).reduce((a, b) => (Math.hypot(a.p.x - x, a.p.y - y) < Math.hypot(b.p.x - x, b.p.y - y) ? a : b));
const jewel = nearest(-0.045, 1.335);
strapLine.forEach((v, i) => {
  if (i % 5 || v.p.distanceTo(jewel.p) < 0.08 || v.p.y > 1.45) return;
  gold.push(cling(stud(v.p.clone().addScaledVector(v.n, 0.005), v.n, 0.0085, GOLD), skin));
});
const facing = jewel.n.clone().setY(jewel.n.y * 0.4 + 0.1).normalize();
const setting = emberSetting();
const turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), facing);
for (const v of setting.verts) { v.p.applyQuaternion(turn).add(jewel.p).addScaledVector(facing, 0.008); v.n.applyQuaternion(turn); v.w = only('spine_03'); }
gold.push(setting);

// Two slabs of cut stone resting on his shoulders, open at the throat and down the spine. Their edges sink into him a
// little, so no gap shows.
for (const [s, side] of [['r', 1], ['l', -1]]) {
  const inner = [[0.085, 1.53, -0.195], [0.14, 1.61, -0.07], [0.145, 1.615, 0.05], [0.1, 1.575, 0.135]];
  const ridge = [[0.165, 1.49, -0.235], [0.265, 1.54, -0.085], [0.27, 1.54, 0.06], [0.18, 1.505, 0.15]];
  const outer = [[0.122, 1.36, -0.295], [0.2, 1.42, -0.25], [0.285, 1.4, -0.19], [0.35, 1.432, -0.115], [0.45, 1.45, 0.0], [0.35, 1.43, 0.1], [0.24, 1.4, 0.16], [0.115, 1.345, 0.185]];
  const top = [...inner, ...ridge, ...outer].map((p) => V(...p));
  const I = (i) => i, R = (i) => 4 + i, O = (i) => 8 + i;
  const faces = [
    [I(0), I(1), R(1), R(0)], [I(1), I(2), R(2), R(1)], [I(2), I(3), R(3), R(2)],
    [I(0), R(0), O(0)], [R(0), O(1), O(0)], [R(0), O(2), O(1)], [R(0), R(1), O(2)], [R(1), O(3), O(2)], [R(1), O(4), O(3)],
    [R(1), R(2), O(4)], [R(2), O(5), O(4)], [R(2), O(6), O(5)], [R(2), R(3), O(6)], [R(3), O(7), O(6)], [R(3), I(3), O(7)],
  ];
  const rim = [I(0), O(0), O(1), O(2), O(3), O(4), O(5), O(6), O(7), I(3), I(2), I(1)];
  const under = top.map((p, i) => p.clone().add(i < 4 ? V(-0.02, -0.022, 0) : i < 8 ? V(-0.022, -0.036, 0) : i === 12 ? V(-0.035, -0.028, 0) : V(-0.012, -0.03, 0)));
  const all = [...top, ...under];
  const sides = rim.map((a, i) => { const b = rim[(i + 1) % rim.length]; return [a, a + 16, b + 16, b]; });
  const heart = V(0.24, 1.5, 0);
  const list = [...faces, ...faces.map((f) => f.map((i) => i + 16)), ...sides];
  // Every facet keeps its own corners, so the edges stay sharp, and its own tint.
  const verts = [], cut = [];
  list.forEach((f, which) => { for (let k = 1; k + 1 < f.length; k++) {
    const t = [all[f[0]], all[f[k]], all[f[k + 1]]];
    const n = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).normalize();
    // The top faces away from his chest, the underside towards it, and the rim away from the slab.
    const from = which < faces.length * 2 ? V(0.16, 1.2, 0) : heart;
    const outwards = n.dot(t[0].clone().add(t[1]).add(t[2]).divideScalar(3).sub(from)) * (which >= faces.length && which < faces.length * 2 ? -1 : 1);
    if (outwards < 0) { t.reverse(); n.negate(); }
    if (side < 0) { t.reverse(); n.x *= -1; for (let j = 0; j < 3; j++) t[j] = V(-t[j].x, t[j].y, t[j].z); }
    cut.push([0, 1, 2].map((j) => verts.push({ p: t[j], n, w: only(`mantle_${s}`), c: shade(SLATE, hex(0x5b7280), 0.25 + 0.4 * noise(t[0].clone().add(t[1]).add(t[2]), 5)) }) - 1));
  } });
  stone.push({ verts, faces: cut });
}

// ---- Fur shorts under the skirt ----
const shorts = clip(pick({ verts: points.map((p, i) => ({ p: p.clone(), w: new Map(weights[i]) })) }, groups['helper-tights']), (p) => Math.min(p.y - 0.66 - 0.02 * Math.sin(p.x * 60), 1.02 - p.y, 0.33 - Math.abs(p.x)));
normals(shorts);
for (const v of shorts.verts) v.p.addScaledVector(v.n, 0.012);
paint(shorts, (p) => shade(MANE, hex(0x120d0c), 0.8 * noise(V(p.x, p.y * 0.3, p.z), 70)));
fur.push(shorts);
fur.push(tufts(scatter(shorts, 260, (p) => (p.y < 0.73 || (p.y > 0.95 && p.y < 0.99) ? 1 : p.y > 0.98 ? 0 : 0.2)).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.5).add(V(0, -1, 0)) })), { length: 0.065, width: 0.014, root: MANE, tip: hex(0x4a3830) }));

// ---- Hair ----
const back = join(headMesh, skin);
const strip = ({ x, y, z }) => {
  // From the brow over the top of his head and down between his shoulders to a point.
  if (z < -0.215 || (z < -0.02 && y < 1.74)) return 0;
  const half = y > 1.74 ? 0.062 : lerp(0.016, 0.075, smoothstep(y, 1.37, 1.56));
  return y > 1.36 && Math.abs(x) < half ? 1 : 0;
};
fur.push(tufts(scatter(back, 520, strip, 0.0098).map((v) => {
  const top = smoothstep(v.p.y, 1.7, 1.79);
  return { ...v, size: lerp(0.95, 0.42 + 0.5 * bump(v.p.x, 0.028) * bump(v.p.z + 0.13, 0.09), top), way: v.n.clone().multiplyScalar(lerp(0.6, 0.9, top)).add(V(-v.p.x * 5 * top, lerp(-0.7, 0.35, top), 0.65)) };
}), { length: 0.105, width: 0.0145, root: hex(0x1a1312), tip: hex(0x42332d), bend: 0.25 }));
fur.push(tufts(scatter(headMesh, 800, (p) => beard(p) > 0.35, 0.0062).map((v) => ({ ...v, size: 0.8 + 0.35 * smoothstep(1.56 - v.p.y, 0, 0.05), way: v.n.clone().multiplyScalar(0.75).add(V(0, -0.75, 0.3 * smoothstep(Math.abs(v.p.x), 0.05, 0.09))) })), { length: 0.027, width: 0.0055, root: MANE, tip: hex(0x4b3a32), fine: true }));
fur.push(tufts(scatter(headMesh, 110, ({ x, y, z }) => { const a = Math.abs(x); return a > 0.02 && a < 0.088 && z < -0.15 && Math.abs(y - lerp(1.724, 1.75, (a - 0.02) / 0.065)) < 0.0075 ? 1 : 0; }, 0.004).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.2).add(V(Math.sign(v.p.x), 0.4, 0.4)) })), { length: 0.02, width: 0.0042, root: MANE, tip: MANE, fine: true }));
// ---- Ears, eyes, tusks and the earring ----
const headOnly = (m) => { for (const v of m.verts) v.w = only('head'); return m; };
const ears = [1, -1].map((side) => headOnly(ear({ base: V(0.088, 1.752, -0.1), tip: V(0.192, 1.862, -0.03), front: V(0.62, -0.2, -0.72), width: 0.04, cup: 0.7, side, outside: SKIN, inside: hex(0x6e4032), edge: DEEP })));
const allFlesh = join(flesh, ...ears);
const eyes = headOnly(join(...[1, -1].map((side) => eye(V(side * 0.054, 1.7005, -0.21), 0.0175, V(side * 0.06, -0.02, -1), hex(0xd9791c)))));
ivory.push(headOnly(tusk([[-0.084, 1.588, -0.272], [-0.099, 1.615, -0.31], [-0.1, 1.655, -0.347], [-0.09, 1.7, -0.372], [-0.08, 1.735, -0.38]], [0.016, 0.017, 0.0145, 0.009, 0.0008], IVORY, hex(0x9b7648))));
ivory.push(headOnly(tusk([[0.086, 1.588, -0.262], [0.101, 1.612, -0.288], [0.113, 1.64, -0.305], [0.117, 1.652, -0.311]], [0.0145, 0.0165, 0.0155, 0.011], IVORY, hex(0x7c5a35), true)));
for (const s of [1, -1]) ivory.push(headOnly(tusk([[s * 0.062, 1.588, -0.288], [s * 0.066, 1.608, -0.303], [s * 0.066, 1.632, -0.31]], [0.0075, 0.007, 0.0008], IVORY, hex(0x9b7648))));
const hoop = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, n = V(Math.cos(a) * 0.55, Math.sin(a), Math.cos(a) * 0.83); return { p: V(-0.137, 1.71, -0.095).addScaledVector(n, 0.019), n }; });
gold.push(headOnly(goldRing(hoop, 0.0085, 0.0045)));

/** How far his hips reach at the bottom of the belt, by direction from the front towards his right. */
const hips = ring(bodySolid, V(0, 0.985, -0.05), V(0, 0, -1), V(1, 0, 0), 48).map(({ p }) => [+p.x.toFixed(4), +p.z.toFixed(4)]);
writeModel(new URL('tusk.bin', OUT), { bones, hips, jewel: { at: jewel.p.clone().addScaledVector(facing, 0.01).toArray(), facing: facing.toArray() } }, {
  flesh: allFlesh, fur: join(...fur), leather: join(...leather), cloth: join(...cloth), gold: join(...gold), stone: join(...stone), horn: join(...claws, ...ivory), eyes,
});
writeModel(new URL('boar.bin', OUT), ...buildBoar(head));

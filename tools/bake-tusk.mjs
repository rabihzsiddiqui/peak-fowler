// Shapes Tusk and his boar, and writes src/assets/tusk/tusk.bin and boar.bin.
// His body starts from the MakeHuman base body (CC0, see bake-body.mjs for how to get it), made into a brute after his
// reference sheets. His head, his feet and the boar are sculpted (sculpt-tusk.mjs, sculpt-boar.mjs).
// Run: node tools/bake-tusk.mjs <folder>/anny/data/mpfb2, with ONLY=tusk to leave the boar as he is.
// Lengths are in metres. He faces -z with his feet at y = 0, so his right side is +x.
import * as THREE from 'three';
import { ball, bar, blend, mesh as clay, path } from './clay.mjs';
import { both, clip, join, normals, pick, readHuman, writeModel } from './mesh.mjs';
import { refine, simplify } from './simplify.mjs';
import { BACK, COLLAR, creased, faceParts, FRONT, growHair, HALF, HEIGHT, LIFT, muscle, NECK, sculptHead } from './sculpt-tusk.mjs';
import { chestOf } from './tusk-chest.mjs';
import { bodyHands } from './tusk-body-hands.mjs';
import { badge, beltAt, cling, COLOURS, cone, emberSetting, footAt, goldRing, hex, hollows, mix, noise, paint, random, reach, scatter, shade, solid, strapAt, strapOf, stud, tufts, V, wrapped } from './tusk-parts.mjs';

const SOURCE = process.argv[2];
if (!SOURCE) throw new Error('Pass the folder that holds the MakeHuman data');
const OUT = new URL('../src/assets/tusk/', import.meta.url);
const { smoothstep, lerp, clamp } = THREE.MathUtils;
const bump = (x, width) => Math.exp(-((x / width) ** 2));

const { SKIN, DEEP, MANE, HORN, SLATE } = COLOURS;

// ---- Body ----
const human = readHuman(SOURCE, {
  'macrodetails/african-male-young': 0.4, 'macrodetails/caucasian-male-young': 0.6,
  'macrodetails/universal-male-young-maxmuscle-averageweight': 0.55, 'macrodetails/universal-male-young-maxmuscle-maxweight': 0.45,
  'torso/torso-muscle-pectoral-incr': 0.7, 'torso/torso-muscle-dorsi-incr': 0.4,
  ...both('arms', { 'upperarm-muscle-incr': 0.8, 'upperarm-shoulder-muscle-incr': 0.6, 'lowerarm-muscle-incr': 0.6 }),
  ...both('hands', { 'hand-fingers-diameter-incr': 2.2, 'hand-fingers-length-decr': 0.4 }),
});
const { points, groups, weights, NAMES } = human;
const surface = [...new Set(groups.body.flat())];
const lowest = Math.min(...surface.map((i) => points[i].y));
for (const p of points) p.y -= lowest;
const bones = human.skeleton();
const rest = Object.fromEntries(bones.map((b) => [b.name, { start: V(...b.position), end: V(...b.end) }]));

/** How far the base body's trunk reaches by height: in front, behind and to each side. */
const girth = (() => {
  const trunk = surface.filter((i) => weights[i].reduce((sum, [b, w]) => sum + (/spine|pelvis|clavicle|neck|head/.test(NAMES[b]) ? w : 0), 0) > 0.6).map((i) => points[i]);
  const FROM = 0.9, STEP = 0.02;
  let rows = Array.from({ length: 36 }, (_, k) => {
    const near = trunk.filter((p) => Math.abs(p.y - FROM - k * STEP) < 0.024), middle = near.filter((p) => Math.abs(p.x) < 0.1);
    return [Math.min(...middle.map((p) => p.z)), Math.max(...middle.map((p) => p.z)), Math.max(...near.map((p) => Math.abs(p.x)))];
  });
  for (let k = 0; k < 3; k++) rows = rows.map((row, i) => row.map((v, j) => (v * 2 + (rows[i - 1] ?? row)[j] + (rows[i + 1] ?? row)[j]) / 4));
  return (y) => {
    const at = clamp((y - FROM) / STEP, 0, rows.length - 1.001), i = Math.floor(at);
    return rows[i].map((v, j) => lerp(v, rows[i + 1][j], at - i));
  };
})();
/** The trunk takes the girth of his sheets at every height. His shoulders sit behind his chest. */
const trunk = (p) => {
  const y = HEIGHT(p.y), [front, back, half] = girth(p.y), t = (p.z - back) / (front - back);
  return V((p.x * HALF(y)) / half, y, lerp(BACK(y), FRONT(y), t) + 0.04 * smoothstep(Math.abs(p.x), 0.1, 0.2) * smoothstep(p.y, 1.28, 1.4));
};
/** Where the ends of each limb move to, and how much thicker each part gets: across, and from front to back. */
const LIMBS = {};
for (const [s, side] of [['r', 1], ['l', -1]]) {
  const at = (x, y, z) => V(x * side, y, z);
  const from = (name) => rest[`${name}_${s}`].start;
  const way = (a, b, length) => from(b).clone().sub(from(a)).setLength(length);
  const shoulder = at(0.3, 1.462, 0.024), elbow = shoulder.clone().add(way('upperarm', 'lowerarm', 0.315)), wrist = elbow.clone().add(way('lowerarm', 'hand', 0.3));
  const hip = at(0.135, 0.93, -0.01), knee = at(0.192, 0.5, -0.04), ankle = at(0.232, 0.1, 0.005);
  LIMBS[`upperarm_${s}`] = { start: shoulder, end: elbow, old: [from('upperarm'), from('lowerarm')], thick: [1.5, 1.75], deep: [1.55, 1.75] };
  LIMBS[`lowerarm_${s}`] = { start: elbow, end: wrist, old: [from('lowerarm'), from('hand')], thick: [1.75, 1.8], deep: [1.75, 1.8] };
  LIMBS[`thigh_${s}`] = { start: hip, end: knee, old: [from('thigh'), from('calf')], thick: [1.25, 1.5], deep: [1.25, 1.5] };
  LIMBS[`calf_${s}`] = { start: knee, end: ankle, old: [from('calf'), from('foot')], thick: [1.5, 1.45], deep: [1.5, 1.45] };
  LIMBS[`hand_${s}`] = { start: wrist, scale: 1.52, old: [from('hand')] };
}
const move = (name, p) => {
  const s = name.slice(-1);
  const limb = LIMBS[name] ?? (/_(r|l)$/.test(name) && /thumb|index|middle|ring|pinky/.test(name) ? LIMBS[`hand_${s}`] : name.startsWith('foot') ? LIMBS[`calf_${s}`] : null);
  if (!limb) return trunk(p);
  if (limb.scale) return p.clone().sub(limb.old[0]).multiplyScalar(limb.scale).add(limb.start);
  const axis = limb.old[1].clone().sub(limb.old[0]), length = axis.length();
  axis.normalize();
  const t = p.clone().sub(limb.old[0]).dot(axis) / length, along = clamp(t, 0, 1);
  const off = p.clone().sub(limb.old[0]).addScaledVector(axis, -t * length), ahead = V(0, 0, 1).addScaledVector(axis, -axis.z).normalize(), deep = off.dot(ahead);
  off.addScaledVector(ahead, -deep).multiplyScalar(lerp(...limb.thick, along)).addScaledVector(ahead, deep * lerp(...limb.deep, along));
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
Object.assign(bones[bone('head').index], { position: [0, 1.56 + LIFT, -0.04], end: [0, 1.8 + LIFT, -0.1] });
Object.assign(bones[bone('neck_01').index], { position: [0, 1.48, 0.015], end: [0, 1.56 + LIFT, -0.04] });
// The two halves of his collar lift out of the way of his arms.
for (const [s, side] of [['l', -1], ['r', 1]]) bones.push({ name: `mantle_${s}`, parent: bone('spine_03').index, position: [side * 0.16, 1.62, 0.04], end: [side * 0.46, 1.55, 0.04] });
for (const b of bones) for (const k of ['position', 'end']) b[k] = b[k].map((x) => +x.toFixed(5));
const only = (name, amount = 1) => new Map([[bone(name).index, amount]]);
const between = (a, b, t) => new Map([[bone(a).index, 1 - t], [bone(b).index, t]]);
const shared = (shares) => new Map(Object.entries(shares).map(([name, amount]) => [bone(name).index, amount]));

// ---- Skin ----
const headMesh = sculptHead({ shared });
/** How far along his forearm a point is, from the elbow (0) to the wrist (1). Below zero for anything that isn't one. */
const onForearm = (p) => {
  const s = p.x > 0 ? 'r' : 'l', { start, end } = bone(`lowerarm_${s}`), way = bone(`hand_${s}`).start.sub(start);
  return Math.abs(p.x) < Math.abs(start.x) - 0.02 ? -1 : p.clone().sub(start).dot(way) / way.lengthSq();
};
let whole = pick({ verts: points.map((p, i) => ({ p, w: new Map(weights[i]) })) }, groups.body);
normals(whole);
whole = refine(clip(whole, (p) => 1.62 - p.y), (p) => p.y > 1 && onForearm(p) < 0.1);
whole = refine(whole, creased);
normals(whole);
const inArm = new Set(bones.flatMap(({ name }, i) => (/arm|hand|thumb|index|middle|ring|pinky/.test(name) ? [i] : [])));
const chest = chestOf({ arm: (w) => [...w].reduce((sum, [b, much]) => sum + (inArm.has(b) ? much : 0), 0), shoulder: bone('upperarm_r').start });
whole = chest.sculpt(whole);
whole.verts.map((v) => (1 - smoothstep(Math.abs(v.p.x), 0.26, 0.33)) * muscle(v.p, v.n)).forEach((d, i) => whole.verts[i].p.addScaledVector(whole.verts[i].n, d));
normals(whole);
// Skin is left out where nobody can see it: under his fur shorts, inside the wraps on his arms and legs, and inside his neck. His hands are made in tusk-body-hands.mjs.
const covered = (p) => Math.min(Math.max(p.y - 0.955, 0.75 - p.y, Math.abs(p.x) - 0.45), (0.36 - onForearm(p)) * 0.28);
const skin = clip(whole, (p) => Math.min(p.y > 1.42 && Math.abs(p.x) < 0.25 ? NECK(p.x, p.y, p.z) + 0.012 : 1, p.y - 0.335, covered(p)));
const cavity = hollows(skin);
paint(skin, (p, v, i) => {
  const a = Math.abs(p.x), { on, dark, light, nipple } = v.n.z < 0.3 && p.y > 1.1 && p.y < 1.55 && p.z < 0.08 ? chest.look(v) : { on: 0, dark: 0, light: 0, nipple: 1 };
  let c = shade(SKIN, DEEP, 0.35 * noise(p, 22) + 0.2 * noise(p, 70) + lerp(clamp(cavity[i] * 60, 0, 0.9), dark, on));
  c = mix(c, COLOURS.LIGHT, lerp(clamp(-cavity[i] * 60, 0, 0.4), light, on));
  c = mix(c, COLOURS.NIPPLE, 0.8 * (1 - smoothstep(nipple, 0.012, 0.022)) + 0.2 * (1 - smoothstep(nipple, 0.004, 0.007)));
  // The hair on his chest and belly and on his forearms darkens the skin between.
  const hair = v.n.z < 0 ? 0.55 * Math.max(bump(a, 0.028) * smoothstep(p.y, 1, 1.08) * (1 - smoothstep(p.y, 1.44, 1.52)), 0.5 * bump(a, 0.09) * bump(p.y - 1.37, 0.07), 0.8 * bump(a, 0.1) * bump(p.y - 1.07, 0.05)) : 0;
  return mix(c, MANE, 0.5 * Math.max(hair, 0.8 * smoothstep(onForearm(p), -0.05, 0.12)) * (0.45 + 0.55 * noise(V(p.x, p.y * 0.35, p.z), 160)));
});

// ---- Feet: three broad toes ----
const foot = (() => {
  const toes = [[-0.068, -0.155, 0.034], [0.002, -0.185, 0.038], [0.07, -0.15, 0.033]];
  const shape = blend(0.03,
    bar([0, 0.3, 0.0], [0, 0.1, 0.012], 0.075, 0.068), ball([0, 0.05, 0.045], [0.066, 0.052, 0.062]),
    bar([0, 0.09, -0.01], [0, 0.052, -0.1], 0.066, 0.05), ball([0, 0.045, -0.09], [0.095, 0.045, 0.06]));
  const all = blend(0.014, shape, ...toes.flatMap(([x, z, r]) => [path([[x * 0.75, 0.05, -0.08, r], [x, 0.05, z + 0.02, r * 1.05], [x * 1.05, r * 0.85, z - 0.02, r * 0.92]], 0.008)]));
  const m = clay((x, y, z) => { const d = all(x, y, z); return Math.max(d, 0.002 - y); }, [-0.13, -0.03, -0.26], [0.13, 0.2, 0.13], 0.0125);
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
}

const { ears, eyes, ivory, earring } = faceParts(only);
/** His face needs its small triangles, above all along his lips, where his mouth is cut open. Under his hair nobody looks. */
const faceCare = ({ x, y, z }) => (z > -0.06 || y > 1.86 ? 0.35 : z > -0.12 ? 1 : 2.2 + 3 * bump(y - LIFT - 1.578, 0.02));
/** The fold under his pectorals has to run clean, and his nipples are small. */
const chestCare = (p, v) => {
  if (p.y < 1.27 || p.y > 1.42 || p.z > 0) return 1;
  const { edge, nipple } = chest.look(v);
  return edge < 0.004 || nipple < 0.016 ? 3 : 1;
};
const flesh = join(simplify(skin, 0.0012, chestCare), simplify(headMesh, 0.0009, faceCare), ...feet.map((m) => simplify(m, 0.0012)), ...ears);

// ---- Leather wraps on the forearms and shins ----
const trunkSolid = solid(clip(whole, (p) => 0.3 - Math.abs(p.x)));
const leather = [], gold = [earring], fur = [], cloth = [], stone = [], sleeves = [];
/**
 * Leather wound round a limb, as a tube whose straps are painted on (src/render/tuskGear.ts). `size` is its least radius by how
 * far along it is, and `ends` how far each end is cut at a slant. `at` gives the height on the picture.
 */
function wraps(from, to, size, body, seam, ends, at, ROWS = 7, COLUMNS = 22) {
  const axis = to.clone().sub(from), length = axis.length(), verts = [], faces = [];
  axis.normalize();
  const a = seam.clone().addScaledVector(axis, -seam.dot(axis)).normalize(), b = V().crossVectors(axis, a);
  const wide = Array.from({ length: ROWS + 1 }, (_, r) => Array.from({ length: COLUMNS }, (_, c) => {
    const angle = (c / COLUMNS) * Math.PI * 2, out = a.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b, Math.sin(angle)), t = r / ROWS;
    return Math.max(size(t), (reach(body, from.clone().addScaledVector(axis, clamp(t, 0.03, 0.97) * length), out, 0.17) ?? 0) + 0.007);
  }));
  for (let k = 0; k < 2; k++) for (const row of wide) row.splice(0, COLUMNS, ...row.map((x, c) => Math.max(x, (row[(c + 1) % COLUMNS] + row[(c + COLUMNS - 1) % COLUMNS]) / 2)));
  const turned = (r, c) => { const angle = (c / COLUMNS) * Math.PI * 2; return ends[0] * Math.cos(angle - ends[2]) * (1 - r / ROWS) + ends[1] * Math.cos(angle - ends[2]) * (r / ROWS); };
  // The rim is folded in at both ends, so that no edge looks like paper.
  for (let r = -1; r <= ROWS + 1; r++) for (let c = 0; c <= COLUMNS; c++) {
    const k = clamp(r, 0, ROWS), rim = r !== k, angle = (c / COLUMNS) * Math.PI * 2, out = a.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b, Math.sin(angle));
    const p = from.clone().addScaledVector(axis, (k / ROWS + turned(k, c)) * length).addScaledVector(out, wide[k][c % COLUMNS] - (rim ? 0.014 : 0));
    verts.push({ p, w: new Map(), uv: [c / COLUMNS, lerp(...at, clamp((k + (rim ? Math.sign(r) * 0.12 : 0)) / ROWS, 0, 1))] });
    if (r <= ROWS && c < COLUMNS) { const i = (r + 1) * (COLUMNS + 1) + c; faces.push([i, i + 1, i + COLUMNS + 2, i + COLUMNS + 1]); }
  }
  const m = { verts, faces };
  normals(m);
  const probe = verts[4 * (COLUMNS + 1)];
  if (probe.n.dot(probe.p.clone().sub(from).addScaledVector(axis, -probe.p.clone().sub(from).dot(axis))) < 0) { m.faces = faces.map((f) => [...f].reverse()); normals(m); }
  // The light runs on across the seam.
  for (let r = 0; r < ROWS + 3; r++) { const x = verts[r * (COLUMNS + 1)].n, y = verts[r * (COLUMNS + 1) + COLUMNS].n; x.add(y).normalize(); y.copy(x); }
  return m;
}
/** Fur that spills over an edge given as points with the way out from the limb. */
const spill = (edge, w, each, way, look) => fur.push(tufts(edge.flatMap((v) => Array.from({ length: each }, () => ({ p: v.p.clone().addScaledVector(v.n, -0.008).add(V(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.016)), n: v.n, way: way(v), w: typeof w === 'function' ? w(v) : w }))), look));
const SOFT = { root: hex(0x1c1613), tip: hex(0x3e3029), fine: true };
/** A soft roll of fur along a closed line of points: its bulk, and `count` locks that stick out from it. `way` is how they lie. */
function roll(edge, w, radius, count, way, look, sides = 6, where = () => true) {
  const n = edge.length, verts = [], faces = [];
  edge.forEach(({ p }, i) => {
    const ahead = edge[(i + 1) % n].p.clone().sub(edge[(i + n - 1) % n].p).normalize(), out = edge[i].n.clone().addScaledVector(ahead, -edge[i].n.dot(ahead)).normalize(), up = V().crossVectors(ahead, out);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2, way = out.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      verts.push({ p: p.clone().addScaledVector(way, radius), n: way, w: typeof w === 'function' ? w(edge[i]) : w });
      const j = (i + 1) % n, l = (k + 1) % sides;
      faces.push([i * sides + k, j * sides + k, j * sides + l, i * sides + l]);
    }
  });
  const body = { verts, faces }, [a, b, c] = faces[0].map((i) => verts[i]);
  if (b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p)).dot(a.n) < 0) body.faces = faces.map((f) => [...f].reverse());
  fur.push(paint(body, (p) => shade(SOFT.root, SOFT.tip, 0.15 + 0.6 * noise(V(p.x, p.y * 0.4, p.z), 150))));
  // Locks all along it, on every side but the one towards him.
  fur.push(tufts(Array.from({ length: count }, (_, i) => {
    const at = ((i + random()) / count) * n, j = Math.floor(at), t = at - j, a = (random() - 0.5) * 4.2, [here, next] = [j, (j + 1) % n];
    const mixed = (k) => edge[here][k].clone().lerp(edge[next][k], t), out = mixed('n').normalize(), n0 = out.clone().multiplyScalar(Math.cos(a)).add(V(0, Math.sin(a), 0)).normalize();
    return { p: mixed('p').addScaledVector(n0, radius * 0.85), n: n0, w: typeof w === 'function' ? w(edge[here]) : w, way: way({ n: n0 }, out) };
  }).filter(({ p }) => where(p)), look));
}
/** Darkness inside the end of a wrap, so that nobody looks through it past a bent knee or wrist. `edge` is the end's row of points, and `inwards` the way into the wrap. */
function lid(edge, inwards, w) {
  const middle = edge.reduce((sum, { p }) => sum.add(p), V()).divideScalar(edge.length), n = inwards.clone().negate(), c = hex(0x0f0b09), last = edge.length;
  const verts = [...edge.map(({ p }) => ({ p: p.clone().lerp(middle, 0.1).addScaledVector(inwards, 0.012), n, w, c })), { p: middle.addScaledVector(inwards, 0.04), n, w, c }];
  const [a, b] = verts, right = b.p.clone().sub(a.p).cross(verts[last].p.clone().sub(a.p)).dot(n) > 0;
  fur.push({ verts, faces: edge.map((_, i) => (right ? [i, (i + 1) % last, last] : [(i + 1) % last, i, last])) });
}
for (const s of ['r', 'l']) {
  const side = s === 'r' ? 1 : -1, elbow = bone(`lowerarm_${s}`).start, wrist = bone(`hand_${s}`).start, along = wrist.clone().sub(elbow);
  const at = (t) => elbow.clone().addScaledVector(along, t);
  const arm = solid(pick(whole, whole.faces.filter((f) => f.every((i) => Math.sign(whole.verts[i].p.x) === side && Math.abs(whole.verts[i].p.x) > 0.33))));
  const inwards = V(-side, 0.3, 0.2);
  const cuff = wraps(at(0.2), at(1), (t) => lerp(0.098, 0.066, t ** 0.8), arm, inwards, [0.1, -0.07, 0], [0.995, 0.505]);
  // What he wears there is the bracer of the arm in front of his eyes. This only says how thick that has to be, and where it ends.
  sleeves.push({ cuff, elbow, wrist });
  // A gold band near the top of each, which follows its slant.
  const edge = (t, by) => Array.from({ length: 22 }, (_, c) => { const u = 23, i = clamp(Math.floor(t * 7), 0, 6), f = t * 7 - i, p = cuff.verts[(i + 1) * u + c].p.clone().lerp(cuff.verts[(i + 2) * u + c].p, f), n = cuff.verts[(i + 1) * u + c].n; return { p: p.addScaledVector(n, by), n }; });
  const gild = goldRing(edge(0.13, 0.0015), 0.0095, 0.0045);
  for (const v of gild.verts) v.w = only(`lowerarm_${s}`);
  gold.push(gild);
  const axis = along.clone().normalize();
  spill(edge(0.02, -0.004), only(`lowerarm_${s}`), 3, (v) => axis.clone().multiplyScalar(-0.75).addScaledVector(v.n, 0.7), { length: 0.034, width: 0.005, ...SOFT });

  lid(edge(0.02, -0.006).filter((_, i) => i % 2), axis, only(`lowerarm_${s}`));

  const knee = bone(`calf_${s}`).start, ankle = bone(`foot_${s}`).start;
  const down = (y) => { const t = (knee.y - y) / (knee.y - ankle.y); return V(lerp(knee.x, ankle.x, t), y, lerp(knee.z, ankle.z, t) + 0.018 * (1 - t)); };
  const leg = solid(pick(whole, whole.faces.filter((f) => f.every((i) => Math.sign(whole.verts[i].p.x) === side && whole.verts[i].p.y < 0.5))));
  const greave = wraps(down(0.352), down(0.118), (t) => lerp(0.115, 0.086, Math.sin(Math.min(1, t * 1.25) * Math.PI / 2)), leg, V(-side, 0, 0.5), [0, 0, 0], [0.495, 0.005]);
  for (const v of greave.verts) v.w = only(`calf_${s}`);
  // Straps cross his instep and pass under the heel.
  const footSolid = solid(feet[s === 'r' ? 0 : 1]);
  const cross = [-0.5, 0.45].map((turn) => {
    const rows = wrapped(footSolid, V(ankle.x, 0.062, ankle.z - 0.035), V(Math.sin(turn) * 0.6, 0.8, -Math.cos(turn) * 0.6), V(Math.cos(turn), 0, Math.sin(turn)), { half: 0.02, count: 26, rows: 3, rounds: 14, limit: 0.2, raise: 0.006 });
    // It ends at the edges of his sole.
    const low = rows.findIndex((row) => row.some((v) => v.p.y < 0.008)), up = rows.findLastIndex((row) => row.some((v) => v.p.y < 0.008));
    return strapOf([...rows.slice(up), ...rows.slice(0, low + 1)], 0.008, footAt, false);
  });
  for (const m of cross) for (const v of m.verts) v.w = between(`foot_${s}`, `calf_${s}`, smoothstep(v.p.y, 0.09, 0.15));
  leather.push(greave, ...cross);
  // Fur spills over the top of the wraps on his shins, and out below them.
  const cut = (r) => greave.verts.slice(r * 23, r * 23 + 22).map((v) => ({ p: v.p, n: v.n.clone().setY(0).normalize() }));
  roll(cut(1).filter((_, i) => i % 2 === 0).map((v) => ({ p: v.p.clone().addScaledVector(v.n, -0.006).add(V(0, 0.004, 0)), n: v.n })), only(`calf_${s}`), 0.015, 205, (v, out) => v.n.clone().multiplyScalar(0.7).addScaledVector(out, 0.25).add(V(random() * 0.5 - 0.25, random() * 0.8 - 0.2, random() * 0.5 - 0.25)), { length: 0.032, width: 0.0068, ...SOFT });
  lid(cut(1).filter((_, i) => i % 2), V(0, -1, 0), only(`calf_${s}`));
  spill(cut(8), between(`calf_${s}`, `foot_${s}`, 0.4), 3, (v) => v.n.clone().multiplyScalar(0.5).add(V(0, -1, 0)), { length: 0.032, width: 0.007, ...SOFT });
}

// ---- Hands and bracers ----
const RIM = 23, { cuff: ring, elbow: high, wrist: low } = sleeves[0], armLine = low.clone().sub(high).normalize();
/** How thick the arm is with something round it, row by row from the elbow down, and how far from the wrist each row is. */
const thickness = Array.from({ length: 8 }, (_, r) => {
  const row = ring.verts.slice((r + 1) * RIM, (r + 1) * RIM + 22).map(({ p }) => p.clone().sub(low)), far = row.map((p) => -p.dot(armLine));
  return [far.reduce((a, b) => a + b) / 22, row.reduce((sum, p, i) => sum + p.addScaledVector(armLine, far[i]).length(), 0) / 22];
});
const rimAt = ring.verts.slice(RIM, RIM + 22).map(({ p }) => p), rimMiddle = rimAt.reduce((sum, p) => sum.add(p), V()).divideScalar(22), rimWay = rimAt[0].clone().sub(rimMiddle).cross(rimAt[5].clone().sub(rimMiddle)).normalize();
if (rimWay.dot(armLine) < 0) rimWay.negate();
const hands = bodyHands({
  bone, number: (name) => bone(name).index, within: (p) => p.clone().sub(rimMiddle).dot(rimWay),
  wide: (far) => { const k = clamp(thickness.findIndex(([at]) => at < far), 1, 7), [[a, r], [b, q]] = [thickness[k - 1], thickness[k]]; return lerp(q, r, (far - b) / (a - b)); },
});
for (const [name, { start, end }] of Object.entries(hands.places)) Object.assign(bones[bone(name).index], { position: start.toArray().map((x) => +x.toFixed(5)), end: end.toArray().map((x) => +x.toFixed(5)) });
fur.push(paint(hands.hair, () => hex(0x1f150f)));

// ---- Belt, strap and collar ----
const waistHold = between('pelvis', 'spine_01', 0.4), GIRDLE = V(0, 1.0406, -0.075), FALL = V(0, -0.198, -1).normalize();
/** Half the height of his belt, which broadens towards the buckle. `turn` goes once round him from the front. */
const broad = (turn) => 0.029 + 0.015 * Math.exp(-((Math.min(turn, 1 - turn) / 0.085) ** 2));
const waist = wrapped(trunkSolid, GIRDLE, FALL, V(1, 0, 0), { half: broad, count: 56, rows: 5, rounds: 60, raise: 0.017 });
const belt = strapOf(waist, 0.017, (long, s, i) => beltAt(1 - Math.abs(1 - (i / waist.length) * 2), s));
for (const v of belt.verts) v.w = waistHold;
gold.push(belt);
const buckle = badge(), FRONT_OF_BELT = waist[0][2].p;
for (const v of buckle.verts) { v.p.add(FRONT_OF_BELT).add(V(0, -0.004, 0)); v.w = waistHold; }
gold.push(buckle);

// From his left shoulder to his right hip, all the way round.
const slope = V(0.66, -0.75, 0).normalize(), strapLine = wrapped(trunkSolid, V(0.045, 1.232, -0.05), V(0, 0, -1), slope, { half: 0.039, count: 64, rows: 5, rounds: 40, raise: 0.007, sag: 0.5 });
const strap = cling(strapOf(strapLine, 0.008, strapAt(strapLine.reduce((sum, row, i) => sum + row[2].p.distanceTo(strapLine[(i + 1) % strapLine.length][2].p), 0))), skin);
cloth.push(strap);
const middles = strapLine.map((row) => ({ p: row[2].p, n: V().crossVectors(row[4].p.clone().sub(row[0].p), row[2].p).normalize() }));
strapLine.forEach((row, i) => {
  // The way the leather faces, from the points around.
  const next = strapLine[(i + 1) % strapLine.length][2].p.clone().sub(strapLine[(i + 63) % 64][2].p), n = V().crossVectors(next, row[4].p.clone().sub(row[0].p)).normalize();
  middles[i].n = n.dot(row[2].n) < 0 ? n.negate() : n;
});
const jewel = middles.filter(({ n }) => n.z < 0).reduce((a, b) => (Math.hypot(a.p.x + 0.052, a.p.y - 1.352) < Math.hypot(b.p.x + 0.052, b.p.y - 1.352) ? a : b));
let since = 0;
middles.forEach((v, i) => {
  since += i ? v.p.distanceTo(middles[i - 1].p) : 0;
  if (since < 0.062 || v.p.distanceTo(jewel.p) < 0.085 || v.p.y > 1.46) return;
  since = 0;
  gold.push(cling(stud(v.p.clone().addScaledVector(v.n, 0.001), v.n, 0.0088), skin));
});
const facing = jewel.n.clone().setY(jewel.n.y * 0.4 + 0.08).normalize();
const setting = emberSetting(), turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), facing);
for (const v of setting.verts) { v.p.applyQuaternion(turn).add(jewel.p).addScaledVector(facing, 0.004); v.n.applyQuaternion(turn); v.w = only('spine_03'); }
gold.push(setting);

// ---- Fur trim under the belt, and the fur shorts under the skirt ----
const shorts = clip(pick({ verts: points.map((p, i) => ({ p: p.clone(), w: new Map(weights[i]) })) }, groups['helper-tights']), (p) => Math.min(p.y - 0.66 - 0.02 * Math.sin(p.x * 60), GIRDLE.y + 0.198 * (p.z - GIRDLE.z) - 0.018 - p.y, 0.33 - Math.abs(p.x)));
normals(shorts);
for (const v of shorts.verts) v.p.addScaledVector(v.n, 0.012);
paint(shorts, (p) => shade(hex(0x261d1a), hex(0x120d0c), 0.8 * noise(V(p.x, p.y * 0.3, p.z), 70)));
fur.push(shorts);
fur.push(tufts(scatter(shorts, 150, (p) => (p.y < 0.73 ? 1 : p.y > 0.9 ? 0 : 0.35)).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.45).add(V(0, -1, 0)) })), { length: 0.075, width: 0.015, root: hex(0x1f1815), tip: hex(0x43342c), rings: [[0, 0.9], [0.45, 0.8]] }));
roll(waist.filter((_, i) => i % 2 === 0).map(([v]) => { const n = v.n.clone().setY(0).normalize(); return { p: v.p.clone().addScaledVector(n, -0.002).add(V(0, -0.021, 0)), n }; }), only('pelvis'), 0.021, 520, (v, out) => v.n.clone().multiplyScalar(0.5).addScaledVector(out, 0.45).add(V(random() * 0.6 - 0.3, -0.8, random() * 0.6 - 0.3)), { length: 0.05, width: 0.009, ...SOFT }, 6, ({ x, z }) => z > 0 || Math.abs(x) > 0.095);
const hair = growHair({ only, between }, null, simplify);
fur.push(...hair, chest.hair(skin, hex(0x3c2b22), hex(0x5a4335)));

// ---- Collar ----
for (const [s, side] of [['r', 1], ['l', -1]]) stone.push(slab(side, only(`mantle_${s}`)));
/** Two slabs of cut stone resting on his shoulders, open at the throat and down the spine. */
function slab(side, w) {
  const { inner, ridge, outer } = COLLAR, top = [...inner, ...ridge, ...outer].map((p) => V(...p)), I = (i) => i, R = (i) => inner.length + i, O = (i) => inner.length + ridge.length + i;
  const faces = [
    [I(0), I(1), R(0)], [I(1), R(1), R(0)], [I(1), I(2), R(1)], [I(2), I(3), R(2), R(1)], [I(3), I(4), R(3)], [I(3), R(3), R(2)], [I(4), I(5), R(3)],
    [I(0), R(0), O(0)], [R(0), O(1), O(0)], [R(0), O(2), O(1)], [R(0), R(1), O(2)], [R(1), O(3), O(2)], [R(1), O(4), O(3)],
    [R(1), R(2), O(4)], [R(2), O(5), O(4)], [R(2), O(6), O(5)], [R(2), R(3), O(6)], [R(3), O(7), O(6)], [R(3), I(5), O(7)],
  ];
  const rim = [I(0), O(0), O(1), O(2), O(3), O(4), O(5), O(6), O(7), I(5), I(4), I(3), I(2), I(1)];
  // The underside sits further in and lower, more so at the point over his shoulder.
  const under = top.map((p, i) => { const far = smoothstep(p.x, 0.25, 0.47); return p.clone().add(V(i < inner.length ? 0.004 : -0.012 - 0.075 * far, i < inner.length ? -0.02 : -0.024 - 0.034 * far, 0)); });
  const all = [...top, ...under], n = top.length, heart = V(0.24, 1.55, 0.02);
  const verts = [], cut = [], pale = hex(0xc6d4d8), dark = hex(0x5e7683);
  const facet = (corners, outwards, tints) => {
    const t = corners.map((p) => p.clone()), m = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).normalize();
    let c = tints;
    if (m.dot(outwards) < 0) { t.reverse(); m.negate(); c = [...tints].reverse(); }
    if (side < 0) { t.reverse(); c = [...c].reverse(); m.x *= -1; for (const p of t) p.x *= -1; }
    const first = verts.length;
    t.forEach((p, i) => verts.push({ p, n: m, w, c: c[i] }));
    for (let k = 1; k + 1 < t.length; k++) cut.push([first, first + k, first + k + 1]);
  };
  const tone = (p, by) => shade(SLATE, dark, by + 0.35 * noise(p, 9));
  for (const f of faces) {
    const [a, b, c] = f.map((i) => all[i]), n0 = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    // The wide facets lean different ways, and each has its own shade.
    const own = 0.7 * (noise(a.clone().add(b).add(c), 5) - 0.5);
    facet(f.map((i) => all[i]), V(0.2, 1, 0), f.map((i) => tone(all[i], 0.12 + 0.25 * Math.abs(n0.z) + own)));
    facet(f.map((i) => all[i + n]), V(-0.2, -1, 0), f.map(() => dark));
  }
  const sides = rim.map((a, i) => all[a].clone().add(all[rim[(i + 1) % rim.length]]).multiplyScalar(0.5).sub(heart));
  // A narrow worn edge catches the light between the top and the cut side. It stands out a little, by the same at each corner for both sides.
  const worn = rim.map((a, i) => all[a].clone().lerp(all[a + n], 0.16).addScaledVector(sides[i].clone().normalize().add(sides.at(i - 1).clone().normalize()).normalize(), 0.0022));
  rim.forEach((a, i) => {
    const j = (i + 1) % rim.length, b = rim[j], out = sides[i], [p, q, r, t, m, k] = [all[a], all[b], all[b + n], all[a + n], worn[i], worn[j]];
    facet([p, q, k, m], out, [pale, pale, pale, pale]);
    facet([m, k, r, t], out, [tone(m, 0.3), tone(k, 0.3), tone(r, 0.65), tone(t, 0.65)]);
  });
  return { verts, faces: cut };
}

/**
 * The lower edge of his belt, from the front once round him past his right: where it is, and how much further out his seat and
 * thighs reach under it, at every 5 cm down to 25 cm.
 */
const under = solid(join(shorts, pick(whole, whole.faces.filter((f) => f.every((i) => whole.verts[i].p.y < 0.95 && whole.verts[i].p.y > 0.6 && Math.abs(whole.verts[i].p.x) < 0.33)))));
const hips = waist.map((row) => {
  const { p, n } = row[0], out = n.clone().setY(0).normalize(), far = [];
  for (let k = 1; k <= 5; k++) {
    // From far outside back towards him.
    const from = p.clone().addScaledVector(out, 0.3).setY(p.y - 0.05 * k), hit = reach(under, from, out.clone().negate(), 0.45);
    far.push(+Math.max(0, hit === null ? 0 : 0.3 - hit).toFixed(4));
  }
  return [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4), ...far];
});
writeModel(new URL('tusk.bin', OUT), { bones, hips, jewel: { at: jewel.p.clone().addScaledVector(facing, 0.005).toArray(), facing: facing.toArray() } }, {
  flesh, fur: join(...fur), leather: join(...leather), cloth: join(...cloth), gold: join(...gold), hands: hands.skin, bracers: hands.worn, stone: join(...stone), horn: join(...claws, ...ivory), eyes: join(...eyes),
});
if (process.env.ONLY !== 'tusk') writeModel(new URL('boar.bin', OUT), ...(await import('./sculpt-boar.mjs')).buildBoar());

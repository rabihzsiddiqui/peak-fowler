// Shapes the bird Kestrel turns into, and writes src/assets/bird/bird.bin. A small falcon in her own colours: the V of
// her fringe and her swept spikes on its head, white and blue on its breast, and wings in the violet of her cape.
// Run: node tools/bake-bird.mjs
// Lengths are in metres. It flies towards -z with the middle of its body at the origin, so its right wing is +x.
// At rest the wings are wide open. Every long feather has its own bone, so the wings can fold like a real bird's.
import * as THREE from 'three';
import { ball, bar, blend, gradient, mesh as clay, pair, path } from './clay.mjs';
import { birdEyes } from './bird-eyes.mjs';
import { gild } from './gilding.mjs';
import { join, normals, writeModel } from './mesh.mjs';
import { simplify } from './simplify.mjs';
import { cone, hex, mix, noise, paint, random, scatter, V } from './tusk-parts.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const HAIR = hex(0x2c5fd6), LIGHT = hex(0x6fa4fb), ENDS = hex(0x3fb2ee), BLUE = hex(0x2032b4), NAVY = hex(0x10174f), WHITE = hex(0xe9e7f2), SILVER = hex(0x9fabd8);
const BEAK = hex(0xd2a765), DARK = hex(0x3b2c2a);
const radians = (degrees) => (degrees * Math.PI) / 180;

// ---- Bones ----
const bones = [], number = new Map();
function bone(name, parent, position, end) {
  number.set(name, bones.length);
  bones.push({ name, parent: parent ? number.get(parent) : -1, position: position.toArray(), end: end.toArray() });
}
const only = (name) => new Map([[number.get(name), 1]]);
bone('body', null, V(0, 0, 0), V(0, 0, 0.2));
bone('head', 'body', V(0, 0.035, -0.23), V(0, 0.06, -0.42));
bone('tail', 'body', V(0, 0.015, 0.22), V(0, 0.01, 0.6));

// ---- Feathers ----
/**
 * One feather: a thin leaf that curves over its shaft. `along` is the way it grows and `up` the way its face looks.
 * `lead` narrows the side that meets the wind, and `point` runs from 1 for a sharp tip to 3 for a round one.
 * `color` takes how far along the feather a spot is, and how far across from -1 to 1.
 */
function feather({ at, along, up, length, width, w, color, lead = 1, point = 2, droop = 0.05, camber = 0.35, rows = 5, columns = 2, full = 0.35 }) {
  const d = along.clone().normalize(), n = up.clone().addScaledVector(d, -up.dot(d)).normalize(), side = V().crossVectors(d, n);
  const verts = [], faces = [], tone = 0.92 + random() * 0.16;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const half = width * (t < full ? lerp(0.4, 1, Math.sin((t / full) * Math.PI / 2)) : (1 - ((t - full) / (1 - full)) ** (point * 1.3)) ** (1 / point));
    for (let c = 0; c <= columns; c++) {
      const s = (c / columns) * 2 - 1, x = s * half * (s < 0 ? lead : 1);
      const p = at.clone().addScaledVector(d, length * t).addScaledVector(side, x).addScaledVector(n, -camber * Math.abs(x) * Math.abs(s) - droop * length * t * t);
      verts.push({ p, w: typeof w === 'function' ? w(t) : w, uv: [s / 2 + 0.5, t], c: color(t, s, p).map((v) => v * tone) });
      if (r < rows && c < columns) { const i = r * (columns + 1) + c; faces.push([i, i + 1, i + columns + 2, i + columns + 1]); }
    }
  }
  const m = { verts, faces };
  normals(m);
  return m;
}

// ---- Body ----
const torso = blend(0.07,
  ball([0, -0.004, 0.01], [0.096, 0.084, 0.215]), ball([0, -0.017, -0.12], [0.094, 0.094, 0.13]), ball([0, 0.012, 0.18], [0.062, 0.046, 0.15]),
  bar([0, 0.012, -0.18], [0, 0.055, -0.3], 0.076, 0.066), pair(ball([0.074, 0.035, -0.1], [0.042, 0.04, 0.1])));
const thighs = pair(ball([0.046, -0.068, 0.09], [0.03, 0.03, 0.07], [-0.25, 0, 0]));
const skull = blend(0.03,
  ball([0, 0.076, -0.328], [0.071, 0.069, 0.082]), ball([0, 0.058, -0.375], [0.04, 0.036, 0.045]), pair(ball([0.05, 0.05, -0.335], [0.032, 0.036, 0.05])),
  pair(path([[0.03, 0.093, -0.398, 0.006], [0.054, 0.108, -0.372, 0.0105], [0.066, 0.1, -0.33, 0.009]])));
const shape = blend(0.03, torso, thighs, skull);
const skin = clay(shape, [-0.16, -0.17, -0.45], [0.16, 0.17, 0.35], 0.0105);
const EYE = V(0.0605, 0.083, -0.373), BILL = V(0, 0.06, -0.42);
const toEye = (p) => Math.hypot(Math.abs(p.x) - EYE.x, p.y - EYE.y, p.z - EYE.z);
const follow = (p) => {
  const head = 1 - smoothstep(p.z, -0.285, -0.2), tail = smoothstep(p.z, 0.19, 0.27);
  return new Map([[0, 1 - head - tail], [1, head], [2, tail]]);
};
for (const v of skin.verts) v.w = follow(v.p);

/** Moves a place onto a surface, and gives the way out of it there. */
function settle(surface, at) {
  const p = at.clone(), n = V(), e = 0.0008;
  for (let i = 0; i < 12; i++) p.addScaledVector(gradient(surface, p, n, e), (-surface(p.x, p.y, p.z) * 2 * e) / n.lengthSq());
  return { p, n: gradient(surface, p, n, e).clone().normalize() };
}
/** Lifts what would sink into a surface that curves up under a feather, as at the back of the neck, until it lies on it. */
function lay(m, surface, rise) {
  const n = V();
  let moved = false;
  for (const v of m.verts) for (let i = 0; i < 6; i++) {
    const slope = gradient(surface, v.p, n, 0.0008).length() / 0.0016, short = rise * v.uv[1] + 0.0004 - surface(v.p.x, v.p.y, v.p.z) / slope;
    if (short < 0.0001) break;
    v.p.addScaledVector(n.normalize(), short);
    moved = true;
  }
  if (moved) normals(m);
  return m;
}
/** A smooth line over a surface through places near it, `lift` above it. */
const over = (surface, places, lift, weights, count) => new THREE.CatmullRomCurve3(places, false, 'centripetal').getSpacedPoints(count).map((at) => {
  const { p, n } = settle(surface, at);
  return { p: p.addScaledVector(n, typeof lift === 'function' ? lift(p) : lift), n, w: weights(p) };
});
/** The same with straight lines around a closed shape. */
const around = (surface, places, lift, weights, count = 4) => places.flatMap((a, i) => {
  const line = over(surface, [a, places[(i + 1) % places.length]], lift, weights, count);
  return line.slice(0, -1);
});

/** The blue panel on its breast: how far it is from its throat to its tail, and half as wide there. */
const PANEL = [[-0.29, 0], [-0.25, 0.028], [-0.205, 0.045], [-0.155, 0.044], [-0.09, 0.028], [-0.02, 0]];
const panel = (z) => {
  const i = PANEL.findIndex(([at]) => at > z);
  return i < 1 ? -1 : lerp(PANEL[i - 1][1], PANEL[i][1], (z - PANEL[i - 1][0]) / (PANEL[i][0] - PANEL[i - 1][0]));
};

// Her gem is set into the panel. Places on it are across and up towards the throat.
const jewel = settle(shape, V(0, -0.06, -0.21)), upwards = V(0, 1, 0).addScaledVector(jewel.n, -jewel.n.y).normalize();
/** Where a place is on the jewel's plane, if it is near it. */
const onJewel = (p) => { const d = p.clone().sub(jewel.p); return [d.x, d.dot(upwards), d.dot(jewel.n)]; };
/** Whether the gem and its gold cover a place. */
const underJewel = (p) => {
  const [x, y, h] = onJewel(p), a = Math.abs(x);
  return h > -0.02 && (a / 0.029 + Math.abs(y) / 0.038 < 1 || (y < 0 && y > -0.06 && a < Math.min(0.021, (y + 0.063) * 0.7)) || (y > 0 && y < 0.052 && a < 0.0075));
};

/** The colour of a place on its body: blue above, white below, with the blue panel of her dress on the breast, made wider by `more`. */
function coat(p, more = 0) {
  const a = Math.abs(p.x);
  const edge = p.z < -0.26 ? 0.055 + 0.25 * (p.z + 0.4) * smoothstep(-p.z, 0.26, 0.3) : lerp(-0.012, 0.0, smoothstep(p.z, 0.05, 0.2));
  const above = smoothstep(p.y - edge, -0.012, 0.012);
  const back = mix(mix(HAIR, BLUE, 0.55 * noise(p, 14)), BLUE, 0.6 * smoothstep(p.z, 0.02, 0.2));
  let below = mix(WHITE, SILVER, 0.3 * noise(p, 16) + 0.35 * smoothstep(p.z, 0.08, 0.24));
  below = mix(below, BLUE, 1 - smoothstep(a - panel(p.z) - more, -0.002, 0.004));
  let c = mix(below, back, above);
  // A dark line runs from the eye down the cheek, as on a real kestrel, and her eye shadow above it.
  const streak = Math.max(Math.abs(a - 0.066 - (0.083 - p.y) * 0.05) * 0.6, Math.abs(p.z + 0.372 - (0.083 - p.y) * 0.45)) - 0.0125;
  if (p.z < -0.28 && p.y < 0.09 && p.y > 0.0) c = mix(NAVY, c, smoothstep(streak, -0.003, 0.004));
  // Dusky behind the eye, like the outer corners of her own.
  return mix(NAVY, c, smoothstep(Math.hypot(a - EYE.x, p.y - EYE.y - 0.004, p.z - EYE.z - 0.02), 0.012, 0.026));
}
/** The skin beneath. Its blue reaches under the gold around the panel. */
const under = (p) => mix(coat(p, 0.007), NAVY, 0.25);
const { from: fromEye, around: byLids, ...sight } = birdEyes(shape, EYE, V(0.86, 0.04, -0.62), under);
paint(skin, under);
for (const v of skin.verts) v.uv = [0.3, 0.5];

const plumes = [], dyed = [], gold = [];
/** Trims a feather's edge from this row out to its tip. */
const gilded = (m, columns, from, look) => {
  const row = columns + 1, rows = m.verts.length / row - 1, lines = [0, columns].map((c) => Array.from({ length: rows - from }, (_, i) => m.verts[(from + i) * row + c]));
  const line = [...lines[0], m.verts[rows * row + columns / 2], ...lines[1].reverse()], out = m.verts[(rows - 1) * row + columns / 2].n;
  gold.push(gild(line.map(({ p, w }) => ({ p: p.clone().addScaledVector(out, look.lift ?? 0.0008), n: out, w })), { shape: [0, 1, 1, 1, 1, 1, 0], ...look }));
};
const places = scatter(skin, 1750, (p) => {
  if (toEye(p) < 0.0215 || Math.hypot(p.x, p.y - 0.06, p.z + 0.425) < 0.021) return 0;
  return lerp(1, 0.42, smoothstep(p.z, -0.27, -0.12));
}, 0.0088);
for (const { p, n } of places) {
  const head = 1 - smoothstep(p.z, -0.3, -0.16);
  const flow = V(p.x * 0.8 * head, (p.y - 0.06) * 0.8 * head, lerp(1, 0.35, head * smoothstep(-n.z, 0.3, 0.9)));
  // Those at its rump point back over the tail.
  const along = flow.addScaledVector(n, -flow.dot(n) * (1 - smoothstep(n.z, 0.4, 0.8))).normalize().addScaledVector(n, 0.13 * (1 - smoothstep(n.z, 0.4, 0.8)));
  const size = lerp(1, 0.4, head) * lerp(0.72, 1, smoothstep(p.z, -0.42, -0.36)), base = coat(p);
  const white = base[0] > 0.6;
  const one = lay(feather({
    at: p.clone().addScaledVector(n, 0.0005), along, up: n, length: 0.062 * size * (0.85 + random() * 0.3), width: 0.0185 * size, w: follow(p), point: 2.2, droop: 0.06, rows: 3,
    color: (t, s) => {
      const tip = smoothstep(t, 0.55, 0.95);
      const c = mix(mix(base, NAVY, 0.45 * (1 - smoothstep(t, 0, 0.6))), white ? SILVER : LIGHT, (white ? 0.55 : 0.32) * tip);
      return white && head < 0.5 && p.y < -0.02 ? mix(c, HAIR, 0.7 * smoothstep(t, 0.72, 0.9) * (1 - smoothstep(t, 0.95, 1)) * (Math.abs(s) < 0.9 ? 1 : 0.4)) : c;
    },
  }), shape, 0.004 * size);
  // None lies over its eyes and lids, over the gem, or across the edge of the panel.
  const inside = Math.abs(p.x) < panel(p.z);
  if (one.verts.every((v) => fromEye(v.p) > 5 && !underJewel(v.p) && (p.y > 0 || Math.abs(Math.abs(v.p.x) - panel(v.p.z)) < 0.003 || Math.abs(v.p.x) < panel(v.p.z) === inside))) plumes.push(one);
}

// Feathers cover the skin, so it can be plain, and a little deeper. Only around the eyes, the beak and the panel does it show.
const beneath = simplify(skin, 0.0007, (p) => (toEye(p) < 0.03 ? 8 : 1));
for (const v of beneath.verts) v.p.addScaledVector(v.n, -0.0022 * smoothstep(Math.min(toEye(v.p), v.p.distanceTo(BILL), v.p.y > -0.03 ? 1 : v.p.distanceTo(jewel.p) - 0.04), 0.03, 0.045));
plumes.push(beneath);

// The V of her fringe lies over its brow, and her swept spikes make the crest, lighter towards the ends like her hair.
const headOnly = only('head');
const lock = (at, along, up, length, width, bend, from, to, extra = {}) => plumes.push(feather({
  at, along, up, length, width, w: headOnly, point: 1.15, droop: bend, camber: 0.55, rows: 9, columns: 4, full: 0.32,
  color: (t, s) => mix(mix(mix(from, to, t), s > 0 ? LIGHT : BLUE, 0.22 + 0.15 * Math.abs(s)), ENDS, 0.6 * smoothstep(t, 0.55, 1)), ...extra,
}));
lock(V(0, 0.154, -0.315), V(0, -0.12, -1), V(0, 1, -0.2), 0.105, 0.0175, 0.3, HAIR, LIGHT);
for (const s of [-1, 1]) lock(V(s * 0.016, 0.152, -0.32), V(s * 0.3, -0.16, -1), V(s * 0.4, 1, -0.2), 0.086, 0.015, 0.3, HAIR, LIGHT);
for (const s of [-1, 1]) {
  lock(V(s * 0.012, 0.15, -0.35), V(s * 0.55, 0.02, 1), V(s * 0.35, 1, 0), 0.13, 0.026, 0.1, BLUE, HAIR);
  lock(V(s * 0.03, 0.143, -0.325), V(s * 0.5, 0.3, 1), V(s * 0.6, 0.9, 0), 0.185, 0.023, -0.05, BLUE, LIGHT);
  lock(V(s * 0.05, 0.122, -0.31), V(s * 0.72, 0.08, 1), V(s * 0.9, 0.7, 0), 0.165, 0.021, -0.04, BLUE, LIGHT);
  lock(V(s * 0.062, 0.095, -0.3), V(s * 0.55, -0.1, 1), V(s, 0.35, 0), 0.12, 0.018, 0.02, BLUE, HAIR);
}
lock(V(0, 0.15, -0.32), V(0, 0.18, 1), V(0, 1, 0), 0.17, 0.026, 0.02, BLUE, HAIR);

// ---- Wings ----
const fans = [];
/** Feathers whose colour the game dyes are stored as shades of grey. */
const grey = (x) => [x, x, x * 1.02];
for (const side of [1, -1]) {
  const N = side > 0 ? 'r' : 'l', at = (x, y, z) => V(side * x, y, z);
  const S = at(0.09, 0.047, -0.115), E = at(0.205, 0.056, -0.04), W = at(0.385, 0.056, -0.15), T = at(0.5, 0.05, -0.118);
  bone(`arm_${N}`, 'body', S, E);
  bone(`fore_${N}`, `arm_${N}`, E, W);
  bone(`hand_${N}`, `fore_${N}`, W, T);

  // The arm itself, covered in small scales.
  const limb = path([[S.x * 0.75, S.y - 0.004, S.z + 0.01, 0.03], [E.x, E.y, E.z, 0.021], [W.x, W.y, W.z, 0.0165], [T.x, T.y, T.z, 0.007]], 0.03);
  const box = [Math.min(S.x * 0.75, T.x) - 0.05, Math.max(S.x * 0.75, T.x) + 0.05];
  const arm = clay((x, y, z) => limb(x, y * 1.35 - 0.018, z), [box[0], 0, -0.2], [box[1], 0.1, 0.03], 0.0085);
  const bend = ({ x }) => {
    const a = Math.abs(x), fore = smoothstep(a, 0.17, 0.235), hand = smoothstep(a, 0.36, 0.41);
    return new Map([[number.get(`arm_${N}`), 1 - fore], [number.get(`fore_${N}`), fore * (1 - hand)], [number.get(`hand_${N}`), hand]]);
  };
  for (const v of arm.verts) { v.w = bend(v.p); v.uv = [0.3, 0.5]; }
  paint(arm, (p) => mix(p.y > 0.05 ? BLUE : SILVER, NAVY, 0.3));
  plumes.push(simplify(arm, 0.0006));
  for (const { p, n } of scatter(arm, 460, () => 1, 0.0056)) {
    // They grow backwards, and at the front of the wing over or under it.
    const top = n.y > -0.25, front = smoothstep(-n.z, 0.35, 0.9), along = V(side * 0.35, 0, 1).addScaledVector(V(side * 0.3, top ? 1 : -1, 0), front);
    // Those at the back of its underside would grow up through the wing.
    if (!top && n.z > 0.2) continue;
    plumes.push(feather({
      at: p, along: along.addScaledVector(n, 0.05 - along.dot(n)), up: n, length: lerp(0.03, 0.012, front) * (0.85 + random() * 0.3), width: lerp(0.0115, 0.009, front), w: bend(p), point: 2.4, rows: 3,
      color: (t) => mix(mix(top ? HAIR : WHITE, NAVY, 0.4 * (1 - t)), top ? LIGHT : SILVER, 0.55 * smoothstep(t, 0.5, 1)),
    }));
  }

  // Gold runs along the front of the wing, with a thorn at the wrist.
  const armour = (x, y, z) => limb(x, y * 1.35 - 0.018, z);
  gold.push(gild(over(armour, [at(0.17, 0.085, -0.09), at(0.21, 0.085, -0.075), at(0.3, 0.085, -0.13), at(0.375, 0.085, -0.18), at(0.44, 0.075, -0.16), at(0.505, 0.07, -0.13)], 0.0062, bend, 40), { width: 0.0078, height: 0.0034, shape: [0, 0.8, 1, 1, 1.3, 1, 0.8, 0] }));
  gold.push(gild(over(armour, [at(0.372, 0.085, -0.177), at(0.37, 0.09, -0.16), at(0.358, 0.085, -0.142)], 0.0066, bend, 8), { width: 0.01, height: 0.0034, shape: [1, 0.7, 0] }));

  // Flight feathers. `turn` is the angle from straight back towards the wing tip.
  const flights = [];
  for (let i = 0; i < 3; i++) flights.push({ name: `t${i}`, parent: 'arm', root: S.clone().lerp(E, 0.3 + i * 0.27), turn: 1 + i * 3, length: 0.17 + i * 0.017, width: 0.03, inner: true });
  for (let i = 0; i < 9; i++) flights.push({ name: `s${i}`, parent: 'fore', root: E.clone().lerp(W, (i + 0.4) / 9), turn: 8 + i * 0.9, length: 0.215 + i * 0.004, width: 0.0245, inner: true });
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    flights.push({ name: `p${i}`, parent: 'hand', root: W.clone().lerp(T, (i + 0.4) / 10), turn: 17 + 58 * t ** 1.12, length: [0.25, 0.258, 0.268, 0.282, 0.298, 0.314, 0.328, 0.338, 0.338, 0.31][i], width: lerp(0.0245, 0.0165, t), t });
  }
  flights.forEach(({ name, parent, root, turn, length, width, inner, t = 0 }, k) => {
    // Each feather lies a little under its neighbour nearer the body.
    root.y += 0.006 - k * 0.0011;
    const a = radians(turn), along = V(side * Math.sin(a), 0, Math.cos(a)), up = V(0, 1, 0);
    const id = `${name}_${N}`;
    bone(id, `${parent}_${N}`, root, root.clone().addScaledVector(along, length));
    fans.push({ bone: id, side, turn: a });
    const w = only(id), lead = inner ? 0.8 : lerp(0.75, 0.42, t);
    // The narrow side faces the wing tip, so it is on the left of one wing and on the right of the other.
    const front = (s) => s * side;
    const add = (list, spec) => list[list.push(feather({ w, up, along, ...spec })) - 1];
    const long = feather({
      at: root, along, up, length, width, w, lead: side > 0 ? lead : 1, point: inner ? 2 : lerp(1.7, 1.25, t), droop: 0.035, camber: 0.22, rows: 12, columns: 4, full: inner ? 0.4 : 0.5,
      color: (u, s) => grey(clamp(0.92 - 0.6 * smoothstep(u, 0.62, 1) * (inner ? 0.5 : 1) - 0.25 * (1 - smoothstep(u, 0.1, 0.45)) + 0.14 * front(-s) * (1 - u), 0.12, 1)),
    });
    if (side < 0) for (const v of long.verts) if (v.uv[0] > 0.5) { const middle = root.clone().addScaledVector(along, v.p.clone().sub(root).dot(along)); v.p.x = lerp(middle.x, v.p.x, lead); v.p.z = lerp(middle.z, v.p.z, lead); }
    dyed.push(long);
    // Rows of coverts over the roots, above in blue with gold along the tips, like the panels of her skirt, and pale ones below.
    const ahead = V(0, 0, -0.012);
    gilded(add(plumes, {
      at: root.clone().add(V(0, 0.0055, 0)), length: length * (inner ? 0.5 : 0.4), width: width * (inner ? 1.3 : 1.12), point: 1.9, droop: 0.05, camber: 0.3, rows: 9, columns: 2,
      color: (u) => mix(mix(BLUE, NAVY, 0.5 * (1 - u)), HAIR, 0.5 * smoothstep(u, 0.4, 0.85)),
    }), 2, 6, { width: 0.0046, height: 0.002 });
    for (const [lift, share, shift, from, to] of [[0.0105, 0.31, 1, HAIR, LIGHT], [0.0145, 0.2, 2, HAIR, LIGHT]]) {
      add(plumes, {
        at: root.clone().add(V(0, lift, 0)).addScaledVector(ahead, shift * 0.6), length: length * share, width: width * 0.98, point: 2.4, droop: 0.06, camber: 0.35, rows: 4,
        color: (u) => mix(mix(from, BLUE, 0.6 * (1 - u)), to, 0.75 * smoothstep(u, 0.55, 1)),
      });
    }
    // Blue on the back of the pale ones, for where they show between the others from above.
    add(plumes, {
      at: root.clone().add(V(0, -0.0045, -0.004)), up: V(0, -1, 0), length: length * 0.48, width: width * 1.2, point: 2.3, droop: -0.02, rows: 4, full: 0.2,
      color: (u) => mix(BLUE, NAVY, 0.55 * (1 - u)),
    });
    add(plumes, {
      at: root.clone().add(V(0, -0.0065, 0)), up: V(0, -1, 0), length: length * 0.46, width: width * 1.1, point: 2.4, droop: -0.02, rows: 5,
      color: (u) => mix(mix(WHITE, SILVER, 0.7 * (1 - u)), HAIR, 0.55 * smoothstep(u, 0.8, 0.95)),
    });
    add(plumes, {
      at: root.clone().add(V(0, -0.0105, -0.006)), up: V(0, -1, 0), length: length * 0.26, width: width * 1.05, point: 2.4, droop: -0.02, rows: 4,
      color: (u) => mix(WHITE, SILVER, 0.6 * (1 - u)),
    });
  });
}

// ---- Tail: a fan of ten, and two long streamers cut like the tails of her cape ----
for (let i = 0; i < 10; i++) {
  const s = (i - 4.5) / 4.5, a = radians(19 * s), root = V(s * 0.03, 0.012 - Math.abs(s) * 0.008, 0.245), along = V(Math.sin(a), 0, Math.cos(a));
  const id = `r${i}`, length = 0.335 - 0.05 * s * s;
  bone(id, 'tail', root, root.clone().addScaledVector(along, length));
  fans.push({ bone: id, side: 0, turn: a });
  const middle = Math.abs(s) < 0.4;
  const one = feather({
    at: root, along, up: V(s * 0.15, 1, 0), length, width: 0.0245, w: only(id), point: 1.9, droop: 0.03, camber: 0.2, rows: 10, columns: 4, full: 0.55,
    color: middle
      ? (u) => mix(mix(mix(BLUE, HAIR, u), NAVY, smoothstep(u, 0.72, 0.78) * (1 - smoothstep(u, 0.86, 0.9))), LIGHT, 0.9 * smoothstep(u, 0.88, 0.94))
      : (u) => grey(clamp(0.8 - 0.55 * smoothstep(u, 0.7, 0.76) * (1 - smoothstep(u, 0.88, 0.92)) + 0.2 * smoothstep(u, 0.9, 0.95), 0.1, 1)),
  });
  (middle ? plumes : dyed).push(one);
  gilded(one, 4, 7, { width: 0.0046, height: 0.002 });
}
for (const side of [1, -1]) {
  const N = side > 0 ? 'r' : 'l', LONG = 0.66, STEPS = 5, a = radians(7 * side), along = V(Math.sin(a), 0, Math.cos(a)), root = V(side * 0.02, 0.004, 0.27);
  const spot = (i) => root.clone().addScaledVector(along, (LONG * i) / STEPS);
  for (let i = 0; i < STEPS; i++) bone(`stream${i}_${N}`, i ? `stream${i - 1}_${N}` : 'tail', spot(i), spot(i + 1));
  const w = (t) => {
    const x = clamp(t * STEPS - 0.5, 0, STEPS - 1), k = Math.min(STEPS - 2, Math.floor(x)), f = smoothstep(x - k, 0, 1);
    return new Map([[number.get(`stream${k}_${N}`), 1 - f], [number.get(`stream${k + 1}_${N}`), f]]);
  };
  const m = feather({
    at: root, along, up: V(0, 1, 0), length: LONG, width: 0.027, w, point: 1.3, droop: 0.02, camber: 0.25, rows: 30, columns: 4, full: 0.72,
    color: (u) => grey(clamp(0.55 + 0.45 * smoothstep(u, 0.35, 0.8), 0.1, 1)),
  });
  // Slender along most of its length, with a broad blade at the end.
  for (const v of m.verts) { const c = root.clone().addScaledVector(along, v.p.clone().sub(root).dot(along)), k = lerp(0.42, 1, smoothstep(v.uv[1], 0.4, 0.75)); v.p.x = lerp(c.x, v.p.x, k); }
  dyed.push(m);
  normals(m);
  gilded(m, 4, 22, { width: 0.0056, height: 0.0024 });
}

// ---- Beak, eyes, feet and gold ----
const headed = (m) => { for (const v of m.verts) v.w = headOnly; return m; };
const horn = [];
const beak = blend(0.006, ball([0, 0.062, -0.41], [0.021, 0.018, 0.026]), path([[0, 0.066, -0.42, 0.015], [0, 0.06, -0.44, 0.0115], [0, 0.048, -0.4535, 0.0075], [0, 0.032, -0.457, 0.0035], [0, 0.023, -0.4545, 0.0014]], 0.01));
const jaw = path([[0, 0.047, -0.4, 0.013], [0, 0.043, -0.422, 0.0085], [0, 0.0395, -0.437, 0.004]], 0.01);
horn.push(headed(paint(clay((x, y, z) => Math.min(beak(x * 1.15, y, z), jaw(x, y, z)), [-0.045, 0, -0.485], [0.045, 0.1, -0.375], 0.0036), (p) => {
  const c = mix(BEAK, DARK, 0.85 * smoothstep(-p.z - 0.6 * (p.y - 0.06), 0.448, 0.474));
  return mix(DARK, c, smoothstep(Math.min(Math.abs(Math.hypot(Math.abs(p.x) - 0.0125, p.y - 0.07, (p.z + 0.428) * 0.8)), 1), 0.002, 0.004));
})));

// ---- Legs: they hang straight down at rest, with the toes flat. The game folds them back to fly and runs on them ----
const DRUM = 0.125, SHANK = 0.125;
for (const s of [1, -1]) {
  const N = s > 0 ? 'r' : 'l', hip = V(s * 0.051, -0.035, 0.055), heel = hip.clone().add(V(0, -DRUM, 0)), sole = heel.clone().add(V(0, -SHANK, 0));
  bone(`drum_${N}`, 'body', hip, heel);
  bone(`shank_${N}`, `drum_${N}`, heel, sole);
  bone(`foot_${N}`, `shank_${N}`, sole, sole.clone().add(V(0, 0, -0.06)));
  const joint = (upper, lower, middle) => (p) => { const t = smoothstep(middle - p.y, -0.012, 0.012); return new Map([[number.get(`${upper}_${N}`), 1 - t], [number.get(`${lower}_${N}`), t]]); };

  // A feathered thigh, full at the top and slim at the heel.
  const limb = path([[hip.x, hip.y, hip.z, 0.034], [hip.x, hip.y - 0.045, hip.z - 0.004, 0.032], [hip.x, hip.y - 0.09, hip.z, 0.019], [hip.x, heel.y + 0.012, hip.z, 0.0105]], 0.02);
  const thigh = clay(limb, [hip.x - 0.05, heel.y - 0.01, hip.z - 0.05], [hip.x + 0.05, hip.y + 0.045, hip.z + 0.05], 0.0085);
  for (const v of thigh.verts) { v.w = only(`drum_${N}`); v.uv = [0.3, 0.5]; }
  paint(thigh, () => mix(SILVER, NAVY, 0.25));
  plumes.push(simplify(thigh, 0.0006));
  for (const { p, n } of scatter(thigh, 130, (q) => (q.y < hip.y ? 1 : 0), 0.0085)) {
    plumes.push(feather({
      at: p, along: V(0, -1, 0.25).addScaledVector(n, 0.12), up: n, length: 0.032 * (0.85 + random() * 0.3), width: 0.011, w: only(`drum_${N}`), point: 2.2, rows: 3,
      color: (t) => mix(mix(WHITE, SILVER, 0.7 * (1 - t)), HAIR, 0.5 * smoothstep(t, 0.75, 0.95)),
    }));
  }
  const shin = cone([heel.clone().add(V(0, 0.022, 0)), heel, heel.clone().lerp(sole, 0.5), sole.clone().add(V(0, 0.006, 0))], [0.0095, 0.0105, 0.0075, 0.0085], BEAK, BEAK);
  for (const v of shin.verts) v.w = v.p.y > sole.y + 0.03 ? joint('drum', 'shank', heel.y)(v.p) : joint('shank', 'foot', sole.y + 0.008)(v.p);
  horn.push(shin);
  // Three toes ahead and one behind, each arched and ending in a claw.
  for (const [x, z] of [[0.6, -0.8], [0, -1], [-0.6, -0.8], [0.1, 0.62]]) {
    const way = V(s * x, 0, z), at = (far, up) => sole.clone().addScaledVector(way, far).add(V(0, up, 0));
    const toe = [
      cone([at(0, 0.008), at(0.022, 0.013), at(0.044, 0.007), at(0.058, 0.007)], [0.0085, 0.0075, 0.0072, 0.0058], BEAK, BEAK),
      cone([at(0.054, 0.008), at(0.068, 0.011), at(0.079, 0.001)], [0.0055, 0.0042, 0.0006], DARK, DARK),
    ];
    for (const v of toe.flatMap((m) => m.verts)) v.w = only(`foot_${N}`);
    horn.push(...toe);
  }
  // A gold ring on each leg, as on her wrists, drawn down to a point in front.
  const cuff = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, n = V(Math.sin(a), 0, -Math.cos(a)); return { p: heel.clone().lerp(sole, 0.4).add(V(0, -0.012 * Math.max(0, 1 - Math.min(i, 24 - i) / 4), 0)).addScaledVector(n, 0.0098), n, w: only(`shank_${N}`) }; });
  gold.push(gild(cuff, { width: 0.007, height: 0.003, closed: true }));
}
// Gold follows the edge of the panel, with thorns like those on her skirt. A collar runs from there around its neck to a point between its wings.
/** The place on its breast right above one on the ground. */
const breast = (x, z) => {
  let low = -0.2, high = 0.02;
  for (let i = 0; i < 24; i++) { const y = (low + high) / 2; if (shape(x, y, z) < 0) high = y; else low = y; }
  return V(x, high, z);
};
/** High enough to lie on the feathers, which are longer further back. Its last points sink in among them. */
const lift = ({ z }) => lerp(0.0045, 0.0095, smoothstep(z, -0.25, -0.1)) - 0.006 * smoothstep(z, -0.055, 0), deep = 0.01;
for (const s of [1, -1]) {
  gold.push(gild(over(shape, PANEL.map(([z, x]) => breast(s * x, z)), lift, follow, 44), { width: 0.0076, height: 0.0034, deep }));
  for (const [z, long] of [[-0.165, 0.04], [-0.11, 0.032]]) {
    const tip = (t) => breast(s * (panel(z + long * t) + 0.021 * t ** 1.5), z + long * t);
    gold.push(gild(over(shape, [tip(0), tip(0.5), tip(1)], (p) => lift(p) + 0.0015, follow, 8), { width: 0.009, height: 0.0034, deep, shape: [1, 0.85, 0] }));
  }
  gold.push(gild(over(shape, [breast(s * 0.0365, -0.228), V(s * 0.07, 0.005, -0.215), V(s * 0.085, 0.045, -0.19), V(s * 0.055, 0.09, -0.155), V(0, 0.1, -0.1)], lift, follow, 44), { width: 0.0076, height: 0.0034, deep }));
}
const spine = (x, z) => V(x, 0.1, z);
gold.push(gild(around(shape, [spine(0, -0.094), spine(0.016, -0.069), spine(0, -0.042), spine(-0.016, -0.069)], lift, follow), { width: 0.0062, height: 0.003, deep, closed: true }));
gold.push(gild(over(shape, [spine(0, -0.042), spine(0, -0.018), spine(0, 0.008)], lift, follow, 8), { width: 0.0076, height: 0.0034, deep, shape: [0.5, 1, 0] }));
/** The jewel's surroundings bend with the breast: how far they fall away from its plane, across and up. */
const falls = [(x) => x * x, (x, y) => y, (x, y) => y * y, (x, y) => x * x * y, (x, y) => y ** 3];
const bent = (() => {
  // The best fit to places around it, by Gauss.
  const rows = falls.map(() => Array(falls.length + 1).fill(0));
  for (let x = -0.025; x <= 0.0251; x += 0.005) for (let y = -0.06; y <= 0.0501; y += 0.005) {
    let low = -0.05, high = 0.02;
    for (let i = 0; i < 24; i++) { const h = (low + high) / 2, p = jewel.p.clone().addScaledVector(upwards, y).addScaledVector(jewel.n, h); if (shape(x, p.y, p.z) < 0) low = h; else high = h; }
    const terms = [...falls.map((f) => f(x, y)), low];
    rows.forEach((row, i) => terms.forEach((t, k) => (row[k] += terms[i] * t)));
  }
  rows.forEach((row, i) => {
    const by = row[i];
    row.forEach((_, k) => (row[k] /= by));
    rows.forEach((other, j) => { if (j !== i) { const much = other[i]; other.forEach((_, k) => (other[k] -= much * row[k])); } });
  });
  return rows.map((row) => +row.at(-1).toFixed(4));
})();

// Small feathers around the lids.
for (const s of [-1, 1]) for (const { p, along, up } of byLids) {
  const base = coat(p);
  plumes.push(feather({
    at: V(s * p.x, p.y, p.z), along: V(s * along.x, along.y, along.z), up: V(s * up.x, up.y, up.z), length: 0.017 * (0.85 + random() * 0.3), width: 0.005, w: headOnly, point: 2.2, droop: 0.06, rows: 3,
    color: (t) => mix(mix(base, NAVY, 0.4 * (1 - smoothstep(t, 0, 0.6))), base[0] > 0.6 ? SILVER : LIGHT, 0.32 * smoothstep(t, 0.55, 0.95)),
  }));
}

writeModel(new URL('../src/assets/bird/bird.bin', import.meta.url), { bones: bones.map((b) => ({ ...b, position: b.position.map((x) => +x.toFixed(5)), end: b.end.map((x) => +x.toFixed(5)) })), fans, jewel: { at: jewel.p.toArray().map((x) => +x.toFixed(5)), lean: +Math.atan2(jewel.n.y, -jewel.n.z).toFixed(4), falls: bent } }, {
  plumes: join(...plumes), dyed: join(...dyed), horn: join(...horn), gold: join(...gold), eyes: headed(sight.eyes), lids: headed(sight.lids),
});

// The boar Tusk turns into: about 1.1 m tall and 1.4 m long, small enough for the low tunnels. He wears the same
// stone, strap, belt and ember. He faces -z with his feet at y = 0.
import * as THREE from 'three';
import { ball, bar, blend, mesh as clay, pair, path, press } from './clay.mjs';
import { join } from './mesh.mjs';
import { badge, cling, COLOURS, cone, ear, emberSetting, eye, goldRing, hex, hollows, leatherStrap, mix, noise, paint, random, reach, ring, scatter, shade, solid, stud, tufts, tusk, V } from './tusk-parts.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const { DEEP, PINK, MANE, IVORY, SLATE } = COLOURS;
const FUR = hex(0x73533f);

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

export function buildBoar(hunterHead) {
  // ---- Hide ----
  const nose = blend(0.02, ball([0, 0.4, -0.765], [0.092, 0.078, 0.035], [-0.5, 0, 0]), ball([0, 0.37, -0.75], [0.1, 0.045, 0.036], [-0.5, 0, 0]));
  const nostril = pair(ball([0.036, 0.392, -0.8], [0.018, 0.026, 0.04], [-0.5, 0, 0.2]));
  const mouth = pair(path([[0, 0.318, -0.745, 0.006], [0.06, 0.325, -0.72, 0.006], [0.115, 0.36, -0.63, 0.006], [0.14, 0.37, -0.56, 0.005]]));
  const leg = pair(blend(0.05,
    path([[0.19, 0.5, -0.13, 0.15], [0.205, 0.34, -0.13, 0.105], [0.21, 0.2, -0.15, 0.078], [0.21, 0.09, -0.15, 0.068]], 0.04),
    path([[0.165, 0.46, 0.45, 0.16], [0.185, 0.32, 0.53, 0.1], [0.19, 0.24, 0.585, 0.068], [0.19, 0.09, 0.545, 0.062]], 0.04)), 0.02);
  const shape = press(0.012,
    blend(0.02,
      press(0.03,
        blend(0.07,
          ball([0, 0.655, -0.1], [0.305, 0.35, 0.29]), ball([0, 0.57, 0.2], [0.285, 0.325, 0.36]), ball([0, 0.54, 0.43], [0.255, 0.27, 0.235]),
          ball([0, 0.605, -0.33], [0.24, 0.3, 0.2]), ball([0, 0.6, -0.47], [0.185, 0.2, 0.16]), pair(ball([0.13, 0.5, -0.47], [0.085, 0.13, 0.12])),
          bar([0, 0.53, -0.55], [0, 0.415, -0.7], 0.135, 0.088), bar([0, 0.42, -0.5], [0, 0.345, -0.66], 0.12, 0.066), leg),
        pair(ball([0.118, 0.61, -0.6], [0.04, 0.022, 0.05], [0, 0.5, 0.2]))),
      pair(path([[0.035, 0.622, -0.622, 0.03], [0.09, 0.645, -0.602, 0.036], [0.15, 0.672, -0.535, 0.027]]), 0.03),
      pair(path([[0.075, 0.585, -0.59, 0.009], [0.115, 0.578, -0.575, 0.011], [0.15, 0.6, -0.545, 0.008]])),
      pair(bar([0.07, 0.43, -0.73], [0.135, 0.42, -0.6], 0.03, 0.04)), nose),
    nostril, mouth,
    ...[0, 1, 2].map((i) => pair(path([[0, 0.505 + i * 0.035, -0.735 + i * 0.038, 0.006], [0.05, 0.495 + i * 0.035, -0.72 + i * 0.038, 0.004]]))));
  const hide = clay((x, y, z) => Math.max(shape(x, y, z), 0.05 - y), [-0.42, 0.02, -0.88], [0.42, 1.06, 0.74], 0.0152);
  for (const v of hide.verts) v.w = follow(v.p);
  const hollow = hollows(hide);
  const near = (s, p, far) => 1 - smoothstep(s(p.x, p.y, p.z), 0, far);
  paint(hide, (p, v, i) => {
    const streaks = noise(V(p.x, p.y * 1.0, p.z * 0.35), 42);
    let c = shade(FUR, DEEP, 0.55 * streaks + 0.3 * noise(p, 12) + clamp(hollow[i] * 14, 0, 0.7));
    c = mix(c, MANE, 0.6 * smoothstep(p.y, 0.86, 0.98) * (1 - smoothstep(Math.abs(p.x), 0.05, 0.14)) + 0.45 * (1 - smoothstep(p.y, 0.06, 0.2)));
    c = mix(c, PINK, 0.95 * near(nose, p, 0.012));
    c = mix(c, hex(0x1c0f0d), Math.max(near(nostril, p, 0.008), near(mouth, p, 0.006)));
    return mix(c, hex(0xc99482), near(path([[0.03, 0.63, -0.64, 0.004], [-0.01, 0.585, -0.68, 0.004], [-0.06, 0.54, -0.67, 0.004], [-0.115, 0.5, -0.63, 0.004]]), p, 0.012));
  });

  // ---- Hooves and tail ----
  const horn = [], fur = [], flesh = [hide], gold = [];
  for (const [name, side, z] of [['fr', 1, -0.15], ['fl', -1, -0.15], ['br', 1, 0.545], ['bl', -1, 0.545]]) {
    const hoof = blend(0.004, ...[-1, 1].map((s) => blend(0.02, ball([s * 0.034, 0.03, -0.03], [0.034, 0.034, 0.055]), ball([s * 0.03, 0.055, 0.005], [0.036, 0.03, 0.05]))));
    const m = clay((x, y, zz) => Math.max(hoof(x, y, zz), 0.002 - y), [-0.08, -0.01, -0.1], [0.08, 0.1, 0.07], 0.011);
    paint(m, (p) => shade(hex(0x2b2523), hex(0x5a4c44), 0.6 * noise(p, 40) * smoothstep(p.y, 0, 0.04)));
    for (const v of m.verts) { v.p.add(V(side * 0.208, 0, z)); v.w = only(`${name}_hoof`); }
    horn.push(m);
    const cuff = Array.from({ length: 34 }, (_, i) => { const a = (i / 34) * Math.PI * 2, n = V(Math.sin(a), 0, Math.cos(a)); return { p: V(side * 0.208, 0.075 + random() * 0.05, z).addScaledVector(n, 0.056), n, way: n.clone().multiplyScalar(0.45).add(V(0, -1, 0)), w: only(`${name}_hoof`) }; });
    fur.push(tufts(cuff, { length: 0.055, width: 0.012, root: DEEP, tip: FUR }));
  }
  const tail = cone([V(0, 0.66, 0.62), V(0, 0.63, 0.7), V(0.01, 0.53, 0.755), V(0.03, 0.43, 0.77)], [0.03, 0.022, 0.016, 0.012], FUR, DEEP);
  for (const v of tail.verts) { const tip = smoothstep(0.6 - v.p.y, 0, 0.1); v.w = new Map([[number('tail'), 1 - tip], [number('tail_tip'), tip]]); }
  flesh.push(tail);
  fur.push(tufts(Array.from({ length: 26 }, () => { const n = V(random() - 0.5, random() * 0.3, random() - 0.5).normalize(); return { p: V(0.03, 0.44 - random() * 0.03, 0.77), n, way: n.clone().multiplyScalar(0.35).add(V(0.12, -1, 0.1)), w: only('tail_tip') }; }), { length: 0.13, width: 0.014, root: MANE, tip: MANE }));

  // ---- Coat ----
  // The mane rises from the forehead, stands tallest over the shoulders and runs out along the spine.
  const ridge = ({ x, y, z }) => (z > -0.575 && z < 0.52 && y > 0.66 && Math.abs(x) < lerp(0.095, 0.03, smoothstep(z, -0.1, 0.5)) ? 1 : 0);
  fur.push(tufts(scatter(hide, 430, ridge, 0.0175).map((v) => {
    const tall = lerp(0.7, 1, smoothstep(v.p.z, -0.55, -0.3)) * lerp(1, 0.45, smoothstep(v.p.z, 0, 0.5)) * lerp(1, 0.6, smoothstep(Math.abs(v.p.x), 0.02, 0.09));
    return { ...v, size: tall, sway: sway(v.p), way: v.n.clone().multiplyScalar(0.6).add(V(-v.p.x * 3, 0.25, 0.95)) };
  }), { length: 0.19, width: 0.023, root: hex(0x1a1312), tip: hex(0x43342d), bend: 0.2 }));
  // Longer bristles on the cheeks, jaw and chest, and short ones all over that break up his outline.
  const jowl = ({ x, y, z }) => (z < -0.28 && z > -0.6 && y < 0.62 && y > 0.24 && (Math.abs(x) > 0.13 || y < 0.36) ? 1 : 0);
  fur.push(tufts(scatter(hide, 300, jowl, 0.018).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.45).add(V(0, -0.7, 0.75)) })), { length: 0.075, width: 0.012, root: DEEP, tip: hex(0x5d4334) }));
  const coat = ({ y, z }) => (z > -0.3 && y > 0.14 ? 1 : 0);
  fur.push(tufts(scatter(hide, 1900, coat, 0.02).map((v) => ({ ...v, way: V(0, -0.5, 0.85).addScaledVector(v.n, 0.32 - V(0, -0.5, 0.85).dot(v.n)) })), { length: 0.066, width: 0.0125, root: mix(FUR, DEEP, 0.55), tip: mix(FUR, hex(0x9a7a62), 0.3), bend: 0.16, fine: true }));

  // ---- Face ----
  const headOnly = (m) => { for (const v of m.verts) v.w = only('head'); return m; };
  for (const side of [1, -1]) {
    const loose = ear({ base: V(0.145, 0.745, -0.39), tip: V(0.31, 0.985, -0.34), front: V(0.5, -0.1, -0.85), width: 0.068, cup: 0.7, side, outside: FUR, inside: hex(0x5b3a2f), edge: MANE });
    for (const v of loose.verts) v.w = only(side > 0 ? 'ear_r' : 'ear_l');
    flesh.push(loose);
    horn.push(headOnly(tusk([[side * 0.085, 0.36, -0.725], [side * 0.1, 0.4, -0.755], [side * 0.103, 0.435, -0.765]], [0.014, 0.012, 0.001], IVORY, hex(0x9b7648))));
  }
  const eyes = headOnly(join(...[1, -1].map((side) => eye(V(side * 0.112, 0.605, -0.553), 0.03, V(side * 0.42, -0.02, -1), hex(0xd9791c)))));
  horn.push(headOnly(tusk([[-0.115, 0.36, -0.665], [-0.165, 0.4, -0.71], [-0.192, 0.48, -0.755], [-0.19, 0.57, -0.785], [-0.165, 0.645, -0.79]], [0.029, 0.031, 0.026, 0.016, 0.001], IVORY, hex(0x9b7648))));
  horn.push(headOnly(tusk([[0.115, 0.36, -0.66], [0.16, 0.4, -0.69], [0.182, 0.45, -0.705], [0.187, 0.475, -0.705]], [0.028, 0.031, 0.029, 0.021], IVORY, hex(0x7c5a35), true)));
  const hoop = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, n = V(Math.cos(a) * 0.7, Math.sin(a), Math.cos(a) * -0.7); return { p: V(-0.225, 0.735, -0.4).addScaledVector(n, 0.034), n }; });
  const earring = goldRing(hoop, 0.013, 0.008);
  for (const v of earring.verts) v.w = only('ear_l');
  gold.push(earring);

  // ---- What he wears ----
  const body = solid(hide), X = V(1, 0, 0);
  const lifted = (line, by) => line.map(({ p, n }) => ({ p: p.addScaledVector(n, by), n }));
  const strapLine = lifted(ring(body, V(0, 0.6, -0.09), V(0, 0.87, 0.49), X, 80, 40, 0.6), 0.016);
  const strap = cling(leatherStrap(strapLine, 0.04), hide);
  gold.push(cling(goldRing(lifted(ring(body, V(0, 0.57, 0.085), V(0, 1, 0.06), X, 80, 40, 0.6), 0.012), 0.026, 0.008), hide));
  // The belt's front runs down from the girth, through the badges, and across his chest.
  const sash = lifted(ring(body, V(0, 0.46, -0.13), V(0, 0.6, 0.8), X, 80, 40, 0.6), 0.013);
  const start = sash.findIndex(({ p }) => p.z > 0.085), open = [];
  for (let i = 0; i < sash.length; i++) { const v = sash[(i + start) % sash.length]; if (v.p.z < 0.085) open.push(v); else if (open.length) break; }
  gold.push(cling(goldRing(open, 0.024, 0.008, false), hide));
  const place = (m, at, facing, size = 1) => {
    const turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), V(facing.x, 0, facing.z).normalize());
    const lean = new THREE.Quaternion().setFromUnitVectors(V(facing.x, 0, facing.z).normalize(), facing);
    for (const v of m.verts) { v.p.multiplyScalar(size).applyQuaternion(turn).applyQuaternion(lean).add(at); v.n.applyQuaternion(turn).applyQuaternion(lean); }
    return m;
  };
  /** The point on his side at a height and distance along him, with the way it faces. */
  const flank = (side, y, z) => {
    const from = V(0, y, z), out = V(side, 0, 0), p = from.clone().addScaledVector(out, reach(body, from, out, 0.7) ?? 0.3);
    const n = hide.verts.reduce((a, b) => (a.p.distanceToSquared(p) < b.p.distanceToSquared(p) ? a : b)).n.clone().lerp(out, 0.4).normalize();
    return { p, n };
  };
  for (const side of [1, -1]) {
    const { p, n } = flank(side, 0.53, -0.07);
    const m = place(badge(hunterHead), p.addScaledVector(n, 0.024), n, 1.28);
    for (const v of m.verts) v.w = only('chest');
    gold.push(m);
  }
  const { p: at, n: facing } = flank(-1, 0.7, -0.05);
  at.addScaledVector(facing, 0.026);
  const setting = place(emberSetting(), at.clone(), facing, 1.05);
  for (const v of setting.verts) v.w = only('chest');
  gold.push(setting);
  strapLine.forEach((v, i) => { if (i % 5 === 2 && v.p.distanceTo(at) > 0.09) gold.push(cling(stud(v.p.clone().addScaledVector(v.n, 0.005), v.n, 0.01, COLOURS.GOLD), hide)); });

  // Shards of his collar, standing around his neck. Each is a long crystal with a ridge down its middle.
  const stone = { verts: [], faces: [] };
  const shard = (side, [y0, z0], [y1, z1], wide, out) => {
    // Follows the curve of his side, so that no part sinks into it.
    const line = Array.from({ length: 11 }, (_, i) => flank(side, lerp(y0, y1, i / 10), lerp(z0, z1, i / 10)));
    const n = line.reduce((sum, v) => sum.add(v.n), V()).normalize(), long = line[10].p.clone().sub(line[0].p), across = V().crossVectors(long, n).normalize();
    const on = (t, s, o) => line[Math.round(t * 10)].p.clone().addScaledVector(across, s * wide).addScaledVector(n, o + out);
    const top = on(0, 0, 0.02), low = on(1, 0, 0);
    const P = [top, on(0.32, 1, 0), on(0.62, 0.85, 0), low, on(0.55, -1, 0), on(0.25, -0.8, 0), on(0.34, 0.1, 0.035), on(0.62, -0.05, 0.03)], under = on(0.45, 0, -0.045);
    const faces = [[0, 1, 6], [1, 2, 7, 6], [2, 3, 7], [3, 4, 7], [4, 5, 6, 7], [5, 0, 6], ...[0, 1, 2, 3, 4, 5].map((i) => [i, (i + 1) % 6, 8])];
    const all = [...P, under], heart = on(0.45, 0, 0);
    for (const f of faces) for (let k = 1; k + 1 < f.length; k++) {
      const t = [all[f[0]], all[f[k]], all[f[k + 1]]].map((p) => p.clone());
      const m = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).normalize();
      if (m.dot(t[0].clone().sub(heart)) < 0) { t.reverse(); m.negate(); }
      const w = low.z < -0.33 ? new Map([[number('chest'), 0.6], [number('head'), 0.4]]) : only('chest');
      stone.faces.push([0, 1, 2].map((j) => stone.verts.push({ p: t[j], n: m, w, c: shade(SLATE, hex(0x5b7280), 0.2 + 0.5 * noise(t[0].clone().add(t[1]).add(t[2]), 5)) }) - 1));
    }
  };
  for (const side of [1, -1]) {
    shard(side, [0.95, -0.16], [0.63, -0.3], 0.066, 0.02);
    shard(side, [0.74, -0.3], [0.34, -0.33], 0.07, 0.026);
    shard(side, [0.46, -0.34], [0.27, -0.33], 0.05, 0.04);
  }

  return [
    { bones: BONES.map(([name, parent, position, end]) => ({ name, parent, position, end })), jewel: { at: at.toArray(), facing: facing.toArray() } },
    { flesh: join(...flesh), fur: join(...fur), cloth: strap, gold: join(...gold), stone, horn: join(...horn), eyes },
  ];
}

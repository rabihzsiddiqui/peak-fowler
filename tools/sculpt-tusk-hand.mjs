// The shape of Tusk's own right hand, as seen in first person. It starts from the right hand of the MakeHuman body (CC0, see
// bake-body.mjs for how to get it), so that its bones, joints and flesh are where they are on a real man, and makes a
// brute's hand of it after the HAND and EMBER ORB pictures on his sheet: larger, thicker, with heavy knuckles and claws.
// It lies palm down, fingers along -z, thumb at -x, with the wrist at the origin. Lengths are in metres.
// tools/bake-tusk-hand.mjs makes the model from it.
import * as THREE from 'three';
import { both, readHuman } from './mesh.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bell = (d, w) => Math.exp(-((d / w) ** 2));

export const DIGITS = ['thumb', 'index', 'middle', 'ring', 'little'];
const FROM = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** MakeHuman's own shape sliders: the same man that Tusk's body is made from. */
const SLIDERS = {
  'macrodetails/african-male-young': 0.4, 'macrodetails/caucasian-male-young': 0.6,
  'macrodetails/universal-male-young-maxmuscle-averageweight': 0.55, 'macrodetails/universal-male-young-maxmuscle-maxweight': 0.45,
  ...both('hands', { 'hand-fingers-diameter-incr': 0.6 }),
};
/** How much larger than that man's the whole hand is. */
const SIZE = 1.02;
/** Skin beyond this lies out of sight under the cuff. */
export const END = 0.034;
/** How long the first two bones of each digit are against each other in real hands (Buryanov and Kotiuk, 2010). For the thumb these are the second and the first. */
const RATIO = [46.2 / 31.6, 39.8 / 22.4, 44.6 / 26.3, 41.4 / 25.7, 32.7 / 18.1];

/** The right hand of the body, turned so that it lies palm down along -z. */
function realHand(source) {
  const { points, groups, uv, laid, weights, NAMES, skeleton } = readHuman(source, SLIDERS), at = Object.fromEntries(skeleton().map((b) => [b.name, b]));
  const place = (name, end = 'position') => V(...at[`${name}_r`][end]);
  const wrist = place('hand'), back = wrist.clone().sub(place('middle_01')).normalize(), up = place('index_01').sub(place('pinky_01')).cross(back).normalize();
  const turn = new THREE.Matrix4().makeBasis(up.clone().cross(back).normalize(), back.clone().cross(up.clone().cross(back)).normalize(), back).setPosition(wrist).invert();
  const move = (p) => p.clone().applyMatrix4(turn).multiplyScalar(SIZE);
  const on = weights.map((w) => FROM.map((digit) => w.reduce((sum, [b, much]) => sum + (NAMES[b] === `${digit}_01_r` || NAMES[b] === `${digit}_02_r` || NAMES[b] === `${digit}_03_r` ? much : 0), 0)));
  const near = points.map((p) => { const q = move(p); return q.length() < 0.3 && q.z < END + 0.012 ? q : null; }), known = new Map(), flat = new Map(), P = [], S = [], UV = [];
  const id = (i) => { if (!known.has(i)) { known.set(i, P.push(near[i]) - 1); S.push(on[i]); } return known.get(i); }, spot = (i) => { if (!flat.has(i)) flat.set(i, UV.push(uv[i].slice(0, 2)) - 1); return flat.get(i); };
  const F = [], T = [];
  groups.body.forEach((f, i) => { if (f.every((k) => near[k])) { F.push(f.map(id)); T.push(laid.body[i].map(spot)); } });
  return { P, S, F, T, UV, rig: FROM.map((digit) => [place(`${digit}_01`), place(`${digit}_02`), place(`${digit}_03`), place(`${digit}_03`, 'end')].map(move)) };
}

/**
 * Splits every face into four and rounds the whole, the way of Catmull and Clark. `S` holds more numbers for each point, which
 * are evened out just like its place. The points that were there keep their numbers. `spot` says which face of the mesh that
 * `lattice` was called on a face lies in, and where in it.
 */
export function round({ P, S, F, T, UV, spot }) {
  const n = P.length, m = S[0].length, all = P.map((p, i) => [p.x, p.y, p.z, ...S[i]]), size = m + 3;
  const mean = (rows) => { const out = new Array(size).fill(0); for (const r of rows) for (let k = 0; k < size; k++) out[k] += r[k] / rows.length; return out; };
  const key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a), edges = new Map(), flats = new Map(), uv = UV.map((x) => x);
  const out = all.map(() => null), middle = F.map((f) => mean(f.map((i) => all[i]))), centre = middle.map((r) => out.push(r) - 1), faces = all.map(() => []), sides = all.map(() => []);
  F.forEach((f, i) => f.forEach((a, k) => {
    const b = f[(k + 1) % f.length], q = key(a, b);
    faces[a].push(i);
    if (!edges.has(q)) { const e = { a, b, at: [] }; edges.set(q, e); sides[a].push(e); sides[b].push(e); }
    edges.get(q).at.push(i);
  }));
  for (const e of edges.values()) { e.middle = mean([all[e.a], all[e.b]]); e.i = out.push(e.at.length < 2 ? e.middle : mean([all[e.a], all[e.b], middle[e.at[0]], middle[e.at[1]]])) - 1; }
  for (let i = 0; i < n; i++) {
    const open = sides[i].filter((e) => e.at.length < 2);
    if (open.length) { const near = mean(open.map((e) => e.middle)); out[i] = all[i].map((x, k) => (x + near[k]) / 2); continue; }
    const k = sides[i].length, f = mean(faces[i].map((j) => middle[j])), e = mean(sides[i].map((s) => s.middle));
    out[i] = all[i].map((x, j) => (f[j] + 2 * e[j] + (k - 3) * x) / k);
  }
  const half = (a, b) => { const q = key(a, b); if (!flats.has(q)) flats.set(q, uv.push([(UV[a][0] + UV[b][0]) / 2, (UV[a][1] + UV[b][1]) / 2]) - 1); return flats.get(q); };
  const F2 = [], T2 = [], spot2 = [];
  F.forEach((f, i) => {
    const l = f.length, t = T[i], c = uv.push([0, 1].map((k) => t.reduce((sum, j) => sum + UV[j][k], 0) / l)) - 1;
    f.forEach((a, k) => {
      const next = (k + 1) % l, last = (k + l - 1) % l;
      F2.push([a, edges.get(key(a, f[next])).i, centre[i], edges.get(key(f[last], a)).i]);
      T2.push([t[k], half(t[k], t[next]), c, half(t[last], t[k])]);
      if (spot) { const at = spot[i].at, mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; spot2.push({ face: spot[i].face, at: [at[k], mid(at[k], at[next]), mid(at[0], at[2]), mid(at[last], at[k])] }); }
    });
  });
  return { P: out.map((r) => V(r[0], r[1], r[2])), S: out.map((r) => r.slice(3)), F: F2, T: T2, UV: uv, spot: spot && spot2 };
}

/** The way each face of a mesh of quads points, evened out at its points. */
export function facing({ P, F }) {
  const N = P.map(() => V()), a = V(), b = V();
  for (const f of F) for (let k = 0; k < f.length; k++) {
    const p = P[f[k]], n = a.subVectors(P[f[(k + 1) % f.length]], p).cross(b.subVectors(P[f[(k + f.length - 1) % f.length]], p)), l = n.length();
    // Each corner counts by its angle, so that long thin faces don't pull.
    if (l > 1e-14) N[f[k]].addScaledVector(n, 1 / l * Math.acos(clamp(P[f[(k + 1) % f.length]].clone().sub(p).normalize().dot(b.clone().normalize()), -1, 1)));
  }
  for (const n of N) n.normalize();
  return N;
}

/** Where a digit's flesh lies around a place on its middle line: [to the sides, below, above] from the place, seen along `way` with `up` above. */
function slice({ P, S, F }, d, at, way, up, reach = 0.03) {
  const side = way.clone().cross(up).normalize(), over = side.clone().cross(way).normalize(), span = [Infinity, -Infinity, Infinity, -Infinity];
  for (const f of F) {
    if (d >= 0 && f.some((i) => S[i][d] < 0.3)) continue;
    f.forEach((a, k) => {
      const p = P[a].clone().sub(at), q = P[f[(k + 1) % f.length]].clone().sub(at), da = p.dot(way), db = q.dot(way);
      if (da < 0 === db < 0) return;
      p.lerp(q, da / (da - db));
      const x = p.dot(side), y = p.dot(over);
      if (Math.hypot(x, y) > reach) return;
      span[0] = Math.min(span[0], x); span[1] = Math.max(span[1], x); span[2] = Math.min(span[2], y); span[3] = Math.max(span[3], y);
    });
  }
  return { side, over, left: span[0], right: span[1], below: span[2], above: span[3] };
}

/** The way a digit's nail faces, which is the way its back faces: the flattest place at its end. */
function nailOf({ P, S, F }, d, [, , a, b], guess) {
  const way = b.clone().sub(a), faces = F.filter((f) => f.every((i) => S[i][d] > 0.9)).map((f) => {
    const [p, q, r, s] = f.map((i) => P[i]), n = r.clone().sub(p).cross((s ?? r).clone().sub(q)), area = n.length(), t = p.clone().add(r).multiplyScalar(0.5).sub(a).dot(way) / way.lengthSq();
    return { n: n.normalize(), area, t };
  }).filter(({ n, t }) => t > 0.45 && t < 0.95 && n.dot(guess) > 0.3);
  const up = guess.clone();
  for (let i = 0; i < 12; i++) { const sum = V(); for (const { n, area } of faces) sum.addScaledVector(n, area * Math.max(0, n.dot(up) - 0.9)); up.copy(sum.normalize()); }
  return up;
}

/** How deep under the skin of its back a digit turns, against how thick it is there, and how deep a knuckle does. */
const DEEP = 0.41, KNUCKLE = 0.0128;
const turned = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
/** The way a bone faces: along -z to its end, with its back up. */
const facingOf = (way, hinge) => { const back = way.clone().negate().normalize(), side = hinge.clone().addScaledVector(back, -hinge.dot(back)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, back.clone().cross(side), back)); };

/** The bones of each digit where they are in the real hand: { p, q, long } for its three parts, and the end of its flesh. */
function bonesOf(once, rig) {
  const guess = [V(-0.85, 0.35, 0.4), V(0, 0.9, -0.4), V(0, 0.9, -0.4), V(0.2, 0.9, -0.4), V(0.3, 0.9, -0.4)].map((v) => v.normalize()), way = (a, b) => b.clone().sub(a).normalize();
  return rig.map((line, d) => {
    const nail = nailOf(once, d, line, guess[d]), hinge = way(line[3], line[2]).cross(nail).multiplyScalar(-1).normalize();
    const upOf = (along) => V(0, 1, 0).applyQuaternion(facingOf(along, hinge));
    /** The middle of a joint, which lies nearer to the back of the digit than to its front. */
    const inside = (at, along) => { const up = upOf(along), { above, below, left, right, side } = slice(once, d, at, along, up); return at.clone().addScaledVector(up, above - DEEP * (above - below)).addScaledVector(side, (left + right) / 2); };
    const [one, two, three, end] = line, last = inside(three, way(two, three).add(way(three, end)).normalize());
    const at = [null, null, last];
    if (d) {
      // MakeHuman's first joint lies where the finger parts from the hand. The knuckle is further back, inside the hand.
      at[1] = inside(two, way(one, two).add(way(two, three)).normalize());
      const long = RATIO[d] * at[1].distanceTo(last);
      let knuckle = at[1].clone().addScaledVector(way(two, one), long);
      for (let i = 0; i < 6; i++) { knuckle.y = skinAbove(once, knuckle) - KNUCKLE; knuckle = at[1].clone().add(knuckle.sub(at[1]).setLength(long)); }
      at[0] = knuckle;
    } else {
      // The thumb's bone inside the hand starts at the wrist.
      const long = last.distanceTo(end) * THUMB_PARTS[1];
      at[1] = last.clone().addScaledVector(way(three, two), long);
      at[0] = at[1].clone().addScaledVector(way(at[1], THUMB_ROOT), RATIO[0] * long);
    }
    // The digit's flesh ends where its line leaves the skin.
    const tip = end.clone(), ends = [at[1], at[2], tip];
    return at.map((p, s) => ({ p, q: facingOf(way(p, ends[s]), hinge), long: p.distanceTo(ends[s]) }));
  });
}
/** Where the thumb's bone starts, at the wrist, and how long its middle part is against its end. */
const THUMB_ROOT = V(-0.0255, -0.0125, -0.0275), THUMB_PARTS = [0, 1.17];
/** The height of the back of the hand over a place. */
function skinAbove({ P, F }, at) {
  let top = -Infinity;
  for (const f of F) for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) {
    const a = P[f[i]], b = P[f[j]], c = P[f[k]], area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z), v = ((at.x - a.x) * (c.z - a.z) - (c.x - a.x) * (at.z - a.z)) / area, w = ((b.x - a.x) * (at.z - a.z) - (at.x - a.x) * (b.z - a.z)) / area;
    if (v >= 0 && w >= 0 && v + w <= 1) top = Math.max(top, a.y + (b.y - a.y) * v + (c.y - a.y) * w);
  }
  return top;
}

/** A place as a bone sees it: to its side, above it and behind it. */
export function seenFrom({ p, q }) {
  const e = new THREE.Matrix4().makeRotationFromQuaternion(q).elements;
  return (v, out = V()) => { const x = v.x - p.x, y = v.y - p.y, z = v.z - p.z; return out.set(e[0] * x + e[1] * y + e[2] * z, e[4] * x + e[5] * y + e[6] * z, e[8] * x + e[9] * y + e[10] * z); };
}

/**
 * How much each digit holds every point: nothing in the palm, all of it past the web, and evenly less in between, the way
 * warmth spreads through a sheet of metal. So skin stretches over the knuckles and in the webs like real skin.
 */
function holding({ P, S, F }, N, bones) {
  const near = P.map(() => new Map()), seen = bones.map((b) => seenFrom(b[0])), l = V();
  for (const f of F) f.forEach((a, k) => { for (const b of [f[(k + 1) % 4], f[(k + 3) % 4]]) near[a].set(b, 1 / Math.max(0.0004, P[a].distanceTo(P[b]))); });
  const knuckles = bones.slice(1).map(([{ p }]) => p), line = (x) => { for (let i = 0; i < 3; i++) if (x < knuckles[i + 1].x) return lerp(knuckles[i].z, knuckles[i + 1].z, clamp((x - knuckles[i].x) / (knuckles[i + 1].x - knuckles[i].x), 0, 1)); return knuckles[3].z; };
  const set = P.map((p, i) => {
    const back = N[i].y > 0.1, past = line(p.x) - p.z, all = [null, null, null, null, null];
    for (let d = 1; d < 5; d++) {
      seen[d](p, l);
      const own = S[i][d] > 0.5;
      if ((S[i][d] > 0.97 && -l.z > 0.021) || (own && back && -l.z > 0.015 && Math.abs(l.x) < 0.006)) all[d] = 1;
      else if (past < (back ? -0.013 : -0.01) || S[i].some((w, o) => o !== d && w > 0.97)) all[d] = 0;
    }
    seen[0](p, l);
    const long = bones[0][0].long, t = -l.z / long, off = Math.hypot(l.x, l.y);
    if (S[i][0] > 0.9 && (t > 1.16 || (t > 0.8 && off < 0.0135))) all[0] = 1;
    else if (p.z > -0.014 || past > -0.01 || (back ? p.x > lerp(-0.021, -0.031, smoothstep(-p.z, 0.05, 0.085)) : p.x > lerp(-0.012, 0.004, smoothstep(-p.z, 0.02, 0.06)) - 0.03 * smoothstep(-p.z, 0.07, 0.092))) all[0] = 0;
    else if (t > 0.42 && off < 0.017 && l.x < 0.012) all[0] = lerp(0.75, 1, smoothstep(t, 0.42, 0.75));
    return all;
  });
  const held = set.map((s) => s.map((x) => x ?? 0));
  for (let d = 0; d < 5; d++) for (let step = 0; step < 900; step++) for (let i = 0; i < P.length; i++) {
    if (set[i][d] !== null) continue;
    let sum = 0, all = 0;
    for (const [j, w] of near[i]) { sum += held[j][d] * w; all += w; }
    held[i][d] += 1.7 * (sum / all - held[i][d]);
  }
  return held.map((h) => { const all = h.reduce((a, b) => a + b, 0); return h.map((x) => clamp(all > 1 ? x / all : x, 0, 1)); });
}

// ---- From a man's hand to a brute's ----
/** How much thicker each digit gets, and how much shorter its last part, which is too long on the body against real bones. */
const THICK = [1.47, 1.41, 1.41, 1.41, 1.44], SHORT = [0.97, 0.86, 0.885, 0.87, 0.9];
/** How much longer than a real hand's the parts of each digit are, since thick fingers of a real length look like stumps. The thumb's first part lies inside the hand. */
const LONG = [[1.05, 1.2, 1.2], ...Array.from({ length: 4 }, () => [1.25, 1.25, 1.25])];
/** How thick the parts of a digit are against each other. It gets slimmer towards its claw. */
const TAPER = [1.01, 0.97, 0.91];
/** The palm gets wider and a good deal thicker, most of all at the wrist. */
function broad(p, out = V()) {
  const heel = smoothstep(p.z, -0.075, -0.005), middle = lerp(-0.0085, 0.001, smoothstep(p.z, -0.1, 0));
  return out.set(p.x * lerp(1.12, 1.36, heel), middle + (p.y - middle) * lerp(1.2, 1.38, heel), p.z);
}

/** How much each part of a digit has of a place on it, by how far it lies past the joints. */
const partsAt = (seen, p, l) => { const past = [1, 2].map((s) => smoothstep(-seen[s](p, l).z, -0.007, 0.007)); return [1 - past[0], past[0] * (1 - past[1]), past[0] * past[1]]; };

/** Makes the real hand heavier. Gives its points and bones in their new places. */
function heavy(P, held, bones) {
  const seen = bones.map((b) => b.map(seenFrom)), l = V(), stretch = bones.map((b, d) => b.map((_, s) => LONG[d][s] * (s === 2 ? SHORT[d] : 1)));
  const made = bones.map((b, d) => {
    const at = broad(b[0].p);
    return b.map(({ q, long }, s) => { const bone = { p: at.clone(), q: q.clone(), long: long * stretch[d][s] }; at.addScaledVector(V(0, 0, -1).applyQuaternion(q), bone.long); return bone; });
  });
  const points = P.map((p, i) => {
    const all = held[i].reduce((a, b) => a + b, 0), out = broad(p).multiplyScalar(1 - all);
    held[i].forEach((much, d) => {
      if (!much) return;
      partsAt(seen[d], p, l).forEach((w, s) => {
        if (!w) return;
        seen[d][s](p, l);
        // What lies behind the knuckle belongs to the palm, and keeps its length.
        l.set(l.x * THICK[d] * TAPER[s], l.y * THICK[d] * TAPER[s], l.z * (l.z < 0 ? stretch[d][s] : s ? LONG[d][s] : 1)).applyQuaternion(bones[d][s].q).add(made[d][s].p);
        out.addScaledVector(l, much * w);
      });
    });
    return out;
  });
  return { points, bones: made };
}

/** Where the end of each digit starts to close, as a share of its last part. */
const CLOSES = 0.38;
/** Rounds off the ends of the digits, where the real hand has flat nails, into full pads that claws can grow from. Gives how far each reaches to the sides, up and down. */
function blunt({ P, S, F }, bones, points) {
  return bones.map((b, d) => {
    const { q, p, long } = b[2], way = V(0, 0, -1).applyQuaternion(q), up = V(0, 1, 0).applyQuaternion(q), seen = seenFrom(b[2]), l = V();
    const { left, right, below, above } = slice({ P, S, F }, d, p.clone().addScaledVector(way, long * 0.12), way, up), a = ((right - left) / 2) * 0.97, high = above * 0.9, low = -below * 0.98, middle = (left + right) / 2;
    points.forEach((v, i) => {
      if (S[i][d] < 0.5) return;
      seen(v, l);
      const t = -l.z / long, k = smoothstep(t, CLOSES - 0.15, CLOSES + 0.12);
      if (!k) return;
      const z = Math.min(0, l.z + CLOSES * long), x = l.x - middle, r = Math.hypot(x / a, l.y / (l.y > 0 ? high : low), z / ((1 - CLOSES) * long)) || 1;
      l.set(middle * (1 - k) + lerp(x, x / r, k) + middle * k, lerp(l.y, l.y / r, k), l.z - z + lerp(z, z / r, k));
      v.copy(l.applyQuaternion(q).add(p));
    });
    return { side: a, high, low };
  });
}

// ---- Claws ----
/** How deep a claw is against its width. */
export const FLAT = 0.8;
/** The line of a claw in the space of the last part of its digit, as [x, y, z, half its width], from inside the flesh to the point. */
export function clawLine({ side, high }, long, d) {
  const w = side * (d ? 0.6 : 0.62);
  // The thumb is flatter there, so its claw starts deeper, and it is broad from the root to fill the fold of skin.
  return [...(d ? [[0.24, 0.3, 0.4], [0.42, 0.5, 0.74], [0.6, 0.6, 0.94]] : [[0.17, -0.03, 0.62], [0.38, 0.35, 0.98], [0.56, 0.54, 1.05]]), [0.8, 0.6, d ? 1 : 1.04], [1, 0.46, 0.93], [1.18, 0.2, 0.76], [1.36, -0.16, 0.52], [1.52, -0.58, 0.29], [1.63, -0.92, 0.08]].map(([z, y, wide]) => [0, y * high, -z * long, wide * w]);
}
/** Where pieces have broken out of the edges of each claw: how far along it, on which side, how deep against its half width, and half how long. */
const NICKS = [
  [[0.5, -1, 0.1, 0.02], [0.67, 1, 0.16, 0.022], [0.83, -1, 0.2, 0.024]],
  [[0.52, 1, 0.1, 0.02], [0.66, -1, 0.17, 0.024], [0.82, 1, 0.2, 0.022]],
  [[0.58, 1, 0.14, 0.022], [0.78, -1, 0.2, 0.026]],
  [[0.5, -1, 0.12, 0.02], [0.7, 1, 0.18, 0.022], [0.84, 1, 0.14, 0.02]],
  [[0.62, -1, 0.17, 0.026], [0.8, 1, 0.2, 0.024]],
];
/** A claw as rings of points around its line, worn blunt and chipped. `u` runs around it from its underside, and `v` from its root to its point. */
export function claw(line, { p: from, q }, d, AROUND = 18, ALONG = 22) {
  const at = new THREE.CatmullRomCurve3(line.map(([x, y, z]) => V(x, y, z))), wide = new THREE.CatmullRomCurve3(line.map(([, , , w], i) => V(w, i, 0)));
  return Array.from({ length: ALONG + 1 }, (_, r) => {
    const last = r === ALONG, v = last ? 1 : 0.12 + 0.875 * (r / (ALONG - 1)) ** 0.92, middle = at.getPoint(v), way = at.getTangent(v), side = V(1, 0, 0), up = side.clone().cross(way).negate().normalize(), w = last ? 0.00012 : Math.max(0.00012, wide.getPoint(v).x);
    return Array.from({ length: AROUND + 1 }, (_, c) => {
      const u = c / AROUND, a = u * Math.PI * 2 - Math.PI / 2, x = Math.cos(a), y = Math.sin(a);
      // Rounded above, flatter and a little hollow below.
      const deep = y > 0 ? FLAT : FLAT * (0.8 - 0.14 * (1 - Math.abs(x)) * smoothstep(v, 0.4, 0.8));
      const gone = NICKS[d].reduce((sum, [where, which, much, half]) => sum + much * Math.exp(-(((v - where) / half) ** 2)) * smoothstep(x * which, 0.25, 0.95), 0);
      const uneven = 1 + 0.022 * Math.sin(v * 47 + d * 2.3 + x * 2) + 0.02 * Math.sin(v * 23 - d + y * 3);
      return { p: middle.clone().addScaledVector(side, x * w * uneven * (1 - gone)).addScaledVector(up, y * w * deep * uneven).applyQuaternion(q).add(from), u, v };
    });
  });
}

// ---- How the hand moves ----
/** The bones: the palm, three for each digit, one half way round each joint that keeps it full, one more at the wrist, and the forearm. */
export const number = (d, s) => 1 + d * 3 + s, HALF = 1 + DIGITS.length * 3, WRIST = HALF * 2 - 1, FOREARM = WRIST + 1;
const ease = (t) => t * t * (3 - 2 * t);
/** How the bones on both sides of the wrist share what lies `z` along the arm. The wrist bends over the whole heel of the hand. */
export function heel(z, much = 1, w = new Map()) {
  const turned = (z + 0.015) / 0.028, k = ease(Math.min(1, Math.abs(turned)));
  return w.set(WRIST, much * (1 - k)).set(turned < 0 ? 0 : FOREARM, much * k);
}
/** Says how much each bone holds a point that the digits hold as `held` says. */
export function holder(bones, thick) {
  const half = bones.map((b) => [1, 2].map((s) => seenFrom({ p: b[s].p, q: b[s - 1].q.clone().slerp(b[s].q, 0.5) }))), l = V();
  return (p, held) => {
    const w = new Map(), add = (bone, much) => { if (much > 0) w.set(bone, (w.get(bone) ?? 0) + much); };
    /** Shares `much` out along a joint: what is before it, what turns half way, and what is past it. */
    const joint = (t, much, before, middle, past) => { const k = ease(Math.min(1, Math.abs(t))) * much; add(middle, much - k); (t < 0 ? before : past)(k); };
    let all = 0;
    const parts = held.map((u, d) => { const some = Math.min(2 * u, 2 - 2 * u), whole = Math.max(0, 2 * u - 1); all += some + whole; return { d, some, whole }; }), scale = all > 1 ? 1 / all : 1;
    for (const { d, some, whole } of parts) {
      if (some + whole < 1e-4) continue;
      add(HALF + d * 3, some * scale);
      const past = (s) => { half[d][s - 1](p, l); return -l.z / (thick[d] * lerp(0.55, 0.95, smoothstep(l.y, -thick[d], thick[d]))); };
      joint(past(1), whole * scale, (k) => add(number(d, 0), k), HALF + d * 3 + 1, (k) => joint(past(2), k, (m) => add(number(d, 1), m), HALF + d * 3 + 2, (m) => add(number(d, 2), m)));
    }
    // Digits have no part in the bend of the wrist.
    return all < 1 ? heel(p.z, 1 - all, w) : w;
  };
}

/** How far each finger leans to the side when it neither spreads nor closes up, towards the thumb. */
const LEAN = [0, 0.07, -0.01, -0.09, -0.17];
/** How a digit faces when it is straight, part by part, and how far it is bent while it is sculpted: three curls, spread and twist. */
function straighten(bones) {
  return bones.map((b, d) => {
    const curl = [], parts = b.map(({ q }, s) => {
      const turn = s ? b[s - 1].q.clone().invert().multiply(q) : q.clone();
      if (!s && !d) { curl.push(0); return turn; }
      const { x, y, z } = new THREE.Euler().setFromQuaternion(turn, 'YZX');
      curl.push(-x);
      return turned(0, s ? y : LEAN[d], z);
    });
    if (!d) return { straight: parts, rest: [...curl, 0, 0] };
    const { x, y, z } = new THREE.Euler().setFromQuaternion(parts[0].clone().invert().multiply(b[0].q), 'YXZ');
    return { straight: parts, rest: [-x, curl[1], curl[2], y, z] };
  });
}

// ---- What a brute's hand has more of: knuckles, sinews, muscle and pads ----
/** Distance to a line of points and how far along it from 0 to 1, seen from above. */
function lineOn(points) {
  const at = new THREE.CatmullRomCurve3(points.map(([x, z]) => V(x, 0, z))).getPoints(40);
  return (x, z) => {
    let best = Infinity, t = 0;
    for (let i = 0; i < 40; i++) {
      const a = at[i], b = at[i + 1], dx = b.x - a.x, dz = b.z - a.z, k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1), d = (x - a.x - dx * k) ** 2 + (z - a.z - dz * k) ** 2;
      if (d < best) best = d, t = (i + k) / 40;
    }
    return [Math.sqrt(best), t];
  };
}

/** A hill with a broad top. */
const dome = (d, w) => Math.exp(-(Math.abs(d / w) ** 3));

/** How far the flesh stands out above the plain heavy hand at a place, in metres. */
function relief(bones, thick) {
  const half = bones.map((b) => [1, 2].map((s) => seenFrom({ p: b[s].p, q: b[s - 1].q.clone().slerp(b[s].q, 0.5) }))), ups = bones.map((b) => b.map(({ q }) => V(0, 1, 0).applyQuaternion(q))), l = V();
  const knuckles = bones.slice(1).map(([{ p }]) => p), mm = 0.001;
  // Sinews fan out from the middle of the wrist to the knuckles.
  const sinews = knuckles.map((k) => lineOn([[k.x * 0.3 + 0.004, -0.016], [k.x * 0.52 + 0.002, -0.045], [k.x * 0.83, k.z * 0.8], [k.x, k.z + 0.004]]));
  return (p, n, held) => {
    let h = 0, d = 0;
    for (let i = 1; i < 5; i++) if (held[i] > held[d]) d = i;
    const on = smoothstep(held[d], 0.3, 0.8), back = smoothstep(n.y, 0.1, 0.7), under = smoothstep(-n.y, 0.1, 0.7);
    if (back > 0) {
      knuckles.forEach((k, i) => {
        const size = [1, 1.05, 0.95, 0.8][i];
        h += 3.6 * mm * size * dome(Math.hypot(p.x - k.x, (p.z - k.z + 0.001) * 0.82), 0.0108 * size) * back;
        // Dips between the knuckles.
        if (i < 3) { const o = knuckles[i + 1]; h -= 1.7 * mm * bell(p.x - (k.x + o.x) / 2, 0.0052) * bell(p.z - (k.z + o.z) / 2 + 0.003, 0.013) * back; }
        const [far, t] = sinews[i](p.x, p.z), live = smoothstep(t, 0.12, 0.55) * (1 - 0.75 * smoothstep(t, 0.8, 1)) * back * (1 - on);
        h += 0.95 * mm * bell(far, 0.003) * live;
        h -= 0.45 * mm * bell(far - 0.0075, 0.0038) * live;
      });
    }
    // The muscle between the thumb and the index finger.
    h += 2.8 * mm * bell(p.distanceTo(MUSCLE), 0.0155) * smoothstep(n.y - n.x * 0.6, 0.1, 0.8);
    if (under > 0) {
      // The balls of the thumb and of the little finger, the pads under the knuckles, and the hollow in the middle.
      h += under * mm * (2.0 * bell(Math.hypot(p.x + 0.031, (p.z + 0.044) * 0.8), 0.017) + 1.6 * bell(Math.hypot(p.x - 0.03, (p.z + 0.045) * 0.55), 0.013) - 1.5 * bell(Math.hypot(p.x - 0.004, (p.z + 0.06) * 0.8), 0.014));
      knuckles.forEach((k, i) => { h += under * mm * (1 - on) * (1.1 * bell(Math.hypot(p.x - k.x, p.z - k.z + 0.004), 0.0085) - (i < 3 ? 0.7 * bell(p.x - (k.x + knuckles[i + 1].x) / 2, 0.004) * bell(p.z - k.z + 0.008, 0.009) : 0)); });
    }
    if (on > 0) {
      const [one, two, end] = bones[d].map(({ long }) => long), r = thick[d], size = r / 0.0145;
      const past = [1, 2].map((j) => { half[d][j - 1](p, l); return { e: -l.z, x: l.x }; }), [m, e] = past;
      // Which part of the digit this is, evened out over the joints.
      const parts = [1 - smoothstep(m.e, -0.004, 0.004), 0, smoothstep(e.e, -0.004, 0.004)]; parts[1] = 1 - parts[0] - parts[2];
      const up = clamp(parts.reduce((sum, w, s) => sum + w * n.dot(ups[d][s]), 0), -1, 1), top = smoothstep(up, 0.05, 0.75), below = smoothstep(-up, 0.05, 0.75), side = 1 - Math.abs(up);
      // Joints are bony at the back and the sides, and the bones between them a little slimmer.
      h += on * size * mm * (1.5 * dome(m.e, 0.0095 * size) * dome(m.x, 0.011 * size) * top + 0.45 * bell(m.e, 0.008 * size) * side + 0.7 * dome(e.e, 0.0065 * size) * dome(e.x, 0.0098 * size) * top + 0.3 * bell(e.e, 0.0055 * size) * side);
      h -= on * size * mm * (0.5 * bell(m.e - 0.52 * two, 0.22 * two) * (top + 0.6 * side) + 0.45 * bell(m.e + 0.42 * one, 0.17 * one) * (d ? top + 0.6 * side : 0));
      // Pads on the front, with a crease at each joint between them.
      h += on * below * size * mm * ((d ? 0.6 : 0.3) * bell(m.e + 0.27 * one, 0.17 * one) + 0.6 * bell(m.e - 0.5 * two, 0.3 * two) + 0.5 * bell(e.e - 0.46 * end, 0.34 * end) - 0.55 * bell(m.e, 0.0024) - 0.45 * bell(e.e, 0.0022));
    }
    return h;
  };
}
const MUSCLE = V(-0.041, -0.005, -0.071);

/** Where the four corners of a face lie in it. */
export const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
/** How many small faces each face of the model has along a side in the full sculpt. */
export const PARTS = 4;

/**
 * Tusk's hand from the MakeHuman data in the folder `source`. `once` is the grid that the model uses, and `fine` the full
 * sculpt, whose points begin with those of `once`. `lattice` has the points of `fine` on each face of `once`, row by row.
 */
export function grow(source) {
  const real = realHand(source), man = round(real), was = bonesOf(man, real.rig), held = holding(man, facing(man), was);
  const { points, bones } = heavy(real.P, held, was), ends = blunt({ ...real, P: points, S: held }, bones, points), once = { ...round({ ...real, P: points }), S: held };
  const thick = bones.map((b, d) => { const { left, right } = slice(once, d, b[1].p, V(0, 0, -1).applyQuaternion(b[1].q), V(0, 1, 0).applyQuaternion(b[1].q)); return (right - left) / 2; });
  const plain = round(round({ ...once, spot: once.F.map((_, face) => ({ face, at: CORNERS })) })), N = facing(plain), rise = relief(bones, thick);
  const fine = { ...plain, P: plain.P.map((p, i) => p.clone().addScaledVector(N[i], rise(p, N[i], plain.S[i]))) }, lines = ends.map((end, d) => clawLine(end, bones[d][2].long, d));
  const lattice = new Int32Array(once.F.length * (PARTS + 1) ** 2);
  fine.F.forEach((f, i) => { const { face, at } = fine.spot[i]; f.forEach((v, k) => { lattice[face * (PARTS + 1) ** 2 + Math.round(at[k][1] * PARTS) * (PARTS + 1) + Math.round(at[k][0] * PARTS)] = v; }); });
  return { once, fine: { ...fine, N: facing(fine) }, lattice, bones, thick, digits: straighten(bones), lines, claws: lines.map((line, d) => claw(line, bones[d][2], d)) };
}

// What the first-person hands share: the right hand and forearm of a real person, where its joints are, how its skin holds
// on to its bones, and how to round and shade its mesh. The hand comes from the MakeHuman body, which is public domain (CC0,
// see bake-body.mjs for how to get it). A mesh here is made of quads: { P: points, S: how much each digit has of every point,
// F: faces, T: the same faces as places on the picture, UV: those places }.
// A hand lies palm down, fingers along -z, thumb at -x, with the wrist at the origin. Lengths are in metres.
import * as THREE from 'three';
import { readHuman } from './mesh.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const bell = (d, w) => Math.exp(-((d / w) ** 2));
/** A hill with a broad top. */
export const dome = (d, w) => Math.exp(-(Math.abs(d / w) ** 3));

export const DIGITS = ['thumb', 'index', 'middle', 'ring', 'little'];
const FROM = ['thumb', 'index', 'middle', 'ring', 'pinky'];
/** Where the four corners of a face lie in it. */
export const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Reads the right hand of the body with these sliders, `size` times as large, up to `end` metres from the wrist along the arm. `rig` has the four joints of each digit as MakeHuman marks them. */
export function realHand(source, sliders, { size = 1, end }) {
  const { points, groups, uv, laid, weights, NAMES, skeleton } = readHuman(source, sliders), at = Object.fromEntries(skeleton().map((b) => [b.name, b]));
  const place = (name, where = 'position') => V(...at[`${name}_r`][where]);
  const wrist = place('hand'), back = wrist.clone().sub(place('middle_01')).normalize(), up = place('index_01').sub(place('pinky_01')).cross(back).normalize();
  const turn = new THREE.Matrix4().makeBasis(up.clone().cross(back).normalize(), back.clone().cross(up.clone().cross(back)).normalize(), back).setPosition(wrist).invert();
  const move = (p) => p.clone().applyMatrix4(turn).multiplyScalar(size);
  const on = weights.map((w) => FROM.map((digit) => w.reduce((sum, [b, much]) => sum + (NAMES[b] === `${digit}_01_r` || NAMES[b] === `${digit}_02_r` || NAMES[b] === `${digit}_03_r` ? much : 0), 0)));
  const near = points.map((p) => { const q = move(p); return Math.hypot(q.x, q.y) < 0.12 && q.z > -0.3 && q.z < end ? q : null; }), known = new Map(), flat = new Map(), P = [], S = [], UV = [];
  const id = (i) => { if (!known.has(i)) { known.set(i, P.push(near[i]) - 1); S.push(on[i]); } return known.get(i); }, spot = (i) => { if (!flat.has(i)) flat.set(i, UV.push(uv[i].slice(0, 2)) - 1); return flat.get(i); };
  const F = [], T = [];
  groups.body.forEach((f, i) => { if (f.every((k) => near[k])) { F.push(f.map(id)); T.push(laid.body[i].map(spot)); } });
  return { P, S, F, T, UV, rig: FROM.map((digit) => [place(`${digit}_01`), place(`${digit}_02`), place(`${digit}_03`), place(`${digit}_03`, 'end')].map(move)), elbow: move(place('lowerarm')) };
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
export function slice({ P, S, F }, d, at, way, up, reach = 0.03) {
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

/** How deep under the skin of its back a digit turns, against how thick it is there. */
const DEEP = 0.41;
/** How long the first two bones of each digit are against each other in real hands (Buryanov and Kotiuk, 2010). For the thumb these are the second and the first. */
const RATIO = [46.2 / 31.6, 39.8 / 22.4, 44.6 / 26.3, 41.4 / 25.7, 32.7 / 18.1];
/** How long the middle part of the thumb is against its end. */
const THUMB = 1.17;
export const turned = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
/** The way a bone faces: along -z to its end, with its back up. */
const facingOf = (way, hinge) => { const back = way.clone().negate().normalize(), side = hinge.clone().addScaledVector(back, -hinge.dot(back)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, back.clone().cross(side), back)); };

/**
 * The bones of each digit where they are in the real hand: { p, q, long } for its three parts, and the end of its flesh.
 * `knuckle` is how deep the knuckles lie under the skin, and `root` where the thumb's bone starts, at the wrist.
 */
export function bonesOf(once, rig, { knuckle: under, root }) {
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
      for (let i = 0; i < 6; i++) { knuckle.y = skinAbove(once, knuckle) - under; knuckle = at[1].clone().add(knuckle.sub(at[1]).setLength(long)); }
      at[0] = knuckle;
    } else {
      // The thumb's bone inside the hand starts at the wrist.
      const long = last.distanceTo(end) * THUMB;
      at[1] = last.clone().addScaledVector(way(three, two), long);
      at[0] = at[1].clone().addScaledVector(way(at[1], root), RATIO[0] * long);
    }
    // The digit's flesh ends where its line leaves the skin.
    const tip = end.clone(), ends = [at[1], at[2], tip];
    return at.map((p, s) => ({ p, q: facingOf(way(p, ends[s]), hinge), long: p.distanceTo(ends[s]) }));
  });
}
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
 * warmth spreads through a sheet of metal. So skin stretches over the knuckles and in the webs like real skin. `k` is how
 * large the hand is against a big man's.
 */
export function holding({ P, S, F }, N, bones, k = 1, sure = 0) {
  const near = P.map(() => new Map()), seen = bones.map((b) => seenFrom(b[0])), l = V(), mm = 0.001 * k;
  for (const f of F) f.forEach((a, k) => { for (const b of [f[(k + 1) % 4], f[(k + 3) % 4]]) near[a].set(b, 1 / Math.max(0.0004, P[a].distanceTo(P[b]))); });
  const knuckles = bones.slice(1).map(([{ p }]) => p), line = (x) => { for (let i = 0; i < 3; i++) if (x < knuckles[i + 1].x) return lerp(knuckles[i].z, knuckles[i + 1].z, clamp((x - knuckles[i].x) / (knuckles[i + 1].x - knuckles[i].x), 0, 1)); return knuckles[3].z; };
  const set = P.map((p, i) => {
    const back = N[i].y > 0.1, past = line(p.x) - p.z, all = [null, null, null, null, null];
    for (let d = 1; d < 5; d++) {
      seen[d](p, l);
      const own = S[i][d] > 0.5;
      if ((S[i][d] > 0.97 && -l.z > 21 * mm) || (own && back && -l.z > (sure || 15) * mm && Math.abs(l.x) < 6 * mm)) all[d] = 1;
      else if (past < (back ? -13 : -10) * mm || S[i].some((w, o) => o !== d && w > 0.97)) all[d] = 0;
    }
    seen[0](p, l);
    // On a finer grid the thumb's hold can fade over the whole web.
    const long = bones[0][0].long, t = -l.z / long, off = Math.hypot(l.x, l.y), wide = sure ? 1 : 0;
    if (S[i][0] > 0.9 && (t > 1.16 || (t > 0.8 + 0.2 * wide && off < 13.5 * mm))) all[0] = 1;
    else if (p.z > -14 * mm || past > (wide && p.x < -27 * mm ? -1 : -10) * mm || p.x > mm * (back ? lerp(-21, -31 + 8 * wide, smoothstep(-p.z, 50 * mm, 85 * mm)) : lerp(-12, 4, smoothstep(-p.z, 20 * mm, 60 * mm)) - 30 * smoothstep(-p.z, 70 * mm, 92 * mm))) all[0] = 0;
    else if (t > 0.42 && off < 17 * mm && l.x < (12 - 6 * wide) * mm) all[0] = lerp(0.75, 1, smoothstep(t, 0.42, 0.75));
    const whole = sure ? all.indexOf(1) : -1;
    return whole < 0 ? all : all.map((_, d) => +(d === whole));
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

// ---- How the hand moves ----
/** The bones: the palm, three for each digit, one half way round each joint that keeps it full, one more at the wrist, and the forearm. */
export const number = (d, s) => 1 + d * 3 + s, HALF = 1 + DIGITS.length * 3, WRIST = HALF * 2 - 1, FOREARM = WRIST + 1;
const ease = (t) => t * t * (3 - 2 * t);
/** How the bones on both sides of the wrist share what lies `z` along the arm. The wrist bends over the whole heel of the hand, as far as `reach` to each side. */
export function heel(z, much = 1, w = new Map(), reach = 0.028) {
  const turned = (z + 0.015) / reach, k = ease(Math.min(1, Math.abs(turned)));
  return w.set(WRIST, much * (1 - k)).set(turned < 0 ? 0 : FOREARM, much * k);
}
/** Leaves a point with the four bones that hold it most. The fifth one's share comes off all of them, so that nothing jumps from one point to the next. */
export function few(w) {
  const all = [...w].sort((a, b) => b[1] - a[1]), fifth = all[4]?.[1] ?? 0, kept = all.slice(0, 4).map(([bone, much]) => [bone, much - fifth]), sum = kept.reduce((t, [, much]) => t + much, 0);
  return new Map(kept.filter(([, much]) => much > 0).map(([bone, much]) => [bone, much / sum]));
}
/**
 * Says how much each bone holds a point that the digits hold as `held` says. `reach` is how far the wrist's bend spreads. The
 * bones that turn half way keep a knuckle full, but would push a web out when its digits close. Further than `loose` from
 * where a digit starts, and where two fingers share the skin, they let go of it, so that it folds in.
 */
export function holder(bones, thick, reach, loose = Infinity) {
  const half = bones.map((b) => [1, 2].map((s) => seenFrom({ p: b[s].p, q: b[s - 1].q.clone().slerp(b[s].q, 0.5) }))), roots = bones.map((b) => seenFrom(b[0])), l = V();
  return (p, held) => {
    const w = new Map(), add = (bone, much) => { if (much > 0) w.set(bone, (w.get(bone) ?? 0) + much); };
    /** Shares `much` out along a joint: what is before it, what turns half way, and what is past it. */
    const joint = (t, much, before, middle, past) => { const k = ease(Math.min(1, Math.abs(t))) * much; add(middle, much - k); (t < 0 ? before : past)(k); };
    let all = 0;
    const both = held.reduce((a, b) => a + b, 0), parts = held.map((u, d) => { const k = u > 0 && u < 1 && loose < Infinity ? (1 - smoothstep(roots[d](p, l).length(), loose, loose * 1.8)) * (1 - smoothstep(both - u - (d ? held[0] : 0), 0, 0.15)) : 1, some = Math.min(2 * u, 2 - 2 * u), whole = Math.max(0, 2 * u - 1) + (some * (1 - k)) / 2; all += some * k + whole; return { d, some: some * k, whole }; }), scale = all > 1 ? 1 / all : 1;
    for (const { d, some, whole } of parts) {
      if (some + whole < 1e-4) continue;
      add(HALF + d * 3, some * scale);
      const past = (s) => { half[d][s - 1](p, l); return -l.z / (thick[d] * lerp(0.55, 0.95, smoothstep(l.y, -thick[d], thick[d]))); };
      joint(past(1), whole * scale, (k) => add(number(d, 0), k), HALF + d * 3 + 1, (k) => joint(past(2), k, (m) => add(number(d, 1), m), HALF + d * 3 + 2, (m) => add(number(d, 2), m)));
    }
    // Digits have no part in the bend of the wrist.
    return all < 1 ? heel(p.z, 1 - all, w, reach) : w;
  };
}

/**
 * How the game moves each bone from where the model was made when it bends the digits. `digits` is written as in arm.ts: three
 * curls for each, then its spread and its twist. `shares` says how much of its first bend each digit makes where it starts, and
 * the next joint makes the rest (`bend` in src/render/jointedHand.ts). The palm and the arm stay where they are.
 */
export function bent(bones, straight, digits, shares = []) {
  const moves = new Map([0, WRIST, FOREARM].map((bone) => [bone, new THREE.Matrix4()])), ONE = V(1, 1, 1), none = new THREE.Quaternion();
  bones.forEach((parts, d) => {
    let parent = new THREE.Matrix4(), rest = none;
    const share = shares[d] ?? 1;
    parts.forEach(({ p, q }, s) => {
      const before = s ? parts[s - 1] : { p: V(), q: none }, back = before.q.clone().invert(), at = p.clone().sub(before.p).applyQuaternion(back), way = new THREE.Quaternion(...straight[d][s]);
      const [spread = 0, twist = 0] = s ? [] : digits[d].slice(3), turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(-digits[d][s], spread, twist, 'YXZ')), made = way.clone().invert().multiply(back).multiply(q);
      if (s === 1) turn.premultiply(way.clone().invert().multiply(rest).multiply(way));
      if (!s) { rest = none.clone().slerp(turn, 1 - share); turn.slerp(none, 1 - share); }
      /** The bone's place now, and where it was, with a `part` of the bend. */
      const place = (from, bend, part) => from.clone().multiply(new THREE.Matrix4().compose(at, way.clone().multiply(none.clone().slerp(bend, part)), ONE)), was = new THREE.Matrix4().compose(before.p, before.q, ONE), now = place(parent, turn, 1);
      moves.set(number(d, s), now.clone().multiply(place(was, made, 1).invert()));
      moves.set(HALF + d * 3 + s, place(parent, turn, 0.5).multiply(place(was, made, 0.5).invert()));
      parent = now;
    });
  });
  return moves;
}

/** Distance to a line of points and how far along it from 0 to 1, seen from above. */
export function lineOn(points) {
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


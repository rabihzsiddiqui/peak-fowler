// Makes Kestrel's first-person hand and forearm from the shape in sculpt-kestrel-hand.mjs and the skin in kestrel-hand-skin.mjs:
// a model with bones, and pictures of its colour, of the way its surface faces and of how rough it is.
// Run it with `node tools/bake-kestrel-hand.mjs <folder>/anny/data/mpfb2` after changing any number there, with the same folder
// as for bake-body.mjs. It takes about a minute with four processors, and a third of that for a rough one with SIZE=1024 QUICK=1.
// OUT=<folder> saves it somewhere else.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { beneath, polish, skinOf } from './kestrel-hand-skin.mjs';
import { fill, layout, light, model, pictures, sculpted, shared, short } from './paint.mjs';
import { bent, CORNERS, DIGITS, facing, few, holder, number, seenFrom } from './real-hand.mjs';
import { grow, PARTS, LOOSE, REACH, SHARES } from './sculpt-kestrel-hand.mjs';
import { solid } from './solid.mjs';
import { pack, pieces, unfold } from './unfold.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const OUT = process.env.OUT ? new URL(`file://${process.env.OUT}/`) : new URL('../src/assets/hand/', import.meta.url);
/** The dots along each side of the pictures. */
const SIZE = Number(process.env.SIZE ?? 1536), THREADS = 4;
/** How many points a face of the model has along a side in the full sculpt. */
const ROW = PARTS + 1;
/** How far a face may be from the full sculpt, in metres. One that digits share folds when they close, and may not be longer than this from corner to corner. */
const NEAR = 0.00011, SHORT = 0.003;
/** How she closes her hand for Ray, as in src/render/arm.ts, and how far its shade reaches in metres. */
const CLOSED = [[0.36, 0.27, 0.3, -0.24, 0.22], [0.35, 0.13, 0.06, 0.07], [1.3, 1.82, 1.05, 0.02], [1.36, 1.88, 1.05], [1.36, 1.82, 0.95, -0.05]], SHADED = 0.025;
/** How much further apart the digits lie on the picture than on the hand, from the thumb to the little finger, in radians. */
const FAN = [0, 0.06, 0, -0.15, -0.32];

// ---- Work that is shared between threads ----
if (!isMainThread) work(workerData);

/** Lights every point of the full sculpt from all round, and paints rows of the pictures. */
function work({ full, looks, mesh, plan, next }) {
  const { P, N, S, F, SHADE, LATTICE } = full;
  light(full, solid(P, F), new Int32Array(next));
  const lit = new Int32Array(next, 4, 1);
  Atomics.add(lit, 0, 1); Atomics.notify(lit, 0);
  for (let seen = Atomics.load(lit, 0); seen < THREADS; seen = Atomics.load(lit, 0)) Atomics.wait(lit, 0, seen);

  const skin = skinOf({ ...looks, bones: looks.bones.map((parts) => parts.map(({ p: at, q: way, long }) => ({ p: V(...at), q: new THREE.Quaternion(...way), long }))) });
  const p = V(), g = V(), t1 = V(), t2 = V(), out = V(), held = new Float64Array(5), E = 0.00012, { K, CP, Q, AT } = mesh;
  fill(new Int32Array(next, 8, 1), plan, mesh, out, ([i, j, k], take, _u, _v, f, share, n, e1, e2) => {
    if (K[i] < 0) {
      // A nail. Its underside has places past one.
      const d = (-K[i] - 1) % 5, cu = take(CP, 2, 0), cv = take(CP, 2, 1), eu = 0.02, ev = 0.01, paint = K[i] < -5 ? beneath() : polish(d, cu, cv);
      if (K[i] < -5) { out.copy(n); return paint; }
      // How the height changes across the triangle.
      const hu = (polish(d, cu + eu, cv).h - paint.h) / eu, hv = (polish(d, cu, cv + ev).h - paint.h) / ev;
      const du = [CP[j * 2] - CP[i * 2], CP[k * 2] - CP[i * 2]], dv = [CP[j * 2 + 1] - CP[i * 2 + 1], CP[k * 2 + 1] - CP[i * 2 + 1]], h1 = (hu * du[0] + hv * dv[0]) / 1000, h2 = (hu * du[1] + hv * dv[1]) / 1000;
      const l11 = e1.dot(e1), l12 = e1.dot(e2), l22 = e2.dot(e2), det = l11 * l22 - l12 * l12 || 1e-18, s = (h1 * l22 - h2 * l12) / det, t = (h2 * l11 - h1 * l12) / det;
      out.copy(n).addScaledVector(e1, -s).addScaledVector(e2, -t).normalize();
      return paint;
    }
    // Where this dot lies on the full sculpt, between four of its points.
    let x = 0, y = 0;
    for (let o = 0; o < 3; o++) { x += AT[f * 6 + o * 2] * share[o]; y += AT[f * 6 + o * 2 + 1] * share[o]; }
    x = clamp(x, 0, 1) * PARTS; y = clamp(y, 0, 1) * PARTS;
    const col = Math.min(PARTS - 1, Math.floor(x)), row = Math.min(PARTS - 1, Math.floor(y)), at = Q[f] * ROW * ROW + row * ROW + col, u = x - col, v = y - row;
    const four = [LATTICE[at], LATTICE[at + 1], LATTICE[at + ROW], LATTICE[at + ROW + 1]], much = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], read = (A, s, o) => A[four[0] * s + o] * much[0] + A[four[1] * s + o] * much[1] + A[four[2] * s + o] * much[2] + A[four[3] * s + o] * much[3];
    p.set(read(P, 3, 0), read(P, 3, 1), read(P, 3, 2)); g.set(read(N, 3, 0), read(N, 3, 1), read(N, 3, 2)).normalize();
    for (let o = 0; o < 5; o++) held[o] = read(S, 5, o);
    // Never far from the way the simple mesh faces, or its edge would show.
    if (g.dot(n) < 0.6) g.lerp(n, 0.5).normalize();
    const paint = skin(p, g, held);
    t1.set(Math.abs(g.x) < 0.8 ? 1 : 0, Math.abs(g.x) < 0.8 ? 0 : 1, 0).cross(g).normalize(); t2.crossVectors(g, t1);
    out.copy(p).addScaledVector(t1, E); const h1 = (skin(out, g, held, false) - paint.h) / (E * 1000);
    out.copy(p).addScaledVector(t2, E); const h2 = (skin(out, g, held, false) - paint.h) / (E * 1000);
    out.copy(g).addScaledVector(t1, -h1).addScaledVector(t2, -h2).normalize();
    // Light that sinks into skin comes out red, so its hollows are warm.
    const shade = clamp(read(SHADE, 1, 0) * 1.06, 0.15, 1), warm = [shade ** 0.45, shade ** 0.8, shade ** 0.9];
    return { colour: paint.colour.map((o, l) => o * warm[l]), rough: lerp(1, paint.rough, smoothstep(shade, 0.1, 0.45)) };
  });
  parentPort.close();
}

// ---- The mesh ----
if (isMainThread) await bake();

async function bake() {
  const started = Date.now(), log = (text) => console.log(`${((Date.now() - started) / 1000).toFixed(1)} s  ${text}`);
  const hand = grow(process.argv[2]), { fine, lattice, bones, thick, ends, nails } = hand, mesh = simple(hand), { verts } = mesh, full = sculpted(fine, lattice);
  log(`${verts.length} points, ${mesh.faces.length} triangles of skin, ${fine.P.length} points in the full sculpt`);

  // ---- The picture's layout ----
  const flats = cut(mesh, bones).map(({ faces, place }) => ({ faces, points: unfold(mesh, faces, 120, place).points }));
  // Each nail is a small sheet, with its underside beside it.
  const nailFlat = nails.map((rows, d) => { const wide = 2 * ends[d].side, top = rows.filter((r) => !r[0].under), low = rows.filter((r) => r[0].under), long = (rows) => Math.abs(rows.at(-1)[0].v - rows[0][0].v) * ends[d].long; return [[wide, long(top)], [wide * 0.5, long(low) * 0.5]]; });
  const sheets = nailFlat.flat(), laid = pack([...flats.map(({ faces, points }) => faces.map((f) => f.map(({ t }) => points.get(t)))), ...sheets.map(([w, l]) => [[[0, 0], [w, 0], [w, l]], [[0, 0], [w, l], [0, l]]])], ...(process.env.QUICK ? [8, 120] : [24]));
  log(`${flats.length} pieces, the picture is ${(laid.metres * 1000).toFixed(0)} mm wide, ${(SIZE / laid.metres / 1000).toFixed(1)} dots to a millimetre`);

  // ---- One list of points, each with its place on the picture ----
  const points = [], known = new Map(), faces = [], hold = holder(bones, thick, REACH, LOOSE), holds = verts.map((v) => few(hold(v.p, v.held)));
  flats.forEach(({ faces: list, points: flat }, i) => {
    for (const f of list) faces.push(Object.assign(f.map(({ v, t }) => {
      const key = `${v},${t}`;
      if (!known.has(key)) known.set(key, points.push({ ...verts[v], uv: laid.laid[i](flat.get(t)), claw: 0, u: 0, v: 0, w: holds[v] }) - 1);
      return known.get(key);
    }), { face: f.face, on: f.map((corner) => corner.at) }));
  });
  nails.forEach((rows, d) => {
    const split = rows.findIndex((r) => r[0].under), w = rows[0].length;
    // The underside begins at the rim of the top.
    [rows.slice(0, split), [rows[split - 1], ...rows.slice(split)]].forEach((part, side) => {
      const first = points.length, i = flats.length + d * 2 + side, [wide, long] = sheets[i - flats.length], place = laid.laid[i], from = part[0][0].v, to = part.at(-1)[0].v, ways = facing({ P: part.flat().map(({ p }) => p), F: part.slice(1).flatMap((_, r) => Array.from({ length: w - 1 }, (_, c) => [r * w + c, r * w + c + 1, (r + 1) * w + c + 1, (r + 1) * w + c])) });
      part.forEach((row, r) => row.forEach(({ p, u, v }, c) => {
        points.push({ p, n: ways[r * w + c], uv: place([(c / (w - 1)) * wide, ((v - from) / (to - from)) * long]), held: DIGITS.map((_, i) => +(i === d)), claw: d + 1 + side * 5, u, v, w: new Map([[number(d, 2), 1]]) });
        if (r < part.length - 1 && c < w - 1) { const a = first + r * w + c, b = a + w; faces.push([a, a + 1, b + 1], [a, b + 1, b]); }
      }));
    });
  });
  log(`${points.length} points, ${faces.length} triangles with nails`);
  // What a sleeve covers comes last, so that it can be left out: everything further up the arm than this.
  const far = (f) => Math.min(...f.map((i) => points[i].p.z)) > 0.05;
  faces.sort((a, b) => far(a) - far(b));
  const bare = faces.filter((f) => !far(f)).length;

  closedShade(points, faces, bent(bones, hand.straight, CLOSED, SHARES));
  log('shaded');

  // ---- The pictures ----
  const next = new SharedArrayBuffer(16), skin = { mesh: shared(points, faces), plan: layout(points, faces, SIZE) };
  const looks = { thick, ends, bones: bones.map((parts) => parts.map(({ p, q, long }) => ({ p: p.toArray(), q: q.toArray(), long }))) };
  await Promise.all(Array.from({ length: THREADS }, () => new Promise((done, fail) => new Worker(fileURLToPath(import.meta.url), { workerData: { full, looks, ...skin, next } }).on('error', fail).on('exit', done))));
  log('painted');
  mkdirSync(fileURLToPath(OUT), { recursive: true });
  await pictures(skin.plan, 'skin', OUT);
  const digits = bones.map((parts, d) => ({ at: short(parts[0].p.toArray()), long: short(parts.map(({ long }) => long)), bound: parts.map(({ q }, s) => short((s ? parts[s - 1].q.clone().invert().multiply(q) : q).toArray())), straight: hand.straight[d].map((q) => short(q)), ...(SHARES[d] < 1 && { share: SHARES[d] }) }));
  model({ digits, tip: short([0, 0, -ends[1].long * 1.03]) }, [['skin', { points, faces, shown: bare * 3 }]], OUT, 0.43);
  log('saved');
}

/** Finds how much darker each point is where digits and palm keep the light from each other once the hand is closed, as `shade` from 0 to 1. `moves` says how each bone moves until then. */
function closedShade(points, faces, moves) {
  const lit = (place, S) => {
    const P = new Float64Array(points.length * 3), N = P.slice(), SHADE = new Float32Array(points.length);
    points.forEach((v, i) => { const { p, n } = place(v); p.toArray(P, i * 3); n.toArray(N, i * 3); });
    light({ P, N, S, SHADE }, solid(P, faces.flat()), new Int32Array(1), undefined, SHADED);
    return SHADE;
  };
  const t = V(), closed = ({ p, n, w }) => {
    const to = V(), way = V();
    for (const [bone, much] of w) { to.addScaledVector(t.copy(p).applyMatrix4(moves.get(bone)), much); way.addScaledVector(t.copy(n).transformDirection(moves.get(bone)), much); }
    return { p: to, n: way.normalize() };
  };
  const before = lit((v) => v, Float32Array.from(points.flatMap(({ held }) => [...held]))), now = lit(closed, new Float32Array(points.length * 5));
  // Spread softly over the skin, so that it has no edges while the hand opens. Points along the seams lie in the same place.
  const same = new Map(), of = points.map(({ p }) => { const at = p.toArray().map((x) => Math.round(x * 1e6)).join(); if (!same.has(at)) same.set(at, same.size); return same.get(at); });
  const near = Array.from({ length: same.size }, () => new Set());
  for (const [a, b, c] of faces) for (const [i, j] of [[a, b], [b, c], [c, a]]) { near[of[i]].add(of[j]); near[of[j]].add(of[i]); }
  let shade = new Float64Array(same.size);
  points.forEach((_, i) => { shade[of[i]] = clamp(1 - now[i] / before[i], 0, 0.85); });
  for (let turn = 0; turn < 4; turn++) shade = shade.map((much, i) => { let sum = 0; for (const j of near[i]) sum += shade[j]; return near[i].size ? (much + sum / near[i].size) / 2 : much; });
  points.forEach((v, i) => { v.shade = Math.min(0.85, shade[of[i]] * 1.6); });
}

/**
 * The mesh of the game: each face of the grid as two triangles, split where they lie closer to the full sculpt. A face that is
 * too coarse for a round outline becomes four first. The ones beside it get the new points on their edges as well.
 */
function simple({ once, fine, lattice }) {
  const verts = once.P.map((_, i) => ({ p: fine.P[i], n: fine.N[i], held: fine.S[i] })), uv = once.UV.map((x) => x), faces = [];
  const spot = (face, [x, y]) => lattice[face * ROW * ROW + Math.round(y * PARTS) * ROW + Math.round(x * PARTS)], key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a), half = (a, b) => a.map((x, i) => (x + b[i]) / 2);
  const coarse = (f, face) => {
    const four = f.map((v) => verts[v]), [a, b, c, d] = four.map(({ p }) => p), up = c.clone().sub(a).cross(d.clone().sub(b)).normalize(), flat = V(), other = V();
    if (Math.min(...four.map(({ p }) => p.z)) > 0.02) return false;
    if (Math.max(a.distanceTo(c), b.distanceTo(d)) > SHORT && [0, 1, 2, 3, 4].some((i) => { const much = four.reduce((sum, { held }) => sum + held[i], 0) / 4; return much > 0.1 && much < 0.9; })) return true;
    for (let y = 0; y < ROW; y++) for (let x = 0; x < ROW; x++) if (Math.abs(flat.lerpVectors(a, b, x / PARTS).lerp(other.lerpVectors(d, c, x / PARTS), y / PARTS).sub(fine.P[spot(face, [x / PARTS, y / PARTS])]).dot(up)) > NEAR) return true;
    return false;
  };
  const four = once.F.map(coarse), open = new Set(once.F.flatMap((f, face) => (four[face] ? f.map((v, k) => key(v, f[(k + 1) % 4])) : []))), known = new Map(), halves = new Map();
  /** A new point of the mesh, at a place on a face. */
  const point = (face, at, t) => { const i = spot(face, at); if (!known.has(i)) known.set(i, verts.push({ p: fine.P[i], n: fine.N[i], held: fine.S[i] }) - 1); return { v: known.get(i), t, at }; };
  const add = (face, ...three) => faces.push(Object.assign(three.map((corner) => ({ ...corner })), { face }));
  const quad = (face, a, b, c, d) => {
    const middle = fine.P[spot(face, half(a.at, c.at))], off = (a, b) => verts[a.v].p.clone().lerp(verts[b.v].p, 0.5).distanceTo(middle);
    if (off(a, c) < off(b, d)) add(face, a, b, c), add(face, a, c, d); else add(face, b, c, d), add(face, b, d, a);
  };
  once.F.forEach((f, face) => {
    const corners = f.map((v, k) => ({ v, t: once.T[face][k], at: CORNERS[k] }));
    const between = corners.map((a, k) => {
      const b = corners[(k + 1) % 4], pair = key(a.t, b.t);
      if (!open.has(key(a.v, b.v))) return null;
      if (!halves.has(pair)) halves.set(pair, uv.push(half(uv[a.t], uv[b.t])) - 1);
      return point(face, half(a.at, b.at), halves.get(pair));
    });
    if (four[face]) {
      const middle = point(face, [0.5, 0.5], uv.push(half(uv[corners[0].t], uv[corners[2].t])) - 1);
      corners.forEach((corner, k) => quad(face, corner, between[k], middle, between[(k + 3) % 4]));
    } else if (between.some(Boolean)) {
      // All round from one of the new points.
      const round = corners.flatMap((corner, k) => (between[k] ? [corner, between[k]] : [corner])), first = round.indexOf(between.find(Boolean)), at = (i) => round[(first + i) % round.length];
      for (let i = 1; i + 1 < round.length; i++) add(face, at(0), at(i), at(i + 1));
    } else quad(face, ...corners);
  });
  return { verts, uv, faces };
}

/** Cuts the skin into pieces that lie flat: the back of the hand with the backs of the digits, the palm, the fronts of the fingers, the webs, and the forearm. Some come with other places for their points while they are laid flat. */
function cut(mesh, bones) {
  const [whole, ...rest] = pieces(mesh), key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a), around = new Map(), halves = new Map(), add = (map, at, i) => map.set(at, [...(map.get(at) ?? []), i]);
  whole.forEach((f, i) => { add(halves, f.face, i); f.forEach(({ t }, k) => add(around, key(t, f[(k + 1) % 3].t), i)); });
  const next = whole.map((f) => f.flatMap(({ t }, k) => around.get(key(t, f[(k + 1) % 3].t))));
  /** What can be reached from some faces without leaving those that `inside` picks. */
  const reach = (open, inside) => { const seen = new Set(); while (open.length) { const i = open.pop(); if (!seen.has(i) && inside(i)) { seen.add(i); open.push(...next[i]); } } return seen; };
  // Both halves of a face stay together.
  const looks = whole.map((f) => { const all = halves.get(f.face).flatMap((i) => whole[i]).map(({ v }) => mesh.verts[v]), mean = (get) => all.reduce((sum, v) => sum + get(v), 0) / all.length; return { x: mean((v) => v.p.x), z: mean((v) => v.p.z), up: mean((v) => v.n.y), web: [1, 2, 3].some((d) => mean((v) => Math.min(v.held[d], v.held[d + 1])) > 0.12) }; });
  // The palm is what can be reached from its middle without going round the little finger's side of the hand.
  const from = looks.flatMap(({ x, z, up }, i) => (up < -0.8 && Math.hypot(x, z + 0.062) < 0.018 ? [i] : [])), front = reach(from, (i) => looks[i].up < -0.1 || looks[i].x < 0.018), top = reach([looks.findIndex(({ x, z, up }) => up > 0.9 && Math.hypot(x, z + 0.062) < 0.018)], (i) => !front.has(i));
  // The fronts of the fingers come off along the crease at their root.
  const seen = bones.map(([one]) => seenFrom(one)), beyond = (d, f) => halves.get(f.face).every((i) => whole[i].every(({ v }) => mesh.verts[v].held[d] > 0.6 && -seen[d](mesh.verts[v].p).z > 0.5 * bones[d][0].long)), parts = [[], [], [], [], [], [], []];
  // The skin between the fingers turns both ways at once, so it only lies flat by itself.
  whole.forEach((f, i) => parts[top.has(i) ? (looks[i].web && looks[i].up < 0.35 ? 6 : 0) : [1, 2, 3, 4].find((d) => beyond(d, f)) + 1 || 1].push(f));
  // Pieces that were cut apart no longer share places on the picture.
  return [...parts.flatMap((faces, k) => {
    const own = new Map();
    for (const f of faces) for (const corner of f) { if (!own.has(corner.t)) own.set(corner.t, mesh.uv.push([...mesh.uv[corner.t]]) - 1); corner.t = own.get(corner.t); }
    return pieces({ uv: mesh.uv, faces }).map((faces, i) => ({ faces, place: k || i ? undefined : slim(bones) }));
  }), ...rest.map((faces) => ({ faces, place: far }))];
}
/** The backs of the fingers are drawn a little slimmer than they are and further apart, which leaves room between them. */
function slim(bones) {
  const seen = bones.map((parts) => parts.map(seenFrom)), l = V(), UP = V(0, 1, 0);
  return ({ p, held }) => {
    const out = p.clone();
    held.forEach((much, d) => {
      if (!d || !much) return;
      const s = seen[d][2](p, l).z < 0 ? 2 : seen[d][1](p, l).z < 0 ? 1 : 0, { p: knuckle } = bones[d][0];
      seen[d][s](p, l);
      // Most of all at their roots, where the skin turns down between them.
      const less = s ? 0.12 : lerp(0.4, 0.12, smoothstep(-l.z / bones[d][0].long, 0.3, 0.95));
      const thin = p.clone().addScaledVector(V(l.x, l.y, 0).applyQuaternion(bones[d][s].q), -less).sub(knuckle).applyAxisAngle(UP, FAN[d]).add(knuckle);
      out.addScaledVector(thin.sub(p), much);
    });
    return out;
  };
}
/** The forearm is drawn smaller the further it is from the hand, as there is less and less to see on it. */
function far({ p }) {
  const small = (z) => lerp(1, 0.52, smoothstep(z, 0, 0.05)) * lerp(1, 0.3, smoothstep(z, 0.16, 0.3)), STEPS = 24;
  let along = 0;
  for (let i = 0; i < STEPS; i++) along += (small((p.z * (i + 0.5)) / STEPS) * p.z) / STEPS;
  return V(p.x * small(p.z), p.y * small(p.z), along);
}

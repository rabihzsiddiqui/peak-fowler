// Makes Tusk's first-person hand from the shape in sculpt-tusk-hand.mjs and the skin in tusk-hand-skin.mjs: a model with
// bones, and pictures of its colour, of the way its surface faces and of how rough it is.
// Run it with `node tools/bake-tusk-hand.mjs <folder>/anny/data/mpfb2` after changing any number there, with the same folder
// as for bake-body.mjs. It takes about 70 seconds with four processors, and half of that for a rough one with SIZE=1024 QUICK=1.
// OUT=<folder> saves it somewhere else.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { CORNERS, DIGITS, FOREARM, grow, heel, holder, number, PARTS, seenFrom } from './sculpt-tusk-hand.mjs';
import { solid } from './solid.mjs';
import { bracer } from './tusk-bracer.mjs';
import { hair, stubble } from './tusk-hair.mjs';
import { horn, mix, skinOf, TONES } from './tusk-hand-skin.mjs';
import { pack, pieces, unfold } from './unfold.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const OUT = process.env.OUT ? new URL(`file://${process.env.OUT}/`) : new URL('../src/assets/tusk-hand/', import.meta.url);
/** The dots along each side of the skin's picture and of the leather's. */
const SIZE = Number(process.env.SIZE ?? 1536), LEATHER = Math.min(1024, SIZE), THREADS = 4;
/** How many points a face of the model has along a side in the full sculpt. */
const ROW = PARTS + 1;
/** How much further apart the digits lie on the picture than on the hand, from the thumb to the little finger, in radians. */
const FAN = [0, 0.06, 0, -0.15, -0.32];
/** How far under the cuff one can see the skin, in millimetres. */
const DEEP = 18;

/** How far the skin under the cuff reaches from the middle of the arm, one way round it. Thumb and fingers don't count. */
const armOf = ({ ray }, S) => (round, z, low) => {
  const x = Math.cos(round), y = Math.sin(round), far = 0.1;
  return far - ray(x * far, low + y * far, z, -x, -y, 0, far, (i) => S[i * 5] + S[i * 5 + 1] + S[i * 5 + 2] + S[i * 5 + 3] + S[i * 5 + 4] > 0.3);
};

// ---- Work that is shared between threads ----
if (!isMainThread) work(workerData);

/** Lights every point of the full sculpt from all round, and paints rows of the pictures, as told. */
function work({ full, looks, mesh, plan, straps, next }) {
  const { P, N, S, F, SHADE, LATTICE } = full, turn = new Int32Array(next), body = solid(P, F), worn = bracer(armOf(body, S));
  const count = P.length / 3, p = V(), n = V(), g = V(), dirs = [], RAYS = 28, FAR = 0.014, LIFT = 0.0002;
  for (let i = 0; i < RAYS; i++) { const y = 1 - (i + 0.5) / RAYS, a = i * 2.399963, r = Math.sqrt(1 - y * y); dirs.push(V(Math.cos(a) * r, y, Math.sin(a) * r)); }
  const up = V(0, 1, 0), q = new THREE.Quaternion(), dir = V();
  for (;;) {
    const from = Atomics.add(turn, 0, 256);
    if (from >= count) break;
    for (let i = from; i < Math.min(count, from + 256); i++) {
      p.fromArray(P, i * 3); n.fromArray(N, i * 3);
      // Digits move, so they don't keep light from each other.
      const other = (j) => { for (let d = 0; d < 5; d++) if (S[j * 5 + d] > 0.6 && S[i * 5 + d] < 0.4) return true; return false; };
      let open = 0, all = 0;
      q.setFromUnitVectors(up, n);
      for (const way of dirs) {
        dir.copy(way).applyQuaternion(q);
        open += (body.ray(p.x + n.x * LIFT, p.y + n.y * LIFT, p.z + n.z * LIFT, dir.x, dir.y, dir.z, FAR, other) / FAR) ** 0.75 * way.y; all += way.y;
      }
      // The cuff stands over the skin that comes out from under it.
      SHADE[i] = (open / all) * lerp(0.12, 1, smoothstep(worn.ahead(p), -2, 13));
    }
  }
  parentPort.postMessage('lit');
  const lit = new Int32Array(next, 4, 1);
  Atomics.add(lit, 0, 1); Atomics.notify(lit, 0);
  for (let seen = Atomics.load(lit, 0); seen < THREADS; seen = Atomics.load(lit, 0)) Atomics.wait(lit, 0, seen);

  const skin = skinOf({ ...looks, bones: looks.bones.map((parts) => parts.map(({ p: at, q: way, long }) => ({ p: V(...at), q: new THREE.Quaternion(...way), long }))) });
  const a = V(), b = V(), c = V(), e1 = V(), e2 = V(), t1 = V(), t2 = V(), out = V(), held = new Float64Array(5), E = 0.00014, { K, CP, Q, AT } = mesh;
  /** The skin or a claw at a dot of the triangle `f`. `take` reads what the points of its triangle hold. */
  const flesh = ([i, j, k], take, _u, _v, f, share) => {
    if (K[i] < 0) {
      const d = -K[i] - 1, cu = take(CP, 2, 0), cv = take(CP, 2, 1), eu = 0.002, ev = 0.003, paint = horn(d, cu, cv);
      // How the height changes across the triangle.
      const hu = (horn(d, cu + eu, cv).h - paint.h) / eu, hv = (horn(d, cu, cv + ev).h - paint.h) / ev;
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
    // Light that sinks into skin comes out red, so its hollows are warm. They don't shine.
    const shade = read(SHADE, 1, 0), hairs = stubble(p, g, worn.ahead(p)), dim = clamp(shade, 0.12, 1), warm = [dim ** 0.55, dim ** 0.85, dim ** 0.95];
    return { colour: mix(paint.colour, TONES.hair, hairs * 0.85).map((o, l) => o * warm[l]), rough: lerp(1, paint.rough, smoothstep(shade, 0.1, 0.45)) };
  };
  paintAll(new Int32Array(next, 8, 1), plan, mesh, flesh);
  paintAll(new Int32Array(next, 12, 1), straps.plan, straps.mesh, (_, take, u, v) => worn.paint(u, v, n, out));
  parentPort.close();

  /** Fills in every dot of a picture that a triangle covers. `make` gives its colour and roughness, and leaves the way it faces in `out`. */
  function paintAll(rows, { tri, wa, wb, colour, facing, coarse, size, uv }, { P, N, T, F }, make) {
    const tang = V(), bi = V(), side = V(), m = new THREE.Matrix3(), place = [0, 0, 0];
    for (;;) {
      const y0 = Atomics.add(rows, 0, 8);
      if (y0 >= size) return;
      for (let y = y0; y < Math.min(size, y0 + 8); y++) for (let x = 0; x < size; x++) {
        const at = y * size + x, f = tri[at];
        if (f < 0) continue;
        const [i, j, k] = [F[f * 3], F[f * 3 + 1], F[f * 3 + 2]], v = wa[at], w = wb[at], u = 1 - v - w, take = (A, s, o) => A[i * s + o] * u + A[j * s + o] * v + A[k * s + o] * w;
        place[0] = i; place[1] = j; place[2] = k;
        n.set(take(N, 3, 0), take(N, 3, 1), take(N, 3, 2)).normalize();
        // The frame that the graphics card will build for this triangle.
        a.fromArray(P, i * 3); b.fromArray(P, j * 3); c.fromArray(P, k * 3); e1.subVectors(b, a); e2.subVectors(c, a);
        const [ua, va, ub, vb, uc, vc] = [uv[T[i] * 2], uv[T[i] * 2 + 1], uv[T[j] * 2], uv[T[j] * 2 + 1], uv[T[k] * 2], uv[T[k] * 2 + 1]], du1 = ub - ua, dv1 = vb - va, du2 = uc - ua, dv2 = vc - va;
        side.crossVectors(e2, n); tang.copy(side).multiplyScalar(du1); bi.copy(side).multiplyScalar(dv1);
        side.crossVectors(n, e1); tang.addScaledVector(side, du2); bi.addScaledVector(side, dv2);
        const flip = Math.sign(e1.dot(side.crossVectors(e2, n))) || 1, most = flip / Math.sqrt(Math.max(tang.lengthSq(), bi.lengthSq()));
        tang.multiplyScalar(most); bi.multiplyScalar(most);
        const paint = make(place, take, (x + 0.5) / size, (y + 0.5) / size, f, [u, v, w]);
        m.set(tang.x, bi.x, n.x, tang.y, bi.y, n.y, tang.z, bi.z, n.z).invert();
        out.applyMatrix3(m).normalize();
        facing[at * 2] = Math.round(clamp(out.x * 0.5 + 0.5, 0, 1) * 255); facing[at * 2 + 1] = Math.round(clamp(out.y * 0.5 + 0.5, 0, 1) * 255);
        coarse[at] = Math.round(clamp(paint.rough, 0, 1) * 255);
        for (let o = 0; o < 3; o++) colour[at * 3 + o] = clamp(paint.colour[o], 0, 1);
      }
    }
  }
}

// ---- The mesh ----
if (isMainThread) await bake();

async function bake() {
  const started = Date.now(), log = (text) => console.log(`${((Date.now() - started) / 1000).toFixed(1)} s  ${text}`);
  const hand = grow(process.argv[2]), { once, fine, lattice, bones, thick, lines, claws } = hand, at = (face, x, y) => lattice[face * ROW * ROW + y * ROW + x];
  const verts = once.P.map((_, i) => ({ p: fine.P[i], n: fine.N[i], held: fine.S[i] })), mesh = { verts, uv: once.UV.map((x) => x), faces: [] };
  const full = sculpted(fine, lattice), body = solid(full.P, full.F), worn = bracer(armOf(body, full.S)), { leather, gold } = worn;
  // Each face of the sculpt becomes two triangles, split where they lie closer to it. What lies deep under the cuff stays out.
  once.F.forEach((f, face) => {
    if (f.every((v) => worn.ahead(verts[v].p) < -DEEP)) return;
    const corners = f.map((v, k) => ({ v, t: once.T[face][k], at: CORNERS[k] })), middle = fine.P[at(face, PARTS / 2, PARTS / 2)], off = (i, j) => verts[f[i]].p.clone().lerp(verts[f[j]].p, 0.5).distanceTo(middle);
    for (const three of off(0, 2) < off(1, 3) ? [[0, 1, 2], [0, 2, 3]] : [[1, 2, 3], [1, 3, 0]]) mesh.faces.push(Object.assign(three.map((k) => ({ ...corners[k] })), { face }));
  });
  log(`${verts.length} points, ${mesh.faces.length} triangles of skin, ${fine.P.length} points in the full sculpt`);

  // ---- The picture's layout ----
  const flats = cut(mesh, bones).map((faces, i) => ({ faces, points: unfold(mesh, faces, 120, i ? undefined : slim(bones)).points }));
  const metres = 0.034, clawFlat = [[[0, 0], [metres, 0], [metres, metres]], [[0, 0], [metres, metres], [0, metres]]];
  const laid = pack([...flats.map(({ faces, points }) => faces.map((f) => f.map(({ t }) => points.get(t)))), ...claws.map(() => clawFlat)], ...(process.env.QUICK ? [8, 120] : [24]));
  log(`${flats.length} pieces, the picture is ${(laid.metres * 1000).toFixed(0)} mm wide, ${(SIZE / laid.metres / 1000).toFixed(1)} dots to a millimetre`);

  // ---- One list of points, each with its place on the picture ----
  const points = [], known = new Map(), faces = [], hold = holder(bones, thick), holds = verts.map((v) => hold(v.p, v.held));
  flats.forEach(({ faces: list, points: flat }, i) => {
    for (const f of list) faces.push(Object.assign(f.map(({ v, t }) => {
      const key = `${v},${t}`;
      if (!known.has(key)) known.set(key, points.push({ ...verts[v], uv: laid.laid[i](flat.get(t)), claw: 0, u: 0, v: 0, w: holds[v] }) - 1);
      return known.get(key);
    }), { face: f.face, on: f.map((corner) => corner.at) }));
  });
  claws.forEach((rows, d) => {
    const first = points.length, place = laid.laid[flats.length + d], AROUND = rows[0].length - 1, ALONG = rows.length - 1;
    rows.forEach((row, r) => row.forEach(({ p, u, v }, c) => {
      const right = row[(c + 1) % AROUND].p, left = row[(c + AROUND - 1) % AROUND].p, ahead = rows[Math.min(ALONG, r + 1)][c].p, behind = rows[Math.max(0, r - 1)][c].p;
      points.push({ p, n: right.clone().sub(left).cross(ahead.clone().sub(behind)).normalize(), uv: place([u * metres, (v - 0.12) / 0.88 * metres]), held: DIGITS.map((_, i) => +(i === d)), claw: d + 1, u, v, w: new Map([[number(d, 2), 1]]) });
      if (r < ALONG && c < AROUND) { const a = first + r * (AROUND + 1) + c, b = a + AROUND + 1; faces.push([a, a + 1, b + 1], [a, b + 1, b]); }
    }));
  });
  // Which way round the claws' triangles must go.
  for (const f of faces) { const [a, b, c] = f.map((i) => points[i]); if (a.claw && b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p)).dot(a.n) < 0) f.reverse(); }
  log(`${points.length} points, ${faces.length} triangles with claws`);

  // ---- What he wears, and his hair ----
  const start = leather.points.length;
  for (const v of leather.points) v.w = heel(v.p.z);
  for (const v of gold.points) v.w = new Map([[FOREARM, 1]]);
  log(`${leather.points.length} points, ${leather.faces.length} triangles of leather, ${gold.points.length} and ${gold.faces.length} of gold`);
  const on = [...leather.points, ...gold.points], over = [...leather.faces, ...gold.faces.filter((f) => f.every((i) => gold.points[i].half === 0)).map((f) => f.map((i) => i + start))];
  const hairs = hair({ points, faces }, 1600, body.near, worn.ahead);
  log(`${hairs.points.length} points, ${hairs.faces.length} triangles of hair`);

  // ---- The pictures ----
  const next = new SharedArrayBuffer(16), skin = { mesh: shared(points, faces), plan: layout(points, faces, SIZE) }, straps = { mesh: shared(on, over), plan: layout(on, over, LEATHER, true) };
  const looks = { thick, lines, bones: bones.map((parts) => parts.map(({ p, q, long }) => ({ p: p.toArray(), q: q.toArray(), long }))) };
  await Promise.all(Array.from({ length: THREADS }, () => new Promise((done, fail) => new Worker(fileURLToPath(import.meta.url), { workerData: { full, looks, ...skin, straps, next } }).on('error', fail).on('exit', done))));
  log('painted');
  mkdirSync(fileURLToPath(OUT), { recursive: true });
  await Promise.all([pictures(skin.plan, 'skin'), pictures(straps.plan, 'leather')]);
  model(hand, [['skin', { points, faces }], ['leather', leather], ['gold', gold], ['hair', hairs]]);
  log('saved');
}

/** Cuts the skin into pieces that lie flat: the back of the hand with the backs of the digits, the palm, and the fronts of the fingers. */
function cut(mesh, bones) {
  const [whole, ...rest] = pieces(mesh), key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a), around = new Map(), halves = new Map(), add = (map, at, i) => map.set(at, [...(map.get(at) ?? []), i]);
  whole.forEach((f, i) => { add(halves, f.face, i); f.forEach(({ t }, k) => add(around, key(t, f[(k + 1) % 3].t), i)); });
  const next = whole.map((f) => f.flatMap(({ t }, k) => around.get(key(t, f[(k + 1) % 3].t))));
  /** What can be reached from some faces without leaving those that `inside` picks. */
  const reach = (open, inside) => { const seen = new Set(); while (open.length) { const i = open.pop(); if (!seen.has(i) && inside(i)) { seen.add(i); open.push(...next[i]); } } return seen; };
  // Both halves of a face stay together.
  const looks = whole.map((f) => { const all = halves.get(f.face).flatMap((i) => whole[i]).map(({ v }) => mesh.verts[v]), mean = (get) => all.reduce((sum, v) => sum + get(v), 0) / all.length; return { x: mean((v) => v.p.x), z: mean((v) => v.p.z), up: mean((v) => v.n.y), web: [1, 2, 3].some((d) => mean((v) => Math.min(v.held[d], v.held[d + 1])) > 0.12) }; });
  // The palm is what can be reached from its middle without going round the little finger's side of the hand.
  const from = looks.flatMap(({ x, z, up }, i) => (up < -0.8 && Math.hypot(x, z + 0.065) < 0.02 ? [i] : [])), front = reach(from, (i) => looks[i].up < -0.1 || looks[i].x < 0.02), top = reach([looks.findIndex(({ x, z, up }) => up > 0.9 && Math.hypot(x, z + 0.065) < 0.02)], (i) => !front.has(i));
  // The fronts of the fingers come off along the crease at their root.
  const seen = bones.map(([one]) => seenFrom(one)), beyond = (d, f) => halves.get(f.face).every((i) => whole[i].every(({ v }) => mesh.verts[v].held[d] > 0.6 && -seen[d](mesh.verts[v].p).z > 0.5 * bones[d][0].long)), parts = [[], [], [], [], [], [], []];
  // The skin between the fingers turns both ways at once, so it only lies flat by itself.
  whole.forEach((f, i) => parts[top.has(i) ? (looks[i].web && looks[i].up < 0.35 ? 6 : 0) : [1, 2, 3, 4].find((d) => beyond(d, f)) + 1 || 1].push(f));
  // Pieces that were cut apart no longer share places on the picture.
  return [...parts.flatMap((faces) => {
    const own = new Map();
    for (const f of faces) for (const corner of f) { if (!own.has(corner.t)) own.set(corner.t, mesh.uv.push([...mesh.uv[corner.t]]) - 1); corner.t = own.get(corner.t); }
    return pieces({ uv: mesh.uv, faces });
  }), ...rest];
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
      const less = s ? 0.22 : lerp(0.52, 0.22, smoothstep(-l.z / bones[d][0].long, 0.3, 0.95));
      const thin = p.clone().addScaledVector(V(l.x, l.y, 0).applyQuaternion(bones[d][s].q), -less).sub(knuckle).applyAxisAngle(UP, FAN[d]).add(knuckle);
      out.addScaledVector(thin.sub(p), much);
    });
    return out;
  };
}

/** An array that all threads can write to. */
function memory(Type, length) { return new Type(new SharedArrayBuffer(length * Type.BYTES_PER_ELEMENT)); }
/** What the threads need to know about the full sculpt. */
function sculpted({ P, N, S, F }, lattice) {
  const data = { P: memory(Float64Array, P.length * 3), N: memory(Float64Array, P.length * 3), S: memory(Float32Array, P.length * 5), F: memory(Int32Array, F.length * 6), SHADE: memory(Float32Array, P.length), LATTICE: memory(Int32Array, lattice.length) };
  P.forEach((p, i) => { p.toArray(data.P, i * 3); N[i].toArray(data.N, i * 3); data.S.set(S[i], i * 5); });
  F.forEach(([a, b, c, d], i) => data.F.set([a, b, c, a, c, d], i * 6));
  data.LATTICE.set(lattice);
  return data;
}
/** What the threads need to know about a mesh. Triangles of skin know which face of the sculpt they lie on, and where on it. */
function shared(points, faces) {
  const n = points.length, m = faces.length, data = { P: memory(Float64Array, n * 3), N: memory(Float64Array, n * 3), T: memory(Int32Array, n), F: memory(Int32Array, m * 3), K: memory(Int8Array, n), CP: memory(Float32Array, n * 2), Q: memory(Int32Array, m), AT: memory(Float32Array, m * 6) };
  points.forEach((v, i) => { v.p.toArray(data.P, i * 3); v.n.toArray(data.N, i * 3); data.T[i] = i; if (v.claw) { data.K[i] = -v.claw; data.CP.set([v.u, v.v], i * 2); } });
  faces.forEach((f, i) => { data.F.set(f, i * 3); if (f.on) { data.Q[i] = f.face; data.AT.set(f.on.flat(), i * 6); } });
  return data;
}

/** Finds the triangle that covers each dot of a picture. With `stacked` the last one lies on top. */
function layout(points, faces, size, stacked = false) {
  const uv = memory(Float64Array, points.length * 2), tri = memory(Int32Array, size * size).fill(-1), wa = memory(Float32Array, size * size), wb = memory(Float32Array, size * size);
  points.forEach((v, i) => uv.set(v.uv, i * 2));
  let twice = 0;
  // Dots just outside a triangle belong to it too, unless they lie on another one.
  for (const slack of [0, 0.9]) faces.forEach((f, i) => {
    const [ax, ay, bx, by, cx, cy] = f.flatMap((k) => [points[k].uv[0] * size - 0.5, points[k].uv[1] * size - 0.5]), area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-6) return;
    const spare = slack * Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)) / Math.abs(area);
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy) - slack)); y <= Math.min(size - 1, Math.ceil(Math.max(ay, by, cy) + slack)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx) - slack)); x <= Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx) + slack)); x++) {
      const at = y * size + x, v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area, w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
      if (!stacked && !slack && tri[at] >= 0 && Math.min(v, w, 1 - v - w) > 0.02 && Math.min(wa[at], wb[at], 1 - wa[at] - wb[at]) > 0.02) { twice++; continue; }
      if ((tri[at] >= 0 && (slack || !stacked)) || Math.min(v, w, 1 - v - w) < -spare - 1e-6) continue;
      tri[at] = i; wa[at] = v; wb[at] = w;
    }
  });
  // No two places may share a dot. A few along the seams do no harm.
  if (twice > 60) console.log(`WARNING: ${twice} dots of the picture are used twice`);
  return { size, uv, tri, wa, wb, colour: memory(Float32Array, size * size * 3), facing: memory(Uint8Array, size * size * 2).fill(128), coarse: memory(Uint8Array, size * size).fill(140) };
}

/** Saves the colours, the way the surface faces to the side and upward, and how rough it is. */
async function pictures({ size, tri, colour, facing, coarse }, name) {
  const { default: sharp } = await import('sharp');
  const filled = Uint8Array.from(tri, (t) => +(t >= 0)), rgb = Buffer.alloc(size * size * 3), across = Buffer.alloc(size * size), upward = Buffer.alloc(size * size);
  const bright = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) * 255;
  for (let i = 0; i < size * size; i++) { for (let k = 0; k < 3; k++) rgb[i * 3 + k] = filled[i] ? Math.round(bright(colour[i * 3 + k])) : 0; across[i] = facing[i * 2]; upward[i] = facing[i * 2 + 1]; }
  // Spread everything past the edges, so blurring between dots never picks up the empty background.
  let front = [];
  for (let i = 0; i < size * size; i++) if (filled[i]) front.push(i);
  for (let step = 0; step < 14; step++) {
    const more = [];
    for (const i of front) for (const j of [i - 1, i + 1, i - size, i + size]) {
      if (j < 0 || j >= size * size || filled[j] || (Math.abs((i % size) - (j % size)) > 1)) continue;
      filled[j] = 1; rgb.copyWithin(j * 3, i * 3, i * 3 + 3); across[j] = across[i]; upward[j] = upward[i]; coarse[j] = coarse[i]; more.push(j);
    }
    front = more;
  }
  const mean = [0, 0, 0]; let count = 0;
  for (let i = 0; i < size * size; i += 7) if (tri[i] >= 0) { count++; for (let k = 0; k < 3; k++) mean[k] += rgb[i * 3 + k]; }
  for (let i = 0; i < size * size; i++) if (!filled[i]) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = mean[k] / count;
  const grey = (data) => sharp(data, { raw: { width: size, height: size, channels: 1 } }), file = (what) => fileURLToPath(new URL(`${name}${what}.webp`, OUT));
  const made = await Promise.all([
    sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 82, effort: 5 }).toFile(file('')),
    grey(across).webp({ quality: 80, effort: 5 }).toFile(file('-across')),
    grey(upward).webp({ quality: 80, effort: 5 }).toFile(file('-upward')),
    grey(Buffer.from(coarse)).resize(size / 2).webp({ quality: 70, effort: 5 }).toFile(file('-rough')),
  ]);
  console.log(name, 'pictures', made.map((m) => `${(m.size / 1024).toFixed(0)} kB`).join(', '));
}

/** Saves the shapes with their bones. */
function model({ bones, digits, lines }, parts) {
  const scale = 0.4 / 32767, round = (list, digits = 6) => list.map((x) => +x.toFixed(digits));
  const header = { scale, digits: digits.map(({ straight, rest }, d) => ({ at: round(bones[d][0].p.toArray()), long: round(bones[d].map(({ long }) => long)), rest: round(rest), straight: straight.map((q) => round(q.toArray())), claw: round(lines[d].at(-1).slice(0, 3)) })), parts: parts.map(([name, { points, faces }]) => ({ name, vertices: points.length, indices: faces.length * 3, pictured: !!points[0].uv })) };
  const text = Buffer.from(JSON.stringify(header)), head = Buffer.alloc(4 + Math.ceil(text.length / 4) * 4, 32);
  head.writeUInt32LE(head.length - 4); text.copy(head, 4);
  const pad = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
  const all = Buffer.concat([head, ...parts.flatMap(([, { points, faces }]) => {
    const n = points.length, position = new Int16Array(n * 4), normal = new Int8Array(n * 4), uv = new Uint16Array(points[0].uv ? n * 2 : 0), bones = new Uint8Array(n * 4), share = new Uint8Array(n * 4);
    points.forEach((v, i) => {
      position.set(v.p.toArray().map((x) => Math.round(x / scale)), i * 4); normal.set(v.n.toArray().map((x) => Math.round(x * 127)), i * 4); if (v.uv) uv.set(v.uv.map((x) => Math.round(clamp(x, 0, 1) * 65535)), i * 2);
      const top = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((t, [, w]) => t + w, 0);
      top.forEach(([b, w], k) => { bones[i * 4 + k] = b; share[i * 4 + k] = Math.round((w / sum) * 255); });
      share[i * 4] += 255 - share.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0);
    });
    return [position, normal, uv, bones, share, new Uint16Array(faces.flat())].map(pad);
  })]);
  writeFileSync(new URL('hand.bin', OUT), all);
  console.log(`hand.bin ${(all.length / 1024).toFixed(0)} kB`);
}

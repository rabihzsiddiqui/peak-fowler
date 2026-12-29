// Makes Tusk's first-person hand from the shape in sculpt-tusk-hand.mjs and the skin in tusk-hand-skin.mjs: a model with
// bones, and pictures of its colour, of the way its surface faces and of how rough it is.
// Run it with `node tools/bake-tusk-hand.mjs` after changing any number there. It takes about a minute with four processors,
// and half of that for a rough one with SIZE=1024 QUICK=1. OUT=<folder> saves it somewhere else.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { fit, relax, rimOf, settle, shapeAt, slope, split } from './fit-tusk-hand.mjs';
import { BUILD, clawLine, DIGITS, FLAT, hand as sculpt, STRAIGHT } from './sculpt-tusk-hand.mjs';
import { bracer } from './tusk-bracer.mjs';
import { hair as grow, stubble } from './tusk-hair.mjs';
import { horn, mix, skinOf, TONES } from './tusk-hand-skin.mjs';
import { pack, pieces, unfold } from './unfold.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const OUT = process.env.OUT ? new URL(`file://${process.env.OUT}/`) : new URL('../src/assets/tusk-hand/', import.meta.url);
/** The dots along each side of the skin's picture and of the leather's. */
const SIZE = Number(process.env.SIZE ?? 1536), LEATHER = Math.min(1024, SIZE), THREADS = 4;
const shape = sculpt();
const number = (d, s) => 1 + d * 3 + s;
/** The bones: the palm, three for each digit, one half way round each joint that keeps it full, one more at the wrist, and the forearm. */
export const HALF = 1 + DIGITS.length * 3, WRIST = HALF * 2 - 1, FOREARM = WRIST + 1;

// ---- Work that is shared between threads ----
if (!isMainThread) work(workerData);

/** Lights every point of the mesh from all round, and paints rows of the pictures, as told. */
function work({ mesh, plan, straps, next }) {
  const { P, N, H, K, CP, SHADE } = mesh, turn = new Int32Array(next);
  const count = P.length / 3, p = V(), n = V(), g = V(), dirs = [];
  for (let i = 0; i < 26; i++) { const y = 1 - ((i + 0.5) / 26) * 1.0, a = i * 2.399963, r = Math.sqrt(1 - y * y); dirs.push(V(Math.cos(a) * r, y, Math.sin(a) * r)); }
  const up = V(0, 1, 0), q = new THREE.Quaternion(), dir = V(), worn = bracer(shape.palm);
  const heldOf = (i) => H.subarray(i * 5, i * 5 + 5);
  const local = (held) => shapeAt(shape, { share: Array.from(held, (h) => [h, 0, 0]) });
  for (;;) {
    const from = Atomics.add(turn, 0, 64);
    if (from >= count) break;
    for (let i = from; i < Math.min(count, from + 64); i++) {
      p.fromArray(P, i * 3); n.fromArray(N, i * 3);
      const part = local(heldOf(i));
      let open = 0, all = 0;
      q.setFromUnitVectors(up, n);
      for (const way of dirs) {
        dir.copy(way).applyQuaternion(q);
        let free = 1;
        for (const far of [0.0016, 0.0035, 0.007, 0.012]) free = Math.min(free, clamp((part(p.x + dir.x * far, p.y + dir.y * far, p.z + dir.z * far) / far) * 2.6 + 0.12, 0, 1));
        open += free * way.y; all += way.y;
      }
      // The cuff stands over the skin that comes out from under it.
      SHADE[i] = (open / all) * lerp(0.12, 1, smoothstep(worn.ahead(p), -2, 13));
    }
  }
  parentPort.postMessage('lit');
  const lit = new Int32Array(next, 4, 1);
  Atomics.add(lit, 0, 1); Atomics.notify(lit, 0);
  for (let seen = Atomics.load(lit, 0); seen < THREADS; seen = Atomics.load(lit, 0)) Atomics.wait(lit, 0, seen);

  const skin = skinOf(shape), a = V(), b = V(), c = V(), e1 = V(), e2 = V(), t1 = V(), t2 = V(), out = V(), held = new Float64Array(5), E = 0.00014;
  /** The skin or a claw at a dot, `take` reads what the points of its triangle hold. */
  const flesh = ([i, j, k], take) => {
    let paint;
    if (K[i] < 0) {
      const d = -K[i] - 1, cu = take(CP, 2, 0), cv = take(CP, 2, 1), eu = 0.002, ev = 0.003;
      paint = horn(d, cu, cv);
      // How the height changes across the triangle.
      const hu = (horn(d, cu + eu, cv).h - paint.h) / eu, hv = (horn(d, cu, cv + ev).h - paint.h) / ev;
      const du = [CP[j * 2] - CP[i * 2], CP[k * 2] - CP[i * 2]], dv = [CP[j * 2 + 1] - CP[i * 2 + 1], CP[k * 2 + 1] - CP[i * 2 + 1]], h1 = (hu * du[0] + hv * dv[0]) / 1000, h2 = (hu * du[1] + hv * dv[1]) / 1000;
      const l11 = e1.dot(e1), l12 = e1.dot(e2), l22 = e2.dot(e2), det = l11 * l22 - l12 * l12 || 1e-18, s = (h1 * l22 - h2 * l12) / det, t = (h2 * l11 - h1 * l12) / det;
      out.copy(n).addScaledVector(e1, -s).addScaledVector(e2, -t).normalize();
    } else {
      p.set(take(P, 3, 0), take(P, 3, 1), take(P, 3, 2));
      for (let o = 0; o < 5; o++) held[o] = take(H, 5, o);
      const part = local(held);
      for (let s = 0; s < 2; s++) { const far = part(p.x, p.y, p.z); slope(part, p, g, 0.0003); p.addScaledVector(g, -clamp(far, -0.001, 0.001) / Math.max(0.3, g.lengthSq())); }
      g.normalize();
      // Never far from the way the simple mesh faces, or its edge would show.
      if (g.dot(n) < 0.6) g.lerp(n, 0.5).normalize();
      paint = skin(p, g, held);
      t1.set(Math.abs(g.x) < 0.8 ? 1 : 0, Math.abs(g.x) < 0.8 ? 0 : 1, 0).cross(g).normalize(); t2.crossVectors(g, t1);
      out.copy(p).addScaledVector(t1, E); const h1 = (skin(out, g, held, false) - paint.h) / (E * 1000);
      out.copy(p).addScaledVector(t2, E); const h2 = (skin(out, g, held, false) - paint.h) / (E * 1000);
      out.copy(g).addScaledVector(t1, -h1).addScaledVector(t2, -h2).normalize();
    }
    const shade = take(SHADE, 1, 0), hairs = K[i] < 0 ? 0 : stubble(p, g, worn.ahead(p));
    // Light that sinks into skin comes out red, so its hollows are warm. They don't shine.
    const dim = clamp(shade, 0.12, 1), warm = [dim ** 0.55, dim ** 0.85, dim ** 0.95];
    return { colour: mix(paint.colour, TONES.hair, hairs * 0.85).map((x, o) => x * warm[o]), rough: lerp(1, paint.rough, smoothstep(shade, 0.1, 0.45)) };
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
        const paint = make(place, take, (x + 0.5) / size, (y + 0.5) / size);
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
  let mesh = fit(shape);
  const tidy = (rounds) => { for (const v of mesh.verts) settle(shapeAt(shape, v), v.p); for (let i = 0; i < rounds; i++) relax(mesh, shape, 0.3); };
  mesh = split(mesh);
  tidy(3);
  // More triangles only where the sculpt bends between the points.
  const off = (a, b) => { const p = a.p.clone().lerp(b.p, 0.5); return Math.abs(shapeAt(shape, a)(p.x, p.y, p.z)); };
  mesh = split(mesh, ([a, b, c]) => a.p.z < 0.004 && Math.max(off(a, b), off(b, c), off(c, a)) > 0.00016);
  tidy(1);
  log(`${mesh.verts.length} points, ${mesh.faces.length} triangles of skin`);

  // ---- The picture's layout ----
  // Fingers are cut off the palm along the crease at their root, and the thumb all the way round, so that every piece lies flat.
  const [whole, front] = pieces(mesh), back = [], palm = [], digits = DIGITS.map(() => []), thumb = [];
  const beyond = (d, f) => f.every(({ v }) => {
    const { p, share } = mesh.verts[v], { p: from, q } = shape.frames[d][0];
    return share[d][0] + share[d][1] + share[d][2] > 0.6 && -p.clone().sub(from).applyQuaternion(q.clone().invert()).z > (d ? 0.5 : 0.3) * BUILD[d].long[0];
  });
  for (const f of whole) (beyond(0, f) ? digits[0] : back).push(f);
  for (const f of front) (beyond(0, f) ? thumb : digits[[1, 2, 3, 4].find((d) => beyond(d, f))] ?? palm).push(f);
  digits.push(thumb);
  for (const piece of digits) {
    const own = new Map();
    for (const f of piece) for (const corner of f) { if (!own.has(corner.t)) own.set(corner.t, mesh.uv.push([...mesh.uv[corner.t]]) - 1); }
    for (const f of piece) f.forEach((corner, i) => { f[i] = { v: corner.v, t: own.get(corner.t) }; });
  }
  // The backs of the fingers are drawn a little slimmer than they are, which leaves room between them.
  const slim = (v) => {
    const p = v.p.clone();
    v.share.forEach((parts, d) => parts.forEach((w, s) => {
      if (!w || !d) return;
      const { p: from, q } = shape.frames[d][s], l = v.p.clone().sub(from).applyQuaternion(q.clone().invert());
      p.addScaledVector(V(l.x, l.y, 0).applyQuaternion(q), -0.17 * w);
    }));
    return p;
  };
  const flats = [back, palm, ...digits].map((faces, i) => ({ faces, points: unfold(mesh, faces, 120, i ? undefined : slim).points }));

  // ---- Claws ----
  const AROUND = 16, ALONG = 14, claws = DIGITS.map((_, d) => {
    const line = clawLine(d), at = new THREE.CatmullRomCurve3(line.map(([x, y, z]) => V(x, y, z))), wide = new THREE.CatmullRomCurve3(line.map(([, , , w], i) => V(w, i, 0)));
    const { p: from, q } = shape.frames[d][2], rows = [];
    for (let r = 0; r <= ALONG; r++) {
      const v = 0.12 + 0.88 * (r / ALONG) ** 0.92, middle = at.getPoint(v), way = at.getTangent(v), side = V(1, 0, 0), up = side.clone().cross(way).negate().normalize(), w = Math.max(0.00012, wide.getPoint(v).x);
      rows.push(Array.from({ length: AROUND + 1 }, (_, c) => {
        const u = c / AROUND, a = u * Math.PI * 2 - Math.PI / 2, x = Math.cos(a), y = Math.sin(a);
        // Rounded above, flatter and a little hollow below.
        const deep = y > 0 ? FLAT : FLAT * (0.8 - 0.14 * (1 - Math.abs(x)) * smoothstep(v, 0.4, 0.8));
        return { p: middle.clone().addScaledVector(side, x * w).addScaledVector(up, y * w * deep).applyQuaternion(q).add(from), u, v };
      }));
    }
    return rows;
  });

  const metres = 0.034, clawFlat = claws.map(() => { const s = metres; return Object.assign([[[0, 0], [s, 0], [s, s]], [[0, 0], [s, s], [0, s]]], {}); });
  const laid = pack([...flats.map(({ faces, points }) => faces.map((f) => f.map(({ t }) => points.get(t)))), ...clawFlat], ...(process.env.QUICK ? [8, 120] : [24]));
  log(`the picture is ${(laid.metres * 1000).toFixed(0)} mm wide, ${(SIZE / laid.metres / 1000).toFixed(1)} dots to a millimetre`);

  // ---- One list of points, each with its place on the picture ----
  const points = [], known = new Map(), faces = [], rim = rimOf(mesh);
  const normals = mesh.verts.map((v) => slope(shapeAt(shape, v), v.p).normalize());
  flats.forEach(({ faces: list, points: flat }, i) => {
    for (const f of list) faces.push(f.map(({ v, t }) => {
      const key = `${v},${t}`;
      if (!known.has(key)) { const { p, share } = mesh.verts[v]; known.set(key, points.push({ p, n: normals[v], uv: laid.laid[i](flat.get(t)), held: share.map((parts) => parts[0] + parts[1] + parts[2]), claw: 0, u: 0, v: 0, w: holds(mesh.verts[v]) }) - 1); }
      return known.get(key);
    }));
  });
  const skinned = faces.length;
  claws.forEach((rows, d) => {
    const first = points.length, place = laid.laid[flats.length + d];
    rows.forEach((row, r) => row.forEach(({ p, u, v }, c) => {
      const right = row[(c + 1) % AROUND].p, left = row[(c + AROUND - 1) % AROUND].p, ahead = rows[Math.min(ALONG, r + 1)][c].p, behind = rows[Math.max(0, r - 1)][c].p;
      const n = right.clone().sub(left).cross(ahead.clone().sub(behind)).normalize();
      points.push({ p, n, uv: place([u * metres, (v - 0.12) / 0.88 * metres]), held: DIGITS.map((_, i) => +(i === d)), claw: d + 1, u, v, w: new Map([[number(d, 2), 1]]) });
      if (r < ALONG && c < AROUND) { const a = first + r * (AROUND + 1) + c, b = a + AROUND + 1; faces.push([a, a + 1, b + 1], [a, b + 1, b]); }
    }));
  });
  // Which way round the claws' triangles must go.
  for (const f of faces.slice(skinned)) { const [a, b, c] = f.map((i) => points[i]); if (b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p)).dot(a.n) < 0) f.reverse(); }
  log(`${points.length} points, ${faces.length} triangles with claws`);

  // ---- The bracer ----
  const worn = bracer(shape.palm), { leather, gold } = worn, start = leather.points.length;
  for (const v of leather.points) v.w = heel(v.p.z);
  for (const v of gold.points) v.w = new Map([[FOREARM, 1]]);
  log(`${leather.points.length} points, ${leather.faces.length} triangles of leather, ${gold.points.length} and ${gold.faces.length} of gold`);
  const on = [...leather.points, ...gold.points], over = [...leather.faces, ...gold.faces.filter((f) => f.every((i) => gold.points[i].half === 0)).map((f) => f.map((i) => i + start))];

  const hairs = grow({ points, faces }, 1400, (v) => shapeAt(shape, { share: v.held.map((h) => [h, 0, 0]) }), slope, worn.ahead);
  log(`${hairs.points.length} points, ${hairs.faces.length} triangles of hair`);

  // ---- The pictures ----
  const next = new SharedArrayBuffer(16), skin = { mesh: shared(points, faces), plan: layout(points, faces, SIZE) }, straps = { mesh: shared(on, over), plan: layout(on, over, LEATHER, true) };
  await Promise.all(Array.from({ length: THREADS }, () => new Promise((done, fail) => new Worker(fileURLToPath(import.meta.url), { workerData: { ...skin, straps, next } }).on('error', fail).on('exit', done))));
  log('painted');
  mkdirSync(fileURLToPath(OUT), { recursive: true });
  await Promise.all([pictures(skin.plan, 'skin'), pictures(straps.plan, 'leather')]);
  model([['skin', { points, faces }], ['leather', leather], ['gold', gold], ['hair', hairs]]);
  log('saved');
}

/** An array that all threads can write to. */
function memory(Type, length) { return new Type(new SharedArrayBuffer(length * Type.BYTES_PER_ELEMENT)); }
/** What the threads need to know about a mesh. */
function shared(points, faces) {
  const n = points.length, data = { P: memory(Float64Array, n * 3), N: memory(Float64Array, n * 3), H: memory(Float32Array, n * 5), T: memory(Int32Array, n), F: memory(Int32Array, faces.length * 3), K: memory(Int8Array, n), CP: memory(Float32Array, n * 2), SHADE: memory(Float32Array, n) };
  points.forEach((v, i) => { v.p.toArray(data.P, i * 3); v.n.toArray(data.N, i * 3); if (v.held) data.H.set(v.held, i * 5); data.T[i] = i; if (v.claw) { data.K[i] = -v.claw; data.CP.set([v.u, v.v], i * 2); } });
  faces.forEach((f, i) => data.F.set(f, i * 3));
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

function ease(t) { return t * t * (3 - 2 * t); }
/** How the bones on both sides of the wrist share what lies `z` along the arm. The wrist bends over the whole heel of the hand. */
function heel(z, much = 1, w = new Map()) {
  const turned = (z + 0.015) / 0.028, k = ease(Math.min(1, Math.abs(turned)));
  return w.set(WRIST, much * (1 - k)).set(turned < 0 ? 0 : FOREARM, much * k);
}

/** How much each bone holds a point of the skin. */
function holds(v) {
  const w = new Map(), add = (bone, much) => { if (much > 0) w.set(bone, (w.get(bone) ?? 0) + much); };
  /** Shares `much` out along a joint: what is before it, what turns half way, and what is past it. */
  const joint = (t, much, before, half, past) => { const k = ease(Math.min(1, Math.abs(t))) * much; add(half, much - k); (t < 0 ? before : past)(k); };
  let digits = 0;
  const parts = v.share.map((share, d) => { const u = Math.min(1, share[0] + share[1] + share[2]), half = Math.min(2 * u, 2 - 2 * u), whole = Math.max(0, 2 * u - 1); digits += half + whole; return { d, half, whole }; }), scale = digits > 1 ? 1 / digits : 1;
  for (const { d, half, whole } of parts) {
    if (half + whole < 1e-4) continue;
    add(HALF + d * 3, half * scale);
    const r = BUILD[d].thick, past = (s) => { const { p, q } = shape.frames[d][s], turn = shape.frames[d][s - 1].q.clone().slerp(q, 0.5), l = v.p.clone().sub(p).applyQuaternion(turn.invert()); return -l.z / (r * lerp(0.55, 0.95, smoothstep(l.y, -r, r))); };
    joint(past(1), whole * scale, (k) => add(number(d, 0), k), HALF + d * 3 + 1, (k) => joint(past(2), k, (m) => add(number(d, 1), m), HALF + d * 3 + 2, (m) => add(number(d, 2), m)));
  }
  // Digits have no part in the bend of the wrist.
  return digits < 1 ? heel(v.p.z, 1 - digits, w) : w;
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
function model(parts) {
  const scale = 0.4 / 32767, round = (list, digits = 6) => list.map((x) => +x.toFixed(digits));
  const header = { scale, digits: BUILD.map(({ at, long, rest }, d) => ({ at, long, rest, straight: STRAIGHT[d].map((q) => round(q.toArray())) })), parts: parts.map(([name, { points, faces }]) => ({ name, vertices: points.length, indices: faces.length * 3, pictured: !!points[0].uv })) };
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

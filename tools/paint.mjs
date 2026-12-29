// What the first-person hands' tools share to turn a fine sculpt into a light model: pictures of its colour, of the way its
// surface faces and of how rough it is, painted dot by dot in several threads, and a file with the shapes and their bones.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const { clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** An array that all threads can write to. */
export function memory(Type, length) { return new Type(new SharedArrayBuffer(length * Type.BYTES_PER_ELEMENT)); }

/** What the threads need to know about a full sculpt: `lattice` has its points on each face of the model, row by row. */
export function sculpted({ P, N, S, F }, lattice) {
  const data = { P: memory(Float64Array, P.length * 3), N: memory(Float64Array, P.length * 3), S: memory(Float32Array, P.length * 5), F: memory(Int32Array, F.length * 6), SHADE: memory(Float32Array, P.length), LATTICE: memory(Int32Array, lattice.length) };
  P.forEach((p, i) => { p.toArray(data.P, i * 3); N[i].toArray(data.N, i * 3); data.S.set(S[i], i * 5); });
  F.forEach(([a, b, c, d], i) => data.F.set([a, b, c, a, c, d], i * 6));
  data.LATTICE.set(lattice);
  return data;
}

/** What the threads need to know about a mesh. Triangles of skin know which face of the sculpt they lie on, and where on it. Points of a nail or a claw say whose it is, and where on it they are. */
export function shared(points, faces) {
  const n = points.length, m = faces.length, data = { P: memory(Float64Array, n * 3), N: memory(Float64Array, n * 3), T: memory(Int32Array, n), F: memory(Int32Array, m * 3), K: memory(Int8Array, n), CP: memory(Float32Array, n * 2), Q: memory(Int32Array, m), AT: memory(Float32Array, m * 6) };
  points.forEach((v, i) => { v.p.toArray(data.P, i * 3); v.n.toArray(data.N, i * 3); data.T[i] = i; if (v.claw) { data.K[i] = -v.claw; data.CP.set([v.u, v.v], i * 2); } });
  faces.forEach((f, i) => { data.F.set(f, i * 3); if (f.on) { data.Q[i] = f.face; data.AT.set(f.on.flat(), i * 6); } });
  return data;
}

/** Finds the triangle that covers each dot of a picture. With `stacked` the last one lies on top. */
export function layout(points, faces, size, stacked = false) {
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

/**
 * Finds how open every point of a sculpt lies to the light around it, for as long as there are points left in `turn`. `body` is
 * the sculpt as a solid, and `over` says how much light what lies above a place lets through.
 */
export function light({ P, N, S, SHADE }, body, turn, over = () => 1, FAR = 0.014) {
  const count = P.length / 3, p = V(), n = V(), dirs = [], RAYS = 28, LIFT = 0.0002, up = V(0, 1, 0), q = new THREE.Quaternion(), dir = V();
  for (let i = 0; i < RAYS; i++) { const y = 1 - (i + 0.5) / RAYS, a = i * 2.399963, r = Math.sqrt(1 - y * y); dirs.push(V(Math.cos(a) * r, y, Math.sin(a) * r)); }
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
      SHADE[i] = (open / all) * over(p);
    }
  }
}

/**
 * Fills in every dot of a picture that a triangle covers, eight rows at a time, for as long as there are some left in `rows`.
 * `make` gives a dot's colour and roughness, and leaves the way it faces in `out`. It gets the points of the triangle, a way to
 * read what they hold, the place on the picture, the triangle's number, its corners' shares, the way the plain mesh faces, and two of its sides.
 */
export function fill(rows, { tri, wa, wb, colour, facing, coarse, size, uv }, { P, N, T, F }, out, make) {
  const a = V(), b = V(), c = V(), n = V(), e1 = V(), e2 = V(), tang = V(), bi = V(), side = V(), m = new THREE.Matrix3(), place = [0, 0, 0];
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
      const paint = make(place, take, (x + 0.5) / size, (y + 0.5) / size, f, [u, v, w], n, e1, e2);
      m.set(tang.x, bi.x, n.x, tang.y, bi.y, n.y, tang.z, bi.z, n.z).invert();
      out.applyMatrix3(m).normalize();
      facing[at * 2] = Math.round(clamp(out.x * 0.5 + 0.5, 0, 1) * 255); facing[at * 2 + 1] = Math.round(clamp(out.y * 0.5 + 0.5, 0, 1) * 255);
      coarse[at] = Math.round(clamp(paint.rough, 0, 1) * 255);
      for (let o = 0; o < 3; o++) colour[at * 3 + o] = clamp(paint.colour[o], 0, 1);
    }
  }
}

/** Saves the colours, the way the surface faces to the side and upward, and how rough it is, as pictures whose names start with `name`. */
export async function pictures({ size, tri, colour, facing, coarse }, name, OUT, quality = { colour: 82, facing: 80, rough: 70 }) {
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
    sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: quality.colour, effort: 5 }).toFile(file('')),
    grey(across).webp({ quality: quality.facing, effort: 5 }).toFile(file('-across')),
    grey(upward).webp({ quality: quality.facing, effort: 5 }).toFile(file('-upward')),
    grey(Buffer.from(coarse)).resize(size / 2).webp({ quality: quality.rough, effort: 5 }).toFile(file('-rough')),
  ]);
  console.log(name, 'pictures', made.map((m) => `${(m.size / 1024).toFixed(0)} kB`).join(', '));
}

/** Rounds numbers for the file's header. */
export const short = (list, digits = 6) => list.map((x) => +x.toFixed(digits));
/** Saves shapes with their bones as hand.bin: a header with `about` them, and then each part's points, the way they face with the shade of a closed hand beside it, their places on the picture, their bones and triangles. `reach` is how far from the middle they go, in metres. */
export function model(about, parts, OUT, reach = 0.4) {
  const scale = reach / 32767, header = { scale, ...about, parts: parts.map(([name, { points, faces, ...more }]) => ({ name, vertices: points.length, indices: faces.length * 3, pictured: !!points[0].uv, ...(more.shown ? { shown: more.shown } : {}) })) };
  const text = Buffer.from(JSON.stringify(header)), head = Buffer.alloc(4 + Math.ceil(text.length / 4) * 4, 32);
  head.writeUInt32LE(head.length - 4); text.copy(head, 4);
  const pad = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
  const all = Buffer.concat([head, ...parts.flatMap(([, { points, faces }]) => {
    const n = points.length, position = new Int16Array(n * 4), normal = new Int8Array(n * 4), uv = new Uint16Array(points[0].uv ? n * 2 : 0), bones = new Uint8Array(n * 4), share = new Uint8Array(n * 4);
    points.forEach((v, i) => {
      position.set(v.p.toArray().map((x) => Math.round(x / scale)), i * 4); normal.set([...v.n.toArray(), v.shade ?? 0].map((x) => Math.round(x * 127)), i * 4); if (v.uv) uv.set(v.uv.map((x) => Math.round(clamp(x, 0, 1) * 65535)), i * 2);
      const top = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((t, [, w]) => t + w, 0);
      top.forEach(([b, w], k) => { bones[i * 4 + k] = b; share[i * 4 + k] = Math.round((w / sum) * 255); });
      share[i * 4] += 255 - share.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0);
    });
    return [position, normal, uv, bones, share, new Uint16Array(faces.flat())].map(pad);
  })]);
  writeFileSync(new URL('hand.bin', OUT), all);
  console.log(`hand.bin ${(all.length / 1024).toFixed(0)} kB`);
}

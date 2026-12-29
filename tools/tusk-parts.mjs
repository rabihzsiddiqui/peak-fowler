// Small parts that Tusk and his boar share: paint, fur, horn, ears, eyes and metal.
import * as THREE from 'three';
import { band } from './mesh.mjs';

export { band };

const { lerp, clamp, smoothstep } = THREE.MathUtils;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

let seed = 7;
/** The same numbers every time, so that the models never change by themselves. */
export const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// ---- Paint. Colours are [r, g, b] from 0 to 1, as seen on a screen ----
export const hex = (n) => [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
export const COLOURS = {
  SKIN: hex(0x8a614a), DEEP: hex(0x4c3022), LIGHT: hex(0xab7d62), PINK: hex(0x8a5a50), NIPPLE: hex(0x56331f), MANE: hex(0x2e2320), HORN: hex(0x4a4136), IVORY: hex(0xdcc7a0),
  SLATE: hex(0x768e9b),
};
export const mix = (a, b, t) => a.map((x, i) => lerp(x, b[i], clamp(t, 0, 1)));
export const shade = mix;
export function paint(m, color) {
  m.verts.forEach((v, i) => { v.c = color(v.p, v, i); });
  return m;
}

const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth blotches from 0 to 1, `scale` of them to a metre. */
export function noise(p, scale) {
  let sum = 0, size = 0.6;
  for (let o = 0; o < 3; o++, scale *= 2.1, size *= 0.5) {
    const [x, y, z] = [p.x * scale, p.y * scale, p.z * scale], [i, j, k] = [x, y, z].map(Math.floor);
    const [u, v, w] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t));
    const at = (a, b, c) => hash(i + a, j + b, k + c);
    sum += size * lerp(lerp(lerp(at(0, 0, 0), at(1, 0, 0), u), lerp(at(0, 1, 0), at(1, 1, 0), u), v), lerp(lerp(at(0, 0, 1), at(1, 0, 1), u), lerp(at(0, 1, 1), at(1, 1, 1), u), v), w);
  }
  return clamp(sum, 0, 1);
}

/** How hollow a mesh is at each point, in metres: above zero in creases, below zero on ridges. */
export function hollows({ verts, faces }, rounds = 3) {
  const near = verts.map(() => new Set());
  for (const f of faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; near[a].add(b); near[b].add(a); });
  let hollow = verts.map((v, i) => { const m = V(); for (const j of near[i]) m.add(verts[j].p); return near[i].size ? m.divideScalar(near[i].size).sub(v.p).dot(v.n) : 0; });
  for (let k = 0; k < rounds; k++) hollow = hollow.map((h, i) => { let sum = h; for (const j of near[i]) sum += hollow[j]; return sum / (near[i].size + 1); });
  return hollow;
}

// ---- Shapes ----
/** A round tube through points with a radius at each, closed at its end. Colours run from its root to its tip. */
export function cone(points, radii, root, tip, around = 8, steps = 4) {
  const curve = new THREE.CatmullRomCurve3(points), rows = (points.length - 1) * steps;
  const verts = [], faces = [], tangent = V();
  let side = V(0.31, 0.9, 0.27);
  for (let r = 0; r <= rows; r++) {
    const t = r / rows, x = t * (radii.length - 1), k = Math.min(radii.length - 2, Math.floor(x));
    const p = curve.getPoint(t), radius = lerp(radii[k], radii[k + 1], x - k);
    curve.getTangent(t, tangent);
    side = side.clone().addScaledVector(tangent, -side.dot(tangent)).normalize();
    const up = V().crossVectors(tangent, side);
    for (let c = 0; c < around; c++) {
      const a = (c / around) * Math.PI * 2, n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      verts.push({ p: p.clone().addScaledVector(n, radius), n, w: new Map(), c: mix(root, tip, t ** 1.5) });
      if (r < rows) { const i = r * around + c, j = r * around + ((c + 1) % around); faces.push([i, j, j + around, i + around]); }
    }
  }
  const last = verts.push({ p: curve.getPoint(1), n: tangent.clone(), w: new Map(), c: tip }) - 1;
  for (let c = 0; c < around; c++) faces.push([rows * around + c, rows * around + ((c + 1) % around), last]);
  return { verts, faces };
}

/** An ivory tusk with growth lines, dark at the root. A broken one ends in splinters round a dark hollow. */
export function tusk(points, radii, color, root, broken = false) {
  const m = cone(points.map((p) => V(...p)), radii, color, color, 12, 7), rows = (points.length - 1) * 7;
  const way = V(...points.at(-1)).sub(V(...points.at(-2))).normalize(), wood = hex(0x5a3d22);
  m.verts.forEach((v, i) => {
    const t = Math.min(1, Math.floor(i / 12) / rows), c = i % 12;
    v.c = mix(mix(root, color, smoothstep(t, 0, 0.35)), root, 0.35 * noise(V(c * 0.9, t * 0.6, 0), 3) + 0.2 * (Math.sin(t * 60) > 0.6));
    if (!broken || t < 0.6 || i === m.verts.length - 1) return;
    v.p.addScaledVector(way, (t - 0.6) * 2.5 * ([1, 0.2, 0.75, 0.05, 0.6, 0.3, 0.95, 0.1, 0.5, 0.25, 0.8, 0.4][c] - 0.35) * 0.018);
    v.c = mix(v.c, wood, smoothstep(t, 0.75, 1) * 0.9);
  });
  if (!broken) return m;
  // The hollow has an edge of its own, which faces inwards.
  const rim = m.verts.slice(rows * 12, rows * 12 + 12), middle = rim.reduce((sum, v) => sum.add(v.p), V()).divideScalar(12), first = m.verts.length;
  for (const v of rim) m.verts.push({ p: v.p.clone(), n: middle.clone().sub(v.p).addScaledVector(way, 0.02).normalize(), w: new Map(), c: mix(wood, [0, 0, 0], 0.3) });
  Object.assign(m.verts[first - 1], { p: middle.addScaledVector(way, -0.013), n: way.clone(), c: hex(0x1a0f08) });
  m.faces = m.faces.map((f) => (f.length === 3 ? f.map((i) => (i === first - 1 ? i : first + (i % 12))) : f));
  return m;
}

export function fromGeometry(g, change) {
  const at = g.getAttribute('position'), n = g.getAttribute('normal'), index = g.getIndex().array;
  const verts = Array.from({ length: at.count }, (_, i) => { const v = { p: V().fromBufferAttribute(at, i), n: V().fromBufferAttribute(n, i), w: new Map() }; change(v); return v; });
  return { verts, faces: Array.from({ length: index.length / 3 }, (_, i) => [index[i * 3], index[i * 3 + 1], index[i * 3 + 2]]) };
}

/** An eyeball looking along `look`. `wide` is how far its iris reaches from the middle, in radians. */
export function eye(at, radius, look, iris, inner = hex(0xffc04a), white = hex(0xb79a80), wide = 0.64) {
  const turn = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), look.clone().normalize());
  return fromGeometry(new THREE.SphereGeometry(radius, 20, 22), (v) => {
    const angle = Math.acos(clamp(v.n.y, -1, 1));
    const far = angle / wide;
    v.c = far < 0.38 ? hex(0x0a0504) : far < 1 ? mix(inner, iris, smoothstep(far, 0.4, 0.94)) : far < 1.16 ? hex(0x2a1208) : white;
    v.p.applyQuaternion(turn).add(at);
    v.n.applyQuaternion(turn);
  });
}

/** A pointed, cupped ear with a nicked edge. It opens towards `front`. */
export function ear({ base, tip, front: open, width, cup, side, outside, inside, edge, taper = 0 }) {
  const AROUND = 20, ROWS = 16, verts = [], faces = [];
  const axis = tip.clone().sub(base), s = V().crossVectors(axis, open).normalize();
  if (s.y > 0) s.negate();
  const front = V().crossVectors(s, axis).normalize();
  if (front.dot(open) < 0) front.negate();
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c < AROUND; c++) {
    const t = r / ROWS, a = (c / AROUND) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
    const nick = x > 0.5 ? 0.16 * Math.max(0, Math.sin(t * 19 + 1)) ** 3 * smoothstep(t, 0.2, 0.4) : 0;
    const leaf = t < 0.3 ? lerp(0.72, 1, Math.sin((t / 0.3) * Math.PI / 2)) : Math.cos(((t - 0.3) / 0.7) * Math.PI / 2) ** 0.85;
    const w = width * lerp(leaf, (1 - t) ** 0.9, taper) * (1 - nick);
    const p = base.clone().addScaledVector(axis, t).addScaledVector(s, w * x + 0.012 * Math.sin(t * Math.PI)).addScaledVector(front, cup * w * (x * x - 0.5) * (1 - t * 0.5) + y * (0.004 + 0.012 * (1 - t) ** 3));
    p.x *= side;
    verts.push({ p, w: new Map(), c: y > 0.15 ? mix(inside, mix(inside, [0, 0, 0], 0.55), (1 - Math.abs(x)) * (1 - t)) : mix(outside, edge, smoothstep(Math.abs(x), 0.85, 1) * 0.6) });
    if (r < ROWS) { const i = r * AROUND + c, j = r * AROUND + ((c + 1) % AROUND); faces.push([i, j, j + AROUND, i + AROUND]); }
  }
  const m = { verts, faces };
  // The front of the ear must face forwards.
  const face = (f) => verts[f[1]].p.clone().sub(verts[f[0]].p).cross(verts[f[2]].p.clone().sub(verts[f[0]].p));
  const out = front.clone();
  out.x *= side;
  if (face(faces[5 * AROUND + 5]).dot(out) < 0) m.faces = faces.map((f) => [...f].reverse());
  for (const v of verts) v.n = V();
  for (const f of m.faces) for (const i of f) verts[i].n.add(face(f));
  for (const v of verts) v.n.normalize();
  return m;
}

// ---- Fur ----
/** Random places on a mesh where the mask allows, no closer together than `gap`. */
export function scatter({ verts, faces }, count, mask, gap = 0) {
  const triangles = faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]]))
    .filter((t) => t.some((i) => mask(verts[i].p) > 0));
  const size = (t) => verts[t[1]].p.clone().sub(verts[t[0]].p).cross(verts[t[2]].p.clone().sub(verts[t[0]].p)).length();
  const sums = [];
  triangles.reduce((sum, t, i) => (sums[i] = sum + size(t)), 0);
  const out = [];
  for (let tries = 0; tries < count * 30 && out.length < count; tries++) {
    const goal = random() * sums.at(-1);
    let low = 0, high = sums.length - 1;
    while (low < high) { const m = (low + high) >> 1; if (sums[m] < goal) low = m + 1; else high = m; }
    const [a, b, c] = triangles[low].map((i) => verts[i]);
    let u = random(), v = random();
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const at = (k) => a[k].clone().multiplyScalar(1 - u - v).addScaledVector(b[k], u).addScaledVector(c[k], v);
    const p = at('p');
    if (random() > mask(p) || (gap && out.some((o) => o.p.distanceToSquared(p) < gap * gap))) continue;
    out.push({ p, n: at('n').normalize(), w: a.w });
  }
  return out;
}

/** Pointed locks of fur. Each root has a place, the skin's direction, the way it grows and its bone weights. */
export function tufts(roots, { length, width, root, tip, bend = 0.15, fine = false, rings }) {
  // Fine fur is so small that it can be simpler.
  const RINGS = rings ?? (fine ? [[0, 1], [0.5, 0.75]] : [[0, 0.85], [0.35, 1], [0.7, 0.62]]), SIDES = fine ? 3 : 4, last = (RINGS.length - 1) * SIDES;
  const verts = [], faces = [];
  for (const { p, n, way, w, sway, size = 1 } of roots) {
    /** What moves it, at a distance along it. Its tip can hang from bones of its own. */
    const held = (t) => (sway ? new Map([...[...w].map(([bone, much]) => [bone, much * (1 - t)]), ...[...sway].map(([bone, much]) => [bone, much * t])]) : w);
    const d = way.clone().normalize().add(V(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.35)).normalize();
    const long = length * size * (0.7 + random() * 0.6), wide = width * (0.75 + random() * 0.5) * Math.sqrt(size);
    const side = V().crossVectors(d, n).normalize(), up = V().crossVectors(side, d).normalize();
    const tone = 0.75 + random() * 0.5, first = verts.length;
    const at = (t) => p.clone().addScaledVector(n, -wide * 0.6).addScaledVector(d, long * t).addScaledVector(up, -bend * long * t * t);
    for (const [t, thick] of RINGS) for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2, out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a) * 0.5);
      verts.push({ p: at(t).addScaledVector(out, wide * thick), n: out.clone().normalize().lerp(n, 0.65).normalize(), w: held(t), c: mix(root, tip, t * t * 0.9).map((x) => x * tone) });
    }
    const point = verts.push({ p: at(1), n: up.clone().lerp(n, 0.65).normalize(), w: held(1), c: tip.map((x) => x * tone) }) - 1;
    for (let r = 0; r + 1 < RINGS.length; r++) for (let k = 0; k < SIDES; k++) {
      const i = first + r * SIDES + k, j = first + r * SIDES + ((k + 1) % SIDES);
      faces.push([i, j, j + SIDES, i + SIDES]);
    }
    for (let k = 0; k < SIDES; k++) faces.push([first + last + k, first + last + ((k + 1) % SIDES), point]);
  }
  return { verts, faces };
}

// ---- Measuring around a body ----
export const solid = (m) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.verts.flatMap((v) => v.p.toArray()), 3));
  g.setIndex(m.faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]])).flat());
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
};
const ray = new THREE.Raycaster();
export const reach = (body, from, way, limit = 0.4) => { ray.set(from, way.clone().normalize()); const hit = ray.intersectObject(body)[0]; return hit && hit.distance < limit ? hit.distance : null; };
/** Gives a mesh the bone weights of the nearest skin. */
export function cling(m, { verts }) {
  for (const v of m.verts) {
    let best = Infinity;
    for (const s of verts) { const d = s.p.distanceToSquared(v.p); if (d < best) { best = d; v.w = s.w; } }
  }
  return m;
}

// ---- Metal and straps ----
// Their pictures are painted by src/render/tuskGear.ts. The one for gold has the boar's face for the buckle in its upper left
// quarter and the plate round the ember in its upper right one, then the belt, and plain beaten gold at the bottom.
const PLATE = { buckle: [0.25, 0.75], ember: [0.75, 0.75] }, BEATEN = [0.02, 0.2], BELT = [0.25, 0.5];
/** Goes back and forth between 0 and 1, so that a picture never breaks off. */
const sway = (x) => Math.abs((((x % 2) + 2) % 2) - 1);
/** Beaten gold for a point some way along and around a piece, in metres. */
const beaten = (long, round) => [0.02 + 0.96 * sway(long / 0.55), lerp(...BEATEN, sway(round / 0.11))];

/** Gives a band from `band` a place on the picture for every point. */
function lay(m, line, half, sides = 8) {
  let long = 0;
  line.forEach(({ p }, i) => {
    if (i) long += p.distanceTo(line[i - 1].p);
    for (let k = 0; k < sides; k++) m.verts[i * sides + k].uv = beaten(long, half * (1 - Math.cos((k / sides) * Math.PI * 2)));
  });
  return m;
}
export const goldRing = (list, half, thick, closed = true) => lay(band(list, half, thick, closed, 8, 0), list, half);

/** A round-headed gold stud. */
export function stud(p, n, radius) {
  const g = new THREE.SphereGeometry(radius, 9, 3, 0, Math.PI * 2, 0, Math.PI / 2), turn = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), n.clone().normalize());
  return fromGeometry(g, (v) => { v.uv = beaten(v.p.x + 0.2, v.p.z + 0.05); v.p.applyQuaternion(turn).add(p); v.n.applyQuaternion(turn); });
}

/** A round plate facing -z, turned from a line of [radius, how far it stands out], with its picture laid on flat. */
function plate(outline, [u, v], size, around = 36) {
  const verts = [], faces = [];
  outline.forEach(([r, z], k) => {
    const [r0, z0] = outline[Math.max(0, k - 1)], [r1, z1] = outline[Math.min(outline.length - 1, k + 1)], slope = V(z1 - z0, 0, -(r1 - r0)).normalize();
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2, x = Math.sin(a), y = Math.cos(a), at = Math.min(1, r / size) * 0.246;
      verts.push({ p: V(x * r, y * r, -z), n: V(-x * slope.x, -y * slope.x, slope.z).normalize(), w: new Map(), uv: [u - x * at, v + y * at] });
      if (k + 1 < outline.length) { const j = (i + 1) % around; faces.push([k * around + i, k * around + j, (k + 1) * around + j, (k + 1) * around + i]); }
    }
  });
  // The innermost ring of a plate without a hole is a single point.
  return { verts, faces: (outline[0][0] < 1e-4 ? faces.map((f, i) => (i < around ? [f[0], f[2], f[3]] : f)) : faces).map((f) => [...f].reverse()) };
}
/** The buckle, 17 cm across: a boar's face in relief inside a raised rim. */
export const badge = () => plate([[0.00001, 0.024], [0.03, 0.022], [0.055, 0.015], [0.07, 0.009], [0.0735, 0.013], [0.08, 0.0135], [0.084, 0.009], [0.0845, -0.006]], PLATE.buckle, 0.084);
/** The plate that holds the ember, 12.5 cm across. */
export const emberSetting = () => plate([[0.0275, -0.002], [0.029, 0.011], [0.033, 0.0135], [0.037, 0.0105], [0.05, 0.0085], [0.0545, 0.0115], [0.0595, 0.0115], [0.0625, 0.0075], [0.063, -0.005]], PLATE.ember, 0.0625);

/** A line round a body that lies on it like a strap: at every step a row of points across it, `half` to each side. */
export function wrapped(body, middle, ahead, aside, { half, count, rows = 5, rounds = 30, limit = 0.5, raise = 0.004, sag = 0 }) {
  const across = V().crossVectors(aside, ahead).normalize(), dirs = Array.from({ length: count }, (_, i) => { const a = (i / count) * Math.PI * 2; return ahead.clone().multiplyScalar(Math.cos(a)).addScaledVector(aside, Math.sin(a)).normalize(); });
  const c = Math.cos((Math.PI * 2) / count);
  let far = Array.from({ length: rows }, (_, k) => {
    const s = (k / (rows - 1)) * 2 - 1;
    let r = dirs.map((d, i) => reach(body, middle.clone().addScaledVector(across, s * (typeof half === 'function' ? half(i / count) : half)), d, limit));
    r = r.map((x, i) => x ?? r[(i + count - 1) % count] ?? 0.25);
    // Pulled tight, it bridges the hollows. Soft leather sags into them a little.
    const hollow = r;
    for (let t = 0; t < rounds; t++) r = r.map((x, i) => { const a = r[(i + 1) % count], b = r[(i + count - 1) % count]; return Math.max(x, ((2 * a * b) / (a + b)) * c); });
    return r.map((x, i) => lerp(x, hollow[i], sag));
  });
  // Leather is stiff across: no edge dips far below the middle.
  far = far.map((r, k) => r.map((x, i) => Math.max(x, (far[Math.max(0, k - 1)][i] + far[Math.min(rows - 1, k + 1)][i]) / 2)));
  return dirs.map((d, i) => far.map((r, k) => ({ p: middle.clone().addScaledVector(across, ((k / (rows - 1)) * 2 - 1) * (typeof half === 'function' ? half(i / count) : half)).addScaledVector(d, r[i] + raise), n: d })));
}

/** Closes rows of points into a strap with a face and two cut edges. `at` gives each point its place on the picture. */
export function strapOf(rows, thick, at, closed = true) {
  const verts = [], faces = [], n = rows.length, wide = rows[0].length + 2;
  let long = 0;
  const all = closed ? [...rows, rows[0]] : rows;
  all.forEach((row, i) => {
    const middle = row[row.length >> 1];
    if (i) long += middle.p.distanceTo(all[i - 1][row.length >> 1].p);
    const low = (v) => ({ p: v.p.clone().addScaledVector(v.n, -thick), n: v.n });
    [low(row[0]), ...row, low(row.at(-1))].forEach(({ p }, k) => {
      const s = clamp((k - 1) / (row.length - 1), 0, 1);
      verts.push({ p: p.clone(), w: new Map(), uv: at(long, s, i) });
    });
    if (i + 1 < all.length) for (let k = 0; k + 1 < wide; k++) faces.push([i * wide + k, i * wide + k + 1, (i + 1) * wide + k + 1, (i + 1) * wide + k]);
  });
  const m = { verts, faces }, face = (f) => verts[f[1]].p.clone().sub(verts[f[0]].p).cross(verts[f[2]].p.clone().sub(verts[f[0]].p));
  if (face(faces[wide >> 1]).dot(rows[0][1].n) < 0) m.faces = faces.map((f) => [...f].reverse());
  for (const v of verts) v.n = V();
  for (const f of m.faces) for (const i of f) verts[i].n.add(face(f));
  if (closed) for (let k = 0; k < wide; k++) { const a = verts[k].n, b = verts[n * wide + k].n; a.add(b); b.copy(a); }
  for (const v of verts) v.n.normalize();
  return m;
}
/** Where a strap of a certain length lies on the picture of dyed leather: up and down its right side, every 40 cm or so. */
export const strapAt = (total) => (long, s) => [0.8 + 0.18 * s, sway((long / total) * 2 * Math.round(total / 0.8))];
/** Where the straps over his insteps lie on the picture of leather wraps. */
export const footAt = (long, s) => [sway(long / 0.5), lerp(0.062, 0.122, s)];
/** Where a belt lies on the picture of gold, from its middle in front (0) round either way to the back (1). */
export const beltAt = (round, s) => [0.004 + 0.992 * round, lerp(BELT[0] + 0.004, BELT[1] - 0.004, s)];

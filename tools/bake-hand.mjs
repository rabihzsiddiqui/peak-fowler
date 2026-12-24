// Turns the plain rigged hand in src/assets/hand/right.glb into the detailed one the game shows.
// It slims the hand, adds tendons, knuckles and wrinkles, paints the skin, and fits the nails.
// Run it with `node tools/bake-hand.mjs` after changing any number here. Lengths are in millimetres
// unless noted, and the hand lies palm down with its fingers along -z and the end of its forearm at the origin.
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import * as THREE from 'three';

const DIR = new URL('../src/assets/hand/', import.meta.url);
const SIZE = 2048;
const { clamp, smoothstep, lerp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bell = (d, width) => Math.exp(-((d / width) ** 2));

// ---- Read the model ----
const glb = readFileSync(new URL('right.glb', DIR));
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength));
const data = glb.subarray(28 + jsonLength);
const COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function read(index) {
  const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView], n = COUNT[a.type];
  const [size, get] = { 5126: [4, 'readFloatLE'], 5123: [2, 'readUInt16LE'], 5121: [1, 'readUInt8'], 5125: [4, 'readUInt32LE'] }[a.componentType];
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? size * n;
  return Array.from({ length: a.count }, (_, i) => Array.from({ length: n }, (_, k) => data[get](start + i * stride + k * size)));
}
const primitive = gltf.meshes[0].primitives[0];
const skin = gltf.skins[0];
const names = skin.joints.map((j) => gltf.nodes[j].name);
const bind = read(skin.inverseBindMatrices).map((m) => new THREE.Matrix4().fromArray(m).invert());
const at = (name) => V().setFromMatrixPosition(bind[names.indexOf(name)]);
const wrist = at('wrist');
// Old axes: fingers along -y, back of the hand +x, thumb -z.
const turn = (v, origin = V()) => { const p = v.clone().sub(origin); return V(p.z, p.x, p.y); };
const place = (v) => turn(v, wrist).multiplyScalar(1000);

// ---- Bones ----
const FINGERS = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
/** How much thinner and longer each finger bone gets, from the knuckle to the tip. */
const SLIM = { thumb: [0.94, 0.86, 0.78], finger: [0.92, 0.85, 0.77] };
const LONGER = { thumb: [1, 1.04, 1.08], finger: [1.07, 1.1, 1.12] };
const PALM = V(0.9, 0.9, 1);
const bones = [{ name: 'hand', parent: -1, rest: V(), pos: V(), quat: new THREE.Quaternion(), slim: PALM.clone() }];
const boneOf = new Map(names.map((n) => [n, 0]));
for (const finger of FINGERS) {
  const parts = finger === 'thumb' ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip'] : ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
  const kind = finger === 'thumb' ? 'thumb' : 'finger';
  const rest = parts.map((p) => place(at(`${finger}-${p}`)));
  let parent = 0, pos = rest[0].clone().multiply(PALM);
  for (let i = 0; i < 3; i++) {
    const back = rest[i].clone().sub(rest[i + 1]).normalize(); // local z
    const hinge = turn(V().setFromMatrixColumn(bind[names.indexOf(`${finger}-${parts[i]}`)], 0));
    const up = back.clone().cross(hinge).normalize();
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(back).normalize(), up, back));
    const long = LONGER[kind][i], slim = SLIM[kind][i];
    const length = rest[i].distanceTo(rest[i + 1]) * long;
    boneOf.set(`${finger}-${parts[i]}`, bones.length);
    if (i === 2) boneOf.set(`${finger}-tip`, bones.length);
    bones.push({ name: `${finger}-${i}`, parent, rest: rest[i], pos: pos.clone(), quat, slim: V(slim, slim, long), length, finger: FINGERS.indexOf(finger), joint: i });
    parent = bones.length - 1;
    pos = pos.clone().addScaledVector(back, -length);
  }
}
const fingerBones = FINGERS.map((_, f) => bones.filter((b) => b.finger === f));

// ---- Mesh: slim it, then split every triangle into sixteen along a smooth curve ----
let verts = read(primitive.attributes.POSITION).map((p, i) => ({ p: place(V(...p)), i }));
const normals = read(primitive.attributes.NORMAL), uvs = read(primitive.attributes.TEXCOORD_0);
const joints = read(primitive.attributes.JOINTS_0), weights = read(primitive.attributes.WEIGHTS_0);
for (const v of verts) {
  v.n = turn(V(...normals[v.i])).normalize();
  v.uv = uvs[v.i];
  v.w = new Float64Array(bones.length + 1); // the extra one is the forearm
  joints[v.i].forEach((j, k) => (v.w[boneOf.get(names[j])] += weights[v.i][k]));
  const from = v.p.clone();
  v.p = V();
  bones.forEach((b, k) => {
    if (!v.w[k]) return;
    const local = from.clone().sub(b.rest).applyQuaternion(b.quat.clone().invert()).multiply(b.slim).applyQuaternion(b.quat).add(b.pos);
    v.p.addScaledVector(local, v.w[k]);
  });
  // The wrist narrows, and its open end follows the forearm.
  const narrow = 1 - 0.1 * smoothstep(v.p.z, -30, 5);
  v.p.x *= narrow;
  v.p.y *= narrow;
}
let tris = read(primitive.indices).map((i) => i[0]);
// Leave out the lid over the cut wrist. It has its own small patch in the lower left of the picture.
const onLid = ({ uv: [u, v] }) => u < 0.32 && v < 0.25;
tris = tris.filter((_, i) => !onLid(verts[tris[i - (i % 3)]]));

const key = (p) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`;
function smoothNormals() {
  const sums = new Map();
  const a = V(), b = V();
  for (const v of verts) v.key = key(v.p);
  for (let i = 0; i < tris.length; i += 3) {
    const [p, q, r] = [verts[tris[i]], verts[tris[i + 1]], verts[tris[i + 2]]];
    a.subVectors(q.p, p.p).cross(b.subVectors(r.p, p.p));
    for (const v of [p, q, r]) sums.set(v.key, (sums.get(v.key) ?? V()).add(a));
  }
  for (const v of verts) v.n = (sums.get(v.key) ?? v.n).clone().normalize();
}
function subdivide() {
  const middles = new Map(), next = [];
  const middle = (i, j) => {
    const k = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (middles.has(k)) return middles.get(k);
    const a = verts[i], b = verts[j];
    const p = a.p.clone().add(b.p).multiplyScalar(0.5);
    // Phong tessellation: pull the middle towards the planes at both ends.
    const onA = p.clone().addScaledVector(a.n, -p.clone().sub(a.p).dot(a.n)), onB = p.clone().addScaledVector(b.n, -p.clone().sub(b.p).dot(b.n));
    p.lerp(onA.add(onB).multiplyScalar(0.5), 0.7);
    verts.push({ p, n: a.n.clone().add(b.n).normalize(), uv: [(a.uv[0] + b.uv[0]) / 2, (a.uv[1] + b.uv[1]) / 2], w: a.w.map((w, x) => (w + b.w[x]) / 2) });
    middles.set(k, verts.length - 1);
    return verts.length - 1;
  };
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = tris.slice(i, i + 3);
    const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  tris = next;
}
smoothNormals();
subdivide();
smoothNormals();
subdivide();
smoothNormals();

// ---- Where a point is on the hand ----
/** Finger coordinates of a point: how far along the finger, sideways, and which side faces up. */
function onFinger(p, n, w) {
  let best = null;
  fingerBones.forEach((chain, f) => {
    const weight = chain.reduce((sum, b) => sum + w[bones.indexOf(b)], 0);
    if (weight > 0.02 && (!best || weight > best.weight)) best = { f, weight, chain };
  });
  if (!best) return null;
  let start = 0, found = null;
  best.chain.forEach((b, i) => {
    const local = p.clone().sub(b.pos).applyQuaternion(b.quat.clone().invert());
    const s = -local.z;
    if (!found || s > 0) {
      const up = V(0, 1, 0).applyQuaternion(b.quat).dot(n);
      found = { f: best.f, weight: best.weight, s: start + s, across: local.x, up, joint: i };
    }
    start += b.length;
  });
  const [l1, l2, l3] = best.chain.map((b) => b.length);
  return Object.assign(found, { middle: l1, last: l1 + l2, tip: l1 + l2 + l3 });
}
const knuckles = fingerBones.map((chain) => chain[0].pos);
/** Distance from a point to a line of [x, z] corners, rounded into a curve. */
function curve(points) {
  const samples = new THREE.CatmullRomCurve3(points.map(([x, z]) => V(x, 0, z))).getPoints(60);
  return (p) => {
    let best = Infinity, t = 0;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], b = samples[i + 1], dx = b.x - a.x, dz = b.z - a.z;
      const k = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const d = Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k);
      if (d < best) { best = d; t = (i + k) / 60; }
    }
    return { d: best, t };
  };
}
const k = knuckles;
const TENDONS = [1, 2, 3, 4].map((f) => curve([[k[f].x * 0.32 - 1, -6], [k[f].x * 0.66, k[f].z * 0.5], [k[f].x, k[f].z + 5]]));
const VEINS = [
  curve([[13, 12], [15, -18], [10, -36], [9, -58], [8, -74]]), curve([[10, -36], [20, -52], [24, -68]]),
  curve([[-6, 10], [-10, -20], [-11, -42], [-12, -70]]), curve([[-10, -30], [1, -44], [9, -56]]),
];
const PALM_LINES = [
  { line: curve([[-26, -72], [-13, -64], [-5, -46], [-6, -22], [-10, -8]]), deep: 0.55 },
  { line: curve([[-26, -72], [-8, -65], [10, -54], [22, -42]]), deep: 0.45 },
  { line: curve([[32, -58], [18, -68], [4, -74], [-8, -84]]), deep: 0.5 },
];

// ---- Large shapes, moved in the mesh itself ----
for (const v of verts) {
  const { p, n, w } = v;
  const f = onFinger(p, n, w);
  const back = smoothstep(n.y, 0.1, 0.7), palm = 1 - (f?.weight ?? 0);
  let lift = 0;
  TENDONS.forEach((tendon, i) => {
    const { d, t } = tendon(p);
    lift += back * [0.75, 0.9, 0.75, 0.55][i] * bell(d, 2.1) * smoothstep(t, 0.05, 0.4) * (1 - 0.5 * smoothstep(t, 0.8, 1));
  });
  for (let i = 1; i < 5; i++) {
    lift += back * 1.5 * bell(Math.hypot(p.x - k[i].x, p.z - k[i].z), 7);
    if (i < 4) lift -= back * 1.3 * bell(Math.hypot(p.x - (k[i].x + k[i + 1].x) / 2, p.z - (k[i].z + k[i + 1].z) / 2 + 2), 5.5);
  }
  lift += back * 1.4 * bell(Math.hypot(p.x - 17, p.z - 9), 7); // the bone at the outside of the wrist
  if (f && f.weight > 0.5) {
    lift += 0.45 * bell(f.s - f.middle, 5) + 0.25 * bell(f.s - f.last, 4) - 0.25 * bell(f.s - (f.middle + f.last) / 2, 5);
    if (f.up < 0) lift += 0.5 * -f.up * bell(f.s - (f.last + f.tip) / 2, 6); // soft fingertip
  }
  lift += 1.2 * palm * smoothstep(-n.y, 0.2, 0.8) * bell(Math.hypot(p.x - 22, p.z + 30), 16);
  v.moved = p.clone().addScaledVector(n, lift);
}
for (const v of verts) v.p = v.moved;
smoothNormals();

// ---- The skin picture and its fine relief ----
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), e = (t) => t * t * (3 - 2 * t);
  const fx = e(x - ix), fy = e(y - iy), fz = e(z - iz);
  const at = (a, b, c) => hash(ix + a, iy + b, iz + c);
  return lerp(lerp(lerp(at(0, 0, 0), at(1, 0, 0), fx), lerp(at(0, 1, 0), at(1, 1, 0), fx), fy), lerp(lerp(at(0, 0, 1), at(1, 0, 1), fx), lerp(at(0, 1, 1), at(1, 1, 1), fx), fy), fz);
}
/** Distance to the nearest edge between scattered cells: the fine diamond pattern of skin. */
function cells(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let a = 9, b = 9;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) {
    const cx = ix + i, cy = iy + j, cz = iz + l;
    const d = Math.hypot(cx + hash(cx, cy, cz) - x, cy + hash(cy, cz, cx) - y, cz + hash(cz, cx, cy) - z);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return b - a;
}
const BASE = [240, 216, 208], PINK = [226, 164, 156], CREASE = [178, 112, 100], VEIN = [178, 176, 206];

function paint(p, n, w) {
  const f = onFinger(p, n, w);
  const onPalm = f ? 1 - smoothstep(f.weight, 0.3, 0.8) : 1;
  const under = smoothstep(-n.y, 0, 0.5), back = smoothstep(n.y, 0.1, 0.6);
  let relief = 0, pink = 0.1 + 0.3 * under * onPalm, crease = 0, vein = 0;

  if (f && f.weight > 0.35) {
    const top = smoothstep(f.up, 0.15, 0.65), below = smoothstep(-f.up, -0.25, 0.3);
    const wander = (noise(p.x * 0.35, p.y * 0.35, p.z * 0.35) - 0.5) * 1.1;
    const lines = (centre, count, gap, deep) => {
      for (let i = -count; i <= count; i++) {
        const bent = centre + i * gap + Math.sign(i) * f.across ** 2 * 0.035 + wander;
        const line = bell(f.s - bent, 0.26) * bell(i, count * 0.8 + 0.4) * top;
        relief -= deep * line;
        crease += 0.35 * line;
      }
    };
    lines(f.middle - 0.5, 3, 1.25, 0.16);
    lines(f.last, 2, 1, 0.11);
    const fold = (centre, deep) => {
      const line = bell(f.s - centre - wander * 0.7 + f.across ** 2 * 0.012, 0.42) * below;
      relief -= deep * line;
      crease += 0.62 * line;
    };
    if (f.f) fold(f.middle * 0.5, 0.35);
    fold(f.middle - 0.9, 0.32);
    fold(f.middle + 1, 0.26);
    fold(f.last, 0.32);
    pink += 0.32 * top * (bell(f.s - f.middle, 5) + 0.7 * bell(f.s - f.last, 4)) + 0.5 * smoothstep(f.s, f.last, f.tip) + 0.2 * below;
  }
  for (let i = 1; i < 5; i++) pink += 0.3 * back * bell(Math.hypot(p.x - k[i].x, p.z - k[i].z), 7);
  if (under > 0.02) {
    for (const { line, deep } of PALM_LINES) {
      const { d, t } = line(p);
      const mark = bell(d + (noise(p.x * 0.5, 0, p.z * 0.5) - 0.5) * 0.5, 0.5) * under * onPalm * Math.sin(Math.PI * clamp(t * 0.94 + 0.05, 0, 1)) ** 0.4;
      relief -= deep * mark;
      crease += 0.6 * mark;
    }
  }
  if (back > 0.02) {
    for (const path of VEINS) {
      const { d, t } = path(p);
      const mark = bell(d, 1.5) * back * onPalm * Math.sin(Math.PI * clamp(t, 0.02, 0.98)) ** 0.5;
      relief += 0.16 * mark;
      vein += 0.34 * mark;
    }
  }
  // Wrinkles across the inside of the wrist.
  for (const z of [3, 7]) {
    const line = bell(p.z - z - p.x ** 2 * 0.012 - noise(p.x * 0.3, 1, z), 0.4) * under;
    relief -= 0.28 * line;
    crease += 0.45 * line;
  }
  const cell = 1 - smoothstep(cells(p.x * 0.95, p.y * 0.95, p.z * 0.95), 0, 0.22);
  relief -= 0.045 * cell;
  relief += 0.03 * (noise(p.x * 3, p.y * 3, p.z * 3) - 0.5);
  const blotch = noise(p.x * 0.12, p.y * 0.12, p.z * 0.12) - 0.5, fleck = noise(p.x * 0.8, p.y * 0.8, p.z * 0.8) - 0.5;
  pink = clamp(pink + blotch * 0.3 + fleck * 0.1, 0, 0.9);
  const color = BASE.map((c, i) => {
    c = lerp(c, PINK[i], pink);
    c = lerp(c, VEIN[i], clamp(vein, 0, 0.45));
    c = lerp(c, CREASE[i], clamp(crease, 0, 0.75));
    return c * (1 - 0.05 * cell + 0.04 * fleck);
  });
  return { color, relief };
}

const color = new Float32Array(SIZE * SIZE * 3), relief = new Float32Array(SIZE * SIZE), filled = new Uint8Array(SIZE * SIZE);
for (let i = 0; i < tris.length; i += 3) {
  const [a, b, c] = [verts[tris[i]], verts[tris[i + 1]], verts[tris[i + 2]]];
  const [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((v) => [v.uv[0] * SIZE - 0.5, v.uv[1] * SIZE - 0.5]);
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(area) < 1e-9) continue;
  for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(SIZE - 1, Math.ceil(Math.max(ay, by, cy))); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(SIZE - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
      const v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area, w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area, u = 1 - v - w;
      const at = y * SIZE + x;
      if (Math.min(u, v, w) < -0.02 || filled[at]) continue;
      const mix = (get) => get(a) * u + get(b) * v + get(c) * w;
      const p = V(mix((q) => q.p.x), mix((q) => q.p.y), mix((q) => q.p.z)), n = V(mix((q) => q.n.x), mix((q) => q.n.y), mix((q) => q.n.z)).normalize();
      const result = paint(p, n, a.w.map((_, j) => a.w[j] * u + b.w[j] * v + c.w[j] * w));
      color.set(result.color, at * 3);
      relief[at] = result.relief;
      filled[at] = 1;
    }
  }
}
// Spread the colours past the edges, so blurring between pixels never picks up the empty background.
for (let step = 0; step < 10; step++) {
  const before = filled.slice();
  for (let at = SIZE; at < SIZE * (SIZE - 1); at++) {
    if (before[at]) continue;
    const from = [at - 1, at + 1, at - SIZE, at + SIZE].find((j) => before[j]);
    if (from === undefined) continue;
    color.copyWithin(at * 3, from * 3, from * 3 + 3);
    relief[at] = relief[from];
    filled[at] = 1;
  }
}
const picture = Buffer.alloc(SIZE * SIZE * 3), heights = Buffer.alloc(SIZE * SIZE);
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  const at = y * SIZE + x;
  heights[at] = filled[at] ? clamp(200 + relief[at] * 250, 0, 255) : 200;
  for (let j = 0; j < 3; j++) picture[at * 3 + j] = filled[at] ? clamp(color[at * 3 + j], 0, 255) : BASE[j];
}
await sharp(picture, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 86 }).toFile(new URL('skin.webp', DIR).pathname);
await sharp(heights, { raw: { width: SIZE, height: SIZE, channels: 1 } }).webp({ quality: 82 }).toFile(new URL('relief.webp', DIR).pathname);

// ---- Carry the wrist on into the forearm ----
{
  const edges = new Map();
  for (let i = 0; i < tris.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = tris[i + j], b = tris[i + ((j + 1) % 3)];
    const id = [verts[a].key, verts[b].key].sort().join('|');
    edges.set(id, edges.has(id) ? null : [a, b]);
  }
  const rim = [...edges.values()].filter((e) => e && verts[e[0]].p.z > 8);
  const centre = rim.reduce((sum, [a]) => sum.add(verts[a].p), V()).divideScalar(rim.length);
  console.log(`wrist opening: ${rim.length} edges around ${centre.toArray().map((n) => n.toFixed(1))}`);
  const rows = [8, 18, 30, 45];
  const made = new Map();
  const ring = (i, row) => {
    if (row < 0) return i;
    const id = `${i}/${row}`;
    if (!made.has(id)) {
      const v = verts[i], grow = 1 + rows[row] * 0.0045;
      const p = v.p.clone().sub(centre).multiply(V(grow, grow, row ? 0 : 0.3)).add(centre);
      p.z += rows[row];
      verts.push({ p, n: v.n.clone(), uv: v.uv, w: v.w.slice() });
      made.set(id, verts.length - 1);
    }
    return made.get(id);
  };
  for (const [a, b] of rim) rows.forEach((_, r) => {
    const [a0, b0, a1, b1] = [ring(a, r - 1), ring(b, r - 1), ring(a, r), ring(b, r)];
    tris.push(b0, a0, a1, b0, a1, b1);
  });
}
smoothNormals();
// The model's own wrist joint sits too far up the arm. A real hand bends at the heel of the palm, where it starts to widen.
bones[0].pos = V(0, -2, -15);
const forearm = bones.length;
for (const v of verts) {
  const follow = smoothstep(v.p.z, -33, 3);
  for (let j = 0; j < forearm; j++) v.w[j] *= 1 - follow;
  v.w[forearm] = follow;
}

// ---- Nails, fitted to the surface ----
const solid = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
solid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts.flatMap((v) => v.p.toArray()), 3)).setIndex(tris);
const caster = new THREE.Raycaster();
const nails = fingerBones.map((chain, f) => {
  const bone = chain[2], columns = 14, rows = 18;
  const reach = (s, angle) => {
    const from = V(0, -0.5, -s).applyQuaternion(bone.quat).add(bone.pos);
    caster.set(from, V(Math.sin(angle), Math.cos(angle), 0).applyQuaternion(bone.quat));
    return caster.intersectObject(solid)[0]?.distance ?? 0;
  };
  let tip = bone.length;
  while (reach(tip + 0.5, 0) > 1) tip += 0.5;
  const size = f === 0 ? 1.2 : f === 4 ? 0.82 : 1;
  const start = tip - 10.5 * size, free = tip - 4.5 * size, stop = tip + 1.8 * size;
  const points = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
    const v = r / rows, across = (c / columns) * 2 - 1;
    // Rounded at the cuticle, almond shaped at the end.
    const s0 = lerp(start, stop, v);
    const width = Math.sqrt(clamp(v / 0.16, 0, 1) * (2 - clamp(v / 0.16, 0, 1))) * (v > 0.6 ? Math.sqrt(1 - ((v - 0.6) / 0.42) ** 2) : 1);
    const angle = across * width * 0.92;
    const s = s0 + across ** 2 * 0.6 * (v < 0.3 ? 1 : 0);
    // The nail grows straight on where the fingertip starts to round off beneath it.
    const radius = reach(Math.min(s, free), angle) - 0.12 * Math.max(0, s - free);
    const lift = 0.12 + 0.22 * smoothstep(v, 0, 0.12) - 0.18 * across ** 6;
    points.push(...V(Math.sin(angle) * (radius + lift), Math.cos(angle) * (radius + lift) - 0.5, -s).multiplyScalar(0.001).toArray().map((n) => +n.toFixed(6)));
  }
  return { bone: bones.indexOf(bone), columns, rows, points };
});

// ---- Save ----
const metres = (v) => v.toArray().map((n) => +(n / 1000).toFixed(6));
const header = {
  vertices: verts.length, indices: tris.length, scale: 0.4 / 32767,
  bones: bones.map((b) => ({ name: b.name, parent: b.parent, position: metres(b.pos), rotation: b.quat.toArray().map((n) => +n.toFixed(6)), length: b.length && +(b.length / 1000).toFixed(6) })),
  nails,
};
const text = Buffer.from(JSON.stringify(header));
const head = Buffer.alloc(4 + Math.ceil(text.length / 4) * 4, 32);
head.writeUInt32LE(head.length - 4);
text.copy(head, 4);
const position = new Int16Array(verts.length * 4), normal = new Int8Array(verts.length * 4), uv = new Uint16Array(verts.length * 2);
const skinIndex = new Uint8Array(verts.length * 4), skinWeight = new Uint8Array(verts.length * 4), index = new Uint16Array(tris);
if (verts.length > 65535) throw new Error('Too many points for a 16 bit index');
verts.forEach((v, i) => {
  position.set(v.p.toArray().map((n) => Math.round(n / 1000 / header.scale)), i * 4);
  normal.set(v.n.toArray().map((n) => Math.round(n * 127)), i * 4);
  uv.set(v.uv.map((n) => Math.round(clamp(n, 0, 1) * 65535)), i * 2);
  const top = [...v.w].map((w, j) => ({ w, j })).sort((a, b) => b.w - a.w).slice(0, 4);
  const sum = top.reduce((s, t) => s + t.w, 0);
  const bytes = top.map((t) => Math.round((t.w / sum) * 255));
  bytes[0] += 255 - bytes.reduce((s, b) => s + b, 0);
  skinIndex.set(top.map((t) => t.j), i * 4);
  skinWeight.set(bytes, i * 4);
});
writeFileSync(new URL('hand.bin', DIR), Buffer.concat([head, ...[position, normal, uv, skinIndex, skinWeight, index].map((a) => Buffer.from(a.buffer))]));
console.log(`${verts.length} points, ${tris.length / 3} triangles`);
console.log(bones.map((b) => `${b.name} ${b.pos.toArray().map((n) => n.toFixed(0))} ${b.length?.toFixed(0) ?? ''}`).join('\n'));

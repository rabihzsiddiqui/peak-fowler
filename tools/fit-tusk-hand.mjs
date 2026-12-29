// Lays the plain hand from src/assets/hand/right.glb, which has well placed triangles and a flat layout for pictures,
// over the shape in sculpt-tusk-hand.mjs. The result is a mesh with corners { v, t }: a place in space and one on the picture.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { BUILD, DIGITS, STRAIGHT } from './sculpt-tusk-hand.mjs';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const { clamp, smoothstep } = THREE.MathUtils;
const FINGERS = { thumb: 'thumb', index: 'index-finger', middle: 'middle-finger', ring: 'ring-finger', little: 'pinky-finger' };

/** Reads the plain hand: its corners, triangles, and how much each digit's bones hold every point. */
function plain() {
  const glb = readFileSync(new URL('../src/assets/hand/right.glb', import.meta.url));
  const jsonLength = glb.readUInt32LE(12), gltf = JSON.parse(glb.subarray(20, 20 + jsonLength)), data = glb.subarray(28 + jsonLength);
  const COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const read = (index) => {
    const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView], n = COUNT[a.type];
    const [size, get] = { 5126: [4, 'readFloatLE'], 5123: [2, 'readUInt16LE'], 5121: [1, 'readUInt8'], 5125: [4, 'readUInt32LE'] }[a.componentType];
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? size * n;
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: n }, (_, k) => data[get](start + i * stride + k * size)));
  };
  const primitive = gltf.meshes[0].primitives[0], skin = gltf.skins[0], names = skin.joints.map((j) => gltf.nodes[j].name);
  const bind = read(skin.inverseBindMatrices).map((m) => new THREE.Matrix4().fromArray(m).invert());
  const at = (name) => V().setFromMatrixPosition(bind[names.indexOf(name)]), wrist = at('wrist');
  // Old axes: fingers along -y, back of the hand +x, thumb -z.
  const turn = (v) => V(v.z, v.x, v.y), place = (v) => turn(v.clone().sub(wrist));
  const bones = DIGITS.map((digit, d) => {
    const parts = (d ? ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'] : ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip']).map((p) => `${FINGERS[digit]}-${p}`);
    const rest = parts.map((p) => place(at(p)));
    return [0, 1, 2].map((i) => {
      const back = rest[i].clone().sub(rest[i + 1]).normalize(), hinge = turn(V().setFromMatrixColumn(bind[names.indexOf(parts[i])], 0)), up = back.clone().cross(hinge).normalize();
      return { p: rest[i], q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(back).normalize(), up, back)), long: rest[i].distanceTo(rest[i + 1]), names: i === 2 ? [parts[2], parts[3]] : [parts[i]] };
    });
  });
  const joints = read(primitive.attributes.JOINTS_0), weights = read(primitive.attributes.WEIGHTS_0);
  const corners = read(primitive.attributes.POSITION).map((p, i) => {
    const share = DIGITS.map(() => [0, 0, 0]);
    joints[i].forEach((j, k) => bones.forEach((chain, d) => chain.forEach((b, s) => { if (b.names.includes(names[j])) share[d][s] += weights[i][k]; })));
    return { p: place(V(...p)), share };
  });
  const uv = read(primitive.attributes.TEXCOORD_0), index = read(primitive.indices).map(([i]) => i);
  return { corners, uv, index, bones };
}

/** How much wider and deeper the palm is than the plain one, and how much longer. */
const PALM = V(1.56, 1.5, 1.1);
/** How much thicker the digits are than the plain ones. */
const THICK = [1.5, 1.75, 1.75, 1.8, 1.75];
/** Skin beyond this lies out of sight under the cuff. */
export const END = 0.03;

export function fit(hand) {
  const { corners, uv, index, bones } = plain();
  // The lid over the cut wrist has its own small patch in the lower left of the picture.
  const onLid = ([u, v]) => u < 0.32 && v < 0.25;
  // Points in the same place become one, whichever part of the picture they belong to.
  const place = new Map(), at = [], verts = [];
  corners.forEach(({ p, share }, i) => {
    const key = [p.x, p.y, p.z].map((x) => x.toFixed(6)).join();
    if (!place.has(key)) {
      place.set(key, verts.length);
      // Each part of a digit moves to its new place and size, and the palm grows about the wrist.
      const out = V(), held = share.flat().reduce((a, b) => a + b, 0);
      out.addScaledVector(p.clone().multiply(PALM), 1 - held);
      share.forEach((parts, d) => parts.forEach((w, s) => {
        if (!w) return;
        const from = bones[d][s], to = hand.frames[d][s], thick = THICK[d];
        const local = p.clone().sub(from.p).applyQuaternion(from.q.clone().invert()).multiply(V(thick, thick, to.long / (s === 2 ? from.long + 0.006 : from.long)));
        out.addScaledVector(local.applyQuaternion(to.q).add(to.p), w);
      }));
      verts.push({ p: out, share, held });
    }
    at.push(place.get(key));
  });
  let faces = [];
  for (let i = 0; i < index.length; i += 3) {
    const f = [index[i], index[i + 1], index[i + 2]];
    if (!onLid(uv[f[0]])) faces.push(f.map((t) => ({ v: at[t], t })));
  }
  const mesh = { verts, uv: uv.map((x) => [...x]), faces };
  for (let i = 0; i < 24; i++) { relax(mesh, hand, 0.5); }
  return mesh;
}

/** The distance to the part of the hand that a point belongs to, so that no point ever jumps to a neighbouring finger. */
export function shapeAt(hand, v) {
  let best = 0, most = 0;
  v.share.forEach((parts, d) => { const sum = parts[0] + parts[1] + parts[2]; if (sum > most) most = sum, best = d; });
  const second = Math.max(...v.share.map((parts, d) => (d === best ? 0 : parts[0] + parts[1] + parts[2])));
  return most > 0.7 || (most > 0.35 && second < 0.1) ? hand.joined[best] : hand.all;
}

const g = V();
export function slope(shape, p, out = V(), e = 0.0004) {
  const { x, y, z } = p;
  return out.set(shape(x + e, y, z) - shape(x - e, y, z), shape(x, y + e, z) - shape(x, y - e, z), shape(x, y, z + e) - shape(x, y, z - e)).divideScalar(2 * e);
}
/** Moves a point onto the surface. */
export function settle(shape, p, steps = 4, most = 0.004) {
  for (let i = 0; i < steps; i++) {
    const d = shape(p.x, p.y, p.z);
    if (Math.abs(d) < 1e-6) break;
    slope(shape, p, g);
    const l = g.length() || 1;
    p.addScaledVector(g, -clamp(d / l, -most, most) / l);
  }
  return p;
}

const neighbours = (mesh) => {
  const near = mesh.verts.map(() => new Set());
  for (const f of mesh.faces) f.forEach(({ v }, i) => { near[v].add(f[(i + 1) % 3].v).add(f[(i + 2) % 3].v); });
  return near;
};
/** Evens out the points along the surface, and holds them on it. The open end keeps its line. */
export function relax(mesh, hand, much, only = () => true) {
  const near = (mesh.near ??= neighbours(mesh)), rim = (mesh.rim ??= rimOf(mesh)), moved = mesh.verts.map((v, i) => {
    if (!only(v)) return v.p;
    const mean = V();
    for (const j of near[i]) mean.add(mesh.verts[j].p);
    return v.p.clone().lerp(mean.divideScalar(near[i].size), rim.has(i) ? 0 : much);
  });
  mesh.verts.forEach((v, i) => { v.p.copy(moved[i]); if (!rim.has(i)) settle(shapeAt(hand, v), v.p); });
}
export function rimOf({ faces }) {
  const count = new Map();
  for (const f of faces) f.forEach(({ v }, i) => { const u = f[(i + 1) % 3].v, key = v < u ? `${v},${u}` : `${u},${v}`; count.set(key, count.has(key) ? null : [v, u]); });
  return new Set([...count.values()].filter(Boolean).flat());
}

/** Splits the triangles that `where` picks into four, and cuts their neighbours to fit. */
export function split(mesh, where = () => true) {
  const { verts, uv, faces } = mesh, middles = new Map(), flats = new Map(), out = [];
  const half = (a, b) => {
    const key = a.v < b.v ? `${a.v},${b.v}` : `${b.v},${a.v}`, flat = a.t < b.t ? `${a.t},${b.t}` : `${b.t},${a.t}`;
    if (!middles.has(key)) {
      const [p, q] = [verts[a.v], verts[b.v]];
      middles.set(key, verts.push({ p: p.p.clone().lerp(q.p, 0.5), held: (p.held + q.held) / 2, share: p.share.map((parts, d) => parts.map((w, s) => (w + q.share[d][s]) / 2)) }) - 1);
    }
    if (!flats.has(flat)) flats.set(flat, uv.push(uv[a.t].map((x, i) => (x + uv[b.t][i]) / 2)) - 1);
    return { v: middles.get(key), t: flats.get(flat) };
  };
  const chosen = faces.map((f) => where(f.map(({ v }) => verts[v]))), cut = new Set();
  faces.forEach((f, i) => { if (chosen[i]) f.forEach(({ v }, k) => { const u = f[(k + 1) % 3].v; cut.add(v < u ? `${v},${u}` : `${u},${v}`); }); });
  const isCut = (a, b) => cut.has(a.v < b.v ? `${a.v},${b.v}` : `${b.v},${a.v}`);
  for (const [a, b, c] of faces) {
    const sides = [[a, b], [b, c], [c, a]].map(([p, q]) => (isCut(p, q) ? half(p, q) : null)), n = sides.filter(Boolean).length;
    if (!n) out.push([a, b, c]);
    else if (n === 3) out.push([a, sides[0], sides[2]], [b, sides[1], sides[0]], [c, sides[2], sides[1]], sides);
    else {
      const k = n === 1 ? sides.findIndex(Boolean) : (sides.findIndex((x) => !x) + 1) % 3, f = [a, b, c], [p, q, r] = [f[k], f[(k + 1) % 3], f[(k + 2) % 3]], m = sides[k], s = sides[(k + 1) % 3];
      if (n === 1) out.push([p, m, r], [m, q, r]);
      else out.push([m, q, s], [p, m, s], [p, s, r]);
    }
  }
  return { verts, uv, faces: out };
}

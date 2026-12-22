// Sculpting with distance functions. A shape is a function (x, y, z) that gives the distance to its surface in metres,
// below zero inside. Shapes melt into each other, and the result becomes a mesh.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** An ellipsoid with half-sizes `r`, turned by `turn` (x, y, z angles). */
export function ball([cx, cy, cz], [rx, ry, rz] = [0, 0, 0], turn) {
  const m = turn && new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).transpose().elements;
  return (x, y, z) => {
    x -= cx; y -= cy; z -= cz;
    if (m) [x, y, z] = [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
    const a = Math.hypot(x / rx, y / ry, z / rz), b = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
    return b < 1e-9 ? -Math.min(rx, ry, rz) : (a * (a - 1)) / b;
  };
}

/** A rounded bar from a to b, with its own radius at each end. */
export function bar([ax, ay, az], [bx, by, bz], ra, rb = ra) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    x -= ax; y -= ay; z -= az;
    const t = Math.min(1, Math.max(0, (x * dx + y * dy + z * dz) / l2));
    return Math.hypot(x - dx * t, y - dy * t, z - dz * t) - ra - (rb - ra) * t;
  };
}

/** Bars through a line of points, each [x, y, z, radius]. */
export function path(points, melt = 0.004) {
  return blend(melt, ...points.slice(1).map((b, i) => bar(points[i], b, points[i][3], b[3])));
}

const soften = (a, b, k) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Melts shapes together over a distance k. */
export function blend(k, ...shapes) {
  return (x, y, z) => {
    let d = shapes[0](x, y, z);
    for (let i = 1; i < shapes.length; i++) d = soften(d, shapes[i](x, y, z), k);
    return d;
  };
}

/** Presses a tool into a shape, with an edge as soft as k. */
export const press = (k, shape, ...tools) => (x, y, z) => {
  let d = -shape(x, y, z);
  for (const tool of tools) d = soften(d, tool(x, y, z), k);
  return -d;
};

/** The shape and its mirror image across x = 0. */
export const pair = (shape, k = 0.01) => (x, y, z) => soften(shape(x, y, z), shape(-x, y, z), k);

export function gradient(shape, p, out = V(), e = 0.0008) {
  const { x, y, z } = p;
  return out.set(shape(x + e, y, z) - shape(x - e, y, z), shape(x, y + e, z) - shape(x, y - e, z), shape(x, y, z + e) - shape(x, y, z - e));
}

/** Turns a shape into a mesh of small quads inside a box (surface nets). */
export function mesh(shape, from, to, cell) {
  const size = from.map((a, i) => Math.ceil((to[i] - a) / cell) + 1);
  const [nx, ny, nz] = size, at = (i, j, k) => i + nx * (j + ny * k);
  const value = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    value[at(i, j, k)] = shape(from[0] + i * cell, from[1] + j * cell, from[2] + k * cell);
  }
  const verts = [], number = new Int32Array(value.length).fill(-1), faces = [];
  const corners = Array.from({ length: 8 }, (_, c) => [c & 1, (c >> 1) & 1, c >> 2]);
  const edges = corners.flatMap((a, i) => corners.map((b, j) => [i, j]).filter(([, j]) => j > i && [1, 2, 4].includes(i ^ j)));
  const slope = V();
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const v = corners.map(([a, b, c]) => value[at(i + a, j + b, k + c)]);
    const inside = v.filter((d) => d < 0).length;
    if (!inside || inside === 8) continue;
    const p = V();
    let n = 0;
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      p.add(V(...corners[a]).lerp(V(...corners[b]), t));
      n++;
    }
    p.divideScalar(n).add(V(i, j, k)).multiplyScalar(cell).add(V(...from));
    // Settle onto the true surface.
    for (let step = 0; step < 3; step++) {
      gradient(shape, p, slope);
      const l = slope.length() / 0.0016 || 1;
      p.addScaledVector(slope.normalize(), -THREE.MathUtils.clamp(shape(p.x, p.y, p.z) / l, -cell / 3, cell / 3));
    }
    number[at(i, j, k)] = verts.push({ p, n: gradient(shape, p).normalize(), w: new Map() }) - 1;
  }
  const quad = (inside, a, b, c, d) => { if (Math.min(a, b, c, d) >= 0) faces.push(inside ? [a, b, c, d] : [d, c, b, a]); };
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const here = value[at(i, j, k)] < 0;
    const cellAt = (a, b, c) => number[at(i - a, j - b, k - c)];
    if (here !== value[at(i + 1, j, k)] < 0) quad(here, cellAt(0, 0, 0), cellAt(0, 1, 0), cellAt(0, 1, 1), cellAt(0, 0, 1));
    if (here !== value[at(i, j + 1, k)] < 0) quad(here, cellAt(0, 0, 0), cellAt(0, 0, 1), cellAt(1, 0, 1), cellAt(1, 0, 0));
    if (here !== value[at(i, j, k + 1)] < 0) quad(here, cellAt(0, 0, 0), cellAt(1, 0, 0), cellAt(1, 1, 0), cellAt(0, 1, 0));
  }
  return { verts, faces };
}

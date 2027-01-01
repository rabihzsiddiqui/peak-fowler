import * as THREE from 'three';

// Smooth shapes for bodies, hair, feathers and cloth, built from a few control points.

type Vec = [number, number, number];

/** One slice through a body: its height, half-width, half-depth, and how far forward (-z) it sits. */
export type Slice = [y: number, width: number, depth: number, forward?: number];

/** Joins slices into a smooth closed body. Texture u runs around it with the front in the middle, v from bottom to top. */
export function body(slices: Slice[], around = 28, along = 6): THREE.BufferGeometry {
  const curve = (i: 0 | 1 | 2 | 3) => (t: number) => {
    const at = t * (slices.length - 1);
    const k = Math.min(slices.length - 2, Math.floor(at));
    const v = (n: number) => slices[Math.min(slices.length - 1, Math.max(0, n))]![i] ?? 0;
    return spline(v(k - 1), v(k), v(k + 1), v(k + 2), at - k);
  };
  const y = curve(0), width = curve(1), depth = curve(2), forward = curve(3);
  return grid(around, (slices.length - 1) * along, (u, v, out) => {
    const angle = (u - 0.5) * Math.PI * 2;
    out.set(Math.sin(angle) * Math.max(0, width(v)), y(v), -Math.cos(angle) * Math.max(0, depth(v)) - forward(v));
  });
}

/** A smooth curve from b to c, shaped by the values on either side. */
export function spline(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** A sheet of points. The front faces outwards when u runs left to right seen from outside. */
export function grid(columns: number, rows: number, place: (u: number, v: number, out: THREE.Vector3) => void): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  const point = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      place(c / columns, r / rows, point);
      positions.push(point.x, point.y, point.z);
      uvs.push(c / columns, r / rows);
      if (r === rows || c === columns) continue;
      const a = r * (columns + 1) + c, b = a + columns + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Smooths the shading of a shape after its points have moved. Cloth needs this every frame, so it works on the bare numbers. */
export function reshade(geometry: THREE.BufferGeometry): void {
  const at = geometry.getAttribute('position').array, normal = geometry.getAttribute('normal'), index = geometry.getIndex()!.array;
  const out = normal.array;
  out.fill(0);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
    const ux = at[c]! - at[b]!, uy = at[c + 1]! - at[b + 1]!, uz = at[c + 2]! - at[b + 2]!;
    const vx = at[a]! - at[b]!, vy = at[a + 1]! - at[b + 1]!, vz = at[a + 2]! - at[b + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      out[k]! += x;
      out[k + 1]! += y;
      out[k + 2]! += z;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const length = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    out[i]! /= length;
    out[i + 1]! /= length;
    out[i + 2]! /= length;
  }
  normal.needsUpdate = true;
}

/** A finger or limb along -z from the origin, round at both ends. */
export function limb(back: number, front: number, length: number, flat = 1, around = 12): THREE.BufferGeometry {
  const rows = 14;
  return grid(around, rows, (u, v, out) => {
    // The first and last quarter of the rows form the rounded ends.
    let z: number, r: number;
    if (v < 0.25) {
      const a = (v / 0.25) * (Math.PI / 2);
      z = back * Math.cos(a);
      r = back * Math.sin(a);
    } else if (v > 0.75) {
      const a = ((v - 0.75) / 0.25) * (Math.PI / 2);
      z = -length - front * Math.sin(a);
      r = front * Math.cos(a);
    } else {
      const t = (v - 0.25) / 0.5;
      z = -length * t;
      r = THREE.MathUtils.lerp(back, front, t);
    }
    const angle = u * Math.PI * 2;
    out.set(Math.cos(angle) * r, Math.sin(angle) * r * flat, z);
  });
}

/**
 * A lock of hair or a feather: a flattened tube along a curve that ends in a point.
 * `side` is the direction of its width, and `fullest` how far along it is widest.
 */
export function strand(points: Vec[], width: number, thickness: number, side: Vec, fullest = 0.3, start = 0.6, [around, along] = [10, 14]): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const at = new THREE.Vector3(), tangent = new THREE.Vector3(), across = new THREE.Vector3(), out = new THREE.Vector3();
  return grid(around, along, (u, v, point) => {
    curve.getPoint(v, at);
    curve.getTangent(v, tangent);
    across.set(...side).addScaledVector(tangent, -tangent.dot(across)).normalize();
    out.crossVectors(tangent, across);
    const grow = v < fullest ? start + (1 - start) * Math.sin((v / fullest) * (Math.PI / 2)) : Math.cos(((v - fullest) / (1 - fullest)) * (Math.PI / 2)) ** 0.8;
    const angle = u * Math.PI * 2;
    point.copy(at).addScaledVector(across, Math.cos(angle) * width * grow).addScaledVector(out, -Math.sin(angle) * thickness * grow);
  });
}

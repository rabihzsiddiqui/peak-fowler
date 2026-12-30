import * as THREE from 'three';

/** Where a ray meets a surface: on which triangle, given by its corners, and how near that spot is to each, as shares of one. */
export interface Touch {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  corners: [number, number, number];
  shares: [number, number, number];
  distance: number;
}

/** Anything further away than this is not on the hand. */
const REACH = 0.2;
/** How thin the hand is sliced, in metres along it. */
const SLICE = 0.002;
/** Finds where a ray meets a hand, from either side. */
export type Ray = (origin: THREE.Vector3, direction: THREE.Vector3) => Touch | undefined;

/**
 * Finds where rays meet a mesh in its resting shape. Three.js can do this too, but it takes many hundred times as long on
 * a mesh as fine as the hand, and fitting the jewellery and the sleeve takes a thousand rays.
 */
export function surfaceRay(geometry: THREE.BufferGeometry): Ray {
  const at = geometry.getAttribute('position').array, index = geometry.getIndex()!.array;
  // Which triangles reach into each thin slice across the hand. Most rays run along one of those.
  const slices = new Map<number, number[]>(), sliceOf = (z: number) => Math.floor(z / SLICE);
  for (let i = 0; i < index.length / 3; i++) {
    const a = at[index[i * 3]! * 3 + 2]!, b = at[index[i * 3 + 1]! * 3 + 2]!, c = at[index[i * 3 + 2]! * 3 + 2]!;
    for (let k = sliceOf(Math.min(a, b, c)); k <= sliceOf(Math.max(a, b, c)); k++) {
      const slice = slices.get(k);
      if (slice) slice.push(i);
      else slices.set(k, [i]);
    }
  }
  return (origin, direction) => {
    const { x: ox, y: oy, z: oz } = origin, { x: dx, y: dy, z: dz } = direction;
    const from = sliceOf(Math.min(oz, oz + dz * REACH)), to = sliceOf(Math.max(oz, oz + dz * REACH));
    let nearest = REACH, found = -1, second = 0, third = 0;
    for (let k = from; k <= to; k++) for (const i of slices.get(k) ?? []) {
      const a = index[i * 3]! * 3, b = index[i * 3 + 1]! * 3, c = index[i * 3 + 2]! * 3;
      const ax = at[a]!, ay = at[a + 1]!, az = at[a + 2]!;
      const ux = at[b]! - ax, uy = at[b + 1]! - ay, uz = at[b + 2]! - az;
      const vx = at[c]! - ax, vy = at[c + 1]! - ay, vz = at[c + 2]! - az;
      const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
      const size = ux * px + uy * py + uz * pz;
      if (size === 0) continue;
      const sx = ox - ax, sy = oy - ay, sz = oz - az;
      const u = (sx * px + sy * py + sz * pz) / size;
      if (u < 0 || u > 1) continue;
      const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
      const v = (dx * qx + dy * qy + dz * qz) / size;
      if (v < 0 || u + v > 1) continue;
      const distance = (vx * qx + vy * qy + vz * qz) / size;
      if (distance < 0 || distance >= nearest) continue;
      nearest = distance;
      found = i;
      second = u;
      third = v;
    }
    if (found < 0) return undefined;
    const corners: Touch['corners'] = [index[found * 3]!, index[found * 3 + 1]!, index[found * 3 + 2]!], [a, b, c] = corners.map((i) => new THREE.Vector3().fromArray(at, i * 3)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    return { point: origin.clone().addScaledVector(direction, nearest), normal: new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3()), corners, shares: [1 - second - third, second, third], distance: nearest };
  };
}

import * as THREE from 'three';

/** Where a ray meets a surface. `vertex` is one corner of the triangle it hit, whose bones move that spot. */
export interface Touch {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  vertex: number;
  distance: number;
}

/** Anything further away than this is not on the hand. */
const REACH = 0.2;

/**
 * Finds where rays meet a mesh in its resting shape, from either side. Three.js can do this too, but it takes a hundred
 * times as long on a mesh as fine as the hand, and fitting the jewellery takes hundreds of rays.
 */
export function surfaceRay(geometry: THREE.BufferGeometry): (origin: THREE.Vector3, direction: THREE.Vector3) => Touch | undefined {
  const at = geometry.getAttribute('position').array, index = geometry.getIndex()!.array;
  // How far each triangle reaches along the hand, as most rays cross only a thin slice of it.
  const count = index.length / 3, low = new Float32Array(count), high = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = at[index[i * 3]! * 3 + 2]!, b = at[index[i * 3 + 1]! * 3 + 2]!, c = at[index[i * 3 + 2]! * 3 + 2]!;
    low[i] = Math.min(a, b, c);
    high[i] = Math.max(a, b, c);
  }
  return (origin, direction) => {
    const { x: ox, y: oy, z: oz } = origin, { x: dx, y: dy, z: dz } = direction;
    const from = Math.min(oz, oz + dz * REACH), to = Math.max(oz, oz + dz * REACH);
    let nearest = REACH, found = -1;
    for (let i = 0; i < count; i++) {
      if (high[i]! < from || low[i]! > to) continue;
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
    }
    if (found < 0) return undefined;
    const corner = (k: number) => new THREE.Vector3().fromArray(at, index[found * 3 + k]! * 3);
    const normal = new THREE.Triangle(corner(0), corner(1), corner(2)).getNormal(new THREE.Vector3());
    return { point: origin.clone().addScaledVector(direction, nearest), normal, vertex: index[found * 3]!, distance: nearest };
  };
}

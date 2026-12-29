import * as THREE from 'three';
import { stepsIn, topAt } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';

// Scorch marks, cracks and waves of dust or light lie flat on what they are on. On stairs they are folded over every step
// instead, with one row of points along each edge and one along each corner, so that they lie on the stone there as well.

/** A surface near a point: the point on it, and the way it faces. */
export interface Face {
  at: THREE.Vector3;
  normal: THREE.Vector3;
}

/** Edges and corners that one sheet can be folded along. The longest flight has fewer. */
const FOLDS = 64;
const OUT = new THREE.Vector3(0, 0, 1);

/** The flight of stairs that a place is on. */
export const stairsAt = ({ x, y, z }: Vec3, solids: Solid[]): Solid | undefined =>
  solids.find((s) => s.rise && x > s.min.x && x < s.max.x && z > s.min.z && z < s.max.z && Math.abs(topAt(s, x, z) - y) < 0.05);

/** Lays a sheet, which is a square from -1 to 1, on a surface: `size` metres to each side and `height` metres above it. */
export function drape(sheet: THREE.Mesh, { at, normal }: Face, size: number, height: number, solids: Solid[]): void {
  const flat = (sheet.userData.flat ??= sheet.geometry) as THREE.BufferGeometry, flight = normal.y > 0.5 && normal.y < 0.999 && size > 0 ? stairsAt(at, solids) : undefined;
  sheet.scale.setScalar(size || 1);
  sheet.position.copy(at).addScaledVector(normal, height);
  if (!flight) {
    sheet.geometry = flat;
    sheet.quaternion.setFromUnitVectors(OUT, normal);
    return;
  }
  const folded = (sheet.userData.folded ??= pleats()) as THREE.BufferGeometry;
  sheet.geometry = folded;
  const { rise, min, max } = flight, axis = rise![1] as 'x' | 'z', up = rise![0] === '+' ? 1 : -1;
  const long = max[axis] - min[axis], high = max.y - min.y, steps = stepsIn(flight), slope = Math.hypot(long, high), cos = long / slope, sin = high / slope;
  // On the sheet, y goes up the flight and z out of it.
  const climb = new THREE.Vector3(axis === 'x' ? up * cos : 0, sin, axis === 'z' ? up * cos : 0), way = new THREE.Vector3(-climb.x * (sin / cos), cos, -climb.z * (sin / cos));
  sheet.quaternion.setFromRotationMatrix(TURN.makeBasis(climb.clone().cross(way), climb, way));
  sheet.position.copy(at).addScaledVector(way, height);
  const here = (up > 0 ? at[axis] - min[axis] : max[axis] - at[axis]) * cos + (at.y - min.y) * sin;
  // On the steps it goes no further than they do to either side.
  const other = axis === 'x' ? 'z' : 'x', across = [min[other], max[other]].map((edge) => ((edge - at[other]) * Math.sign(climb.clone().cross(way)[other])) / size).sort((a, b) => a - b);
  const wide = [-1, 1] as const, narrow = [Math.max(-1, across[0]!), Math.min(1, across[1]!)] as const;
  const place = folded.getAttribute('position') as THREE.BufferAttribute;
  let rows = 0, before: [number, number] | undefined;
  /** Goes on to a place that is so many metres along the ground, and so high. */
  const go = (far: number, tall: number, [left, right]: readonly [number, number]) => {
    const next: [number, number] = [(far * cos + tall * sin - here) / size, (tall * cos - far * sin) / size];
    const row = (y: number, z: number) => {
      if (rows >= FOLDS) return;
      place.setXYZ(rows * 2, left, y, z);
      place.setXYZ(rows * 2 + 1, right, y, z);
      rows++;
    };
    // Where it is cut off at either end of the sheet.
    if (before) for (const end of [-1, 1]) if (before[0] < end && next[0] > end) row(end, before[1] + ((next[1] - before[1]) * (end - before[0])) / (next[0] - before[0]));
    if (Math.abs(next[0]) <= 1) row(...next);
    before = next;
  };
  // From the floor before the first step to the floor behind the last one.
  go(-size * 4, 0, wide);
  go((0.5 * long) / steps, 0, wide);
  for (let k = 1; k <= steps; k++) for (const top of [k - 1, k]) go(((k - 0.5) * long) / steps, (top * high) / steps, narrow);
  go(long, high, narrow);
  go(long, high, wide);
  go(long + size * 4, high, wide);
  place.needsUpdate = true;
  folded.setDrawRange(0, Math.max(0, rows - 1) * 6);
}

const TURN = new THREE.Matrix4();

function pleats(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry(), index: number[] = [];
  for (let i = 0; i + 1 < FOLDS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FOLDS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  return geometry;
}

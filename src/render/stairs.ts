import * as THREE from 'three';
import { stepsIn } from '../sim/collision';
import type { Solid } from '../sim/room';
import { ASHLAR, RELIEF_SPAN } from './relief';

// Flights of stairs in the same cut stone as the ledges they lead to. Every step is a row of stones of its own, which starts
// and ends at a joint of the pattern, so that no stone is cut off where a step ends.

/** Rows of the pattern that are about as high as a step is deep: where each begins and how high it is, in metres. */
const ROWS = [0, 5, 6, 4].map((i) => ({ from: ASHLAR.slice(0, i).reduce((a, b) => a + b, 0), high: ASHLAR[i]! }));
/** Metres from the middle of a joint to the edge of the stone, which is where a step ends in front. */
const EDGE = 0.026;
/**
 * How long the way out of a tread is, by which the stone knows its steps (stonework.ts): their pictures lie along the flight,
 * whichever way that runs, and no water stands on them.
 */
const TREAD = { x: 0.6, z: 0.8 };

/** The steps of a flight, and the solid stone below them. The side that nobody can see, below, is left out. */
export function stairs(s: Solid): THREE.BufferGeometry {
  const axis = s.rise![1] as 'x' | 'z', other = axis === 'x' ? 'z' : 'x', up = s.rise![0] === '+' ? 1 : -1;
  const steps = stepsIn(s), long = s.max[axis] - s.min[axis], deep = long / steps, tall = (s.max.y - s.min.y) / steps;
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  /** Places are metres up the flight, across it and high. */
  const place = ([far, across, y]: number[]) => {
    const along = (up > 0 ? s.min[axis] : s.max[axis]) + up * far!;
    return axis === 'x' ? new THREE.Vector3(along, y, across) : new THREE.Vector3(across, y, along);
  };
  /** A flat side with corners in order around it, the way out of it, and where each of them is on the picture, in metres. */
  const side = (corners: number[][], out: THREE.Vector3, on: (at: THREE.Vector3) => [number, number]) => {
    const first = position.length / 3, points = corners.map(place);
    for (const at of points) {
      position.push(...at.toArray());
      normal.push(...out.toArray());
      uv.push(...on(at).map((x) => x / RELIEF_SPAN.ashlar));
    }
    const facing = new THREE.Vector3().subVectors(points[1]!, points[0]!).cross(new THREE.Vector3().subVectors(points[2]!, points[0]!)).dot(out) > 0;
    index.push(...(facing ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => first + i));
  };
  const way = (much: number, along: number, y: number) => (axis === 'x' ? new THREE.Vector3(along, y, much) : new THREE.Vector3(much, y, along));
  const [left, right] = [s.min[other], s.max[other]];
  for (let k = 1; k <= steps; k++) {
    const front = (k - 0.5) * deep, back = Math.min(long, front + deep), top = s.min.y + k * tall, low = top - tall;
    // Neighbouring steps never show the same stones.
    const row = ROWS[(k + Math.round(s.min.x + s.min.z + 60)) % ROWS.length]!, shift = (k * 1.37 + s.min.x * 0.61 + s.min.z * 0.43) % RELIEF_SPAN.ashlar;
    const edge = up > 0 ? row.from + EDGE : row.from + row.high - EDGE, reach = (row.high - EDGE) / deep, start = place([front, 0, 0])[axis];
    side([[front, left, top], [front, right, top], [back, right, top], [back, left, top]], way(0, 0, TREAD[axis]), (at) => [at[other] + shift, edge + (at[axis] - start) * reach]);
    side([[front, left, low], [front, right, low], [front, right, top], [front, left, top]], way(0, -up, 0), (at) => [at[other] + shift, row.from + row.high - EDGE - (top - at.y)]);
    for (const [across, out] of [[left, -1], [right, 1]] as const) {
      // The end of the step itself, and what carries it.
      side([[front, across, low], [back, across, low], [back, across, top], [front, across, top]], way(out, 0, 0), (at) => [at[axis] + shift, row.from + at.y - low]);
      if (k > 1) side([[front, across, s.min.y], [back, across, s.min.y], [back, across, low], [front, across, low]], way(out, 0, 0), (at) => [at[axis], at.y]);
    }
  }
  side([[long, left, s.min.y], [long, right, s.min.y], [long, right, s.max.y], [long, left, s.max.y]], way(0, up, 0), (at) => [at[other], at.y]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

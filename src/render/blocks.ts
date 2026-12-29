import * as THREE from 'three';
import type { Solid } from '../sim/room';

const AXES = ['x', 'y', 'z'] as const;
type Axis = (typeof AXES)[number];
/** The other two axes, in the order that makes them turn left as seen from outside. */
const ACROSS: Record<Axis, readonly [Axis, Axis]> = { x: ['y', 'z'], y: ['z', 'x'], z: ['x', 'y'] };

interface Patch {
  axis: Axis;
  /** Whether it looks up its axis or down it. */
  out: 1 | -1;
  /** Along the two axes of `ACROSS`. */
  from: [number, number];
  to: [number, number];
}

/**
 * Where the sides of every solid are cut into pieces. Solids that touch are cut along the same lines, so that their pieces always
 * share whole edges. A corner of one piece halfway along the edge of another would leave single pixels open between them.
 */
function cutLines(solids: Solid[]): Map<Solid, Record<Axis, number[]>> {
  const lines = new Map(solids.map((s) => [s, { x: [s.min.x, s.max.x], y: [s.min.y, s.max.y], z: [s.min.z, s.max.z] }]));
  const blocks = solids.filter((s) => !s.rise);
  // The floor runs on below everything, so it stays in one piece.
  const pairs = blocks.filter((s) => s.style !== 'floor').flatMap((s) => blocks.filter((o) => o !== s && AXES.every((k) => o.min[k] <= s.max[k] && o.max[k] >= s.min[k])).map((o) => [s, o] as const));
  for (let more = true; more; ) {
    more = false;
    for (const [s, other] of pairs) {
      for (const k of AXES) {
        const own = lines.get(s)![k], missing = lines.get(other)![k].filter((x) => x > s.min[k] && x < s.max[k] && !own.includes(x));
        own.push(...missing);
        more ||= missing.length > 0;
      }
    }
  }
  for (const own of lines.values()) for (const k of AXES) own[k].sort((a, b) => a - b);
  return lines;
}

/**
 * Builds the solids of a room as they are drawn. Rooms are put together from solids that touch, and where one covers another's
 * side there is nothing to draw. It would only show as a thin line along the joint.
 */
export function masonry(solids: Solid[]) {
  const lines = cutLines(solids);

  /** The parts of a solid's sides that can be seen. */
  function sides(s: Solid): Patch[] {
    const patches: Patch[] = [];
    for (const axis of AXES) {
      const [a, b] = ACROSS[axis], across = lines.get(s)![a], along = lines.get(s)![b];
      for (const out of [-1, 1] as const) {
        const at = (out < 0 ? s.min : s.max)[axis] + out * 1e-3;
        // Stairs leave parts of what they stand against open, so they never count.
        const covers = solids.filter((o) => o !== s && !o.rise && o.min[axis] < at && o.max[axis] > at);
        for (let i = 0; i + 1 < across.length; i++) {
          const u = (across[i]! + across[i + 1]!) / 2;
          for (let k = 0; k + 1 < along.length; k++) {
            const v = (along[k]! + along[k + 1]!) / 2;
            if (covers.some((o) => u > o.min[a] && u < o.max[a] && v > o.min[b] && v < o.max[b])) continue;
            patches.push({ axis, out, from: [across[i]!, along[k]!], to: [across[i + 1]!, along[k + 1]!] });
          }
        }
      }
    }
    return patches;
  }

  function block(s: Solid): THREE.BufferGeometry {
    const position: number[] = [], normal: number[] = [], index: number[] = [];
    for (const { axis, out, from, to } of sides(s)) {
      const [a, b] = ACROSS[axis], first = position.length / 3;
      for (const [u, v] of [[from[0], from[1]], [to[0], from[1]], [to[0], to[1]], [from[0], to[1]]] as const) {
        const at = { x: 0, y: 0, z: 0 }, way = { x: 0, y: 0, z: 0 };
        at[axis] = (out < 0 ? s.min : s.max)[axis];
        at[a] = u;
        at[b] = v;
        way[axis] = out;
        position.push(at.x, at.y, at.z);
        normal.push(way.x, way.y, way.z);
      }
      index.push(...(out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => first + i));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
    geometry.setIndex(index);
    return geometry;
  }

  return { sides, block };
}

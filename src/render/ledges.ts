import * as THREE from 'three';
import { treadAt } from '../sim/collision';
import type { Solid } from '../sim/room';

const PIECE = 0.25; // metres
const BESIDE = 0.02; // how far to each side of an edge to look

/**
 * The outer edges of a room's ledges, stairs and crates, as pairs of points. Rooms are put together from boxes that touch,
 * so the edges where two of them meet in a flat surface, or where one stands on another, are left out.
 */
export function outerEdges(shapes: THREE.BufferGeometry[], solids: Solid[]): Float32Array {
  const filled = ({ x, y, z }: THREE.Vector3) =>
    solids.some((s) => x > s.min.x && x < s.max.x && z > s.min.z && z < s.max.z && y > s.min.y && y < treadAt(s, x, z));
  const kept: number[] = [];
  const from = new THREE.Vector3(), to = new THREE.Vector3(), way = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
  const middle = new THREE.Vector3(), near = new THREE.Vector3();
  for (const shape of shapes) {
    const ends = new THREE.EdgesGeometry(shape).getAttribute('position');
    for (let i = 0; i < ends.count; i += 2) {
      from.fromBufferAttribute(ends, i);
      way.subVectors(to.fromBufferAttribute(ends, i + 1), from);
      const pieces = Math.max(1, Math.round(way.length() / PIECE));
      // Level across the edge, and square to both. An upright edge has no level side of its own, so any will do.
      if (Math.hypot(way.x, way.z) < 1e-6) side.set(1, 0, 0);
      else side.set(-way.z, 0, way.x).normalize();
      up.crossVectors(way, side).normalize();
      const outer = (piece: number) => {
        middle.copy(from).addScaledVector(way, (piece + 0.5) / pieces);
        let around = 0;
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
          if (filled(near.copy(middle).addScaledVector(side, a * BESIDE).addScaledVector(up, b * BESIDE))) around++;
        }
        // Stone in one quarter is a corner that sticks out. In two it is a flat surface, and in three a corner between walls.
        return around === 1;
      };
      for (let piece = 0; piece < pieces; piece++) {
        if (!outer(piece)) continue;
        const first = piece;
        while (piece + 1 < pieces && outer(piece + 1)) piece++;
        for (const share of [first / pieces, (piece + 1) / pieces]) kept.push(...near.copy(from).addScaledVector(way, share).toArray());
      }
    }
  }
  return new Float32Array(kept);
}

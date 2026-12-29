import * as THREE from 'three';

/** How much of a surface there is, and how much room it closes in, which only comes out right if every side faces outwards. */
export function measure(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position'), index = geometry.index!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let area = 0, volume = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(pos, index.getX(i)), b.fromBufferAttribute(pos, index.getX(i + 1)), c.fromBufferAttribute(pos, index.getX(i + 2));
    volume += a.dot(b.clone().cross(c)) / 6;
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return { area, volume };
}

/**
 * The edges around the pieces of some shapes, all of which run along an axis, and how many corners of others lie halfway along
 * them, where single pixels could stay open.
 */
export function edgesOf(shapes: THREE.BufferGeometry[]): { edges: number; pieces: number; halfway: number } {
  const corners = new Map<string, number[][]>(), edges: [number[], number[]][] = [];
  /** The axis an edge runs along, and where. */
  const line = (at: number[], axis: number) => `${axis}:${at.filter((_, k) => k !== axis).join()}`;
  let pieces = 0, halfway = 0;
  for (const geometry of shapes) {
    const pos = geometry.getAttribute('position'), index = [...geometry.index!.array], inner = new Set<string>();
    const at = Array.from({ length: pos.count }, (_, i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
    for (const corner of at) for (const axis of [0, 1, 2]) {
      const key = line(corner, axis), known = corners.get(key);
      if (known) known.push(corner);
      else corners.set(key, [corner]);
    }
    const sides = index.map((from, i) => [from, index[i % 3 === 2 ? i - 2 : i + 1]!] as const);
    // Two triangles of a piece share an edge, going opposite ways along it. The others are around the piece.
    for (const [from, to] of sides) inner.add(`${from} ${to}`);
    for (const [from, to] of sides) if (!inner.has(`${to} ${from}`)) edges.push([at[from]!, at[to]!]);
    pieces += index.length / 3;
  }
  for (const [from, to] of edges) {
    const along = [0, 1, 2].filter((k) => from[k] !== to[k]), axis = along[0]!, low = Math.min(from[axis]!, to[axis]!), high = Math.max(from[axis]!, to[axis]!);
    if (along.length !== 1) throw new Error('an edge around a piece runs askew');
    halfway += corners.get(line(from, axis))!.filter((c) => c[axis]! > low && c[axis]! < high).length;
  }
  return { edges: edges.length, pieces, halfway };
}

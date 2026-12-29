import * as THREE from 'three';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';

const AXES = ['x', 'y', 'z'] as const;
type Axis = (typeof AXES)[number];
/** The other two axes, in the order that makes them turn left as seen from outside. */
const ACROSS: Record<Axis, readonly [Axis, Axis]> = { x: ['y', 'z'], y: ['z', 'x'], z: ['x', 'y'] };

type Point = [number, number];

interface Patch {
  axis: Axis;
  /** Whether it looks up its axis or down it. */
  out: 1 | -1;
  /** Along the two axes of `ACROSS`. */
  from: Point;
  to: Point;
}

/** The parts of a solid's sides that can be seen, in as few pieces as possible. */
function openSides(s: Solid, solids: Solid[]): Patch[] {
  const patches: Patch[] = [];
  for (const axis of AXES) {
    const [a, b] = ACROSS[axis];
    for (const out of [-1, 1] as const) {
      const at = (out < 0 ? s.min : s.max)[axis] + out * 1e-3;
      // Stairs leave parts of what they stand against open, so they never count. The floor runs on below everything in one piece.
      const covers = s.style === 'floor' ? [] : solids.filter((o) => o !== s && !o.rise && o.min[axis] < at && o.max[axis] > at);
      const lines = (k: Axis) => [...new Set([s.min[k], s.max[k], ...covers.flatMap((o) => [o.min[k], o.max[k]])])].filter((x) => x >= s.min[k] && x <= s.max[k]).sort((x, y) => x - y);
      const across = lines(a), along = lines(b), wide = across.length - 1, high = along.length - 1;
      const open = Array.from({ length: wide * high }, (_, n) => {
        const i = n % wide, k = Math.floor(n / wide), u = (across[i]! + across[i + 1]!) / 2, v = (along[k]! + along[k + 1]!) / 2;
        return !covers.some((o) => u > o.min[a] && u < o.max[a] && v > o.min[b] && v < o.max[b]);
      });
      // Each piece goes as far across as it can, and then as far along.
      for (let k = 0; k < high; k++) {
        for (let i = 0; i < wide; i++) {
          if (!open[k * wide + i]) continue;
          let right = i, top = k;
          while (right + 1 < wide && open[k * wide + right + 1]) right++;
          const row = (n: number) => open.slice(n * wide + i, n * wide + right + 1);
          while (top + 1 < high && row(top + 1).every((free) => free)) top++;
          for (let n = k; n <= top; n++) open.fill(false, n * wide + i, n * wide + right + 1);
          patches.push({ axis, out, from: [across[i]!, along[k]!], to: [across[right + 1]!, along[top + 1]!] });
        }
      }
    }
  }
  return patches;
}

const spread = ([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point) => (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);

/** Cuts a shape without dents into triangles, going left round it. Some of its points may lie along a straight side. */
export function triangles(points: Point[]): number[] {
  const left = points.map((_, i) => i), index: number[] = [];
  let whole = 0;
  for (let i = 1; i + 1 < points.length; i++) whole += spread(points[0]!, points[i]!, points[i + 1]!);
  while (left.length > 3) {
    let best = 0, most = 0, taken = 0;
    for (let i = 0; i < left.length; i++) {
      const [a, b, c] = [left.at(i - 1)!, left[i]!, left[(i + 1) % left.length]!].map((k) => points[k]!) as [Point, Point, Point], room = spread(a, b, c);
      // The closer to a square cut in half, the better. What is left must never be just a line.
      const good = room / ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (b[0] - c[0]) ** 2 + (b[1] - c[1]) ** 2 + (c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2);
      if (good > most && whole - room > whole * 1e-6) (best = i), (most = good), (taken = room);
    }
    index.push(left.at(best - 1)!, left[best]!, left[(best + 1) % left.length]!);
    left.splice(best, 1);
    whole -= taken;
  }
  index.push(...left);
  return index;
}

/**
 * Builds the solids of a room as they are drawn. Rooms are put together from solids that touch, and where one covers another's
 * side there is nothing to draw. It would only show as a thin line along the joint.
 */
export function masonry(solids: Solid[]) {
  const patches = new Map(solids.map((s) => [s, openSides(s, solids)]));

  /** A corner of a piece, or any other point of it, in the room. */
  const place = (s: Solid, { axis, out }: Patch, [u, v]: Point): Vec3 => {
    const at = { x: 0, y: 0, z: 0 }, [a, b] = ACROSS[axis];
    at[axis] = (out < 0 ? s.min : s.max)[axis];
    at[a] = u;
    at[b] = v;
    return at;
  };
  const line = (at: Vec3, axis: Axis) => `${axis} ${AXES.filter((k) => k !== axis).map((k) => at[k]).join(' ')}`;
  const around = ({ from, to }: Patch): Point[] => [from, [to[0], from[1]], to, [from[0], to[1]]];

  /**
   * Every corner of every piece, by the lines it lies on. Where one lies halfway along the edge of another piece, that edge has to
   * have a corner there as well, or single pixels would stay open between the two.
   */
  const corners = new Map<string, Set<number>>();
  for (const [s, sides] of patches) {
    for (const patch of sides) for (const point of around(patch)) {
      const at = place(s, patch, point);
      for (const axis of ACROSS[patch.axis]) {
        const key = line(at, axis), known = corners.get(key);
        if (known) known.add(at[axis]);
        else corners.set(key, new Set([at[axis]]));
      }
    }
  }

  /** Goes round a piece, with the corners of others along its edges. */
  function outline(s: Solid, patch: Patch): Point[] {
    const points = around(patch);
    return points.flatMap((point, i) => {
      const k = i % 2 ? 1 : 0, axis = ACROSS[patch.axis][k], end = points[(i + 1) % 4]!, low = Math.min(point[k], end[k]), high = Math.max(point[k], end[k]);
      const between = s.style === 'floor' ? [] : [...corners.get(line(place(s, patch, point), axis))!].filter((x) => x > low && x < high).sort((x, y) => (end[k] > point[k] ? x - y : y - x));
      return [point, ...between.map((x): Point => (k ? [point[0], x] : [x, point[1]]))];
    });
  }

  function block(s: Solid): THREE.BufferGeometry {
    const position: number[] = [], normal: number[] = [], index: number[] = [];
    for (const patch of patches.get(s)!) {
      const first = position.length / 3, points = outline(s, patch), pieces = triangles(points).map((i) => first + i);
      for (const point of points) {
        const at = place(s, patch, point);
        position.push(at.x, at.y, at.z);
        normal.push(...AXES.map((k) => (k === patch.axis ? patch.out : 0)));
      }
      index.push(...(patch.out > 0 ? pieces : pieces.reverse()));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
    geometry.setIndex(index);
    return geometry;
  }

  return { sides: (s: Solid) => patches.get(s)!, block };
}

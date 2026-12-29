import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARENAS, type Solid } from '../src/sim/room';
import { masonry, triangles } from '../src/render/blocks';
import { coreOf, stoneShades } from '../src/render/stoneShades';
import { scatter } from '../src/render/scatter';

const box = (min: [number, number, number], max: [number, number, number], more: Partial<Solid> = {}): Solid => ({
  min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] }, style: 'wall', ...more,
});

/** How much of a surface there is, and how much room it closes in, which only comes out right if every side faces outwards. */
function measure(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position'), index = geometry.index!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let area = 0, volume = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(pos, index.getX(i)), b.fromBufferAttribute(pos, index.getX(i + 1)), c.fromBufferAttribute(pos, index.getX(i + 2));
    volume += a.dot(b.clone().cross(c)) / 6;
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return { area, volume };
}

describe('the sides of a solid that are drawn', () => {
  it('are all six when it stands alone', () => {
    const s = box([1, 0, 2], [3, 5, 6]), { sides, block } = masonry([s]);
    expect(sides(s)).toHaveLength(6);
    const { area, volume } = measure(block(s));
    expect(area).toBeCloseTo(2 * (2 * 5 + 2 * 4 + 5 * 4), 5);
    expect(volume).toBeCloseTo(2 * 5 * 4, 5);
  });

  it('leave out what a neighbour covers, and keep the rest', () => {
    // A wall with a slit beside it: a sill below, a lintel above and nothing in between.
    const wall = box([0, 0, 0], [1, 10, 3]), sill = box([0, 0, 3], [1, 0.9, 5]), lintel = box([0, 2.1, 3], [1, 10, 5]);
    const { sides } = masonry([wall, sill, lintel]);
    const beside = sides(wall).filter((p) => p.axis === 'z' && p.out === 1);
    expect(beside).toEqual([{ axis: 'z', out: 1, from: [0, 0.9], to: [1, 2.1] }]);
    expect(sides(sill).filter((p) => p.axis === 'z').map((p) => p.out)).toEqual([1]);
  });

  it('keep everything behind stairs, which leave parts of it open', () => {
    const wall = box([0, 0, 0], [4, 3, 1]), flight = box([0, 0, 1], [4, 3, 6], { rise: '-z', style: 'platform' });
    expect(masonry([wall, flight]).sides(wall)).toHaveLength(6);
  });

  it.each(Object.entries(ARENAS))('are exactly the open ones in the %s', (_, { solids }) => {
    const random = scatter(5), covered = (s: Solid, at: Record<'x' | 'y' | 'z', number>) =>
      solids.some((o) => o !== s && !o.rise && (['x', 'y', 'z'] as const).every((k) => at[k] > o.min[k] && at[k] < o.max[k]));
    const { sides } = masonry(solids);
    let checked = 0;
    for (const s of solids.filter((s) => !s.rise && s.style !== 'floor')) {
      const patches = sides(s);
      for (let i = 0; i < 60; i++) {
        const axis = (['x', 'y', 'z'] as const)[i % 3]!, out = i % 2 ? 1 : -1;
        const at = { x: 0, y: 0, z: 0 };
        for (const k of ['x', 'y', 'z'] as const) at[k] = s.min[k] + (s.max[k] - s.min[k]) * random();
        at[axis] = (out < 0 ? s.min : s.max)[axis] + out * 1e-3;
        const [a, b] = ({ x: ['y', 'z'], y: ['z', 'x'], z: ['x', 'y'] } as const)[axis];
        const drawn = patches.filter((p) => p.axis === axis && p.out === out && at[a] >= p.from[0] && at[a] <= p.to[0] && at[b] >= p.from[1] && at[b] <= p.to[1]);
        expect(drawn.length).toBe(covered(s, at) ? 0 : 1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1500);
  });

  it.each(Object.entries(ARENAS))('leave no corner halfway along another edge in the %s, so that no pixel stays open', (_, { solids }) => {
    const { block } = masonry(solids), corners = new Map<string, number[][]>(), edges: [number[], number[]][] = [];
    /** The axis an edge runs along, and where. All that lie around a piece run along one. */
    const line = (at: number[], axis: number) => `${axis}:${at.filter((_, k) => k !== axis).join()}`;
    let pieces = 0;
    for (const s of solids.filter((s) => !s.rise && s.style !== 'floor')) {
      const geometry = block(s), pos = geometry.getAttribute('position'), index = [...geometry.index!.array], inner = new Set<string>();
      const at = Array.from({ length: pos.count }, (_, i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
      for (const corner of at) for (const axis of [0, 1, 2]) corners.set(line(corner, axis), [...(corners.get(line(corner, axis)) ?? []), corner]);
      const sides = index.map((from, i) => [from, index[i % 3 === 2 ? i - 2 : i + 1]!] as const);
      // Two triangles of a piece share an edge, going opposite ways along it. The others are around the piece.
      for (const [from, to] of sides) inner.add(`${from} ${to}`);
      for (const [from, to] of sides) if (!inner.has(`${to} ${from}`)) edges.push([at[from]!, at[to]!]);
      pieces += index.length / 3;
    }
    expect(edges.length).toBeGreaterThan(300);
    // Every triangle costs, so there should not be many more than the stone needs.
    expect(pieces).toBeLessThan(1600);
    for (const [from, to] of edges) {
      expect([0, 1, 2].filter((k) => from[k] !== to[k])).toHaveLength(1);
      const axis = [0, 1, 2].find((k) => from[k] !== to[k])!, low = Math.min(from[axis]!, to[axis]!), high = Math.max(from[axis]!, to[axis]!);
      expect(corners.get(line(from, axis))!.filter((c) => c[axis]! > low && c[axis]! < high)).toHaveLength(0);
    }
  });

  it('are cut into triangles that leave nothing out, wherever there are more corners along an edge', () => {
    const random = scatter(9), across = (n: number) => Array.from({ length: n }, () => random()).sort((a, b) => a - b);
    for (let i = 0; i < 200; i++) {
      const [w, h] = [random() * 20 + 0.1, random() * 9 + 0.1], some = () => across(Math.floor(random() * 5));
      const points: [number, number][] = [[0, 0], ...some().map((x): [number, number] => [x * w, 0]), [w, 0], ...some().map((y): [number, number] => [w, y * h]), [w, h], ...some().map((x): [number, number] => [w - x * w, h]), [0, h], ...some().map((y): [number, number] => [0, h - y * h])];
      const index = triangles(points), rooms: number[] = [];
      for (let k = 0; k < index.length; k += 3) {
        const [a, b, c] = [points[index[k]!]!, points[index[k + 1]!]!, points[index[k + 2]!]!];
        rooms.push(((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2);
      }
      expect(rooms).toHaveLength(points.length - 2);
      // None is turned over or just a line.
      expect(Math.min(...rooms)).toBeGreaterThan(0);
      expect(rooms.reduce((sum, x) => sum + x, 0)).toBeCloseTo(w * h, 6);
      expect(new Set(index).size).toBe(points.length);
    }
  });
});

describe('what throws the shadows of stone', () => {
  it('has a core below every open side, that runs on where others stand against it', () => {
    const wall = box([0, 0, 0], [1, 10, 3]), next = box([0, 0, 3], [1, 10, 6]), ground = box([-9, -1, -9], [9, 0, 9], { style: 'floor' });
    const core = coreOf(wall, [wall, next, ground]);
    const span = (k: 'x' | 'y' | 'z') => [Math.min(...core.map((c) => c[k])), Math.max(...core.map((c) => c[k]))].map((x) => Math.round(x * 100) / 100);
    expect(span('x')).toEqual([0.15, 0.85]);
    expect(span('y')).toEqual([-0.15, 9.85]);
    expect(span('z')).toEqual([0.15, 3.15]);
  });

  it('keeps the core of a flight below its steps', () => {
    const flight = box([0, 0, 0], [3, 3.2, 8], { rise: '+z', style: 'platform' }), ground = box([-9, -1, -9], [9, 0, 9], { style: 'floor' });
    for (const { y, z } of coreOf(flight, [flight, ground])) expect(y).toBeLessThan(Math.max(0, (z / 8) * 3.2 - 0.2));
  });

  it.each(Object.entries(ARENAS))('is closed all round and faces outwards in the %s', (_, { solids }) => {
    const mesh = stoneShades(solids);
    const { volume } = measure(mesh.geometry);
    const stone = solids.filter((s) => s.style !== 'floor').reduce((sum, s) => sum + (s.max.x - s.min.x) * (s.max.y - s.min.y) * (s.max.z - s.min.z) * (s.rise ? 0.5 : 1), 0);
    // Every solid counts about twice: once as it is, and once as its core.
    expect(volume / stone).toBeGreaterThan(1.6);
    expect(volume / stone).toBeLessThan(2.1);
  });
});

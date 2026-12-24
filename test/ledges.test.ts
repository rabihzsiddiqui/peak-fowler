import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { outerEdges } from '../src/render/ledges';
import type { Solid } from '../src/sim/room';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid =>
  ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, style: 'platform' });
const shape = ({ min, max }: Solid) =>
  new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z).translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
/** Every line drawn, as "x,y,z x,y,z". */
const lines = (raised: Solid[], others: Solid[] = []) => {
  const at = outerEdges(raised.map(shape), [...raised, ...others]);
  return Array.from({ length: at.length / 6 }, (_, i) => [at.slice(i * 6, i * 6 + 3), at.slice(i * 6 + 3, i * 6 + 6)]);
};
const floor = box(-9, -1, -9, 9, 0, 9);

describe('edges of ledges', () => {
  it('outlines a crate, except where it stands on the floor', () => {
    const drawn = lines([box(0, 0, 0, 2, 1, 2)], [floor]);
    expect(drawn).toHaveLength(8);
    expect(drawn.every(([a, b]) => a![1] === 1 || b![1] === 1)).toBe(true);
  });

  it('draws nothing where two boxes meet in one surface', () => {
    const drawn = lines([box(0, 0, 0, 2, 1, 2), box(2, 0, 0, 4, 1, 2)], [floor]);
    expect(drawn.some(([a, b]) => a![0] === 2 && b![0] === 2)).toBe(false);
  });

  it('keeps the part of an edge that is not covered', () => {
    const drawn = lines([box(0, 0, 0, 4, 1, 2), box(0, 0, 2, 2, 1, 4)], [floor]);
    const along = drawn.filter(([a, b]) => a![2] === 2 && b![2] === 2 && a![1] === 1 && b![1] === 1);
    expect(along.map(([a, b]) => [a![0], b![0]].sort())).toEqual([[2, 4]]);
  });
});

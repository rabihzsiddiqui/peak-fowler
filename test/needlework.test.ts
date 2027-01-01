import { describe, expect, it } from 'vitest';
import { curve, cut, type Point, ribbon, within } from '../src/render/needlework';

const area = (p: readonly Point[]) => p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y, 0) / 2;
/** A panel with a curved side, a point and a notch. */
const PANEL: Point[] = [...curve([[0.1, 0.9], [0.7, 0.95], [1.3, 0.9]], 0.02), [1.2, 0.5], [0.8, 0.7], [0.55, 0.31], ...curve([[0.2, 0.45], [0.05, 0.6], [0.1, 0.9]], 0.02).slice(0, -1)];

describe('cutting cloth', () => {
  const { points, triangles } = cut(PANEL, [0.06, 0.03]);

  it('covers the whole panel once, with every triangle facing the same way', () => {
    let sum = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const size = area([0, 1, 2].map((k) => points[triangles[i + k]!]!));
      expect(size).toBeLessThan(1e-6);
      sum -= size;
    }
    expect(sum).toBeCloseTo(Math.abs(area(PANEL)), 4);
  });

  it('leaves no cracks, so only the outline has open edges', () => {
    const edges = new Map<string, number>();
    for (let i = 0; i < triangles.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const name = [triangles[i + k]!, triangles[i + ((k + 1) % 3)]!].sort((a, b) => a - b).join();
        edges.set(name, (edges.get(name) ?? 0) + 1);
      }
    }
    const open = [...edges].filter(([, count]) => count === 1).map(([name]) => name.split(',').map((i) => points[+i]!));
    const length = (line: readonly Point[]) => line.reduce((sum, [x, y], i) => sum + Math.hypot(line[(i + 1) % line.length]![0] - x, line[(i + 1) % line.length]![1] - y), 0);
    expect(open.reduce((sum, edge) => sum + length(edge) / 2, 0)).toBeCloseTo(length(PANEL), 3);
  });
});

describe('what lies under other cloth', () => {
  const SQUARE: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]];

  it('is measured from the edge that covers it', () => {
    expect(within(SQUARE, [0.5, 0.7])).toBeCloseTo(0.3);
    expect(within([...SQUARE].reverse(), [0.5, 0.7])).toBeCloseTo(0.3);
    expect(within(SQUARE, [1.5, 0.5])).toBeCloseTo(-0.5);
    expect(within(SQUARE, [2, 2])).toBeCloseTo(-Math.SQRT2);
    // Across it is an angle, which is less far on a narrow waist.
    expect(within(SQUARE, [0.5, 0.7], 0.2)).toBeCloseTo(0.1);
  });

  it('counts a notch as outside', () => {
    expect(within(PANEL, [0.6, 0.8])).toBeGreaterThan(0.05);
    expect(within(PANEL, [0.8, 0.5])).toBeLessThan(0);
  });
});

describe('trims', () => {
  it('keep their width all along a line and round its corners', () => {
    for (const { left, right } of ribbon([[0, 0], [0.5, 0], [0.5, 0.5]], { width: 0.02, height: 0.004 })) {
      for (const [x, y, lift] of [...left, ...right]) {
        expect(Math.min(Math.abs(y), Math.abs(x - 0.5))).toBeLessThan(0.0101);
        expect(lift).toBeLessThanOrEqual(0.0041);
      }
    }
  });
});

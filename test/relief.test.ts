import { describe, expect, it } from 'vitest';
import { relief, type ReliefKind } from '../src/render/relief';

const SIZE = 256;

describe('surface relief', () => {
  it.each<ReliefKind>(['ashlar', 'flagstones', 'planks'])('%s joins up at its edges', (kind) => {
    const { colour, detail } = relief(kind, SIZE);
    // Opposite edges may differ no more than neighbours inside the picture do.
    const step = (pixels: Uint8Array, a: (i: number) => number, b: (i: number) => number) => {
      let sum = 0;
      for (let i = 0; i < SIZE; i++) sum += Math.abs(pixels[a(i) * 4]! - pixels[b(i) * 4]!);
      return sum / SIZE;
    };
    for (const pixels of [colour, detail]) {
      let inside = 0;
      for (let k = 1; k < SIZE; k++) {
        inside = Math.max(inside, step(pixels, (i) => i * SIZE + k, (i) => i * SIZE + k - 1), step(pixels, (i) => k * SIZE + i, (i) => (k - 1) * SIZE + i));
      }
      expect(step(pixels, (i) => i * SIZE, (i) => i * SIZE + SIZE - 1)).toBeLessThanOrEqual(inside);
      expect(step(pixels, (i) => i, (i) => (SIZE - 1) * SIZE + i)).toBeLessThanOrEqual(inside);
    }
  });

  it('has metal only in the iron on the planks', () => {
    const metal = (kind: ReliefKind) => relief(kind, SIZE).detail.filter((_, i) => i % 4 === 2 && _ > 200).length / SIZE ** 2;
    expect(metal('ashlar')).toBe(0);
    expect(metal('flagstones')).toBe(0);
    expect(metal('planks')).toBeGreaterThan(0.08);
    expect(metal('planks')).toBeLessThan(0.35);
  });
});

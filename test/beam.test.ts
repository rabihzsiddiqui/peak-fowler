import { describe, expect, it } from 'vitest';
import { flown } from '../src/render/beam';

describe("Ray's beam", () => {
  it('touches the finger as it is cast and is off it at once', () => {
    expect(flown(0, 20)).toBe(0);
    expect(flown(0.05, 20)).toBeGreaterThan(0.2);
  });

  it('runs out to its mark, near or far, without turning back', () => {
    for (const long of [0.5, 6, 90]) {
      for (let t = 0; t < 0.3; t += 1 / 120) expect(flown(t + 1 / 120, long)).toBeGreaterThanOrEqual(flown(t, long));
      expect(flown(0.22, long)).toBe(long);
    }
  });
});

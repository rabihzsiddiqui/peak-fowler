import { describe, expect, it } from 'vitest';
import { nextGust } from '../src/render/wind';

describe('the wind of a dash', () => {
  const after = (seconds: number, from: number, speed: number | null) => {
    let gust = from;
    for (let t = 0; t < seconds; t += 1 / 60) gust = nextGust(gust, speed, 1 / 60);
    return gust;
  };

  it('picks up fast, and dies down when a dash runs out', () => {
    expect(after(0.15, 0, 1)).toBeGreaterThan(0.9);
    expect(after(1 / 60, 1, null)).toBeGreaterThan(0.5);
    expect(after(0.25, 1, null)).toBeLessThan(0.02);
  });

  it('is gone at once when something stops him', () => {
    expect(nextGust(1, 0, 1 / 60)).toBe(0);
    expect(nextGust(1, 0.4, 1 / 60)).toBeGreaterThan(0.4);
  });
});

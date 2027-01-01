import { describe, expect, it } from 'vitest';
import { burst, pain, RECOILED, recoilOf } from '../src/render/recoil';
import { SPELLS } from '../src/sim/arsenal';

describe("Ray's recoil", () => {
  it('throws the hand back and opens it at once', () => {
    expect(recoilOf(0.1).back).toBeGreaterThan(0.05);
    for (const finger of [0, 1, 2, 3, 4]) expect(burst(0.12, finger)).toBeGreaterThan(0.95);
  });

  it('is over before the next shot', () => {
    expect(RECOILED).toBeLessThan(SPELLS.ray.interval);
    for (const t of [RECOILED, 5, Infinity]) {
      expect(Object.values(recoilOf(t)).every((v) => v === 0)).toBe(true);
      expect([burst(t, 1), pain(t, 1)]).toEqual([0, 0]);
    }
  });

  it('closes the little finger first and the pointing one last', () => {
    for (const t of [0.4, 0.5, 0.6]) expect(burst(t, 4)).toBeLessThan(burst(t, 1));
  });

  it('never jumps', () => {
    const at = (t: number) => [...Object.values(recoilOf(t)), ...[0, 1, 2, 3, 4].map((i) => burst(t, i))];
    for (let t = 0; t < 1.2; t += 1 / 240) {
      const before = at(t), after = at(t + 1 / 240);
      expect(Math.max(...after.map((v, i) => Math.abs(v - before[i]!)))).toBeLessThan(0.08);
    }
  });
});

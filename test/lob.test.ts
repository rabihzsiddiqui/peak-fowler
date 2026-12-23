import { describe, expect, it } from 'vitest';
import { LOB, lobHeld, lobSwing } from '../src/render/lob';

const FRAME = 1 / 60;

describe("Ember's throw", () => {
  it('draws back, swings through and comes to rest', () => {
    const swings = Array.from({ length: 60 }, (_, i) => lobSwing(i * FRAME, 0));
    expect(Math.min(...swings)).toBeLessThan(-0.75);
    expect(Math.max(...swings)).toBeGreaterThan(0.95);
    expect(lobSwing(LOB.back, 0)).toBeCloseTo(0);
  });

  it('never jumps, and is fastest around the moment it lets go', () => {
    const step = 0.001, speeds: [number, number][] = [];
    for (let t = 0.045; t < LOB.back; t += step) speeds.push([t, (lobSwing(t + step, 0) - lobSwing(t, 0)) / step]);
    const [when] = speeds.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(Math.abs(when - LOB.release)).toBeLessThan(0.005);
    for (let i = 1; i < speeds.length; i++) expect(Math.abs(speeds[i]![1] - speeds[i - 1]![1])).toBeLessThan(1.2);
  });

  it('starts from wherever a charge has drawn the hand', () => {
    expect(lobSwing(0, -0.7)).toBeCloseTo(-0.7);
  });

  it('empties the hand as it lets go, and has a new flame ready before the next throw', () => {
    expect(lobHeld(LOB.release - 0.001)).toBe(1);
    expect(lobHeld(LOB.release + 0.001)).toBe(0);
    expect(lobHeld(0.7)).toBe(1);
  });
});

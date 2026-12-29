import { describe, expect, it } from 'vitest';
import { SPELLS } from '../src/sim/arsenal';
import { kindle, LOB, lobDrawn, lobHand, lobKindled } from '../src/render/lob';

const path = Array.from({ length: 121 }, (_, i) => ({ t: (i / 120) * LOB.back, ...lobHand((i / 120) * LOB.back) }));

describe("Ember's throw", () => {
  it('goes round in one circle, over the top on the way out and underneath on the way back', () => {
    const far = path.reduce((a, b) => (b.ahead > a.ahead ? b : a));
    expect(Math.max(...path.filter((p) => p.t < far.t).map((p) => p.up))).toBeGreaterThan(0.05);
    expect(Math.min(...path.filter((p) => p.t > far.t).map((p) => p.up))).toBeLessThan(-0.04);
    // Always turning the same way about the middle of the circle.
    const angles = path.slice(4, -8).map((p) => Math.atan2(p.up, p.ahead - 0.08));
    for (let i = 1; i < angles.length; i++) {
      const turned = Math.atan2(Math.sin(angles[i]! - angles[i - 1]!), Math.cos(angles[i]! - angles[i - 1]!));
      expect(turned).toBeLessThan(0.01);
    }
  });

  it('lets go going forwards, in the middle of the flick', () => {
    const step = 0.005, before = lobHand(LOB.release - step), after = lobHand(LOB.release + step);
    expect(after.ahead - before.ahead).toBeGreaterThan(0);
    expect(after.wrist - before.wrist).toBeGreaterThan(0.05);
  });

  it('starts and ends at rest, and has lost the draw of a charge before letting go', () => {
    for (const t of [0, LOB.back, 9]) expect(Object.values(lobHand(t)).every((v) => v === 0)).toBe(true);
    expect(lobDrawn(0)).toBe(1);
    expect(lobDrawn(LOB.release)).toBe(0);
  });

  it('grows a new flame out of gathered sparks, in time for the next throw', () => {
    expect(kindle(lobKindled(LOB.release)).flame).toBe(0);
    const gathering = kindle(0.1);
    expect(gathering.gather).toBeGreaterThan(0.3);
    expect(gathering.flame).toBe(0);
    expect(kindle(lobKindled(SPELLS.ember.interval)).flame).toBeGreaterThan(0.97);
    expect(kindle(Infinity)).toEqual({ gather: 1, flare: 0, flame: 1 });
  });

  it('has the flame of Tusk sputter: it shoots up, all but goes out, and catches again', () => {
    const at = (t: number) => kindle(t, true).flame, all = Array.from({ length: 80 }, (_, i) => at(i / 100));
    expect(at(0.1)).toBe(0);
    expect(at(0.255)).toBeGreaterThan(1.2);
    expect(at(0.325)).toBeLessThan(0.4);
    expect(at(lobKindled(SPELLS.ember.interval))).toBeGreaterThan(0.97);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
    expect(at(Infinity)).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { bodyIdle, handIdle, Idle } from '../src/render/idle';
import type { HunterId, SpellId } from '../src/sim/arsenal';

const DT = 1 / 60;
const HUNTERS: HunterId[] = ['kestrel', 'tusk'];
const SPELLS: SpellId[] = ['bolt', 'ember', 'ray'];

const rest = (idle: Idle, spell: SpellId, seconds: number, each: (t: number) => void = () => {}) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    idle.update(spell, false, 1, DT);
    each(i * DT);
  }
};

/** Every number in there, however deep. */
const numbers = (value: unknown): number[] => (typeof value === 'number' ? [value] : Object.values(value as object).flatMap(numbers));

describe('idle movement', () => {
  it('plays with the spell only after a while of rest', () => {
    const idle = new Idle('kestrel', 3.5, 8);
    rest(idle, 'bolt', 3.3);
    expect(idle.shown).toBe(0);
    rest(idle, 'bolt', 0.4);
    expect(idle.shown).toBe(1);
  });

  it('stops within a moment when they do anything, and waits again', () => {
    const idle = new Idle('tusk', 3.5, 8);
    rest(idle, 'ray', 4.5);
    expect(idle.shown).toBe(1);
    for (let i = 0; i < 12; i++) idle.update('ray', true, 0, DT);
    expect(idle.shown).toBeLessThan(0.05);
    rest(idle, 'ray', 3.3);
    expect(idle.shown).toBeLessThan(0.05);
  });

  it.each(HUNTERS.flatMap((hunter) => SPELLS.map((spell) => [hunter, spell] as const)))('never jumps: %s with %s', (hunter, spell) => {
    const idle = new Idle(hunter, 1, 1);
    let before: number[] | undefined;
    let widest = 0;
    rest(idle, spell, 12, (t) => {
      const now = [...numbers(handIdle(idle, hunter, spell, t)), ...numbers(bodyIdle(idle, hunter, t, 1))];
      expect(now.every(Number.isFinite)).toBe(true);
      if (before) widest = Math.max(widest, ...now.map((value, i) => Math.abs(value - before![i]!)));
      before = now;
    });
    expect(widest).toBeLessThan(0.2);
  });
});

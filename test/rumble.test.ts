import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChargeFeel, Rumble } from '../src/input/rumble';
import { createGame, IDLE, stepGame } from '../src/sim/game';
import { testRoom } from '../src/sim/room';

/** The average shaking in each fifth of a second while a spell is held. */
function held(hunter: 'kestrel' | 'tusk', spell: 'bolt' | 'ember', seconds: number) {
  const game = createGame({ ...testRoom, targets: [] }, [{ name: 'You', hunter }], true);
  const me = game.players[0]!, feel = new ChargeFeel(), parts: { strong: number; weak: number }[] = [];
  me.spell = spell;
  for (let i = 0; i < seconds * 60; i++) {
    stepGame(game, [{ ...IDLE, charge: true }]);
    const now = feel.feel(me), part = (parts[Math.floor(i / 12)] ??= { strong: 0, weak: 0 });
    part.strong += (now?.strong ?? 0) / 12;
    part.weak += (now?.weak ?? 0) / 12;
  }
  return { parts, me, feel };
}

describe('the feel of a charge', () => {
  it('grows until the spell is ready, then calms down but stays', () => {
    for (const [hunter, spell, full] of [['kestrel', 'bolt', 1.3], ['tusk', 'ember', 1], ['tusk', 'bolt', 0.9]] as const) {
      const { parts } = held(hunter, spell, 2.4), sum = parts.map((p) => p.strong + p.weak);
      const last = Math.floor(full * 5) - 1;
      expect(sum[last]!, `${hunter} ${spell}`).toBeGreaterThan(sum[1]! * 2);
      // One whole throb, as it goes up and down slowly.
      const after = sum.slice(-3).reduce((a, b) => a + b) / 3;
      expect(after).toBeLessThan(sum[last]!);
      expect(after).toBeGreaterThan(0.1);
    }
  });

  it('is heavier for Ember than for Bolt', () => {
    const bolt = held('tusk', 'bolt', 0.8).parts[3]!, ember = held('tusk', 'ember', 0.8).parts[3]!;
    expect(ember.strong).toBeGreaterThan(ember.weak);
    expect(bolt.weak).toBeGreaterThan(bolt.strong);
  });

  it('leaves quick taps and spells that are not charged alone', () => {
    expect(held('kestrel', 'bolt', 0.1).parts[0]).toEqual({ strong: 0, weak: 0 });
    const { me, feel } = held('kestrel', 'bolt', 0.8);
    me.charge = 0;
    expect(feel.feel(me)).toBeUndefined();
  });
});

describe('a controller that shakes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('puts a blow above the charge, goes on with the charge after it, and stops with it', () => {
    let now = 1000;
    const felt: number[] = [], reset = vi.fn(async () => {});
    vi.stubGlobal('performance', { now: () => now });
    vi.stubGlobal('navigator', { getGamepads: () => [{ vibrationActuator: { playEffect: async (_: string, e: { strongMagnitude: number }) => felt.push(e.strongMagnitude), reset } }] });
    const rumble = new Rumble(), charge = { strong: 0.2, weak: 0.2 };
    rumble.hold(charge);
    rumble.play({ strong: 0.9, weak: 0.5, time: 0.2 });
    now += 100;
    rumble.hold(charge);
    expect(felt).toEqual([0.2, 0.9]);
    now += 101;
    rumble.hold(charge);
    expect(felt).toEqual([0.2, 0.9, 0.2]);
    now += 60;
    rumble.hold(undefined);
    rumble.hold(undefined);
    expect(reset).toHaveBeenCalledTimes(1);
  });
});

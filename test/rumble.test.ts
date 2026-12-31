import { afterEach, describe, expect, it, vi } from 'vitest';
import bolt from '../src/assets/sounds/bolt-charge.wav?inline';
import ember from '../src/assets/sounds/ember-charge.wav?inline';
import gold from '../src/assets/sounds/gold-charge.wav?inline';
import { Pulse } from '../src/buildups';
import { ChargeFeel, Rumble, shakeOf, type Hum } from '../src/input/rumble';
import { createGame, IDLE, stepGame } from '../src/sim/game';
import { testRoom } from '../src/sim/room';

/** The game's own recording, as the browser would unpack it. */
function recording(address: string): Pulse {
  const text = atob(address.slice(address.indexOf(',') + 1)), from = text.indexOf('data') + 8;
  const file = new DataView(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer);
  return new Pulse(Float32Array.from({ length: (text.length - from) >> 1 }, (_, i) => file.getInt16(from + i * 2, true) / 32768), file.getUint32(24, true));
}
const PULSES: Record<string, Pulse> = { 'bolt-charge': recording(bolt), 'gold-charge': recording(gold), 'ember-charge': recording(ember) };
const HUM = { playedFor: () => undefined, pulseOf: (name: string) => PULSES[name] };

/** What is felt in each tick while a spell is held, and what letting go feels like. */
function held(hunter: 'kestrel' | 'tusk', spell: 'bolt' | 'ember', seconds: number, hum: Hum = HUM) {
  const game = createGame({ ...testRoom, targets: [] }, [{ name: 'You', hunter }], true);
  const me = game.players[0]!, feel = new ChargeFeel(hum), felt: { strong: number; weak: number }[] = [];
  me.spell = spell;
  me.ammo.ember = 9;
  for (let i = 0; i < seconds * 60; i++) {
    stepGame(game, [{ ...IDLE, charge: true }]);
    felt.push(feel.feel(me) ?? { strong: 0, weak: 0 });
  }
  stepGame(game, [IDLE]);
  return { felt, release: shakeOf(game), after: feel.feel(me) };
}
const CHARGES = [['kestrel', 'bolt'], ['tusk', 'ember'], ['tusk', 'bolt']] as const;
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe('the feel of a charge', () => {
  it('grows with the sound and keeps a low baseline', () => {
    for (const [hunter, spell] of CHARGES) {
      const sum = held(hunter, spell, 4).felt.map((f) => f.strong + f.weak);
      expect(mean(sum.slice(40, 54)), `${hunter} ${spell}`).toBeGreaterThan(mean(sum.slice(10, 24)) * 2);
      expect(mean(sum.slice(90))).toBeLessThan(0.55);
      expect(mean(sum.slice(90))).toBeGreaterThan(0.06);
    }
  });

  it("climbs as Kestrel's Bolt turns to gold, goes still before the kick, and stays well above an ordinary charge", () => {
    const { felt } = held('kestrel', 'bolt', 4), sum = felt.map((f) => f.strong + f.weak), full = mean(sum.slice(44, 54));
    expect(mean(sum.slice(62, 68))).toBeGreaterThan(full * 1.5);
    expect(sum.slice(71, 77)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(mean(sum.slice(80))).toBeGreaterThan(full * 2.5);
    expect(Math.max(...felt.slice(0, 53).map((f) => f.strong))).toBe(0);
  });

  it("beats with Tusk's fire, twice a second", () => {
    const strong = held('tusk', 'ember', 5).felt.slice(60).map((f) => f.strong);
    // How much it is like itself a beat later, and half a beat later.
    const level = mean(strong), alike = (lag: number) => mean(strong.slice(lag).map((v, i) => (v - level) * (strong[i]! - level)));
    expect(alike(30)).toBeGreaterThan(0);
    expect(alike(15)).toBeLessThan(0);
    expect(Math.max(...strong)).toBeGreaterThan(Math.min(...strong) * 4);
  });

  it('follows the clock of the sound while it plays', () => {
    const feel = held('tusk', 'ember', 2, { ...HUM, playedFor: () => 1.15 }).felt, { low } = PULSES['ember-charge']!.at(1.15, 2);
    expect(feel.at(-1)!.strong).toBeCloseTo(0.48 * low ** 1.8);
  });

  it('is weaker than letting go, for any charge', () => {
    for (const [hunter, spell] of CHARGES) for (const seconds of [0.4, 0.7, 3]) {
      const { felt, release } = held(hunter, spell, seconds);
      expect(release!.strong, `${hunter} ${spell} ${seconds}`).toBeGreaterThan(Math.max(...felt.map((f) => f.strong)) * 1.2);
      expect(release!.weak).toBeGreaterThan(Math.max(...felt.map((f) => f.weak)) * 1.2);
    }
  });

  it('leaves quick taps alone, ends with the charge, and works without the sound', () => {
    expect(held('kestrel', 'bolt', 0.1).felt.every((f) => !f.strong && !f.weak)).toBe(true);
    expect(held('kestrel', 'bolt', 0.8).after).toBeUndefined();
    expect(held('kestrel', 'bolt', 1, { playedFor: () => undefined, pulseOf: () => undefined }).felt.at(-1)!.weak).toBeGreaterThan(0);
  });
});

describe('a controller that shakes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lets a burst die away in knocks, before a new charge is felt', () => {
    let now = 1000;
    const felt: number[] = [];
    vi.stubGlobal('performance', { now: () => now });
    vi.stubGlobal('navigator', { getGamepads: () => [{ vibrationActuator: { playEffect: async (_: string, e: { strongMagnitude: number }) => felt.push(e.strongMagnitude), reset: async () => {} } }] });
    const rumble = new Rumble();
    rumble.play({ strong: 1, weak: 1, time: 0.24, knocks: 2 });
    for (; now < 1600; now += 16) rumble.hold({ strong: 0.01, weak: 0.01 });
    expect(felt).toEqual([1, 0.65, 0.65 ** 2]);
    now = 1650;
    rumble.hold({ strong: 0.01, weak: 0.01 });
    expect(felt.at(-1)).toBe(0.01);
  });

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

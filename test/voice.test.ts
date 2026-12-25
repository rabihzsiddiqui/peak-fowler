import { describe, expect, it } from 'vitest';
import type { GameEvent, Player } from '../src/sim/game';
import { lineFor, loudnessOf, openAt, Voice } from '../src/voice';

const pos = { x: 0, y: 0, z: 0 };
const players = [
  { id: 0, hunter: 'kestrel', inForm: false },
  { id: 1, hunter: 'tusk', inForm: false },
  { id: 2, hunter: 'kestrel', inForm: true },
  { id: 3, hunter: 'tusk', inForm: true },
] as Player[];
const said = (e: GameEvent) => lineFor(e, players)?.line;

describe('what the hunters say', () => {
  it('shouts on charged shots only', () => {
    const fire = (charge: number, over = false, by = 0): GameEvent => ({ type: 'fire', by, spell: 'bolt', charge, over });
    expect([fire(0), fire(0.3), fire(1), fire(1, true), fire(1, false, 1)].map(said)).toEqual([undefined, undefined, 'cast', 'overcast', 'cast']);
  });

  it('tells light hits from heavy ones, and speaks for whoever was hit', () => {
    const hit = (damage: number, victim?: number): GameEvent => ({ type: 'hit', by: 1, pos, victim, damage });
    expect([hit(10, 0), hit(48, 0), hit(48, 1), hit(48)].map(said)).toEqual(['light', 'heavy', 'heavy', undefined]);
  });

  it('has a sound for each way of changing', () => {
    expect([0, 1, 2, 3].map((by) => said({ type: 'form', by }))).toEqual(['return', 'return', 'change', 'change']);
  });

  it('roars for Tusk\'s Ember at full charge, and grunts as a boar too', () => {
    const fire = (charge: number): GameEvent => ({ type: 'fire', by: 1, spell: 'ember', charge, over: false });
    expect([fire(0), fire(0.7), fire(1)].map(said)).toEqual([undefined, 'cast', 'overcast']);
    expect(said({ type: 'hit', by: 0, pos, victim: 3, damage: 10 })).toBe('light');
  });

  it('is silent as a bird until she is defeated', () => {
    expect(said({ type: 'hit', by: 0, pos, victim: 2, damage: 48 })).toBeUndefined();
    expect(said({ type: 'destroyed', by: 0, pos, victim: 2 })).toBe('death');
  });
});

describe('her voice', () => {
  it('says one thing at a time, and lets pain cut in', () => {
    const voice = new Voice();
    voice.speak('overcast', 10, 1);
    expect(voice.wants('leap', 10.2)).toBe(false);
    expect(voice.wants('light', 10.2)).toBe(true);
    expect(voice.wants('leap', 11)).toBe(true);
  });

  it('lets a shout or pain end the strain of charging, and nothing less', () => {
    const voice = new Voice();
    voice.speak('strain', 5, 0.8);
    expect(voice.straining(5.5)).toBe(true);
    expect((['jump', 'leap', 'change', 'cast', 'overcast', 'light'] as const).map((line) => voice.wants(line, 5.5))).toEqual([false, false, false, true, true, true]);
    voice.stop();
    expect(voice.wants('change', 5.5)).toBe(true);
  });

  it('does not groan at every hit of a rapid burst', () => {
    const voice = new Voice();
    let groans = 0;
    for (let t = 0; t < 2.4; t += 0.11) {
      if (!voice.wants('light', t)) continue;
      voice.speak('light', t, 0.3);
      groans++;
    }
    expect(groans).toBe(2);
  });

  it('opens a mouth as wide as a cry of pain is loud, and shuts it with the end of the sound', () => {
    // Half a second that swells and dies away, with silence behind it.
    const rate = 22050, samples = Float32Array.from({ length: rate * 0.7 }, (_, i) => Math.sin(i * 0.3) * Math.max(0, Math.sin((i / rate / 0.5) * Math.PI)) * (i < rate / 2 ? 0.4 : 0));
    const loud = loudnessOf(samples, rate), mouth = (seconds: number) => openAt(loud, seconds);
    expect(mouth(0)).toBeLessThan(0.6);
    expect(mouth(0.25)).toBeCloseTo(1);
    expect(mouth(0.12)).toBeGreaterThan(mouth(0));
    for (const late of [0.5, 0.65, 0.7, 3]) expect(mouth(late)).toBe(0);
  });

  it('only cries out from pain, and wider the worse it is', () => {
    const wide = (['strain', 'cast', 'light', 'heavy', 'death'] as const).map((line) => {
      const voice = new Voice();
      voice.speak(line, 10, 0.5);
      expect(voice.crying(10.6)).toBe(0);
      return voice.crying(10.2);
    });
    expect(wide.slice(0, 2)).toEqual([0, 0]);
    expect(wide[3]).toBeGreaterThan(wide[2]!);
    expect(wide[4]).toBeGreaterThan(wide[3]!);
  });
});

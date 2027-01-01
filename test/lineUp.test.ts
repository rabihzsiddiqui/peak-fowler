import { describe, expect, it } from 'vitest';
import type { HunterId } from '../src/sim/arsenal';
import { createGame, lineUp } from '../src/sim/game';
import { testRoom } from '../src/sim/room';

const names = (hunter: HunterId, opponents: number) => lineUp(hunter, opponents).map((e) => e.name);

describe('who is in a match', () => {
  it('starts with the hunter you did not pick, then both in their other colours', () => {
    expect(names('kestrel', 3)).toEqual(['You', 'Tusk', 'Hawk', 'Ivory']);
    expect(names('tusk', 3)).toEqual(['You', 'Kestrel', 'Ivory', 'Hawk']);
    expect(names('kestrel', 1)).toEqual(['You', 'Tusk']);
    expect(names('tusk', 0)).toEqual(['You']);
  });

  it('never has two players who look the same', () => {
    for (const hunter of ['kestrel', 'tusk'] as const) {
      const { players } = createGame(testRoom, lineUp(hunter, 3), true);
      expect(new Set(players.map((p) => `${p.hunter} ${p.alternate}`)).size).toBe(4);
      expect(players.map((p) => p.name)).toEqual(names(hunter, 3));
    }
  });
});

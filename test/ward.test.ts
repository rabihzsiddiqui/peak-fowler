import { describe, expect, it } from 'vitest';
import { wardOf } from '../src/render/ward';
import { SPAWN_SHIELD, TICK } from '../src/sim/game';

describe('the light around someone who has just come back', () => {
  it('is there for as long as they are safe, and not a moment longer', () => {
    expect(wardOf(SPAWN_SHIELD - TICK).light).toBeGreaterThan(0);
    expect(wardOf(TICK).light).toBe(1);
    expect(wardOf(0).light).toBe(0);
  });

  it('stays whole at first, then burns away upwards without going back', () => {
    expect(wardOf(SPAWN_SHIELD * 0.6).front).toBe(0);
    let last = 0;
    for (let left = SPAWN_SHIELD; left > 0; left -= TICK) {
      const { front } = wardOf(left);
      expect(front).toBeGreaterThanOrEqual(last);
      last = front;
    }
    expect(last).toBeGreaterThan(0.95);
    expect(last).toBeLessThan(1);
  });
});

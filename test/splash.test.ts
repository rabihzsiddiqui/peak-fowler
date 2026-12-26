import { describe, expect, it } from 'vitest';
import { Splashes } from '../src/render/splash';

const HERE = { x: 0, y: 1, z: 0 }, FROM = { x: 0, y: 1, z: 5 };
const seen = (splashes: Splashes) => splashes.group.children.filter((one) => one.visible);

describe('where a Bolt lands', () => {
  it('keeps the light of a charged one while quick ones rain down', () => {
    const splashes = new Splashes([]);
    splashes.burst({ x: 9, y: 1, z: 0 }, FROM, 1, 0xffffff, false);
    for (let i = 0; i < 40; i++) {
      splashes.burst({ x: i * 0.1, y: 1, z: 0 }, FROM, 0.3, 0xffffff, false, true);
      splashes.update(0.01);
    }
    expect(seen(splashes).some((one) => one.position.x === 9)).toBe(true);
  });

  it('is over sooner for a quick one, and sooner still when the next lands on the same spot', () => {
    const lasts = (quick: boolean, again = false) => {
      const splashes = new Splashes([]);
      splashes.burst(HERE, FROM, 0.3, 0xffffff, false, quick);
      splashes.update(0);
      const first = seen(splashes)[0]!;
      if (again) splashes.burst(HERE, FROM, 0.3, 0xffffff, false, quick);
      let time = 0;
      for (; first.visible && time < 2; time += 0.01) splashes.update(0.01);
      return time;
    };
    expect(lasts(true)).toBeLessThan(lasts(false) * 0.6);
    expect(lasts(true, true)).toBeLessThan(lasts(true) * 0.7);
  });
});

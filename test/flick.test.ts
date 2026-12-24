import { describe, expect, it } from 'vitest';
import { Flick, type Force, forceOf, releaseOf } from '../src/render/flick';

const DT = 1 / 120;

/** Every number that places the hand. */
const pose = (flick: Flick) => [...Object.values(flick.arm), ...flick.wrist, ...[0, 1, 2, 3, 4].flatMap((i) => Object.values(flick.finger(i)))];
const run = (flick: Flick, seconds: number, each: (pose: number[]) => void = () => {}) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    flick.update(DT);
    each(pose(flick));
  }
};

for (const hunter of ['kestrel', 'tusk'] as const) {
  describe(`the cast of a quick Bolt by ${hunter}`, () => {
    it('comes back to rest', () => {
      const flick = new Flick(hunter);
      flick.start();
      run(flick, 1);
      for (const value of pose(flick)) expect(Math.abs(value)).toBeLessThan(1e-6);
    });

    it('never jumps, however quickly shots follow each other', () => {
      const flick = new Flick(hunter);
      let last = pose(flick), widest = 0;
      for (const gap of [0.11, 0.11, 0.05, 0.2, 0.33, 0.35, 0.5]) {
        flick.start();
        run(flick, gap, (now) => {
          widest = Math.max(widest, ...now.map((value, i) => Math.abs(value - last[i]!)));
          last = now;
        });
      }
      // Fingers open the fastest: from closed to open in about 0.05 s.
      expect(widest).toBeLessThan(0.3);
    });

    it('opens the fingers one after another', () => {
      const flick = new Flick(hunter), opened = [0, 0, 0, 0, 0];
      let time = 0;
      flick.start();
      run(flick, 0.3, () => {
        time += DT;
        opened.forEach((at, i) => !at && flick.finger(i).open > 0.5 && (opened[i] = time));
      });
      expect(opened[1]).toBeLessThan(opened[2]!);
      expect(opened[2]).toBeLessThan(opened[3]!);
      expect(opened[3]).toBeLessThan(opened[4]!);
    });

    it('keeps the hand open during rapid fire', () => {
      const flick = new Flick(hunter);
      flick.start();
      run(flick, 0.11);
      for (let shot = 0; shot < 8; shot++) {
        flick.start();
        run(flick, 0.11, () => [1, 2, 3, 4].forEach((i) => expect(flick.finger(i).open).toBeGreaterThan(0.5)));
      }
    });
  });
}

for (const hunter of ['kestrel', 'tusk'] as const) {
  describe(`the cast of a charged Bolt by ${hunter}`, () => {
    /** How far the hand gets ahead, behind and up, and how far the forearm turns. */
    const reach = (force: Force) => {
      const flick = new Flick(hunter), most = { ahead: 0, behind: 0, up: 0, roll: 0 };
      flick.start(1, force);
      run(flick, 1.4, () => {
        const { ahead, up, roll } = flick.arm;
        most.ahead = Math.max(most.ahead, ahead);
        most.behind = Math.max(most.behind, -ahead);
        most.up = Math.max(most.up, up);
        most.roll = Math.max(most.roll, Math.abs(roll));
      });
      return most;
    };

    it('is stronger than a quick one, and strongest when overcharged', () => {
      const quick = reach('quick'), full = reach('full'), gold = reach('gold');
      for (const part of ['ahead', 'behind', 'up'] as const) {
        expect(full[part]).toBeGreaterThan(quick[part] * 1.3);
        expect(gold[part]).toBeGreaterThan(full[part] * 1.2);
      }
    });

    it.each(['full', 'gold'] as const)('winds up before a %s one leaves, and comes back to rest', (force) => {
      const flick = new Flick(hunter);
      flick.start(1, force);
      run(flick, releaseOf(force) / 2);
      expect(flick.arm.ahead).toBeLessThan(-0.02);
      run(flick, 0.09);
      expect(flick.arm.ahead).toBeGreaterThan(0.05);
      run(flick, 1.4);
      for (const value of pose(flick)) expect(Math.abs(value)).toBeLessThan(1e-6);
      expect(flick.strong).toBe(false);
    });

    it('never jumps between the kinds of cast', () => {
      const flick = new Flick(hunter);
      let last = pose(flick), widest = 0;
      for (const [force, gap] of [['quick', 0.11], ['full', 0.2], ['quick', 0.11], ['gold', 0.15], ['quick', 0.3], ['full', 0.5]] as const) {
        flick.start(1, force);
        run(flick, gap, (now) => {
          widest = Math.max(widest, ...now.map((value, i) => Math.abs(value - last[i]!)));
          last = now;
        });
      }
      // The fingers burst open from around the light in about 0.04 s.
      expect(widest).toBeLessThan(0.55);
    });
  });
}

it('throws a Bolt harder from half a charge, and hardest when it is overcharged', () => {
  expect([forceOf(0, false), forceOf(0.4, false), forceOf(0.6, false), forceOf(1, false), forceOf(1, true)]).toEqual(['quick', 'quick', 'full', 'full', 'gold']);
  expect(releaseOf('quick')).toBeLessThan(releaseOf('full'));
  expect(releaseOf('full')).toBeLessThan(releaseOf('gold'));
});

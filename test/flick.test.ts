import { describe, expect, it } from 'vitest';
import { Flick } from '../src/render/flick';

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

it('hardly moves the hand for a Bolt that was fully charged', () => {
  const flick = new Flick('kestrel');
  flick.start(0);
  run(flick, 0.5, (now) => now.forEach((value) => expect(Math.abs(value)).toBe(0)));
});

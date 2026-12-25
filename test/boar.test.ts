import { describe, expect, it } from 'vitest';
import { type BoarPose, type BoarState, BoarMoves, FEET } from '../src/render/boarMoves';
import { RAM } from '../src/sim/arsenal';

const STILL: BoarState = { right: 0, up: 0, ahead: 0, yaw: 0, pitch: 0, grounded: true, cooldown: 0 };
/** The same numbers every time. */
const dice = () => { let seed = 1; return () => (seed = (seed * 48271) % 2147483647) / 2147483647; };
const boar = (less = false) => new BoarMoves(dice(), () => less);
/** Moves him for some seconds, and looks at him after every frame. */
function live(moves: BoarMoves, seconds: number, state: Partial<BoarState> | ((t: number) => Partial<BoarState>), look?: (pose: BoarPose, t: number) => void, fps = 60): BoarPose {
  let pose = moves.pose;
  for (let i = 1; i <= Math.round(seconds * fps); i++) {
    const t = i / fps;
    pose = moves.update({ ...STILL, ...(typeof state === 'function' ? state(t) : state) }, 1, 1 / fps);
    look?.(pose, t);
  }
  return pose;
}
const numbers = (x: unknown): number[] => (typeof x === 'number' ? [x] : Object.values(x as object).flatMap(numbers));

describe("the boar's steps", () => {
  for (const speed of [2, 5, 9, 21]) {
    it(`keep a foot where it landed at ${speed} m/s`, () => {
      const moves = boar(), fps = 480, down = new Map<string, number[]>();
      live(moves, 1, { ahead: speed }, undefined, fps);
      let landings = 0;
      live(moves, 1, { ahead: speed }, ({ feet }, t) => {
        for (const id of FEET) {
          const foot = feet[id], spots = down.get(id) ?? [];
          if (foot.up < 0.0005) down.set(id, [...spots, speed * t + foot.ahead]);
          else if (spots.length) {
            // The first and last frame can fall just outside the step.
            const inside = spots.slice(1, -1);
            if (inside.length) expect(Math.max(...inside) - Math.min(...inside)).toBeLessThan(0.012);
            landings++;
            down.delete(id);
          }
        }
      }, fps);
      expect(landings).toBeGreaterThan(4);
    });
  }

  it('go in pairs when he is slow, and one after another when he runs', () => {
    /** The most that a front foot and the hind foot across from it are apart. */
    const apart = (speed: number) => {
      const moves = boar();
      let most = 0;
      live(moves, 1, { ahead: speed });
      live(moves, 1, { ahead: speed }, ({ feet }) => (most = Math.max(most, Math.abs(feet.fr.ahead - feet.bl.ahead))));
      return most;
    };
    expect(apart(3)).toBeLessThan(0.13);
    expect(apart(9)).toBeGreaterThan(0.3);
  });

  it('end with every foot in its place', () => {
    const moves = boar();
    live(moves, 1, { ahead: 9 });
    const { feet } = live(moves, 0.9, {});
    for (const id of FEET) for (const key of ['right', 'up', 'ahead', 'curl'] as const) expect(Math.abs(feet[id][key])).toBeLessThan(0.005);
  });
});

describe("the boar's body", () => {
  it('bends and stretches as he gallops', () => {
    const moves = boar(), bends: number[] = [];
    live(moves, 1, { ahead: 9 });
    live(moves, 1, { ahead: 9 }, ({ rump, chest }) => bends.push(rump[0] - chest[0]));
    expect(Math.max(...bends) - Math.min(...bends)).toBeGreaterThan(0.5);
  });

  it('turns the way he goes, while his head keeps to where he looks', () => {
    const { heading, chest, head } = live(boar(), 1, { right: 9 });
    expect(heading).toBeGreaterThan(0.9);
    expect(heading - chest[1] - head[1]).toBeLessThan(heading * 0.45);
    expect(live(boar(), 1, { right: -9 }).heading).toBeLessThan(-0.9);
    // Straight back he faces you.
    expect(Math.abs(live(boar(), 1, { ahead: -9 }).heading)).toBeLessThan(0.05);
  });

  it('sits back to set off and dips to stop', () => {
    const moves = boar();
    let up = 0, down = 0;
    live(moves, 0.25, (t) => ({ ahead: Math.min(9, t * 45) }), ({ pitch }) => (up = Math.max(up, pitch)));
    live(moves, 1, { ahead: 9 });
    live(moves, 0.35, (t) => ({ ahead: Math.max(0, 9 - t * 45) }), ({ pitch }) => (down = Math.min(down, pitch)));
    expect(up).toBeGreaterThan(0.12);
    expect(down).toBeLessThan(-0.1);
  });

  it('lands front feet first', () => {
    const moves = boar();
    live(moves, 0.7, (t) => ({ up: 7.2 - 20 * t, grounded: false }));
    const pitches: number[] = [];
    live(moves, 0.4, {}, ({ pitch }) => pitches.push(pitch));
    const lowest = pitches.indexOf(Math.min(...pitches));
    expect(lowest / 60).toBeLessThan(0.12);
    expect(Math.max(...pitches.slice(lowest))).toBeGreaterThan(0.01);
  });

  it('puts his tusks down for the ram, and tosses them up after it', () => {
    const moves = boar();
    live(moves, 0.5, { ahead: 9 });
    let low = 0, high = 0;
    live(moves, 0.8, (t) => ({ ahead: t < RAM.time ? RAM.speed : 9, cooldown: RAM.cooldown - t }), ({ head }, t) => {
      if (t < RAM.time) low = Math.min(low, head[0]);
      else high = Math.max(high, head[0]);
    });
    expect(low).toBeLessThan(-0.45);
    expect(high).toBeGreaterThan(0.3);
  });

  it('never grows taller than the tunnels leave room for', () => {
    const moves = boar();
    live(moves, 1, { ahead: 9 });
    live(moves, 2, (t) => ({ ahead: 9, right: Math.sin(t * 5) * 4, yaw: Math.sin(t * 3) }), ({ height, pitch }) => {
      // His mane stands tallest about 0.25 m ahead of the point he tips about.
      expect(height + Math.max(0, pitch) * 0.25).toBeLessThan(0.05);
    });
  });
});

describe('the boar at rest', () => {
  it('does something every few seconds, and leaves it out for anyone who wants less motion', () => {
    const range = (less: boolean) => {
      const seen: number[] = [];
      live(boar(less), 20, {}, ({ head }) => seen.push(head[0], head[2]));
      return Math.max(...seen) - Math.min(...seen);
    };
    expect(range(false)).toBeGreaterThan(0.4);
    expect(range(true)).toBeLessThan(0.1);
  });
});

describe("the boar's moves", () => {
  const course = (t: number): Partial<BoarState> =>
    t < 0.6 ? { ahead: 9 } : t < 1.1 ? { ahead: 6, right: 6, yaw: (t - 0.6) * 3 } : t < 1.6 ? { ahead: 9, up: 7 - (t - 1.1) * 28, grounded: false, yaw: 1.5 } : { ahead: 9, yaw: 1.5 };

  it('look the same at any frame rate', () => {
    const [slow, fast] = [30, 240].map((fps) => numbers(live(boar(), 2.2, course, undefined, fps)));
    slow!.forEach((x, i) => expect(Math.abs(x - fast![i]!)).toBeLessThan(0.07));
  });

  it('stay sound whatever happens', () => {
    const moves = boar(), roll = dice();
    for (let i = 0; i < 4000; i++) {
      const wild = i % 40 < 20 ? 25 : 0;
      const pose = moves.update({ right: (roll() - 0.5) * wild, up: (roll() - 0.5) * 30, ahead: (roll() - 0.5) * wild, yaw: roll() * 40, pitch: roll() - 0.5, grounded: roll() < 0.7, cooldown: roll() }, roll(), roll() * 0.05);
      for (const x of numbers(pose)) expect(Math.abs(x)).toBeLessThan(2.5);
    }
  });
});

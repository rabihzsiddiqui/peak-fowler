import { describe, expect, it } from 'vitest';
import { FARTHEST, MIST, MistGrid, type MistOptions } from '../src/render/mistGrid';
import { arena, mews } from '../src/sim/room';

const still: MistOptions = { ...MIST, drift: 0 };
const make = (options = still) => new MistGrid(arena.solids, options);
/** Reads one of the grid's fields at a place in the arena. */
const at = (grid: MistGrid, field: 'density' | 'speedX' | 'speedZ' | 'carriedX', x: number, z: number) =>
  grid[field][Math.floor((z - grid.minZ) / grid.cell) * grid.width + Math.floor((x - grid.minX) / grid.cell)]!;
const run = (grid: MistGrid, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) grid.update(dt);
};
/** Someone who runs 4 m along the open ground in the south, towards +x. */
const walk = (grid: MistGrid, y = 0) => {
  for (let x = 4; x < 8; x += 0.2) {
    grid.stroke({ from: { x, y, z: 13 }, to: { x: x + 0.2, y, z: 13 }, radius: 0.95, drag: { x: 4, z: 0 }, hold: 0.15, aside: 0.5, clear: 0.3 });
    grid.update(1 / 60);
  }
};

describe('mist on the ground', () => {
  it('covers the floor of either arena, or only the part it is told to', () => {
    const { width, depth, cell, minX } = make();
    expect([width * cell, depth * cell, minX]).toEqual([expect.closeTo(42, 0), expect.closeTo(42, 0), -21]);
    const part = new MistGrid(mews.solids, { ...MIST, cell: 0.5, bounds: { minX: -5, minZ: -2, maxX: 5, maxZ: 2 } });
    expect([part.width, part.depth]).toEqual([20, 8]);
    expect(new MistGrid(arena.solids, { ...MIST, cell: 0.01 }).width).toBe(MIST.mostCells);
  });

  it('parts where someone runs, flows along with them, and closes again', () => {
    const grid = make();
    walk(grid);
    expect(at(grid, 'density', 7, 13)).toBeLessThan(0.4);
    expect(at(grid, 'speedX', 7, 13)).toBeGreaterThan(0.5);
    expect(at(grid, 'carriedX', 7, 13)).toBeGreaterThan(0.05);
    expect(at(grid, 'density', -12, 15)).toBe(1);
    run(grid, 25);
    expect(at(grid, 'density', 7, 13)).toBeGreaterThan(0.95);
    expect(Math.abs(at(grid, 'speedX', 7, 13))).toBeLessThan(0.01);
  });

  it('is hardly touched from high up, and not at all with a strength of 0', () => {
    const high = make(), off = make({ ...still, strength: 0 });
    walk(high, 4);
    walk(off);
    expect(at(high, 'density', 7, 13)).toBeGreaterThan(0.95);
    expect(at(off, 'density', 7, 13)).toBe(1);
  });

  it('is blown outwards by a blast, but not through a wall', () => {
    const grid = make();
    // The east balcony starts at x = 14.
    grid.burst({ at: { x: 13, y: 0, z: -9 }, radius: 5, speed: 8, clear: 0.9 });
    expect(at(grid, 'density', 12.5, -9)).toBeLessThan(0.3);
    expect(at(grid, 'speedX', 11, -9)).toBeLessThan(-1);
    expect(at(grid, 'density', 17, -9)).toBe(1);
  });

  it('turns around the middle of an eddy', () => {
    const grid = make();
    grid.burst({ at: { x: 4, y: 0, z: 14 }, radius: 2, spin: 3 });
    expect(at(grid, 'speedZ', 5, 14)).toBeGreaterThan(1);
    expect(at(grid, 'speedZ', 3, 14)).toBeLessThan(-1);
  });

  it('stays within bounds however hard it is stirred and however uneven the frames are', () => {
    const grid = make(MIST);
    for (let i = 0; i < 400; i++) {
      const place = { x: Math.sin(i) * 22, y: 0, z: Math.cos(i * 1.7) * 22 };
      grid.burst({ at: place, radius: 5, speed: 60, spin: i % 2 ? 60 : -60, clear: 1 });
      grid.update([1 / 240, 1 / 60, 0.1, 5][i % 4]!);
    }
    expect(grid.density.every((x) => x >= 0 && x <= MIST.thickest)).toBe(true);
    expect(grid.speedX.every((x) => Math.abs(x) <= MIST.fastest + 1e-3)).toBe(true);
    expect(grid.carriedX.every((x) => Math.abs(x) <= FARTHEST)).toBe(true);
  });

  it('never leaves a step longer than allowed after a hitch, and skips steps on fast screens', () => {
    const slow = make(MIST), once = make(MIST);
    slow.update(3);
    once.update(MIST.longestStep);
    expect(slow.carriedX).toEqual(once.carriedX);
    expect(make().update(1 / 240)).toBe(false);
  });
});

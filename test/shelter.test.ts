import { describe, expect, it } from 'vitest';
import { freeAround, shelterOf } from '../src/render/shelter';
import { arena, mews, type Room } from '../src/sim/room';

describe('sheltered corners', () => {
  const look = (room: Room) => {
    const { size, from, stone } = shelterOf(room);
    return (x: number, y: number, z: number) => {
      const [i, j, k] = [x, y, z].map((v, a) => Math.floor((v - from[a]!) / 0.4)) as [number, number, number];
      return stone[(k * size[1] + j) * size[0] + i]! / 255;
    };
  };

  it('has little stone around open ground, more beside a wall and most in a tunnel', () => {
    const at = look(arena);
    const open = at(6, 0.4, 14), wall = at(-19.6, 0.4, 16), tunnel = at(0, 0.6, 0);
    expect(open).toBeLessThan(0.3);
    expect(wall).toBeGreaterThan(open + 0.1);
    expect(tunnel).toBeGreaterThan(open + 0.1);
    expect(at(6, 6, 14)).toBe(0);
  });

  it('knows how much room is free around a light, where nothing can be in its way', () => {
    const floor = { min: { x: -9, y: -1, z: -9 }, max: { x: 9, y: 0, z: 9 }, style: 'floor' as const };
    const wall = { min: { x: 3, y: 0, z: -9 }, max: { x: 4, y: 5, z: 9 }, style: 'wall' as const };
    const crate = { min: { x: -4, y: 0, z: -4 }, max: { x: -3, y: 1, z: -3 }, style: 'crate' as const };
    const at = (x: number, y: number, z: number) => freeAround({ x, y, z }, [floor, wall, crate]);
    expect(at(1, 1.2, 0)).toBeCloseTo(2);
    expect(at(-3, 3, -2)).toBeCloseTo(Math.hypot(2, 1));
    expect(at(3.5, 1, 0)).toBe(0);
    expect(freeAround({ x: 0, y: 1, z: 0 }, [floor])).toBe(Infinity);
  });

  it('covers the whole of the Mews', () => {
    const { size, stone } = shelterOf(mews);
    expect(stone.length).toBe(size[0] * size[1] * size[2]);
    expect(stone.length).toBeLessThan(500_000);
  });
});

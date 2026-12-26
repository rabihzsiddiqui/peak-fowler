import { describe, expect, it } from 'vitest';
import { shelterOf } from '../src/render/shelter';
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

  it('covers the whole of the Mews', () => {
    const { size, stone } = shelterOf(mews);
    expect(stone.length).toBe(size[0] * size[1] * size[2]);
    expect(stone.length).toBeLessThan(500_000);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { groundOf, reaches, Shockwaves, surfacesAround } from '../src/render/shockwave';
import { arena, type Solid } from '../src/sim/room';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rise?: Solid['rise']): Solid =>
  ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, style: 'platform', rise });
const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const floor = box(-20, -1, -20, 20, 0, 20), wall = box(5, 0, -20, 6, 6, 20);

/** Which ways the surfaces around a shockwave face. */
function facing(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, solids: Solid[]): string[] {
  const ground = groundOf(pos, normal, solids), struck = normal.y < 0.5 ? { at: pos, normal } : ground;
  return surfacesAround(pos.clone().addScaledVector(normal, 0.15), struck, ground, radius, solids).map((f) => f.normal.toArray().map((n) => Math.round(n) + 0).join());
}

describe('the shockwave', () => {
  it('runs over the wall that was struck and the ground before it', () => {
    expect(facing(at(5, 0.55, 0), at(-1, 0, 0), 3.4, [floor, wall]).sort()).toEqual(['-1,0,0', '0,1,0']);
  });

  it('climbs a wall beside a dive, and the second wall of a corner', () => {
    expect(facing(at(3, 0, 0), at(0, 1, 0), 4, [floor, wall]).sort()).toEqual(['-1,0,0', '0,1,0']);
    expect(facing(at(0, 0, 0), at(0, 1, 0), 4, [floor, wall])).toEqual(['0,1,0']);
    expect(facing(at(5, 0.55, 0), at(-1, 0, 0), 3.4, [floor, wall, box(-20, 0, 2, 20, 6, 3)]).sort()).toEqual(['-1,0,0', '0,0,-1', '0,1,0']);
  });

  it('does not take a flight of stairs for a wall', () => {
    expect(facing(at(0, 0, 0), at(0, 1, 0), 4, [floor, box(1, 0, -3, 8, 3, 3, '+x')])).not.toContain('-1,0,0');
  });

  it('stays on the surface, and out of what is behind it', () => {
    const crate = box(5, 0, -1, 7, 2, 1), solids = [floor, crate], heart = at(4.85, 0.55, 0), out = at(-1, 0, 0), up = at(0, 1, 0);
    expect(reaches(heart, at(5, 1.5, 0.5), out, solids)).toBe(true);
    expect(reaches(heart, at(5, 2.5, 0), out, solids)).toBe(false);
    expect(reaches(heart, at(5, 0.5, 1.6), out, solids)).toBe(false);
    expect(reaches(heart, at(4, 0, 1), up, solids)).toBe(true);
    expect(reaches(heart, at(8, 0, 0), up, solids)).toBe(false);
  });

  it('is quick to work out, even in a corner of the arena', () => {
    const waves = new Shockwaves(arena.solids);
    waves.burst({ x: 19, y: 0, z: 19 }, { x: 0, y: 1, z: 0 }, 5.6);
    const start = performance.now();
    for (let i = 0; i < 20; i++) waves.burst({ x: 19, y: 0, z: 19 }, { x: 0, y: 1, z: 0 }, 5.6);
    const each = (performance.now() - start) / 20;
    expect(each).toBeLessThan(16);
  });
});

import { describe, expect, it } from 'vitest';
import { faceNear } from '../src/render/eruption';
import type { Solid } from '../src/sim/room';

const floor: Solid = { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, style: 'floor' };
const crate: Solid = { min: { x: 2, y: 0, z: -2 }, max: { x: 4, y: 3, z: 2 }, style: 'crate' };
const stairs: Solid = { min: { x: -8, y: 0, z: -2 }, max: { x: -4, y: 2, z: 2 }, rise: '-x', style: 'platform' };
const near = (x: number, y: number, z = 0) => faceNear({ x, y, z }, [floor, crate, stairs]);

describe('where a blast leaves its mark', () => {
  it('is the ground under it, also when it goes off in the air', () => {
    expect(near(0, 0)!.at.y).toBeCloseTo(0);
    expect(near(0, 1.2)!.normal.y).toBeCloseTo(1);
    expect(near(0, 1.2)!.at.y).toBeCloseTo(0);
    expect(near(0, 2.5)).toBeUndefined();
  });

  it('is a wall that it hit, facing away from it', () => {
    const face = near(2, 1.6)!;
    expect(face.normal.x).toBeCloseTo(-1);
    expect(face.at.x).toBeCloseTo(2);
  });

  it('is the ground at the foot of a wall', () => {
    const face = near(2, 0.03)!;
    expect(face.normal.y).toBeCloseTo(1);
    expect(face.at.y).toBeCloseTo(0);
    expect(face.at.x).toBeLessThan(2);
  });

  it('leans with a flight of stairs', () => {
    const face = near(-6, 1)!;
    expect(face.at.y).toBeCloseTo(1);
    expect(face.normal.x).toBeGreaterThan(0.3);
    expect(face.normal.y).toBeGreaterThan(0.8);
  });
});

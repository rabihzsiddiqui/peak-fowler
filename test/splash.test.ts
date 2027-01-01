import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Splashes } from '../src/render/splash';
import type { Solid } from '../src/sim/room';

const HERE = { x: 0, y: 1, z: 0 }, FROM = { x: 0, y: 1, z: 5 };
const seen = (splashes: Splashes) => splashes.group.children.filter((one) => one.visible);

describe('where a Bolt lands', () => {
  it('keeps the light of a charged one while quick ones rain down', () => {
    const splashes = new Splashes([]);
    splashes.burst({ x: 9, y: 1, z: 0 }, FROM, 1, 0xffffff, false);
    for (let i = 0; i < 40; i++) {
      splashes.burst({ x: i * 0.1, y: 1, z: 0 }, FROM, 0.3, 0xffffff, false, { quick: true });
      splashes.update(0.01);
    }
    expect(seen(splashes).some((one) => one.position.x === 9)).toBe(true);
  });

  it("leaps from shape to shape where it is Tusk's, and is calm again before it fades", () => {
    const shapes = (wild: boolean) => {
      const splashes = new Splashes([]), turns: number[] = [];
      splashes.burst(HERE, FROM, 1, 0xffffff, false, { wild });
      splashes.update(0);
      const { material } = seen(splashes)[0]!.children[2] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      for (let time = 0; time < 0.7; time += 0.01) {
        splashes.update(0.01);
        turns.push(material.uniforms.turn!.value as number);
      }
      return { all: new Set(turns).size, late: new Set(turns.slice(35)).size };
    };
    expect(shapes(false)).toEqual({ all: 1, late: 1 });
    const { all, late } = shapes(true);
    expect(all).toBeGreaterThan(4);
    expect(late).toBe(1);
  });

  it('leaves only a flash and splinters where a Ray strikes, and lets the light of a Bolt run out over a wall', () => {
    const wall = [{ min: { x: -5, y: -5, z: -2 }, max: { x: 5, y: 5, z: -0.1 } }] as unknown as Solid[];
    const threads = (spills: boolean) => {
      const splashes = new Splashes(wall);
      splashes.burst({ x: 0, y: 1, z: -0.1 }, FROM, 0.7, 0xffffff, false, { spills });
      splashes.update(0);
      return seen(splashes)[0]!.children.map((part) => part.visible);
    };
    expect(threads(true)).toEqual([true, true, true]);
    expect(threads(false)).toEqual([false, true, true]);
  });

  it('is over sooner for a quick one, and sooner still when the next lands on the same spot', () => {
    const lasts = (quick: boolean, again = false) => {
      const splashes = new Splashes([]);
      splashes.burst(HERE, FROM, 0.3, 0xffffff, false, { quick });
      splashes.update(0);
      const first = seen(splashes)[0]!;
      if (again) splashes.burst(HERE, FROM, 0.3, 0xffffff, false, { quick });
      let time = 0;
      for (; first.visible && time < 2; time += 0.01) splashes.update(0.01);
      return time;
    };
    expect(lasts(true)).toBeLessThan(lasts(false) * 0.6);
    expect(lasts(true, true)).toBeLessThan(lasts(true) * 0.7);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Beam, flown } from '../src/render/beam';
import { CREEPING } from '../src/render/crackleBeam';

describe("Ray's beam", () => {
  it('touches the finger as it is cast and is off it at once', () => {
    expect(flown(0, 20)).toBe(0);
    expect(flown(0.05, 20)).toBeGreaterThan(0.2);
  });

  it('runs out to its mark, near or far, without turning back', () => {
    for (const long of [0.5, 6, 90]) {
      for (let t = 0; t < 0.3; t += 1 / 120) expect(flown(t + 1 / 120, long)).toBeGreaterThanOrEqual(flown(t, long));
      expect(flown(0.24, long)).toBe(long);
    }
  });

  it("strikes the same mark and lasts as long for Tusk as for Kestrel, and only bends less before the eyes of whoever casts it", () => {
    const from = new THREE.Vector3(0.2, 1.4, -0.5), to = new THREE.Vector3(3, 1, -20);
    const [hers, his] = [new Beam(), new Beam(CREEPING)].map((beam) => {
      beam.show(from, to, true);
      const { uniforms } = beam.mesh.material, struck = (uniforms.to!.value as THREE.Vector3).clone(), yours = uniforms.yours!.value as number;
      let time = 0;
      for (; time < 3 && (!time || beam.mesh.visible); time += 1 / 60) beam.update(1 / 60);
      beam.show(from, to);
      return { struck, yours, time, theirs: uniforms.yours!.value as number };
    });
    expect(his).toEqual(hers);
    expect(his!.struck.distanceTo(to)).toBe(0);
    expect([his!.yours, his!.theirs]).toEqual([1, 0]);
    expect(his!.time).toBeLessThan(0.6);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import birdData from '../src/assets/bird/bird.bin?inline';
import kestrelData from '../src/assets/body/body.bin?inline';
import boarData from '../src/assets/tusk/boar.bin?inline';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { ANATOMY as BIRD } from '../src/render/bird';
import { ANATOMY as BOAR } from '../src/render/boar';
import { Body } from '../src/render/body';
import { ANATOMY as KESTREL } from '../src/render/hero';
import { Morph } from '../src/render/morph';
import { castShade, heldBy, type Jointed, JOINTS, SILHOUETTES } from '../src/render/silhouette';
import { ANATOMY as TUSK } from '../src/render/tusk';

const NUMBERS = JOINTS.length * 4;

describe('shade in the light of spells', () => {
  /** Someone's joints as they stand turned to one side, away from the middle, but told as if they looked straight ahead from there. */
  const jointsOf = (data: string, anatomy: typeof KESTREL) => {
    const root = new THREE.Group(), body = new Body(root, data), out = new Float32Array(NUMBERS + 4);
    root.position.set(3, 1, -2);
    root.rotation.y = 1.2;
    root.updateMatrixWorld(true);
    new Morph(body, anatomy, () => undefined).joints(out, 4);
    expect([...out.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    const at = Object.fromEntries(JOINTS.map((name, i) => [name, root.worldToLocal(new THREE.Vector3().fromArray(out, 4 + i * 4))]));
    return { at: at as Record<(typeof JOINTS)[number], THREE.Vector3>, thick: JOINTS.map((_, i) => out[7 + i * 4]!) };
  };

  it.each([['Kestrel', kestrelData, KESTREL], ['Tusk', tuskData, TUSK]] as const)('knows where the joints of %s are', (_, data, anatomy) => {
    const { at, thick } = jointsOf(data, anatomy);
    expect(at.head.y).toBeGreaterThan(at.chest.y);
    expect(at.chest.y).toBeGreaterThan(at.hips.y + 0.2);
    expect(at.hips.y).toBeGreaterThan(at.knee_l.y + 0.2);
    expect(at.knee_l.y).toBeGreaterThan(at.foot_l.y + 0.3);
    expect(at.foot_l.y).toBeLessThan(0.2);
    for (const part of ['knee', 'foot', 'hand'] as const) {
      expect(at[`${part}_l`].x).toBeLessThan(0);
      expect(at[`${part}_l`].x).toBeCloseTo(-at[`${part}_r`].x);
    }
    expect(Math.min(...thick)).toBeGreaterThan(0.02);
    expect(Math.max(...thick)).toBeLessThan(0.3);
  });

  it.each([['the bird', birdData, BIRD], ['the boar', boarData, BOAR]] as const)('knows where the joints of %s are', (_, data, anatomy) => {
    const { at, thick } = jointsOf(data, anatomy);
    // They look towards -z, and lie along the way they look.
    expect(at.head.z).toBeLessThan(at.chest.z - 0.1);
    expect(at.chest.z).toBeLessThan(at.hips.z - 0.2);
    expect(at.foot_l.y).toBeLessThan(at.hips.y - 0.2);
    expect(at.hand_r.x).toBeGreaterThan(0.1);
    expect(Math.min(...thick)).toBeGreaterThan(0.01);
    expect(Math.max(...thick)).toBeLessThan(0.4);
  });

  const stand = (x: number, z: number): Jointed => ({ joints: (out, at) => JOINTS.forEach((name, i) => out.set([x, name === 'head' ? 1.6 : 1, z, 0.1], at + i * 4)) });
  const light = (x: number, reach: number, to = x) => ({ from: new THREE.Vector3(x, 1, 0), to: new THREE.Vector3(to, 1, 0), reach });
  const { bodyAround, spellNear } = SILHOUETTES;

  it('looks only for bodies that a light gets to, and for none along a beam', () => {
    const bodies = [{ body: stand(0, 0), solid: 1 }, { body: stand(0, 1), solid: 0 }, { body: stand(9, 0), solid: 0.5 }];
    castShade(bodies, [light(1, 3), light(8, 3), light(4, 20), light(1, 20, 9), light(20, 3)]);
    // The second one can't be seen. The first and the third are one bit each.
    expect([...spellNear.value.slice(0, 6)]).toEqual([1, 2, 3, 0, 0, 0]);
    expect([bodyAround.value[0], bodyAround.value[3], bodyAround.value[4], bodyAround.value[7]]).toEqual([0, 1, 9, 0.5]);
    castShade([], [light(1, 3)]);
    expect(spellNear.value[0]).toBe(0);
  });

  it('has room for four bodies, and leaves out any more', () => {
    castShade(Array.from({ length: 6 }, (_, i) => ({ body: stand(i, 0), solid: 1 })), [light(2, 20)]);
    expect(spellNear.value[0]).toBe(0b1111);
  });

  it('keeps the light of a hand off the ground below it, but not off what they look at', () => {
    const yaw = 0.7, back = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), way = new THREE.Vector3();
    const shade = (pitch: number, charge = 0) => {
      const { x, y, z, w } = heldBy(yaw, pitch, charge);
      way.set(x, y, z);
      expect(way.length()).toBeCloseTo(1);
      return { down: -y, back: way.dot(back), dark: w };
    };
    const ahead = shade(0), down = shade(-1.2);
    expect(ahead.down).toBeGreaterThan(0.95);
    expect(ahead.back).toBeGreaterThan(0.1);
    expect(down.down).toBeLessThan(0.3);
    expect(down.back).toBeGreaterThan(0.95);
    // A charged spell is larger than the hand, so more of its light gets past.
    expect(ahead.dark).toBeGreaterThan(0.9);
    expect(shade(0, 0.5).dark).toBeLessThan(ahead.dark);
    expect(shade(0, 1).dark).toBeLessThan(shade(0, 0.5).dark);
  });
});

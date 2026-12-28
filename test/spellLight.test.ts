import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { shelterOf } from '../src/render/shelter';
import { chargeLight, choose, flightLight, landingLight, MOST, seedLight, SpellLights } from '../src/render/spellLight';
import { arena } from '../src/sim/room';

const bolt = (charge: number, over = false) => ({ kind: 'bolt' as const, charge, over, burn: 0 });
const camera = new THREE.PerspectiveCamera();
const uniforms = THREE.ShaderLib.physical.uniforms;
const reaches = () => Array.from({ length: MOST }, (_, i) => uniforms.spellFrom!.value[i * 4 + 3] as number);

describe('light from spells', () => {
  it('is stronger and reaches further the stronger the spell', () => {
    for (const lights of [
      [flightLight(bolt(0)), flightLight(bolt(0.5)), flightLight(bolt(1)), flightLight(bolt(1, true))],
      [0, 0.5, 1].map((charge) => landingLight({ charge, over: false, body: false })).concat(landingLight({ charge: 1, over: true, body: false })),
      [seedLight(0), seedLight(0.6), seedLight(1)],
    ]) {
      for (let i = 1; i < lights.length; i++) {
        expect(lights[i]!.strength).toBeGreaterThan(lights[i - 1]!.strength);
        expect(lights[i]!.reach).toBeGreaterThan(lights[i - 1]!.reach);
      }
    }
  });

  it('grows in the hand with the charge, and is not there for a tap or for Ray', () => {
    const held = (spell: 'bolt' | 'ember' | 'ray', charge: number, over = 0) => chargeLight({ spell, charge, over });
    expect(held('bolt', 0.05)).toBeUndefined();
    expect(held('ray', 1)).toBeUndefined();
    for (const lights of [[held('bolt', 0.2), held('bolt', 0.9), held('bolt', 1, 0.5), held('bolt', 1, 1)], [held('ember', 0.2), held('ember', 0.9), held('ember', 1)]]) {
      for (let i = 1; i < lights.length; i++) expect(lights[i]!.strength).toBeGreaterThan(lights[i - 1]!.strength);
    }
  });

  it('keeps the lights that matter most to the view, also when only the middle of a beam is near', () => {
    const at = (x: number, to = x) => ({ strength: 10, reach: 5, from: new THREE.Vector3(x, 0, 0), to: new THREE.Vector3(to, 0, 0) });
    const beam = at(-50, 50), near = at(3), far = at(40);
    expect(choose([far, near, beam], new THREE.Vector3(), 2)).toEqual([beam, near]);
  });

  it('gives surfaces nothing while it is off, and lets flashes fade while it is on', () => {
    const lights = new SpellLights();
    lights.shine({ x: 0, y: 0, z: -3 }, 0xffffff, { strength: 10, reach: 5 });
    lights.update(camera, 0.1);
    expect(reaches()[0]).toBe(0);

    lights.on = true;
    lights.flash({ x: 0, y: 0, z: -3 }, 0xffffff, { strength: 10, reach: 5, seconds: 0.25 });
    const brightness: number[] = [];
    for (let i = 0; i < 4; i++) {
      lights.update(camera, 0.1);
      brightness.push(reaches()[0] ? uniforms.spellColor!.value[0] : 0);
    }
    expect(brightness[0]).toBeCloseTo(10);
    expect(brightness[1]).toBeLessThan(10);
    expect(brightness[3]).toBe(0);
  });

  it('goes dark as soon as it is turned off, and never holds more than there is room for', () => {
    const lights = new SpellLights();
    lights.on = true;
    for (let i = 0; i < 30; i++) lights.flash({ x: i, y: 0, z: -3 }, 0xffffff, { strength: 10, reach: 5, seconds: 1 });
    lights.update(camera, 0.1);
    expect(reaches().every((reach) => reach > 0)).toBe(true);
    lights.on = false;
    lights.update(camera, 0.1);
    expect(reaches()[0]).toBe(0);
  });

  it('knows walls from open air, sharply enough to shade what is behind them', () => {
    const { size, from, solid } = shelterOf(arena);
    const at = (x: number, y: number, z: number) => {
      const [i, j, k] = [x, y, z].map((v, a) => Math.floor((v - from[a]!) / 0.4)) as [number, number, number];
      return solid[(k * size[1] + j) * size[0] + i]!;
    };
    expect(at(6, 0.6, 14)).toBe(0);
    expect(at(6, -0.6, 14)).toBe(255);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { shelterOf } from '../src/render/shelter';
import { chargeLight, choose, flightLight, heldLight, HOLDS, landingLight, MOST, seedLight, SpellLights } from '../src/render/spellLight';
import { arena, type Solid } from '../src/sim/room';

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

  const held = (spell: 'bolt' | 'ember' | 'ray', charge = 0, over = 0) => ({ spell, charge, over });

  it('comes from every spell that waits in a hand, most of all from a flame', () => {
    const [bolt, ember, ray] = [heldLight(held('bolt')), heldLight(held('ember')), heldLight(held('ray'))];
    for (const other of [bolt, ray]) {
      expect(other.strength).toBeGreaterThan(5);
      expect(ember.strength).toBeGreaterThan(other.strength * 1.3);
      expect(ember.reach).toBeGreaterThan(other.reach);
    }
    // A tap doesn't change it, and Ray has no charge.
    expect(heldLight(held('bolt', 0.05))).toEqual(bolt);
    expect(heldLight(held('ray', 1))).toEqual(ray);
  });

  it('grows with the charge, for the place around the hand and for the hand itself', () => {
    for (const charges of [[held('bolt'), held('bolt', 0.2), held('bolt', 0.9), held('bolt', 1, 0.5), held('bolt', 1, 1)], [held('ember'), held('ember', 0.2), held('ember', 0.9), held('ember', 1)]]) {
      for (let i = 1; i < charges.length; i++) {
        expect(heldLight(charges[i]!).strength).toBeGreaterThan(heldLight(charges[i - 1]!).strength);
        expect(chargeLight(charges[i]!)).toBeGreaterThan(chargeLight(charges[i - 1]!));
      }
    }
    // Nothing about it may ever be missing, or it would stay dark from then on.
    for (const spell of ['bolt', 'ember', 'ray'] as const) {
      for (const charge of [0, 0.05, 0.5, 1]) for (const over of [0, 0.5, 1]) for (const part of ['strength', 'reach', 'soft'] as const) expect(heldLight(held(spell, charge, over))[part]).toBeGreaterThan(0);
    }
    // A spell that waits lights up its hand by itself.
    for (const spell of ['bolt', 'ember', 'ray'] as const) expect(chargeLight(held(spell, 0.05))).toBe(0);
    expect(chargeLight(held('ray', 1))).toBe(0);
  });

  it('keeps the lights that matter most to the view, also when only the middle of a beam is near', () => {
    const at = (x: number, to = x) => ({ strength: 10, reach: 5, from: new THREE.Vector3(x, 0, 0), to: new THREE.Vector3(to, 0, 0) });
    const beam = at(-50, 50), near = at(3), far = at(40);
    expect(choose([far, near, beam], new THREE.Vector3(), 2)).toEqual([beam, near]);
  });

  it('gives surfaces nothing while it is off, and lets flashes fade while it is on', () => {
    const lights = new SpellLights();
    lights.shine({ x: 0, y: 0, z: -3 }, 0xffffff, { strength: 10, reach: 5 });
    lights.update(camera, 0.1, []);
    expect(reaches()[0]).toBe(0);

    lights.on = true;
    lights.flash({ x: 0, y: 0, z: -3 }, 0xffffff, { strength: 10, reach: 5, seconds: 0.25 });
    const brightness: number[] = [];
    for (let i = 0; i < 4; i++) {
      lights.update(camera, 0.1, []);
      brightness.push(reaches()[0] ? uniforms.spellColor!.value[0] : 0);
    }
    expect(brightness[0]).toBeCloseTo(10);
    expect(brightness[1]).toBeLessThan(10);
    expect(brightness[3]).toBe(0);
  });

  it('goes dark as soon as it is turned off, and never holds more than there is room for', () => {
    const lights = new SpellLights();
    lights.on = true;
    for (let i = 0; i < 30; i++) lights.flash({ x: 0, y: 0, z: -3 - i }, 0xffffff, { strength: 10, reach: 5, seconds: 1 });
    lights.update(camera, 0.1, []);
    expect(reaches().every((reach) => reach > 0)).toBe(true);
    lights.on = false;
    lights.update(camera, 0.1, []);
    expect(reaches()[0]).toBe(0);
  });

  it('leaves out what lights up nothing in view', () => {
    const lights = new SpellLights();
    lights.on = true;
    lights.shine({ x: 0, y: 0, z: 8 }, 0xffffff, { strength: 10, reach: 5 });
    lights.update(camera, 0.1, []);
    expect(reaches()[0]).toBe(0);
    // Behind you too, but near enough to reach what is in front of you.
    lights.shine({ x: 0, y: 0, z: 3 }, 0xffffff, { strength: 10, reach: 5 });
    lights.update(camera, 0.1, []);
    expect(reaches()[0]).toBe(5);
  });

  it('spares your own hand from the light of the spell it holds, and from what is behind a wall', () => {
    const lights = new SpellLights(), brightness = () => uniforms.spellColor!.value[0] as number;
    const wall: Solid = { min: { x: -5, y: -5, z: -2.2 }, max: { x: 5, y: 5, z: -2 }, style: 'wall' };
    lights.on = true;
    const show = (own: number, solids: Solid[]) => {
      lights.shine({ x: 0.2, y: -0.2, z: -0.5 }, 0xffffff, { strength: 12, reach: 6 }, undefined, own);
      lights.shine({ x: 0, y: 0, z: -4 }, 0xffffff, { strength: 3, reach: 6 });
      lights.update(camera, 0.1, solids);
      expect(reaches().slice(0, 3)).toEqual([6, 6, 0]);
      lights.onHand();
      return reaches().indexOf(0);
    };
    // The other light still gets to it when it waits there, and both do once it is charged.
    expect(show(0, [])).toBe(1);
    expect(brightness()).toBeCloseTo(3);
    expect(show(7, [])).toBe(2);
    expect(brightness()).toBeCloseTo(7);
    expect(show(0, [wall])).toBe(0);
  });

  it('tells stone about the hand that holds a light', () => {
    const lights = new SpellLights(), held = new THREE.Vector4(0.1, -0.9, 0.2, 0.75);
    lights.on = true;
    lights.shine({ x: 0, y: 0, z: -2 }, 0xffffff, { strength: 20, reach: 6 }, held);
    lights.shine({ x: 0, y: 0, z: -3 }, 0xffffff, { strength: 5, reach: 6 });
    lights.update(camera, 0.1, []);
    expect([...HOLDS.spellHeld.value.slice(0, 8)].map((n) => +n.toFixed(3))).toEqual([0.1, -0.9, 0.2, 0.75, 0, 0, 0, 0]);
    expect(lights.shown.map(({ held }) => !!held)).toEqual([true, false]);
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

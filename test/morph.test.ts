import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Body } from '../src/render/body';
import { type Anatomy, growTogether, Morph } from '../src/render/morph';
import { newChange } from '../src/render/change';

/** A body with a trunk and a head, as tall as asked. */
function make(height: number, head: number, tilt = 0) {
  const root = new THREE.Group(), trunk = new THREE.Object3D(), skull = new THREE.Object3D();
  const start = { trunk: new THREE.Vector3(0, 0, 0), skull: new THREE.Vector3(0, height, 0) };
  trunk.position.copy(start.trunk);
  skull.position.copy(start.skull);
  root.add(trunk.add(skull));
  const body = {
    root,
    bones: new Map([['trunk', trunk], ['skull', skull]]),
    rest: new Map([['trunk', { start: start.trunk, end: start.skull }], ['skull', { start: start.skull, end: start.skull }]]),
  } as unknown as Body;
  const anatomy: Anatomy = {
    torso: { bone: 'trunk', at: [0, height / 2, 0], size: [height / 3, height, height / 4], tilt },
    head: { bone: 'skull', at: [0, height + head / 2, 0], size: [head, head, head] },
  };
  /** Where the middle and the crown of the head are drawn. */
  const seen = () => {
    root.updateMatrixWorld(true);
    return [0, 0.5].map((y) => new THREE.Vector3(0, head / 2 + y * head, 0).applyMatrix4(skull.matrixWorld));
  };
  return { root, trunk, skull, seen, morph: new Morph(body, anatomy, (name) => (name === 'skull' ? 'head' : 'torso')) };
}

describe('growing into the other form', () => {
  const pair = () => {
    const hunter = make(1.4, 0.25), animal = make(0.5, 0.4);
    animal.root.position.set(0.3, 0.6, -0.2);
    animal.root.rotation.x = -0.5;
    return { hunter, animal };
  };

  it('puts both heads in the same place at the same size all the way through', () => {
    const { hunter, animal } = pair(), sizes: number[] = [];
    for (const amount of [0.2, 0.4, 0.53, 0.7, 0.9]) {
      growTogether(hunter.morph, animal.morph, { ...newChange(), amount });
      const [a, b] = [hunter.seen(), animal.seen()];
      expect(a[0]!.distanceTo(b[0]!)).toBeLessThan(1e-6);
      expect(a[1]!.distanceTo(b[1]!)).toBeLessThan(1e-6);
      sizes.push(a[0]!.distanceTo(a[1]!) * 2);
    }
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(sizes[0]).toBeGreaterThan(0.25);
    expect(sizes.at(-1)).toBeLessThan(0.4);
  });

  it('starts and ends in each body’s own shape', () => {
    const { hunter, animal } = pair(), own = [hunter.seen(), animal.seen()];
    growTogether(hunter.morph, animal.morph, { ...newChange(), amount: 0.101 });
    expect(hunter.seen()[1]!.distanceTo(own[0]![1]!)).toBeLessThan(0.01);
    growTogether(hunter.morph, animal.morph, { ...newChange(), amount: 0.959 });
    expect(animal.seen()[1]!.distanceTo(own[1]![1]!)).toBeLessThan(0.01);
    growTogether(hunter.morph, animal.morph, { ...newChange(), amount: 1 });
    expect(animal.seen()[1]!.distanceTo(own[1]![1]!)).toBeLessThan(1e-9);
    expect(hunter.skull.matrixAutoUpdate).toBe(true);
  });
});

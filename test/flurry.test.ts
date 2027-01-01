import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Flurry } from '../src/render/flurry';

describe('feathers and earth that fly off', () => {
  const eye = new THREE.Vector3(0, 2, 6), still = new THREE.Vector3();
  const size = ({ mesh }: Flurry, i: number) => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(i, matrix);
    return new THREE.Vector3().setFromMatrixScale(matrix).length();
  };

  it('cost nothing while none are in the air', () => {
    const flurry = new Flurry();
    expect(flurry.mesh.visible).toBe(false);
    flurry.burst(still, 'kestrel', still);
    flurry.update(0.1, eye);
    expect(flurry.mesh.visible).toBe(true);
    expect(flurry.mesh.count).toBe(22);
    for (let t = 0; t < 2; t += 0.1) flurry.update(0.1, eye);
    expect(flurry.mesh.visible).toBe(false);
  });

  it('are all drawn when several fly at once, and start over when the last one is down', () => {
    const flurry = new Flurry();
    for (let i = 0; i < 4; i++) flurry.burst(still, 'tusk', still);
    flurry.update(0.05, eye);
    expect(flurry.mesh.count).toBe(72);
    for (let i = 0; i < 72; i++) expect(size(flurry, i)).toBeGreaterThan(0);
    for (let t = 0; t < 2; t += 0.1) flurry.update(0.1, eye);
    flurry.burst(still, 'kestrel', still);
    flurry.update(0.05, eye);
    expect(flurry.mesh.count).toBe(22);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';

/** Tusk's bones with his skin and the stone on his shoulders. `at` is where all points of a part are now. */
function tusk() {
  const root = new THREE.Group(), body = new Body(root, tuskData);
  const [skin, stone] = ['flesh', 'stone'].map((name) => body.wear(body.geometry(name), new THREE.MeshBasicMaterial())) as [THREE.SkinnedMesh, THREE.SkinnedMesh];
  const at = (part: THREE.SkinnedMesh) => {
    root.updateMatrixWorld(true);
    return Array.from({ length: part.geometry.getAttribute('position').count }, (_, i) => part.localToWorld(part.getVertexPosition(i, new THREE.Vector3())));
  };
  return { body, skin, stone, at };
}

describe("Tusk's chest and the stone on his shoulders", () => {
  it('rests the stone on his chest, and lets no skin through', () => {
    const { skin, stone, at } = tusk(), hide = at(skin).filter((p) => p.y > 1.2 && p.y < 1.7 && p.z < 0);
    for (const corner of at(stone).filter((p) => p.z < -0.15)) {
      const near = hide.reduce((best, p) => (p.distanceToSquared(corner) < best.distanceToSquared(corner) ? p : best));
      expect(corner.distanceTo(near)).toBeLessThan(0.05);
      // In front of his skin, and not in it.
      expect(corner.z).toBeLessThan(near.z);
    }
  });

  it('leaves everything under the stone where it is when he turns his head or looks up', () => {
    const { body, skin, at } = tusk(), before = at(skin), under = before.flatMap((p, i) => (Math.abs(p.x) > 0.22 && p.y > 1.3 && p.y < 1.62 ? [i] : []));
    expect(under.length).toBeGreaterThan(300);
    for (const [x, y] of [[0, 0.5], [0, -0.5], [0.5, 0], [-0.4, 0]] as const) {
      for (const name of ['neck_01', 'head']) body.bones.get(name)!.rotation.set(x, y, 0);
      const after = at(skin);
      expect(Math.max(...under.map((i) => after[i]!.distanceTo(before[i]!)))).toBeLessThan(0.03);
    }
  });

  it('bends his neck above his chest, so that its lower edge stays inside', () => {
    const { body, skin, at } = tusk(), before = at(skin), low = before.flatMap((p, i) => (Math.hypot(p.x, p.z) < 0.17 && p.y > 1.42 && p.y < 1.5 ? [i] : []));
    expect(low.length).toBeGreaterThan(30);
    for (const name of ['neck_01', 'head']) body.bones.get(name)!.rotation.x = 0.5;
    const after = at(skin);
    expect(Math.max(...low.map((i) => after[i]!.distanceTo(before[i]!)))).toBeLessThan(0.02);
  });
});

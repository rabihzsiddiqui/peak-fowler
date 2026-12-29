import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { brownHands } from '../src/render/tusk';
import { loadTuskHand, TuskHand } from '../src/render/tuskHand';

// Pictures can't be opened here, and only their places on the model matter.
vi.stubGlobal('Image', class { decode() { return Promise.resolve(); } });
beforeAll(loadTuskHand);

const meshes = (hand: TuskHand) => hand.root.children.filter((part): part is THREE.SkinnedMesh => part instanceof THREE.SkinnedMesh);
/** Where every point of a mesh is, with its bones as they are now. */
function points(mesh: THREE.SkinnedMesh): THREE.Vector3[] {
  mesh.skeleton.update();
  return Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, i) => mesh.getVertexPosition(i, new THREE.Vector3()));
}
const FIST = [1.1, 1.4, 0.75] as const;

describe("Tusk's own hand", () => {
  it('has every point held by bones that are there', () => {
    const parts = meshes(new TuskHand());
    expect(parts).toHaveLength(4);
    for (const { geometry, skeleton } of parts) {
      const index = geometry.getIndex()!, { position, skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
      expect(Math.max(...index.array)).toBe(position!.count - 1);
      expect(Math.max(...skinIndex!.array)).toBeLessThan(skeleton.bones.length);
      for (let i = 0; i < skinWeight!.count; i++) expect([0, 1, 2, 3].reduce((sum, k) => sum + skinWeight!.array[i * 4 + k]!, 0)).toBe(255);
    }
  });

  it('looks as it was made until something bends', () => {
    const hand = new TuskHand();
    hand.root.updateMatrixWorld(true);
    for (const mesh of meshes(hand)) {
      const made = mesh.geometry.getAttribute('position');
      points(mesh).forEach((point, i) => { if (i % 50 === 0) expect(point.distanceTo(new THREE.Vector3().fromBufferAttribute(made, i))).toBeLessThan(0.0002); });
    }
  });

  it('counts its bones like the other hunter, so that a spell finds the palm, the knuckles and the finger ends of both', () => {
    const hand = new TuskHand();
    expect(hand.bones).toHaveLength(16);
    expect(hand.bones[0]).toBe(hand.palm);
    for (let digit = 0; digit < 5; digit++) {
      const [knuckle, middle, end] = [1, 2, 3].map((joint) => hand.bones[digit * 3 + joint]!);
      expect([knuckle!.parent, middle!.parent, end!.parent]).toEqual([hand.palm, knuckle, middle]);
    }
  });

  it('keeps his fingers thick, and the light of Ray at the point of the claw, in a fist as well', () => {
    const hand = new TuskHand(), skin = meshes(hand)[0]!;
    // How far the skin is spread out right round the middle joint of his index finger, across the plane that it bends in.
    const joint = hand.bones[5]!, across = () => {
      hand.root.updateMatrixWorld(true);
      const half = joint.getWorldQuaternion(new THREE.Quaternion()).slerp(hand.bones[4]!.getWorldQuaternion(new THREE.Quaternion()), 0.5).invert(), at = joint.getWorldPosition(new THREE.Vector3());
      const near = points(skin).map((point) => point.sub(at).applyQuaternion(half)).filter(({ x, y, z }) => Math.abs(z) < 0.003 && Math.hypot(x, y) < 0.022);
      return Math.max(...near.map(({ y }) => y)) - Math.min(...near.map(({ y }) => y));
    };
    const straight = across();
    hand.bend(1, FIST, 0);
    expect(across()).toBeGreaterThan(straight * 0.85);
    for (const curl of [[0.1, 0.05, 0.02], FIST]) {
      hand.bend(1, curl, 0);
      hand.root.updateMatrixWorld(true);
      const tip = hand.tip.getWorldPosition(new THREE.Vector3());
      expect(Math.min(...points(skin).map((point) => point.distanceTo(tip)))).toBeLessThan(0.004);
    }
  });
});

describe("the hands of Tusk's body", () => {
  it('are browner than the rest of him, and nothing else changes', () => {
    const body = new Body(new THREE.Group(), tuskData), shape = body.geometry('flesh'), before = shape.getAttribute('color'), after = brownHands(body, shape, new THREE.Color(0.5, 0.4, 0.3)).getAttribute('color');
    const position = shape.getAttribute('position');
    let hands = 0;
    for (let i = 0; i < before.count; i++) {
      const same = before.getX(i) === after.getX(i), x = Math.abs(position.getX(i)), y = position.getY(i);
      if (!same) { hands++; expect(after.getX(i)).toBeLessThan(before.getX(i)); }
      // His arms are held out at his sides. The hands are at their ends.
      if (x < 0.55 || y > 1.2) expect(same).toBe(true);
      if (x > 0.72) expect(same).toBe(false);
    }
    expect(hands).toBeGreaterThan(500);
    // The boar has no hands, and every Tusk shares one shape.
    expect(brownHands(body, shape, new THREE.Color(0.5, 0.4, 0.3)).getAttribute('color')).toBe(after);
  });
});

import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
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

  it('has bones in the same proportions as a real hand, an arc of knuckles, and a thumb that starts at the wrist', () => {
    const { bones, palm } = new TuskHand(), start = (digit: number) => bones[digit * 3 + 1]!.position, long = (digit: number, part: number) => bones[digit * 3 + 1 + part]!.position.length();
    const [index, middle, ring, little] = [1, 2, 3, 4].map(start) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    // The first bone of a finger is a good half longer than the next one, and the middle finger's is the longest.
    for (const finger of [1, 2, 3, 4]) {
      expect(long(finger, 1) / long(finger, 2)).toBeGreaterThan(1.5);
      expect(long(finger, 1) / long(finger, 2)).toBeLessThan(1.9);
      if (finger !== 2) expect(long(finger, 1)).toBeLessThan(long(2, 1));
    }
    // As thick as his fingers are, they would look like stumps at a man's length, which is about 0.7 and 0.8 here.
    for (const [finger, least] of [[1, 0.95], [2, 1.1]] as const) expect((long(finger, 1) + long(finger, 2)) / start(finger).length()).toBeGreaterThan(least);
    // Forward is -z, and the little finger is on the right.
    expect(middle.z).toBeLessThan(index.z);
    expect(index.z).toBeLessThan(little.z);
    expect(middle.z).toBeLessThan(ring.z);
    expect(ring.z).toBeLessThan(little.z);
    expect([index.x, middle.x, ring.x, little.x]).toEqual([index.x, middle.x, ring.x, little.x].sort((a, b) => a - b));
    // The thumb's own long bone lies in the hand.
    const root = start(0).clone().add(palm.position).length();
    expect(root).toBeLessThan(index.length() * 0.55);
    expect(root + long(0, 1)).toBeLessThan(index.length() * 1.1);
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

import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Hand, loadHand } from '../src/render/hand';
import { wristShares } from '../src/render/jointedHand';

// Pictures can't be opened here, and only their places on the model matter.
vi.stubGlobal('Image', class { decode() { return Promise.resolve(); } });
beforeAll(loadHand);

/** Where every point of her skin is, with its bones as they are now. */
function points({ skin }: Hand): THREE.Vector3[] {
  skin.skeleton.update();
  return Array.from({ length: skin.geometry.getAttribute('position').count }, (_, i) => skin.getVertexPosition(i, new THREE.Vector3()));
}
/** Points along the seams of the picture are there twice. This gives all the points in one place the same number. */
function welded(skin: THREE.SkinnedMesh): number[] {
  const place = skin.geometry.getAttribute('position'), known = new Map<string, number>();
  return Array.from({ length: place.count }, (_, i) => {
    const at = [place.getX(i), place.getY(i), place.getZ(i)].map((x) => Math.round(x * 1e6)).join();
    if (!known.has(at)) known.set(at, known.size);
    return known.get(at)!;
  });
}
/** How she closes her hand for Ray. */
const CLOSED: [readonly number[], number, number?][] = [[[0.36, 0.27, 0.3], -0.24, 0.22], [[0.35, 0.13, 0.06], 0.07], [[1.3, 1.82, 1.05], 0.02], [[1.36, 1.88, 1.05], 0], [[1.36, 1.82, 0.95], -0.05]];
const close = (hand: Hand) => { CLOSED.forEach(([curl, spread, twist], digit) => hand.bend(digit, curl, spread, twist)); hand.settle(); hand.root.updateMatrixWorld(true); };

describe("Kestrel's own hand", () => {
  it('has every point held by bones that are there', () => {
    const { geometry, skeleton } = new Hand(false).skin, index = geometry.getIndex()!, { position, skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
    expect(Math.max(...index.array)).toBe(position!.count - 1);
    expect(Math.max(...skinIndex!.array)).toBeLessThan(skeleton.bones.length);
    for (let i = 0; i < skinWeight!.count; i++) expect([0, 1, 2, 3].reduce((sum, k) => sum + skinWeight!.array[i * 4 + k]!, 0)).toBe(255);
  });

  it('looks as it was made until something bends', () => {
    const hand = new Hand(false), made = hand.skin.geometry.getAttribute('position');
    hand.root.updateMatrixWorld(true);
    points(hand).forEach((point, i) => { if (i % 50 === 0) expect(point.distanceTo(new THREE.Vector3().fromBufferAttribute(made, i))).toBeLessThan(0.0002); });
  });

  it('is one skin from her fingertips to the end of her forearm', () => {
    const { skin } = new Hand(false), at = welded(skin), index = skin.geometry.getIndex()!, place = skin.geometry.getAttribute('position'), sides = new Map<string, number>();
    for (let i = 0; i < index.count; i += 3) for (let k = 0; k < 3; k++) {
      const side = [at[index.getX(i + k)]!, at[index.getX(i + ((k + 1) % 3))]!].sort((a, b) => a - b).join();
      sides.set(side, (sides.get(side) ?? 0) + 1);
    }
    // Only the end of the arm, out of sight, and the rims of her nails are open.
    const zs = new Map(at.map((n, i) => [n, place.getZ(i)])), open = [...sides].filter(([, many]) => many === 1).map(([side]) => Math.max(...side.split(',').map((n) => zs.get(+n)!)));
    expect(open.filter((z) => z > -0.05 && z < 0.2)).toEqual([]);
    expect(open.some((z) => z > 0.2)).toBe(true);
  });

  it('hides only what lies deep in her sleeve', () => {
    const whole = new Hand(false).skin.geometry, { index, drawRange, attributes: { position } } = new Hand(true).skin.geometry;
    expect(whole.drawRange.count).toBe(Infinity);
    expect(drawRange.count).toBeLessThan(index!.count);
    for (let i = drawRange.count; i < index!.count; i++) expect(position!.getZ(index!.getX(i))).toBeGreaterThan(0.045);
  });

  it('spreads the bend of her wrist evenly over the heel of her hand', () => {
    for (let z = -0.09; z < 0.09; z += 0.003) {
      const { palm, arm, heel } = wristShares(z);
      expect(palm + arm + heel).toBeCloseTo(1);
      expect(Math.min(palm, arm, heel)).toBeGreaterThanOrEqual(0);
    }
    expect(wristShares(-0.06)).toEqual({ palm: 1, arm: 0, heel: 0 });
    expect(wristShares(0.03)).toEqual({ palm: 0, arm: 1, heel: 0 });
    // The model bends in the same places, but for the ball of her thumb, which follows the thumb.
    const { geometry } = new Hand(false).skin, { position, skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
    for (let i = 0; i < position!.count; i += 7) {
      const z = position!.getZ(i);
      if (z < -0.03) continue;
      const bones = [0, 1, 2, 3].map((k) => [skinIndex!.array[i * 4 + k]!, skinWeight!.array[i * 4 + k]! / 255] as const), much = (bone: number) => bones.reduce((sum, [b, w]) => sum + (b === bone ? w : 0), 0);
      const { palm, arm, heel } = wristShares(z);
      if (bones.some(([bone, w]) => w > 0 && bone > 0 && bone < 31)) continue;
      expect(Math.abs(much(0) - palm)).toBeLessThan(0.01);
      expect(Math.abs(much(31) - heel)).toBeLessThan(0.01);
      expect(Math.abs(much(32) - arm)).toBeLessThan(0.01);
    }
  });

  it('tucks her fingertips in close to her palm for Ray, but not into it', () => {
    const hand = new Hand(false), { skin } = hand, index = skin.geometry.getIndex()!, { skinIndex, skinWeight } = skin.geometry.attributes as Record<string, THREE.BufferAttribute>;
    close(hand);
    /** How much of a point the bones hold that `which` picks. A digit has three, and three more that turn half as far. */
    const now = points(hand), held = (i: number, which: (bone: number) => boolean) => [0, 1, 2, 3].reduce((sum, k) => sum + (which(skinIndex!.array[i * 4 + k]!) ? skinWeight!.array[i * 4 + k]! / 255 : 0), 0);
    const finger = (bone: number) => (bone > 3 && bone < 16) || (bone > 18 && bone < 31), palm: THREE.Triangle[] = [];
    for (let i = 0; i < index.count; i += 3) { const three = [0, 1, 2].map((k) => index.getX(i + k)); if (three.every((v) => held(v, finger) < 0.4)) palm.push(new THREE.Triangle(...(three.map((v) => now[v]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]))); }
    const near = new THREE.Vector3(), out = new THREE.Vector3();
    for (const digit of [2, 3, 4]) {
      const tip = now.filter((_, i) => i % 6 === 0 && held(i, (bone) => bone === digit * 3 + 3) > 0.9);
      const away = tip.map((point) => {
        let least = Infinity, side = 1;
        for (const triangle of palm) { const far = triangle.closestPointToPoint(point, near).distanceTo(point); if (far < least) { least = far; side = triangle.getNormal(out).dot(near.sub(point)) > 0 ? -1 : 1; } }
        return least * side;
      });
      expect(Math.min(...away)).toBeGreaterThan(-0.002);
      expect(Math.min(...away)).toBeLessThan(0.004);
    }
  });

  it('gets darker between her fingers only as she closes them', () => {
    const hand = new Hand(false), { closed } = hand as unknown as { closed: { value: number } }, shade = hand.skin.geometry.getAttribute('shade');
    expect(Array.from({ length: shade.count }, (_, i) => shade.getX(i)).every((much) => much >= 0 && much < 0.9)).toBe(true);
    for (let digit = 0; digit < 5; digit++) hand.bend(digit, [0.3, 0.4, 0.3], 0);
    hand.settle();
    expect(closed.value).toBe(0);
    close(hand);
    expect(closed.value).toBeGreaterThan(0.95);
  });
});

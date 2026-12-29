import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import data from '../src/assets/body/body.bin?inline';
import { Body } from '../src/render/body';

const body = new Body(new THREE.Group(), data), names = [...body.bones.keys()], shape = body.geometry('boots');

/** The points of her boots on one side, moved over to her right one, with the bones that hold them, called what they are there. */
function pointsOf(side: 1 | -1) {
  const place = shape.getAttribute('position'), index = shape.getAttribute('skinIndex'), weight = shape.getAttribute('skinWeight');
  return Array.from({ length: place.count }, (_, i) => i).filter((i) => place.getX(i) * side > 0).map((i) => ({
    at: new THREE.Vector3(place.getX(i) * side, place.getY(i), place.getZ(i)),
    holds: new Map([0, 1, 2, 3].filter((k) => weight.getComponent(i, k) > 0).map((k) => {
      const name = names[index.getComponent(i, k)]!;
      return [side > 0 ? name : name.replace(/_[lr]$/, (end) => (end === '_r' ? '_l' : '_r')), weight.getComponent(i, k)];
    })),
  }));
}

describe('her boots', () => {
  it('go along with both legs alike', () => {
    const right = pointsOf(1), left = pointsOf(-1);
    expect(left.length).toBe(right.length);
    for (const { at, holds } of right) {
      // Points that lie in the same place can belong to different faces, but the same bones have to hold them.
      const twins = left.filter((other) => other.at.distanceTo(at) < 0.0004);
      expect(twins.length).toBeGreaterThan(0);
      const apart = Math.min(...twins.map((twin) => Math.max(...[...holds].map(([name, share]) => Math.abs(share - (twin.holds.get(name) ?? 0))))));
      expect(apart).toBeLessThan(0.02);
    }
  });

  it('stand flat on the ground', () => {
    shape.computeBoundingBox();
    expect(Math.abs(shape.boundingBox!.min.y)).toBeLessThan(0.003);
  });

  it('have a place for all of their gold on either side', () => {
    const { boot, guard, rim, wings, emblem } = body.size.boots, inside = (box: typeof guard, u: number, v: number) => [box.left + (box.right - box.left) * u, box.low + (box.high - box.low) * v] as const;
    const places = [inside(boot, 0.5, 0.5), inside(boot, 0.2, 0.9), inside(boot, 0.98, 0.02), ...rim, ...wings.flatMap((wing) => [inside(wing, 0, 1), inside(wing, 1, 0.05), inside(wing, 1, 1)]), inside(emblem, 0.5, 1), inside(emblem, 0.5, 0), inside(emblem, 1, 0.502)];
    const at = new THREE.Vector3();
    for (const side of [1, -1]) {
      const cloth = body.onPicture('boots', side);
      for (const [u, v] of places) {
        cloth(u, v, 0, at);
        expect(at.x * side).toBeGreaterThan(0);
        expect(at.y).toBeLessThan(0.66);
      }
    }
  });
});

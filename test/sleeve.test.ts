import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cuffAt } from '../src/render/garb';
import type { Hand } from '../src/render/hand';
import { wristShares } from '../src/render/jointedHand';
import { Sleeve } from '../src/render/sleeve';
import type { Ray, Touch } from '../src/render/surfaceRay';

const MIDDLE = -0.002, THICK = 0.018, WIDE = 45;
/** Her arm as a plain tube, whose skin bends at the wrist the way that of her hand does. */
function arm() {
  const palm = new THREE.Bone(), root = new THREE.Bone(), material = new THREE.MeshBasicMaterial();
  palm.position.set(0, MIDDLE, -0.015);
  root.add(palm);
  root.updateMatrixWorld(true);
  const hand = { middle: MIDDLE, palm, bones: [palm], skin: { skeleton: new THREE.Skeleton([palm, root]) } }, tube: Ray = () => ({ distance: THICK }) as Touch;
  const sleeve = new Sleeve(hand as unknown as Hand, { material, place: () => [0, 0] }, tube);
  /** Where a place on her skin is, by the way round from the back of her hand and along her arm. */
  const skin = (angle: number, z: number) => {
    const at = new THREE.Vector3(-Math.sin(angle) * THICK, MIDDLE + Math.cos(angle) * THICK, z), shares = wristShares(z);
    const bent = (part: number) => at.clone().sub(palm.position).applyQuaternion(new THREE.Quaternion().slerp(palm.quaternion, part)).add(palm.position);
    return bent(0).multiplyScalar(shares.arm).addScaledVector(bent(0.5), shares.heel).addScaledVector(bent(1), shares.palm);
  };
  const point = (i: number, name = 'position') => new THREE.Vector3().fromBufferAttribute(sleeve.mesh.geometry.getAttribute(name), i);
  return { palm, sleeve, skin, point };
}
const BENDS = [[-0.4, 0], [0, 0], [0.45, 0], [0.45, 0.4], [0.75, -0.15], [1.15, 0.1]] as const;

describe('her sleeve in first person', () => {
  it.each(BENDS)('lets no skin through with her wrist %f up and %f aside', (up, aside) => {
    const { palm, sleeve, skin, point } = arm();
    palm.rotation.set(up, aside, 0);
    sleeve.update();
    const cloth = Array.from({ length: sleeve.mesh.geometry.getAttribute('position').count - WIDE * 3 }, (_, i) => ({ at: point(i + WIDE * 3), out: point(i + WIDE * 3, 'normal') }));
    let out = -Infinity;
    for (let angle = -Math.PI; angle < Math.PI; angle += 0.2) for (let z = (2.06 - cuffAt(angle)) * 0.25 + 0.002; z < 0.04; z += 0.004) {
      const at = skin(angle, z), near = cloth.reduce((a, b) => (a.at.distanceToSquared(at) < b.at.distanceToSquared(at) ? a : b));
      out = Math.max(out, at.sub(near.at).dot(near.out));
    }
    expect(out).toBeLessThan(-0.0005);
  });

  it('keeps an even edge as her wrist bends back', () => {
    const { palm, sleeve, point } = arm();
    /** The sharpest corner in the hem on the back of her hand, but for its point. */
    const sharpest = () => {
      const hem = Array.from({ length: 23 }, (_, i) => point(WIDE * 2 + 11 + i));
      return Math.max(...hem.slice(1, -1).map((at, i) => (i === 10 ? 0 : at.clone().sub(hem[i]!).angleTo(hem[i + 2]!.clone().sub(at)))));
    };
    const straight = sharpest();
    palm.rotation.set(1.1, 0, 0);
    sleeve.update();
    expect(sharpest()).toBeLessThan(0.35);
    expect(straight).toBeLessThan(0.3);
  });

  it('takes what lies on it along', () => {
    const { palm, sleeve, point } = arm(), spot = WIDE * 12 + 25, at = point(spot);
    palm.rotation.set(0, 0, 0);
    sleeve.update();
    const rest = point(spot);
    palm.rotation.set(0.9, 0, 0);
    sleeve.update();
    expect(sleeve.carry(rest.clone()).distanceTo(point(spot))).toBeLessThan(0.0012);
    expect(rest.distanceTo(point(spot))).toBeGreaterThan(0.002);
    expect(at.distanceTo(rest)).toBeLessThan(1e-9);
  });
});

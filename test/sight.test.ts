import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { joined, Sight } from '../src/render/sight';
import { segmentVsSolid } from '../src/sim/collision';
import { arena, mews, type Room } from '../src/sim/room';

const LIGHT = new THREE.Vector3(9, 11, -13).normalize();

function from(room: Room, eye: THREE.Vector3, to: THREE.Vector3): Sight {
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 400);
  camera.position.copy(eye);
  camera.lookAt(to);
  camera.updateMatrixWorld();
  const sight = new Sight(room, LIGHT);
  sight.look(camera);
  return sight;
}

describe('who is drawn', () => {
  const eye = new THREE.Vector3(12, 1.6, 17);

  it('draws those in view and leaves out those behind you', () => {
    const sight = from(arena, eye, new THREE.Vector3(12, 1.6, 0));
    expect(sight.of({ x: 12, y: 0, z: 5 })).toBe('seen');
    // The light comes from ahead here, so shadows behind you fall further away.
    expect(sight.of({ x: 12, y: 0, z: 25 })).toBe('none');
  });

  it('keeps the shadow of someone behind you that falls into view', () => {
    const sight = from(arena, new THREE.Vector3(5, 1.6, -5), new THREE.Vector3(-5, 0, 10));
    expect(sight.of({ x: 8, y: 2, z: -9 })).toBe('shade');
  });

  it('leaves out those behind the tower', () => {
    const sight = from(arena, new THREE.Vector3(0, 1.6, 13), new THREE.Vector3(0, 1.6, 0));
    expect(sight.of({ x: 0, y: 0, z: -18 })).not.toBe('seen');
    expect(sight.of({ x: 9, y: 0, z: -10 })).toBe('seen');
  });

  it.each([['castle', arena], ['mews', mews]] as const)('never hides anyone with a clear line to them (%s)', (_, room) => {
    let hidden = 0, seen = 0;
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const { max } = room.solids[0]!;
    const inside = (p: THREE.Vector3) => room.solids.some((s) => segmentVsSolid(p, p, s) !== null);
    for (let n = 0; n < 3000; n++) {
      const place = (y: number) => new THREE.Vector3((random() * 2 - 1) * (max.x - 1), y, (random() * 2 - 1) * (max.z - 1));
      const at = place(random() * 5 + 1.6), feet = place(random() * 4);
      if (inside(at) || at.distanceTo(feet) < 2) continue;
      const clear = Array.from({ length: 12 }, () => new THREE.Vector3(feet.x + (random() - 0.5) * 2.4, feet.y + random() * 2.2, feet.z + (random() - 0.5) * 2.4))
        .some((p) => room.solids.every((s) => segmentVsSolid(at, p, s) === null));
      if (from(room, at, feet.clone().setY(feet.y + 1)).of(feet) === 'seen') seen++;
      else {
        hidden++;
        expect(clear).toBe(false);
      }
    }
    expect(hidden).toBeGreaterThan(100);
    expect(seen).toBeGreaterThan(100);
  });

  it('joins boxes without filling anything between them', () => {
    const volume = (solids: { min: THREE.Vector3Like; max: THREE.Vector3Like }[]) => solids.reduce((sum, { min, max }) => sum + (max.x - min.x) * (max.y - min.y) * (max.z - min.z), 0);
    expect(joined(mews.solids).length).toBeLessThan(mews.solids.length);
    expect(volume(joined(mews.solids))).toBeLessThanOrEqual(volume(mews.solids) + 1e-6);
  });
});

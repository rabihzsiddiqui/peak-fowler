import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { leadsTo } from '../src/render/wind';

describe('the wind of a dash', () => {
  const camera = new THREE.PerspectiveCamera(68, 16 / 9);
  const look = (yaw: number, pitch = 0) => {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    return leadsTo({ x: 0, y: 0, z: -1 }, camera);
  };

  it('streams from the point he is heading for', () => {
    const { x, y, ahead } = look(0);
    expect([x, y, ahead]).toEqual([expect.closeTo(0), expect.closeTo(0), true]);
    expect(look(0.3).x).toBeGreaterThan(0.2);
    expect(look(0, -0.3).y).toBeGreaterThan(0.2);
  });

  it('streams the other way when seen from in front, and never from too far off', () => {
    expect(look(Math.PI)).toMatchObject({ x: expect.closeTo(0), ahead: false });
    for (let yaw = -3; yaw < 3; yaw += 0.1) expect(Math.abs(look(yaw).x)).toBeLessThanOrEqual(2);
  });
});

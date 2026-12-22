import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { advance, newChange, pathOf } from '../src/render/change';

const open = { left: 1.6, right: 1.6, ahead: 1.6, behind: 1.6, above: 1.6 };

/** Which way the head points a quarter of the way through the tumble, and how far round it has gone at the end. */
function tumble(drift: { x: number; z: number }, space = open) {
  const change = newChange();
  advance(change, true, true, drift, space, 0.01);
  change.amount = 0.33;
  const head = new THREE.Vector3(0, 1, 0).applyQuaternion(pathOf('kestrel', change).spin);
  change.amount = 1;
  return { head, end: Math.abs(pathOf('kestrel', change).spin.w) };
}

describe('changing form on the move', () => {
  it('tips over in the direction of travel and comes full circle', () => {
    for (const [x, z] of [[0, -8], [0, 8], [-8, 0], [8, 0]] as const) {
      const { head, end } = tumble({ x, z });
      expect(head.x * x + head.z * z).toBeGreaterThan(5);
      expect(end).toBeCloseTo(1);
    }
  });

  it('does not tumble when standing still or into a wall', () => {
    expect(tumble({ x: 0, z: 0 }).head.y).toBeCloseTo(1);
    expect(tumble({ x: 8, z: 0 }, { ...open, right: 0.4 }).head.y).toBeCloseTo(1);
  });

  it('keeps going the same way when changing back', () => {
    const change = { ...newChange(), amount: 1 };
    advance(change, false, true, { x: 8, z: 0 }, open, 0.01);
    change.amount = 0.7;
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(pathOf('kestrel', change).spin).x).toBeGreaterThan(0.5);
  });
});

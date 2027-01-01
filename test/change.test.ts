import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HunterId } from '../src/sim/arsenal';
import { advance, newChange, pathOf } from '../src/render/change';

const open = { left: 1.6, right: 1.6, ahead: 1.6, behind: 1.6, above: 1.6, headroom: 3.2 };

/** Which way the head points a quarter of the way through the tumble, and how far round it has gone at the end. */
function tumble(drift: { x: number; z: number }, space = open, hunter: HunterId = 'tusk', grounded = false) {
  const change = newChange();
  advance(change, hunter, true, grounded, drift, space, 0.01);
  change.amount = 0.33;
  const head = new THREE.Vector3(0, 1, 0).applyQuaternion(pathOf(hunter, change).spin);
  change.amount = 1;
  return { head, end: Math.abs(pathOf(hunter, change).spin.w) };
}

describe('changing form on the move', () => {
  it('tips Tusk over in the direction of travel in the air, and comes full circle', () => {
    for (const [x, z] of [[0, -8], [0, 8], [-8, 0], [8, 0]] as const) {
      const { head, end } = tumble({ x, z });
      expect(head.x * x + head.z * z).toBeGreaterThan(5);
      expect(end).toBeCloseTo(1);
    }
  });

  it('does not tumble when standing still or into a wall', () => {
    expect(tumble({ x: 0, z: 0 }, open, 'kestrel').head.y).toBeCloseTo(1);
    expect(tumble({ x: 8, z: 0 }, { ...open, right: 0.4 }, 'kestrel').head.y).toBeCloseTo(1);
  });

  it('has Tusk pounce from the ground, and only go head over heels backwards', () => {
    for (const [x, z] of [[0, 0], [0, -8], [8, 0], [-6, -6]] as const) expect(tumble({ x, z }, open, 'tusk', true).head.y).toBeCloseTo(1);
    expect(tumble({ x: 0, z: 8 }, open, 'tusk', true).head.z).toBeGreaterThan(0.5);
  });

  it('lets Kestrel leap forwards without a flip, and roll sideways on a diagonal', () => {
    expect(tumble({ x: 0, z: -8 }, open, 'kestrel').head.y).toBeCloseTo(1);
    const { head } = tumble({ x: 6, z: -6 }, open, 'kestrel');
    expect(head.x).toBeGreaterThan(0.5);
    expect(head.z).toBeCloseTo(0);
  });

  it('turns once forwards out of a dive when Kestrel changes back in the air', () => {
    const change = { ...newChange(), amount: 1 };
    advance(change, 'kestrel', false, false, { x: 0, z: -8 }, open, 0.01);
    const pitches = [1, 0.8, 0.6, 0.4, 0.2, 0].map((amount) => pathOf('kestrel', { ...change, amount }).pitch);
    expect(pitches).toEqual([...pitches].sort((a, b) => b - a));
    expect(pitches[0]).toBeCloseTo(-Math.PI / 2);
    expect(pitches.at(-1)).toBeCloseTo(-Math.PI * 2);
  });

  it('keeps going the same way when changing back', () => {
    const change = { ...newChange(), amount: 1 };
    advance(change, 'kestrel', false, true, { x: 8, z: 0 }, open, 0.01);
    change.amount = 0.7;
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(pathOf('kestrel', change).spin).x).toBeGreaterThan(0.5);
  });
});

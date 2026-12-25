import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { advance, type Change, jumpTimes, newChange, pathOf } from '../src/render/change';
import { armOf, chestOf, flightOf, headingOf, legOf, stretchOf } from '../src/render/tuskChange';

const open = { left: 1.6, right: 1.6, ahead: 1.6, behind: 1.6, above: 1.6, headroom: 3.2 }, dt = 1 / 120;
const WAYS = [[0, 0], [0, -8], [8, 0], [-8, 0], [6, -6], [0, 8]] as const;

/** Everything that places him at one moment. Metres and radians, all in one row. */
function poseOf(change: Change): number[] {
  const { height, pitch, spin, size } = pathOf('tusk', change), chest = chestOf(change);
  const head = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), pitch).applyQuaternion(spin);
  return [height, ...head, size, headingOf(change), ...Object.values(chest), stretchOf(change), ...[-1, 1].flatMap((side) => [...Object.values(armOf(change, side)), ...Object.values(legOf(change, side, pitch))])];
}

/** Every moment of a whole change. `then` can do something else on the way. */
function play(inForm: boolean, [x, z]: readonly [number, number], grounded: boolean, then = (_: number) => ({ inForm, grounded, x, z })) {
  const change = { ...newChange(), amount: inForm ? 0 : 1 }, moments: Change[] = [];
  for (let i = 0; i < 160; i++) {
    const now = then(i * dt);
    advance(change, 'tusk', now.inForm, now.grounded, { x: now.x, z: now.z }, open, dt);
    moments.push({ ...change });
  }
  return moments;
}

/** The furthest anything moves from one moment to the next. */
function jerk(moments: Change[]): number {
  const poses = moments.map(poseOf);
  return Math.max(...poses.slice(1).map((pose, i) => Math.max(...pose.map((v, j) => Math.abs(v - poses[i]![j]!)))));
}

describe('Tusk jumping into his boar and out of it', () => {
  it('crouches, springs well off the ground and comes back down on it', () => {
    const heights = play(true, [0, 0], true).filter(({ amount }) => amount < 1).map((change) => ({ at: change.amount, height: pathOf('tusk', change).height }));
    const crouch = Math.min(...heights.filter(({ at }) => at < 0.15).map(({ height }) => height)), top = Math.max(...heights.map(({ height }) => height));
    expect(crouch).toBeLessThan(0.75);
    expect(top).toBeGreaterThan(1.4);
    expect(heights.at(-1)!.height).toBeCloseTo(0.55, 1);
    const { off, down } = jumpTimes(true);
    for (const change of play(true, [0, 0], true)) {
      const time = change.amount * 0.8;
      if (Math.abs(time - off) > 0.02 && Math.abs(time - down) > 0.02) expect(flightOf(change, 0.8).aloft).toBe(time > off && time < down);
    }
  });

  it('keeps his feet on the ground while he crouches and as he lands', () => {
    for (const [inForm, from, to] of [[true, 0.03, 0.15], [false, 0.76, 0.98]] as const) {
      for (const change of play(inForm, [0, 0], true)) {
        const at = inForm ? change.amount : 1 - change.amount;
        if (at < from || at > to) continue;
        const { height, pitch, size } = pathOf('tusk', change);
        for (const side of [-1, 1]) {
          const { hip, knee } = legOf(change, side, pitch), thigh = hip + pitch;
          const ankle = height - size * (0.43 * Math.cos(thigh) + 0.4 * Math.cos(thigh + knee));
          expect(Math.abs(ankle - 0.12)).toBeLessThan(0.05);
        }
      }
    }
  });

  it('swings one arm ahead of the other, back first and then up past his head', () => {
    const moments = play(true, [0, 0], true), swings = (side: number) => moments.map((change) => armOf(change, side).swing);
    const right = swings(1), left = swings(-1);
    expect(Math.min(...right)).toBeLessThan(-0.8);
    expect(Math.max(...right)).toBeGreaterThan(2.5);
    expect(Math.max(...right.map((swing, i) => Math.abs(swing - left[i]!)))).toBeGreaterThan(0.5);
    expect(right.indexOf(Math.max(...right))).toBeLessThan(left.indexOf(Math.max(...left)));
  });

  it('moves smoothly whichever way he goes, and begins and ends the same', () => {
    for (const inForm of [true, false]) {
      const ends: number[][] = [];
      for (const way of WAYS) {
        for (const grounded of [true, false]) {
          const moments = play(inForm, way, grounded);
          expect(jerk(moments), `${inForm} ${way} ${grounded}`).toBeLessThan(0.4);
          const last = moments.at(-1)!;
          ends.push([pathOf('tusk', last).height, ...[-1, 1].flatMap((side) => Object.values(armOf(last, side)))]);
        }
      }
      for (const end of ends) end.forEach((v, i) => expect(v).toBeCloseTo(ends[0]![i]!, 1));
    }
  });

  it('does not jump when he turns back halfway, sets off late or leaves the ground late', () => {
    const stories: ((time: number) => { inForm: boolean; grounded: boolean; x: number; z: number })[] = [
      (time) => ({ inForm: time < 0.35 || time > 0.6, grounded: true, x: 0, z: -8 }),
      (time) => ({ inForm: time < 0.35, grounded: false, x: 0, z: 0 }),
      (time) => ({ inForm: true, grounded: true, x: 0, z: time < 0.07 ? 0 : -8 }),
      (time) => ({ inForm: true, grounded: true, x: 0, z: time < 0.07 ? 0 : 8 }),
      (time) => ({ inForm: true, grounded: time < 0.06, x: 0, z: 0 }),
    ];
    for (const story of stories) expect(jerk(play(true, [0, 0], true, story))).toBeLessThan(0.4);
  });

  it('turns towards the side he runs to', () => {
    const middle = (x: number, z: number, inForm = true) => headingOf(play(inForm, [x, z], true).find(({ amount }) => Math.abs(amount - 0.5) < 0.02)!);
    expect(middle(8, 0)).toBeGreaterThan(1);
    expect(middle(-8, 0)).toBeLessThan(-1);
    expect(middle(8, 0, false)).toBeGreaterThan(1);
    expect(middle(0, -8)).toBeCloseTo(0);
    expect(middle(0, 0)).toBe(0);
  });
});

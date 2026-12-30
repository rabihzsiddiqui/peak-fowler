import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Body } from '../src/render/body';
import { newChange } from '../src/render/change';
import { Fighter, type Style } from '../src/render/fighter';
import type { Motion } from '../src/render/figure';
import type { HandPose } from '../src/render/limbs';
import type { Stance } from '../src/render/stance';
import { handAround, windOf, type Windup, woundUp } from '../src/render/windup';
import type { Swing } from '../src/render/swing';
import type { Player } from '../src/sim/game';

const stance = (arm: number, chest: number): Stance => ({ right: [arm, 0, 0, 1], left: [arm, 0, 0, 1], body: [0, chest, 0, 0] });
const hand = (roll: number): HandPose => ({ roll, wrist: 0, thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0, palm: 1 });
const grasp = { call: hand(0), hold: hand(1), knead: [0.2, 0.1] as [number, number] };
const CHARGE: Windup = {
  call: stance(0, 0), hold: stance(-0.5, -0.8), full: stance(-0.7, -1),
  knead: { right: [0.1, 0, 0, 0], left: [0, 0, 0, 0.1] },
  hands: { right: grasp, left: grasp },
  effort: { shake: 0.02, heave: 0.5, brace: 0.15 },
};

describe('how hunters gather light for a charged Bolt', () => {
  it('leaves a tap alone', () => {
    expect(windOf(0.05, 0)).toEqual({ begun: 0, closed: 0, grown: 0, strain: 0 });
  });

  it('gets harder to hold up to a full charge, and harder still beyond it', () => {
    const strain = [0.3, 0.6, 0.8, 1].map((charge) => windOf(charge, 0).strain).concat(windOf(1, 0.5).strain, windOf(1, 1).strain);
    expect(strain).toEqual([...strain].sort((a, b) => a - b));
    expect(strain.at(-1)).toBeCloseTo(1);
    expect(windOf(1, 1).grown).toBeCloseTo(1);
  });

  it('calls the light first, and then closes the hands around it', () => {
    const early = windOf(0.28, 0), late = windOf(0.62, 0);
    expect(woundUp(CHARGE, early, 0).body[1]).toBeCloseTo(0, 1);
    expect(handAround(grasp, 'roll', early, 0)).toBeCloseTo(0, 1);
    expect(woundUp(CHARGE, late, 0).body[1]).toBeLessThan(-0.75);
    expect(handAround(grasp, 'roll', late, 0)).toBeCloseTo(1);
  });

  it('turns the light over only once it is in their hands', () => {
    const swing = (charge: number) => woundUp(CHARGE, windOf(charge, 0), 1).right[0] - woundUp(CHARGE, windOf(charge, 0), -1).right[0];
    expect(swing(0.2)).toBe(0);
    expect(swing(1)).toBeCloseTo(0.2);
  });
});

describe('a whole body charging a Bolt', () => {
  const gait = { cycle: 3, ahead: 0.36, behind: 0.44, push: 0.11, swing: [[0.18, -0.22, 0.95], [0.4, 0.2, 1.5], [0.62, 0.66, 1.4], [0.84, 0.62, 0.75]] as [number, number, number][] };
  const moves = { idle: stance(0.8, 0), ready: stance(1.2, 0), charge: CHARGE, strike: stance(1.6, 0.4), recover: 10 };
  const arms: Swing = { ahead: [0.95, 0, 0, 1.6], past: [0, 0, 0, 1.3], behind: [-0.95, 0, 0, 1.5], bends: 0.2, trails: 0.1, shoulder: { ahead: 0.3, up: 0.1 } };
  const STYLE: Style = {
    feet: { wide: 0.2, lead: 0.2, out: 0.3 }, gaits: { run: gait, strafe: gait, back: gait }, run: { narrow: 0.055, lean: 0.3, bounce: 0.035, roll: 0.06, arms },
    restless: { pace: 2, sway: 0.02, bob: 0.01 }, sprint: [0, 0, 0, 0], own: { hanging: [0, 0, 0, 0], arms }, beat: { up: [0, 0, 0, 0], down: [0, 0, 0, 0] }, casts: { bolt: moves, ember: moves, ray: moves },
  };
  const start = () => {
    const places: Record<string, [number, number, number]> = { pelvis: [0, 0.95, 0], spine_01: [0, 1.05, 0], spine_02: [0, 1.15, 0], spine_03: [0, 1.25, 0], neck_01: [0, 1.45, 0], head: [0, 1.55, 0] };
    for (const [s, x] of [['l', -0.1], ['r', 0.1]] as const) Object.assign(places, { [`thigh_${s}`]: [x, 0.92, 0], [`calf_${s}`]: [x, 0.5, -0.03], [`foot_${s}`]: [x, 0.1, 0] });
    const body = {
      bones: new Map(Object.keys(places).map((name) => [name, new THREE.Object3D()])),
      rest: new Map(Object.entries(places).map(([name, at]) => [name, { start: new THREE.Vector3(...at), end: new THREE.Vector3(...at) }])),
    } as unknown as Body;
    const fighter = new Fighter(body, STYLE, 'kestrel');
    let time = 0;
    const step = (charge: number, over = 0, pitch = 0) => {
      time += 1 / 60;
      fighter.update({ spell: 'bolt', charge, over, grounded: true, airJumps: 0 } as Player, { time, dt: 1 / 60, stride: 0, drift: new THREE.Vector3(), pitch, change: newChange() } as Motion);
      return fighter.arms.map(({ pose }) => ({ ...pose }));
    };
    return { fighter, step };
  };

  it('moves without a jerk from the first moment to a full charge', () => {
    const { step } = start();
    for (let i = 0; i < 60; i++) step(0);
    let last = step(0), most = 0;
    for (let i = 1; i <= 80; i++) {
      const now = step(Math.min(1, i / 54), Math.max(0, Math.min(1, (i - 54) / 24)));
      now.forEach((pose, a) => (['swing', 'splay', 'twist', 'elbow'] as const).forEach((part) => (most = Math.max(most, Math.abs(pose[part] - last[a]![part])))));
      last = now;
    }
    expect(most).toBeLessThan(0.25);
  });

  it('never stands still while it holds the light', () => {
    const { step } = start();
    for (let i = 0; i < 90; i++) step(1, 1);
    const swings = Array.from({ length: 180 }, () => step(1, 1)[1]!.swing);
    expect(Math.max(...swings) - Math.min(...swings)).toBeGreaterThan(0.15);
  });

  it('keeps the light by the body wherever they look, and aims again once it is thrown', () => {
    const { fighter, step } = start();
    for (let i = 0; i < 90; i++) step(1, 0, 0.9);
    expect(fighter.hug).toBeGreaterThan(0.95);
    expect(fighter.arms[1]!.base.angleTo(new THREE.Quaternion())).toBeLessThan(0.1);
    fighter.cast('bolt', 1);
    for (let i = 0; i < 8; i++) step(0, 0, 0.9);
    expect(fighter.hug).toBeLessThan(0.2);
    expect(fighter.arms[1]!.base.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.6);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { newChange } from '../src/render/change';
import { Fighter } from '../src/render/fighter';
import type { Motion } from '../src/render/figure';
import { Hurler } from '../src/render/hurl';
import { Arm, type HandPose } from '../src/render/limbs';
import { LOB } from '../src/render/lob';
import { STYLE } from '../src/render/tusk';
import { HURL } from '../src/render/tuskHurl';
import { EMBER, type SpellId, SPELLS } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

const DT = 1 / 60;
const BONES = ['head', 'neck_01', 'spine_01', 'spine_03', 'upperarm_l', 'upperarm_r', 'lowerarm_r'] as const;
const HAND: HandPose = { roll: -1.7, wrist: 0.17, thumb: 0.1, index: 0.34, middle: 0.36, ring: 0.4, pinky: 0.46, palm: 1 };

interface Doing {
  spell?: SpellId;
  charge?: number;
  /** Metres a second to his right and ahead, and up while he is in the air. */
  aside?: number;
  ahead?: number;
  rising?: number;
  pitch?: number;
  /** He has jumped again in the air. */
  again?: boolean;
}

/** Tusk with his real bones, one frame at a time. */
function start() {
  const root = new THREE.Group(), body = new Body(root, tuskData), fighter = new Fighter(body, STYLE, 'tusk'), arms = [-1, 1].map((side) => new Arm(body, side));
  let time = 0, stride = 0;
  const step = ({ spell = 'ember', charge = 0, aside = 0, ahead = 0, rising, pitch = 0, again }: Doing = {}) => {
    time += DT;
    stride += Math.hypot(aside, ahead) * DT;
    const p = { spell, charge, over: 0, grounded: rising === undefined, airJumps: again ? 1 : 0 } as Player;
    fighter.update(p, { time, dt: DT, stride, drift: new THREE.Vector3(aside, rising ?? 0, -ahead), pitch, change: newChange() } as Motion);
    const hands = [fighter.loosen(HAND), fighter.gesture(HAND)];
    arms.forEach((arm, i) => arm.pose(fighter.arms[i]!.pose, hands[i]!, 0, fighter.arms[i]!.base));
    root.updateMatrixWorld(true);
    const at = Object.fromEntries(BONES.map((name) => [name, new THREE.Vector3().setFromMatrixPosition(body.bones.get(name)!.matrixWorld)])) as Record<(typeof BONES)[number], THREE.Vector3>;
    const palms = arms.map((arm, i) => arm.palm.clone().multiplyScalar(1.35).applyMatrix4(body.bones.get(i ? 'hand_r' : 'hand_l')!.matrixWorld));
    const faces = arms[1]!.back.clone().negate().applyQuaternion(body.bones.get('hand_r')!.getWorldQuaternion(new THREE.Quaternion()));
    return { at, free: palms[0]!, fire: palms[1]!, faces, turns: fighter.arms.flatMap(({ pose }, i) => [pose.swing, pose.splay, pose.twist, pose.elbow, hands[i]!.roll, hands[i]!.wrist]) };
  };
  type Seen = ReturnType<typeof step>;
  return {
    fighter,
    step,
    /** Stands there for a second and a half, and then charges up to this much. Returns every frame of the charge. */
    charge(to: number, doing: Doing = {}): Seen[] {
      for (let i = 0; i < 90; i++) step(doing);
      return Array.from({ length: Math.round((to * EMBER.chargeTime) / DT) }, (_, i) => step({ ...doing, charge: Math.min(1, ((i + 1) * DT) / EMBER.chargeTime) }));
    },
    /** Throws what he has, and returns every frame of the next so many seconds. */
    cast(charge: number, seconds = 0.9, doing: Doing = {}): Seen[] {
      fighter.cast('ember', charge);
      return Array.from({ length: Math.round(seconds / DT) }, () => step(doing));
    },
  };
}

/** How far a point is from the line between two others. */
function away(from: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const line = new THREE.Line3(a, b);
  return line.closestPointToPoint(from, true, new THREE.Vector3()).distanceTo(from);
}

/** Makes sure that a flame this long doesn't touch him. It bends away from where he goes. */
function burnsClear({ at, fire }: ReturnType<ReturnType<typeof start>['step']>, long: number, { aside = 0, ahead = 0, rising = 0 }: Doing): void {
  const wind = new THREE.Vector3(-aside, -rising, ahead).multiplyScalar(0.084);
  const way = new THREE.Vector3(0, 1, 0).add(wind.multiplyScalar(1.35 / (1.35 + wind.length()))).normalize();
  for (let up = 0; up <= long; up += 0.05) {
    const flame = fire.clone().addScaledVector(way, up);
    expect(away(flame, at.neck_01, at.head)).toBeGreaterThan(0.2);
    expect(away(flame, at.spine_01, at.spine_03)).toBeGreaterThan(0.26);
    if (up > 0.05) expect(away(flame, at.upperarm_r, at.lowerarm_r)).toBeGreaterThan(0.1);
  }
}

const MOVES: [string, Doing][] = [
  ['standing', {}], ['running', { ahead: 8 }], ['going left', { aside: -8 }], ['going right', { aside: 8 }], ['backing away', { ahead: -8 }],
  ['jumping', { rising: 7 }], ['falling', { rising: -9 }], ['looking up', { pitch: 0.7 }], ['looking down', { pitch: -0.7 }],
];

describe('how Tusk charges and hurls Ember, seen from outside', () => {
  it.each(MOVES)('keeps the fire off himself %s', (_, doing) => {
    const tusk = start(), frames = [...tusk.charge(1, doing), ...Array.from({ length: 30 }, () => tusk.step({ ...doing, charge: 1 }))];
    const thrown = tusk.cast(1, LOB.release, doing);
    frames.push(...thrown);
    frames.forEach((frame, i) => burnsClear(frame, 0.25 + 0.75 * Math.min(1, i / 60), doing));
  });

  it.each(MOVES)('carries a small flame off himself %s, with the palm under it', (_, doing) => {
    const tusk = start();
    for (let i = 0; i < 90; i++) tusk.step(doing);
    for (let i = 0; i < 60; i++) {
      const frame = tusk.step(doing);
      burnsClear(frame, 0.32, doing);
      expect(frame.faces.y).toBeGreaterThan(0.6);
    }
  });

  it.each([0, 8])('keeps it off himself in a second jump, going ahead at %d', (ahead) => {
    const tusk = start(), doing = { ahead, rising: 3 };
    for (let i = 0; i < 60; i++) tusk.step(doing);
    for (let i = 0; i < 40; i++) {
      const frame = tusk.step({ ...doing, rising: 7 - i * 0.3, again: true });
      burnsClear(frame, 0.32, doing);
      expect(frame.faces.y).toBeGreaterThan(0.45);
    }
  });

  it('holds a full charge up beside his head, with the palm under it', () => {
    const { fire, faces, at } = start().charge(1).at(-1)!;
    expect(fire.y).toBeGreaterThan(at.head.y);
    expect(fire.x).toBeGreaterThan(at.head.x + 0.4);
    expect(faces.y).toBeGreaterThan(0.9);
  });

  it.each([-0.6, 0, 0.6])('points his other claw at the target, %f radians up', (pitch) => {
    const { free, at } = start().charge(1, { pitch }).at(-1)!;
    const arm = free.clone().sub(at.upperarm_l).normalize();
    expect(arm.angleTo(new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch)))).toBeLessThan(0.4);
  });

  it.each([0, 1])('lets go of a charge of %d ahead of him, on the way forwards and over the top', (charge) => {
    const tusk = start(), last = tusk.charge(Math.max(charge, 0.05)).at(-1)!;
    const frames = tusk.cast(charge), i = Math.round(LOB.release / DT) - 1, let_go = frames[i]!, before = frames[i - 1]!, after = frames[i + 4]!;
    expect(let_go.fire.z).toBeLessThan(let_go.at.head.z - 0.3);
    expect(let_go.fire.y).toBeGreaterThan(let_go.at.upperarm_r.y + 0.15);
    // Faster the harder he throws it.
    expect((before.fire.z - let_go.fire.z) / DT).toBeGreaterThan(charge ? 9 : 4);
    expect(after.fire.y).toBeLessThan(let_go.fire.y - 0.3);
    expect(last.fire.z).toBeGreaterThan(let_go.fire.z);
  });

  it('puts his whole body into a charged one', () => {
    const turned = (charge: number) => {
      const tusk = start();
      tusk.charge(Math.max(charge, 0.05));
      const seen = tusk.cast(charge).map(({ at }) => at.upperarm_l.z - at.upperarm_r.z);
      return Math.max(...seen) - Math.min(...seen);
    };
    expect(turned(1)).toBeGreaterThan(turned(0) * 1.4);
  });

  it.each([0, 0.15, 0.4, 0.7, 1])('never jerks, whether he lets go at %f or not', (charge) => {
    const tusk = start(), frames = [...tusk.charge(Math.max(charge, 0.05)), ...tusk.cast(charge, 2)];
    let most = 0;
    frames.slice(1).forEach(({ fire, free, at }, i) => {
      const before = frames[i]!;
      most = Math.max(most, fire.distanceTo(before.fire), free.distanceTo(before.free));
      expect(at.head.distanceTo(before.at.head)).toBeLessThan(0.07);
    });
    // Even the hand that hurls it goes no faster than 21 metres a second.
    expect(most).toBeLessThan(0.35);
  });

  it('goes over to another spell in the middle of a throw without a jerk', () => {
    const tusk = start();
    tusk.charge(1);
    let last = tusk.cast(1, LOB.through).at(-1)!;
    for (let i = 0; i < 40; i++) {
      const now = tusk.step({ spell: 'bolt' });
      expect(now.fire.distanceTo(last.fire)).toBeLessThan(0.2);
      expect(now.free.distanceTo(last.free)).toBeLessThan(0.2);
      last = now;
    }
  });

  it('spares him the glare of his own fire, from the start of a charge until its light on the walls is gone', () => {
    const tusk = start();
    tusk.charge(0);
    expect(tusk.fighter.heaving).toBeLessThan(0.01);
    tusk.charge(0.2);
    expect(tusk.fighter.heaving).toBeGreaterThan(0.95);
    tusk.cast(1, 0.3);
    expect(tusk.fighter.heaving).toBeGreaterThan(0.95);
    const other = start();
    other.charge(1, { spell: 'bolt' });
    expect(other.fighter.heaving).toBe(0);
  });

  it('leaves him standing as before', () => {
    const calm = start(), tusk = start();
    tusk.charge(1), calm.charge(0);
    tusk.cast(1, 6);
    let rest = calm.step(), after = tusk.step();
    for (let i = 0; i < 60 + 360; i++) rest = calm.step();
    after.turns.forEach((turn, i) => expect(Math.abs(turn - rest.turns[i]!)).toBeLessThan(0.12));
  });
});

describe('what a throw is made of', () => {
  it('has its keys in order, lets go at the right moment and ends ready for the next', () => {
    for (const beats of [HURL.toss, HURL.hurl]) {
      const times = beats.map((beat) => beat.at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times[0]).toBe(0);
      expect(times).toContain(LOB.release);
      expect(times.at(-1)).toBeLessThan(SPELLS.ember.interval);
      const { at, ...end } = beats.at(-1)!;
      expect(end).toEqual(HURL.ready);
    }
  });

  it('begins from wherever he is', () => {
    const hurler = new Hurler(HURL);
    for (let i = 1; i <= 20; i++) hurler.update(i * DT, 0, i * DT, DT);
    const before = structuredClone(hurler.now);
    hurler.throw();
    hurler.update(0, 0, 20 * DT, 0);
    for (const part of ['right', 'left', 'body', 'hand', 'free', 'aim', 'legs'] as const) hurler.now[part].forEach((value, i) => expect(value).toBeCloseTo(before[part][i]!, 5));
  });
});

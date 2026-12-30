import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import bodyData from '../src/assets/body/body.bin?inline';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { newChange } from '../src/render/change';
import { Fighter, type Style } from '../src/render/fighter';
import type { Motion } from '../src/render/figure';
import { STYLE as KESTREL } from '../src/render/hero';
import { Hurler } from '../src/render/hurl';
import { Arm, type HandPose } from '../src/render/limbs';
import { LOB } from '../src/render/lob';
import { STYLE as TUSK } from '../src/render/tusk';
import { HURL } from '../src/render/tuskHurl';
import { EMBER, type SpellId, SPELLS } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

const DT = 1 / 60;
const BONES = ['head', 'neck_01', 'spine_01', 'spine_03', 'upperarm_l', 'upperarm_r', 'lowerarm_r', 'hand_r'] as const;
/** Both hunters, with the hand that they hold Ember in. */
const HUNTERS = {
  kestrel: { bones: bodyData, style: KESTREL, hand: { roll: -1.8, wrist: 0.2, thumb: 0.1, index: 0.3, middle: 0.32, ring: 0.36, pinky: 0.42, palm: 1 } },
  tusk: { bones: tuskData, style: TUSK, hand: { roll: -1.7, wrist: 0.17, thumb: 0.1, index: 0.34, middle: 0.36, ring: 0.4, pinky: 0.46, palm: 1 } },
} satisfies Record<string, { bones: string; style: Style; hand: HandPose }>;

interface Doing {
  spell?: SpellId;
  charge?: number;
  /** Metres a second to their right and ahead, and up while they are in the air. */
  aside?: number;
  ahead?: number;
  rising?: number;
  pitch?: number;
  /** They have jumped again in the air. */
  again?: boolean;
}

/** A hunter with their real bones, one frame at a time. */
function start(who: keyof typeof HUNTERS = 'tusk') {
  const { bones, style, hand } = HUNTERS[who], root = new THREE.Group(), body = new Body(root, bones), fighter = new Fighter(body, style, who), arms = [-1, 1].map((side) => new Arm(body, side));
  let time = 0, stride = 0;
  const step = ({ spell = 'ember', charge = 0, aside = 0, ahead = 0, rising, pitch = 0, again }: Doing = {}) => {
    time += DT;
    stride += Math.hypot(aside, ahead) * DT;
    const p = { spell, charge, over: 0, grounded: rising === undefined, airJumps: again ? 1 : 0 } as Player;
    fighter.update(p, { time, dt: DT, stride, drift: new THREE.Vector3(aside, rising ?? 0, -ahead), pitch, change: newChange() } as Motion);
    const hands = [fighter.loosen(hand), fighter.gesture(hand)];
    arms.forEach((arm, i) => arm.pose(fighter.arms[i]!.pose, hands[i]!, 0, fighter.arms[i]!.base, fighter.arms[i]!.shoulder));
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

/** How far the middle of a flame has to stay from their head, chest and upper arm, and from the forearm behind the wrist. */
interface Room {
  head: number;
  chest: number;
  upper: number;
  fore?: number;
}
const TUSKS: Room = { head: 0.2, chest: 0.26, upper: 0.1 };

/** Makes sure that a flame this long doesn't touch them. It bends away from where they go. */
function burnsClear({ at, fire }: ReturnType<ReturnType<typeof start>['step']>, long: number, { aside = 0, ahead = 0, rising = 0 }: Doing, { head, chest, upper, fore = 0 } = TUSKS): void {
  const wind = new THREE.Vector3(-aside, -rising, ahead).multiplyScalar(0.084);
  const way = new THREE.Vector3(0, 1, 0).add(wind.multiplyScalar(1.35 / (1.35 + wind.length()))).normalize();
  for (let up = 0; up <= long; up += 0.05) {
    const flame = fire.clone().addScaledVector(way, up);
    expect(away(flame, at.neck_01, at.head)).toBeGreaterThan(head);
    expect(away(flame, at.spine_01, at.spine_03)).toBeGreaterThan(chest);
    if (up > 0.05) expect(away(flame, at.upperarm_r, at.lowerarm_r)).toBeGreaterThan(upper);
    if (fore) expect(away(flame, at.lowerarm_r, at.hand_r.clone().lerp(at.lowerarm_r, 0.3))).toBeGreaterThan(fore);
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

  it.each(MOVES)('keeps his elbow bent and his chest towards the target as he charges %s', (_, doing) => {
    const tusk = start(), frames = [...tusk.charge(1, doing), ...Array.from({ length: 60 }, () => tusk.step({ ...doing, charge: 1 }))];
    frames.forEach(({ at }, i) => {
      const bent = Math.PI - at.upperarm_r.clone().sub(at.lowerarm_r).angleTo(at.hand_r.clone().sub(at.lowerarm_r)), across = at.upperarm_r.clone().sub(at.upperarm_l);
      expect(bent).toBeGreaterThan(i < 60 ? 0.9 : 1.55);
      expect(Math.abs(Math.atan2(across.z, across.x))).toBeLessThan(0.75);
    });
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
    // Even the hand that hurls it, at the end of an arm of 62 centimetres, goes no faster than 22 metres a second.
    expect(most).toBeLessThan(0.37);
  });

  it('goes over to another spell in the middle of a throw without a jerk', () => {
    const tusk = start();
    tusk.charge(1);
    let last = tusk.cast(1, LOB.through).at(-1)!;
    for (let i = 0; i < 40; i++) {
      const now = tusk.step({ spell: 'bolt' });
      expect(now.fire.distanceTo(last.fire)).toBeLessThan(0.2);
      expect(now.free.distanceTo(last.free)).toBeLessThan(0.21);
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

describe('how Kestrel carries Ember, seen from outside', () => {
  const HERS: Room = { head: 0.3, chest: 0.35, upper: 0.2, fore: 0.1 };

  it.each(MOVES)('keeps the fire off her arm and the rest of her %s, with the palm under it', (_, doing) => {
    const kestrel = start('kestrel');
    for (let i = 0; i < 90; i++) kestrel.step(doing);
    for (let i = 0; i < 60; i++) {
      const frame = kestrel.step(doing);
      burnsClear(frame, 0.25, doing, HERS);
      expect(frame.faces.y).toBeGreaterThan(0.85);
    }
  });

  it.each([0, 8])('keeps it off herself in a second jump, going ahead at %d', (ahead) => {
    const kestrel = start('kestrel'), doing = { ahead, rising: 3 };
    for (let i = 0; i < 60; i++) kestrel.step(doing);
    for (let i = 0; i < 60; i++) {
      const frame = kestrel.step({ ...doing, rising: 7 - i * 0.3, again: true });
      burnsClear(frame, 0.25, doing, { head: 0.2, chest: 0.3, upper: 0.12, fore: 0.08 });
      expect(frame.faces.y).toBeGreaterThan(0.6);
    }
  });

  it('holds it steady on a run, while her other arm swings with her legs', () => {
    const kestrel = start('kestrel');
    for (let i = 0; i < 90; i++) kestrel.step({ ahead: 8 });
    const seen = Array.from({ length: 60 }, () => kestrel.step({ ahead: 8 })), sways = (part: 'fire' | 'free') => Math.max(...seen.map((frame) => frame[part].z)) - Math.min(...seen.map((frame) => frame[part].z));
    expect(sways('free')).toBeGreaterThan(0.4);
    expect(sways('fire')).toBeLessThan(sways('free') * 0.4);
  });

  it.each([0, 8])('throws from there and brings the next one back to it without a jerk, going ahead at %d', (ahead) => {
    const kestrel = start('kestrel'), doing = { ahead };
    for (let i = 0; i < 90; i++) kestrel.step(doing);
    let last = kestrel.step(doing);
    const held = last.fire.clone(), thrown = kestrel.cast(0, SPELLS.ember.interval, doing);
    expect(Math.min(...thrown.map(({ fire }) => fire.z))).toBeLessThan(held.z - 0.15);
    for (const frame of thrown) {
      expect(frame.fire.distanceTo(last.fire)).toBeLessThan(0.2);
      last = frame;
    }
    burnsClear(last, 0.25, doing, HERS);
    // The body bobs with every step, and the hand along with it.
    for (let i = 0; i < 60; i++) last = kestrel.step(doing);
    expect(last.fire.distanceTo(held)).toBeLessThan(0.12);
  });

  it('goes over to another spell on a run without a jerk, and then runs like with any other', () => {
    const kestrel = start('kestrel'), other = start('kestrel');
    for (let i = 0; i < 90; i++) kestrel.step({ ahead: 8 }), other.step({ ahead: 8, spell: 'bolt' });
    let last = kestrel.step({ ahead: 8 }), plain = other.step({ ahead: 8, spell: 'bolt' });
    // Without fire the palm faces her body on a run.
    expect(last.faces.y).toBeGreaterThan(0.85);
    for (let i = 0; i < 60; i++) {
      const now = kestrel.step({ ahead: 8, spell: 'bolt' });
      expect(now.fire.distanceTo(last.fire)).toBeLessThan(0.2);
      last = now, plain = other.step({ ahead: 8, spell: 'bolt' });
    }
    expect(last.fire.distanceTo(plain.fire)).toBeLessThan(0.02);
    expect(last.faces.y).toBeCloseTo(plain.faces.y);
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

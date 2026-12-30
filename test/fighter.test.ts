import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Body } from '../src/render/body';
import { newChange } from '../src/render/change';
import { Fighter, type Style } from '../src/render/fighter';
import type { Motion } from '../src/render/figure';
import type { Stance } from '../src/render/stance';
import type { Swing } from '../src/render/swing';
import type { Force } from '../src/render/flick';
import type { SpellId } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

/** Bones in roughly the right places, enough for the legs to be worked out. */
function makeBody(): Body {
  const places: Record<string, [number, number, number]> = { pelvis: [0, 0.95, 0], spine_01: [0, 1.05, 0], spine_02: [0, 1.15, 0], spine_03: [0, 1.25, 0], neck_01: [0, 1.45, 0], head: [0, 1.55, 0] };
  for (const [s, x] of [['l', -0.1], ['r', 0.1]] as const) Object.assign(places, { [`thigh_${s}`]: [x, 0.92, 0], [`calf_${s}`]: [x, 0.5, -0.03], [`foot_${s}`]: [x, 0.1, 0] });
  return {
    bones: new Map(Object.keys(places).map((name) => [name, new THREE.Object3D()])),
    rest: new Map(Object.entries(places).map(([name, at]) => [name, { start: new THREE.Vector3(...at), end: new THREE.Vector3(...at) }])),
  } as unknown as Body;
}

/** Arms that swing this far. */
const swing = (far: number): Swing => ({ ahead: [far, 0, 0, 1.6], past: [0, 0, 0, 1.3], behind: [-far, 0, 0, 1.5], bends: 0.2, trails: 0.1, shoulder: { ahead: 0.3, up: 0.1 } });
const stance = (right: number, left: number): Stance => ({ right: [right, 0, 0, 0], left: [left, 0, 0, 1], body: [0, 0, 0, 0] });
const moves = (idle: number) => ({ idle: stance(idle, 0.2), ready: stance(1.3, 0.5), charge: stance(1, 1.2), strike: stance(1.6, -0.5), push: stance(1.5, 1.5), recover: 10 });
const STYLE: Style = {
  feet: { wide: 0.2, lead: 0.2, out: 0.3 },
  gaits: {
    run: { cycle: 4.1, ahead: 0.27, behind: 0.56, push: 0.15, swing: [[0.14, -0.38, 1], [0.34, 0.12, 2.05], [0.54, 0.86, 1.95], [0.7, 1.12, 1.4], [0.87, 0.86, 0.66]] },
    strafe: { cycle: 3.1, ahead: 0.36, behind: 0.44, push: 0.11, swing: [[0.18, -0.22, 0.95], [0.4, 0.2, 1.5], [0.62, 0.66, 1.4], [0.84, 0.62, 0.75]] },
    back: { cycle: 2.8, ahead: 0.42, behind: 0.3, push: 0.12, swing: [[0.2, 0.62, 1.15], [0.45, 0.4, 1.5], [0.7, -0.08, 1.2], [0.88, -0.32, 0.75]] },
  },
  run: { narrow: 0.055, lean: 0.3, bounce: 0.035, roll: 0.06, arms: swing(0.95) },
  restless: { pace: 2, sway: 0.02, bob: 0.01 },
  sprint: [0, 0, 0, 0],
  own: { hanging: [0, 0, 0, 0], arms: swing(0.4) },
  beat: { up: [0.1, 1.9, 0, 0], down: [-0.3, 0.4, 0, 0] },
  casts: { bolt: moves(0.8), ember: moves(0.3), ray: moves(1.1) },
};

function start() {
  const body = makeBody(), fighter = new Fighter(body, STYLE, 'kestrel');
  let time = 0, stride = 0;
  /** `rising` is how fast they go up in the air. Without it they are on the ground. `within` is for someone who sees themselves. */
  const step = (spell: SpellId, charge = 0, speed = 0, rising?: number, airJumps = 0, within = 0) => {
    time += 1 / 60;
    if (rising === undefined) stride += speed / 60;
    const p = { spell, charge, over: 0, grounded: rising === undefined, airJumps } as Player;
    fighter.update(p, { time, dt: 1 / 60, stride, drift: new THREE.Vector3(0, rising ?? 0, -speed), pitch: 0, change: newChange(), within } as Motion);
    const chest = new THREE.Quaternion(), ahead = (q: THREE.Quaternion) => new THREE.Vector3(1, 0, 0).applyQuaternion(q).z;
    for (const name of ['pelvis', 'spine_01', 'spine_02', 'spine_03']) chest.multiply(body.bones.get(name)!.quaternion);
    // How much further ahead the left shoulder and hip are than the right ones.
    return { left: fighter.arms[0]!.pose.swing, right: fighter.arms[1]!.pose.swing, shoulders: ahead(chest), hips: ahead(body.bones.get('pelvis')!.quaternion), lunge: -body.bones.get('pelvis')!.position.z, open: fighter.arms.map((arm) => arm.pose.splay), joints: fighter.arms.map((arm) => arm.shoulder[0]) };
  };
  return Object.assign(step, { cast: (charge: number, force?: Force) => fighter.cast('bolt', charge, force) });
}

describe('how hunters hold their arms', () => {
  it('swings the free arm with the legs on the run, whether or not a spell is charging', () => {
    const swing = (charge: number) => {
      const step = start();
      for (let i = 0; i < 90; i++) step('bolt', charge, 8);
      const seen = Array.from({ length: 60 }, () => step('bolt', charge, 8).left);
      return [Math.min(...seen), Math.max(...seen)];
    };
    const [back, front] = swing(1), [freeBack, freeFront] = swing(0);
    expect(back).toBeLessThan(-0.6);
    expect(front).toBeGreaterThan(0.6);
    expect(back).toBeCloseTo(freeBack!, 1);
    expect(front).toBeCloseTo(freeFront!, 1);
  });

  it('brings the shoulder forwards with its arm on the run, and the hip with the opposite one', () => {
    const step = start();
    for (let i = 0; i < 90; i++) step('bolt', 0, 8);
    const seen = Array.from({ length: 60 }, () => step('bolt', 0, 8));
    const leftArm = seen.reduce((a, b) => (b.left > a.left ? b : a)), rightArm = seen.reduce((a, b) => (b.right > a.right ? b : a));
    expect(leftArm.shoulders).toBeGreaterThan(0.15);
    expect(leftArm.hips).toBeLessThan(-0.1);
    expect(rightArm.shoulders).toBeLessThan(-0.15);
    expect(rightArm.hips).toBeGreaterThan(0.1);
    for (const { joints: [left, right] } of [leftArm, rightArm]) expect(left).toBeCloseTo(-right!);
    expect(leftArm.joints[0]).toBeGreaterThan(0.2);
    expect(rightArm.joints[1]).toBeGreaterThan(0.2);
  });

  it('keeps the shoulders still while they stand, and that of an arm that casts on the run', () => {
    const step = start();
    for (let i = 0; i < 60; i++) for (const joint of step('bolt').joints) expect(joint).toBeCloseTo(0);
    for (let i = 0; i < 90; i++) step('bolt', 1, 8);
    const seen = Array.from({ length: 60 }, () => step('bolt', 1, 8).joints), most = (i: number) => Math.max(...seen.map((joints) => Math.abs(joints[i]!)));
    expect(most(0)).toBeGreaterThan(0.2);
    expect(most(1)).toBeLessThan(0.05);
  });

  it('stands differently with each spell, and moves over smoothly', () => {
    const step = start();
    for (let i = 0; i < 60; i++) step('bolt');
    let last = step('bolt').right;
    expect(last).toBeCloseTo(0.8, 1);
    for (const [spell, swing] of [['ember', 0.3], ['ray', 1.1]] as const) {
      for (let i = 0; i < 60; i++) {
        const { right } = step(spell);
        expect(Math.abs(right - last)).toBeLessThan(0.15);
        last = right;
      }
      expect(last).toBeCloseTo(swing, 1);
    }
  });
});

describe('how hunters look to themselves', () => {
  it('swings the free arm less on the run, and leaves the rest of the run as it is', () => {
    const run = (within: number) => {
      const step = start();
      for (let i = 0; i < 90; i++) step('bolt', 0, 8, undefined, 0, within);
      const seen = Array.from({ length: 60 }, () => step('bolt', 0, 8, undefined, 0, within)), most = (part: 'left' | 'hips') => Math.max(...seen.map((s) => s[part])) - Math.min(...seen.map((s) => s[part]));
      return { arm: most('left'), hips: most('hips') };
    };
    const others = run(0), own = run(1);
    expect(own.arm).toBeLessThan(others.arm * 0.6);
    expect(own.arm).toBeGreaterThan(0.3);
    expect(own.hips).toBeCloseTo(others.hips, 1);
  });

  it('keeps both arms away from a charge, so that it does not fill the view', () => {
    const others = start(), own = start();
    let seen = others('bolt'), within = own('bolt');
    for (let i = 0; i < 90; i++) (seen = others('bolt', 1)), (within = own('bolt', 1, 0, undefined, 0, 1));
    expect(seen.left).toBeGreaterThan(0.8);
    expect(within.left).toBeLessThan(0.3);
  });
});

describe('how hunters jump', () => {
  /** A run of some length, a jump of 0.72 s and the landing, one step at a time. */
  const jump = (run: number, again = Infinity, speed = 8) => {
    const step = start(), air = [], after = [];
    for (let i = 0; i < run; i++) step('bolt', 0, speed);
    for (let i = 0, up = 7.2; i < 43; i++, up -= 1 / 3) {
      if (i === again) up = 6.8;
      air.push(step('bolt', 0, speed, up, i < again ? 0 : 1));
    }
    for (let i = 0; i < 20; i++) after.push(step('bolt', 0, speed));
    return { air, after };
  };

  it('leaps with the arms far apart, opposite to the legs', () => {
    for (let run = 90; run < 120; run += 5) {
      const { left, right, hips } = jump(run).air[14]!;
      expect(Math.abs(left - right)).toBeGreaterThan(1.6);
      // The hip on the side of the arm that is behind is ahead.
      expect(Math.sign(hips)).toBe(Math.sign(right - left));
    }
  });

  it('changes legs and arms with a second jump', () => {
    const once = jump(90).air[42]!, twice = jump(90, 8).air[42]!;
    expect(Math.sign(twice.left - twice.right)).toBe(-Math.sign(once.left - once.right));
  });

  it.each([0, 8])('opens the arms and beats them down in a second jump at %d m/s', (speed) => {
    const once = jump(90, Infinity, speed).air, twice = jump(90, 15, speed).air;
    expect(Math.max(...twice.slice(15, 23).map((s) => Math.min(...s.open)))).toBeGreaterThan(1.3);
    expect(Math.max(...once.map((s) => Math.max(...s.open)))).toBeLessThan(0.8);
    // By then both are down again.
    for (const open of twice[29]!.open) expect(open).toBeLessThan(0.7);
  });

  it('lands without a jerk', () => {
    for (let run = 90; run < 120; run += 5) {
      const { air, after } = jump(run), seen = [...air.slice(-3), ...after];
      for (const part of ['left', 'right', 'hips', 'shoulders'] as const) seen.slice(1).forEach((now, i) => expect(Math.abs(now[part] - seen[i]![part])).toBeLessThan(0.45));
    }
  });
});

describe('how hunters throw a Bolt', () => {
  /** Where they are at each step from the moment they throw it. */
  const thrown = (charge: number, force: Force) => {
    const step = start();
    for (let i = 0; i < 90; i++) step('bolt', charge);
    step.cast(charge, force);
    return Array.from({ length: 60 }, () => step('bolt'));
  };
  const most = (values: number[]) => Math.max(...values);

  it('lunges further the stronger it is', () => {
    const [quick, full, gold] = [thrown(0, 'quick'), thrown(1, 'full'), thrown(1, 'gold')].map((seen) => most(seen.map((s) => s.lunge)));
    expect(full).toBeGreaterThan(quick! + 0.05);
    expect(gold).toBeGreaterThan(full! + 0.03);
  });

  it('throws the arm up after a charged one, but holds both arms out for a gold one', () => {
    const full = thrown(1, 'full'), gold = thrown(1, 'gold');
    expect(most(full.map((s) => s.right))).toBeGreaterThan(1.75);
    expect(most(gold.map((s) => s.right))).toBeLessThan(1.6);
    for (const { left, right } of gold.slice(12, 22)) {
      expect(left).toBeGreaterThan(1.3);
      expect(right).toBeGreaterThan(1.3);
    }
    expect(full[14]!.left).toBeLessThan(0);
  });

  it('sweeps the shoulders from side to side with quick ones in a row', () => {
    const step = start(), turned: number[] = [];
    for (let i = 0; i < 60; i++) step('bolt');
    for (let shot = 0; shot < 8; shot++) {
      step.cast(0, 'quick');
      let seen = step('bolt');
      for (let i = 0; i < 6; i++) seen = step('bolt');
      turned.push(seen.shoulders);
    }
    const ways = turned.slice(1).map((now, i) => Math.sign(now - turned[i]!)).slice(1);
    ways.slice(1).forEach((way, i) => expect(way).toBe(-ways[i]!));
  });

  it('leaves them standing as before', () => {
    const calm = start(), step = start();
    for (let i = 0; i < 60; i++) calm('bolt'), step('bolt');
    step.cast(1, 'gold');
    let rest = calm('bolt'), after = step('bolt');
    for (let i = 0; i < 240; i++) (rest = calm('bolt')), (after = step('bolt'));
    for (const part of ['left', 'right', 'shoulders', 'hips', 'lunge'] as const) expect(after[part]).toBeCloseTo(rest[part], 3);
  });
});

import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CastingArm } from '../src/render/arm';
import { STILL } from '../src/render/carry';
import { type Force, releaseOf } from '../src/render/flick';
import { blowOf, forced, Heft, Taken, Trailing } from '../src/render/heft';
import { LOB, lobHand } from '../src/render/lob';
import { loadTuskHand } from '../src/render/tuskHand';
import { Unruly } from '../src/render/unruly';
import type { SpellId } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

const DT = 1 / 120;
const BLOWS = ['tap', 'full', 'ray'] as const;
const DIGITS = [0, 1, 2, 3, 4], FINGERS = [1, 2, 3, 4], JOINTS = [0, 1, 2];

/** Every number that moves his hand. */
const pose = (heft: Heft) => [...Object.values(heft.swung).flat(), ...DIGITS.flatMap((digit) => JOINTS.flatMap((joint) => heft.claw(digit, joint)))];
const run = (heft: Heft, seconds: number, each: (t: number) => void = () => {}) => {
  for (let i = 1; i <= Math.round(seconds / DT); i++) {
    heft.update(DT);
    each(i * DT);
  }
};
const casting = (blow: (typeof BLOWS)[number]) => {
  const heft = new Heft();
  heft.start(blow);
  return heft;
};

afterEach(() => vi.restoreAllMocks());

describe("how Tusk's hand casts", () => {
  it.each(BLOWS)('comes to rest after a %s', (blow) => {
    const heft = casting(blow);
    run(heft, 0.5);
    expect(heft.moving).toBe(true);
    run(heft, 0.8);
    expect(heft.moving).toBe(false);
    for (const value of pose(heft)) expect(Math.abs(value)).toBeLessThan(1e-6);
  });

  it('never jumps, whatever he casts next and however soon', () => {
    const heft = new Heft();
    let last = pose(heft), widest = 0;
    for (const [blow, gap] of [['tap', 0.11], ['tap', 0.11], ['tap', 0.05], ['full', 0.2], ['tap', 0.33], ['full', 0.15], ['ray', 0.3], ['ray', 0.2], ['tap', 0.05], ['ray', 0.5], ['full', 0.4]] as const) {
      heft.start(blow);
      run(heft, gap, () => {
        const now = pose(heft);
        widest = Math.max(widest, ...now.map((value, i) => Math.abs(value - last[i]!)));
        last = now;
      });
    }
    // Closed claws burst open around a charge in about 0.04 s.
    expect(widest).toBeLessThan(0.4);
  });

  it('is never the same twice, and never leaves one finger standing alone', () => {
    for (const blow of BLOWS) {
      const ups = new Set<number>();
      for (let i = 0; i < 12; i++) {
        const heft = casting(blow);
        run(heft, 1.3, (t) => {
          const open = DIGITS.map((digit) => heft.claw(digit, 0)[0] - heft.claw(digit, 0)[1]);
          for (const i of FINGERS) {
            const beside = [i - 1, i + 1].filter((other) => FINGERS.includes(other)).map((other) => open[i]! - open[other]!);
            expect(Math.min(...beside)).toBeLessThan(0.75);
          }
          if (Math.abs(t - 0.15) < DT / 2) ups.add(heft.swung.place[1]);
        });
      }
      expect(ups.size).toBe(12);
    }
  });

  it.each(BLOWS)('opens from the index finger on in a %s, and closes from the little finger on', (blow) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const heft = casting(blow), opens: number[] = [], closes: number[] = [];
    run(heft, 1.3, (t) => {
      for (const i of FINGERS) {
        if (!opens[i] && heft.claw(i, 0)[0] > 0.5) opens[i] = t;
        else if (opens[i] && !closes[i] && heft.claw(i, 0)[0] < 0.5) closes[i] = t;
      }
    });
    const ordered = (times: number[]) => times.every((time, i) => !i || time >= times[i - 1]!);
    expect(ordered(FINGERS.map((i) => opens[i]!))).toBe(true);
    expect(ordered(FINGERS.map((i) => closes[i]!).reverse())).toBe(true);
    expect(opens[1]).toBeLessThan(opens[4]!);
    expect(closes[4]).toBeLessThan(closes[1]!);
  });

  it('keeps his claws open in rapid fire', () => {
    const heft = casting('tap');
    run(heft, 0.11);
    heft.start('tap');
    run(heft, 0.11);
    for (let shot = 0; shot < 8; shot++) {
      heft.start('tap');
      run(heft, 0.11, () => {
        for (const digit of DIGITS) for (const joint of JOINTS) {
          const [opened, closed] = heft.claw(digit, joint);
          expect(opened).toBeGreaterThan(0.5);
          expect(closed).toBeLessThan(0.05);
        }
      });
    }
  });

  it.each([['tap', releaseOf('quick'), 0.02], ['full', releaseOf('full'), 0.05]] as const)('has his hand on its way out as the light of a %s leaves it', (blow, release, far) => {
    const heft = casting(blow);
    run(heft, release);
    const [, , before] = heft.swung.place;
    run(heft, 0.02);
    const [, , after] = heft.swung.place;
    expect(after).toBeLessThan(before);
    expect(-after).toBeGreaterThan(far);
  });

  it('is cut short by another spell in his hand', () => {
    const heft = casting('full');
    run(heft, 0.2);
    for (let i = 0; i < 0.3 / DT; i++) heft.update(DT, true);
    for (const value of pose(heft)) expect(Math.abs(value)).toBeLessThan(0.06);
  });

  it('leaves his hand shaking after Ray and a charged Bolt, for a moment', () => {
    for (const blow of ['full', 'ray'] as const) {
      const heft = casting(blow);
      let most = 0;
      run(heft, 0.3, () => (most = Math.max(most, heft.shaken)));
      expect(most).toBeGreaterThan(0.3);
      run(heft, 1);
      expect(heft.shaken).toBe(0);
    }
    const tap = casting('tap');
    run(tap, 0.3, () => expect(tap.shaken).toBe(0));
  });

  it('makes one movement for each kind of cast', () => {
    expect([blowOf('bolt', 'quick'), blowOf('bolt', 'full'), blowOf('bolt', 'gold'), blowOf('ray', 'quick')]).toEqual(['tap', 'full', 'full', 'ray']);
  });
});

describe('what the weight of his hand does to it', () => {
  it('leaves his fingers behind when it is jerked up, as far at any frame rate, and lets them catch up', () => {
    const far = [30, 60, 144].map((fps) => {
      const trailing = new Trailing();
      let most = 0;
      for (let i = 0; i < fps * 1.5; i++) {
        trailing.update([0, 0], [0.3 * Math.min(1, i / fps / 0.1), 0], 0, [0, 0], 1 / fps);
        most = Math.max(most, trailing.bends(2, 0));
      }
      expect(Math.abs(trailing.bends(2, 0))).toBeLessThan(0.001);
      return most;
    });
    expect(Math.min(...far)).toBeGreaterThan(0.02);
    expect(Math.max(...far) / Math.min(...far)).toBeLessThan(1.15);
  });

  it('takes up a gesture at the same pace at any frame rate, swings a little past it, and settles', () => {
    const none = Array.from({ length: 33 }, () => 0), all = none.map(() => 1);
    const early = [30, 60, 144].map((fps) => {
      const taken = new Taken(none);
      let now = none, most = 0;
      for (let i = 0; i < Math.round(0.1 * fps); i++) now = taken.follow(all, 1 / fps);
      const after = now;
      for (let i = 0; i < fps * 2; i++) most = Math.max(most, ...(now = taken.follow(all, 1 / fps)));
      expect(most).toBeGreaterThan(1.02);
      expect(most).toBeLessThan(1.15);
      for (const value of now) expect(value).toBeCloseTo(1, 4);
      return after;
    });
    early[0]!.forEach((value, i) => { for (const other of early) expect(Math.abs(other[i]! - value)).toBeLessThan(0.05); });
  });

  it('bucks at uneven moments, more often and harder the more magic he holds, and jerks all his claws at once', () => {
    const watch = (power: number) => {
      const unruly = new Unruly(), moments: number[] = [];
      let last = 0, hardest = 0, open = 0, apart = 0;
      for (let t = 0; t < 30; t += DT) {
        unruly.update(power, DT);
        if (unruly.flare > last) moments.push(t);
        last = unruly.flare;
        hardest = Math.max(hardest, unruly.flare);
        const claws = DIGITS.map((digit) => -unruly.claw(digit));
        open = Math.max(open, ...claws);
        apart = Math.max(apart, Math.max(...claws) - Math.min(...claws));
      }
      return { often: moments.length / 30, hardest, open, apart, gaps: moments.slice(1).map((t, i) => t - moments[i]!) };
    };
    const rest = watch(0), full = watch(1);
    expect(rest.often).toBeLessThan(0.8);
    expect(rest.hardest).toBeLessThan(0.15);
    expect(rest.open).toBeLessThan(0.05);
    expect(full.often).toBeGreaterThan(2);
    expect(full.hardest).toBeLessThanOrEqual(1);
    expect(full.open).toBeGreaterThan(0.1);
    expect(full.open).toBeLessThan(0.4);
    expect(full.apart).toBeLessThan(0.2);
    expect(Math.max(...full.gaps)).toBeGreaterThan(Math.min(...full.gaps) * 2.5);
  });

  it('closes his claws round a charge, until it has forced them open one after another', () => {
    for (const digit of DIGITS) {
      expect(forced(0, digit)).toEqual([0, 0]);
      expect(Math.max(...Array.from({ length: 51 }, (_, i) => forced(i / 50, digit)[1]))).toBeGreaterThan(0.35);
      expect(forced(1, digit)[0]).toBeGreaterThan(0.99);
      expect(forced(1, digit)[1]).toBeLessThan(0.001);
      if (digit) expect(forced(0.5, digit)[0]).toBeLessThan(forced(0.5, digit - 1)[0]);
    }
  });
});

describe('where his hand is on the screen', () => {
  beforeAll(async () => {
    // The hand is the real one. Only its pictures can't be drawn here.
    const brush: unknown = new Proxy(() => brush, { get: (_, name) => (name === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : brush), set: () => true });
    vi.stubGlobal('Image', class { decode = () => Promise.resolve(); });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => brush }) });
    await loadTuskHand();
  });

  it('throws Ember in the circle of lob.ts, and nothing else moves the hand', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const [arm, still] = [new CastingArm('tusk'), new CastingArm('tusk')], from = LOB.release / 2;
    const p = { hunter: 'tusk', spell: 'ember', charge: 0, over: 0, cooldown: 0, shield: 0, health: 100, inForm: false, grounded: true, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 } as unknown as Player;
    for (let i = 0; i < 60; i++) for (const each of [arm, still]) each.update(p, STILL, 1.6, 1 / 60);
    arm.cast('ember', 1);
    for (let t = 1 / 60; t < LOB.back; t += 1 / 60) {
      for (const each of [arm, still]) each.update(p, STILL, 1.6, 1 / 60);
      if (t < from) continue;
      const { ahead, up } = lobHand(t), moved = arm.group.position.clone().sub(still.group.position);
      expect(moved.y).toBeCloseTo(up, 2);
      expect(moved.z).toBeCloseTo(-ahead, 2);
    }
  });

  it('points with Ray along one finger, with the others hooked and the thumb well away from the hand, also while he waits', () => {
    const arm = new CastingArm('tusk'), { hand } = arm as unknown as { hand: { bones: THREE.Bone[] } };
    const p = { hunter: 'tusk', spell: 'ray', charge: 0, over: 0, cooldown: 0, shield: 0, health: 100, inForm: false, grounded: true, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 } as unknown as Player;
    let near = Infinity, straight = Infinity, hooked = 0;
    for (let i = 0; i < 25 * 60; i++) {
      arm.update(p, STILL, 16 / 9, 1 / 60);
      if (i < 60 || i % 6) continue;
      arm.group.updateMatrixWorld(true);
      const at = hand.bones.map((bone) => bone.getWorldPosition(new THREE.Vector3())), palm = at[7]!.distanceTo(at[0]!);
      // How straight a finger is: 1 when its two long bones lie in one line.
      const along = FINGERS.map((digit) => { const [a, b, c] = [1, 2, 3].map((k) => at[digit * 3 + k]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]; return b.clone().sub(a).normalize().dot(c.clone().sub(b).normalize()); });
      near = Math.min(near, ...at.slice(4).map((bone) => bone.distanceTo(at[3]!) / palm));
      straight = Math.min(straight, along[0]!);
      hooked = Math.max(hooked, ...along.slice(1));
    }
    expect(near).toBeGreaterThan(0.9);
    expect(straight).toBeGreaterThan(0.95);
    expect(hooked).toBeLessThan(0.75);
  });

  const cases: [SpellId, Force, number][] = [['bolt', 'quick', 0], ['bolt', 'full', 1], ['ember', 'quick', 0], ['ember', 'quick', 1], ['ray', 'quick', 0]];
  it.each(cases)('leaves the crosshair clear and stays in view while he casts %s, %s, at a charge of %s', (spell, force, charge) => {
    const aspect = 16 / 9, camera = new THREE.PerspectiveCamera(50, aspect, 0.01, 10); // As the arm's own in view.ts.
    camera.updateMatrixWorld(true);
    // No two casts are the same, so this looks at several.
    let seed = 7;
    vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 48271) % 2147483647) / 2147483647);
    const arm = new CastingArm('tusk'), { hand } = arm as unknown as { hand: { bones: THREE.Bone[]; tip: THREE.Object3D } };
    const p = { hunter: 'tusk', spell, charge: 0, over: 0, cooldown: 0, shield: 0, health: 100, inForm: false, grounded: true, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 } as unknown as Player;
    const tapped = spell === 'bolt' && force === 'quick';
    for (let i = 0; i < 60; i++) arm.update(p, STILL, aspect, 1 / 60);
    for (let shot = 0; shot < (tapped ? 60 : 12); shot++) {
      for (let i = 0; charge && i < 60; i++) {
        p.charge = charge * Math.min(1, i / 50);
        arm.update(p, STILL, aspect, 1 / 60);
      }
      p.charge = 0;
      arm.cast(spell, 1, force);
      // Taps follow each other in fives.
      for (let i = 0; i < (tapped && shot % 5 < 4 ? 7 : 70); i++) {
        arm.update(p, STILL, aspect, 1 / 60);
        const joints = [...hand.bones.slice(1), hand.tip].map((bone) => bone.getWorldPosition(new THREE.Vector3()).project(camera));
        // Half the height of the screen is 1 here.
        for (const { x, y } of joints) expect(Math.hypot(x * aspect, y)).toBeGreaterThan(0.09);
        expect(joints.filter(({ x, y }) => Math.abs(x) < 1 && Math.abs(y) < 1).length).toBeGreaterThan(5);
        expect(Math.max(...joints.map(({ y }) => y))).toBeLessThan(0.6);
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { type Carried, Carry, type Moving } from '../src/render/carry';
import { between } from '../src/render/spring';

const REST: Moving = { vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, grounded: true };
const ahead = (speed: number): Moving => ({ ...REST, vel: { x: 0, y: 0, z: -speed } });

/** Every number that moves the hand or the view. */
const all = ({ place, arm, roll, wrist, fingers, lean, sink }: Carried) => [...place, ...arm, roll, ...wrist, ...fingers, lean, sink];
/** Moves for some seconds, and gives what the hand did in every frame. */
function play(carry: Carry, seconds: number, move: (t: number) => Moving, fps = 60): Carried[] {
  return Array.from({ length: Math.round(seconds * fps) }, (_, i) => carry.update(move((i + 1) / fps), 1, 1 / fps));
}

describe('the hand in first person', () => {
  it('stays where it is while nothing moves', () => {
    const carry = new Carry('kestrel');
    for (const now of play(carry, 1, () => REST)) for (const v of all(now)) expect(v).toBeCloseTo(0);
    expect(carry.now.walking).toBe(false);
  });

  it('swings on the run, and comes to rest after it', () => {
    for (const hunter of ['kestrel', 'tusk'] as const) {
      const carry = new Carry(hunter), run = play(carry, 2, () => ahead(8)).slice(60);
      const span = (k: number) => Math.max(...run.map(({ place }) => place[k]!)) - Math.min(...run.map(({ place }) => place[k]!));
      for (const k of [0, 1, 2]) expect(span(k)).toBeGreaterThan(0.012);
      play(carry, 1.5, () => REST);
      for (const v of all(carry.now)) expect(Math.abs(v)).toBeLessThan(0.001);
    }
  });

  it('swings ahead with the left leg, opposite the other arm, for someone who looks down at their own run', () => {
    // How fast they run, and how far two steps of their legs take them.
    for (const [hunter, speed, cycle] of [['kestrel', 8.5, 4.1], ['tusk', 7.2, 3.7]] as const) {
      for (const start of [0, 1.5, 3, 4.5]) {
        const carry = new Carry(hunter), legs = (t: number) => start + (t * speed * 2 * Math.PI) / cycle;
        play(carry, 1, (t) => ({ ...ahead(speed), pitch: -1.3, inStep: legs(t) }));
        const run = play(carry, (4 * cycle) / speed, (t) => ({ ...ahead(speed), pitch: -1.3, inStep: legs(1 + t) }));
        // The one wave in every two steps: how high up the picture it takes the hand, and where the legs are then.
        const [along, across] = [Math.cos, Math.sin].map((wave) => run.reduce((sum, { place }, i) => sum + (place[1] * wave(legs(1 + (i + 1) / 60)) * 2) / run.length, 0)) as [number, number];
        expect(Math.hypot(along, across)).toBeGreaterThan(0.02);
        expect(Math.abs(between(Math.PI, Math.atan2(across, along)))).toBeLessThan(0.35);
      }
    }
  });

  it('trails behind a turn, and leans into a strafe', () => {
    const turn = new Carry('kestrel');
    play(turn, 0.15, (t) => ({ ...REST, yaw: t * 6 }));
    // Turning left, it is still over to the right.
    expect(turn.now.place[0]).toBeGreaterThan(0.004);
    expect(turn.now.arm[1]).toBeLessThan(-0.02);
    const strafe = new Carry('kestrel');
    play(strafe, 1, () => ({ ...REST, vel: { x: 8, y: 0, z: 0 } }));
    expect(strafe.now.lean).toBeLessThan(-0.005);
  });

  it('knows how the hand goes through the air, for the fire in it', () => {
    const carry = new Carry('kestrel');
    const moves = (move: (t: number) => Moving, seconds = 1) => (play(carry, 1, () => REST), play(carry, seconds, move), carry.now.moves);
    for (const v of moves(() => REST)) expect(v).toBeCloseTo(0);
    // Ahead is away from the eye.
    expect(moves(() => ahead(8))[2]).toBeLessThan(-6);
    expect(moves(() => ({ ...REST, vel: { x: 8, y: 0, z: 0 } }))[0]).toBeGreaterThan(6);
    // It counts from where they look: this is a run to the right for someone who has turned left.
    expect(moves(() => ({ ...ahead(8), yaw: Math.PI / 2 }))[0]).toBeGreaterThan(6);
    // Turning left swings it to the left.
    expect(moves((t) => ({ ...REST, yaw: t * 4 }), 0.2)[0]).toBeLessThan(-2);
    expect(moves((t) => ({ ...REST, grounded: false, vel: { x: 0, y: 8 - 20 * t, z: 0 } }), 0.1)[1]).toBeGreaterThan(4);
  });

  it('turns past the back without swinging round', () => {
    const carry = new Carry('kestrel');
    play(carry, 0.5, () => ({ ...REST, yaw: Math.PI - 0.01 }));
    carry.update({ ...REST, yaw: -Math.PI + 0.01 }, 1, 1 / 60);
    expect(Math.abs(carry.now.roll)).toBeLessThan(0.02);
  });

  it('floats up in a fall and drops as you land', () => {
    const carry = new Carry('kestrel');
    play(carry, 0.4, (t) => ({ ...REST, grounded: false, vel: { x: 0, y: -20 * t, z: 0 } }));
    expect(carry.now.place[1]).toBeGreaterThan(0.012);
    const landing = play(carry, 0.4, () => REST);
    expect(Math.min(...landing.map(({ place }) => place[1]))).toBeLessThan(-0.008);
    expect(Math.min(...landing.map(({ sink }) => sink))).toBeLessThan(-0.01);
  });

  it('moves the same at any frame rate', () => {
    const [slow, fast] = [30, 144].map((fps) => {
      const carry = new Carry('tusk');
      play(carry, 1, (t) => ({ ...ahead(7), yaw: Math.sin(t * 3) }), fps);
      return all(carry.now);
    });
    slow!.forEach((v, i) => expect(Math.abs(v - fast![i]!)).toBeLessThan(0.012));
  });

  it('never throws the hand out of view or pumps the fingers, whatever happens', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const carry = new Carry('tusk');
    let now = REST;
    for (let i = 0; i < 6000; i++) {
      if (i % 20 === 0) now = { vel: { x: random() * 22, y: random() * 14, z: random() * 22 }, yaw: random() * 3, pitch: random() * 1.5, grounded: random() > 0 };
      const { place, fingers, roll, sink } = carry.update(now, 1, 1 / 60);
      for (const v of place) expect(Math.abs(v)).toBeLessThan(0.12);
      for (const v of fingers) expect(Math.abs(v)).toBeLessThan(0.16);
      expect(Math.abs(roll)).toBeLessThan(0.45);
      expect(Math.abs(sink)).toBeLessThan(0.08);
    }
  });
});

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Fireballs } from '../src/render/fireball';
import { Flame } from '../src/render/flame';
import { type Box, Shimmer, together } from '../src/render/shimmer';

const at = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const HIGH = 0.12;

/** Moves a flame through the air for some seconds. Gives how far its tip and its middle are from its foot, against how high it burns. */
function blow(flame: Flame, seconds: number, moves: (t: number) => THREE.Vector3, fps = 60): { tip: THREE.Vector3; middle: THREE.Vector3 } {
  for (let i = 1; i <= Math.round(seconds * fps); i++) flame.update(1 / fps, 0.09, HIGH, 0, moves(i / fps));
  const spine = flame.mesh.material.uniforms.spine!.value as THREE.Vector3[], from = (i: number) => spine[i]!.clone().sub(spine[0]!).divideScalar(HIGH);
  return { tip: from(spine.length - 1), middle: from(3) };
}
const still = () => at();

describe('the fire in the hand', () => {
  it('burns straight up in still air, as high as it is told', () => {
    const { tip } = blow(new Flame(), 1, still);
    expect(tip.x).toBeCloseTo(0);
    expect(tip.z).toBeCloseTo(0);
    expect(tip.y).toBeCloseTo(1);
  });

  it('streams away from where the hand goes', () => {
    expect(blow(new Flame(), 0.5, () => at(8.5)).tip.x).toBeLessThan(-0.35);
    expect(blow(new Flame(), 0.5, () => at(0, 0, -8.5)).tip.z).toBeGreaterThan(0.35);
  });

  it('is pressed down by a jump and drawn out by a fall', () => {
    expect(blow(new Flame(), 0.15, () => at(0, 8)).tip.y).toBeLessThan(0.7);
    expect(blow(new Flame(), 0.3, () => at(0, -10)).tip.y).toBeGreaterThan(1.3);
  });

  it('whips: its foot follows the hand first, and its tip last', () => {
    const { tip, middle } = blow(new Flame(), 0.05, () => at(8.5));
    expect(middle.x / middle.y).toBeLessThan((tip.x / tip.y) * 1.5);
    const flame = new Flame();
    blow(flame, 1, () => at(8.5));
    // Going the other way, the foot is already over there while the tip still trails.
    const back = blow(flame, 0.05, () => at(-8.5));
    expect(back.middle.x).toBeGreaterThan(0.02);
    expect(back.tip.x).toBeLessThan(0);
  });

  it('stands up again after a stop', () => {
    const flame = new Flame();
    blow(flame, 1, () => at(8.5));
    expect(Math.abs(blow(flame, 1.2, still).tip.x)).toBeLessThan(0.02);
  });

  it('never lies down, however fast it goes', () => {
    for (const way of [at(1), at(0, 1), at(0, -1), at(0.6, 0.6, -0.5)]) {
      const { tip } = blow(new Flame(), 0.5, () => way.clone().multiplyScalar(80));
      expect(tip.y).toBeGreaterThan(0.2);
      expect(tip.length()).toBeLessThan(2.2);
    }
  });

  it('feels how the hand itself moves, and more so where that counts for more', () => {
    const swing = (swings: number) => {
      const flame = new Flame();
      for (let i = 0; i < 12; i++) {
        flame.mesh.position.x = i * 0.01;
        flame.update(1 / 60, 0.09, HIGH, 0, at(), at(0, 1), swings);
      }
      const spine = flame.mesh.material.uniforms.spine!.value as THREE.Vector3[];
      return spine.at(-1)!.x;
    };
    expect(swing(1)).toBeLessThan(0);
    expect(swing(3)).toBeLessThan(swing(1) * 2);
  });

  it('moves the same at any frame rate', () => {
    const [slow, fast] = [30, 144].map((fps) => blow(new Flame(), 0.4, (t) => at(8.5 * Math.sin(t * 9)), fps).tip);
    expect(slow!.distanceTo(fast!)).toBeLessThan(0.12);
  });

  it('leaves nothing to draw once it is out, and does not trail from where it last was', () => {
    const flame = new Flame();
    blow(flame, 0.5, still);
    flame.update(1 / 60, 0, 0, 0);
    expect(flame.mesh.visible).toBe(false);
    flame.mesh.position.x = 5;
    expect(blow(flame, 1 / 60, still).tip.x).toBeCloseTo(0);
  });
});

describe('the wild fire in the hand of Tusk', () => {
  const wild = (close = false) => new Flame(close, true);
  const out = (flame: Flame) => flame.wild!.lashes.filter(({ z }) => z < 1);

  it('never stands still, not even in still air', () => {
    const flame = wild(), tips = Array.from({ length: 60 }, () => blow(flame, 1 / 20, still).tip);
    for (const axis of ['x', 'y', 'z'] as const) expect(Math.max(...tips.map((tip) => tip[axis])) - Math.min(...tips.map((tip) => tip[axis]))).toBeGreaterThan(0.25);
    // But it burns upwards, and out of the same place in the hand.
    for (const tip of tips) expect(tip.y).toBeGreaterThan(0.4);
    expect((flame.mesh.material.uniforms.spine!.value as THREE.Vector3[])[0]!.toArray()).toEqual([0, -0.16 * HIGH, 0].map((v) => expect.closeTo(v)));
  });

  it('lashes out as his magic bucks, and the whips burn out soon', () => {
    const flame = wild();
    // Only its small licks until then.
    blow(flame, 1, still);
    flame.flare = 1;
    blow(flame, 1 / 60, still);
    const strong = out(flame).filter(({ y }) => y > 0.9);
    expect(strong.length).toBeGreaterThanOrEqual(2);
    // Another one doesn't begin while the same fit dies away.
    flame.flare = 0.8;
    blow(flame, 0.1, still);
    expect(out(flame).filter(({ y }) => y > 0.9).length).toBe(strong.length);
    flame.flare = 0;
    blow(flame, 0.45, still);
    expect(out(flame).every(({ y }) => y < 0.9)).toBe(true);
  });

  it('never lashes out at the one who holds it', () => {
    const flame = wild();
    flame.wild!.away.set(0.6, 0, 0.8);
    for (let i = 0; i < 300; i++) {
      flame.flare = i % 20 ? 0 : 1;
      blow(flame, 1 / 60, still);
      for (const { x } of out(flame)) expect(Math.cos(x) * 0.6 + Math.sin(x) * 0.8).toBeGreaterThanOrEqual(0);
      expect(flame.wild!.gust.dot(flame.wild!.away)).toBeGreaterThan(-0.02);
    }
  });

  it('does not reach as far towards what it should only spare', () => {
    const reach = (away: number) => {
      const flame = wild(), left: number[] = [];
      flame.wild!.away.set(away, 0, 0);
      for (let i = 0; i < 1200; i++) {
        flame.flare = i % 20 ? 0 : 1;
        blow(flame, 1 / 60, still);
        left.push(...out(flame).map(({ x, y }) => -Math.cos(x) * y));
      }
      return Math.max(...left);
    };
    expect(reach(0.5)).toBeLessThan(reach(0) * 0.65);
  });

  it('lashes out in short, broad licks for others, and further in his own hand', () => {
    const [own, others] = [true, false].map((close) => new Flame(close, true).mesh.material.defines as Record<string, string>);
    const long = Number(others!.LONG), wide = Number(others!.WIDE);
    expect(long).toBeLessThan(Number(own!.LONG) * 0.6);
    // No more than three times as long as it is broad.
    expect(1 / (2 * wide)).toBeLessThan(3);
    // Nor any thinner for being short.
    expect(long * wide).toBeGreaterThan(Number(own!.LONG) * Number(own!.WIDE));
  });

  it('is calmer for those who asked for less motion', async () => {
    const sways = async (matches: boolean) => {
      vi.resetModules();
      vi.stubGlobal('matchMedia', () => ({ matches }));
      const { Wildfire } = await import('../src/render/wildfire'), fire = new Wildfire(), seen: number[] = [];
      for (let i = 0; i < 900; i++) {
        fire.update(i % 30 ? 0 : 1, 0, 1 / 60);
        seen.push(Math.abs(fire.surge - 1) + fire.gust.length());
      }
      vi.unstubAllGlobals();
      return seen.reduce((sum, sway) => sum + sway) / seen.length;
    };
    expect(await sways(true)).toBeLessThan((await sways(false)) * 0.6);
  });

  it('leaves the fire of Kestrel as it was', () => {
    const even = new Flame(true);
    expect(even.wild).toBeUndefined();
    expect(even.mesh.material.defines).toEqual({});
    expect(even.mesh.geometry).not.toBe(wild(true).mesh.geometry);
    even.flare = 1;
    expect(blow(even, 1, still).tip.y).toBeCloseTo(1);
  });
});

describe('Ember in the air', () => {
  const ball = { place: at(0, 1, -6), speed: at(0, 2, -24), start: at(0, 1.5, 0), aside: at(0.3, -0.2, -0.5), age: 0.25, radius: 0.13, heat: 0 };
  const count = (balls: Fireballs) => (balls.mesh.visible ? balls.mesh.geometry.instanceCount : 0);

  it('is one thing to draw, however many there are, and nothing without any', () => {
    const balls = new Fireballs(16, 9);
    balls.update(1 / 60);
    expect(count(balls)).toBe(0);
    for (let id = 0; id < 5; id++) balls.show(id, ball);
    balls.update(1 / 60);
    expect(count(balls)).toBe(5);
    for (let id = 0; id < 100; id++) balls.show(id, ball);
    balls.update(1 / 60);
    expect(count(balls)).toBeLessThanOrEqual(24);
    balls.clear();
    expect(count(balls)).toBe(0);
  });

  it('leaves the hand, and joins its true path on the way', () => {
    const balls = new Fireballs(16, 9);
    expect(balls.show(1, { ...ball, place: ball.start.clone() }).distanceTo(ball.start.clone().add(ball.aside))).toBeCloseTo(0);
    const far = at(0, 1, -20);
    expect(balls.show(1, { ...ball, place: far }).distanceTo(far)).toBeCloseTo(0);
  });

  it('flies as straight for Tusk as for Kestrel, however wild it burns', () => {
    const balls = new Fireballs(16, 9), start = at(), aside = at();
    for (let age = 0; age < 1; age += 1 / 60) {
      const place = at(0, 0, -20 - age * 24);
      expect(balls.show(7, { ...ball, place, start, aside, age, wild: true }).distanceTo(place)).toBe(0);
    }
  });

  it('leaves its embers behind for a moment after it bursts', () => {
    const balls = new Fireballs(16, 9);
    balls.show(1, ball);
    for (let i = 0; i < 20; i++) balls.update(1 / 60);
    expect(count(balls)).toBe(1);
    for (let i = 0; i < 60; i++) balls.update(1 / 60);
    expect(count(balls)).toBe(0);
  });
});

describe('heat distortion', () => {
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 400);
  camera.updateMatrixWorld();
  /** What one hot place does. */
  const waver = (from: THREE.Vector3, to = from, wide = 0.3, strong = 0.03, set?: (shimmer: Shimmer) => void) => {
    const shimmer = new Shimmer();
    set?.(shimmer);
    shimmer.add(camera, from, to, wide, strong);
    shimmer.update(0);
    return { shown: shimmer.mesh.visible, boxes: shimmer.boxes };
  };

  it('does nothing without fire, or when it is turned off', () => {
    const shimmer = new Shimmer();
    shimmer.update(0);
    expect(shimmer.mesh.visible).toBe(false);
    expect(waver(at(0, 0, -4), undefined, undefined, undefined, (s) => (s.on = false)).shown).toBe(false);
  });

  it('copies only the part of the screen around the fire', () => {
    const { shown, boxes } = waver(at(0, 0, -4));
    expect(shown).toBe(true);
    const [left, low, right, high] = boxes[0]!;
    expect(left).toBeCloseTo(-right);
    expect(low).toBeCloseTo(-high);
    expect(right - left).toBeGreaterThan(0.08);
    expect(right - left).toBeLessThan(0.2);
  });

  it('copies all of what it draws, however that is tilted', () => {
    for (const to of [at(0, 1, -4), at(1, 0, -4), at(0.7, 0.7, -4), at(-0.9, 0.4, -5), at(0, 0, -4)]) {
      const shimmer = new Shimmer(), from = at(0, 0, -4);
      shimmer.add(camera, from, to, 0.3, 0.03);
      shimmer.update(0);
      const { line, form } = shimmer.mesh.geometry.attributes, [left, low, right, high] = shimmer.boxes[0]!, aspect = camera.aspect;
      const a = new THREE.Vector2(line!.getX(0), line!.getY(0)), b = new THREE.Vector2(line!.getZ(0), line!.getW(0)), wide = form!.getX(0);
      const way = a.distanceTo(b) > 1e-4 ? b.clone().sub(a).normalize() : new THREE.Vector2(0, 1);
      for (const [end, side, along] of [[a, 1, -1], [a, -1, -1], [b, 1, 1], [b, -1, 1]] as const) {
        const corner = end.clone().addScaledVector(way, along * wide).add(new THREE.Vector2(way.y, -way.x).multiplyScalar(side * wide));
        expect(corner.x / aspect).toBeGreaterThan(left);
        expect(corner.x / aspect).toBeLessThan(right);
        expect(corner.y).toBeGreaterThan(low);
        expect(corner.y).toBeLessThan(high);
      }
    }
  });

  it('leaves out fire that is behind you, beside the screen or too far away to notice', () => {
    expect(waver(at(0, 0, 4)).shown).toBe(false);
    expect(waver(at(30, 0, -4)).shown).toBe(false);
    expect(waver(at(0, 0, -90)).shown).toBe(false);
  });

  it('holds on to fire that flies past the eye, and stays on the screen', () => {
    const { shown, boxes } = waver(at(0.2, 0, -3), at(0.2, 0, 2));
    expect(shown).toBe(true);
    for (const edge of boxes[0]!) expect(Math.abs(edge)).toBeLessThanOrEqual(1);
  });

  it('starts over in every frame, and only takes so many at once', () => {
    const shimmer = new Shimmer();
    for (let i = 0; i < 60; i++) shimmer.add(camera, at(0, 0, -4), at(0, 0, -4), 0.3, 0.03);
    shimmer.update(0);
    expect(shimmer.mesh.geometry.instanceCount).toBe(24);
    shimmer.update(0);
    expect(shimmer.mesh.visible).toBe(false);
    expect(shimmer.boxes).toEqual([]);
  });

  it('copies fires close together in one go, and those far apart one by one', () => {
    const left: Box = [-0.9, -0.9, -0.7, -0.7], beside: Box = [-0.75, -0.9, -0.55, -0.7], right: Box = [0.7, 0.7, 0.9, 0.9];
    expect(together([left, right])).toEqual([left, right]);
    expect(together([left, right, beside])).toEqual([right, [-0.9, -0.9, -0.55, -0.7]]);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drape } from '../src/render/drape';
import { bareStairs, stairs } from '../src/render/stairs';
import { gradeOf, Sole, stairsBy } from '../src/render/treads';
import { EMBER } from '../src/sim/arsenal';
import { firstSolidHit, segmentVsSolid, stepsIn, topAt, treadAt } from '../src/sim/collision';
import { createGame, eyeOf, IDLE, MAX_HEALTH, stepGame, type Player } from '../src/sim/game';
import { arena, mews, testRoom } from '../src/sim/room';
import { edgesOf, measure } from './shapes';

const rooms = [testRoom, arena, mews], flights = rooms.flatMap(({ solids }) => solids.filter((s) => s.rise));
/** Numbers from 0 to 1 that look random and are the same every time. */
const chance = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const between = (from: number, to: number, t: number) => from + (to - from) * t;
/** The south stairs of the castle, 8 m long and 3.2 m high, which climb towards -z. */
const south = arena.solids.find((s) => s.rise === '-z')!;

describe('stairs', () => {
  it('have steps of a height that legs can climb, all of the same size', () => {
    expect(flights.length).toBeGreaterThan(6);
    for (const s of flights) {
      const long = s.rise!.endsWith('x') ? s.max.x - s.min.x : s.max.z - s.min.z, tall = (s.max.y - s.min.y) / stepsIn(s);
      expect(tall).toBeGreaterThan(0.14);
      expect(tall).toBeLessThan(0.18);
      expect(long / stepsIn(s)).toBeGreaterThan(0.3);
    }
  });

  it('keep every step within half its height of the slope that everyone follows, and end level with the platform', () => {
    const next = chance(7);
    for (const s of flights) {
      const half = (s.max.y - s.min.y) / stepsIn(s) / 2;
      for (let i = 0; i < 200; i++) {
        const x = between(s.min.x, s.max.x, next()), z = between(s.min.z, s.max.z, next());
        expect(Math.abs(treadAt(s, x, z) - topAt(s, x, z))).toBeLessThanOrEqual(half + 1e-9);
      }
      const [x, z] = { '+x': [s.max.x, 0], '-x': [s.min.x, 0], '+z': [0, s.max.z], '-z': [0, s.min.z] }[s.rise!] as [number, number];
      expect(treadAt(s, x, z)).toBeCloseTo(s.max.y);
    }
  });

  it('stop a shot exactly where they are drawn', () => {
    const next = chance(11), ray = new THREE.Raycaster();
    for (const s of flights) {
      const mesh = new THREE.Mesh(stairs(s), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), size = new THREE.Vector3().copy(s.max).sub(s.min);
      let hits = 0;
      for (let i = 0; i < 150; i++) {
        // From anywhere around and above them to anywhere inside.
        const way = new THREE.Vector3(next() - 0.5, next() * 0.8 + 0.05, next() - 0.5).normalize(), to = new THREE.Vector3(next(), next() * 0.9 + 0.05, next()).multiply(size).add(s.min as THREE.Vector3);
        const from = to.clone().addScaledVector(way, 20), t = segmentVsSolid(from, to, s, 'steps');
        ray.set(from, way.clone().negate());
        ray.far = 20;
        const seen = ray.intersectObject(mesh)[0];
        expect(seen === undefined).toBe(t === null);
        if (!seen) continue;
        hits++;
        expect(seen.distance).toBeCloseTo(t! * 20, 4);
      }
      expect(hits).toBeGreaterThan(60);
    }
  });

  it('are covered with stones that leave nothing open and never lie over each other', () => {
    for (const s of flights) {
      const dressed = stairs(s), { area, volume } = measure(bareStairs(s)), drawn = measure(dressed);
      expect(drawn.area).toBeCloseTo(area, 3);
      expect(drawn.volume).toBeCloseTo(volume, 3);
      expect(edgesOf([dressed]).halfway).toBe(0);
      expect(edgesOf([dressed]).pieces).toBeLessThan(1700);
    }
  });

  it('leave out the sides that stand against a wall', () => {
    const burrow = mews.solids.find((s) => s.rise && s.max.z - s.min.z === 12)!, { min, max } = burrow, wide = max.x - min.x;
    // Only the treads and the fronts of the steps are left.
    expect(measure(stairs(burrow, mews.solids)).area).toBeCloseTo(wide * (max.z - min.z - 0.5 * ((max.z - min.z) / stepsIn(burrow))) + wide * (max.y - min.y), 3);
    for (const { solids } of rooms) for (const s of solids.filter((s) => s.rise)) expect(measure(stairs(s, solids)).area).toBeLessThan(measure(bareStairs(s)).area - 5);
  });

  it('let a shot pass just above a step, and stop it at the front of the next one', () => {
    const [x, z] = [-0.5, 8.4], low = treadAt(south, x, z), hit = segmentVsSolid({ x, y: low + 0.05, z }, { x, y: low + 0.05, z: z - 1 }, south, 'steps')!;
    expect(treadAt(south, x, z - hit - 0.01)).toBeCloseTo(low + 0.16);
    expect(segmentVsSolid({ x, y: low + 0.05, z }, { x, y: low + 0.05, z: z + 1 }, south, 'steps')).toBeNull();
  });

  /** What is left of someone on the castle's south stairs after an Ember that lands on them a bit further along. */
  const burnt = (theirs: number, place: number) => {
    const game = createGame(arena, [{ name: 'A', hunter: 'kestrel' }, { name: 'B', hunter: 'kestrel' }]), [a, b] = game.players as [Player, Player], x = -0.5;
    const stand = (p: Player, z: number) => Object.assign(p, { pos: { x, y: topAt(south, x, z), z }, shield: 0, spell: 'ember', ammo: { ...p.ammo, ember: 9 } });
    stand(a, 11.5);
    stand(b, theirs);
    const eye = eyeOf(a), y = treadAt(south, x, place) - eye.y, z = place - eye.z;
    for (let i = 0; i < 90; i++) stepGame(game, [{ ...IDLE, yaw: 0, pitch: Math.atan2(y, -z), fire: i === 0 }, IDLE]);
    return b.health;
  };

  it('are no cover from a blast on the same flight', () => {
    expect(EMBER.radius).toBeGreaterThan(1.3);
    // It lands in the corner of a step, with the edges of the steps above between it and them.
    for (const place of [8.21, 8.24, 7.82]) expect(burnt(place - 1.9, place)).toBeLessThan(MAX_HEALTH);
  });

  it('hide nobody behind a single step, but still behind the whole flight', () => {
    // From the corner of a step to a knee further up, along the edges of the steps between them.
    const corner = { x: -0.5, y: treadAt(south, -0.5, 8.21) + 0.01, z: 8.21 }, knee = { x: -0.5, y: topAt(south, -0.5, 6.4) + 0.2, z: 6.4 };
    expect(segmentVsSolid(knee, corner, south, 'steps')).not.toBeNull();
    expect(segmentVsSolid(knee, corner, south, 'core')).toBeNull();
    expect(segmentVsSolid({ x: -0.5, y: 0.5, z: 3 }, corner, south, 'core')).not.toBeNull();
  });

  it('hold scorch marks and waves on their steps', () => {
    for (const s of flights) {
      const x = (s.min.x + s.max.x) / 2, z = (s.min.z + s.max.z) / 2, sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), at = new THREE.Vector3();
      const way = { '+x': [-1, 0], '-x': [1, 0], '+z': [0, -1], '-z': [0, 1] }[s.rise!] as [number, number], long = way[0] ? s.max.x - s.min.x : s.max.z - s.min.z;
      const normal = new THREE.Vector3(way[0] * (s.max.y - s.min.y), long, way[1] * (s.max.y - s.min.y)).normalize();
      drape(sheet, { at: new THREE.Vector3(x, topAt(s, x, z), z), normal }, 1.2, 0.02, [s]);
      sheet.updateMatrixWorld();
      const { position } = sheet.geometry.attributes, drawn = sheet.geometry.drawRange.count / 6 + 1;
      expect(drawn).toBeGreaterThan(8);
      for (let i = 0; i < drawn * 2; i++) {
        at.fromBufferAttribute(position as THREE.BufferAttribute, i).applyMatrix4(sheet.matrixWorld);
        // Every corner of it is on a step's edge, within the two centimetres that it floats above the stone.
        const heights = [-0.03, 0.03].map((d) => treadAt(s, at.x + way[0] * d, at.z + way[1] * d));
        expect(at.y).toBeGreaterThan(Math.min(...heights) - 0.001);
        expect(at.y).toBeLessThan(Math.max(...heights) + 0.03);
      }
      // Off the stairs it is a flat square again.
      drape(sheet, { at: new THREE.Vector3(60, 0, 60), normal: new THREE.Vector3(0, 1, 0) }, 1, 0.02, [s]);
      expect(sheet.geometry.type).toBe('PlaneGeometry');
    }
  });
});

describe('feet on stairs', () => {
  const x = -0.5, on = (z: number, yaw = 0) => ({ stairs: south, pos: { x, y: topAt(south, x, z), z }, yaw });
  const settle = (sole: Sole, climb: ReturnType<typeof on> | undefined, right: number, back: number, lifted = 0) => {
    let up = 0;
    for (let i = 0; i < 60; i++) up = sole.under(climb, right, back, 0, lifted, 1 / 60);
    return up;
  };

  it('are found for whoever stands on them, but not for someone beside or above them', () => {
    const castle = arena.solids.filter((solid) => solid.rise);
    expect(stairsBy(castle, on(8).pos)).toBe(south);
    expect(stairsBy(castle, { ...on(8).pos, y: 4 })).toBeUndefined();
    expect(stairsBy(castle, { x: 1.5, y: 0, z: 6 })).toBeUndefined();
  });

  it('stand on the step below them', () => {
    for (const z of [6.1, 7.33, 8.02, 9.7]) {
      const climb = on(z), up = settle(new Sole(0, 0), climb, 0.2, -0.3);
      expect(climb.pos.y + up).toBeCloseTo(treadAt(south, x + 0.2, z - 0.3), 4);
    }
    // Facing the other way, the same place is on their other side.
    expect(on(8, Math.PI).pos.y + settle(new Sole(0, 0), on(8, Math.PI), -0.2, 0.3)).toBeCloseTo(treadAt(south, x + 0.2, 7.7), 4);
  });

  it('stay on the ground at the same height while the body climbs past them', () => {
    const sole = new Sole(0.13, 0.05), foot = 7.4;
    settle(sole, on(7.8), 0.1, foot - 7.8);
    for (let z = 7.8; z > 7; z -= 0.15) {
      const climb = on(z), up = sole.under(climb, 0.1, foot - z, 0, 0, 1 / 60);
      expect(climb.pos.y + up).toBeCloseTo(treadAt(south, x, foot - 0.13), 3);
    }
  });

  it('clear the edges of the steps as they swing through', () => {
    for (let z = 6; z < 10; z += 0.07) {
      const climb = on(z), up = settle(new Sole(0.13, 0.05), climb, 0.1, 0, 1);
      expect(climb.pos.y + up).toBeGreaterThan(treadAt(south, x, z) - 0.03);
    }
  });

  it('are left alone off the stairs', () => {
    expect(settle(new Sole(0.1, 0.1), undefined, 0.2, -0.3)).toBe(0);
    expect(settle(new Sole(0.1, 0.1), { stairs: south, pos: { x, y: 0, z: 12.6 }, yaw: 0 }, 0.2, 0)).toBeCloseTo(0);
  });

  it('know which way is up', () => {
    expect(gradeOf(on(8), 0, -1)).toBeCloseTo(0.4);
    expect(gradeOf(on(8), 0, 1)).toBeCloseTo(-0.4);
    expect(gradeOf(on(8), 1, 0)).toBeCloseTo(0);
    expect(gradeOf(on(8, Math.PI / 2), 1, 0)).toBeCloseTo(0.4);
  });
});

it('sight lines and walking still follow the even slope', () => {
  const [from, to] = [{ x: -0.5, y: 0.5, z: 13 }, { x: -0.5, y: 0.5, z: 5 }];
  const t = firstSolidHit(from, to, [south])!;
  expect(topAt(south, -0.5, 13 - t * 8)).toBeCloseTo(0.5);
});

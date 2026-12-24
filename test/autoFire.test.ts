import { describe, expect, it } from 'vitest';
import { AutoFire } from '../src/input/autoFire';
import { Controls } from '../src/input/controls';
import { loadSettings } from '../src/settings';
import type { HunterId, SpellId } from '../src/sim/arsenal';
import { createGame, IDLE, stepGame, TICK, type Command, type Game } from '../src/sim/game';
import { testRoom, type Room, type Solid } from '../src/sim/room';

const floor: Solid = { min: { x: -50, y: -1, z: -50 }, max: { x: 50, y: 0, z: 50 }, style: 'floor' };

/** You at one end of an empty floor, looking at an opponent `range` metres away. */
function duel(hunter: HunterId = 'kestrel', range = 10, solids: Solid[] = []): Game {
  const room: Room = { ...testRoom, solids: [floor, ...solids], pads: [], pickups: [], targets: [], spawns: [{ pos: { x: 0, y: 0, z: range }, yaw: 0 }, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 }] };
  const game = createGame(room, [{ name: 'You', hunter }, { name: 'Them', hunter: 'tusk' }]);
  Object.assign(game.players[0]!, { pos: { x: 0, y: 0, z: range }, shield: 0 });
  Object.assign(game.players[1]!, { pos: { x: 0, y: 0, z: 0 }, shield: 0 });
  return game;
}

/** Holds a joystick for a while, and lists the casts as [tick, charge, whether it was overcharged]. */
function hold(game: Game, joystick: 'aim' | 'charge' | null, seconds: number, aim: Partial<Command> = {}, each?: (tick: number) => void, auto = new AutoFire()) {
  const casts: [number, number, boolean][] = [];
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    const command = { ...IDLE, pitch: -0.05, ...aim };
    auto.guide(game, command, joystick);
    stepGame(game, [command, IDLE]);
    for (const e of game.events) if (e.type === 'fire' && e.by === 0) casts.push([i, e.charge, e.over]);
    game.players[1]!.health = 100;
    each?.(i);
  }
  return casts;
}

describe('auto fire', () => {
  it('casts quick Bolts while the crosshair is on someone, and only then', () => {
    const casts = hold(duel(), 'aim', 1);
    expect(casts.length).toBeGreaterThanOrEqual(6);
    expect(casts.length).toBeLessThanOrEqual(8);
    expect(casts.every(([, charge]) => charge === 0)).toBe(true);
    expect(hold(duel(), 'aim', 1, { yaw: 0.2 })).toEqual([]);
    expect(hold(duel(), null, 1)).toEqual([]);
  });

  it('does not cast through walls or as an animal', () => {
    const wall: Solid = { min: { x: -2, y: 0, z: 4 }, max: { x: 2, y: 3, z: 5 }, style: 'wall' };
    expect(hold(duel('kestrel', 10, [wall]), 'aim', 1)).toEqual([]);
    const bird = duel();
    stepGame(bird, [{ ...IDLE, form: true }, IDLE]);
    expect(hold(bird, 'aim', 1)).toEqual([]);
    expect(bird.mines).toEqual([]);
  });

  it('casts when aiming ahead of someone who runs, where the Bolt will meet them', () => {
    const game = duel('kestrel', 20), them = game.players[1]!;
    const lead = Math.atan2((8.5 * 20) / 70, 20);
    Object.assign(them.vel, { x: 8.5 });
    const command = { ...IDLE, yaw: -lead, pitch: -0.03 };
    new AutoFire().guide(game, command, 'aim');
    expect(command.fire).toBe(true);
  });

  it.each([['kestrel', 'ray', 1.1], ['kestrel', 'ember', 0.7], ['tusk', 'ember', 0.7]] as [HunterId, SpellId, number][])('keeps the pace of %s casting %s', (hunter, spell, interval) => {
    const game = duel(hunter, 8);
    Object.assign(game.players[0]!, { spell, ammo: hunter === 'tusk' ? {} : { [spell]: 10 } });
    const casts = hold(game, 'aim', 2.5, {}, () => {
      // Blasts push everyone around.
      for (const p of game.players) Object.assign(p, { health: 100, vel: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 0, z: p.id ? 0 : 8 } });
    });
    expect(casts.length).toBe(Math.ceil(2.5 / interval - 0.01));
  });

  it('casts Ember when it would land next to someone, not when it falls short', () => {
    const far = duel('tusk', 24);
    expect(hold(far, 'aim', 0.5, { pitch: 0 })).toEqual([]);
    // Aimed over their head, it comes down at their feet.
    const arcs = Array.from({ length: 40 }, (_, i) => i * 0.01).filter((pitch) => {
      const command = { ...IDLE, pitch };
      new AutoFire().guide(far, command, 'aim');
      return command.fire;
    });
    expect(arcs.length).toBeGreaterThan(2);
    const hit = duel('tusk', 24), aim = { pitch: arcs[Math.floor(arcs.length / 2)]! };
    let hurt = false;
    const auto = new AutoFire();
    for (let i = 0; i < 120; i++) {
      const command = { ...IDLE, ...aim };
      if (!i) auto.guide(hit, command, 'aim');
      stepGame(hit, [command, IDLE]);
      hurt ||= hit.events.some((e) => e.type === 'hit' && e.victim === 1);
    }
    expect(hurt).toBe(true);
  });
});

describe('the joystick that charges', () => {
  it('waits for the gold charge as Kestrel, casts by itself and starts again', () => {
    const casts = hold(duel(), 'charge', 3.2);
    expect(casts.map(([, charge, over]) => [charge, over])).toEqual([[1, true], [1, true]]);
    expect(casts[0]![0] * TICK).toBeCloseTo(1.3, 1);
  });

  it('casts a full Ember as Tusk', () => {
    const casts = hold(duel('tusk', 8), 'charge', 1.5);
    expect(casts.map(([, charge]) => charge)).toEqual([1]);
  });

  it('holds a full charge until someone is in the crosshair', () => {
    const game = duel(), aim = { yaw: 0.5, pitch: -0.05 };
    expect(hold(game, 'charge', 2, aim)).toEqual([]);
    expect(game.players[0]!.over).toBe(1);
    expect(hold(game, 'charge', 0.1).length).toBe(1);
  });

  it('casts what there is when let go, and an ordinary shot after a tap', () => {
    const game = duel(), auto = new AutoFire();
    const away = (joystick: 'charge' | null, seconds: number) => hold(game, joystick, seconds, { yaw: 0.5 }, undefined, auto);
    expect(away('charge', 0.6)).toEqual([]);
    const [[, half] = [0, 0]] = away(null, 0.1);
    expect(half).toBeGreaterThan(0.5);
    expect(half).toBeLessThan(0.8);
    expect(away('charge', 0.1)).toEqual([]);
    expect(away(null, 0.2).map(([, charge]) => charge)).toEqual([0]);
  });

  it('casts nothing more when let go right after it cast by itself', () => {
    const game = duel('tusk', 8), auto = new AutoFire();
    expect(hold(game, 'charge', 1.1, {}, undefined, auto).length).toBe(1);
    expect(hold(game, null, 1, {}, undefined, auto)).toEqual([]);
  });

  it('casts as the other joystick does with a spell that cannot be charged', () => {
    const game = duel();
    Object.assign(game.players[0]!, { spell: 'ray', ammo: { ray: 5 } });
    expect(hold(game, 'charge', 0.5).length).toBe(1);
  });
});

describe('aiming with a joystick', () => {
  it('turns faster the further it is pushed, and rests in the middle', () => {
    const turned = (push: number) => {
      const controls = new Controls(loadSettings(true));
      Object.assign(controls, { joystick: 'aim', pushX: push });
      for (let i = 0; i < 60; i++) controls.steer(TICK);
      return -controls.yaw;
    };
    expect(turned(0)).toBeCloseTo(0);
    expect(turned(1)).toBeCloseTo(3.8);
    expect(turned(0.5)).toBeGreaterThan(0.8);
    expect(turned(0.5)).toBeLessThan(1.6);
  });
});

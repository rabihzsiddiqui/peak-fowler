import { describe, expect, it } from 'vitest';
import { AimHelp, type Thumbs } from '../src/input/aimHelp';
import { createGame, type Game } from '../src/sim/game';
import { testRoom, type Room } from '../src/sim/room';

// One target straight ahead at eye height, 10 m away.
const room: Room = { ...testRoom, solids: [], spawns: [{ pos: { x: 0, y: 0, z: 10 }, yaw: 0 }], targets: [{ x: 0, y: 1.6, z: 0 }] };
const you = [{ name: 'You', hunter: 'kestrel' as const }];
const idle: Thumbs = { aiming: false, firing: false, moving: false };
const aiming = { ...idle, aiming: true };

/** Holds the aim `yaw` away from the target for a number of ticks and returns where it ends up. */
function hold(game: Game, yaw: number, thumbs: Thumbs, ticks = 60, spell: 'bolt' | 'ember' = 'bolt', each?: () => void) {
  const help = new AimHelp(), aim = { yaw, pitch: 0 };
  for (let i = 0; i < ticks; i++) {
    help.guide(game, aim, thumbs, spell);
    each?.();
  }
  return { ...aim, slowdown: help.slowdown };
}

describe('aim assist', () => {
  it('slows aiming on a target and leaves it alone elsewhere', () => {
    const game = createGame(room, you);
    expect(hold(game, 0, idle).slowdown).toBe(0.5);
    const nearEdge = hold(game, 0.09, idle).slowdown;
    expect(nearEdge).toBeGreaterThan(0.5);
    expect(nearEdge).toBeLessThan(1);
    expect(hold(game, 0.3, idle).slowdown).toBe(1);
  });

  it('draws the aim gently towards a target, without passing it', () => {
    const game = createGame(room, you);
    const soon = hold(game, 0.08, aiming, 6).yaw;
    expect(soon).toBeLessThan(0.08);
    expect(soon).toBeGreaterThan(0.06);
    const later = hold(game, 0.08, aiming, 600).yaw;
    expect(later).toBeLessThan(0.05);
    expect(later).toBeGreaterThan(0);
  });

  it('does nothing when the thumbs rest, the aim is far off, or Ember is aimed high', () => {
    const game = createGame(room, you);
    expect(hold(game, 0.08, idle).yaw).toBe(0.08);
    expect(hold(game, 0.08, { ...idle, moving: true }).yaw).toBe(0.08);
    expect(hold(game, 0.3, aiming).yaw).toBe(0.3);
    expect(hold(game, 0.08, aiming, 60, 'ember').yaw).toBe(0.08);
  });

  it('follows only part of the way when a target moves', () => {
    const game = createGame(room, you);
    const { yaw } = hold(game, 0, { ...idle, moving: true }, 20, 'bolt', () => (game.players[0]!.pos.x += 0.02));
    const whole = Math.atan2(0.4, 10);
    expect(yaw).toBeGreaterThan(whole * 0.2);
    expect(yaw).toBeLessThan(whole * 0.5);
  });

  it('ignores targets that are destroyed or behind cover', () => {
    const game = createGame(room, you);
    game.targets[0]!.health = 0;
    expect(hold(game, 0.08, aiming)).toEqual({ yaw: 0.08, pitch: 0, slowdown: 1 });

    const wall = { min: { x: -1, y: 0, z: 4 }, max: { x: 1, y: 3, z: 5 }, style: 'wall' as const };
    expect(hold(createGame({ ...room, solids: [wall] }, you), 0.08, aiming)).toEqual({ yaw: 0.08, pitch: 0, slowdown: 1 });
  });
});

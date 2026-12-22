import { describe, expect, it } from 'vitest';
import { firstSolidHit, PLAYER_RADIUS, segmentVsSolid, topAt } from '../src/sim/collision';
import { WEAPONS, type HunterId } from '../src/sim/arsenal';
import { carries, createGame, eyeOf, stepGame, TICK, type Command, type Game } from '../src/sim/game';
import { testRoom, type Solid } from '../src/sim/room';

const idle: Command = {
  moveX: 0, moveY: 0, yaw: 0, pitch: 0, jump: false, fire: false,
  charge: false, form: false, select: null, cycle: 0,
};

function run(game: Game, seconds: number, cmd: Partial<Command> = {}, each?: () => void) {
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    stepGame(game, { ...idle, ...cmd });
    each?.();
  }
}

function at(x: number, y: number, z: number, hunter: HunterId = 'kestrel'): Game {
  const game = createGame(testRoom, hunter);
  game.player.pos = { x, y, z };
  return game;
}

function aimAt(game: Game, pos: { x: number; y: number; z: number }) {
  const eye = eyeOf(game.player);
  const dx = pos.x - eye.x, dy = pos.y - eye.y, dz = pos.z - eye.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

describe('movement', () => {
  it('stands still when nothing is pressed', () => {
    const game = createGame(testRoom);
    run(game, 1);
    expect(game.player.pos).toEqual(testRoom.spawn.pos);
    expect(game.player.grounded).toBe(true);
  });

  it('moves the way the player is facing', () => {
    const game = at(0, 0, 10);
    run(game, 0.5, { moveY: 1, yaw: Math.PI / 2 });
    expect(game.player.pos.x).toBeLessThan(-3);
    expect(game.player.pos.z).toBeCloseTo(10);
  });

  it('is no faster on a diagonal', () => {
    const game = at(0, 0, 13);
    run(game, 0.5, { moveX: 1, moveY: 1 });
    expect(Math.hypot(game.player.vel.x, game.player.vel.z)).toBeCloseTo(8.5);
  });

  it('stops at walls', () => {
    const game = at(0, 0, 13);
    run(game, 3, { moveY: -1 });
    expect(game.player.pos.z).toBeCloseTo(16 - PLAYER_RADIUS);
  });

  it('walks up the ramp and back down without leaving the ground', () => {
    const game = at(0, 0, 8);
    run(game, 1, { moveY: 1 }, () => expect(game.player.grounded).toBe(true));
    expect(game.player.pos.y).toBeCloseTo(1.8);
    run(game, 1, { moveY: -1 }, () => expect(game.player.grounded).toBe(true));
    expect(game.player.pos.y).toBeCloseTo(0);
  });

  it('cannot enter a ramp from its side', () => {
    const game = at(-4, 0, 2);
    run(game, 1, { moveX: 1 });
    expect(game.player.pos.x).toBeLessThanOrEqual(-1.5 - PLAYER_RADIUS + 1e-6);
  });

  it('jumps higher with a second press, and only twice', () => {
    const peak = (presses: number[]) => {
      const game = createGame(testRoom);
      let top = 0;
      for (let i = 0; i < 120; i++) {
        stepGame(game, { ...idle, jump: presses.includes(i) });
        top = Math.max(top, game.player.pos.y);
      }
      expect(game.player.grounded).toBe(true);
      return top;
    };
    const single = peak([0]);
    const double = peak([0, 20]);
    expect(single).toBeGreaterThan(1.1);
    expect(double).toBeGreaterThan(2);
    expect(peak([0, 20, 40])).toBeCloseTo(double);
  });

  it.each(['kestrel', 'tusk'] as const)('never puts %s inside a solid during a long random run', (hunter) => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const game = createGame(testRoom, hunter);
    let cmd = idle;
    for (let i = 0; i < 40000; i++) {
      if (i % 20 === 0) {
        cmd = { ...idle, moveX: random() * 2 - 1, moveY: random() * 2 - 1, yaw: random() * 7, jump: random() < 0.4 };
        cmd.form = random() < 0.2;
        cmd.fire = random() < 0.3;
      }
      stepGame(game, cmd);
      const { x, y, z } = game.player.pos;
      expect(Math.abs(x)).toBeLessThanOrEqual(12 - PLAYER_RADIUS + 1e-6);
      expect(Math.abs(z)).toBeLessThanOrEqual(16 - PLAYER_RADIUS + 1e-6);
      for (const s of testRoom.solids) {
        const inside =
          x + PLAYER_RADIUS > s.min.x + 1e-4 && x - PLAYER_RADIUS < s.max.x - 1e-4 &&
          z + PLAYER_RADIUS > s.min.z + 1e-4 && z - PLAYER_RADIUS < s.max.z - 1e-4 &&
          y + game.player.height > s.min.y + 1e-4 && y < topAt(s, x, z) - 1e-4;
        expect(inside, `inside a solid at tick ${i}`).toBe(false);
      }
    }
  });
});

describe('shooting', () => {
  it('fires at a steady rate while held', () => {
    const game = createGame(testRoom);
    run(game, 1.5, { fire: true });
    expect(game.stats.shots).toBe(10);
  });

  it('destroys a target after four hits, then brings it back', () => {
    const game = createGame(testRoom);
    const target = game.targets[0]!;
    const aim = aimAt(game, target.pos);
    let ticks = 0;
    while (target.health > 0 && ticks++ < 300) stepGame(game, { ...idle, ...aim, fire: true });
    expect(game.stats).toMatchObject({ hits: 4, destroyed: 1 });
    run(game, 3);
    expect(target.health).toBe(60);
  });

  it('blocks shots with solid ramps but lets them pass above the slope', () => {
    const ramp: Solid = {
      min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2, z: 2 }, rise: '+x', style: 'platform',
    };
    const shot = (y: number) => segmentVsSolid({ x: -1, y, z: 1 }, { x: 5, y, z: 1 }, ramp);
    expect(shot(1)).toBeCloseTo(0.5);
    expect(shot(2.1)).toBeNull();
    expect(firstSolidHit({ x: 0, y: 1, z: 14 }, { x: 0, y: 1, z: 13 }, testRoom.solids)).toBeNull();
  });
});

describe('weapons', () => {
  it('charges a pulse and fires it on release', () => {
    const game = createGame(testRoom);
    const aim = aimAt(game, game.targets[0]!.pos);
    run(game, 1, { ...aim, charge: true });
    expect(game.stats.shots).toBe(0);
    run(game, 0.5, aim);
    expect(game.stats).toMatchObject({ shots: 1, hits: 1, destroyed: 1 });
  });

  it('starts with only its own weapon, and drops a picked-up one when it runs out', () => {
    const game = at(5, 0, -8);
    game.player.pos.x = 0;
    run(game, TICK, { select: 'lob' });
    expect(game.player.weapon).toBe('pulse');

    game.player.pos.x = 5;
    run(game, TICK);
    expect(game.player.weapon).toBe('lob');
    expect(game.player.ammo.lob).toBe(WEAPONS.lob.ammo);
    expect(game.pickups[1]!.respawn).toBeGreaterThan(0);

    run(game, 7.5, { fire: true, yaw: Math.PI });
    expect(carries(game.player, 'lob')).toBe(false);
    expect(game.player.weapon).toBe('pulse');
  });

  it('damages several targets with one lob', () => {
    const game = createGame({ ...testRoom, targets: [{ x: -1, y: 1, z: 7 }, { x: 1, y: 1, z: 7 }] }, 'tusk');
    run(game, TICK, { fire: true, pitch: -0.3 });
    run(game, 1, { pitch: -0.3 });
    expect(game.targets.every((t) => t.health < 60)).toBe(true);
    expect(game.stats).toMatchObject({ shots: 1, hits: 1 });
  });

  it('hits instantly with the beam', () => {
    const game = createGame(testRoom);
    game.player.ammo.beam = 1;
    const aim = aimAt(game, game.targets[0]!.pos);
    run(game, 0.3, { ...aim, select: 'beam' });
    run(game, TICK, { ...aim, fire: true });
    expect(game.stats.destroyed).toBe(1);
  });
});

describe('movement forms', () => {
  it('fits through the tunnel only in a form, and cannot stand up inside', () => {
    const standing = at(-5, 0, -2);
    run(standing, 2, { moveX: 1 });
    expect(standing.player.pos.x).toBeLessThan(-3);

    for (const hunter of ['kestrel', 'tusk'] as const) {
      const game = at(-5, 0, -2, hunter);
      run(game, TICK, { form: true });
      while (game.player.pos.x < 0) run(game, TICK, { moveX: 1 });
      expect(game.player.weapon).toBe('beam');
      run(game, TICK, { form: true });
      expect(game.player.inForm).toBe(true);
      run(game, 1, { moveX: 1 });
      expect(game.player.pos.x).toBeGreaterThan(3);
      run(game, TICK, { form: true });
      expect(game.player.inForm).toBe(false);
    }
  });

  it('drops at most three mines, and they lift the player', () => {
    const game = at(0, 0, 12);
    run(game, TICK, { form: true });
    let most = 0, top = 0;
    run(game, 3, { fire: true }, () => {
      most = Math.max(most, game.mines.length);
      top = Math.max(top, game.player.pos.y);
    });
    expect(most).toBe(3);
    expect(top).toBeGreaterThan(1);
  });

  it('rams a target once per charge', () => {
    const game = createGame({ ...testRoom, targets: [{ x: 0, y: 1, z: 9 }] }, 'tusk');
    run(game, TICK, { form: true });
    run(game, 0.6, { fire: true });
    expect(game.stats.destroyed).toBe(1);
    expect(game.player.pos.z).toBeLessThan(9);
  });
});

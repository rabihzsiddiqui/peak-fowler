import { describe, expect, it } from 'vitest';
import { firstSolidHit, PLAYER_RADIUS, segmentVsSolid, SPACE_REACH, spaceAround, topAt } from '../src/sim/collision';
import { BURN, CRASH, EMBER, OVERCHARGE, OWN_SPELL_BONUS, POUND, RAM, SPELLS, type HunterId } from '../src/sim/arsenal';
import { carries, createGame as create, eyeOf, IDLE, jumpsLeft, lineUp, KILLS_TO_WIN, ranking, MAX_HEALTH, stepGame, TICK, type Command, type Game, type GameEvent, type Player } from '../src/sim/game';
import { arena, mews, testRoom, type Room, type Solid } from '../src/sim/room';

const idle: Command = IDLE;
const createGame = (room: Room, hunter: HunterId = 'kestrel') => create(room, [{ name: 'You', hunter }]);

function run(game: Game, seconds: number, cmd: Partial<Command> = {}, each?: () => void) {
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    stepGame(game, [{ ...idle, ...cmd }]);
    each?.();
  }
}

/** Taps the fire button every other tick. */
function tap(game: Game, seconds: number, cmd: Partial<Command> = {}) {
  for (let i = 0; i < Math.round(seconds / TICK); i++) stepGame(game, [{ ...idle, ...cmd, fire: i % 2 === 0 }]);
}

function at(x: number, y: number, z: number, hunter: HunterId = 'kestrel'): Game {
  const game = createGame(testRoom, hunter);
  game.players[0]!.pos = { x, y, z };
  return game;
}

function aimAt(game: Game, pos: { x: number; y: number; z: number }) {
  const eye = eyeOf(game.players[0]!);
  const dx = pos.x - eye.x, dy = pos.y - eye.y, dz = pos.z - eye.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

describe('movement', () => {
  it('stands still when nothing is pressed', () => {
    const game = createGame(testRoom);
    run(game, 1);
    expect(game.players[0]!.pos).toEqual(testRoom.spawns[0]!.pos);
    expect(game.players[0]!.grounded).toBe(true);
  });

  it('moves the way the player is facing', () => {
    const game = at(0, 0, 10);
    run(game, 0.5, { moveY: 1, yaw: Math.PI / 2 });
    expect(game.players[0]!.pos.x).toBeLessThan(-3);
    expect(game.players[0]!.pos.z).toBeCloseTo(10);
  });

  it('is no faster on a diagonal', () => {
    const game = at(0, 0, 13);
    run(game, 0.5, { moveX: 1, moveY: 1 });
    expect(Math.hypot(game.players[0]!.vel.x, game.players[0]!.vel.z)).toBeCloseTo(8.5);
  });

  it('stops at walls', () => {
    const game = at(0, 0, 13);
    run(game, 3, { moveY: -1 });
    expect(game.players[0]!.pos.z).toBeCloseTo(16 - PLAYER_RADIUS);
  });

  it('walks up the stairs and back down without leaving the ground', () => {
    const game = at(0, 0, 8);
    run(game, 1, { moveY: 1 }, () => expect(game.players[0]!.grounded).toBe(true));
    expect(game.players[0]!.pos.y).toBeCloseTo(1.8);
    run(game, 1, { moveY: -1 }, () => expect(game.players[0]!.grounded).toBe(true));
    expect(game.players[0]!.pos.y).toBeCloseTo(0);
  });

  it('cannot enter a flight of stairs from its side', () => {
    const game = at(-4, 0, 2);
    run(game, 1, { moveX: 1 });
    expect(game.players[0]!.pos.x).toBeLessThanOrEqual(-1.5 - PLAYER_RADIUS + 1e-6);
  });

  it('jumps higher with a second press, and only twice', () => {
    const peak = (presses: number[]) => {
      const game = createGame(testRoom);
      let top = 0;
      for (let i = 0; i < 120; i++) {
        stepGame(game, [{ ...idle, jump: presses.includes(i) }]);
        top = Math.max(top, game.players[0]!.pos.y);
      }
      expect(game.players[0]!.grounded).toBe(true);
      return top;
    };
    const single = peak([0]);
    const double = peak([0, 20]);
    expect(single).toBeGreaterThan(1.1);
    expect(double).toBeGreaterThan(2);
    expect(peak([0, 20, 40])).toBeCloseTo(double);
  });

  /** The highest point reached with jumps at some ticks and a change of form at others, all from the ground. */
  function climb(hunter: HunterId, inForm: boolean, jumps: number[], changes: number[] = []) {
    const game = createGame(testRoom, hunter);
    if (inForm) stepGame(game, [{ ...idle, form: true }]);
    let top = 0;
    for (let i = 0; i < 180; i++) {
      stepGame(game, [{ ...idle, jump: jumps.includes(i), form: changes.includes(i) }]);
      top = Math.max(top, game.players[0]!.pos.y);
    }
    expect(game.players[0]!.grounded).toBe(true);
    return top;
  }

  it('lets the bird jump three times, and only three', () => {
    const [one, two, three] = [climb('kestrel', true, [2]), climb('kestrel', true, [2, 22]), climb('kestrel', true, [2, 22, 42])];
    expect(two).toBeGreaterThan(one + 0.9);
    expect(three).toBeGreaterThan(two + 0.9);
    expect(climb('kestrel', true, [2, 22, 42, 62])).toBeCloseTo(three);
    expect(climb('tusk', true, [2, 22, 42])).toBeCloseTo(climb('tusk', true, [2]));
  });

  it('counts down the jumps that are left until landing', () => {
    const game = createGame(testRoom, 'kestrel'), p = game.players[0]!;
    stepGame(game, [{ ...idle, form: true }]);
    const seen: number[] = [];
    for (let i = 0; i < 180; i++) {
      stepGame(game, [{ ...idle, jump: [2, 22, 42, 62].includes(i) }]);
      if (seen.at(-1) !== jumpsLeft(p)) seen.push(jumpsLeft(p));
    }
    expect(seen).toEqual([3, 2, 1, 0, 3]);
  });

  it('counts jumps across a change of form in the air', () => {
    const three = climb('kestrel', true, [2, 22, 42]);
    // Two jumps as the hunter leave the bird one more, and three as the bird leave the hunter none.
    expect(climb('kestrel', false, [2, 22, 42, 62], [30])).toBeCloseTo(three);
    expect(climb('kestrel', true, [2, 22, 42, 62], [50])).toBeCloseTo(three);
  });

  for (const [name, room] of Object.entries({ castle: arena, mews })) {
    it(`flies from the jump pads of the ${name} to the ledge above without a hand on the controls`, () => {
      for (const { pos, vel } of room.pads) for (const hunter of ['kestrel', 'tusk'] as const) for (const inForm of [false, true]) {
        for (const [right, ahead] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) {
          const game = createGame(room, hunter), p = game.players[0]!, fast = Math.hypot(vel.x, vel.z);
          if (inForm) run(game, TICK, { form: true });
          p.pos = { x: pos.x + (vel.x * ahead - vel.z * right) / fast, y: pos.y, z: pos.z + (vel.z * ahead + vel.x * right) / fast };
          run(game, TICK);
          expect(p.grounded).toBe(false);
          run(game, 2.5);
          expect(p.grounded).toBe(true);
          expect(p.pos.y, `${hunter} ${inForm} ${right} ${ahead}`).toBeGreaterThan(3);
          // Once there, they stand still.
          expect(Math.hypot(p.vel.x, p.vel.z)).toBeLessThan(0.01);
        }
      }
    });
  }

  it('can still be steered after a jump pad', () => {
    const [{ pos, vel }] = arena.pads as [(typeof arena.pads)[number]], game = createGame(arena), p = game.players[0]!;
    p.pos = { ...pos };
    run(game, TICK);
    // Straight back against the throw.
    run(game, 0.8, { moveY: 1, yaw: Math.atan2(vel.x, vel.z) });
    expect(p.vel.x * vel.x + p.vel.z * vel.z).toBeLessThan(0);
  });

  it('cannot get over the outer walls', () => {
    const game = at(0, 6.9, -15);
    game.players[0]!.vel.y = 8;
    run(game, 1, { moveY: 1 });
    expect(game.players[0]!.pos.z).toBeGreaterThanOrEqual(-16 + PLAYER_RADIUS - 1e-6);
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
      stepGame(game, [cmd]);
      const { x, y, z } = game.players[0]!.pos;
      expect(Math.abs(x)).toBeLessThanOrEqual(12 - PLAYER_RADIUS + 1e-6);
      expect(Math.abs(z)).toBeLessThanOrEqual(16 - PLAYER_RADIUS + 1e-6);
      for (const s of testRoom.solids) {
        const inside =
          x + PLAYER_RADIUS > s.min.x + 1e-4 && x - PLAYER_RADIUS < s.max.x - 1e-4 &&
          z + PLAYER_RADIUS > s.min.z + 1e-4 && z - PLAYER_RADIUS < s.max.z - 1e-4 &&
          y + game.players[0]!.height > s.min.y + 1e-4 && y < topAt(s, x, z) - 1e-4;
        expect(inside, `inside a solid at tick ${i}`).toBe(false);
      }
    }
  });
});

describe('shooting', () => {
  it('fires as fast as the spell allows when tapped quickly', () => {
    const game = createGame(testRoom);
    tap(game, 1.5);
    const { shots } = game.players[0]!;
    expect(shots).toBeGreaterThanOrEqual(11);
    expect(shots).toBeLessThanOrEqual(1 + 1.5 / SPELLS.bolt.interval);
  });

  it('remembers a tap made just before the spell is ready', () => {
    const game = createGame(testRoom);
    for (const fire of [true, false, true, false]) run(game, TICK, { fire });
    expect(game.players[0]!.shots).toBe(1);
    run(game, 0.2);
    expect(game.players[0]!.shots).toBe(2);
  });

  it('destroys a target after six hits, then brings it back', () => {
    const game = createGame(testRoom);
    const target = game.targets[0]!;
    const aim = aimAt(game, target.pos);
    let ticks = 0;
    while (target.health > 0 && ticks++ < 300) stepGame(game, [{ ...idle, ...aim, fire: ticks % 2 === 0 }]);
    expect(game).toMatchObject({ destroyed: 1, players: [{ hits: 6 }] });
    run(game, 3);
    expect(target.health).toBe(60);
  });

  it('blocks what is aimed at a solid flight of stairs but lets it pass above the slope', () => {
    const stairs: Solid = {
      min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2, z: 2 }, rise: '+x', style: 'platform',
    };
    const shot = (y: number) => segmentVsSolid({ x: -1, y, z: 1 }, { x: 5, y, z: 1 }, stairs);
    expect(shot(1)).toBeCloseTo(0.5);
    expect(shot(2.1)).toBeNull();
    expect(firstSolidHit({ x: 0, y: 1, z: 14 }, { x: 0, y: 1, z: 13 }, testRoom.solids)).toBeNull();
  });
});

describe('spells', () => {
  it('casts a bolt on the press, charges while held and casts the charge on release', () => {
    const game = createGame(testRoom);
    const aim = aimAt(game, game.targets[0]!.pos);
    run(game, 1.2, { ...aim, fire: true });
    expect(game.players[0]).toMatchObject({ shots: 1, hits: 1, charge: 1 });
    run(game, 0.5, aim);
    expect(game).toMatchObject({ destroyed: 1, players: [{ shots: 2, hits: 2, charge: 0 }] });
  });

  it('does not cast twice for one short press', () => {
    const game = createGame(testRoom);
    run(game, 0.2, { fire: true });
    run(game, 0.5);
    expect(game.players[0]!.shots).toBe(1);
  });

  it('starts with only its own spell, and drops a picked-up one when it runs out', () => {
    const game = at(5, 0, -8);
    game.players[0]!.pos.x = 0;
    run(game, TICK, { select: 'ember' });
    expect(game.players[0]!.spell).toBe('bolt');

    game.players[0]!.pos.x = 5;
    run(game, TICK);
    expect(game.players[0]!.spell).toBe('ember');
    expect(game.players[0]!.ammo.ember).toBe(SPELLS.ember.ammo);
    expect(game.pickups[1]!.respawn).toBeGreaterThan(0);

    run(game, 7.5, { fire: true, yaw: Math.PI });
    expect(carries(game.players[0]!, 'ember')).toBe(false);
    expect(game.players[0]!.spell).toBe('bolt');
  });

  it('damages several targets with one ember', () => {
    const game = createGame({ ...testRoom, targets: [{ x: -1, y: 1, z: 7 }, { x: 1, y: 1, z: 7 }] }, 'tusk');
    run(game, TICK, { fire: true, pitch: -0.3 });
    run(game, 1, { pitch: -0.3 });
    expect(game.targets.every((t) => t.health < 60)).toBe(true);
    expect(game.players[0]).toMatchObject({ shots: 1, hits: 1 });
  });

  /** Holds fire for a while and lets go, then returns the last spell cast. */
  function charged(game: Game, held: number, cmd: Partial<Command> = {}) {
    const heard: Game['events'] = [];
    run(game, held, { ...cmd, fire: true }, () => heard.push(...game.events));
    stepGame(game, [{ ...idle, ...cmd }]);
    return { shot: game.shots.at(-1)!, cues: heard.filter((e) => e.type === 'charged').length };
  }

  it('overcharges a bolt that kestrel keeps holding, but not one that tusk holds', () => {
    const full = charged(createGame(testRoom), 1.1), over = charged(createGame(testRoom), 1.6);
    expect(full).toMatchObject({ cues: 0, shot: { over: false } });
    expect(over).toMatchObject({ cues: 1, shot: { over: true, size: OVERCHARGE.size, damage: OVERCHARGE.damage * OWN_SPELL_BONUS } });
    expect(over.shot.size).toBeGreaterThan(full.shot.size);

    const tusk = createGame(testRoom, 'tusk');
    tusk.players[0]!.ammo.bolt = 9;
    run(tusk, TICK, { select: 'bolt' });
    expect(charged(tusk, 3)).toMatchObject({ cues: 0, shot: { over: false } });
  });

  it('tells a charged bolt landing on a wall from one landing on a hunter, and both from the quick one before it', () => {
    const bursts = (held: number, foe: boolean) => {
      const game = create({ ...testRoom, targets: [] }, lineUp('kestrel', foe ? 1 : 0));
      const { pos } = game.players[0]!;
      if (foe) Object.assign(game.players[1]!, { pos: { ...pos, z: pos.z - 3 }, shield: 0, health: 1e4 });
      const heard: Game['events'] = [];
      run(game, held, { fire: true }, () => heard.push(...game.events));
      run(game, 1.5, {}, () => heard.push(...game.events));
      return heard.filter((e) => e.type === 'burst');
    };
    const quick = { charge: 0, over: false };
    expect(bursts(TICK, false)).toMatchObject([{ ...quick, body: false }]);
    expect(bursts(1.2, false)).toMatchObject([{ ...quick, body: false }, { charge: 1, over: false, body: false }]);
    expect(bursts(1.6, false)).toMatchObject([{ ...quick, body: false }, { over: true, body: false }]);
    expect(bursts(1.6, true)).toMatchObject([{ ...quick, body: true }, { over: true, body: true }]);
  });

  /** Overcharges a Bolt at an opponent 15 m ahead who then moves sideways, and tells whether it struck them. */
  function gold(aside: number, { held = 1.6, speed = 0, solids = [] as Solid[] } = {}): boolean {
    const spawns = [{ pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, { pos: { x: 0, y: 0, z: -15 }, yaw: 0 }];
    const game = create({ ...testRoom, solids: [...testRoom.solids.filter((s) => s.style === 'floor'), ...solids], targets: [], spawns }, [{ name: 'a', hunter: 'kestrel' }, { name: 'b', hunter: 'kestrel' }]);
    const [me, foe] = [game.players[0]!, game.players[1]!];
    Object.assign(me.pos, { x: 0, y: 0, z: 0 });
    Object.assign(foe.pos, { x: 0, y: 0, z: -15 });
    foe.shield = 0;
    const cmd = { ...idle, ...aimAt(game, { x: aside, y: 1, z: -15 }) };
    for (let i = 0; i < Math.round(held / TICK); i++) stepGame(game, [{ ...cmd, fire: true }, idle]);
    for (let i = 0; i < 40; i++) stepGame(game, [cmd, { ...idle, moveX: speed }]);
    return me.hits > 0;
  }

  it('draws an overcharged bolt to someone close to the crosshair, and no other bolt', () => {
    expect(gold(1.6)).toBe(true);
    expect(gold(-1.6)).toBe(true);
    expect(gold(1.6, { held: 1.1 })).toBe(false);
    expect(gold(3)).toBe(false);
  });

  it('can still be dodged by running, and does not bend around walls', () => {
    const wall: Solid = { ...testRoom.solids[0]!, min: { x: -1, y: 0, z: -8 }, max: { x: 1, y: 3, z: -7 } };
    expect(gold(0)).toBe(true);
    expect(gold(-1, { speed: 1 })).toBe(false);
    // Aiming ahead of them still works as before.
    expect(gold(1.8, { speed: 1 })).toBe(true);
    expect(gold(1.6, { solids: [wall] })).toBe(false);
  });

  it('charges ember for tusk, but not for kestrel', () => {
    expect(charged(createGame(testRoom, 'tusk'), 2)).toMatchObject({ cues: 1, shot: { kind: 'ember', radius: EMBER.chargedRadius, burn: BURN.time } });

    const kestrel = createGame(testRoom);
    kestrel.players[0]!.ammo.ember = 9;
    run(kestrel, TICK, { select: 'ember' });
    expect(charged(kestrel, 1.7)).toMatchObject({ cues: 0, shot: { kind: 'ember', radius: EMBER.radius, burn: 0 } });
    expect(kestrel.players[0]!.shots).toBe(3);
  });

  it('burns for a few seconds after a charged ember', () => {
    const game = createGame({ ...testRoom, targets: [{ x: 0, y: 1, z: 2 }] }, 'tusk');
    const target = game.targets[0]!;
    target.burn = { by: 0, left: BURN.time, next: BURN.interval };
    let burns = 0;
    run(game, BURN.time + 1, {}, () => (burns += game.events.filter((e) => e.type === 'burn').length));
    expect(burns).toBe(BURN.time / BURN.interval);
    expect(target.health).toBeCloseTo(60 - burns * BURN.damage);
    expect(target.burn).toBeNull();
  });

  /** The height and distance of a blast jump: a run ahead if there is a `pace`, then an Ember straight down in mid-jump. */
  function blastJump(hunter: HunterId, charge: number, pace = 0) {
    const game = createGame({ ...arena, solids: [arena.solids[0]!], pads: [], pickups: [] }, hunter), p = game.players[0]!;
    p.pos = { x: 0, y: 0, z: 15 };
    p.spell = 'ember';
    p.ammo.ember = 1;
    const cmd = { pitch: -1.5, moveY: pace };
    if (charge) run(game, charge, { pitch: -1.5, charge: true });
    run(game, 0.05, { ...cmd, jump: true, charge: charge > 0 });
    let top = 0;
    run(game, 3, { ...cmd, fire: !charge }, () => (top = p.grounded ? top : Math.max(top, p.pos.y)));
    return { top, health: p.health };
  }

  it('throws its caster onto a balcony, and a charged one throws tusk further', () => {
    const kestrel = blastJump('kestrel', 0), tusk = blastJump('tusk', 0), charged = blastJump('tusk', EMBER.chargeTime + 0.1);
    for (const { top } of [kestrel, tusk]) {
      expect(top).toBeGreaterThan(3.8);
      expect(top).toBeLessThan(5);
    }
    expect(charged.top).toBeGreaterThan(tusk.top + 2);
    expect(tusk.health).toBeLessThan(MAX_HEALTH);
    expect(kestrel.health).toBeCloseTo(tusk.health);
    // Slightly more, with no burn after it.
    expect(charged.health).toBeLessThan(tusk.health);
    expect(charged.health).toBeGreaterThanOrEqual(MAX_HEALTH - EMBER.chargedSelfDamage);
  });

  it('keeps the speed of a blast jump while steering along, and still lets them turn back', () => {
    const fly = (moveY: number) => {
      const game = at(0, 0, 14), p = game.players[0]!;
      run(game, 0.2, { moveY: 1 });
      // From a blast behind them.
      game.shots.push({ id: 1, owner: 0, kind: 'ember', pos: { x: 0, y: 0.1, z: p.pos.z + 1 }, vel: { x: 0, y: -20, z: 0 }, life: 1, damage: 1, size: 0.1, radius: EMBER.radius, burn: 0, charge: 0, over: false });
      run(game, 0.05, { moveY });
      const speed = -p.vel.z;
      run(game, 0.3, { moveY });
      expect(p.grounded).toBe(false);
      return { speed, after: -p.vel.z };
    };
    const along = fly(1), against = fly(-1);
    expect(along.speed).toBeGreaterThan(8.5);
    expect(along.after).toBeGreaterThanOrEqual(along.speed - 0.01);
    expect(against.after).toBeLessThan(against.speed - 5);
  });

  it('hits instantly with the ray', () => {
    const game = createGame(testRoom);
    game.players[0]!.ammo.ray = 1;
    const aim = aimAt(game, game.targets[0]!.pos);
    run(game, 0.3, { ...aim, select: 'ray' });
    run(game, TICK, { ...aim, fire: true });
    expect(game.destroyed).toBe(1);
  });
});

describe('movement forms', () => {
  it('fits through the tunnel only in a form, and cannot stand up inside', () => {
    const standing = at(-5, 0, -2);
    run(standing, 2, { moveX: 1 });
    expect(standing.players[0]!.pos.x).toBeLessThan(-3);

    for (const hunter of ['kestrel', 'tusk'] as const) {
      const game = at(-5, 0, -2, hunter);
      run(game, TICK, { form: true });
      while (game.players[0]!.pos.x < 0) run(game, TICK, { moveX: 1 });
      expect(game.players[0]!.spell).toBe('ray');
      run(game, TICK, { form: true });
      expect(game.players[0]!.inForm).toBe(true);
      run(game, 1, { moveX: 1 });
      expect(game.players[0]!.pos.x).toBeGreaterThan(3);
      run(game, TICK, { form: true });
      expect(game.players[0]!.inForm).toBe(false);
    }
  });

  it('drops at most three mines, and they lift the player', () => {
    const game = at(0, 0, 12);
    run(game, TICK, { form: true });
    let most = 0, top = 0;
    run(game, 3, { fire: true }, () => {
      most = Math.max(most, game.mines.length);
      top = Math.max(top, game.players[0]!.pos.y);
    });
    expect(most).toBe(3);
    expect(top).toBeGreaterThan(1);
  });

  it('readies the ram again whether he stays a boar or not', () => {
    const game = at(0, 0, 10, 'tusk'), p = game.players[0]!;
    run(game, TICK, { form: true });
    run(game, TICK, { fire: true });
    expect(p.ramCooldown).toBeCloseTo(RAM.cooldown);
    run(game, TICK * 2);
    run(game, TICK, { form: true });
    expect(p.inForm).toBe(false);
    run(game, RAM.cooldown);
    expect(p.ramCooldown).toBe(0);
  });

  it('rams a target once per charge', () => {
    const game = createGame({ ...testRoom, targets: [{ x: 0, y: 1, z: 9 }] }, 'tusk');
    run(game, TICK, { form: true });
    run(game, 0.6, { fire: true });
    expect(game.targets[0]!.health).toBe(10);
    expect(game.players[0]!.pos.z).toBeLessThan(9);
  });

  /** Tusk and Kestrel on open ground, with her three metres ahead of him. */
  function faceOff(): Game {
    const game = create(testRoom, [{ name: 'You', hunter: 'tusk' }, { name: 'Kestrel', hunter: 'kestrel' }]);
    game.targets = [];
    Object.assign(game.players[0]!, { pos: { x: 4, y: 0, z: 12 }, yaw: 0, shield: 0 });
    Object.assign(game.players[1]!, { pos: { x: 4, y: 0, z: 9 }, shield: 0 });
    stepGame(game, [{ ...idle, form: true }, idle]);
    return game;
  }

  it('throws whoever the boar hits ahead of him, and slows him down', () => {
    const game = faceOff(), [boar, victim] = game.players as [Player, Player];
    const slams: GameEvent[] = [];
    let top = 0, fastest = 0;
    for (let i = 0; i < 60; i++) {
      stepGame(game, [{ ...idle, fire: i === 0 }, idle]);
      slams.push(...game.events.filter((e) => e.type === 'slam'));
      if (slams.length) fastest = Math.max(fastest, Math.hypot(boar.vel.x, boar.vel.z));
      top = Math.max(top, victim.pos.y);
    }
    expect(slams).toHaveLength(1);
    expect(slams[0]).toMatchObject({ by: 0, victim: 1 });
    expect(victim.health).toBe(MAX_HEALTH - RAM.damage);
    expect(top).toBeGreaterThan(0.4);
    expect(9 - victim.pos.z).toBeGreaterThan(4);
    // They fly clear of him instead of being run through.
    expect(victim.pos.z).toBeLessThan(boar.pos.z - 1);
    expect(fastest).toBeLessThan(RAM.push);
  });

  it('neither hurts nor throws someone who has only just come back', () => {
    const game = faceOff(), victim = game.players[1]!;
    victim.shield = 5;
    for (let i = 0; i < 30; i++) {
      stepGame(game, [{ ...idle, fire: i === 0 }, idle]);
      expect(game.events.some((e) => e.type === 'slam')).toBe(false);
    }
    expect(victim.pos.z).toBeCloseTo(9);
    expect(victim.health).toBe(MAX_HEALTH);
  });

  type Shock = Extract<GameEvent, { type: 'shock' }>;
  const DEGREE = Math.PI / 180;
  /** The boar charges from a place, facing north unless `yaw` turns him, with a wall behind him at z = 16. Returns the shockwaves of a second. */
  function charge(game: Game, from: { x: number; y: number; z: number }, cmd: Partial<Command>): Shock[] {
    const shocks: Shock[] = [], boar = game.players[0]!;
    Object.assign(boar, { pos: { ...from }, grounded: from.y === 0, shield: 0, vel: { x: 0, y: 0, z: 0 }, ramCooldown: 0 });
    for (let i = 0; i < 60; i++) {
      stepGame(game, [{ ...idle, ...cmd, fire: i === 0 }, idle]);
      shocks.push(...game.events.filter((e) => e.type === 'shock'));
    }
    return shocks;
  }

  it('sends out a shockwave from a wall that the boar hits nearly head-on, and only then', () => {
    const slanted = (degrees: number, from = { x: 4, y: 0, z: 12.5 }) => charge(faceOff(), from, { yaw: Math.PI + degrees * DEGREE });
    for (const degrees of [0, 10, -10, 30, -30]) expect(slanted(degrees), `${degrees}`).toHaveLength(1);
    for (const degrees of [40, -40, 60, 80, 90, -90]) expect(slanted(degrees), `${degrees}`).toHaveLength(0);
    // Along the wall, touching it and turned into it a little.
    for (const degrees of [85, 90, -85]) expect(slanted(degrees, { x: 0, y: 0, z: 16 - PLAYER_RADIUS }), `${degrees}`).toHaveLength(0);
    // Without a run-up there is no force in it, and out in the open there is nothing to hit.
    expect(slanted(0, { x: 4, y: 0, z: 16 - PLAYER_RADIUS - 0.3 })).toHaveLength(0);
    expect(slanted(0, { x: 4, y: 0, z: 2 })).toHaveLength(0);
  });

  it('hurts whoever is near that wall less than a direct hit would, and throws them away from it', () => {
    const game = faceOff(), victim = game.players[1]!;
    Object.assign(victim, { pos: { x: 6, y: 0, z: 15 } });
    expect(charge(game, { x: 4, y: 0, z: 12.5 }, { yaw: Math.PI })).toHaveLength(1);
    const lost = MAX_HEALTH - victim.health;
    expect(lost).toBeGreaterThan(8);
    expect(lost).toBeLessThanOrEqual(CRASH.damage);
    expect(CRASH.damage).toBeLessThan(RAM.damage);
    expect(victim.pos.x).toBeGreaterThan(7);
    expect(game.players[0]!.health).toBe(MAX_HEALTH);
    const far = faceOff();
    Object.assign(far.players[1]!, { pos: { x: 9, y: 0, z: 15 } });
    charge(far, { x: 4, y: 0, z: 12.5 }, { yaw: Math.PI });
    expect(far.players[1]!.health).toBe(MAX_HEALTH);
  });

  it('adds no shockwave to a direct hit', () => {
    const game = faceOff(), victim = game.players[1]!;
    Object.assign(victim, { pos: { x: 4, y: 0, z: 14.8 } });
    expect(charge(game, { x: 4, y: 0, z: 12.5 }, { yaw: Math.PI })).toHaveLength(0);
    expect(victim.health).toBe(MAX_HEALTH - RAM.damage);
  });

  it('dives at the ground when he aims down in the air, harder and wider from higher up', () => {
    const down = { yaw: 0, pitch: -80 * DEGREE };
    const waves = [1.2, 3, 6].map((y) => {
      const game = faceOff(), victim = game.players[1]!;
      Object.assign(victim, { pos: { x: 5.8, y: 0, z: 12 } });
      const [shock, ...more] = charge(game, { x: 4, y, z: 12 }, down);
      expect(more).toHaveLength(0);
      expect(shock!.pos.y).toBeCloseTo(0);
      return { radius: shock!.radius, lost: MAX_HEALTH - victim.health };
    });
    for (const key of ['radius', 'lost'] as const) {
      expect(waves[1]![key]).toBeGreaterThan(waves[0]![key]);
      expect(waves[2]![key]).toBeGreaterThan(waves[1]![key]);
    }
    expect(waves[2]!.radius).toBeCloseTo(POUND.most.radius);
    expect(waves[2]!.lost).toBeLessThan(RAM.damage);
  });

  it('charges as ever on the ground, off a low step, or without aiming far enough down', () => {
    const dives = (y: number, degrees: number) => charge(faceOff(), { x: 4, y, z: 12 }, { pitch: -degrees * DEGREE }).length;
    expect(dives(0, 80)).toBe(0);
    expect(dives(0.3, 80)).toBe(0);
    expect(dives(3, 25)).toBe(0);
    expect(dives(3, 40)).toBe(1);
  });

  it('hits someone he dives onto once, not again with the shockwave', () => {
    const game = faceOff(), victim = game.players[1]!;
    Object.assign(victim, { pos: { x: 4, y: 0, z: 12 } });
    expect(charge(game, { x: 4, y: 5, z: 12 }, { pitch: -85 * DEGREE })).toHaveLength(1);
    expect(victim.health).toBe(MAX_HEALTH - RAM.damage);
  });

  it('leaves someone behind cover alone', () => {
    const game = faceOff(), victim = game.players[1]!;
    // The crate is between them.
    Object.assign(victim, { pos: { x: -8, y: 0, z: 2.4 } });
    expect(charge(game, { x: -8, y: 0, z: 8.5 }, { yaw: 0 })).toHaveLength(1);
    expect(victim.health).toBe(MAX_HEALTH);
  });
});

describe('matches', () => {
  const entrants = [{ name: 'A', hunter: 'kestrel' as const }, { name: 'B', hunter: 'tusk' as const }];

  /** Two players facing each other, five metres apart, past their spawn shields. */
  function duel(): Game {
    const game = create(arena, entrants, true);
    for (const p of game.players) p.shield = 0;
    Object.assign(game.players[0]!, { pos: { x: 14, y: 0, z: 17 } });
    Object.assign(game.players[1]!, { pos: { x: 9.5, y: 0, z: 18 } });
    return game;
  }
  const shootB = (game: Game) => ({ ...idle, ...aimAt(game, { ...game.players[1]!.pos, y: 1 }), fire: !game.players[0]!.fireHeld });

  it('scores a defeat, brings the loser back far away, and shields them', () => {
    const game = duel();
    let ticks = 0;
    while (game.players[1]!.health > 0 && ticks++ < 300) stepGame(game, [shootB(game)]);
    expect(game.players[0]).toMatchObject({ kills: 1, deaths: 0 });
    expect(game.players[1]).toMatchObject({ kills: 0, deaths: 1 });
    run(game, 3.1);
    const b = game.players[1]!;
    expect(b.health).toBe(100);
    expect(b.shield).toBeGreaterThan(0);
    expect(Math.hypot(b.pos.x - 14, b.pos.z - 17)).toBeGreaterThan(25);
  });

  it('ends on the last needed defeat or when time runs out', () => {
    const game = duel();
    game.players[0]!.kills = KILLS_TO_WIN - 1;
    for (let i = 0; i < 300; i++) stepGame(game, [shootB(game)]);
    expect(game.match!.over).toBe(true);
    expect(ranking(game)[0]!.name).toBe('A');

    const timed = duel();
    timed.match!.timeLeft = 0.5;
    run(timed, 1);
    expect(timed.match!.over).toBe(true);
  });

  it.each([['kestrel', 'bolt', 'ray'], ['tusk', 'ember', 'bolt']] as const)('keeps the charge of %s when walking over a new spell', (hunter, own, found) => {
    const game = createGame({ ...testRoom, pickups: [] }, hunter), p = game.players[0]!;
    const hold = { ...IDLE, charge: true };
    for (let i = 0; i < 40; i++) stepGame(game, [hold]);
    const before = p.charge;
    expect(before).toBeGreaterThan(0.5);
    game.pickups.push({ kind: found, pos: { ...p.pos }, respawn: 0 });
    stepGame(game, [hold]);
    expect(p.ammo[found]).toBe(SPELLS[found].ammo);
    expect(p.spell).toBe(own);
    expect(p.charge).toBeGreaterThan(before);
    stepGame(game, [IDLE]);
    expect(game.events.find((e) => e.type === 'fire')).toMatchObject({ spell: own });
    for (let i = 0; i < 60; i++) stepGame(game, [IDLE]);
    expect(p.spell).toBe(own);
  });

  it('heals with a health pickup, but not at full health', () => {
    const game = duel();
    const a = game.players[0]!;
    a.pos = { x: 0, y: 1, z: 19 };
    run(game, 0.1);
    expect(game.pickups.every((p) => p.respawn <= 0)).toBe(true);
    a.health = 30;
    run(game, 0.1);
    expect(a.health).toBe(80);
  });

  /** Tusk casts straight at the floor, after holding for `held` seconds. */
  function castAtFloor(game: Game, held: number) {
    for (let i = 0; i < Math.round(held / TICK); i++) stepGame(game, [idle, { ...idle, pitch: -1.4, fire: true }]);
    for (let i = 0; i < 12; i++) stepGame(game, [idle, { ...idle, pitch: -1.4 }]);
  }

  it('hurts the caster with their own ember, but less than anyone else', () => {
    const game = duel();
    const b = game.players[1]!;
    castAtFloor(game, TICK);
    expect(b.shots).toBe(1);
    expect(b.health).toBeLessThan(100);
    expect(b.health).toBeGreaterThan(100 - SPELLS.ember.damage * OWN_SPELL_BONUS * EMBER.selfDamage - 1);
    expect(b.burn).toBeNull();
    expect(b.hits).toBe(0);
  });

  it('hurts the caster with their own charged ember without burning them, and gives nobody the point', () => {
    const game = duel();
    const b = game.players[1]!;
    b.health = 60;
    // The first cast comes with the press and the second with the release.
    castAtFloor(game, 2);
    expect(b.health).toBeLessThan(60);
    expect(b.burn).toBeNull();
    b.health = 1;
    castAtFloor(game, 2);
    expect(b).toMatchObject({ deaths: 1, kills: 0, burn: null });
    expect(game.players[0]!.kills).toBe(0);
  });

  it('never hurts the caster with their own seeds', () => {
    const game = duel();
    const a = game.players[0]!;
    let blasts = 0;
    for (let i = 0; i < 120; i++) {
      stepGame(game, [{ ...idle, form: i === 0, fire: i === 10 }, idle]);
      blasts += game.events.filter((e) => e.type === 'blast').length;
    }
    expect(blasts).toBe(1);
    expect(a.health).toBe(100);
  });
});

describe('space around an animal', () => {
  const still = { x: 0, y: 0, z: 0 };

  it('is open away from walls', () => {
    const { headroom, ...sides } = spaceAround(arena.solids, { x: 17, y: 0, z: 15 }, still, 0);
    expect(sides).toEqual({ left: SPACE_REACH, right: SPACE_REACH, ahead: SPACE_REACH, behind: SPACE_REACH, above: SPACE_REACH });
    expect(headroom).toBeGreaterThan(2);
  });

  it('shows each wall of a tunnel on its own side', () => {
    const space = spaceAround(arena.solids, { x: 17.6, y: 0, z: 0 }, still, 0);
    expect(space.right).toBeCloseTo(0.4);
    expect(space.left).toBeCloseTo(1.6);
    const turned = spaceAround(arena.solids, { x: 17.6, y: 0, z: 0 }, still, Math.PI);
    expect(turned.left).toBeCloseTo(0.4);
    const across = spaceAround(arena.solids, { x: 17.6, y: 0, z: 0 }, still, Math.PI / 2);
    expect(across.behind).toBeCloseTo(0.4);
    expect(across.ahead).toBeCloseTo(1.6);
    expect(across.above).toBeCloseTo(0.8);
    expect(across.headroom).toBeCloseTo(1.25);
  });

  it('does not take stairs or a ceiling high over the floor for a tunnel', () => {
    for (const { solids } of [arena, mews]) {
      for (const flight of solids.filter((s) => s.rise)) {
        const [x, z] = [(flight.min.x + flight.max.x) / 2, (flight.min.z + flight.max.z) / 2], y = topAt(flight, x, z);
        if (firstSolidHit({ x, y: y + 0.1, z }, { x, y: y + 4, z }, solids) !== null) continue;
        for (const [side, up] of [['x', '+x'], ['x', '-x'], ['z', '+z'], ['z', '-z']] as const) {
          const uphill = { ...still, [side]: up[0] === '+' ? 13 : -13 };
          expect(spaceAround(solids, { x, y, z }, uphill, 0).headroom).toBeGreaterThan(2);
        }
      }
    }
    const floor: Solid[] = [
      { min: { x: -5, y: -1, z: -5 }, max: { x: 5, y: 0, z: 5 }, style: 'floor' },
      { min: { x: -5, y: 4, z: -5 }, max: { x: 5, y: 5, z: 5 }, style: 'floor' },
    ];
    expect(spaceAround(floor, { x: 0, y: 3, z: 0 }, still, 0).headroom).toBeGreaterThan(2);
  });

  it('sees a tunnel coming at full speed', () => {
    const at = { x: 17.6, y: 0, z: 13.5 };
    expect(spaceAround(arena.solids, at, still, 0).right).toBe(SPACE_REACH);
    expect(spaceAround(arena.solids, at, { x: 0, y: 0, z: -13 }, 0).right).toBeCloseTo(0.4);
  });
});

describe('the mews', () => {
  it.each(['kestrel', 'tusk'] as const)('lets %s climb a burrow to the roost as an animal', (hunter) => {
    const game = createGame(mews, hunter);
    const p = game.players[0]!;
    p.pos = { x: 11, y: 0, z: 1 };
    run(game, TICK, { form: true });
    for (let i = 0; i < 3 / TICK; i++) {
      const out = p.pos.z > 15.9;
      stepGame(game, [{ ...idle, yaw: out ? Math.PI / 2 : Math.PI, moveY: p.pos.x > 7 ? 1 : 0 }]);
    }
    expect(p.inForm).toBe(true);
    expect(p.pos.x).toBeLessThan(8);
    expect(p.pos.y).toBeCloseTo(4);
  });

  it('puts out more pickups for a crowd than for a duel', () => {
    const count = (players: number) =>
      create(mews, Array.from({ length: players }, () => ({ name: '', hunter: 'kestrel' as const })), true).pickups.length;
    expect([2, 3, 4].map(count)).toEqual([5, 9, 9]);
  });

  it('is the same after half a turn', () => {
    const key = (s: Solid, turn: number) => {
      const xs = [s.min.x * turn, s.max.x * turn].sort((a, b) => a - b), zs = [s.min.z * turn, s.max.z * turn].sort((a, b) => a - b);
      return [...xs, s.min.y, s.max.y, ...zs].map((n) => n + 0).join();
    };
    expect(mews.solids.map((s) => key(s, -1)).sort()).toEqual(mews.solids.map((s) => key(s, 1)).sort());
  });
});

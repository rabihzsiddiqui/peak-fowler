import { describe, expect, it } from 'vitest';
import { Bot, type Skill } from '../src/sim/bots';
import { createGame, KILLS_TO_WIN, MATCH_SECONDS, stepGame, TICK, type Game } from '../src/sim/game';
import { findPath, navFor } from '../src/sim/nav';
import { arena, ARENAS, mews, type Room } from '../src/sim/room';

describe('finding the way', () => {
  it.each(Object.entries(ARENAS))('connects every spawn point and pickup in the %s', (_, room) => {
    const nav = navFor(room);
    const places = [...room.spawns, ...room.pickups].map((p) => nav.nearest(p.pos));
    for (const from of places) {
      for (const to of places) expect(findPath(nav, from, to), `${from} to ${to}`).not.toBeNull();
    }
  });

  it('marks tunnels as too low to stand in', () => {
    const nav = navFor(arena);
    expect(nav.nodes[nav.nearest({ x: 0.5, y: 0, z: 0.5 })]!.low).toBe(true);
    expect(nav.nodes[nav.nearest({ x: 0.5, y: 3.2, z: 0.5 })]!.low).toBe(false);
  });
});

describe('bot matches', () => {
  function playMatch(skills: Skill[], seed: number, room: Room = arena): Game {
    const entrants = skills.map((name, i) => ({ name, hunter: i % 2 ? ('tusk' as const) : ('kestrel' as const) }));
    const game = createGame(room, entrants, true);
    const bots = skills.map((skill, i) => new Bot(game, i, skill, seed + i * 99));
    const standing = skills.map(() => 0);
    while (!game.match!.over) {
      stepGame(game, bots.map((bot) => bot.think(game)));
      for (const p of game.players) {
        const still = p.health > 0 && Math.hypot(p.vel.x, p.vel.z) < 0.3;
        standing[p.id] = still ? standing[p.id]! + TICK : 0;
        expect(standing[p.id], `${p.name} stuck at ${JSON.stringify(p.pos)}`).toBeLessThan(5);
      }
    }
    return game;
  }

  it.each([1, 2, 3])('plays a full match to a result without getting stuck (seed %i)', (seed) => {
    const game = playMatch(['medium', 'medium', 'medium', 'medium'], seed);
    expect(Math.max(...game.players.map((p) => p.kills))).toBe(KILLS_TO_WIN);
    expect(game.match!.timeLeft).toBeLessThan(MATCH_SECONDS);
    for (const p of game.players) expect(p.shots).toBeGreaterThan(10);
  });

  it.each([1, 2, 3])('plays a full match in the mews without getting stuck (seed %i)', (seed) => {
    const game = playMatch(['medium', 'medium', 'medium', 'medium'], seed, mews);
    for (const p of game.players) expect(p.shots).toBeGreaterThan(10);
  });

  it.each([['easy', 0.25], ['medium', 0.35]] as const)('mostly misses someone who keeps dodging on %s', (skill, most) => {
    let shots = 0, hits = 0;
    for (const seed of [1, 2, 3]) {
      const game = createGame(arena, [{ name: 'You', hunter: 'tusk' }, { name: 'Bot', hunter: 'kestrel' }], true);
      const dodger = new Bot(game, 0, 'medium', seed * 77), bot = new Bot(game, 1, skill, seed * 991);
      for (let t = 0; t < 60; t += TICK) {
        stepGame(game, [{ ...dodger.think(game), fire: false }, bot.think(game)]);
        hits += game.events.filter((e) => e.type === 'hit' && e.victim === 0).length;
        game.players[0]!.health = 100;
      }
      shots += game.players[1]!.shots;
    }
    expect(hits / shots).toBeLessThan(most);
    expect(hits).toBeGreaterThan(5);
  });

  it('is harder to beat on higher settings', () => {
    let easy = 0, hard = 0;
    for (const seed of [10, 20, 30, 40]) {
      const game = playMatch(['easy', 'hard', 'hard', 'easy'], seed);
      easy += game.players[0]!.kills + game.players[3]!.kills;
      hard += game.players[1]!.kills + game.players[2]!.kills;
    }
    expect(hard).toBeGreaterThan(easy * 1.3);
  });
});

import * as THREE from 'three';
import { HUNTERS, type SpellId } from '../sim/arsenal';
import { EYE_HEIGHT, type Game, type GameEvent, type Player, type Shot } from '../sim/game';
import type { Room } from '../sim/room';
import { lookDirection, type Vec3 } from '../sim/vec';
import type { Graphics } from '../settings';
import { prepareWisps, STIRRED_AREA, STIRRED_MIST } from './mist';
import { FARTHEST, MIST, MistGrid, type MistOptions } from './mistGrid';

// What stirs the mist on the ground: hunters and animals on the move, jumps and landings, and spells. It reads the game
// and never changes it, so the rules and the bots play the same with or without it.

/** What someone leaves behind as they move: how wide, how fully the air follows, how fast it parts, and how much mist goes. */
interface Wake {
  radius: number;
  hold: number;
  aside: number;
  /** For each metre they cover. */
  clear: number;
}
const WALK: Wake = { radius: 0.95, hold: 9, aside: 0.55, clear: 1.7 };
const WAKES: Record<'mine' | 'ram', Wake> = {
  /** The bird's wings reach further than her body. */
  mine: { radius: 1.25, hold: 9, aside: 0.5, clear: 1.2 },
  ram: { radius: 1.15, hold: 12, aside: 0.7, clear: 2 },
};
/** The share of their speed that the air behind someone takes on. */
const FOLLOW = 0.45;
/** Slower than this, in metres a second, someone leaves the mist alone. */
const SLOWEST = 0.4;
/** A place this many metres from the last can't have been reached on foot. */
const LEAP = 3;
/** Eddies peel off behind a runner, left and right in turn: metres between them, to the side, their size, and their speed. */
const EDDIES = { every: 1.5, aside: 0.55, radius: 1, spin: 0.3 };

/** A cast pushes the air ahead of the hand: metres ahead, how wide, how fast and how much it clears. */
const CASTS: Record<SpellId, { ahead: number; radius: number; speed: number; clear: number }> = {
  bolt: { ahead: 1.5, radius: 1, speed: 3.5, clear: 0.25 },
  ember: { ahead: 1.4, radius: 1.3, speed: 4.5, clear: 0.4 },
  ray: { ahead: 2, radius: 1.5, speed: 6, clear: 0.6 },
};
/** The height of the hand's swing. It moves through the mist, whatever the height of the eyes. */
const SWING = 0.7;
/** The air that a charged Bolt adds to that, from none to full. */
const CHARGED = 1.6;

/** Numbers as the graphics card wants them, worked out once: from -`FARTHEST` to `FARTHEST` in small steps. */
const STEPS = 4096;
let halves: Uint16Array | undefined;

export class Stirring {
  /** Absent while the mist lies still, so that it costs nothing. */
  private grid?: MistGrid;
  private room?: Room;
  private last: Vec3[] = [];
  /** For each player, metres since their last eddy, and the side of the next one. */
  private eddies: { gone: number; side: number }[] = [];

  constructor(private readonly options: MistOptions = MIST) {}

  /** Follows the players into a new game. */
  enter(room: Room): void {
    this.room = room;
    this.stop();
  }

  adjust({ mist }: Graphics): void {
    if (mist !== 'interactive') this.stop();
    else if (!this.grid) this.start();
  }

  private stop(): void {
    this.grid = undefined;
    STIRRED_AREA.set(0, 0, 0, 0);
  }

  private start(): void {
    if (!this.room) return;
    const { width, depth, cell, minX, minZ } = (this.grid = new MistGrid(this.room.solids, this.options));
    prepareWisps();
    halves ??= Uint16Array.from({ length: STEPS + 1 }, (_, i) => THREE.DataUtils.toHalfFloat((i / STEPS) * 2 * FARTHEST - FARTHEST));
    // A picture can't change its size on the graphics card, so the old one goes.
    STIRRED_MIST.dispose();
    STIRRED_MIST.image = { data: new Uint16Array(width * depth * 4), width, height: depth };
    STIRRED_AREA.set(minX, minZ, 1 / (width * cell), 1 / (depth * cell));
    this.last = [];
    this.eddies = [];
    this.show();
  }

  /** Hands the grid to the graphics card. */
  private show(): void {
    const { density, carriedX, carriedZ } = this.grid!, data = STIRRED_MIST.image.data as Uint16Array, scale = STEPS / (2 * FARTHEST), table = halves!;
    for (let i = 0, at = 0; i < density.length; i++, at += 4) {
      data[at] = table[((density[i]! + FARTHEST) * scale + 0.5) | 0]!;
      data[at + 1] = table[((carriedX[i]! + FARTHEST) * scale + 0.5) | 0]!;
      data[at + 2] = table[((carriedZ[i]! + FARTHEST) * scale + 0.5) | 0]!;
    }
    STIRRED_MIST.needsUpdate = true;
  }

  /** What happened in a tick of the game. */
  handle(game: Game): void {
    if (!this.grid) return;
    for (const event of game.events) this.react(game, event);
  }

  private react(game: Game, e: GameEvent): void {
    const grid = this.grid!, p = game.players[e.by]!;
    switch (e.type) {
      case 'jump':
        return grid.burst({ at: p.pos, radius: 1.3, speed: 2.4, clear: 0.35 });
      case 'land':
        return grid.burst({ at: p.pos, radius: p.hunter === 'tusk' ? 2.1 : 1.6, speed: p.hunter === 'tusk' ? 4 : 2.8, clear: 0.55 });
      case 'pad':
        return grid.burst({ at: p.pos, radius: 2.4, speed: 5, clear: 0.7 });
      case 'form':
        return grid.burst({ at: p.pos, radius: 2.2, speed: 2, spin: 4, clear: 0.5 });
      case 'spawn':
        this.last[e.by] = { ...p.pos };
        return grid.burst({ at: p.pos, radius: 2, speed: 1.5, spin: 3, clear: 0.4 });
      case 'fire':
        return this.cast(p, e.spell, e.charge);
      case 'ray':
        return this.ray(e.from, e.to);
      case 'blast':
        return grid.burst({ at: e.pos, radius: e.radius * 1.4, speed: e.seed ? 5 : 9, spin: e.seed ? 2.5 : 0, clear: 0.95 });
      case 'burst':
        return grid.burst({ at: e.pos, radius: 0.8 + e.charge * 1.2 + (e.over ? 0.6 : 0), speed: 2.5 + e.charge * 4, clear: 0.35 + e.charge * 0.5 });
      case 'slam':
        return grid.burst({ at: e.pos, radius: 2.4, speed: 6, clear: 0.7 });
      case 'shock':
        return grid.burst({ at: e.pos, radius: e.radius * 1.3, speed: 6 + 4 * e.force, clear: 0.9 });
      case 'destroyed':
        return grid.burst({ at: e.pos, radius: 2.2, speed: 3, spin: 2, clear: 0.6 });
    }
  }

  private cast(p: Player, spell: SpellId, charge: number): void {
    const { ahead, radius, speed, clear } = CASTS[spell], more = 1 + charge * CHARGED;
    const { x, z } = lookDirection(p.yaw, 0), y = p.pos.y + SWING;
    this.grid!.stroke({
      from: { x: p.pos.x + x * 0.5, y, z: p.pos.z + z * 0.5 }, to: { x: p.pos.x + x * ahead * more, y, z: p.pos.z + z * ahead * more },
      radius, drag: { x: x * speed * more, z: z * speed * more }, hold: 0.6, aside: 0.8, clear: Math.min(0.9, clear * more),
    });
  }

  /** The beam cuts a lane, wherever it comes close to the ground. */
  private ray(from: Vec3, to: Vec3): void {
    const x = to.x - from.x, z = to.z - from.z, long = Math.hypot(x, z) || 1;
    this.grid!.stroke({ from: { ...from, y: from.y - EYE_HEIGHT + SWING }, to, radius: 0.8, drag: { x: (x / long) * 5, z: (z / long) * 5 }, hold: 0.8, aside: 2.5, clear: 0.9 });
  }

  /** Follows everyone to where they are drawn now, and lets the mist flow. */
  update(game: Game, at: Vec3[], dt: number): void {
    const { grid } = this;
    if (!grid || dt <= 0) return;
    game.players.forEach((p, i) => {
      if (p.health > 0) this.walk(p, at[i]!, dt);
      this.last[i] = { x: at[i]!.x, y: at[i]!.y, z: at[i]!.z };
    });
    for (const shot of game.shots) this.fly(shot, dt);
    if (grid.update(dt)) this.show();
  }

  private walk(p: Player, now: Vec3, dt: number): void {
    const before = this.last[p.id];
    if (!before) return;
    const x = now.x - before.x, z = now.z - before.z, gone = Math.hypot(x, z), speed = gone / dt;
    if (speed < SLOWEST || gone > LEAP) return;
    const { radius, hold, aside, clear } = p.inForm ? WAKES[HUNTERS[p.hunter].form.attack] : WALK;
    this.grid!.stroke({
      from: before, to: now, radius, drag: { x: (x / dt) * FOLLOW, z: (z / dt) * FOLLOW },
      hold: 1 - Math.exp(-hold * dt), aside: aside * speed * Math.min(1, hold * dt), clear: 1 - Math.exp(-clear * gone),
    });
    const eddy = (this.eddies[p.id] ??= { gone: 0, side: 1 });
    eddy.gone += gone;
    if (eddy.gone < EDDIES.every) return;
    eddy.gone = 0;
    eddy.side *= -1;
    const off = (EDDIES.aside * eddy.side) / gone;
    this.grid!.burst({ at: { x: now.x - z * off, y: now.y, z: now.z + x * off }, radius: EDDIES.radius, spin: -eddy.side * speed * EDDIES.spin });
  }

  /** A spell in flight draws a thin line through the mist. */
  private fly({ pos, vel, size }: Shot, dt: number): void {
    const { grid } = this;
    grid!.stroke({
      from: { x: pos.x - vel.x * dt, y: pos.y - vel.y * dt, z: pos.z - vel.z * dt }, to: pos,
      radius: 0.5 + size, drag: { x: vel.x * 0.08, z: vel.z * 0.08 }, hold: 0.5, aside: 1.5, clear: 0.5,
    });
  }
}

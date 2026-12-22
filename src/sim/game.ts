import { firstSolidHit, moveBody, segmentVsSphere, type Body } from './collision';
import type { Room } from './room';
import { lookDirection, vec, type Vec3 } from './vec';

// The rules of the game. Nothing in src/sim may touch the browser or the renderer,
// so the same code can later run on a server.

export const TICK = 1 / 60;
export const EYE_HEIGHT = 1.6;
export const TARGET_RADIUS = 0.6;
export const TARGET_HEALTH = 60;

const RUN_SPEED = 8;
const GROUND_ACCEL = 80;
const AIR_ACCEL = 28;
const GRAVITY = 20;
const JUMP_SPEED = 7.2;
const DOUBLE_JUMP_SPEED = 6.8;
const COYOTE_TIME = 0.1; // a jump still counts as a ground jump just after leaving a ledge
const JUMP_BUFFER = 0.1; // a press just before landing still jumps

const FIRE_INTERVAL = 0.15;
const PULSE_SPEED = 60;
const PULSE_LIFE = 1.2;
const PULSE_DAMAGE = 12;
const TARGET_RESPAWN = 2.5;

export interface Command {
  /** Strafe right and move forward, together at most length 1. */
  moveX: number;
  moveY: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  fire: boolean;
}

export interface Player extends Body {
  yaw: number;
  pitch: number;
  jumpHeld: boolean;
  jumpBuffer: number;
  coyote: number;
  airJumpUsed: boolean;
  fireCooldown: number;
}

export interface Pulse {
  id: number;
  pos: Vec3;
  vel: Vec3;
  life: number;
}

export interface Target {
  pos: Vec3;
  health: number;
  respawn: number;
}

export type GameEvent =
  | { type: 'fire' | 'jump' | 'land' }
  | { type: 'impact'; pos: Vec3 }
  | { type: 'hit' | 'destroyed'; pos: Vec3; target: number };

export interface Game {
  room: Room;
  player: Player;
  pulses: Pulse[];
  targets: Target[];
  nextPulseId: number;
  stats: { shots: number; hits: number; destroyed: number };
  /** What happened during the latest tick, for sound and effects. */
  events: GameEvent[];
}

export function createGame(room: Room): Game {
  return {
    room,
    player: {
      pos: { ...room.spawn.pos },
      vel: vec(),
      grounded: true,
      yaw: room.spawn.yaw,
      pitch: 0,
      jumpHeld: false,
      jumpBuffer: 0,
      coyote: 0,
      airJumpUsed: false,
      fireCooldown: 0,
    },
    pulses: [],
    targets: room.targets.map((pos) => ({ pos: { ...pos }, health: TARGET_HEALTH, respawn: 0 })),
    nextPulseId: 1,
    stats: { shots: 0, hits: 0, destroyed: 0 },
    events: [],
  };
}

export const eyeOf = (p: Player): Vec3 => ({ x: p.pos.x, y: p.pos.y + EYE_HEIGHT, z: p.pos.z });

export function stepGame(game: Game, cmd: Command): void {
  game.events = [];
  stepPulses(game);
  stepPlayer(game, cmd);
  stepTargets(game);
}

function stepPlayer(game: Game, cmd: Command): void {
  const p = game.player;
  p.yaw = cmd.yaw;
  p.pitch = cmd.pitch;

  const length = Math.max(1, Math.hypot(cmd.moveX, cmd.moveY));
  const right = (cmd.moveX / length) * RUN_SPEED;
  const forward = (cmd.moveY / length) * RUN_SPEED;
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
  const dx = right * cos - forward * sin - p.vel.x;
  const dz = -right * sin - forward * cos - p.vel.z;
  const maxChange = (p.grounded ? GROUND_ACCEL : AIR_ACCEL) * TICK;
  const scale = Math.min(1, maxChange / (Math.hypot(dx, dz) || 1));
  p.vel.x += dx * scale;
  p.vel.z += dz * scale;

  p.jumpBuffer = cmd.jump && !p.jumpHeld ? JUMP_BUFFER : p.jumpBuffer - TICK;
  p.jumpHeld = cmd.jump;
  p.coyote = p.grounded ? COYOTE_TIME : p.coyote - TICK;
  if (p.grounded) p.airJumpUsed = false;

  if (p.jumpBuffer > 0 && (p.coyote > 0 || !p.airJumpUsed)) {
    if (p.coyote > 0) {
      p.vel.y = JUMP_SPEED;
    } else {
      p.vel.y = DOUBLE_JUMP_SPEED;
      p.airJumpUsed = true;
    }
    p.jumpBuffer = 0;
    p.coyote = 0;
    p.grounded = false;
    game.events.push({ type: 'jump' });
  }

  const wasGrounded = p.grounded;
  p.vel.y -= GRAVITY * TICK;
  moveBody(p, game.room.solids, TICK);
  if (p.grounded && !wasGrounded) game.events.push({ type: 'land' });

  p.fireCooldown = Math.max(0, p.fireCooldown - TICK);
  if (cmd.fire && p.fireCooldown < 1e-6) {
    p.fireCooldown = FIRE_INTERVAL;
    const dir = lookDirection(p.yaw, p.pitch);
    game.pulses.push({
      id: game.nextPulseId++,
      pos: eyeOf(p),
      vel: { x: dir.x * PULSE_SPEED, y: dir.y * PULSE_SPEED, z: dir.z * PULSE_SPEED },
      life: PULSE_LIFE,
    });
    game.stats.shots++;
    game.events.push({ type: 'fire' });
  }
}

function stepPulses(game: Game): void {
  game.pulses = game.pulses.filter((pulse) => {
    const from = pulse.pos;
    const to = {
      x: from.x + pulse.vel.x * TICK,
      y: from.y + pulse.vel.y * TICK,
      z: from.z + pulse.vel.z * TICK,
    };
    let t = firstSolidHit(from, to, game.room.solids) ?? Infinity;
    let hit = -1;
    game.targets.forEach((target, i) => {
      if (target.health <= 0) return;
      const at = segmentVsSphere(from, to, target.pos, TARGET_RADIUS);
      if (at !== null && at < t) {
        t = at;
        hit = i;
      }
    });

    if (t <= 1) {
      const pos = {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
        z: from.z + (to.z - from.z) * t,
      };
      const target = game.targets[hit];
      if (!target) {
        game.events.push({ type: 'impact', pos });
        return false;
      }
      target.health -= PULSE_DAMAGE;
      game.stats.hits++;
      if (target.health <= 0) {
        target.respawn = TARGET_RESPAWN;
        game.stats.destroyed++;
      }
      game.events.push({ type: target.health <= 0 ? 'destroyed' : 'hit', pos, target: hit });
      return false;
    }

    pulse.pos = to;
    pulse.life -= TICK;
    return pulse.life > 0;
  });
}

function stepTargets(game: Game): void {
  for (const target of game.targets) {
    if (target.health > 0) continue;
    target.respawn -= TICK;
    if (target.respawn <= 0) target.health = TARGET_HEALTH;
  }
}

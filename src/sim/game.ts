import {
  BEAM, HUNTERS, LOB, MINE, OWN_WEAPON_BONUS, PULSE, RAM, WEAPON_ORDER, WEAPONS, type HunterId, type WeaponId,
} from './arsenal';
import { fitsAt, firstSolidHit, moveBody, segmentVsSphere, type Body } from './collision';
import type { Room } from './room';
import { lookDirection, vec, type Vec3 } from './vec';

// The rules of the game. Nothing in src/sim may touch the browser or the renderer,
// so the same code can later run on a server.

export const TICK = 1 / 60;
export const STAND_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.6;
export const TARGET_RADIUS = 0.6;
export const TARGET_HEALTH = 60;

const GROUND_ACCEL = 80;
const AIR_ACCEL = 28;
const GRAVITY = 20;
const JUMP_SPEED = 7.2;
const DOUBLE_JUMP_SPEED = 6.8;
const COYOTE_TIME = 0.1; // a jump still counts as a ground jump just after leaving a ledge
const JUMP_BUFFER = 0.1; // a press just before landing still jumps

const BLAST_PUSH = 8.5;
const TARGET_RESPAWN = 2.5;
const PICKUP_REACH = 1.2;
const PICKUP_RESPAWN = 8;
const MIN_CHARGE = 0.25; // releasing earlier fires an ordinary shot

export interface Command {
  /** Strafe right and move forward, together at most length 1. */
  moveX: number;
  moveY: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  fire: boolean;
  /** Hold to charge a pulse shot, let go to fire it. */
  charge: boolean;
  /** Switches between the hunter and their movement form on each press. */
  form: boolean;
  /** Weapon to switch to, if carried. */
  select: WeaponId | null;
  /** Steps through carried weapons: 1 for next, -1 for previous. */
  cycle: number;
}

export interface Player extends Body {
  hunter: HunterId;
  inForm: boolean;
  weapon: WeaponId;
  /** Shots left for picked-up weapons. A missing entry means it is not carried. */
  ammo: Partial<Record<WeaponId, number>>;
  yaw: number;
  pitch: number;
  charge: number; // 0 to 1
  cooldown: number;
  ramTime: number;
  ramCooldown: number;
  ramHits: number[];
  jumpHeld: boolean;
  formHeld: boolean;
  jumpBuffer: number;
  coyote: number;
  airJumpUsed: boolean;
}

export interface Shot {
  id: number;
  kind: 'pulse' | 'lob';
  pos: Vec3;
  vel: Vec3;
  life: number;
  damage: number;
  size: number;
}

export interface Mine {
  id: number;
  pos: Vec3;
  fuse: number;
}

export interface Target {
  pos: Vec3;
  health: number;
  respawn: number;
}

export interface Pickup {
  weapon: WeaponId;
  pos: Vec3;
  respawn: number;
}

export type GameEvent =
  | { type: 'jump' | 'land' | 'form' | 'switch' | 'pickup' | 'mine' | 'ram' }
  | { type: 'fire'; weapon: WeaponId; charge: number }
  | { type: 'beam'; from: Vec3; to: Vec3 }
  | { type: 'blast'; pos: Vec3; radius: number }
  | { type: 'impact'; pos: Vec3 }
  | { type: 'hit' | 'destroyed'; pos: Vec3 };

export interface Game {
  room: Room;
  player: Player;
  shots: Shot[];
  mines: Mine[];
  targets: Target[];
  pickups: Pickup[];
  nextId: number;
  stats: { shots: number; hits: number; destroyed: number };
  /** What happened during the latest tick, for sound and effects. */
  events: GameEvent[];
}

export function createGame(room: Room, hunter: HunterId = 'kestrel'): Game {
  return {
    room,
    player: {
      hunter,
      pos: { ...room.spawn.pos },
      vel: vec(),
      height: STAND_HEIGHT,
      grounded: true,
      inForm: false,
      weapon: HUNTERS[hunter].weapon,
      ammo: {},
      yaw: room.spawn.yaw,
      pitch: 0,
      charge: 0,
      cooldown: 0,
      ramTime: 0,
      ramCooldown: 0,
      ramHits: [],
      jumpHeld: false,
      formHeld: false,
      jumpBuffer: 0,
      coyote: 0,
      airJumpUsed: false,
    },
    shots: [],
    mines: [],
    targets: room.targets.map((pos) => ({ pos: { ...pos }, health: TARGET_HEALTH, respawn: 0 })),
    pickups: room.pickups.map((p) => ({ weapon: p.weapon, pos: { ...p.pos }, respawn: 0 })),
    nextId: 1,
    stats: { shots: 0, hits: 0, destroyed: 0 },
    events: [],
  };
}

export const eyeOf = (p: Player): Vec3 => ({ x: p.pos.x, y: p.pos.y + EYE_HEIGHT, z: p.pos.z });

export const carries = (p: Player, weapon: WeaponId): boolean =>
  weapon === HUNTERS[p.hunter].weapon || (p.ammo[weapon] ?? 0) > 0;

export function stepGame(game: Game, cmd: Command): void {
  game.events = [];
  stepShots(game);
  stepMines(game);
  switchForm(game, cmd);
  switchWeapon(game, cmd);
  movePlayer(game, cmd);
  if (game.player.inForm) formAttack(game, cmd);
  else useWeapon(game, cmd);
  stepPickups(game);
  for (const target of game.targets) {
    if (target.health > 0) continue;
    target.respawn -= TICK;
    if (target.respawn <= 0) target.health = TARGET_HEALTH;
  }
}

function switchForm(game: Game, cmd: Command): void {
  const p = game.player;
  const pressed = cmd.form && !p.formHeld;
  p.formHeld = cmd.form;
  if (!pressed) return;
  // There may be no room to stand up, for example inside a tunnel.
  if (p.inForm && !fitsAt(p.pos, STAND_HEIGHT, game.room.solids)) return;
  p.inForm = !p.inForm;
  p.height = p.inForm ? HUNTERS[p.hunter].form.height : STAND_HEIGHT;
  p.charge = 0;
  p.ramTime = 0;
  game.events.push({ type: 'form' });
}

function switchWeapon(game: Game, cmd: Command): void {
  const p = game.player;
  let wanted = cmd.select;
  if (cmd.cycle) {
    const carried = WEAPON_ORDER.filter((w) => carries(p, w));
    const at = carried.indexOf(p.weapon) + Math.sign(cmd.cycle);
    wanted = carried[(at + carried.length) % carried.length] ?? null;
  }
  if (!wanted || wanted === p.weapon || !carries(p, wanted)) return;
  equip(game, wanted);
}

function equip(game: Game, weapon: WeaponId): void {
  const p = game.player;
  p.weapon = weapon;
  p.charge = 0;
  p.cooldown = Math.max(p.cooldown, 0.15);
  game.events.push({ type: 'switch' });
}

function movePlayer(game: Game, cmd: Command): void {
  const p = game.player;
  const { speed, form } = HUNTERS[p.hunter];
  p.yaw = cmd.yaw;
  p.pitch = cmd.pitch;

  if (p.ramTime <= 0) {
    const length = Math.max(1, Math.hypot(cmd.moveX, cmd.moveY));
    const top = p.inForm ? form.speed : speed;
    const right = (cmd.moveX / length) * top;
    const forward = (cmd.moveY / length) * top;
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    const dx = right * cos - forward * sin - p.vel.x;
    const dz = -right * sin - forward * cos - p.vel.z;
    const maxChange = (p.grounded ? (p.inForm ? form.accel : GROUND_ACCEL) : AIR_ACCEL) * TICK;
    const scale = Math.min(1, maxChange / (Math.hypot(dx, dz) || 1));
    p.vel.x += dx * scale;
    p.vel.z += dz * scale;
  }

  p.jumpBuffer = cmd.jump && !p.jumpHeld ? JUMP_BUFFER : p.jumpBuffer - TICK;
  p.jumpHeld = cmd.jump;
  p.coyote = p.grounded ? COYOTE_TIME : p.coyote - TICK;
  if (p.grounded) p.airJumpUsed = false;

  // Only the standing hunter can double jump. Forms trade it for speed and size.
  const airJump = !p.inForm && !p.airJumpUsed;
  if (p.jumpBuffer > 0 && (p.coyote > 0 || airJump)) {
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
}

function useWeapon(game: Game, cmd: Command): void {
  const p = game.player;
  p.cooldown = Math.max(0, p.cooldown - TICK);
  const ready = p.cooldown < 1e-6;

  if (p.weapon === 'pulse' && cmd.charge) {
    if (ready) p.charge = Math.min(1, p.charge + TICK / PULSE.chargeTime);
    return;
  }
  const charge = p.charge >= MIN_CHARGE ? p.charge : 0;
  const released = p.charge > 0;
  p.charge = 0;
  if (!ready || !(cmd.fire || released)) return;

  const weapon = p.weapon;
  const own = weapon === HUNTERS[p.hunter].weapon;
  const bonus = own ? OWN_WEAPON_BONUS : 1;
  const damage = WEAPONS[weapon].damage;
  p.cooldown = WEAPONS[weapon].interval;
  game.stats.shots++;
  game.events.push({ type: 'fire', weapon, charge });

  const eye = eyeOf(p);
  const dir = lookDirection(p.yaw, p.pitch);
  const push = (kind: Shot['kind'], speed: number, lift: number, life: number, dmg: number, size: number) =>
    game.shots.push({
      id: game.nextId++, kind, pos: eye, life, damage: dmg * bonus, size,
      vel: { x: dir.x * speed, y: dir.y * speed + lift, z: dir.z * speed },
    });
  if (weapon === 'pulse') {
    push('pulse', PULSE.speed, 0, PULSE.life, damage + (PULSE.chargedDamage - damage) * charge, PULSE.chargedSize * charge);
  } else if (weapon === 'lob') {
    push('lob', LOB.speed, LOB.lift, LOB.life, damage, 0.12);
  } else {
    fireBeam(game, eye, dir, damage * bonus);
  }

  if (!own) {
    p.ammo[weapon] = (p.ammo[weapon] ?? 0) - 1;
    if (!carries(p, weapon)) equip(game, HUNTERS[p.hunter].weapon);
  }
}

function fireBeam(game: Game, from: Vec3, dir: Vec3, damage: number): void {
  const far = { x: from.x + dir.x * BEAM.range, y: from.y + dir.y * BEAM.range, z: from.z + dir.z * BEAM.range };
  const hit = trace(game, from, far, 0);
  game.events.push({ type: 'beam', from, to: hit?.pos ?? far });
  if (!hit) return;
  if (hit.target) {
    game.stats.hits++;
    hurt(game, hit.target, damage, hit.pos);
  } else {
    game.events.push({ type: 'impact', pos: hit.pos });
  }
}

function formAttack(game: Game, cmd: Command): void {
  const p = game.player;
  p.cooldown = Math.max(0, p.cooldown - TICK);
  p.ramCooldown = Math.max(0, p.ramCooldown - TICK);

  if (HUNTERS[p.hunter].form.attack === 'mine') {
    if (!cmd.fire || p.cooldown > 1e-6 || game.mines.length >= MINE.max) return;
    p.cooldown = MINE.interval;
    game.mines.push({ id: game.nextId++, pos: { x: p.pos.x, y: p.pos.y + 0.1, z: p.pos.z }, fuse: MINE.fuse });
    game.events.push({ type: 'mine' });
    return;
  }

  if (cmd.fire && p.ramCooldown < 1e-6) {
    p.ramTime = RAM.time;
    p.ramCooldown = RAM.cooldown;
    p.ramHits = [];
    p.vel.x = -Math.sin(p.yaw) * RAM.speed;
    p.vel.z = -Math.cos(p.yaw) * RAM.speed;
    game.events.push({ type: 'ram' });
  }
  if (p.ramTime <= 0) return;
  p.ramTime -= TICK;
  const centre = { x: p.pos.x, y: p.pos.y + p.height / 2, z: p.pos.z };
  game.targets.forEach((target, i) => {
    if (target.health <= 0 || p.ramHits.includes(i)) return;
    if (distance(centre, target.pos) > RAM.reach + TARGET_RADIUS) return;
    p.ramHits.push(i);
    hurt(game, target, RAM.damage, target.pos);
  });
}

function stepShots(game: Game): void {
  game.shots = game.shots.filter((shot) => {
    if (shot.kind === 'lob') shot.vel.y -= LOB.gravity * TICK;
    const from = shot.pos;
    const to = {
      x: from.x + shot.vel.x * TICK,
      y: from.y + shot.vel.y * TICK,
      z: from.z + shot.vel.z * TICK,
    };
    const hit = trace(game, from, to, shot.size);
    if (hit) {
      if (shot.kind === 'lob') {
        if (blast(game, hit.pos, LOB.radius, shot.damage)) game.stats.hits++;
      } else if (hit.target) {
        game.stats.hits++;
        hurt(game, hit.target, shot.damage, hit.pos);
      } else {
        game.events.push({ type: 'impact', pos: hit.pos });
      }
      return false;
    }
    shot.pos = to;
    shot.life -= TICK;
    return shot.life > 0;
  });
}

function stepMines(game: Game): void {
  const ready: Mine[] = [];
  game.mines = game.mines.filter((mine) => {
    mine.fuse -= TICK;
    const touched = game.targets.some((t) => t.health > 0 && distance(t.pos, mine.pos) < TARGET_RADIUS + 1);
    if (mine.fuse > 0 && !touched) return true;
    ready.push(mine);
    return false;
  });
  for (const mine of ready) blast(game, mine.pos, MINE.radius, MINE.damage);
}

function stepPickups(game: Game): void {
  const p = game.player;
  for (const pickup of game.pickups) {
    if (pickup.respawn > 0) {
      pickup.respawn -= TICK;
      continue;
    }
    const near = Math.hypot(pickup.pos.x - p.pos.x, pickup.pos.z - p.pos.z) < PICKUP_REACH;
    if (!near || Math.abs(pickup.pos.y - p.pos.y) > PICKUP_REACH) continue;
    const { weapon } = pickup;
    // A hunter's own weapon is unlimited, and a full one should stay for later.
    if (weapon === HUNTERS[p.hunter].weapon || p.ammo[weapon] === WEAPONS[weapon].ammo) continue;
    const isNew = !carries(p, weapon);
    p.ammo[weapon] = WEAPONS[weapon].ammo;
    pickup.respawn = PICKUP_RESPAWN;
    game.events.push({ type: 'pickup' });
    if (isNew) equip(game, weapon);
  }
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The first solid or live target along a segment. `size` widens targets for bigger shots. */
function trace(game: Game, from: Vec3, to: Vec3, size: number): { pos: Vec3; target?: Target } | null {
  let t = firstSolidHit(from, to, game.room.solids) ?? Infinity;
  let target: Target | undefined;
  for (const candidate of game.targets) {
    if (candidate.health <= 0) continue;
    const at = segmentVsSphere(from, to, candidate.pos, TARGET_RADIUS + size);
    if (at !== null && at < t) {
      t = at;
      target = candidate;
    }
  }
  if (t > 1) return null;
  const pos = {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    z: from.z + (to.z - from.z) * t,
  };
  return { pos, target };
}

/** Damages targets in range, weaker towards the edge, and pushes the player. Returns whether it hit a target. */
function blast(game: Game, pos: Vec3, radius: number, damage: number): boolean {
  game.events.push({ type: 'blast', pos, radius });
  let hit = false;
  for (const target of game.targets) {
    if (target.health <= 0) continue;
    const gap = Math.max(0, distance(pos, target.pos) - TARGET_RADIUS);
    if (gap >= radius || !canReach(game, target.pos, pos)) continue;
    hit = true;
    hurt(game, target, damage * (1 - 0.6 * (gap / radius)), target.pos);
  }

  // Players do not hurt themselves, so mines and lobs double as a way to climb.
  const p = game.player;
  const centre = { x: p.pos.x, y: p.pos.y + p.height / 2, z: p.pos.z };
  const gap = distance(pos, centre);
  if (gap < radius && canReach(game, centre, pos)) {
    const push = BLAST_PUSH * (1 - 0.4 * (gap / radius));
    const away = Math.max(gap, 0.4);
    p.vel.x += ((centre.x - pos.x) / away) * push * 0.6;
    p.vel.z += ((centre.z - pos.z) / away) * push * 0.6;
    p.vel.y = Math.max(p.vel.y, push);
    p.grounded = false;
    p.coyote = 0;
  }
  return hit;
}

/** Whether nothing solid stands between a point and a blast, which itself usually sits on a surface. */
function canReach(game: Game, from: Vec3, blastPos: Vec3): boolean {
  const t = firstSolidHit(from, blastPos, game.room.solids);
  return t === null || (1 - t) * distance(from, blastPos) < 0.15;
}

function hurt(game: Game, target: Target, damage: number, pos: Vec3): void {
  target.health -= damage;
  const destroyed = target.health <= 0;
  if (destroyed) {
    target.respawn = TARGET_RESPAWN;
    game.stats.destroyed++;
  }
  game.events.push({ type: destroyed ? 'destroyed' : 'hit', pos });
}

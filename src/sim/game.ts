import {
  RAY, HUNTERS, EMBER, MINE, OWN_SPELL_BONUS, BOLT, RAM, SPELL_ORDER, SPELLS, type HunterId, type SpellId,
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
const AIR_JUMP_SPEED = 6.8;
const HUNTER_JUMPS = 2; // in a row, counting the one from the ground
const COYOTE_TIME = 0.1; // a jump still counts as a ground jump just after leaving a ledge
const JUMP_BUFFER = 0.1; // a press just before landing still jumps

export const MAX_HEALTH = 100;
export const KILLS_TO_WIN = 10;
export const MATCH_SECONDS = 300;
export const RESPAWN_SECONDS = 3;
const SPAWN_SHIELD = 1.5; // seconds without taking damage, ended early by attacking
const HEALTH_PICKUP = 50;
const PAD_REACH = 1;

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
  /** Switches between the hunter and their movement form on each press. */
  form: boolean;
  /** Spell to switch to, if carried. */
  select: SpellId | null;
  /** Steps through carried spells: 1 for next, -1 for previous. */
  cycle: number;
}

export const IDLE: Command = {
  moveX: 0, moveY: 0, yaw: 0, pitch: 0, jump: false, fire: false, form: false, select: null, cycle: 0,
};

export interface Player extends Body {
  id: number; // index in game.players
  name: string;
  health: number;
  respawn: number;
  shield: number;
  kills: number;
  deaths: number;
  /** Shots fired and shots that hit someone or something. */
  shots: number;
  hits: number;
  hunter: HunterId;
  inForm: boolean;
  spell: SpellId;
  /** Shots left for picked-up spells. A missing entry means it is not carried. */
  ammo: Partial<Record<SpellId, number>>;
  yaw: number;
  pitch: number;
  charge: number; // 0 to 1
  cooldown: number;
  ramTime: number;
  ramCooldown: number;
  ramHits: string[];
  fireHeld: boolean;
  /** A press waiting for the spell to be ready, so fast tapping never loses a shot. */
  fireQueued: boolean;
  jumpHeld: boolean;
  formHeld: boolean;
  jumpBuffer: number;
  coyote: number;
  /** Jumps made in the air since last touching the ground. */
  airJumps: number;
}

export interface Shot {
  id: number;
  owner: number;
  kind: 'bolt' | 'ember';
  pos: Vec3;
  vel: Vec3;
  life: number;
  damage: number;
  size: number;
}

export interface Mine {
  id: number;
  owner: number;
  pos: Vec3;
  fuse: number;
}

export interface Target {
  pos: Vec3;
  health: number;
  respawn: number;
}

export interface Pickup {
  kind: SpellId | 'health';
  pos: Vec3;
  respawn: number;
}

/** `by` is the player who caused the event. */
export type GameEvent =
  | { type: 'jump' | 'land' | 'form' | 'switch' | 'pickup' | 'mine' | 'ram' | 'pad' | 'spawn'; by: number }
  | { type: 'fire'; by: number; spell: SpellId; charge: number }
  | { type: 'ray'; by: number; from: Vec3; to: Vec3 }
  | { type: 'blast'; by: number; pos: Vec3; radius: number }
  | { type: 'impact'; by: number; pos: Vec3 }
  | { type: 'hit'; by: number; pos: Vec3; victim?: number }
  | { type: 'destroyed'; by: number; pos: Vec3; victim?: number };

export interface Game {
  room: Room;
  players: Player[];
  shots: Shot[];
  mines: Mine[];
  targets: Target[];
  pickups: Pickup[];
  nextId: number;
  destroyed: number; // practice targets
  /** Absent when practising. */
  match?: { timeLeft: number; over: boolean };
  /** What happened during the latest tick, for sound and effects. */
  events: GameEvent[];
}

function createPlayer(id: number, name: string, hunter: HunterId): Player {
  return {
    id, name, hunter,
    pos: vec(), vel: vec(), height: STAND_HEIGHT, grounded: true,
    health: 0, respawn: 0, shield: 0, kills: 0, deaths: 0, shots: 0, hits: 0,
    inForm: false, spell: HUNTERS[hunter].spell, ammo: {},
    yaw: 0, pitch: 0, charge: 0, cooldown: 0, ramTime: 0, ramCooldown: 0, ramHits: [], fireHeld: false, fireQueued: false,
    jumpHeld: false, formHeld: false, jumpBuffer: 0, coyote: 0, airJumps: 0,
  };
}

export function createGame(room: Room, entrants: { name: string; hunter: HunterId }[], match = false): Game {
  const game: Game = {
    room,
    players: entrants.map((e, i) => createPlayer(i, e.name, e.hunter)),
    shots: [],
    mines: [],
    targets: room.targets.map((pos) => ({ pos: { ...pos }, health: TARGET_HEALTH, respawn: 0 })),
    pickups: room.pickups.filter((p) => entrants.length >= (p.crowd ?? 0)).map((p) => ({ kind: p.kind, pos: { ...p.pos }, respawn: 0 })),
    nextId: 1,
    destroyed: 0,
    events: [],
  };
  if (match) game.match = { timeLeft: MATCH_SECONDS, over: false };
  for (const p of game.players) spawn(game, p);
  game.events = [];
  return game;
}

export const eyeOf = (p: Player): Vec3 => ({ x: p.pos.x, y: p.pos.y + EYE_HEIGHT, z: p.pos.z });

export const carries = (p: Player, spell: SpellId): boolean =>
  spell === HUNTERS[p.hunter].spell || (p.ammo[spell] ?? 0) > 0;

/** The spheres that shots can hit, from the feet up. */
export function bodySpheres(p: Player): { pos: Vec3; radius: number }[] {
  const at = (y: number) => ({ x: p.pos.x, y: p.pos.y + y, z: p.pos.z });
  if (p.inForm) return [{ pos: at(p.height / 2), radius: 0.6 }];
  return [{ pos: at(0.45), radius: 0.45 }, { pos: at(1), radius: 0.5 }, { pos: at(1.55), radius: 0.35 }];
}

export const centreOf = (p: Player): Vec3 => ({ x: p.pos.x, y: p.pos.y + p.height / 2, z: p.pos.z });

/** Players ordered by kills, then by fewest deaths. */
export const ranking = (game: Game): Player[] =>
  [...game.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

/** Advances the game by one tick, with one command per player. */
export function stepGame(game: Game, commands: Command[]): void {
  game.events = [];
  if (game.match) {
    if (game.match.over) return;
    game.match.timeLeft = Math.max(0, game.match.timeLeft - TICK);
  }
  stepShots(game);
  stepMines(game);
  for (const p of game.players) {
    if (p.health <= 0) {
      p.respawn -= TICK;
      if (p.respawn <= 0) spawn(game, p);
      continue;
    }
    const cmd = commands[p.id] ?? IDLE;
    p.shield = Math.max(0, p.shield - TICK);
    switchForm(game, p, cmd);
    switchSpell(game, p, cmd);
    movePlayer(game, p, cmd);
    if (p.inForm) formAttack(game, p, cmd);
    else useSpell(game, p, cmd);
    p.fireHeld = cmd.fire;
  }
  stepPickups(game);
  for (const target of game.targets) {
    if (target.health > 0) continue;
    target.respawn -= TICK;
    if (target.respawn <= 0) target.health = TARGET_HEALTH;
  }
  if (game.match && (game.match.timeLeft <= 0 || game.players.some((p) => p.kills >= KILLS_TO_WIN))) {
    game.match.over = true;
  }
}

/** Puts a player at the free spawn point farthest from everyone else. */
function spawn(game: Game, p: Player): void {
  const others = game.players.filter((o) => o !== p && o.health > 0);
  const room = (s: Room['spawns'][number]) => Math.min(Infinity, ...others.map((o) => distance(o.pos, s.pos)));
  const best = game.room.spawns.reduce((a, b) => (room(b) > room(a) ? b : a));
  Object.assign(p, createPlayer(p.id, p.name, p.hunter), {
    kills: p.kills, deaths: p.deaths, shots: p.shots, hits: p.hits,
    pos: { ...best.pos }, yaw: best.yaw, health: MAX_HEALTH, shield: SPAWN_SHIELD,
  });
  game.events.push({ type: 'spawn', by: p.id });
}

function switchForm(game: Game, p: Player, cmd: Command): void {
  const pressed = cmd.form && !p.formHeld;
  p.formHeld = cmd.form;
  if (!pressed) return;
  // There may be no room to stand up, for example inside a tunnel.
  if (p.inForm && !fitsAt(p.pos, STAND_HEIGHT, game.room.solids)) return;
  p.inForm = !p.inForm;
  p.fireQueued = false;
  p.height = p.inForm ? HUNTERS[p.hunter].form.height : STAND_HEIGHT;
  p.charge = 0;
  p.ramTime = 0;
  game.events.push({ type: 'form', by: p.id });
}

function switchSpell(game: Game, p: Player, cmd: Command): void {
  let wanted = cmd.select;
  if (cmd.cycle) {
    const carried = SPELL_ORDER.filter((w) => carries(p, w));
    const at = carried.indexOf(p.spell) + Math.sign(cmd.cycle);
    wanted = carried[(at + carried.length) % carried.length] ?? null;
  }
  if (!wanted || wanted === p.spell || !carries(p, wanted)) return;
  equip(game, p, wanted);
}

function equip(game: Game, p: Player, spell: SpellId): void {
  p.spell = spell;
  p.charge = 0;
  p.fireQueued = false;
  p.cooldown = Math.max(p.cooldown, 0.15);
  game.events.push({ type: 'switch', by: p.id });
}

function movePlayer(game: Game, p: Player, cmd: Command): void {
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
  if (p.grounded) p.airJumps = 0;

  // Jumps are counted across a change of form, so changing in the air never gives any back.
  const airJump = p.airJumps < (p.inForm ? form.jumps : HUNTER_JUMPS) - 1;
  if (p.jumpBuffer > 0 && (p.coyote > 0 || airJump)) {
    if (p.coyote > 0) {
      p.vel.y = JUMP_SPEED;
    } else {
      p.vel.y = AIR_JUMP_SPEED;
      p.airJumps++;
    }
    p.jumpBuffer = 0;
    p.coyote = 0;
    p.grounded = false;
    game.events.push({ type: 'jump', by: p.id });
  }

  const wasGrounded = p.grounded;
  for (const pad of game.room.pads) {
    if (!p.grounded || distance(pad.pos, p.pos) > PAD_REACH) continue;
    p.vel = { ...pad.vel };
    p.grounded = false;
    p.coyote = 0;
    game.events.push({ type: 'pad', by: p.id });
  }

  p.vel.y -= GRAVITY * TICK;
  moveBody(p, game.room.solids, TICK);
  if (p.grounded && !wasGrounded) game.events.push({ type: 'land', by: p.id });
}

function useSpell(game: Game, p: Player, cmd: Command): void {
  p.cooldown = Math.max(0, p.cooldown - TICK);
  const ready = p.cooldown < 1e-6;

  // Bolt casts on each press, then charges for as long as the press lasts. Letting go casts the charge.
  // The other spells keep casting while held.
  let charge = 0;
  if (p.spell === 'bolt') {
    if (cmd.fire && !p.fireHeld) p.fireQueued = true;
    if (cmd.fire && !p.fireQueued && ready) p.charge = Math.min(1, p.charge + TICK / BOLT.chargeTime);
    if (!cmd.fire) {
      if (p.charge >= MIN_CHARGE) charge = p.charge;
      p.charge = 0;
    }
    if (!ready || !(p.fireQueued || charge)) return;
    p.fireQueued = false;
  } else if (!ready || !cmd.fire) {
    return;
  }

  const spell = p.spell;
  const own = spell === HUNTERS[p.hunter].spell;
  const bonus = own ? OWN_SPELL_BONUS : 1;
  const damage = SPELLS[spell].damage;
  p.cooldown = SPELLS[spell].interval;
  p.shots++;
  p.shield = 0;
  game.events.push({ type: 'fire', by: p.id, spell, charge });

  const eye = eyeOf(p);
  const dir = lookDirection(p.yaw, p.pitch);
  const push = (kind: Shot['kind'], speed: number, lift: number, life: number, dmg: number, size: number) =>
    game.shots.push({
      id: game.nextId++, owner: p.id, kind, pos: eye, life, damage: dmg * bonus, size,
      vel: { x: dir.x * speed, y: dir.y * speed + lift, z: dir.z * speed },
    });
  if (spell === 'bolt') {
    push('bolt', BOLT.speed, 0, BOLT.life, damage + (BOLT.chargedDamage - damage) * charge, BOLT.chargedSize * charge);
  } else if (spell === 'ember') {
    push('ember', EMBER.speed, EMBER.lift, EMBER.life, damage, 0.12);
  } else {
    fireRay(game, p, eye, dir, damage * bonus);
  }

  if (!own) {
    p.ammo[spell] = (p.ammo[spell] ?? 0) - 1;
    if (!carries(p, spell)) equip(game, p, HUNTERS[p.hunter].spell);
  }
}

function fireRay(game: Game, p: Player, from: Vec3, dir: Vec3, damage: number): void {
  const far = { x: from.x + dir.x * RAY.range, y: from.y + dir.y * RAY.range, z: from.z + dir.z * RAY.range };
  const hit = trace(game, p.id, from, far, 0);
  game.events.push({ type: 'ray', by: p.id, from, to: hit?.pos ?? far });
  if (!hit) return;
  if (hit.victim) {
    p.hits++;
    hurt(game, p.id, hit.victim, damage, hit.pos);
  } else {
    game.events.push({ type: 'impact', by: p.id, pos: hit.pos });
  }
}

function formAttack(game: Game, p: Player, cmd: Command): void {
  p.cooldown = Math.max(0, p.cooldown - TICK);
  p.ramCooldown = Math.max(0, p.ramCooldown - TICK);

  if (HUNTERS[p.hunter].form.attack === 'mine') {
    if (!cmd.fire || p.cooldown > 1e-6 || game.mines.filter((m) => m.owner === p.id).length >= MINE.max) return;
    p.shield = 0;
    p.cooldown = MINE.interval;
    game.mines.push({ id: game.nextId++, owner: p.id, pos: { x: p.pos.x, y: p.pos.y + 0.1, z: p.pos.z }, fuse: MINE.fuse });
    game.events.push({ type: 'mine', by: p.id });
    return;
  }

  if (cmd.fire && p.ramCooldown < 1e-6) {
    p.shield = 0;
    p.ramTime = RAM.time;
    p.ramCooldown = RAM.cooldown;
    p.ramHits = [];
    p.vel.x = -Math.sin(p.yaw) * RAM.speed;
    p.vel.z = -Math.cos(p.yaw) * RAM.speed;
    game.events.push({ type: 'ram', by: p.id });
  }
  if (p.ramTime <= 0) return;
  p.ramTime -= TICK;
  const centre = centreOf(p);
  for (const victim of victims(game, p.id)) {
    if (p.ramHits.includes(victim.key)) continue;
    if (!victim.spheres.some((s) => distance(centre, s.pos) < RAM.reach + s.radius)) continue;
    p.ramHits.push(victim.key);
    hurt(game, p.id, victim, RAM.damage, victim.spheres[0]!.pos);
  }
}

function stepShots(game: Game): void {
  game.shots = game.shots.filter((shot) => {
    if (shot.kind === 'ember') shot.vel.y -= EMBER.gravity * TICK;
    const from = shot.pos;
    const to = {
      x: from.x + shot.vel.x * TICK,
      y: from.y + shot.vel.y * TICK,
      z: from.z + shot.vel.z * TICK,
    };
    const hit = trace(game, shot.owner, from, to, shot.size);
    if (hit) {
      if (shot.kind === 'ember') {
        if (blast(game, shot.owner, hit.pos, EMBER.radius, shot.damage)) game.players[shot.owner]!.hits++;
      } else if (hit.victim) {
        game.players[shot.owner]!.hits++;
        hurt(game, shot.owner, hit.victim, shot.damage, hit.pos);
      } else {
        game.events.push({ type: 'impact', by: shot.owner, pos: hit.pos });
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
    const touched = victims(game, mine.owner).some((v) => v.spheres.some((s) => distance(s.pos, mine.pos) < s.radius + 1));
    if (mine.fuse > 0 && !touched) return true;
    ready.push(mine);
    return false;
  });
  for (const mine of ready) blast(game, mine.owner, mine.pos, MINE.radius, MINE.damage);
}

function stepPickups(game: Game): void {
  for (const pickup of game.pickups) {
    if (pickup.respawn > 0) {
      pickup.respawn -= TICK;
      continue;
    }
    const taker = game.players.find((p) => {
      const near = Math.hypot(pickup.pos.x - p.pos.x, pickup.pos.z - p.pos.z) < PICKUP_REACH;
      return p.health > 0 && near && Math.abs(pickup.pos.y - p.pos.y) < PICKUP_REACH && wants(p, pickup.kind);
    });
    if (!taker) continue;
    pickup.respawn = PICKUP_RESPAWN;
    game.events.push({ type: 'pickup', by: taker.id });
    if (pickup.kind === 'health') {
      taker.health = Math.min(MAX_HEALTH, taker.health + HEALTH_PICKUP);
      continue;
    }
    const isNew = !carries(taker, pickup.kind);
    taker.ammo[pickup.kind] = SPELLS[pickup.kind].ammo;
    if (isNew) equip(game, taker, pickup.kind);
  }
}

/** Nobody can take what they have no use for: their own spell, full ammo, or health at full health. */
export function wants(p: Player, kind: Pickup['kind']): boolean {
  if (kind === 'health') return p.health < MAX_HEALTH;
  return kind !== HUNTERS[p.hunter].spell && p.ammo[kind] !== SPELLS[kind].ammo;
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

interface Victim {
  key: string;
  spheres: { pos: Vec3; radius: number }[];
  player?: Player;
  target?: Target;
}

/** Everything a player can damage: living opponents and practice targets. */
function victims(game: Game, owner: number): Victim[] {
  const list: Victim[] = [];
  for (const player of game.players) {
    if (player.id !== owner && player.health > 0) list.push({ key: `p${player.id}`, spheres: bodySpheres(player), player });
  }
  game.targets.forEach((target, i) => {
    if (target.health > 0) list.push({ key: `t${i}`, spheres: [{ pos: target.pos, radius: TARGET_RADIUS }], target });
  });
  return list;
}

/** The first solid or victim along a segment. `size` widens victims for bigger shots. */
function trace(game: Game, owner: number, from: Vec3, to: Vec3, size: number): { pos: Vec3; victim?: Victim } | null {
  let t = firstSolidHit(from, to, game.room.solids) ?? Infinity;
  let victim: Victim | undefined;
  for (const candidate of victims(game, owner)) {
    for (const sphere of candidate.spheres) {
      const at = segmentVsSphere(from, to, sphere.pos, sphere.radius + size);
      if (at !== null && at < t) {
        t = at;
        victim = candidate;
      }
    }
  }
  if (t > 1) return null;
  const pos = {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    z: from.z + (to.z - from.z) * t,
  };
  return { pos, victim };
}

/** Damages victims in range, weaker towards the edge, and pushes players. Returns whether it damaged anyone. */
function blast(game: Game, owner: number, pos: Vec3, radius: number, damage: number): boolean {
  game.events.push({ type: 'blast', by: owner, pos, radius });
  // Players do not hurt themselves, so mines and embers double as a way to climb.
  for (const p of game.players) if (p.health > 0) pushAway(game, p, pos, radius);

  let hit = false;
  for (const victim of victims(game, owner)) {
    const gaps = victim.spheres
      .filter((s) => canReach(game, s.pos, pos))
      .map((s) => Math.max(0, distance(pos, s.pos) - s.radius));
    const gap = Math.min(Infinity, ...gaps);
    if (gap >= radius) continue;
    hit = true;
    hurt(game, owner, victim, damage * (1 - 0.6 * (gap / radius)), victim.spheres[0]!.pos);
  }
  return hit;
}

function pushAway(game: Game, p: Player, pos: Vec3, radius: number): void {
  const centre = centreOf(p);
  const gap = distance(pos, centre);
  if (gap >= radius || !canReach(game, centre, pos)) return;
  const push = BLAST_PUSH * (1 - 0.4 * (gap / radius));
  const away = Math.max(gap, 0.4);
  p.vel.x += ((centre.x - pos.x) / away) * push * 0.6;
  p.vel.z += ((centre.z - pos.z) / away) * push * 0.6;
  p.vel.y = Math.max(p.vel.y, push);
  p.grounded = false;
  p.coyote = 0;
}

/** Whether nothing solid stands between a point and a blast, which itself usually sits on a surface. */
function canReach(game: Game, from: Vec3, blastPos: Vec3): boolean {
  const t = firstSolidHit(from, blastPos, game.room.solids);
  return t === null || (1 - t) * distance(from, blastPos) < 0.15;
}

function hurt(game: Game, by: number, victim: Victim, damage: number, pos: Vec3): void {
  const { player, target } = victim;
  if (player) {
    if (player.shield > 0) return;
    player.health -= damage;
    const down = player.health <= 0;
    if (down) {
      player.health = 0;
      player.respawn = RESPAWN_SECONDS;
      player.deaths++;
      game.players[by]!.kills++;
    }
    game.events.push({ type: down ? 'destroyed' : 'hit', by, pos, victim: player.id });
  } else if (target) {
    target.health -= damage;
    const down = target.health <= 0;
    if (down) {
      target.respawn = TARGET_RESPAWN;
      game.destroyed++;
    }
    game.events.push({ type: down ? 'destroyed' : 'hit', by, pos });
  }
}

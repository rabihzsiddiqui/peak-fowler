import {
  BOLT, BURN, CRASH, EMBER, HUNTERS, MINE, OVERCHARGE, OWN_SPELL_BONUS, POUND, PULL, RAM, RAY, SPELL_ORDER, SPELLS, type HunterId, type SpellId,
} from './arsenal';
import { fitsAt, firstSolidHit, moveBody, PLAYER_RADIUS, segmentVsSphere, type Body } from './collision';
import type { Room } from './room';
import { clamp, lookDirection, vec, type Vec3 } from './vec';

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
const jumpsOf = (p: Player) => (p.inForm ? HUNTERS[p.hunter].form.jumps : HUNTER_JUMPS);
/** How many times a player could jump right now before landing again. */
export const jumpsLeft = (p: Player) => (p.grounded || p.coyote > 0 ? jumpsOf(p) : Math.max(0, jumpsOf(p) - 1 - p.airJumps));
const COYOTE_TIME = 0.1; // a jump still counts as a ground jump just after leaving a ledge
const JUMP_BUFFER = 0.1; // a press just before landing still jumps

export const MAX_HEALTH = 100;
export const KILLS_TO_WIN = 10;
export const MATCH_SECONDS = 300;
export const RESPAWN_SECONDS = 3;
export const SPAWN_SHIELD = 1.5; // seconds without taking damage, ended early by attacking
const HEALTH_PICKUP = 50;
const PAD_REACH = 1;

const BLAST_PUSH = 8.5;
/** The share of a jump's speed that a blast jump adds to. All of it would throw a hunter far above the arena. */
const JUMP_INTO_BLAST = 0.5;
const TARGET_RESPAWN = 2.5;
const PICKUP_REACH = 1.2;
const PICKUP_RESPAWN = 8;
/** Letting go of less than this casts no charge. */
export const MIN_CHARGE = 0.25;

export interface Command {
  /** Strafe right and move forward, together at most length 1. */
  moveX: number;
  moveY: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  fire: boolean;
  /** Gathers a charge without the quick cast that `fire` begins with. Letting go casts it. */
  charge: boolean;
  /** Switches between the hunter and their movement form on each press. */
  form: boolean;
  /** Spell to switch to, if carried. */
  select: SpellId | null;
  /** Steps through carried spells: 1 for next, -1 for previous. */
  cycle: number;
}

export const IDLE: Command = {
  moveX: 0, moveY: 0, yaw: 0, pitch: 0, jump: false, fire: false, charge: false, form: false, select: null, cycle: 0,
};

/** Fire that keeps hurting after a blast. */
export interface Burn {
  by: number;
  left: number;
  /** Seconds until it next hurts. */
  next: number;
}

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
  /** Whether they wear their hunter's other colours. */
  alternate: boolean;
  inForm: boolean;
  spell: SpellId;
  /** Shots left for picked-up spells. A missing entry means it is not carried. */
  ammo: Partial<Record<SpellId, number>>;
  yaw: number;
  pitch: number;
  charge: number; // 0 to 1
  /** How close Kestrel's fully charged Bolt is to overcharging, from 0 to 1. At 1 it is ready. */
  over: number;
  burn: Burn | null;
  cooldown: number;
  ramTime: number;
  ramCooldown: number;
  ramHits: string[];
  /** The way the latest charge goes. */
  ramDir: Vec3;
  /** While the boar dives at the ground, the height he set out from. */
  dive: number | null;
  fireHeld: boolean;
  /** A press waiting for the spell to be ready, so fast tapping never loses a shot. */
  fireQueued: boolean;
  jumpHeld: boolean;
  formHeld: boolean;
  jumpBuffer: number;
  coyote: number;
  /** Jumps made in the air since last touching the ground. */
  airJumps: number;
  /** How a jump pad or a boar threw them, until they land. */
  thrown: Vec3 | null;
  /** Whether that was their own Ember. Steering then turns their flight without slowing it down. */
  blastJump: boolean;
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
  /** Reach of the blast, for Ember. */
  radius: number;
  /** Seconds of burning it sets off. */
  burn: number;
  /** How far it was charged, from 0 to 1. */
  charge: number;
  /** Whether it is an overcharged Bolt. */
  over: boolean;
  /** Who an overcharged Bolt is drawn to, by the key of the victim. */
  prey?: string;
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
  burn: Burn | null;
}

export interface Pickup {
  kind: SpellId | 'health';
  pos: Vec3;
  respawn: number;
}

/** `by` is the player who caused the event. */
export type GameEvent =
  /** `air` is whether it was a jump in mid-air. */
  | { type: 'jump'; by: number; air: boolean }
  | { type: 'land' | 'form' | 'switch' | 'pickup' | 'mine' | 'ram' | 'pad' | 'spawn'; by: number }
  | { type: 'fire'; by: number; spell: SpellId; charge: number; over: boolean }
  /** A hunter's own spell has reached its strongest charge. */
  | { type: 'charged'; by: number; spell: SpellId }
  | { type: 'ray'; by: number; from: Vec3; to: Vec3 }
  /** The boar has run into someone, or into a practice orb if there is no `victim`. `dir` is the way he was going. */
  | { type: 'slam'; by: number; pos: Vec3; dir: Vec3; victim?: number }
  /**
   * The boar has run into a wall or dived into the ground, which hurts everyone within `radius`. `normal` is the way that
   * surface faces, and `force` how strong it is, from 0 to 1.
   */
  | { type: 'shock'; by: number; pos: Vec3; normal: Vec3; radius: number; force: number }
  /** `seed` is one of the bird's going off, not an Ember. */
  | { type: 'blast'; by: number; pos: Vec3; radius: number; burning: boolean; seed: boolean }
  | { type: 'impact'; by: number; pos: Vec3 }
  /** A Bolt has struck something, with no charge if it was a quick one. `body` is whether that was a hunter, and not a wall or a practice orb. */
  | { type: 'burst'; by: number; pos: Vec3; charge: number; over: boolean; body: boolean }
  | { type: 'burn'; by: number; pos: Vec3; victim?: number; damage: number }
  | { type: 'hit'; by: number; pos: Vec3; victim?: number; damage: number }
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

export type Entrant = Pick<Player, 'name' | 'hunter'> & Partial<Pick<Player, 'alternate'>>;

/**
 * You and up to three opponents, who are all different: the hunter you didn't pick, then both hunters in their other
 * colours, starting with your own.
 */
export function lineUp(hunter: HunterId, opponents: number): Entrant[] {
  const other: HunterId = hunter === 'kestrel' ? 'tusk' : 'kestrel';
  const alternate = (h: HunterId): Entrant => ({ name: HUNTERS[h].alternate, hunter: h, alternate: true });
  return [{ name: 'You', hunter }, { name: HUNTERS[other].name, hunter: other }, alternate(hunter), alternate(other)].slice(0, opponents + 1);
}

function createPlayer(id: number, { name, hunter, alternate = false }: Entrant): Player {
  return {
    id, name, hunter, alternate,
    pos: vec(), vel: vec(), height: STAND_HEIGHT, grounded: true,
    health: 0, respawn: 0, shield: 0, kills: 0, deaths: 0, shots: 0, hits: 0,
    inForm: false, spell: HUNTERS[hunter].spell, ammo: {},
    yaw: 0, pitch: 0, charge: 0, over: 0, burn: null, cooldown: 0, ramTime: 0, ramCooldown: 0, ramHits: [], ramDir: vec(), dive: null, fireHeld: false, fireQueued: false,
    jumpHeld: false, formHeld: false, jumpBuffer: 0, coyote: 0, airJumps: 0, thrown: null, blastJump: false,
  };
}

export function createGame(room: Room, entrants: Entrant[], match = false): Game {
  const game: Game = {
    room,
    players: entrants.map((e, i) => createPlayer(i, e)),
    shots: [],
    mines: [],
    targets: room.targets.map((pos) => ({ pos: { ...pos }, health: TARGET_HEALTH, respawn: 0, burn: null })),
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

/** Whether a player can charge the spell in their hand. Anyone can charge Bolt, but only Tusk can charge Ember. */
export const chargeable = (p: Player) => p.spell === 'bolt' || (p.spell === 'ember' && p.spell === HUNTERS[p.hunter].spell);

/** Whether holding on would add nothing more. For Kestrel's own Bolt that is the overcharge. */
export const fullyCharged = (p: Player) => (p.spell === 'bolt' && p.spell === HUNTERS[p.hunter].spell ? p.over : p.charge) >= 1;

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
  stepBurns(game);
  for (const p of game.players) {
    if (p.health <= 0) {
      p.respawn -= TICK;
      if (p.respawn <= 0) spawn(game, p);
      continue;
    }
    const cmd = commands[p.id] ?? IDLE;
    p.shield = Math.max(0, p.shield - TICK);
    p.ramCooldown = Math.max(0, p.ramCooldown - TICK);
    switchForm(game, p, cmd);
    switchSpell(game, p, cmd);
    const before = { ...p.vel };
    movePlayer(game, p, cmd);
    if (p.inForm) formAttack(game, p, cmd, before);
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
  Object.assign(p, createPlayer(p.id, p), {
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
  p.charge = p.over = 0;
  p.ramTime = 0;
  p.dive = null;
  game.events.push({ type: 'form', by: p.id });
}

/** The spell that comes after or before the one in use, among those a player carries. It is the same one if there is no other. */
export function spellAfter(p: Player, step: number): SpellId {
  const carried = SPELL_ORDER.filter((w) => carries(p, w));
  const at = carried.indexOf(p.spell) + Math.sign(step);
  return carried[(at + carried.length) % carried.length] ?? p.spell;
}

function switchSpell(game: Game, p: Player, cmd: Command): void {
  const wanted = cmd.cycle ? spellAfter(p, cmd.cycle) : cmd.select;
  if (!wanted || wanted === p.spell || !carries(p, wanted)) return;
  equip(game, p, wanted);
}

function equip(game: Game, p: Player, spell: SpellId): void {
  p.spell = spell;
  p.charge = p.over = 0;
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
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    let top = p.inForm ? form.speed : speed;
    if (p.blastJump) {
      // Whatever speed they already have the way they steer is theirs to keep.
      const steer = Math.hypot(cmd.moveX, cmd.moveY) || 1;
      const x = (cmd.moveX * cos - cmd.moveY * sin) / steer, z = (-cmd.moveX * sin - cmd.moveY * cos) / steer;
      top = Math.max(top, p.vel.x * x + p.vel.z * z);
    }
    const right = (cmd.moveX / length) * top;
    const forward = (cmd.moveY / length) * top;
    // A jump pad or a boar carries whoever it threw all the way, unless they steer.
    const carried = cmd.moveX || cmd.moveY ? null : p.thrown;
    const dx = (carried?.x ?? right * cos - forward * sin) - p.vel.x;
    const dz = (carried?.z ?? -right * sin - forward * cos) - p.vel.z;
    const maxChange = (p.grounded ? (p.inForm ? form.accel : GROUND_ACCEL) : AIR_ACCEL) * TICK;
    const scale = Math.min(1, maxChange / (Math.hypot(dx, dz) || 1));
    p.vel.x += dx * scale;
    p.vel.z += dz * scale;
  } else if (p.dive !== null) {
    p.vel = { x: p.ramDir.x * POUND.speed, y: p.ramDir.y * POUND.speed, z: p.ramDir.z * POUND.speed };
  }

  p.jumpBuffer = cmd.jump && !p.jumpHeld ? JUMP_BUFFER : p.jumpBuffer - TICK;
  p.jumpHeld = cmd.jump;
  p.coyote = p.grounded ? COYOTE_TIME : p.coyote - TICK;
  if (p.grounded) p.airJumps = 0;

  // Jumps are counted across a change of form, so changing in the air never gives any back.
  const airJump = p.airJumps < jumpsOf(p) - 1;
  if (p.jumpBuffer > 0 && p.dive === null && (p.coyote > 0 || airJump)) {
    const air = p.coyote <= 0;
    if (!air) {
      p.vel.y = JUMP_SPEED;
    } else {
      p.vel.y = AIR_JUMP_SPEED;
      p.airJumps++;
    }
    p.jumpBuffer = 0;
    p.coyote = 0;
    p.grounded = false;
    game.events.push({ type: 'jump', by: p.id, air });
  }

  const wasGrounded = p.grounded;
  for (const pad of game.room.pads) {
    if (!p.grounded || p.dive !== null || distance(pad.pos, p.pos) > PAD_REACH) continue;
    p.vel = { ...pad.vel };
    p.grounded = false;
    p.thrown = pad.vel;
    p.blastJump = false;
    p.coyote = 0;
    game.events.push({ type: 'pad', by: p.id });
  }

  p.vel.y -= GRAVITY * TICK;
  moveBody(p, game.room.solids, TICK);
  if (p.grounded) {
    p.thrown = null;
    p.blastJump = false;
  }
  if (p.grounded && !wasGrounded) game.events.push({ type: 'land', by: p.id });
}

function useSpell(game: Game, p: Player, cmd: Command): void {
  p.cooldown = Math.max(0, p.cooldown - TICK);
  const ready = p.cooldown < 1e-6;
  const spell = p.spell;
  const own = spell === HUNTERS[p.hunter].spell;

  // Spells that charge cast on each press, then charge for as long as the press lasts. Letting go casts the charge.
  // The others keep casting while held.
  let charge = 0, over = false;
  if (chargeable(p)) {
    if (cmd.fire && !p.fireHeld) p.fireQueued = true;
    const held = cmd.fire || cmd.charge;
    if (held && !p.fireQueued && ready) build(game, p, own);
    if (!held) {
      if (p.charge >= MIN_CHARGE) charge = p.charge;
      over = p.over >= 1;
      p.charge = p.over = 0;
    }
    if (!ready || !(p.fireQueued || charge)) return;
    p.fireQueued = false;
  } else if (!ready || !cmd.fire) {
    return;
  }

  const bonus = own ? OWN_SPELL_BONUS : 1;
  const damage = SPELLS[spell].damage;
  p.cooldown = SPELLS[spell].interval;
  p.shots++;
  p.shield = 0;
  game.events.push({ type: 'fire', by: p.id, spell, charge, over });

  const eye = eyeOf(p);
  const dir = lookDirection(p.yaw, p.pitch);
  const push = (kind: Shot['kind'], speed: number, lift: number, life: number, dmg: number, size: number, radius = 0, burn = 0) =>
    game.shots.push({
      id: game.nextId++, owner: p.id, kind, pos: eye, life, damage: dmg * bonus, size, radius, burn, charge, over,
      vel: { x: dir.x * speed, y: dir.y * speed + lift, z: dir.z * speed },
    });
  if (spell === 'bolt') {
    push(
      'bolt', BOLT.speed, 0, BOLT.life,
      over ? OVERCHARGE.damage : between(damage, BOLT.chargedDamage, charge), over ? OVERCHARGE.size : BOLT.chargedSize * charge,
    );
    if (over) game.shots.at(-1)!.prey = nearestToAim(game, p.id, eye, dir);
  } else if (spell === 'ember') {
    push(
      'ember', EMBER.speed, EMBER.lift, EMBER.life,
      between(damage, EMBER.chargedDamage, charge), between(EMBER.size, EMBER.chargedSize, charge),
      between(EMBER.radius, EMBER.chargedRadius, charge), BURN.time * charge,
    );
  } else {
    fireRay(game, p, eye, dir, damage * bonus);
  }

  if (!own) {
    p.ammo[spell] = (p.ammo[spell] ?? 0) - 1;
    if (!carries(p, spell)) equip(game, p, HUNTERS[p.hunter].spell);
  }
}

/** The victim closest to the line of aim, if any is near enough to it to draw an overcharged Bolt. */
function nearestToAim(game: Game, owner: number, eye: Vec3, dir: Vec3): string | undefined {
  let best = PULL.cone, key: string | undefined;
  for (const victim of victims(game, owner)) {
    for (const { pos, radius } of victim.spheres) {
      const away = distance(eye, pos);
      const off = angleTo(dir, eye, pos) - Math.asin(Math.min(1, radius / away));
      if (off >= best || away > BOLT.speed * BOLT.life || !canReach(game, eye, pos)) continue;
      best = off;
      key = victim.key;
    }
  }
  return key;
}

/** The angle between a direction and the way from one place to another. */
function angleTo(dir: Vec3, from: Vec3, to: Vec3): number {
  const dot = dir.x * (to.x - from.x) + dir.y * (to.y - from.y) + dir.z * (to.z - from.z);
  return Math.acos(Math.max(-1, Math.min(1, dot / (distance(from, to) || 1))));
}

/** Turns an overcharged Bolt a little towards its prey. It gives up once they are well to the side or behind something. */
function pull(game: Game, shot: Shot): void {
  const prey = victims(game, shot.owner).find((v) => v.key === shot.prey);
  if (!prey) return;
  const speed = Math.hypot(shot.vel.x, shot.vel.y, shot.vel.z);
  const dir = { x: shot.vel.x / speed, y: shot.vel.y / speed, z: shot.vel.z / speed };
  // Aimed far enough ahead of someone running, it is already going to hit, and turning towards them now would spoil that.
  const { x, y, z } = prey.player?.vel ?? { x: 0, y: 0, z: 0 };
  for (const { pos, radius } of prey.spheres) {
    const time = distance(shot.pos, pos) / speed, then = { x: pos.x + x * time, y: pos.y + y * time, z: pos.z + z * time };
    if (Math.sin(Math.min(Math.PI / 2, angleTo(dir, shot.pos, then))) * distance(shot.pos, then) < (radius + shot.size) * 0.9) return;
  }
  const [near] = prey.spheres.map((s) => ({ pos: s.pos, off: angleTo(dir, shot.pos, s.pos) })).sort((a, b) => a.off - b.off);
  if (!near || near.off < 1e-4 || near.off > PULL.giveUp || !canReach(game, shot.pos, near.pos)) return;
  const away = distance(shot.pos, near.pos), share = Math.min(1, (PULL.turn * TICK) / near.off);
  const next = {
    x: between(dir.x, (near.pos.x - shot.pos.x) / away, share),
    y: between(dir.y, (near.pos.y - shot.pos.y) / away, share),
    z: between(dir.z, (near.pos.z - shot.pos.z) / away, share),
  };
  const scale = speed / Math.hypot(next.x, next.y, next.z);
  shot.vel = { x: next.x * scale, y: next.y * scale, z: next.z * scale };
}

const between = (from: number, to: number, amount: number) => from + (to - from) * amount;

/** Builds up the charge of a held spell. Kestrel's Bolt goes on past a full charge until it overcharges. */
function build(game: Game, p: Player, own: boolean): void {
  const before = p.charge, bolt = p.spell === 'bolt';
  p.charge = Math.min(1, before + TICK / (bolt ? BOLT : EMBER).chargeTime);
  if (!own) return;
  let peaked = before < 1 && p.charge >= 1;
  if (bolt) {
    const wasOver = p.over;
    if (before >= 1) p.over = Math.min(1, wasOver + TICK / OVERCHARGE.time);
    peaked = wasOver < 1 && p.over >= 1;
  }
  if (peaked) game.events.push({ type: 'charged', by: p.id, spell: p.spell });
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

/** Whether the boar's next charge would be a dive: he is in the air and aims far enough down. */
export const aimsDown = (p: Player) => p.inForm && !p.grounded && HUNTERS[p.hunter].form.attack === 'ram' && p.pitch <= -POUND.aim;

/** Whether there is nothing right below someone, so that coming down a step while looking down is no dive. */
function highUp(game: Game, { pos }: Player): boolean {
  return firstSolidHit(pos, { x: pos.x, y: pos.y - POUND.clear, z: pos.z }, game.room.solids) === null;
}

/** `before` is how fast they were before this tick's move, which a wall may have stopped. */
function formAttack(game: Game, p: Player, cmd: Command, before: Vec3): void {
  p.cooldown = Math.max(0, p.cooldown - TICK);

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
    p.thrown = null;
    p.blastJump = false;
    if (aimsDown(p) && highUp(game, p)) {
      p.dive = p.pos.y;
      p.ramTime = POUND.time;
      p.ramDir = lookDirection(p.yaw, p.pitch);
    } else {
      p.ramDir = lookDirection(p.yaw, 0);
      p.vel.x = p.ramDir.x * RAM.speed;
      p.vel.z = p.ramDir.z * RAM.speed;
    }
    game.events.push({ type: 'ram', by: p.id });
  }
  if (p.ramTime <= 0) return;
  p.ramTime -= TICK;
  strike(game, p);
  if (p.dive === null) crash(game, p, before);
  else if (p.grounded) pound(game, p, p.dive);
  if (p.ramTime <= 0) p.dive = null;
}

/** The charge hits whoever is in its way. */
function strike(game: Game, p: Player): void {
  const centre = centreOf(p);
  for (const victim of victims(game, p.id)) {
    if (p.ramHits.includes(victim.key)) continue;
    if (!victim.spheres.some((s) => distance(centre, s.pos) < RAM.reach + s.radius)) continue;
    p.ramHits.push(victim.key);
    // Someone who can't be hurt yet can't be thrown either.
    if (!victim.player?.shield) slam(game, p, victim);
    hurt(game, p.id, victim, RAM.damage, victim.spheres[0]!.pos);
  }
}

/** The boar's whole weight lands on someone: it throws them ahead of him and takes most of his own speed. */
function slam(game: Game, p: Player, { player, target }: Victim): void {
  const flat = Math.hypot(p.ramDir.x, p.ramDir.z);
  // Right from above there is no way ahead, so it is the way he looks.
  const dir = flat > 0.05 ? vec(p.ramDir.x / flat, 0, p.ramDir.z / flat) : lookDirection(p.yaw, 0);
  const from = centreOf(p), to = player ? centreOf(player) : target!.pos;
  const pos = { x: between(from.x, to.x, 0.6), y: between(from.y, to.y, 0.6), z: between(from.z, to.z, 0.6) };
  game.events.push({ type: 'slam', by: p.id, pos, dir, victim: player?.id });
  if (!player) return;
  player.vel = { x: dir.x * RAM.push, y: Math.max(player.vel.y, RAM.lift), z: dir.z * RAM.push };
  player.thrown = { ...player.vel };
  player.blastJump = false;
  player.ramTime = 0;
  player.dive = null;
  player.grounded = false;
  player.coyote = 0;
  if (p.dive !== null) {
    // The rest of the way he drops straight down.
    p.ramDir = vec(0, -1, 0);
    return;
  }
  p.vel.x = dir.x * RAM.speed * RAM.after;
  p.vel.z = dir.z * RAM.speed * RAM.after;
}

/** Ends a charge that has run head-on into a wall: a shockwave spreads from there, and he bounces back. */
function crash(game: Game, p: Player, before: Vec3): void {
  // Once he has hit someone, or a jump pad has caught him, most of the force is gone.
  if (p.ramHits.length || p.thrown || (RAM.time - p.ramTime) * RAM.speed < CRASH.runUp) return;
  const axis = (['x', 'z'] as const).find((a) => before[a] && !p.vel[a] && Math.abs(p.ramDir[a]) >= Math.cos(CRASH.angle));
  if (!axis) return;
  const normal = vec();
  normal[axis] = -Math.sign(p.ramDir[axis]);
  const pos = centreOf(p);
  pos[axis] -= normal[axis] * PLAYER_RADIUS;
  shock(game, p, pos, normal, CRASH, 0.5);
  p.ramTime = 0;
  p.vel = { x: normal.x * CRASH.back, y: CRASH.hop, z: normal.z * CRASH.back };
  p.grounded = false;
  p.coyote = 0;
}

/** Ends a dive: the further down he came, the stronger the shockwave. */
function pound(game: Game, p: Player, from: number): void {
  const { low, high, least, most } = POUND, force = clamp((from - p.pos.y - low) / (high - low), 0, 1);
  const grown = (key: keyof typeof least) => between(least[key], most[key], force);
  const wave = { damage: grown('damage'), radius: grown('radius'), push: grown('push'), lift: grown('lift') };
  shock(game, p, { ...p.pos }, vec(0, 1, 0), wave, force);
  p.ramTime = 0;
  p.vel = vec();
}

/** Hurts and throws back everyone around a place, weaker towards the edge. It spares him, and whoever this charge has already hit. */
function shock(game: Game, p: Player, pos: Vec3, normal: Vec3, wave: { damage: number; radius: number; push: number; lift: number }, force: number): void {
  const { damage, radius, push, lift } = wave;
  game.events.push({ type: 'shock', by: p.id, pos, normal, radius, force });
  for (const victim of victims(game, p.id)) {
    if (p.ramHits.includes(victim.key)) continue;
    const gap = gapTo(game, victim, pos);
    if (gap >= radius) continue;
    const { player } = victim, left = 1 - 0.6 * (gap / radius);
    if (player && !player.shield) {
      const x = player.pos.x - pos.x, z = player.pos.z - pos.z, away = Math.hypot(x, z) || 1;
      player.vel = { x: (x / away) * push * left, y: Math.max(player.vel.y, lift * left), z: (z / away) * push * left };
      player.thrown = { ...player.vel };
      player.blastJump = false;
      player.ramTime = 0;
      player.dive = null;
      player.grounded = false;
      player.coyote = 0;
    }
    hurt(game, p.id, victim, damage * left, victim.spheres[0]!.pos);
  }
}

function stepShots(game: Game): void {
  game.shots = game.shots.filter((shot) => {
    if (shot.kind === 'ember') shot.vel.y -= EMBER.gravity * TICK;
    if (shot.prey) pull(game, shot);
    const from = shot.pos;
    const to = {
      x: from.x + shot.vel.x * TICK,
      y: from.y + shot.vel.y * TICK,
      z: from.z + shot.vel.z * TICK,
    };
    const hit = trace(game, shot.owner, from, to, shot.size);
    if (hit) {
      if (shot.kind === 'ember') {
        const launch = between(EMBER.launch, EMBER.chargedLaunch, shot.charge);
        const self = between(EMBER.selfDamage, EMBER.chargedSelfDamage, shot.charge);
        if (blast(game, shot.owner, hit.pos, shot.radius, shot.damage, self, shot.burn, false, launch)) game.players[shot.owner]!.hits++;
      } else if (hit.victim) {
        game.players[shot.owner]!.hits++;
        hurt(game, shot.owner, hit.victim, shot.damage, hit.pos);
      } else {
        game.events.push({ type: 'impact', by: shot.owner, pos: hit.pos });
      }
      if (shot.kind === 'bolt') {
        game.events.push({ type: 'burst', by: shot.owner, pos: hit.pos, charge: shot.charge, over: shot.over, body: !!hit.victim?.player });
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
  for (const mine of ready) blast(game, mine.owner, mine.pos, MINE.radius, MINE.damage, 0, 0, true);
}

/** Fire hurts at set moments rather than all the time, so each one can be seen and heard. */
function stepBurns(game: Game): void {
  for (const victim of victims(game)) {
    const body = victim.player ?? victim.target!;
    const { burn } = body;
    if (!burn) continue;
    burn.left -= TICK;
    burn.next -= TICK;
    if (burn.next < 1e-6) {
      burn.next += BURN.interval;
      hurt(game, burn.by, victim, BURN.damage, victim.spheres[0]!.pos, 'burn');
    }
    if (burn.left < 1e-6) body.burn = null;
  }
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
    // A new spell goes straight into the hand, unless that would throw away a charge.
    if (isNew && !taker.charge) equip(game, taker, pickup.kind);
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

/** Everything that can be damaged by `owner`: living opponents and practice targets. Without one, every player counts. */
function victims(game: Game, owner?: number): Victim[] {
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
  let t = firstSolidHit(from, to, game.room.solids, 'steps') ?? Infinity;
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

/**
 * Damages victims in range, weaker towards the edge, and pushes players. `self` is the damage that the owner takes,
 * `burn` how long everyone else it hurts goes on burning, and `launch` how fast it throws the owner, if not just like anyone else. Returns whether it damaged anyone else.
 */
function blast(game: Game, owner: number, pos: Vec3, radius: number, damage: number, self = 0, burn = 0, seed = false, launch = 0): boolean {
  game.events.push({ type: 'blast', by: owner, pos, radius, burning: burn > 0, seed });
  // Mines never hurt their owner, so they double as a way to climb. Embers do too, at a price.
  for (const p of game.players) {
    if (p.health <= 0) continue;
    if (launch && p.id === owner) blastJump(game, p, pos, radius, launch);
    else pushAway(game, p, pos, radius);
  }

  let hit = false;
  for (const victim of victims(game, self ? undefined : owner)) {
    const mine = victim.player?.id === owner;
    const gap = gapTo(game, victim, pos);
    if (gap >= radius) continue;
    if (!mine) hit = true;
    const body = victim.player ?? victim.target!;
    if (burn && !mine && !victim.player?.shield) body.burn = { by: owner, left: burn, next: BURN.interval };
    hurt(game, owner, victim, (mine ? self : damage) * (1 - 0.6 * (gap / radius)), victim.spheres[0]!.pos);
  }
  return hit;
}

/** How far someone's body is from a blast, or infinitely far if something solid shields all of it. */
function gapTo(game: Game, { spheres }: Victim, pos: Vec3): number {
  return Math.min(Infinity, ...spheres.filter((s) => canReach(game, s.pos, pos)).map((s) => Math.max(0, distance(pos, s.pos) - s.radius)));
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

/** Throws a caster straight away from their own Ember, on top of the way they were already going. Weaker towards the edge. */
function blastJump(game: Game, p: Player, pos: Vec3, radius: number, launch: number): void {
  const gap = gapTo(game, { key: '', spheres: bodySpheres(p) }, pos);
  // A boar who is already charging has too much force of his own.
  if (gap >= radius || p.ramTime > 0) return;
  const centre = centreOf(p), away = Math.max(distance(pos, centre), 0.4), push = launch * (1 - 0.4 * (gap / radius));
  p.vel.x += ((centre.x - pos.x) / away) * push;
  p.vel.y = Math.max(0, p.vel.y) * JUMP_INTO_BLAST + ((centre.y - pos.y) / away) * push;
  p.vel.z += ((centre.z - pos.z) / away) * push;
  p.thrown = { ...p.vel };
  p.blastJump = true;
  p.grounded = false;
  p.coyote = 0;
}

/** Whether nothing solid stands between a point and a blast, which itself usually sits on a surface. A step is no cover from one on the same stairs. */
function canReach(game: Game, from: Vec3, blastPos: Vec3): boolean {
  const t = firstSolidHit(from, blastPos, game.room.solids, 'core');
  return t === null || (1 - t) * distance(from, blastPos) < 0.15;
}

function hurt(game: Game, by: number, victim: Victim, damage: number, pos: Vec3, kind: 'hit' | 'burn' = 'hit'): void {
  const { player, target } = victim;
  if (player) {
    if (player.shield > 0) return;
    player.health -= damage;
    const down = player.health <= 0;
    if (down) {
      player.health = 0;
      player.respawn = RESPAWN_SECONDS;
      player.deaths++;
      player.burn = null;
      // Nobody scores for defeating themselves.
      if (by !== player.id) game.players[by]!.kills++;
    }
    game.events.push(down ? { type: 'destroyed', by, pos, victim: player.id } : { type: kind, by, pos, victim: player.id, damage });
  } else if (target) {
    target.health -= damage;
    const down = target.health <= 0;
    if (down) {
      target.respawn = TARGET_RESPAWN;
      target.burn = null;
      game.destroyed++;
    }
    game.events.push(down ? { type: 'destroyed', by, pos } : { type: kind, by, pos, damage });
  }
}

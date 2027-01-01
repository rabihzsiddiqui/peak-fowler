import { BOLT, EMBER } from '../sim/arsenal';
import { firstSolidHit, segmentVsSphere } from '../sim/collision';
import { chargeable, eyeOf, fullyCharged, MIN_CHARGE, TICK, type Command, type Game } from '../sim/game';
import { lookDirection, type Vec3 } from '../sim/vec';
import { marks, type Mark } from './aimHelp';

// Casting for thumbs that are busy aiming. It only decides when to cast, never where.

/** Seconds between quick casts, about as fast as a thumb can tap. */
const TAP = 0.14;
/** How much of its size a charged shot may miss by, so that it still hits with some room to spare. */
const GRAZE = 0.5;
/** How close to someone Ember has to land, as a share of its blast. */
const SPLASH = 0.5;
/** Seconds between the points at which Ember's flight is checked. */
const STEP = TICK * 2;

const between = (from: number, to: number, share: number) => from + (to - from) * share;
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const along = (from: Vec3, way: Vec3, far: number): Vec3 => ({ x: from.x + way.x * far, y: from.y + way.y * far, z: from.z + way.z * far });
/** Where something will be after a while if it goes on as it does. Jumps are too short to count on. */
const later = ({ pos, vel }: Mark, time: number): Vec3 => ({ x: pos.x + vel.x * time, y: pos.y, z: pos.z + vel.z * time });

/** Whether a straight shot passes through someone, where they are now or where they will be when it gets there. */
function strikes(game: Game, eye: Vec3, dir: Vec3, speed: number, size: number): boolean {
  return marks(game).some((mark) => {
    const time = distance(eye, mark.pos) / speed;
    return [mark.pos, later(mark, time)].some((pos) => {
      const far = (pos.x - eye.x) * dir.x + (pos.y - eye.y) * dir.y + (pos.z - eye.z) * dir.z;
      return far > 0 && distance(along(eye, dir, far), pos) <= mark.radius + size && firstSolidHit(eye, pos, game.room.solids) === null;
    });
  });
}

/** Whether Ember, which falls as it flies, hits someone or lands right next to them. */
function lands(game: Game, eye: Vec3, dir: Vec3, size: number, radius: number): boolean {
  const { solids } = game.room, bodies = marks(game);
  const vel = { x: dir.x * EMBER.speed, y: dir.y * EMBER.speed + EMBER.lift, z: dir.z * EMBER.speed };
  let at = eye;
  for (let time = STEP; time < EMBER.life; time += STEP) {
    vel.y -= EMBER.gravity * STEP;
    const next = along(at, vel, STEP), wall = firstSolidHit(at, next, solids);
    if (bodies.some((b) => (segmentVsSphere(at, next, later(b, time), b.radius + size * GRAZE) ?? Infinity) < (wall ?? 2))) return true;
    if (wall !== null) {
      // Just short of the wall, so that the wall itself is not in the way of the blast.
      const spot = along(at, vel, STEP * Math.max(0, wall - 0.05));
      return bodies.some((b) => distance(later(b, time), spot) < b.radius + radius * SPLASH && firstSolidHit(spot, later(b, time), solids) === null);
    }
    at = next;
  }
  return false;
}

/** Whether casting now would hit someone. */
export function onTarget(game: Game, { yaw, pitch }: { yaw: number; pitch: number }): boolean {
  const p = game.players[0]!, eye = eyeOf(p), dir = lookDirection(yaw, pitch);
  if (p.spell === 'ray') return strikes(game, eye, dir, Infinity, 0);
  if (p.spell === 'bolt') return strikes(game, eye, dir, BOLT.speed, BOLT.chargedSize * p.charge * GRAZE);
  return lands(game, eye, dir, between(EMBER.size, EMBER.chargedSize, p.charge), between(EMBER.radius, EMBER.chargedRadius, p.charge));
}

export class AutoFire {
  /** Whether the crosshair is on someone, so that spells cast themselves. */
  onEnemy = false;
  private wait = 0;
  /** What the hold on the spell button has done so far. */
  private hold: 'gathered' | 'cast' | null = null;

  /** Adds the casts to one tick's command, in which `fire` is whether a thumb is on the spell button. */
  guide(game: Game, command: Command): void {
    const p = game.players[0]!, before = this.hold;
    this.wait = Math.max(0, this.wait - TICK);
    this.hold = null;
    this.onEnemy = !p.inForm && p.health > 0 && onTarget(game, command);
    if (p.inForm || p.health <= 0) return;
    const charges = chargeable(p);
    if (command.fire) {
      // Without a charge, the button casts as it always does.
      if (!charges) return;
      // Letting go for a tick casts it, and the next one starts to gather.
      command.fire = false;
      command.charge = !(fullyCharged(p) && this.onEnemy);
      this.hold = command.charge ? (before ?? 'gathered') : 'cast';
      return;
    }
    if (before === 'gathered' && charges) {
      // Too soon to have a charge to let go of, so take it for a tap, which casts an ordinary shot.
      if (p.charge < MIN_CHARGE) command.fire = true;
      return;
    }
    if (this.wait > 1e-6 || p.cooldown - TICK > 1e-6 || !this.onEnemy) return;
    command.fire = true;
    this.wait = TAP;
  }
}

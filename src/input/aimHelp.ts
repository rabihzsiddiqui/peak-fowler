import type { SpellId } from '../sim/arsenal';
import { firstSolidHit } from '../sim/collision';
import { bodySpheres, eyeOf, TARGET_RADIUS, TICK, type Game } from '../sim/game';
import { lookDirection, vec, type Vec3 } from '../sim/vec';

// Help for thumbs, which are far less exact than a mouse. It never aims for you: it only acts on something in plain
// sight that you are already almost aiming at, and only while a thumb is busy.

/** How much slower aiming gets on a target. */
const SLOWEST = 0.5;
/** The share of a target's movement across the view that the aim follows. */
const FOLLOW = 0.4;
/** How quickly the aim settles towards a target, per second. */
const PULL = 2.6;
/** The part of a target around its middle where nothing pulls. */
const FREE = 0.4;
/** How far outside a target's edge the help reaches, in radians: about its own size, within these limits. */
const REACH = [0.026, 0.07] as const;

interface Pull {
  name: string;
  /** 1 on the target, falling to 0 where the help ends. */
  hold: number;
  /** How large it looks, as an angle from its middle to its edge. */
  size: number;
  yaw: number;
  pitch: number;
}

/** Part of something you can hit. */
export interface Mark {
  /** Tells one part of one target or opponent from another. */
  name: string;
  pos: Vec3;
  radius: number;
  vel: Vec3;
}

/** Every part of every target and opponent that you could hit. */
export const marks = (game: Game): Mark[] => [
  ...game.targets.filter((t) => t.health > 0).map((t) => ({ name: `target ${t.pos.x} ${t.pos.y} ${t.pos.z}`, pos: t.pos, radius: TARGET_RADIUS, vel: vec() })),
  ...game.players.slice(1).filter((p) => p.health > 0).flatMap((p) => bodySpheres(p).map((sphere, i) => ({ name: `player ${p.id} ${p.inForm} ${i}`, vel: p.vel, ...sphere }))),
];

const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The target or opponent in plain sight that is closest to the aim. */
function markAt(game: Game, yaw: number, pitch: number): Pull | undefined {
  const eye = eyeOf(game.players[0]!), dir = lookDirection(yaw, pitch);
  let best: Pull | undefined;
  for (const { name, pos, radius } of marks(game)) {
    const dx = pos.x - eye.x, dy = pos.y - eye.y, dz = pos.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance <= radius) continue;
    const off = Math.acos(Math.min(1, (dx * dir.x + dy * dir.y + dz * dir.z) / distance));
    const size = Math.asin(radius / distance);
    const hold = 1 - Math.max(0, off - size) / Math.min(REACH[1], Math.max(REACH[0], size));
    if (hold <= (best?.hold ?? 0) || firstSolidHit(eye, pos, game.room.solids) !== null) continue;
    best = { name, hold, size, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }
  return best;
}

/** What the thumbs are doing. */
export interface Thumbs {
  aiming: boolean;
  firing: boolean;
  moving: boolean;
}

export class AimHelp {
  /** Multiplier for touch aiming: lower on a target. */
  slowdown = 1;
  private last?: Pull;

  /** Nudges the aim for one tick. Call it with the aim the next command will carry. */
  guide(game: Game, aim: { yaw: number; pitch: number }, { aiming, firing, moving }: Thumbs, spell: SpellId): void {
    const mark = markAt(game, aim.yaw, aim.pitch);
    const { last } = this;
    this.last = mark;
    this.slowdown = mark ? 1 - (1 - SLOWEST) * mark.hold : 1;
    if (!mark || !(aiming || firing || moving)) return;

    // Keep part of the pace when either of you moves.
    if (last?.name === mark.name) {
      aim.yaw += turnTo(last.yaw, mark.yaw) * FOLLOW * mark.hold;
      aim.pitch += (mark.pitch - last.pitch) * FOLLOW * mark.hold;
    }
    // Ember flies in an arc and has to be aimed high, so nothing pulls it down.
    if (!(aiming || firing) || spell === 'ember') return;
    const across = turnTo(aim.yaw, mark.yaw), up = mark.pitch - aim.pitch;
    const off = Math.hypot(across * Math.cos(aim.pitch), up), free = mark.size * FREE;
    if (off <= free) return;
    const pull = (1 - Math.exp(-PULL * TICK)) * mark.hold * (1 - free / off);
    aim.yaw += across * pull;
    aim.pitch += up * pull;
  }

  /** Forgets the target, when the player turns up somewhere else or takes over with a mouse. */
  reset(): void {
    this.slowdown = 1;
    this.last = undefined;
  }
}

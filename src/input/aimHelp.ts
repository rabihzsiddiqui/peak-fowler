import { firstSolidHit } from '../sim/collision';
import { eyeOf, TARGET_RADIUS, type Game } from '../sim/game';
import { lookDirection } from '../sim/vec';

const SLOWEST = 0.5;

/** How much to slow touch aiming: 0.5 on a visible target, easing back to 1 a little outside its edge. */
export function aimSlowdown(game: Game, yaw: number, pitch: number): number {
  const eye = eyeOf(game.player);
  const dir = lookDirection(yaw, pitch);
  let slowdown = 1;
  for (const target of game.targets) {
    if (target.health <= 0) continue;
    const dx = target.pos.x - eye.x, dy = target.pos.y - eye.y, dz = target.pos.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance <= TARGET_RADIUS) continue;
    const off = Math.acos(Math.min(1, (dx * dir.x + dy * dir.y + dz * dir.z) / distance));
    const size = Math.asin(TARGET_RADIUS / distance);
    // 0 inside the target, 1 at twice its size.
    const outside = Math.max(0, off / size - 1);
    if (outside >= 1 || firstSolidHit(eye, target.pos, game.room.solids) !== null) continue;
    slowdown = Math.min(slowdown, SLOWEST + (1 - SLOWEST) * outside);
  }
  return slowdown;
}

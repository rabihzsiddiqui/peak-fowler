import { firstSolidHit } from '../sim/collision';
import { bodySpheres, eyeOf, TARGET_RADIUS, type Game } from '../sim/game';
import { lookDirection } from '../sim/vec';

const SLOWEST = 0.5;

/** How much to slow touch aiming: 0.5 on a visible target or opponent, easing back to 1 a little outside its edge. */
export function aimSlowdown(game: Game, yaw: number, pitch: number): number {
  const eye = eyeOf(game.players[0]!);
  const dir = lookDirection(yaw, pitch);
  let slowdown = 1;
  const spheres = [
    ...game.targets.filter((t) => t.health > 0).map((t) => ({ pos: t.pos, radius: TARGET_RADIUS })),
    ...game.players.slice(1).filter((p) => p.health > 0).flatMap(bodySpheres),
  ];
  for (const { pos, radius } of spheres) {
    const dx = pos.x - eye.x, dy = pos.y - eye.y, dz = pos.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance <= radius) continue;
    const off = Math.acos(Math.min(1, (dx * dir.x + dy * dir.y + dz * dir.z) / distance));
    const size = Math.asin(radius / distance);
    // 0 inside the target, 1 at twice its size.
    const outside = Math.max(0, off / size - 1);
    if (outside >= 1 || firstSolidHit(eye, pos, game.room.solids) !== null) continue;
    slowdown = Math.min(slowdown, SLOWEST + (1 - SLOWEST) * outside);
  }
  return slowdown;
}

import { expect, it } from 'vitest';
import { aimSlowdown } from '../src/input/aimHelp';
import { createGame } from '../src/sim/game';
import { testRoom, type Room } from '../src/sim/room';

// One target straight ahead at eye height, 10 m away.
const room: Room = { ...testRoom, solids: [], spawns: [{ pos: { x: 0, y: 0, z: 10 }, yaw: 0 }], targets: [{ x: 0, y: 1.6, z: 0 }] };

const you = [{ name: 'You', hunter: 'kestrel' as const }];

it('slows aiming on a target and leaves it alone elsewhere', () => {
  const game = createGame(room, you);
  expect(aimSlowdown(game, 0, 0)).toBe(0.5);
  const nearEdge = aimSlowdown(game, 0.09, 0);
  expect(nearEdge).toBeGreaterThan(0.5);
  expect(nearEdge).toBeLessThan(1);
  expect(aimSlowdown(game, 0.3, 0)).toBe(1);
});

it('ignores targets that are destroyed or behind cover', () => {
  const game = createGame(room, you);
  game.targets[0]!.health = 0;
  expect(aimSlowdown(game, 0, 0)).toBe(1);

  const wall = { min: { x: -1, y: 0, z: 4 }, max: { x: 1, y: 3, z: 5 }, style: 'wall' as const };
  expect(aimSlowdown(createGame({ ...room, solids: [wall] }, you), 0, 0)).toBe(1);
});

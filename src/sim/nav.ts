import { HUNTERS } from './arsenal';
import { fitsAt, moveBody, topAt, type Body } from './collision';
import { STAND_HEIGHT, TICK } from './game';
import type { Room } from './room';
import type { Vec3 } from './vec';

// A walkable grid worked out from the room itself, so a new arena needs no hand-placed waypoints.

const CELL = 1;
const WALK_UP = 0.45;
const JUMP_UP = 1.15;
const DOUBLE_JUMP_UP = 1.9;
const FORM_HEIGHT = Math.max(...Object.values(HUNTERS).map((h) => h.form.height));

export interface Link {
  to: number;
  cost: number;
  move: 'walk' | 'jump' | 'pad';
}

export interface NavNode {
  pos: Vec3;
  /** Too low to stand in, so only movement forms fit. */
  low: boolean;
  links: Link[];
}

export interface Nav {
  nodes: NavNode[];
  nearest(pos: Vec3): number;
}

const cache = new WeakMap<Room, Nav>();

export function navFor(room: Room): Nav {
  let nav = cache.get(room);
  if (!nav) cache.set(room, (nav = buildNav(room)));
  return nav;
}

function buildNav(room: Room): Nav {
  const { solids } = room;
  const nodes: NavNode[] = [];
  const cells = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

  const floor = solids.find((s) => s.style === 'floor')!;
  for (let x = floor.min.x + CELL / 2; x < floor.max.x; x += CELL) {
    for (let z = floor.min.z + CELL / 2; z < floor.max.z; z += CELL) {
      const heights = new Set<number>();
      for (const s of solids) {
        if (s.style !== 'wall' && x > s.min.x && x < s.max.x && z > s.min.z && z < s.max.z) heights.add(topAt(s, x, z));
      }
      const here: number[] = [];
      for (const y of heights) {
        const pos = { x, y, z };
        if (!fitsAt(pos, FORM_HEIGHT, solids)) continue;
        here.push(nodes.length);
        nodes.push({ pos, low: !fitsAt(pos, STAND_HEIGHT, solids), links: [] });
      }
      cells.set(key(x, z), here);
    }
  }

  const link = (from: NavNode, to: number, length: number): void => {
    const dest = nodes[to]!;
    const up = dest.pos.y - from.pos.y;
    if (up <= WALK_UP) {
      // Walking off a ledge needs clear air above the landing spot.
      if (up < -WALK_UP && !fitsAt({ ...dest.pos, y: from.pos.y }, FORM_HEIGHT, solids)) return;
      from.links.push({ to, cost: length + (dest.low ? 0.5 : 0), move: 'walk' });
    } else if (up <= DOUBLE_JUMP_UP && !from.low && !dest.low && fitsAt(from.pos, STAND_HEIGHT + up, solids)) {
      from.links.push({ to, cost: length + (up <= JUMP_UP ? 1.5 : 3), move: 'jump' });
    }
  };
  for (const node of nodes) {
    const { x, y, z } = node.pos;
    const near = (dx: number, dz: number) => cells.get(key(x + dx * CELL, z + dz * CELL)) ?? [];
    const level = (dx: number, dz: number) => near(dx, dz).some((n) => Math.abs(nodes[n]!.pos.y - y) <= WALK_UP);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      for (const n of near(dx, dz)) link(node, n, 1);
    }
    for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      // Diagonals only where neither corner could catch the body.
      if (!level(dx, 0) || !level(0, dz)) continue;
      for (const n of near(dx, dz)) if (Math.abs(nodes[n]!.pos.y - y) <= WALK_UP) link(node, n, 1.41);
    }
  }

  const nearest = (pos: Vec3): number => {
    let best = -1, bestScore = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const n of cells.get(key(pos.x + dx * CELL, pos.z + dz * CELL)) ?? []) {
          const node = nodes[n]!.pos;
          const drop = pos.y - node.y;
          // While in the air, the floor below matters more than a ledge above.
          const score = Math.hypot(node.x - pos.x, node.z - pos.z) + (drop < -0.5 ? -drop * 4 : Math.abs(drop) * 0.5);
          if (score < bestScore) {
            bestScore = score;
            best = n;
          }
        }
      }
    }
    return best;
  };

  for (const pad of room.pads) {
    const body: Body = { pos: { ...pad.pos }, vel: { ...pad.vel }, height: STAND_HEIGHT, grounded: false };
    for (let i = 0; i < 180 && !body.grounded; i++) {
      body.vel.y -= 20 * TICK;
      moveBody(body, solids, TICK);
    }
    const from = nodes[nearest(pad.pos)];
    if (from) from.links = [{ to: nearest(body.pos), cost: 3, move: 'pad' }];
  }
  return { nodes, nearest };
}

export interface Step {
  node: number;
  move: Link['move'];
}

/** Cheapest route between two nodes (A*), without the starting node. Null when there is none. */
export function findPath(nav: Nav, from: number, to: number): Step[] | null {
  const { nodes } = nav;
  const goal = nodes[to]?.pos;
  if (!goal || !nodes[from]) return null;
  const cost = new Map<number, number>([[from, 0]]);
  const came = new Map<number, { node: number; move: Link['move'] }>();
  const done = new Set<number>();
  const heap: [number, number][] = [[0, from]];
  const guess = (n: number) => Math.hypot(nodes[n]!.pos.x - goal.x, nodes[n]!.pos.z - goal.z) * 0.9;

  while (heap.length) {
    const node = popSmallest(heap);
    if (node === to) {
      const path: Step[] = [];
      for (let n = to; n !== from; ) {
        const step = came.get(n)!;
        path.push({ node: n, move: step.move });
        n = step.node;
      }
      return path.reverse();
    }
    if (done.has(node)) continue;
    done.add(node);
    for (const link of nodes[node]!.links) {
      const total = cost.get(node)! + link.cost;
      if (total >= (cost.get(link.to) ?? Infinity)) continue;
      cost.set(link.to, total);
      came.set(link.to, { node, move: link.move });
      push(heap, [total + guess(link.to), link.to]);
    }
  }
  return null;
}

function push(heap: [number, number][], item: [number, number]): void {
  let i = heap.push(item) - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent]![0] <= item[0]) break;
    heap[i] = heap[parent]!;
    i = parent;
  }
  heap[i] = item;
}

function popSmallest(heap: [number, number][]): number {
  const smallest = heap[0]![1];
  const last = heap.pop()!;
  if (heap.length) {
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1]![0] < heap[child]![0]) child++;
      if (heap[child]![0] >= last[0]) break;
      heap[i] = heap[child]!;
      i = child;
    }
    heap[i] = last;
  }
  return smallest;
}

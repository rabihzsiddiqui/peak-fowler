import * as THREE from 'three';
import { stepsIn } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { ACROSS, joined, type Axis, type Patch } from './blocks';
import { RELIEF_SPAN, wallStones, type Stone } from './relief';
import { scatter } from './scatter';

// Flights of stairs in the same stone as the ledges they lead to, built from whole blocks the way a mason would. A step is a
// row of long slabs, each with the same face above, in front and at the end of the flight, and lies on the one below it. The
// wall under the steps is laid in rows as high as two or three of them, so that no stone is ever cut off along the climb.

/** Metres from the middle of a joint to the edge of the stone, which is where a stone ends that nothing else joins on to. */
const EDGE = 0.045;
/** About how wide a stone is, the longest there are, and the shortest piece of wall that is worth a stone of its own, in metres. */
const WIDE = 0.72, LONG = 1.3, SHORT = 0.45;
/**
 * How long the way out of a tread is, by which the stone knows its steps (stonework.ts): their pictures lie along the flight,
 * whichever way that runs, and no water stands on them.
 */
const TREAD = { x: 0.6, z: 0.8 };

/** From where to where a face goes along an axis, and at which of its ends the stone stands free. */
interface Reach {
  from: number;
  to: number;
  free?: 'from' | 'to';
}
interface Face extends Patch {
  picture: (at: Vec3) => [number, number];
}

/** How the steps of a flight are counted, from 1 at the bottom, in metres up the flight and in height. */
function counted(s: Solid) {
  const axis = s.rise![1] as 'x' | 'z', up = s.rise![0] === '+' ? 1 : -1, steps = stepsIn(s), long = s.max[axis] - s.min[axis];
  return {
    axis, across: (axis === 'x' ? 'z' : 'x') as 'x' | 'z', up: up as 1 | -1, steps, long,
    front: (step: number) => (step > steps ? long : ((step - 0.5) * long) / steps),
    top: (step: number) => (step < steps ? s.min.y + (step * (s.max.y - s.min.y)) / steps : s.max.y),
    /** From metres up the flight to a place in the room. */
    along: (far: number) => (up > 0 ? s.min[axis] + far : s.max[axis] - far),
  };
}

const patch = (axis: Axis, out: 1 | -1, at: number, reach: Record<Axis, [number, number]>): Patch => {
  const [a, b] = ACROSS[axis].map((k) => [...reach[k]].sort((x, y) => x - y) as [number, number]) as [[number, number], [number, number]];
  return { axis, out, at, from: [a[0], b[0]], to: [a[1], b[1]] };
};

/** The shape of a flight and nothing else, for its shadow and the light along its edges. The bottom, which nobody sees, is left out. */
export function bareStairs(s: Solid): THREE.BufferGeometry {
  const { axis, across, up, steps, long, front, top, along } = counted(s), all: Patch[] = [], none: [number, number] = [0, 0];
  const wide: [number, number] = [s.min[across], s.max[across]], reach = (x: [number, number], y: [number, number]) => ({ x: none, z: none, y, [axis]: x, [across]: wide }) as Record<Axis, [number, number]>;
  for (let k = 1; k <= steps; k++) {
    const deep: [number, number] = [along(front(k)), along(front(k + 1))];
    all.push(patch('y', 1, top(k), reach(deep, none)), patch(axis, -up as 1 | -1, deep[0], reach(deep, [top(k - 1), top(k)])));
    all.push(patch(across, -1, wide[0], reach(deep, [s.min.y, top(k)])), patch(across, 1, wide[1], reach(deep, [s.min.y, top(k)])));
  }
  all.push(patch(axis, up, along(long), reach(none, [s.min.y, s.max.y])));
  return joined(all)(all);
}

/** Whether another solid stands against the whole of one side. */
const covered = (s: Solid, solids: Solid[], axis: Axis, out: 1 | -1) => {
  const at = (out < 0 ? s.min : s.max)[axis] + out * 1e-3;
  return solids.some((o) => o !== s && !o.rise && o.min[axis] < at && o.max[axis] > at && ACROSS[axis].every((k) => o.min[k] <= s.min[k] && o.max[k] >= s.max[k]));
};

/** Where the joints in a row of stones are, as far as can be from those in the rows it touches. */
function bond(from: number, to: number, others: number[], random: () => number): number[] {
  let best = [from, to], clear = 0;
  for (let i = 0; i < 8; i++) {
    const wide = Array.from({ length: Math.round((to - from) / (WIDE + (random() - 0.5) * 0.25)) }, () => 0.7 + random() * 0.6);
    if (wide.length < 2) continue;
    const fit = (to - from) / wide.reduce((a, b) => a + b), joints = [from];
    for (const share of wide) joints.push(joints.at(-1)! + share * fit);
    joints[wide.length] = to;
    const room = Math.min(1, ...joints.slice(1, -1).flatMap((x) => others.map((y) => Math.abs(x - y))));
    if (room > clear) (best = joints), (clear = room);
  }
  return best;
}

/** A flight as it is drawn. Sides that stand against others of the solids are left out. */
export function stairs(s: Solid, solids: Solid[] = []): THREE.BufferGeometry {
  const { axis, across, up, steps, long, front, top, along } = counted(s), down = -up as 1 | -1, all: Face[] = [];
  const random = scatter(1 + Math.round(Math.abs(s.min.x * 731 + s.min.z * 1291 + s.max.y * 377)));
  const known = wallStones(), last: Stone[] = [];
  /** One of the stones that fit best and were not used just before. Slabs are far flatter than any, so only their length counts. */
  const pick = (wide: number, high: number): Stone => {
    const slab = high < 0.25, off = (x: Stone) => Math.abs(Math.log(wide / x.wide)) * (slab ? 1 : 0.4) + (slab ? 0 : Math.abs(Math.log((wide * x.high) / (high * x.wide))));
    const fitting = known.filter((x) => !last.includes(x)).map((x) => [off(x), x] as const).sort(([a], [b]) => a - b), found = fitting[Math.floor(random() * 4)]![1];
    last.push(found);
    if (last.length > 7) last.shift();
    return found;
  };
  /** A face of a stone: how far it goes along the two axes of its picture, and how much of the stone it shows from below or from above, if not all. */
  const face = (looks: Axis, out: 1 | -1, at: number, stone: Stone, [a, b]: [Axis, Axis], wide: Reach, high: Reach, { below, above }: { below?: number; above?: number } = {}) => {
    const part = ({ from, to, free }: Reach, start: number, size: number) => {
      const low = Math.min(from, to), first = start + (free && (free === 'from' ? from : to) === low ? EDGE : 0), end = start + size - (free && (free === 'from' ? from : to) !== low ? EDGE : 0);
      return { low, size: Math.abs(to - from), first, end };
    };
    const u = part(wide, stone.left, stone.wide), v = part(high, stone.bottom, stone.high);
    if (above) v.first = v.end - above;
    if (below) v.end = v.first + below;
    const on = (x: number, { low, size, first, end }: typeof u) => (first + ((x - low) / size) * (end - first)) / RELIEF_SPAN.ashlar;
    all.push({ ...patch(looks, out, at, { x: [0, 0], y: [0, 0], z: [0, 0], [a]: [wide.from, wide.to], [b]: [high.from, high.to] }), picture: (p) => [on(p[a], u), on(p[b], v)] });
  };

  /** The rows below the steps: how many steps there are under each, and how many it is high. */
  const rows: { under: number; high: number }[] = [];
  for (let under = 0; under < steps; under += rows.at(-1)!.high) {
    const rest = steps - under;
    rows.push({ under, high: rest === 3 || (rest > 4 && random() < 0.5) ? 3 : 2 });
  }
  /** Where the slabs of a row end, which is halfway below the step after the next, and where the longest of them is cut in two. */
  const ends = rows.map(({ under, high }) => front(under + high + 2)).map((end) => (long - end < SHORT ? long : end));
  const cuts = rows.map(({ under }, i) => (ends[i]! - front(under + 1) > LONG ? front(under + 1) + (ends[i]! - front(under + 1)) * 0.57 : undefined));

  const open = { [-1]: !covered(s, solids, across, -1), 1: !covered(s, solids, across, 1) }, behind = !covered(s, solids, axis, up);
  /** The slab at each end of every step, and the stone at each corner behind. */
  const outer = { [-1]: [] as Stone[], 1: [] as Stone[] }, corner = { [-1]: [] as Stone[], 1: [] as Stone[] };
  for (const out of [-1, 1] as const) {
    if (!open[out]) continue;
    const at = (out < 0 ? s.min : s.max)[across];
    let below: number[] = [];
    rows.forEach(({ under, high }, i) => {
      const lay = (from: number, to: number, y: Reach, slab?: 'front' | 'rest') => {
        const stone = pick(to - from, y.to - y.from);
        face(across, out, at, stone, [axis, 'y'], { from: along(from), to: along(to), free: slab === 'front' ? 'from' : to === long && behind ? 'to' : undefined }, y, { below: slab && (y.to - y.from) * 1.3 });
        return stone;
      };
      for (let k = under + 1; k <= under + high; k++) {
        const cut = k === under + 1 ? cuts[i] : undefined, y = { from: top(k - 1), to: top(k) };
        outer[out][k] = lay(front(k), cut ?? ends[i]!, y, 'front');
        if (cut) lay(cut, ends[i]!, y, 'rest');
      }
      if (ends[i] === long) return;
      const joints = bond(ends[i]!, long, [...below, ends[i + 1] ?? long, cuts[i + 1] ?? long], random);
      for (let j = 1; j < joints.length; j++) corner[out][i] = lay(joints[j - 1]!, joints[j]!, { from: top(under), to: top(under + high) });
      below = joints.slice(0, -1);
    });
  }

  const [left, right] = [s.min[across], s.max[across]];
  /** A row of stones from one side of the flight to the other. The outer ones may be given, because they can be seen at their ends too. */
  const row = (others: number[], high: number, given: Record<-1 | 1, Stone | undefined>, lay: (stone: Stone, wide: Reach) => void) => {
    const joints = bond(left, right, others, random), end = joints.length - 1;
    for (let j = 1; j <= end; j++) {
      const [first, final] = [j === 1 && open[-1], j === end && open[1]];
      lay((first && given[-1]) || (final && given[1]) || pick(joints[j]! - joints[j - 1]!, high), { from: joints[j - 1]!, to: joints[j]!, free: first ? 'from' : final ? 'to' : undefined });
    }
    return joints.slice(1, -1);
  };
  let below: number[] = [];
  for (let k = 1; k <= steps; k++) {
    const deep: Reach = { from: along(front(k)), to: along(front(k + 1)), free: 'from' }, high = top(k) - top(k - 1);
    below = row(below, Math.abs(deep.to - deep.from), { [-1]: outer[-1][k], 1: outer[1][k] }, (stone, wide) => {
      face('y', 1, top(k), stone, [across, axis], wide, deep);
      face(axis, down, deep.from, stone, [across, 'y'], wide, { from: top(k - 1), to: top(k), free: 'to' }, { above: high });
    });
  }
  if (behind) {
    below = [];
    rows.forEach(({ under, high }, i) => {
      const y: Reach = { from: top(under), to: top(under + high) };
      below = row(below, y.to - y.from, { [-1]: corner[-1][i], 1: corner[1][i] }, (stone, wide) => face(axis, up, along(long), stone, [across, 'y'], wide, y));
    });
  }

  const geometry = joined(all)(all, (p, at) => p.picture(at)), normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) if (normal.getY(i)) normal.setY(i, TREAD[axis]);
  return geometry;
}

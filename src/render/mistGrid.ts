import { topAt } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';

// The fog on the ground as something that moves: a flat grid over the arena, with how thick the fog is and how fast the
// air flows in each cell. It knows nothing about the browser, Three.js or hunters. `stirring.ts` tells it what stirs the
// fog, and `mist.ts` draws it.

export interface MistOptions {
  /** The part of the ground it covers, in metres. Left out, it is the whole floor of the arena. */
  bounds?: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** Metres between cells. Half as much takes four times the work. */
  cell: number;
  /** The most cells along one side, however large the arena is. */
  mostCells: number;
  /** The longest time one step may cover, in seconds. After a hitch the fog falls behind and doesn't jump. */
  longestStep: number;
  /** The least time between steps, so that fast screens don't pay for more of them. */
  shortestStep: number;
  /** The share of its speed that moving air loses, for each second. Higher settles sooner. */
  damping: number;
  /** How quickly fog fills the gaps again, for each second. */
  refill: number;
  /** How quickly wisps that were pulled along drift back into their own pattern, for each second. */
  unwind: number;
  /** Speed of the slow drift that never stops, in metres a second. */
  drift: number;
  /** How strongly eddies keep turning. 0 lets them smooth out. */
  curl: number;
  /** How hard hunters and spells act on the fog. 0 leaves it alone, and 1 is as designed. */
  strength: number;
  /** Metres above the ground at which something stirs the fog about a third as much. */
  reach: number;
  /** The fastest the air can move, in metres a second. */
  fastest: number;
  /** How thick fog can pile up where it is pushed aside. Undisturbed fog is 1. */
  thickest: number;
}

export const MIST: MistOptions = {
  cell: 0.35,
  mostCells: 160,
  longestStep: 1 / 30,
  shortestStep: 1 / 75,
  damping: 1.5,
  refill: 0.22,
  unwind: 0.3,
  drift: 0.22,
  curl: 0.35,
  strength: 1,
  reach: 1,
  fastest: 12,
  thickest: 1.8,
};

/** Something that moves through the fog in a straight line. */
export interface Stroke {
  from: Vec3;
  to: Vec3;
  radius: number;
  /** The speed it drags the air along with, and how fully, from 0 to 1. */
  drag: { x: number; z: number };
  hold: number;
  /** The speed at which it pushes air out to both sides. */
  aside: number;
  /** The share of the fog it takes away, from 0 to 1. */
  clear: number;
}

/** Something that goes off in one place. */
export interface Burst {
  at: Vec3;
  radius: number;
  /** The speed at which air flies outwards. */
  speed?: number;
  /** The speed at which air is set turning. The sign is the direction. */
  spin?: number;
  clear?: number;
}

/** How far the edge of a gap reaches, as a multiple of its radius, and how much of what was cleared piles up there. */
const EDGE = 1.5;
const HEAP = 0.35;
/** The height where solids have to stand to be in the way of the fog. */
const SHIN = 0.35;
/** How far wisps can be pulled from where they belong, in metres. */
export const FARTHEST = 4;

export class MistGrid {
  readonly width: number;
  readonly depth: number;
  readonly cell: number;
  /** The corner with the lowest numbers, in metres. */
  readonly minX: number;
  readonly minZ: number;
  /** How thick the fog is in each cell, going along x first. 1 is undisturbed. */
  density: Float32Array;
  /** How far the wisps in each cell have been carried from where they belong, in metres. */
  carriedX: Float32Array;
  carriedZ: Float32Array;
  /** How fast the air flows, on top of the slow drift. */
  speedX: Float32Array;
  speedZ: Float32Array;

  /** 1 where the air is free, and 0 inside walls, blocks and crates. */
  private readonly open: Uint8Array;
  /** Two patterns of slow drift that it goes back and forth between. */
  private readonly drifts: [Float32Array, Float32Array, Float32Array, Float32Array];
  private readonly turning: Float32Array;
  private spare: Float32Array[];
  private waiting = 0;
  private time = 0;

  constructor(solids: Solid[], readonly options: MistOptions = MIST) {
    const floor = solids.find((s) => s.style === 'floor')!;
    const { minX, minZ, maxX, maxZ } = options.bounds ?? { minX: floor.min.x, minZ: floor.min.z, maxX: floor.max.x, maxZ: floor.max.z };
    const wide = maxX - minX, deep = maxZ - minZ;
    this.cell = Math.max(options.cell, Math.max(wide, deep) / options.mostCells);
    this.minX = minX;
    this.minZ = minZ;
    const w = (this.width = Math.max(4, Math.round(wide / this.cell))), d = (this.depth = Math.max(4, Math.round(deep / this.cell)));
    const cells = w * d, make = () => new Float32Array(cells);
    this.density = make().fill(1);
    this.carriedX = make();
    this.carriedZ = make();
    this.speedX = make();
    this.speedZ = make();
    this.turning = make();
    this.spare = Array.from({ length: 5 }, make);
    this.drifts = [make(), make(), make(), make()];
    this.open = new Uint8Array(cells);
    const blocks = solids.filter((s) => s.style !== 'floor' && s.min.y < SHIN && s.max.y > SHIN);
    for (let j = 0, i = 0; j < d; j++) {
      for (let k = 0; k < w; k++, i++) {
        const x = minX + (k + 0.5) * this.cell, z = minZ + (j + 0.5) * this.cell;
        const edge = !k || !j || k === w - 1 || j === d - 1;
        const free = !edge && !blocks.some((s) => x > s.min.x && x < s.max.x && z > s.min.z && z < s.max.z && (!s.rise || topAt(s, x, z) > SHIN));
        this.open[i] = free ? 1 : 0;
        if (!free) continue;
        // Each is the slope of a gently rolling surface turned a quarter round, so the air circles and never bunches up.
        const a = 0.42, b = 0.31, c = 0.23, e = 0.15;
        this.drifts[0][i] = Math.cos(z * a + 1) * Math.sin(x * b) + 0.6 * Math.cos(z * c + x * e);
        this.drifts[1][i] = -(b / a) * Math.sin(z * a + 1) * Math.cos(x * b) - 0.6 * (e / c) * Math.cos(z * c + x * e);
        this.drifts[2][i] = Math.sin(z * b + 2) * Math.cos(x * a + 0.7);
        this.drifts[3][i] = -(a / b) * Math.cos(z * b + 2) * Math.sin(x * a + 0.7);
      }
    }
  }

  /** How much something at this height acts on the fog, from 0 to 1. */
  private atHeight(y: number): number {
    return Math.exp(-Math.max(0, y) / this.options.reach);
  }

  /** The cells within `far` of a stretch of ground, as first and last column and row. */
  private around(x0: number, z0: number, x1: number, z1: number, far: number): [number, number, number, number] {
    const column = (x: number) => Math.floor((x - this.minX) / this.cell), row = (z: number) => Math.floor((z - this.minZ) / this.cell);
    return [
      Math.max(0, column(Math.min(x0, x1) - far)), Math.min(this.width - 1, column(Math.max(x0, x1) + far)),
      Math.max(0, row(Math.min(z0, z1) - far)), Math.min(this.depth - 1, row(Math.max(z0, z1) + far)),
    ];
  }

  /** Whether nothing stands between two places on the ground. Something at the very end doesn't count. */
  private reaches(x0: number, z0: number, x1: number, z1: number): boolean {
    const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / this.cell);
    for (let s = 1; s < steps - 1; s++) {
      const k = Math.floor((x0 + ((x1 - x0) * s) / steps - this.minX) / this.cell), j = Math.floor((z0 + ((z1 - z0) * s) / steps - this.minZ) / this.cell);
      if (k >= 0 && j >= 0 && k < this.width && j < this.depth && !this.open[j * this.width + k]) return false;
    }
    return true;
  }

  /** Takes fog out of a cell, or piles some up around the edge. `far` is 1 at the edge of the gap. */
  private thin(i: number, far: number, share: number): void {
    if (far < 1) this.density[i]! *= 1 - share * (1 - far * far) ** 2;
    else this.density[i] = Math.min(this.options.thickest, this.density[i]! + share * HEAP * Math.sin((Math.PI * (far - 1)) / (EDGE - 1)));
  }

  stroke({ from, to, radius, drag, hold, aside, clear }: Stroke): void {
    const { strength } = this.options, most = this.atHeight(Math.min(from.y, to.y)) * strength;
    if (most < 0.03) return;
    const alongX = to.x - from.x, alongZ = to.z - from.z, length = alongX * alongX + alongZ * alongZ;
    const [k0, k1, j0, j1] = this.around(from.x, from.z, to.x, to.z, radius * EDGE);
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        const x = this.minX + (k + 0.5) * this.cell, z = this.minZ + (j + 0.5) * this.cell;
        const t = length ? Math.max(0, Math.min(1, ((x - from.x) * alongX + (z - from.z) * alongZ) / length)) : 0;
        const outX = x - from.x - alongX * t, outZ = z - from.z - alongZ * t;
        const away = Math.hypot(outX, outZ), far = away / radius;
        if (far >= EDGE) continue;
        const i = j * this.width + k, much = Math.min(1, this.atHeight(from.y + (to.y - from.y) * t) * strength);
        this.thin(i, far, clear * much);
        if (far >= 1 || !this.open[i]) continue;
        const near = (1 - far * far) * much, push = away > 1e-3 ? (aside * near * far) / away : 0;
        this.speedX[i]! += (drag.x - this.speedX[i]!) * hold * near + outX * push;
        this.speedZ[i]! += (drag.z - this.speedZ[i]!) * hold * near + outZ * push;
      }
    }
  }

  burst({ at, radius, speed = 0, spin = 0, clear = 0 }: Burst): void {
    const much = Math.min(1, this.atHeight(at.y) * this.options.strength);
    if (much < 0.03) return;
    const [k0, k1, j0, j1] = this.around(at.x, at.z, at.x, at.z, radius * EDGE);
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        const outX = this.minX + (k + 0.5) * this.cell - at.x, outZ = this.minZ + (j + 0.5) * this.cell - at.z;
        const away = Math.hypot(outX, outZ), far = away / radius;
        if (far >= EDGE || !this.reaches(at.x, at.z, at.x + outX, at.z + outZ)) continue;
        const i = j * this.width + k;
        this.thin(i, far, clear * much);
        if (far >= 1 || !this.open[i] || away < 1e-3) continue;
        // Strongest half way out. The very middle stays where it is.
        const near = (2.6 * far * (1 - far * far) * much) / away;
        this.speedX[i]! += (outX * speed - outZ * spin) * near;
        this.speedZ[i]! += (outZ * speed + outX * spin) * near;
      }
    }
  }

  /** Lets time pass. Returns whether anything moved. */
  update(dt: number): boolean {
    this.waiting += Math.max(0, dt);
    if (this.waiting < this.options.shortestStep) return false;
    this.step(Math.min(this.waiting, this.options.longestStep));
    this.waiting = 0;
    return true;
  }

  private step(dt: number): void {
    const { width: w, depth: d, cell, open, turning, density, carriedX, carriedZ, speedX, speedZ, drifts } = this;
    const { damping, refill, unwind, drift, curl, fastest } = this.options;
    this.time += dt;
    const last = w * (d - 1);
    if (curl > 0) {
      const half = 0.5 / cell;
      for (let i = w; i < last; i++) turning[i] = open[i] ? (speedZ[i + 1]! - speedZ[i - 1]! - speedX[i + w]! + speedX[i - w]!) * half : 0;
      // Pushes air around the middle of each eddy, where the grid would otherwise smooth it away.
      for (let i = w; i < last; i++) {
        const turn = turning[i]!;
        if (turn < 0.05 && turn > -0.05) continue;
        const toX = Math.abs(turning[i + 1]!) - Math.abs(turning[i - 1]!), toZ = Math.abs(turning[i + w]!) - Math.abs(turning[i - w]!);
        const push = (curl * cell * turn * dt) / (Math.sqrt(toX * toX + toZ * toZ) + 1e-4);
        speedX[i]! += toZ * push;
        speedZ[i]! -= toX * push;
      }
    }

    // Each cell takes over what the air brings along, by looking back at where that air was a moment ago.
    const [nextDensity, nextCarriedX, nextCarriedZ, nextSpeedX, nextSpeedZ] = this.spare as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
    const [oneX, oneZ, twoX, twoZ] = drifts;
    const one = Math.cos(this.time * 0.13) * drift, two = Math.sin(this.time * 0.13) * drift;
    const slow = Math.exp(-damping * dt), fill = 1 - Math.exp(-refill * dt), back = Math.exp(-unwind * dt), scale = dt / cell;
    for (let j = 0, i = 0; j < d; j++) {
      for (let k = 0; k < w; k++, i++) {
        if (!open[i]) {
          nextDensity[i] = density[i]! + (1 - density[i]!) * fill;
          nextSpeedX[i] = nextSpeedZ[i] = nextCarriedX[i] = nextCarriedZ[i] = 0;
          continue;
        }
        let sx = speedX[i]!, sz = speedZ[i]!;
        const fast = sx * sx + sz * sz;
        if (fast > fastest * fastest) {
          const less = fastest / Math.sqrt(fast);
          sx *= less;
          sz *= less;
        }
        const flowX = sx + oneX[i]! * one + twoX[i]! * two, flowZ = sz + oneZ[i]! * one + twoZ[i]! * two;
        const x = Math.max(0, Math.min(w - 1.001, k - flowX * scale)), z = Math.max(0, Math.min(d - 1.001, j - flowZ * scale));
        const kx = x | 0, jz = z | 0, fx = x - kx, fz = z - jz, a = jz * w + kx, b = a + w;
        const p = (1 - fx) * (1 - fz), q = fx * (1 - fz), r = (1 - fx) * fz, s = fx * fz;
        const thick = density[a]! * p + density[a + 1]! * q + density[b]! * r + density[b + 1]! * s;
        nextDensity[i] = thick + (1 - thick) * fill;
        // Fog that touches a wall slides along it, because the air inside walls stands still.
        nextSpeedX[i] = Math.max(-fastest, Math.min(fastest, speedX[a]! * p + speedX[a + 1]! * q + speedX[b]! * r + speedX[b + 1]! * s)) * slow;
        nextSpeedZ[i] = Math.max(-fastest, Math.min(fastest, speedZ[a]! * p + speedZ[a + 1]! * q + speedZ[b]! * r + speedZ[b + 1]! * s)) * slow;
        const cx = (carriedX[a]! * p + carriedX[a + 1]! * q + carriedX[b]! * r + carriedX[b + 1]! * s + flowX * dt) * back;
        const cz = (carriedZ[a]! * p + carriedZ[a + 1]! * q + carriedZ[b]! * r + carriedZ[b + 1]! * s + flowZ * dt) * back;
        nextCarriedX[i] = Math.max(-FARTHEST, Math.min(FARTHEST, cx));
        nextCarriedZ[i] = Math.max(-FARTHEST, Math.min(FARTHEST, cz));
      }
    }
    this.spare = [density, carriedX, carriedZ, speedX, speedZ];
    this.density = nextDensity;
    this.carriedX = nextCarriedX;
    this.carriedZ = nextCarriedZ;
    this.speedX = nextSpeedX;
    this.speedZ = nextSpeedZ;
  }
}

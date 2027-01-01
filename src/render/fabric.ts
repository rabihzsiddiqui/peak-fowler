import * as THREE from 'three';
import type { Point } from './needlework';

/*
 * Cloth that hangs from a body. One sheet of a few hundred points moves as cloth does: it has weight, catches the air and
 * lies over the limbs beneath it, and its threads keep their length. Whatever is seen is sewn onto a sheet at a fixed
 * distance from it, layer over layer, so the layers keep their order however it moves. The graphics card bends the
 * meshes with the sheet's points, the same way as it bends a body with its bones.
 *
 * Points are worked out in the wearer's upright space, and drawn in the space of the body part that the sheet hangs from.
 */

const { smoothstep } = THREE.MathUtils;

/** A limb that cloth lies on: a rounded cone with a radius at each end, in the wearer's space. */
export interface Rod {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radius: [number, number];
}

/** How a sheet is cut. Columns run around the body and rows run down it, the first one fixed to the body. */
export interface Cut {
  columns: number;
  rows: number;
  /** Whether it goes all the way round, with the last column beside the first. */
  closed: boolean;
  /** For a sheet cut in two: the last column of the first half. The halves swing on their own. */
  split?: number;
  /** Where the sheet lies at rest. Rows below zero carry on above the edge it hangs from. */
  surface(column: number, row: number, out: THREE.Vector3): void;
  /** The way out of the body at a column, level with the ground. */
  outwards(column: number, out: THREE.Vector3): void;
  /** How far out the body comes at a height. Zero below the part that the sheet lies on. */
  body(column: number, height: number): number;
  /** The parts of the body that the top edge is sewn to, for a body that bends there. Otherwise it stays in place on the anchor. */
  sewn?(column: number): Hold[];
  /** How much the threads of the first rows can give where a limb pushes them out, as a multiple of their length. The rest hardly do. */
  gives?: readonly number[];
  /** How far what is under it can push it in a sixtieth of a second, in metres. Without this, all the way at once. */
  yields?: number;
  /** How much the air moves it. */
  air: number;
  /** The most of its weight that a fall can take off it. */
  lift: number;
}

/** What moves a sheet in one frame. */
export interface Flow {
  dt: number;
  /** The wearer's velocity in their own space. */
  drift: THREE.Vector3;
  /** Where the part it hangs from has moved since it was at rest. */
  anchor: THREE.Matrix4;
  limbs: Rod[];
  /** Where the parts that its top edge is sewn to have moved. */
  parts?: THREE.Matrix4[];
}

/** A bone that something hangs from, and how much of it. */
export type Hold = [bone: number, share: number];

/** Part of what is seen: a grid of points, each at a column and a row of the sheet and so far out from it. */
export interface Piece {
  around: number;
  along: number;
  place(u: number, v: number): readonly [column: number, row: number, lift: number];
  /** Where that is on its picture, if not at u and v themselves. */
  picture?(u: number, v: number): Point;
}

/** How strongly cloth is drawn to the way it hangs at rest, in metres per second squared, much like gravity. */
const WEIGHT = 16;
/** How quickly each point stops swinging about the one above it, from 0 to 1 for no swing at all. Many in a row would make a small swing large. */
const CALM = 0.65;
/** How far a bend carries on into the next row. */
const STIFF = 0.4;
/** How much of the wind the body keeps off. */
const SHELTER = 0.65;
/** Neighbouring columns can part and close up by this much of their distance at rest. */
const WIDEST = 1.12, NARROWEST = 0.5;
/** Room between a limb and the sheet, for the cloth between its points. */
const MARGIN = 0.016;
/** How much a point feels of the pull of the one below. */
const PULLED = 0.9;
/** How far cloth slides along a limb when it is pushed off it, as a share of the push. */
const SLIDE = 0.7;
/** Threads can give this much for a moment, where a limb pushes them out further than they reach. */
const LONGEST = 1.1;
/** How much of a push goes to the columns beside it. */
const TENT = 0.36;
/** How much of the way the swinging cloth goes to where it was laid, in a sixtieth of a second. */
const CARRIED = 0.2;
/** The heights at which the body under a sheet is measured, in metres. */
const LEVELS = { from: 0.85, step: 0.025, count: 25 };

/** Bones that are written to directly. */
class Threads extends THREE.Skeleton {
  constructor(count: number) {
    super(new Array<THREE.Bone>(count));
    this.computeBoneTexture();
    for (let i = 0; i < count; i++) for (const k of [0, 5, 10, 15]) this.boneMatrices![i * 16 + k] = 1;
  }

  override update(): void {}

  set(bone: number, matrix: THREE.Matrix4): void {
    matrix.toArray(this.boneMatrices!, bone * 16);
  }

  changed(): void {
    this.boneTexture!.needsUpdate = true;
  }
}

export class Sheet {
  readonly threads: Threads;
  /** How far it is drawn up to its top edge, from 0 to 1, where nothing of it is left. */
  gathered = 0;
  /** Points at rest, now and a step ago, in columns within rows. */
  private rest: Float32Array;
  private at: Float32Array;
  private was: Float32Array;
  /** The same points laid over the body and its limbs, which is what is drawn. */
  private lain: Float32Array;
  /** How far that has moved them. */
  private moved: Float32Array;
  /** The same points in the space it is drawn in. */
  private seen: Float32Array;
  /** At each point at rest: the way across to the next column, the way down and the way out, and its width. */
  private frames: Float32Array;
  private widths: Float32Array;
  /** Distances to the point above and to the next column. */
  private long: Float32Array;
  private wide: Float32Array;
  /** The way out for each column, and how far out the body comes there at each level. */
  private out: Float32Array;
  private floor: Float32Array;
  private sewn: Hold[][] | undefined;
  /** The columns on either side of each one, or the column itself where the cloth ends. */
  private before: Int32Array;
  private after: Int32Array;
  private flutter = 0;
  private last?: { step: number; x: number; y: number; z: number };

  /** `spare` leaves room for other bones after its own, for meshes that hang partly from something else. */
  constructor(readonly cut: Cut, spare = 0) {
    const { columns, rows, closed, split } = cut, count = columns * rows;
    this.threads = new Threads(count + spare);
    this.after = Int32Array.from({ length: columns }, (_, c) => (c === split ? c : c < columns - 1 ? c + 1 : closed ? 0 : c));
    this.before = Int32Array.from({ length: columns }, (_, c) => (c - 1 === split ? c : c > 0 ? c - 1 : closed ? columns - 1 : c));
    this.rest = new Float32Array(count * 3);
    this.seen = new Float32Array(count * 3);
    this.frames = new Float32Array(count * 9);
    this.widths = new Float32Array(count);
    this.long = new Float32Array(count);
    this.wide = new Float32Array(count);
    this.out = new Float32Array(columns * 3);
    this.floor = new Float32Array(columns * LEVELS.count);
    const point = new THREE.Vector3();
    for (let c = 0; c < columns; c++) {
      cut.outwards(c, point);
      point.toArray(this.out, c * 3);
      for (let r = 0; r < rows; r++) {
        cut.surface(c, r, point);
        point.toArray(this.rest, (r * columns + c) * 3);
      }
      for (let i = 0; i < LEVELS.count; i++) this.floor[c * LEVELS.count + i] = cut.body(c, LEVELS.from + i * LEVELS.step);
    }
    if (cut.sewn) this.sewn = Array.from({ length: columns }, (_, c) => cut.sewn!(c));
    this.at = this.rest.slice();
    this.was = this.rest.slice();
    this.lain = this.rest.slice();
    this.moved = new Float32Array(count * 3);
    const apart = (i: number, j: number) => Math.hypot(...[0, 1, 2].map((k) => this.rest[i * 3 + k]! - this.rest[j * 3 + k]!));
    for (let i = 0; i < count; i++) {
      const c = i % columns;
      if (i >= columns) this.long[i] = apart(i, i - columns);
      this.wide[i] = apart(i, i - c + this.after[c]!);
    }
    for (let i = 0; i < count; i++) this.widths[i] = this.frame(this.rest, i, this.frames, i * 9);
  }

  /** Works out the ways across, down and out at a point, and returns how far apart the columns beside it are. */
  private frame(points: Float32Array, i: number, to: Float32Array, k: number): number {
    const { columns, rows } = this.cut, c = i % columns, r = (i - c) / columns;
    const left = (i - c + this.before[c]!) * 3, right = (i - c + this.after[c]!) * 3;
    const up = (r > 0 ? i - columns : i) * 3, below = (r < rows - 1 ? i + columns : i) * 3;
    let dx = points[below]! - points[up]!, dy = points[below + 1]! - points[up + 1]!, dz = points[below + 2]! - points[up + 2]!;
    const down = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
    dx *= down, dy *= down, dz *= down;
    let ax = points[right]! - points[left]!, ay = points[right + 1]! - points[left + 1]!, az = points[right + 2]! - points[left + 2]!;
    const along = ax * dx + ay * dy + az * dz;
    ax -= dx * along, ay -= dy * along, az -= dz * along;
    const width = Math.sqrt(ax * ax + ay * ay + az * az) || 1e-6;
    ax /= width, ay /= width, az /= width;
    to[k] = ax, to[k + 1] = ay, to[k + 2] = az;
    to[k + 3] = dx, to[k + 4] = dy, to[k + 5] = dz;
    to[k + 6] = ay * dz - az * dy, to[k + 7] = az * dx - ax * dz, to[k + 8] = ax * dy - ay * dx;
    return width;
  }

  /** The first of the spare bones. */
  get spare(): number {
    return this.cut.rows * this.cut.columns;
  }

  /** The points that hold a place on the sheet, and how much of it each holds. */
  hold(column: number, row: number): Hold[] {
    const { columns, rows, closed } = this.cut;
    const c = closed ? ((column % columns) + columns) % columns : THREE.MathUtils.clamp(column, 0, columns - 1), r = THREE.MathUtils.clamp(row, 0, rows - 1);
    const left = Math.min(Math.floor(c), closed ? columns - 1 : columns - 2), up = Math.min(Math.floor(r), rows - 2), right = (left + 1) % columns;
    // Shares that ease in and out keep the cloth smooth from one point to the next.
    const x = smoothstep(c - left, 0, 1), y = smoothstep(r - up, 0, 1);
    return [[up * columns + left, (1 - x) * (1 - y)], [up * columns + right, x * (1 - y)], [(up + 1) * columns + left, (1 - x) * y], [(up + 1) * columns + right, x * y]];
  }

  /** A place on the sheet at rest, moved so far out from it. */
  lie(column: number, row: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    const { cut } = this, step = 0.05;
    cut.surface(column + step, row, ACROSS);
    cut.surface(column - step, row, out);
    ACROSS.sub(out);
    cut.surface(column, row + step, DOWN);
    cut.surface(column, row - step, out);
    ACROSS.cross(DOWN.sub(out)).normalize();
    cut.surface(column, row, out);
    return out.addScaledVector(ACROSS, lift);
  }

  /** Makes a mesh of pieces that share a material. */
  sew(pieces: Piece[], material: THREE.Material): THREE.SkinnedMesh {
    const pattern = new Pattern(), point = new THREE.Vector3();
    for (const { around, along, place, picture } of pieces) {
      pattern.grid(around, along, (u, v) => {
        const [column, row, lift] = place(u, v);
        return { point: this.lie(column, row, lift, point), holds: this.hold(column, row), at: picture?.(u, v) };
      });
    }
    return pattern.mesh(material, this.threads);
  }

  /** Moves the cloth on. `under` is a sheet beneath this one, which it stays on top of. */
  move({ dt, drift, anchor, limbs, parts }: Flow, under?: Sheet): void {
    const { columns, rows, air, lift } = this.cut, { at, was, rest, long, out } = this;
    // Two frames can come at the same moment, and then it moves on by a thousandth of a second.
    const time = Math.max(dt, 0.001), steps = Math.max(1, Math.round(time * 60)), h = time / steps;
    const a = anchor.elements as unknown as number[];
    // Hanging parts turn with the wearer but stay upright.
    const flat = 1 / (Math.hypot(a[8]!, a[10]!) || 1), cos = a[10]! * flat, sin = a[8]! * flat;

    const last = this.last ?? { step: h, x: drift.x, y: drift.y, z: drift.z };
    // It is left behind a little when they set off, and carries on when they stop.
    const lagX = (drift.x - last.x) * 0.25 * last.step, lagY = (drift.y - last.y) * 0.1 * last.step, lagZ = (drift.z - last.z) * 0.25 * last.step;
    if (lagX || lagY || lagZ) for (let i = columns * 3; i < was.length; i += 3) was[i]! += lagX, was[i + 1]! += lagY, was[i + 2]! += lagZ;
    const speed = Math.hypot(drift.x, drift.y, drift.z), ahead = Math.hypot(drift.x, drift.z);

    // For each column, the way out from the body, and from each limb as it lies now.
    const outX = OUT.x, outY = OUT.y, outZ = OUT.z, rods = limbs.length;
    for (let c = 0; c < columns; c++) {
      const x = out[c * 3]!, y = out[c * 3 + 1]!, z = out[c * 3 + 2]!;
      outX[c] = a[0]! * x + a[4]! * y + a[8]! * z;
      outY[c] = a[1]! * x + a[5]! * y + a[9]! * z;
      outZ[c] = a[2]! * x + a[6]! * y + a[10]! * z;
      // The body is in the way of air that would press the cloth onto it.
      BREEZE[c] = air * (1 + SHELTER * Math.min(0, -(outX[c]! * drift.x + outZ[c]! * drift.z) / (ahead || 1)));
      for (let k = 0; k < rods; k++) {
        const { from, to } = limbs[k]!, n = (c * rods + k) * 3;
        const lx = to.x - from.x, ly = to.y - from.y, lz = to.z - from.z, squared = lx * lx + ly * ly + lz * lz;
        // Level with the ground, the way out from a limb is at right angles to it. The more it points outwards itself, the
        // more the cloth lies on top of it.
        const along = (outX[c]! * lx + outY[c]! * ly + outZ[c]! * lz) / squared, rise = ly / squared, flat = Math.sqrt(1 - ly * rise) || 1e-6;
        let px = outX[c]! - lx * along, py = outY[c]! - ly * along, pz = outZ[c]! - lz * along;
        const topX = (-lx * rise) / flat, topY = (1 - ly * rise) / flat, topZ = (-lz * rise) / flat;
        const over = Math.max(0, along * Math.sqrt(squared) - (px * topX + py * topY + pz * topZ)) * (along > 0 ? 1 : 0);
        px += topX * over, py += topY * over, pz += topZ * over;
        const size = Math.sqrt(px * px + py * py + pz * pz);
        if (size < 0.1) AWAY[n] = outX[c]!, AWAY[n + 1] = outY[c]!, AWAY[n + 2] = outZ[c]!;
        else AWAY[n] = px / size, AWAY[n + 1] = py / size, AWAY[n + 2] = pz / size;
      }
    }
    for (let k = 0; k < rods; k++) {
      const { from, to, radius } = limbs[k]!, n = k * 9;
      const lx = to.x - from.x, ly = to.y - from.y, lz = to.z - from.z;
      LIMB[n] = from.x, LIMB[n + 1] = from.y, LIMB[n + 2] = from.z, LIMB[n + 3] = lx, LIMB[n + 4] = ly, LIMB[n + 5] = lz;
      LIMB[n + 6] = 1 / (lx * lx + ly * ly + lz * lz), LIMB[n + 7] = radius[0] + MARGIN, LIMB[n + 8] = radius[1] - radius[0];
    }

    for (let c = 0; c < columns; c++) {
      const i = c * 3, x = rest[i]!, y = rest[i + 1]!, z = rest[i + 2]!;
      was[i] = at[i]!, was[i + 1] = at[i + 1]!, was[i + 2] = at[i + 2]!;
      at[i] = at[i + 1] = at[i + 2] = 0;
      for (const [part, share] of parts && this.sewn ? this.sewn[c]! : ANCHORED) {
        const m = parts && this.sewn ? parts[part]!.elements : a;
        for (let e = 0; e < 3; e++) at[i + e]! += (m[e]! * x + m[4 + e]! * y + m[8 + e]! * z + m[12 + e]!) * share;
      }
    }

    let ran = last.step;
    for (let s = 0; s < steps; s++) {
      // The top row has made its whole move in the first step.
      if (s) was.set(at.subarray(0, columns * 3));
      this.flutter += h * (1.7 + speed * 0.95);
      const gust = 0.9 + speed * 0.25;
      for (let r = 1; r < rows; r++) {
        // Near the top it leans with the body. Lower down it hangs.
        const loose = Math.min(1, (r - 1) / 2), tight = 1 - loose, wild = (gust * r) / (rows - 1);
        const m0 = a[0]! * tight + cos * loose, m1 = a[1]! * tight, m2 = a[2]! * tight - sin * loose, m4 = a[4]! * tight, m5 = a[5]! * tight + loose, m6 = a[6]! * tight, m8 = a[8]! * tight + sin * loose, m9 = a[9]! * tight, m10 = a[10]! * tight + cos * loose;
        for (let c = 0; c < columns; c++) {
          const i = r * columns + c, n = i * 3, up = n - columns * 3, length = long[i]!;
          const wx = rest[n]! - rest[up]!, wy = rest[n + 1]! - rest[up + 1]!, wz = rest[n + 2]! - rest[up + 2]!;
          let goalX = at[up]! + m0 * wx + m4 * wy + m8 * wz, goalY = at[up + 1]! + m1 * wx + m5 * wy + m9 * wz, goalZ = at[up + 2]! + m2 * wx + m6 * wy + m10 * wz;
          if (r > 1) {
            // It carries on in part the way the row above it was bent, so that it curves and doesn't fold.
            const over = up - columns * 3, k = (STIFF * length) / long[i - columns]!, ox = rest[up]! - rest[over]!, oy = rest[up + 1]! - rest[over + 1]!, oz = rest[up + 2]! - rest[over + 2]!;
            goalX += (at[up]! - at[over]! - m0 * ox - m4 * oy - m8 * oz) * k, goalY += (at[up + 1]! - at[over + 1]! - m1 * ox - m5 * oy - m9 * oz) * k, goalZ += (at[up + 2]! - at[over + 2]! - m2 * ox - m6 * oy - m10 * oz) * k;
          }
          const x = at[n]!, y = at[n + 1]!, z = at[n + 2]!, pull = WEIGHT / length, calm = 2 * CALM * Math.sqrt(pull), breeze = BREEZE[c]!, slow = 1 / (1 + h * (calm + breeze));
          const wave = Math.sin(this.flutter - r * 0.5 + c * 0.7) * wild, aside = Math.sin(this.flutter * 0.63 + c * 1.9 - r * 0.4) * wild * 0.6;
          const fx = (goalX - x) * pull - drift.x * breeze + outX[c]! * wave - outZ[c]! * aside + ((at[up]! - was[up]!) / h) * calm;
          // Falling lifts it, but never over their head.
          const fy = (goalY - y) * pull + Math.min(WEIGHT * lift, -drift.y * air) * (breeze / air) + ((at[up + 1]! - was[up + 1]!) / h) * calm;
          const fz = (goalZ - z) * pull - drift.z * breeze + outZ[c]! * wave + outX[c]! * aside + ((at[up + 2]! - was[up + 2]!) / h) * calm;
          at[n] = x + ((x - was[n]!) / ran + fx * h) * slow * h;
          at[n + 1] = y + ((y - was[n + 1]!) / ran + fy * h) * slow * h;
          at[n + 2] = z + ((z - was[n + 2]!) / ran + fz * h) * slow * h;
          was[n] = x, was[n + 1] = y, was[n + 2] = z;
          // Threads keep their length. What holds a point back pulls on the one above it: without that, a long chain whips itself up.
          const dx = at[n]! - at[up]!, dy = at[n + 1]! - at[up + 1]!, dz = at[n + 2]! - at[up + 2]!, more = length / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1) - 1;
          at[n]! += dx * more, at[n + 1]! += dy * more, at[n + 2]! += dz * more;
          was[up]! += dx * more * PULLED, was[up + 1]! += dy * more * PULLED, was[up + 2]! += dz * more * PULLED;
        }
      }
      ran = h;
    }
    this.last = { step: h, x: drift.x, y: drift.y, z: drift.z };
    this.drape(time, a, rods, under);
    this.weave(anchor);
  }

  /**
   * Lays the cloth over what is under it, row by row from the top. This starts afresh from the swinging cloth every time, so
   * a quick leg can't shake it up, and whatever is laid over a limb falls from there once the limb has gone.
   */
  private drape(dt: number, a: number[], rods: number, under?: Sheet): void {
    const { columns, rows, gives, yields } = this.cut, { at, was, lain, moved, long, wide, floor, before, after } = this;
    const outX = OUT.x, outY = OUT.y, outZ = OUT.z;
    const offered = under ? under.offer() : 0;
    lain.set(at.subarray(0, columns * 3));
    for (let r = 1; r < rows; r++) {
      const row = r * columns, longest = gives?.[r - 1] ?? LONGEST, slides = gives && r === 1 ? SLIDE * 0.75 : SLIDE;
      for (let c = 0; c < columns; c++) {
        const i = row + c, n = i * 3, up = n - columns * 3;
        let x = at[n]! - at[up]!, y = at[n + 1]! - at[up + 1]!, z = at[n + 2]! - at[up + 2]!;
        if (r > 1) {
          // A bend carries on for a bit, so that the cloth curves and doesn't fold.
          const over = up - columns * 3, k = (STIFF * long[i]!) / long[i - columns]!;
          x += (lain[up]! - lain[over]! - at[up]! + at[over]!) * k, y += (lain[up + 1]! - lain[over + 1]! - at[up + 1]! + at[over + 1]!) * k, z += (lain[up + 2]! - lain[over + 2]! - at[up + 2]! + at[over + 2]!) * k;
        }
        lain[n] = lain[up]! + x, lain[n + 1] = lain[up + 1]! + y, lain[n + 2] = lain[up + 2]! + z;
      }
      for (let pass = 0; pass < 2; pass++) {
        // Threads keep their length, and columns side by side don't come far apart.
        for (let k = 0, end = columns * 3; k < end; k++) {
          const c = k % columns, n = (row + c) * 3, m = (row + after[c]!) * 3, like = wide[row + c]!;
          if (n === m) continue;
          const dx = lain[m]! - lain[n]!, dy = lain[m + 1]! - lain[n + 1]!, dz = lain[m + 2]! - lain[n + 2]!, now = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
          const goal = now > like * WIDEST ? like * WIDEST : now < like * NARROWEST ? like * NARROWEST : now, half = ((now - goal) / now) * 0.5;
          lain[n]! += dx * half, lain[n + 1]! += dy * half, lain[n + 2]! += dz * half;
          lain[m]! -= dx * half, lain[m + 1]! -= dy * half, lain[m + 2]! -= dz * half;
        }
        for (let c = 0; c < columns; c++) {
          const i = row + c, n = i * 3, up = n - columns * 3, upX = lain[up]!, upY = lain[up + 1]!, upZ = lain[up + 2]!;
          let dx = lain[n]! - upX, dy = lain[n + 1]! - upY, dz = lain[n + 2]! - upZ;
          const fit = long[i]! / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
          let x = (lain[n] = upX + dx * fit), y = (lain[n + 1] = upY + dy * fit), z = (lain[n + 2] = upZ + dz * fit);
          // Her body is as wide as it is at the height where the cloth is now, which can be above where it hangs from.
          const height = a[4]! * (x - a[12]!) + a[5]! * (y - a[13]!) + a[6]! * (z - a[14]!), level = (height - LEVELS.from) / LEVELS.step, l0 = Math.floor(level);
          if (level >= 0 && l0 < LEVELS.count - 1) {
            const low = floor[c * LEVELS.count + l0]!, body = low && low + (floor[c * LEVELS.count + l0 + 1]! - low) * (level - l0);
            const flipped = a[4]! * (x - upX) + a[5]! * (y - upY) + a[6]! * (z - upZ) > 0 ? MARGIN : 0;
            const mx = a[4]! * height + a[12]!, my = a[5]! * height + a[13]!, mz = a[6]! * height + a[14]!;
            const short = body && body + flipped - ((x - mx) * outX[c]! + (y - my) * outY[c]! + (z - mz) * outZ[c]!);
            if (short > 0) x += outX[c]! * short, y += outY[c]! * short, z += outZ[c]! * short;
          }
          for (let k = 0; k < rods; k++) {
            const w = (c * rods + k) * 3, l = k * 9;
            let wx = AWAY[w]!, wy = AWAY[w + 1]!, wz = AWAY[w + 2]!;
            dx = x - LIMB[l]!, dy = y - LIMB[l + 1]!, dz = z - LIMB[l + 2]!;
            let t = (dx * LIMB[l + 3]! + dy * LIMB[l + 4]! + dz * LIMB[l + 5]!) * LIMB[l + 6]!;
            // Off the side of a limb the cloth slides at right angles to it, and off its rounded ends straight out from the body.
            const end = t < 0.15 ? 1 - t / 0.15 : t > 0.85 ? (t - 0.85) / 0.15 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            if (end) {
              // Where the limb itself points outwards, that would be into it at its near end.
              const into = t > 0.5 ? 0 : Math.max(0, outX[c]! * LIMB[l + 3]! + outY[c]! * LIMB[l + 4]! + outZ[c]! * LIMB[l + 5]!) * Math.sqrt(LIMB[l + 6]!);
              const e = Math.min(1, end) * (1 - into);
              wx += (outX[c]! - wx) * e, wy += (outY[c]! - wy) * e, wz += (outZ[c]! - wz) * e;
              const size = 1 / (Math.sqrt(wx * wx + wy * wy + wz * wz) || 1);
              wx *= size, wy *= size, wz *= size;
            }
            dx -= LIMB[l + 3]! * t, dy -= LIMB[l + 4]! * t, dz -= LIMB[l + 5]! * t;
            const size = LIMB[l + 7]! + LIMB[l + 8]! * t, clear = dx * wx + dy * wy + dz * wz, room = size * size - (dx * dx + dy * dy + dz * dz - clear * clear);
            if (room <= 0) continue;
            // However far a quick leg has gone through it, the cloth comes out on the outside. What lies past the leg's end only has to stay clear of it.
            const push = Math.min(0.3, Math.sqrt(room) - (clear < 0 ? clear * smoothstep(room / (size * size), 0.35, 0.75) : clear));
            if (push <= 0) continue;
            // It also slides outwards along the limb, so that a thread lies down on it instead of bunching up.
            const slide = push * slides, straight = push - slide * (outX[c]! * wx + outY[c]! * wy + outZ[c]! * wz);
            x += wx * straight + outX[c]! * slide, y += wy * straight + outY[c]! * slide, z += wz * straight + outZ[c]! * slide;
          }
          if (under && r > 2) {
            // Every point of the other sheet holds this one up, and a little less further away.
            let back = -Infinity;
            for (let k = 0; k < offered; k += 3) {
              const ox = BEHIND[k]! - x, oy = BEHIND[k + 1]! - y, over = BEHIND[k + 2]! - (ox * ox + oy * oy) * 4;
              if (over > back) back = over;
            }
            z = Math.max(z, back + LAYERS);
          }
          y = Math.max(y, 0.012);
          PUSH[c * 3] = x - lain[n]!, PUSH[c * 3 + 1] = y - lain[n + 1]!, PUSH[c * 3 + 2] = z - lain[n + 2]!;
        }
        // Where one column is pushed out, those beside it are drawn along, like a tent over a pole.
        for (let c = 0; c < columns; c++) {
          const n = (row + c) * 3, k = c * 3, left = before[c]! * 3, right = after[c]! * 3;
          let x = PUSH[k]!, y = PUSH[k + 1]!, z = PUSH[k + 2]!;
          if (!pass) {
            const tx = (PUSH[left]! + PUSH[right]!) * TENT, ty = (PUSH[left + 1]! + PUSH[right + 1]!) * TENT, tz = (PUSH[left + 2]! + PUSH[right + 2]!) * TENT;
            const drawn = Math.sqrt(tx * tx + ty * ty + tz * tz), more = drawn - Math.sqrt(x * x + y * y + z * z);
            if (more > 0) x += (tx / drawn) * more, y += (ty / drawn) * more, z += (tz / drawn) * more;
          }
          x += lain[n]!, y += lain[n + 1]!, z += lain[n + 2]!;
          const up = n - columns * 3, dx = x - lain[up]!, dy = y - lain[up + 1]!, dz = z - lain[up + 2]!, now = Math.sqrt(dx * dx + dy * dy + dz * dz), most = long[row + c]! * longest;
          const fit = now > most ? most / now : 1;
          lain[n] = lain[up]! + dx * fit, lain[n + 1] = lain[up + 1]! + dy * fit, lain[n + 2] = lain[up + 2]! + dz * fit;
        }
      }
    }
    if (yields) {
      const most = yields * dt * 60;
      for (let n = columns * 3; n < at.length; n += 3) {
        const x = lain[n]! - at[n]! - moved[n]!, y = lain[n + 1]! - at[n + 1]! - moved[n + 1]!, z = lain[n + 2]! - at[n + 2]! - moved[n + 2]!, far = Math.sqrt(x * x + y * y + z * z), left = far > most ? most / far - 1 : 0;
        lain[n]! += x * left, lain[n + 1]! += y * left, lain[n + 2]! += z * left;
      }
    }
    // What swings is drawn along after it, without gaining speed.
    const k = 1 - (1 - CARRIED) ** (dt * 60);
    for (let n = columns * 3; n < at.length; n++) {
      const push = lain[n]! - at[n]!, by = push * k;
      moved[n] = push - by;
      at[n]! += by, was[n]! += by;
    }
  }

  /** Notes the points at the back of this sheet, for another to lie on. */
  private offer(): number {
    const { columns } = this.cut, { lain } = this;
    let count = 0;
    for (let i = 0; i < lain.length / 3; i++) {
      const c = i % columns;
      if (c > columns * 0.27 && c < columns * 0.73) continue;
      BEHIND[count++] = lain[i * 3]!, BEHIND[count++] = lain[i * 3 + 1]!, BEHIND[count++] = lain[i * 3 + 2]!;
    }
    return count;
  }

  /** Turns the points into bones, in the space of the body part that the sheet hangs from. */
  private weave(anchor: THREE.Matrix4): void {
    const { columns } = this.cut, { seen, rest, frames, widths, gathered } = this, bones = this.threads.boneMatrices!;
    const { lain } = this, b = BACK.copy(anchor).invert().elements as unknown as number[];
    for (let n = 0; n < lain.length; n += 3) {
      const x = lain[n]!, y = lain[n + 1]!, z = lain[n + 2]!;
      seen[n] = b[0]! * x + b[4]! * y + b[8]! * z + b[12]!;
      seen[n + 1] = b[1]! * x + b[5]! * y + b[9]! * z + b[13]!;
      seen[n + 2] = b[2]! * x + b[6]! * y + b[10]! * z + b[14]!;
    }
    const left = 1 - gathered, N = NOW;
    for (let i = 0; i < widths.length; i++) {
      const n = i * 3, f = i * 9, k = i * 16;
      let wide = 1;
      if (i < columns && !this.sewn) N.set(frames.subarray(f, f + 9));
      else wide = Math.min(1.25, Math.max(0.4, this.frame(seen, i, N, 0) / widths[i]!));
      // Each way at rest is turned to where it points now. Across, it also closes up with the columns. In a sharp fold the
      // layers lie closer together too, or the outer ones would come through on the inside.
      const thick = Math.min(1, wide * wide), x = rest[n]!, y = rest[n + 1]!, z = rest[n + 2]!, top = (i % columns) * 3;
      for (let e = 0; e < 3; e++) {
        const ax = N[e]! * wide, dx = N[3 + e]!, nx = N[6 + e]! * thick;
        const p = ax * frames[f]! + dx * frames[f + 3]! + nx * frames[f + 6]!, q = ax * frames[f + 1]! + dx * frames[f + 4]! + nx * frames[f + 7]!, s = ax * frames[f + 2]! + dx * frames[f + 5]! + nx * frames[f + 8]!;
        bones[k + e] = p * left, bones[k + 4 + e] = q * left, bones[k + 8 + e] = s * left;
        bones[k + 12 + e] = (seen[n + e]! - p * x - q * y - s * z) * left + seen[top + e]! * gathered;
      }
    }
    this.threads.changed();
  }
}

/** How far apart one sheet stays from another it lies on, which is more than what is sewn onto it. */
const LAYERS = 0.06;
const ANCHORED: Hold[] = [[0, 1]];
const PUSH = new Float32Array(32 * 3), BEHIND = new Float32Array(32 * 16 * 3);
const ACROSS = new THREE.Vector3(), DOWN = new THREE.Vector3(), BACK = new THREE.Matrix4(), NOW = new Float32Array(9);
const OUT = { x: new Float32Array(32), y: new Float32Array(32), z: new Float32Array(32) };
const BREEZE = new Float32Array(32), AWAY = new Float32Array(32 * 8 * 3), LIMB = new Float32Array(8 * 9);

/** Collects points that bend with bones, and makes them into one mesh. */
export class Pattern {
  private positions: number[] = [];
  private uvs: number[] = [];
  private index: number[] = [];
  private bones: number[] = [];
  private shares: number[] = [];
  private layers: number[] = [];

  /** The front faces outwards when u runs left to right seen from outside. */
  grid(around: number, along: number, place: (u: number, v: number) => { point: THREE.Vector3; holds: Hold[]; at?: Point }): void {
    const first = this.positions.length / 3;
    for (let r = 0; r <= along; r++) {
      for (let c = 0; c <= around; c++) {
        const u = c / around, v = r / along, { point, holds, at = [u, v] } = place(u, v);
        this.add(point, holds, ...at);
        if (r === along || c === around) continue;
        const a = first + r * (around + 1) + c, b = a + around + 1;
        this.join(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }

  /** Adds one point, and returns its number. `layer` is for cloth that lies over other cloth: outer layers have higher numbers. */
  add(point: THREE.Vector3, holds: Hold[], u: number, v: number, layer = 0): number {
    this.positions.push(point.x, point.y, point.z);
    this.uvs.push(u, v);
    this.layers.push(layer);
    // A point can hang from four bones at most.
    const most = holds.sort((a, b) => b[1] - a[1]).slice(0, 4), total = most.reduce((sum, [, share]) => sum + share, 0);
    for (let k = 0; k < 4; k++) this.bones.push(most[k]?.[0] ?? 0), this.shares.push((most[k]?.[1] ?? 0) / total);
    return this.positions.length / 3 - 1;
  }

  /** Joins points into triangles, three at a time. */
  join(...points: number[]): void {
    this.index.push(...points);
  }

  mesh(material: THREE.Material, bones: THREE.Skeleton): THREE.SkinnedMesh {
    return hang(this.geometry(), material, bones);
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.bones, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.shares, 4));
    if (this.layers.some(Boolean)) geometry.setAttribute('layer', new THREE.Float32BufferAttribute(this.layers, 1));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Makes a mesh of a pattern's shape that bends with the points of a sheet. */
export function hang(geometry: THREE.BufferGeometry, material: THREE.Material, bones: THREE.Skeleton): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  // The bones are in the mesh's own space, so it can hang from a part of the body.
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(bones, new THREE.Matrix4());
  mesh.castShadow = mesh.receiveShadow = true;
  // It is only used to draw things in order, because cloth can go anywhere around the body.
  mesh.boundingSphere = geometry.boundingSphere;
  mesh.frustumCulled = false;
  return mesh;
}

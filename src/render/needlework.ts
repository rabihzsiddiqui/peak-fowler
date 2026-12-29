import * as THREE from 'three';

/*
 * Cutting and trimming cloth. Everything is laid out flat first, on a pattern whose lines run across (x) and up (y), and is
 * only then placed on whoever wears it. A piece can have any outline, and trims are raised ribbons with real edges, which
 * catch the light the way a texture can't.
 */

export type Point = readonly [x: number, y: number];
/** A place on the pattern, and how far it is raised. */
export type Raised = readonly [x: number, y: number, lift: number];
/** How many metres one step across is worth at a place on the pattern. One step up is always a metre. */
export type Span = (x: number, y: number) => number;

const { clamp, lerp } = THREE.MathUtils;

/** The value at `x` on a smooth line through the values at each of `places`, which goes on straight past both ends. */
export function through(places: ArrayLike<number>, values: ArrayLike<number>, x: number): number {
  const last = places.length - 1, steep = (i: number) => (values[i + 1]! - values[i]!) / (places[i + 1]! - places[i]!), up = places[last]! > places[0]!;
  let i = 0;
  while (i < last - 1 && x > places[i + 1]! === up) i++;
  // At each place it is as steep as the lines on both sides of it, and most like the shorter one.
  const slope = (k: number) => {
    if (k === 0 || k === last) return steep(k ? k - 1 : 0);
    const before = places[k]! - places[k - 1]!, after = places[k + 1]! - places[k]!;
    return (steep(k - 1) * after + steep(k) * before) / (before + after);
  };
  const long = places[i + 1]! - places[i]!, t = (x - places[i]!) / long;
  if (t < 0) return values[0]! + slope(0) * (x - places[0]!);
  if (t > 1) return values[last]! + slope(last) * (x - places[last]!);
  return lerp(values[i]!, values[i + 1]!, t * t * (3 - 2 * t)) + long * t * (1 - t) * ((1 - t) * slope(i) - t * slope(i + 1));
}

/** A smooth line through points, with short even steps. `span` measures its length. */
export function curve(points: readonly Point[], step: number, span: Span = () => 1): Point[] {
  if (points.length < 3) return divide(points, step, span);
  const at = (i: number) => points[clamp(i, 0, points.length - 1)]!, out: Point[] = [points[0]!];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], wide = span(...b);
    const long = (p: Point, q: Point) => Math.max(1e-6, Math.hypot((q[0] - p[0]) * wide, q[1] - p[1])) ** 0.5;
    // Knots spaced by distance keep it from overshooting where points lie close together.
    const t1 = i ? long(a, b) : long(b, c), t2 = t1 + long(b, c), t3 = t2 + (i < points.length - 2 ? long(c, d) : long(b, c));
    const first = i ? a : ([2 * b[0] - c[0], 2 * b[1] - c[1]] as const), last = i < points.length - 2 ? d : ([2 * c[0] - b[0], 2 * c[1] - b[1]] as const);
    const steps = Math.max(1, Math.ceil(Math.hypot((c[0] - b[0]) * wide, c[1] - b[1]) / step));
    for (let k = 1; k <= steps; k++) {
      const t = lerp(t1, t2, k / steps);
      const mix = (p: Point, q: Point, from: number, to: number): Point => [lerp(p[0], q[0], (t - from) / (to - from)), lerp(p[1], q[1], (t - from) / (to - from))];
      const p = mix(first, b, 0, t1), q = mix(b, c, t1, t2), r = mix(c, last, t2, t3);
      out.push(k === steps ? c : mix(mix(p, q, 0, t2), mix(q, r, t1, t3), t1, t2));
    }
  }
  return out;
}

/** A line that runs beside another at a fixed distance, on the side where `line` has its inside if it runs clockwise. */
export function inset(line: readonly Point[], by: number, span: Span = () => 1): Point[] {
  return line.map((at, i) => {
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!, wide = span(...at), x = (b[0] - a[0]) * wide, y = b[1] - a[1], long = Math.hypot(x, y) || 1;
    return [at[0] + ((y / long) * by) / wide, at[1] - (x / long) * by];
  });
}

/** Straight lines through points, with a point at least every `step`. */
export function divide(points: readonly Point[], step: number, span: Span = () => 1): Point[] {
  const out: Point[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!, [bx, by] = points[i]!, steps = Math.max(1, Math.ceil(Math.hypot((bx - ax) * span(ax, ay), by - ay) / step));
    for (let k = 1; k <= steps; k++) out.push([lerp(ax, bx, k / steps), lerp(ay, by, k / steps)]);
  }
  return out;
}

const area = (p: readonly Point[]) => p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y, 0) / 2;

/** The part of an outline on one side of a line across or up the pattern. */
function trim(outline: Point[], axis: 0 | 1, at: number, above: boolean): Point[] {
  const out: Point[] = [], inside = (p: Point) => (above ? p[axis] >= at : p[axis] <= at);
  outline.forEach((b, i) => {
    const a = outline[(i + outline.length - 1) % outline.length]!;
    if (inside(a) !== inside(b)) {
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      out.push(axis ? [lerp(a[0], b[0], t), at] : [at, lerp(a[1], b[1], t)]);
    }
    if (inside(b)) out.push(b);
  });
  return out;
}

/** Cuts a piece with any outline into small triangles, fine enough to fold. Every triangle runs clockwise on the pattern. */
export function cut(outline: Point[], cell: Point): { points: Point[]; triangles: number[] } {
  const points: Point[] = [], triangles: number[] = [], known = new Map<string, number>();
  const note = (p: Point) => {
    const key = `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)}`;
    let i = known.get(key);
    if (i === undefined) known.set(key, (i = points.push(p) - 1));
    return i;
  };
  const range = (axis: 0 | 1) => [Math.floor(Math.min(...outline.map((p) => p[axis])) / cell[axis]), Math.ceil(Math.max(...outline.map((p) => p[axis])) / cell[axis])] as const;
  const [left, right] = range(0), [bottom, top] = range(1);
  for (let c = left; c < right; c++) {
    const strip = trim(trim(outline, 0, c * cell[0], true), 0, (c + 1) * cell[0], false);
    if (strip.length < 3) continue;
    for (let r = bottom; r < top; r++) {
      const part = trim(trim(strip, 1, r * cell[1], true), 1, (r + 1) * cell[1], false).filter((p, i, all) => Math.hypot(p[0] - all[(i + 1) % all.length]![0], p[1] - all[(i + 1) % all.length]![1]) > 1e-5);
      if (part.length < 3 || Math.abs(area(part)) < 1e-8) continue;
      const ids = part.map(note), used = new Set<number>();
      for (const corners of THREE.ShapeUtils.triangulateShape(part.map(([x, y]) => new THREE.Vector2(x, y)), [])) {
        const [i, j, k] = corners.map((n) => ids[n]!) as [number, number, number];
        for (const n of corners) used.add(n);
        triangles.push(...(area(corners.map((n) => part[n]!)) < 0 ? [i, j, k] : [i, k, j]));
      }
      // Points along a straight edge are left out. A triangle with no width closes the crack that would open there as the cloth bends.
      const n = ids.length;
      for (let i = 0; i < n; i++) {
        if (used.has(i) || !used.has((i + n - 1) % n)) continue;
        let last = i;
        while (!used.has(last % n)) last++;
        for (let k = i; k < last; k++) triangles.push(ids[(i + n - 1) % n]!, ids[k]!, ids[(k + 1) % n]!);
      }
    }
  }
  return { points, triangles };
}

/** How far inside an outline a place is, and less than zero for one outside. `round` is how much further apart things are across than their numbers say. */
export function within(outline: readonly Point[], [x, y]: Point, round = 1): number {
  let least = Infinity, inside = false;
  outline.forEach(([toX, toY], i) => {
    const [fromX, fromY] = outline.at(i - 1)!, right = (fromX - x) * round, up = fromY - y, dx = (toX - fromX) * round, dy = toY - fromY;
    // Every edge that lies to the right of it, at its own height, takes it in or out.
    if (fromY > y !== toY > y && right > (dx * up) / dy) inside = !inside;
    const along = THREE.MathUtils.clamp(-(right * dx + up * dy) / (dx * dx + dy * dy || 1), 0, 1);
    least = Math.min(least, (right + dx * along) ** 2 + (up + dy * along) ** 2);
  });
  return Math.sqrt(least) * (inside ? 1 : -1);
}

export interface Ribbon {
  /** Its width, and how far the ridge along its middle stands up, in metres. */
  width: number;
  height: number;
  closed?: boolean;
  /** Its width at each point it was drawn with, as a share of `width`. Spikes and leaves run out to nothing. */
  shape?: readonly number[];
  /** Moves it sideways, to the left of where it is heading, as a share of its width. */
  aside?: number;
  /** Rounded like piping, in place of a sharp ridge. */
  round?: boolean;
  /** It lies on something that is never seen from inside, so it needs no underside. */
  lying?: boolean;
}
/** A ribbon's sides, each a row of points in pairs. They don't share points, so that every edge between them stays crisp. */
export type Strips<T> = { left: T[]; right: T[] }[];

/** How a ribbon is shaped across: so far from its middle, and so high. Its last side is the underside, for cloth seen from inside. */
const RIDGE: readonly Point[] = [[-1, -0.35], [-1, 0.45], [0, 1], [1, 0.45], [1, -0.35], [-1, -0.35]];
const ROLL: readonly Point[] = [[-1, -0.35], [-0.8, 0.65], [0, 1], [0.8, 0.65], [1, -0.35], [-1, -0.35]];
/** A turn sharper than this is a corner with a crease across it. */
const CORNER = 0.6;

/** Goes along a ribbon's joints with its outline. `place` says where a point of the outline is at a joint. */
function strips<J extends { corner: boolean }, T>(joints: J[], { closed, round, lying }: Ribbon, place: (joint: J, point: Point) => T): Strips<T> {
  const outline = round ? ROLL : RIDGE, n = joints.length, out: Strips<T> = [];
  for (let f = 0; f < outline.length - (lying ? 2 : 1); f++) {
    let strip: Strips<T>[number] | undefined;
    for (let i = 0; i <= (closed ? n : n - 1); i++) {
      const joint = joints[i % n]!, left = place(joint, outline[f]!), right = place(joint, outline[f + 1]!);
      if (strip) strip.left.push(left), strip.right.push(right);
      if (!strip || joint.corner) out.push((strip = { left: [left], right: [right] }));
    }
  }
  return out.filter(({ left }) => left.length > 1);
}
const isCorner = (straight: number) => straight < Math.cos(CORNER);

/** Lays a raised ribbon along a line on a pattern. */
export function ribbon(line: readonly Point[], look: Ribbon, span: Span = () => 1): Strips<Raised> {
  const { width, height, closed = false, shape, aside = 0 } = look, n = line.length;
  /** The way along from a point to the next, in metres. */
  const heading = (i: number): Point => {
    const a = line[(i + n) % n]!, b = line[(i + 1 + n) % n]!, x = (b[0] - a[0]) * span(...a), y = b[1] - a[1], long = Math.hypot(x, y) || 1;
    return [x / long, y / long];
  };
  const joints = line.map((at, i) => {
    const before = closed || i > 0 ? heading(i - 1) : heading(i), after = closed || i < n - 1 ? heading(i) : before;
    // Where it turns, both sides meet on the line that halves the corner.
    const mx = -(before[1] + after[1]), my = before[0] + after[0], size = Math.max(0.35, (mx * mx + my * my) / 2);
    const wide = (width / 2) * (shape ? widthAt(shape, i / (n - (closed ? 0 : 1))) : 1);
    return { at, across: [mx / size, my / size] as Point, wide, corner: isCorner(before[0] * after[0] + before[1] * after[1]) };
  });
  return strips(joints, look, ({ at, across, wide }, [side, up]): Raised => {
    const off = (side + aside * 2) * wide;
    return [at[0] + (across[0] * off) / span(...at), at[1] + across[1] * off, up * height * Math.min(1, (wide * 2) / width + 0.15)];
  });
}

/** A place on something in space, and the way out from it there. */
export interface Spot {
  at: THREE.Vector3;
  out: THREE.Vector3;
}
/** Lays a raised ribbon through places in space, for what no flat pattern fits. */
export function band<S extends Spot>(line: readonly S[], look: Ribbon): Strips<S> {
  const { width, height, closed = false, shape, aside = 0 } = look, n = line.length;
  const heading = (i: number) => line[(i + 1 + n) % n]!.at.clone().sub(line[(i + n) % n]!.at).normalize();
  const joints = line.map((spot, i) => {
    const before = closed || i > 0 ? heading(i - 1) : heading(i), after = closed || i < n - 1 ? heading(i) : before, both = before.clone().add(after);
    const wide = (width / 2) * (shape ? widthAt(shape, i / (n - (closed ? 0 : 1))) : 1);
    return { spot, across: new THREE.Vector3().crossVectors(spot.out, both).divideScalar(Math.max(0.35, both.lengthSq() / 2)), wide, corner: isCorner(before.dot(after)) };
  });
  return strips(joints, look, ({ spot, across, wide }, [side, up]) => ({
    ...spot, at: spot.at.clone().addScaledVector(across, (side + aside * 2) * wide).addScaledVector(spot.out, up * height * Math.min(1, (wide * 2) / width + 0.15)),
  }));
}

function widthAt(shape: readonly number[], t: number): number {
  const at = clamp(t, 0, 1) * (shape.length - 1), i = Math.min(shape.length - 2, Math.floor(at));
  return lerp(shape[i]!, shape[i + 1]!, at - i);
}

/** Makes ribbons into one mesh's shape. `place` puts a point of them where it goes. */
export function trims<T = Raised>(ribbons: Strips<T>, place: (at: T, out: THREE.Vector3) => void): THREE.BufferGeometry {
  const positions: number[] = [], index: number[] = [], point = new THREE.Vector3();
  for (const { left, right } of ribbons) {
    left.forEach((_, i) => {
      for (const side of [left, right]) place(side[i]!, point), positions.push(point.x, point.y, point.z);
      const a = positions.length / 3 - 2;
      if (i) index.push(a - 2, a - 1, a, a, a - 1, a + 1);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A picture with a second one of its height, drawn at the same time: light where cloth is raised, dark where a seam sinks in. */
export class Needlework {
  readonly colour: CanvasRenderingContext2D;
  readonly height: CanvasRenderingContext2D;

  constructor(readonly width: number, readonly tall: number) {
    // Only the heights are read back, to work out which way the cloth faces.
    [this.colour, this.height] = [false, true].map((willReadFrequently) => {
      const canvas = document.createElement('canvas');
      canvas.width = width, canvas.height = tall;
      return canvas.getContext('2d', { willReadFrequently })!;
    }) as [CanvasRenderingContext2D, CanvasRenderingContext2D];
    this.height.fillStyle = LEVEL;
    this.height.fillRect(0, 0, width, tall);
  }

  private stroke(c: CanvasRenderingContext2D, path: Path2D, style: string | CanvasGradient, width: number): void {
    c.strokeStyle = style, c.lineWidth = width, c.lineJoin = 'miter', c.lineCap = 'butt';
    c.stroke(path);
  }

  /** Flat piping, raised from the cloth, with a thin shadow along both sides. */
  piping(path: Path2D, color: string, width: number): void {
    const { colour, height } = this;
    this.stroke(colour, path, 'rgb(14 14 46 / 0.3)', width * 1.7);
    this.stroke(colour, path, 'rgb(20 20 52 / 0.65)', width + 2);
    this.stroke(colour, path, color, width);
    this.stroke(colour, path, 'rgb(255 255 255 / 0.16)', width * 0.45);
    this.stroke(height, path, 'rgb(96 96 96)', width + 3);
    [150, 176, 192, 200].forEach((level, i) => this.stroke(height, path, `rgb(${level} ${level} ${level})`, width * (1 - i * 0.2)));
  }

  /** The same along the inside of a shape's edge, so that its outline stays sharp at every corner. */
  hem(shape: Path2D, edge: Path2D, color: string, width: number): void {
    const { colour, height } = this, wide = width * 2;
    for (const c of [colour, height]) c.save(), c.clip(shape);
    this.stroke(colour, edge, 'rgb(14 14 46 / 0.3)', wide * 1.35);
    this.stroke(colour, edge, 'rgb(20 20 52 / 0.65)', wide + 2);
    this.stroke(colour, edge, color, wide);
    this.stroke(colour, edge, 'rgb(255 255 255 / 0.16)', wide * 0.72);
    this.stroke(colour, edge, color, wide * 0.28);
    this.stroke(height, edge, 'rgb(96 96 96)', wide + 3);
    for (const [level, share] of [[150, 1], [176, 0.9], [192, 0.8], [200, 0.7], [192, 0.3], [176, 0.2], [150, 0.1]] as const) this.stroke(height, edge, `rgb(${level} ${level} ${level})`, wide * share);
    for (const c of [colour, height]) c.restore();
  }

  /** A sewn seam: a thin sunken line. With `ends` it comes up out of the cloth at the first and sinks into it again at the second. */
  seam(path: Path2D, strength = 0.5, width = 1.5, ends?: readonly [Point, Point]): void {
    const { colour, height } = this;
    const line = (c: CanvasRenderingContext2D, tone: string, strong: number, wide: number) => {
      let style: string | CanvasGradient = `rgb(${tone} / ${strong})`;
      if (ends) {
        style = c.createLinearGradient(...ends[0], ...ends[1]);
        for (const [at, share] of [[0, 0], [0.25, 1], [0.75, 1], [1, 0]] as const) style.addColorStop(at, `rgb(${tone} / ${strong * share})`);
      }
      this.stroke(c, path, style, wide);
    };
    line(colour, '24 22 48', strength * 0.2, width * 3.4);
    line(colour, '24 22 48', strength, width);
    line(height, '112 112 112', Math.min(1, strength * 1.6), width * 2.4);
    line(height, '88 88 88', Math.min(1, strength * 1.6), width * 1.2);
  }

  /** Which way the surface faces, worked out from the height. `depth` is the whole range of heights, in dots. */
  facing(depth: number): THREE.Texture {
    const { width, tall } = this, to = this.height.getImageData(0, 0, width, tall), out = to.data, slope = depth / 255 / 2;
    const h = new Uint8Array(width * tall), flat = 0xffff8080, whole = new Uint32Array(out.buffer);
    for (let i = 0; i < h.length; i++) h[i] = out[i * 4]!;
    for (let y = 0, i = 0; y < tall; y++) {
      const up = y ? -width : 0, down = y < tall - 1 ? width : 0;
      for (let x = 0; x < width; x++, i++) {
        const dx = h[x ? i - 1 : i]! - h[x < width - 1 ? i + 1 : i]!, dy = h[i + down]! - h[i + up]!;
        if (!dx && !dy) {
          whole[i] = flat;
          continue;
        }
        const nx = dx * slope, ny = dy * slope, size = 127.5 / Math.sqrt(nx * nx + ny * ny + 1), k = i * 4;
        out[k] = 128 + nx * size, out[k + 1] = 128 + ny * size, out[k + 2] = 127.5 + size, out[k + 3] = 255;
      }
    }
    this.height.putImageData(to, 0, 0);
    return texture(this.height.canvas, THREE.NoColorSpace);
  }

  picture(): THREE.Texture {
    return texture(this.colour.canvas, THREE.SRGBColorSpace);
  }
}
const LEVEL = 'rgb(128 128 128)';

function texture(canvas: HTMLCanvasElement, space: THREE.ColorSpace): THREE.Texture {
  const made = new THREE.CanvasTexture(canvas);
  made.colorSpace = space;
  made.anisotropy = 4;
  return made;
}

import * as THREE from 'three';
import type { Theme } from '../sim/room';
import { HAZE } from './mist';
import { glowSprite, GOLD } from './palette';
import { scatter } from './scatter';
import { shownAs, SKIES } from './sky';

// The ruined castle beyond the walls, and the towers of others far behind it. All of it is built here from a handful of
// shapes and two small pictures, so it adds nothing to the download. It is cut into slices like a cake, so that only the
// part you are looking at is drawn.

const COURSE = 6; // metres covered by one picture of stone or slate
const MIST = 0.011; // thinner than the air inside the arena, so the towers stay readable
const SLICES = 8;

interface Tints {
  stone: number;
  slate: number;
  cloth: number;
  window: number;
}
const TINTS: Record<Theme, Tints> = {
  castle: { stone: 0x8488a6, slate: 0x41455f, cloth: 0x7650d6, window: 0xffb765 },
  mews: { stone: 0x8f8596, slate: 0x5e3a44, cloth: 0xc0762f, window: 0xffb765 },
};

/** Distance from the middle and height, from the foot of a shape to its top. */
type Profile = [number, number][];

/** Which slice around the middle of the arena a place is in. */
export const sliceOf = (x: number, z: number, slices: number) => Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * slices) % slices;

/** Collects faces until they become meshes. */
class Pile {
  private pos: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];

  /** Corners run anticlockwise as seen from the front. */
  face(at: THREE.Matrix4, corners: THREE.Vector3[], normals: THREE.Vector3[], uv: [number, number][], colors: THREE.Color[]): void {
    for (let i = 1; i < corners.length - 1; i++) {
      for (const k of [0, i, i + 1]) {
        const p = corners[k]!.clone().applyMatrix4(at);
        const n = normals[k % normals.length]!.clone().transformDirection(at);
        const c = colors[k % colors.length]!;
        this.pos.push(p.x, p.y, p.z);
        this.normal.push(n.x, n.y, n.z);
        this.uv.push(...uv[k]!);
        this.color.push(c.r, c.g, c.b);
      }
    }
  }

  /** One mesh for each slice around the arena, so that those out of view can be left out. */
  meshes(material: THREE.Material, slices: number): THREE.Mesh[] {
    const { pos } = this, faces: number[][] = Array.from({ length: slices }, () => []);
    for (let i = 0; i < pos.length; i += 9) {
      const x = pos[i]! + pos[i + 3]! + pos[i + 6]!, z = pos[i + 2]! + pos[i + 5]! + pos[i + 8]!;
      faces[sliceOf(x, z, slices)]!.push(i / 9);
    }
    return faces.filter((slice) => slice.length).map((slice) => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, from, size] of [['position', pos, 3], ['normal', this.normal, 3], ['uv', this.uv, 2], ['color', this.color, 3]] as const) {
        const values = new Float32Array(slice.length * size * 3);
        slice.forEach((face, k) => {
          for (let j = 0; j < size * 3; j++) values[k * size * 3 + j] = from[face * size * 3 + j]!;
        });
        geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
      }
      return new THREE.Mesh(geometry, material);
    });
  }
}

interface Turning {
  sides?: number;
  /** A square or eight-sided shape has flat sides; a round one is shaded as a curve. */
  round?: boolean;
  phase?: number;
  /** How far each side has fallen away, for everything above `above`. */
  broken?: { above: number; drop: number[] };
}

class Mason {
  readonly stone = new Pile();
  readonly slate = new Pile();
  readonly light = new Pile();
  readonly glow = new Pile();
  readonly random = scatter(58);
  private at = new THREE.Matrix4();
  private worn = 1;
  private readonly tints: Record<keyof Tints | 'gold' | 'dark', THREE.Color>;

  /** `fine` adds the small details, which more than double the number of faces. `lamps` is how bright the windows are. */
  constructor(tints: Tints, private readonly fine: boolean, private readonly lamps = 1) {
    const color = (hex: number) => new THREE.Color(hex);
    this.tints = { stone: color(tints.stone), slate: color(tints.slate), cloth: color(tints.cloth), window: color(tints.window), gold: color(GOLD), dark: color(0x0b0c18) };
  }

  /** Runs `build` with everything in it standing at a place and turned to face a way. */
  stand(x: number, y: number, z: number, turn: number, build: () => void): void {
    const before = this.at;
    this.at = before.clone().multiply(new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z));
    build();
    this.at = before;
  }

  private tint(of: keyof Mason['tints'], shade: number): THREE.Color {
    return this.tints[of].clone().multiplyScalar(shade * (of === 'stone' ? this.worn : 1));
  }

  /** A shape as if turned on a lathe. */
  turned(profile: Profile, { sides = this.fine ? 18 : 10, round = true, phase = 0, broken }: Turning = {}, of: keyof Mason['tints'] = 'stone', shades?: number[]): void {
    const pile = of === 'slate' ? this.slate : this.stone;
    const widest = Math.max(...profile.map(([r]) => r));
    const around = Math.max(1, Math.round((2 * Math.PI * widest) / COURSE));
    const angle = (j: number) => phase + (j / sides) * Math.PI * 2;
    const point = (r: number, y: number, j: number) => {
      const fallen = broken && y > broken.above ? broken.drop[j % sides]! : 0;
      return new THREE.Vector3(Math.cos(angle(j)) * r, y - fallen, Math.sin(angle(j)) * r);
    };
    let length = 0;
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0] = profile[i]!, [r1, y1] = profile[i + 1]!;
      const run = Math.hypot(r1 - r0, y1 - y0);
      const out = (y1 - y0) / run, up = -(r1 - r0) / run;
      const low = this.tint(of, shades?.[i] ?? 1), high = this.tint(of, shades?.[i + 1] ?? 1);
      for (let j = 0; j < sides; j++) {
        const facing = (k: number) => new THREE.Vector3(Math.cos(angle(k)) * out, up, Math.sin(angle(k)) * out);
        const [left, right] = round ? [facing(j + 1), facing(j)] : [facing(j + 0.5), facing(j + 0.5)];
        const u0 = (j / sides) * around, u1 = ((j + 1) / sides) * around, v0 = length / COURSE, v1 = (length + run) / COURSE;
        pile.face(this.at, [point(r0, y0, j + 1), point(r0, y0, j), point(r1, y1, j), point(r1, y1, j + 1)], [left, right, right, left], [[u1, v0], [u0, v0], [u0, v1], [u1, v1]], [low, low, high, high]);
      }
      length += run;
    }
  }

  /** A block standing on `y`, centred on `x` and `z`. */
  block(x: number, y: number, z: number, w: number, h: number, d: number, of: keyof Mason['tints'] = 'stone', low = 1, high = 1): void {
    const start = this.random();
    const sides: [THREE.Vector3, THREE.Vector3, number, number][] = [
      [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), w, d],
      [new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), w, d],
      [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), d, w],
      [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), d, w],
    ];
    const dark = this.tint(of, low), pale = this.tint(of, high);
    for (const [out, right, width, depth] of sides) {
      const at = (across: number, height: number) => new THREE.Vector3(x, y + height, z).addScaledVector(out, depth / 2).addScaledVector(right, across * width);
      const u = width / COURSE, v0 = y / COURSE, v1 = (y + h) / COURSE;
      this.stone.face(this.at, [at(-0.5, 0), at(0.5, 0), at(0.5, h), at(-0.5, h)], [out], [[start, v0], [start + u, v0], [start + u, v1], [start, v1]], [dark, dark, pale, pale]);
    }
    for (const [height, up, color] of [[h, 1, pale], [0, -1, this.tint(of, low * 0.5)]] as const) {
      const corner = (sx: number, sz: number) => new THREE.Vector3(x + (sx * w) / 2, y + height, z + (sz * up * d) / 2);
      this.stone.face(this.at, [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)], [new THREE.Vector3(0, up, 0)], [[0, 0], [w / COURSE, 0], [w / COURSE, d / COURSE], [0, d / COURSE]], [color]);
    }
  }

  /** A pointed window looking towards +z, on a wall whose face is at `z`. */
  window(x: number, y: number, z: number, w: number, h: number, lit: boolean): void {
    const front = new THREE.Vector3(0, 0, 1);
    const shape = (half: number, foot: number, shoulder: number, tip: number, deep: number) =>
      [[-half, foot], [half, foot], [half, shoulder], [half * 0.62, (shoulder + tip) / 2 + (tip - shoulder) * 0.14], [0, tip], [-half * 0.62, (shoulder + tip) / 2 + (tip - shoulder) * 0.14], [-half, shoulder]].map(
        ([a, b]) => new THREE.Vector3(x + a!, y + b!, z + deep),
      );
    const flat = (n: number) => Array.from({ length: n }, () => [0.5, 0.5] as [number, number]);
    const edge = 0.22;
    // The surround stands proud of the wall, with a sill below it.
    this.stone.face(this.at, shape(w / 2 + edge, -edge, h * 0.62, h + edge * 1.5, 0.1), [front], flat(7), [this.tint('stone', 1.35)]);
    this.block(x, y - edge - 0.2, z + 0.1, w + edge * 3, 0.24, 0.4, 'stone', 1, 1.4);
    if (!lit) {
      this.stone.face(this.at, shape(w / 2, 0, h * 0.62, h, 0.13), [front], flat(7), [this.tint('dark', 1)]);
      return;
    }
    // Brightest at the foot, where the fire is.
    const bright = (0.6 + this.random() * 0.4) * this.lamps, foot = this.tint('window', bright), head = this.tint('window', bright * 0.55);
    this.light.face(this.at, shape(w / 2, 0, h * 0.62, h, 0.13), [front], flat(7), [foot, foot, head, head, head, head, head]);
    this.stone.face(this.at, [[-0.05, 0], [0.05, 0], [0.05, h * 0.94], [-0.05, h * 0.94]].map(([a, b]) => new THREE.Vector3(x + a!, y + b!, z + 0.16)), [front], flat(4), [this.tint('dark', 1)]);
    const r = Math.min(3, h * 1.5), middle = y + h * 0.45;
    this.glow.face(this.at, [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => new THREE.Vector3(x + a!, middle + b!, z + 0.5)), [front], [[0, 0], [1, 0], [1, 1], [0, 1]], [this.tint('window', bright * (h > 4 ? 0.13 : 0.26))]);
  }

  /** The same, on a round wall. */
  windowAround(turn: number, radius: number, y: number, w: number, h: number, lit: boolean): void {
    this.stand(0, 0, 0, turn, () => this.window(0, y, radius, w, h, lit));
  }

  /** Teeth along the top of a straight wall, from -length/2 to length/2, with a few missing. */
  teeth(length: number, y: number, z: number, thick = 0.55): void {
    const count = Math.max(2, Math.round(length / 1.9)), step = length / count;
    for (let i = 0; i < count; i++) {
      if (this.random() < 0.08) continue;
      const h = 1 + this.random() * 0.12, x = (i + 0.5) * step - length / 2;
      this.block(x, y, z, step * 0.56, h, thick, 'stone', 1, 1.25);
      if (this.fine) this.block(x, y + h, z, step * 0.66, 0.14, thick + 0.16, 'stone', 1.2, 1.35);
    }
  }

  /** A slate roof that flares at the eaves, with a gilded finial. */
  roof(radius: number, y: number, height: number, how: Turning, flag = false): void {
    const curve: Profile = [];
    for (let i = 0; i <= 7; i++) {
      const up = i / 7;
      curve.push([radius * (Math.pow(1 - up, 1.32) * 0.98 + 0.02), y + height * up]);
    }
    this.turned([[radius * 0.8, y + 0.05], [radius, y - 0.12], [radius, y]], how, 'dark', [1, 1, 3]);
    this.turned(curve, how, 'slate', [0.8, 0.9, 1, 1, 1.05, 1.1, 1.15, 1.2]);
    const tip = y + height;
    this.turned([[0.1, tip - 0.4], [0.16, tip], [0.34, tip + 0.28], [0.1, tip + 0.56], [0.07, tip + 1.7], [0, tip + 2.3]], { sides: 6 }, 'gold');
    if (!flag) return;
    const n = new THREE.Vector3(0, 0, 1), long = 4.6, top = tip + 2;
    const cloth = [[0, 0], [0, -1.7], [long * 0.5, -1.15], [long, -1.3], [long * 0.5, -0.2]].map(([x, h]) => new THREE.Vector3(x!, top + h!, 0));
    const uv = cloth.map(() => [0.5, 0.5] as [number, number]);
    this.stone.face(this.at, cloth, [n], uv, [this.tint('cloth', 1.5)]);
    this.stone.face(this.at, cloth.slice().reverse(), [n.clone().negate()], uv, [this.tint('cloth', 1.2)]);
  }

  /** A gallery that juts out on stone brackets. */
  private gallery(radius: number, y: number): void {
    const outer = radius + 0.85;
    const brackets = this.fine ? Math.round((2 * Math.PI * outer) / 1.25) : 0;
    for (let i = 0; i < brackets; i++) {
      this.stand(0, 0, 0, (i / brackets) * Math.PI * 2, () => {
        this.block(0, y - 1.05, radius + 0.3, 0.42, 1.05, 0.95, 'stone', 0.7, 1);
        this.block(0, y - 1.75, radius + 0.1, 0.42, 0.7, 0.55, 'stone', 0.6, 0.8);
      });
    }
    this.turned([[radius, y - 0.05], [outer, y], [outer, y + 0.3], [outer - 0.08, y + 0.35], [outer - 0.08, y + 1.5], [outer - 0.6, y + 1.5], [outer - 0.6, y + 0.4], [0, y + 0.4]], {}, 'stone', [0.25, 0.7, 1.3, 1, 1.15, 1.2, 0.7, 0.6]);
    const teeth = Math.round((2 * Math.PI * outer) / 1.75);
    for (let i = 0; i < teeth; i++) {
      if (this.random() < 0.06) continue;
      this.stand(0, 0, 0, ((i + 0.5) / teeth) * Math.PI * 2, () => {
        this.block(0, y + 1.5, outer - 0.34, 0.95, 0.95, 0.52, 'stone', 1, 1.25);
        if (this.fine) this.block(0, y + 2.45, outer - 0.34, 1.1, 0.14, 0.7, 'stone', 1.2, 1.35);
      });
    }
  }

  private shaft(radius: number, height: number): void {
    const ring = (y: number): Profile => [[radius, y], [radius + 0.22, y + 0.16], [radius + 0.22, y + 0.5], [radius, y + 0.62]];
    this.turned(
      [[radius * 1.4, 0], [radius * 1.12, height * 0.2], [radius, height * 0.3], ...ring(height * 0.52), ...ring(height * 0.76), [radius, height]],
      {},
      'stone',
      [0.5, 0.75, 0.85, 0.92, 0.7, 1.35, 1.35, 0.95, 0.8, 1.35, 1.35, 0.95, 0.7],
    );
  }

  /** Windows here and there up a round wall, some of them lit. They face the arena, where someone can see them. */
  private windows(radius: number, from: number, to: number, facing: number, lit: number): void {
    for (let y = from; y < to; y += 5.2) {
      for (const side of [-0.75, 0, 0.75]) {
        if (this.random() < 0.42) continue;
        const slit = this.random() < 0.35;
        this.windowAround(facing + side + (this.random() - 0.5) * 0.3, radius - 0.04, y + this.random(), slit ? 0.35 : 0.85, slit ? 1.9 : 2, !slit && this.random() < lit);
      }
    }
  }

  /** A round tower with a gallery and a steep roof. `turrets` hang from its sides. */
  roundTower(radius: number, height: number, roof: number, { turrets = 0, lit = 0.4, flag = false } = {}): void {
    this.worn = 0.9 + this.random() * 0.2;
    this.shaft(radius, height);
    this.gallery(radius, height);
    this.windows(radius, height * 0.36, height - 4.5, 0, lit);
    const drum = radius * 0.84, eaves = height + 3.9;
    this.turned([[drum, height + 0.3], [drum, eaves]], {}, 'stone', [0.6, 0.85]);
    for (const side of [-0.95, -0.3, 0.35, 1]) this.windowAround(side, drum - 0.03, height + 1.55, 0.7, 1.6, this.random() < lit);
    this.roof(drum + 0.75, eaves, roof, {}, flag);
    for (let i = 0; i < turrets; i++) {
      const side = (i % 2 ? -1 : 1) * (1.15 + this.random() * 0.5), y = height * (0.66 + this.random() * 0.1) - i * 1.5;
      this.stand(Math.sin(side) * (radius + 0.5), y, Math.cos(side) * (radius + 0.5), side, () => this.turret(radius * 0.36, height * 0.2, roof * 0.55, lit));
    }
  }

  /** A small turret that grows out of a wall. Its foot is at 0 and tapers away below. */
  turret(radius: number, height: number, roof: number, lit: number): void {
    this.turned([[0.05, -radius * 2.6], [radius * 0.45, -radius * 1.7], [radius * 0.5, -radius * 1.5], [radius * 0.85, -radius * 0.7], [radius * 0.9, -radius * 0.5], [radius * 1.12, 0], [radius * 1.12, 0.3], [radius, 0.4], [radius, height]], { sides: this.fine ? 12 : 8 }, 'stone', [0.4, 0.5, 0.75, 0.6, 0.85, 0.8, 1.3, 1, 0.9]);
    this.windowAround((this.random() - 0.5) * 0.8, radius - 0.04, height * 0.45, 0.5, 1.4, this.random() < lit);
    this.turned([[radius, height - 0.5], [radius + 0.25, height - 0.2], [radius + 0.25, height]], { sides: this.fine ? 12 : 8 }, 'stone', [0.7, 1.2, 1.3]);
    this.roof(radius + 0.45, height, roof, { sides: this.fine ? 12 : 8 });
  }

  /** A round tower whose top has fallen in. */
  ruinedTower(radius: number, height: number): void {
    this.worn = 0.85 + this.random() * 0.15;
    const sides = 20, tall = height * 0.76;
    // One side has fallen much further than the other, and the edge between is ragged.
    const drop = Array.from({ length: sides }, (_, j) => (0.5 - 0.5 * Math.cos((j / sides) * Math.PI * 2 + 0.6)) * height * 0.32 + this.random() * 2.6);
    this.shaft(radius, tall * 0.8);
    this.turned([[radius, tall * 0.8], [radius, tall * 0.82], [radius, height], [radius - 0.9, height], [radius - 0.9, tall * 0.8]], { sides, broken: { above: tall * 0.9, drop: drop.map((d) => Math.min(d, height - tall * 0.92)) } }, 'stone', [0.9, 0.9, 1.1, 1, 0.25]);
    this.windows(radius, height * 0.3, tall * 0.72, 0, 0.12);
  }

  /** A square tower with buttressed corners. Its roof is a steep pyramid, or it ends in battlements. */
  squareTower(w: number, height: number, roof: number, { lit = 0.4, corners = 0, flag = false } = {}): void {
    this.worn = 0.9 + this.random() * 0.18;
    this.block(0, 0, 0, w, height, w, 'stone', 0.55, 1);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.block((sx * w) / 2, 0, (sz * w) / 2, 1.7, height * 0.6, 1.7, 'stone', 0.55, 1.05);
        this.block((sx * w) / 2, height * 0.6, (sz * w) / 2, 1.2, height * 0.4 - 2, 1.2, 'stone', 0.95, 1.05);
      }
    }
    for (const y of [height * 0.42, height * 0.7]) this.block(0, y, 0, w + 0.5, 0.45, w + 0.5, 'stone', 1.2, 1.4);
    const wide = w + 1.7;
    for (let side = 0; side < 4; side++) {
      this.stand(0, 0, 0, (side * Math.PI) / 2, () => {
        const brackets = this.fine ? Math.round(w / 1.25) : 0;
        for (let i = 0; i < brackets; i++) this.block(((i + 0.5) / brackets - 0.5) * w, height - 1.3, w / 2 + 0.35, 0.45, 1.3, 0.8, 'stone', 0.6, 1);
        this.teeth(wide, height + 1.4, wide / 2 - 0.3);
        if (side === 2) return; // looks away from the arena
        const across = Math.max(2, Math.round(w / 3));
        for (let y = height * 0.46; y < height - 3.6; y += 5) {
          for (let i = 0; i < across; i++) {
            if (this.random() < 0.3) continue;
            this.window(((i + 0.5) / across - 0.5) * (w - 1.6), y, w / 2, 0.95, 2.4, this.random() < lit);
          }
        }
      });
    }
    this.block(0, height, 0, wide, 1.4, wide, 'stone', 0.9, 1.15);
    const reach = wide / 2 - 0.2;
    if (corners) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.stand(sx * reach, height - 1, sz * reach, sx > 0 ? 0.5 : -0.5, () => this.turret(corners, 5.4, corners * 4.6, lit));
    }
    if (!roof) return;
    const how: Turning = { sides: 4, round: false, phase: Math.PI / 4 };
    this.block(0, height + 1.4, 0, w - 1.2, 2.2, w - 1.2, 'stone', 0.55, 0.85);
    this.roof((w / 2) * Math.SQRT2 * 1.02, height + 3.6, roof, how, flag);
  }

  /** A long hall under a steep roof, with tall windows that face the arena. */
  hall(long: number, deep: number, height: number, roof: number): void {
    this.worn = 1;
    this.block(0, 0, 0, long, height, deep, 'stone', 0.55, 1.05);
    this.block(0, height - 0.7, 0, long + 0.6, 0.7, deep + 0.6, 'stone', 1, 1.35);
    const bays = Math.round(long / 3.4);
    for (let i = 0; i <= bays; i++) {
      const x = (i / bays - 0.5) * long;
      this.block(x, 0, deep / 2 + 0.6, 0.8, height * 0.86, 1.2, 'stone', 0.55, 1.2);
      this.turned([[0.62, height * 0.86], [0.05, height * 0.86 + 2.6]], { sides: 4, round: false, phase: Math.PI / 4 }, 'stone', [1.1, 1.4]);
      if (i < bays) this.window(x + long / bays / 2, height * 0.52, deep / 2, 1.4, height * 0.34, this.random() < 0.75);
    }
    const half = deep / 2 + 0.7, end = long / 2 + 0.4, up = new THREE.Vector3(0, half, roof).normalize();
    const top = height + roof, low = this.tint('slate', 0.85), high = this.tint('slate', 1.2);
    for (const s of [1, -1]) {
      const n = new THREE.Vector3(0, up.y, up.z * s), slope = Math.hypot(half, roof) / COURSE;
      this.slate.face(this.at, [new THREE.Vector3(-end * s, height, half * s), new THREE.Vector3(end * s, height, half * s), new THREE.Vector3(end * s, top, 0), new THREE.Vector3(-end * s, top, 0)], [n], [[0, 0], [long / COURSE, 0], [long / COURSE, slope], [0, slope]], [low, low, high, high]);
      const x = (long / 2) * s, wall = this.tint('stone', 1);
      this.stone.face(this.at, [new THREE.Vector3(x, height, (deep / 2) * s), new THREE.Vector3(x, height, (-deep / 2) * s), new THREE.Vector3(x, top - 0.6, 0)], [new THREE.Vector3(s, 0, 0)], [[0, 0], [deep / COURSE, 0], [deep / COURSE / 2, roof / COURSE]], [wall]);
    }
    for (let i = 0; i <= 6; i++) this.stand((i / 6 - 0.5) * (long - 1), top, 0, 0, () => this.turned([[0.14, -0.1], [0.24, 0.35], [0, 1.1]], { sides: 4 }, 'gold'));
  }

  /** A battlemented wall between two places. With `arches` it is a bridge on tall piers instead. */
  wall(from: THREE.Vector2, to: THREE.Vector2, height: number, arches = 0): void {
    this.worn = 0.92;
    const long = from.distanceTo(to), middle = from.clone().add(to).multiplyScalar(0.5), thick = 2.6;
    let turn = Math.atan2(-(to.y - from.y), to.x - from.x);
    // Its front, +z, has to look at the arena.
    if (Math.sin(turn) * -middle.x + Math.cos(turn) * -middle.y < 0) turn += Math.PI;
    this.stand(middle.x, 0, middle.y, turn, () => {
      if (!arches) this.block(0, 0, 0, long, height, thick, 'stone', 0.55, 1);
      const gap = long / Math.max(1, arches), pier = 1.8, reach = (gap - pier) / 2, STEPS = 7;
      for (let i = 0; i < arches; i++) {
        const x = (i + 0.5) * gap - long / 2;
        if (i) this.block(x - gap / 2, 0, 0, pier, height, thick + 0.4, 'stone', 0.5, 1);
        const rise = (k: number) => height - 1.2 - reach * 1.5 * (1 - Math.sqrt(Math.max(0, 1 - Math.abs(k) ** 1.6)));
        for (let k = 0; k < STEPS * 2; k++) {
          const a = k / STEPS - 1, b = (k + 1) / STEPS - 1, x0 = x + a * reach, x1 = x + b * reach;
          for (const s of [1, -1]) {
            const [l, r, yl, yr] = s > 0 ? [x0, x1, rise(a), rise(b)] : [x1, x0, rise(b), rise(a)], z = (s * thick) / 2;
            this.stone.face(this.at, [new THREE.Vector3(l, yl, z), new THREE.Vector3(r, yr, z), new THREE.Vector3(r, height, z), new THREE.Vector3(l, height, z)], [new THREE.Vector3(0, 0, s)], [[l / COURSE, yl / COURSE], [r / COURSE, yr / COURSE], [r / COURSE, height / COURSE], [l / COURSE, height / COURSE]], [this.tint('stone', 0.8), this.tint('stone', 0.8), this.tint('stone', 1), this.tint('stone', 1)]);
          }
          this.stone.face(this.at, [new THREE.Vector3(x0, rise(a), -thick / 2), new THREE.Vector3(x1, rise(b), -thick / 2), new THREE.Vector3(x1, rise(b), thick / 2), new THREE.Vector3(x0, rise(a), thick / 2)], [new THREE.Vector3(0, -1, 0)], [[0, 0], [0.1, 0], [0.1, 0.4], [0, 0.4]], [this.tint('stone', 0.35)]);
        }
      }
      this.block(0, height, 0, long, 0.4, thick + 0.7, 'stone', 1.1, 1.35);
      this.block(0, height + 0.4, thick / 2 + 0.05, long, 0.7, 0.5);
      this.block(0, height + 0.4, -thick / 2 - 0.05, long, 0.7, 0.5);
      this.teeth(long, height + 1.1, thick / 2 + 0.05);
    });
  }
}

/** Courses of stone, drawn pale so that the tint of each part shows. */
function drawStone(c: CanvasRenderingContext2D, size: number): void {
  const random = scatter(19), rows = 8, high = size / rows;
  c.fillStyle = '#5d5d63';
  c.fillRect(0, 0, size, size);
  for (let row = 0; row < rows; row++) {
    const wide = size / 4, shift = (row % 2) * wide * 0.5;
    for (let i = -1; i < 4; i++) {
      const light = 74 + random() * 24, x = i * wide + shift;
      // The last stone of a shifted row carries on at the other side, so the picture repeats without a seam.
      for (const start of i === -1 ? [x, x + size] : i === 3 && row % 2 ? [] : [x]) {
        c.fillStyle = `hsl(235 7% ${light}%)`;
        c.fillRect(start + 1.5, row * high + 1.5, wide - 3, high - 3);
        c.fillStyle = 'rgb(255 255 255 / 0.25)';
        c.fillRect(start + 1.5, row * high + 1.5, wide - 3, 2);
      }
    }
  }
  for (let i = 0; i < 60; i++) {
    const x = random() * size, y = random() * size, r = 6 + random() * 26;
    const stain = c.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, random() < 0.7 ? 'rgb(20 22 40 / 0.22)' : 'rgb(255 255 255 / 0.12)');
    stain.addColorStop(1, 'rgb(20 22 40 / 0)');
    c.fillStyle = stain;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Overlapping slates with rounded ends. */
function drawSlate(c: CanvasRenderingContext2D, size: number): void {
  const random = scatter(43), rows = 12, high = size / rows, wide = size / 12;
  c.fillStyle = '#4c4c55';
  c.fillRect(0, 0, size, size);
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i <= 12; i++) {
      c.fillStyle = `hsl(235 6% ${66 + ((i % 12) * 37 + row * 53) % 30 + random() * 3}%)`;
      c.beginPath();
      c.roundRect((i - (row % 2) * 0.5) * wide + 0.8, row * high, wide - 1.6, high - 2, [0, 0, wide * 0.42, wide * 0.42]);
      c.fill();
    }
  }
}

function picture(draw: (c: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  draw(canvas.getContext('2d')!, 256);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

/** Seen through fog that is a little thinner out here, with moonlight along the rim of everything round. */
function hazy<T extends THREE.Material>(material: T, bank: THREE.Color): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.bankColor = { value: bank };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float graze = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
        graze *= smoothstep(0.0004, 0.004, length(fwidth(normal))); // a flat side would light up all at once
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.5, 0.62, 1.15) * graze * graze * graze;`,
      )
      .replace('#include <common>', '#include <common>\nuniform vec3 bankColor;')
      .replace('#include <fog_fragment>', `${THREE.ShaderChunk.fog_fragment.replaceAll(HAZE, MIST.toFixed(4))}
        // They stand in a sea of fog. The further off, the higher it climbs.
        float high = cameraPosition.y + vSight.y, off = smoothstep(30.0, 125.0, sight);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, bankColor, max(0.72 * off, (0.35 + 0.6 * off) * (1.0 - smoothstep(2.0, 24.0 + 30.0 * off, high))));`);
  };
  material.customProgramCacheKey = () => 'hazy';
  return material;
}

/** Bearing, distance beyond the arena and height. */
const FAR: [number, number, number][] = [
  [30, 72, 37], [58, 92, 44], [83, 74, 33], [107, 96, 45], [134, 78, 36], [160, 100, 50],
  [185, 104, 52], [210, 80, 37], [234, 90, 42], [259, 98, 46], [285, 78, 36], [306, 92, 43], [3, 98, 48], [343, 84, 40],
];

/** The castle that stands around the arena. `edge` is how far the arena reaches from its middle. */
export function skyline(edge: number, theme: Theme, fine: boolean): THREE.Object3D[] {
  const mason = new Mason(TINTS[theme], fine);
  /** A place by its bearing in degrees, 0 being -z and 90 being +x, and its distance beyond the arena. */
  const place = (bearing: number, beyond: number) => {
    const a = THREE.MathUtils.degToRad(bearing);
    return new THREE.Vector2(Math.sin(a), -Math.cos(a)).multiplyScalar(edge + beyond);
  };
  const build = (bearing: number, beyond: number, make: () => void) => {
    const { x, y } = place(bearing, beyond);
    mason.stand(x, 0, y, Math.atan2(-x, -y), make);
  };

  // The great keep stands to the left of the moon, with the towers of its yard around it.
  build(-6, 34, () => mason.squareTower(13, 31, 15, { corners: 1.7, flag: true, lit: 0.55 }));
  build(-27, 27, () => mason.roundTower(3.6, 28, 14, { turrets: 1 }));
  build(13, 25, () => mason.roundTower(2.9, 23, 11, { flag: true }));
  build(47, 27, () => mason.ruinedTower(4.2, 27));
  build(70, 28, () => mason.roundTower(4, 31, 16, { turrets: 2, flag: true }));
  build(95, 33, () => mason.squareTower(8, 27, 0, { lit: 0.5 }));
  build(119, 26, () => mason.roundTower(3, 25, 12, { turrets: 1 }));
  // A great hall between two towers, seen when the moon is behind you.
  build(148, 28, () => mason.roundTower(3.4, 30, 15, { turrets: 1 }));
  build(173, 33, () => mason.hall(25, 11, 27, 11));
  build(197, 28, () => mason.roundTower(4.4, 34, 18, { turrets: 2, flag: true }));
  build(222, 29, () => mason.ruinedTower(3.8, 25));
  build(246, 27, () => mason.squareTower(7, 29, 14, { corners: 1.1 }));
  build(272, 32, () => mason.roundTower(4.2, 33, 17, { turrets: 2 }));
  build(297, 26, () => mason.roundTower(2.8, 24, 12, { flag: true }));
  build(316, 31, () => mason.squareTower(8.5, 25, 0, { corners: 1.4, lit: 0.5 }));

  const walls: [number, number, number, number, number, number?][] = [
    [-27, 27, -6, 34, 19], [-6, 34, 13, 25, 18], [13, 25, 47, 27, 15], [47, 27, 70, 28, 16], [70, 28, 95, 33, 24, 3], [95, 33, 119, 26, 17],
    [119, 26, 148, 28, 21, 4], [148, 28, 197, 28, 15], [197, 28, 222, 29, 18], [222, 29, 246, 27, 17], [246, 27, 272, 32, 25, 3], [272, 32, 297, 26, 18],
    [297, 26, 316, 31, 17], [316, 31, 333, 27, 21, 2],
  ];
  for (const [a, far, b, off, height, arches] of walls) mason.wall(place(a, far), place(b, off), height, arches);

  // Other castles, far enough away to be little more than their outlines and a few lights. They stand where there is a gap
  // between the towers close by, low enough that they never loom.
  const far = new Mason(TINTS[theme], false, 0.55);
  FAR.forEach(([bearing, beyond, height], i) => {
    const { x, y } = place(bearing, beyond), side = i % 2 ? 1 : -1;
    far.stand(x, 0, y, Math.atan2(-x, -y), () => {
      if (i % 3 === 1) far.squareTower(9, height, height * 0.34, { lit: 0.5, corners: 1.5 });
      else far.roundTower(4.6, height, height * 0.46, { turrets: 1, lit: 0.5 });
      far.stand(side * 11, 0, 3, 0, () => far.roundTower(3, height * 0.78, height * 0.36, { lit: 0.5 }));
      far.stand(side * -9.5, 0, -3, 0, () => far.roundTower(2.6, height * 0.66, height * 0.33, { lit: 0.6 }));
      far.block(side * 1, 0, 0, 22, height * 0.5, 4);
    });
  });

  const bank = shownAs(SKIES[theme].bank.low);
  const stone = hazy(new THREE.MeshLambertMaterial({ map: picture(drawStone), vertexColors: true }), bank);
  const slate = hazy(new THREE.MeshLambertMaterial({ map: picture(drawSlate), vertexColors: true }), bank);
  const light = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const glow = new THREE.MeshBasicMaterial({
    map: glowSprite(0xffffff, 1).material.map, vertexColors: true, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  return [
    ...[mason, far].flatMap(({ stone: walls, slate: roofs }) => [...walls.meshes(stone, SLICES), ...roofs.meshes(slate, SLICES)]),
    ...[mason, far].flatMap(({ light: panes, glow: halos }) => [...panes.meshes(light, 1), ...halos.meshes(glow, 1)]),
  ];
}

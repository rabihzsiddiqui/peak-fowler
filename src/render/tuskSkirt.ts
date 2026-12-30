import * as THREE from 'three';
import { reshade } from './shape';
import { shaded, surface } from './palette';
import { dyedLeather, POINTED, STRIPS } from './tuskGear';

/*
 * The strips of leather that hang all the way round Tusk's belt, a broad one in front and behind and seven on each side. Each
 * keeps its length and its width: it trails behind him, stirs in the air and lies over his thighs. All of them are one shape,
 * so they are drawn in one go.
 */

const { clamp, lerp } = THREE.MathUtils;

/** Rows of three points down to where a strip starts to narrow, and one more at its very end. */
const ROWS = 8, POINTS = ROWS * 3 + 1;
/** How wide a strip is, how high above the ground it ends, and how dark its leather is. Those on each side are in order from the front. */
type Cut = [wide: number, end: number, tone: number];
const FRONT: Cut = [0.144, 0.396, 1], BACK: Cut = [0.13, 0.43, 0.9];
const SIDE: Cut[] = [[0.064, 0.56, 0.92], [0.064, 0.594, 1], [0.062, 0.582, 0.7], [0.062, 0.6, 1], [0.062, 0.58, 0.74], [0.064, 0.603, 1], [0.064, 0.558, 0.62]];
/** How much further apart they are at their ends than at the belt, to the sides and from front to back. */
const FAN = [0.25, 0.12] as const;

/** One of his thighs, as a rounded cone with a radius at each end, and how far it is turned. */
export interface Thigh {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radius: [number, number];
  turn: THREE.Quaternion;
}

interface Strip {
  /** The middle of its top edge, the way across it, and the way out from his body. */
  top: THREE.Vector3;
  across: THREE.Vector3;
  out: THREE.Vector3;
  wide: number;
  long: number;
  /** How far out each of its rows hangs at rest, and where its end is swung to. */
  stands: number[];
  fan: THREE.Vector3;
  /** How far it stays from the thighs under it. */
  clear: number;
  phase: number;
}

const HANGS = new THREE.Vector3(), ABOVE = new THREE.Vector3(), STEP = new THREE.Vector3(), EDGE = new THREE.Vector3(), ALONG = new THREE.Vector3(), OFF = new THREE.Vector3(), WAYS = [new THREE.Vector3(), new THREE.Vector3()];

export class StripSkirt {
  readonly mesh: THREE.Mesh;
  private strips: Strip[] = [];
  /** How far down each row is, as a share of a strip's length: for the narrow ones and the broad ones. */
  private down: [number[], number[]];
  private middles = Array.from({ length: ROWS + 1 }, () => new THREE.Vector3());
  /** How far the strips are drawn up under the belt, from 0 to 1, where they are gone. */
  gathered = 0;

  /**
   * `belt` is the lower edge of his belt, from the front once round him past his right. After each of its places comes how much
   * further out his seat and thighs reach under it, at every 5 cm down.
   */
  constructor(dye: number, belt: number[][]) {
    this.down = [POINTED.narrow, POINTED.broad].map((end) => Array.from({ length: ROWS + 1 }, (_, r) => (r < ROWS ? (r / (ROWS - 1)) * (1 - end) : 1))) as [number[], number[]];
    // Strips are spread evenly along the belt.
    const edge = belt.map(([x, y, z]) => new THREE.Vector3(x, y, z)), far = [0];
    edge.forEach((p, i) => far.push(far[i]! + p.distanceTo(edge[(i + 1) % edge.length]!)));
    const round = far[edge.length]!;
    const on = (long: number): [number, number, number] => {
      const l = THREE.MathUtils.euclideanModulo(long, round), i = Math.max(0, far.findIndex((x) => x > l) - 1);
      return [i, (i + 1) % edge.length, (l - far[i]!) / (far[i + 1]! - far[i]!)];
    };
    const at = (long: number) => { const [i, j, t] = on(long); return new THREE.Vector3().lerpVectors(edge[i]!, edge[j]!, t); };
    const tones: number[] = [];
    const hang = (from: number, [wide, end, tone]: Cut, lift: number) => {
      const top = at(from), across = at(from + 0.02).sub(at(from - 0.02)).setY(0).normalize(), out = new THREE.Vector3(across.z, 0, -across.x), long = top.y - end;
      if (out.x * top.x + out.z * top.z < 0) out.negate();
      // It starts inside the fur under the belt, and hangs clear of his seat.
      const seat = (down: number) => Math.max(...[-0.5, 0, 0.5].map((side) => {
        const [i, j, t] = on(from + side * wide), k = clamp(down / 0.05, 1, 4.999), low = Math.floor(k);
        return lerp(...[low, low + 1].map((n) => lerp(belt[i]![2 + n]!, belt[j]![2 + n]!, t)) as [number, number], k - low);
      }));
      const fan = new THREE.Vector3(top.x * FAN[0], 0, top.z * FAN[1]), spread = fan.dot(out);
      const stands = this.down[wide > 0.1 ? 1 : 0].map((v, r) => (r ? Math.max(0.006, seat(v * long) + 0.008 - spread * v) + lift : -0.01));
      this.strips.push({ top, across, out, wide, long, stands, fan, clear: lift, phase: from * 7 });
      tones.push(tone);
    };
    hang(0, FRONT, 0.008), hang(round / 2, BACK, 0.008);
    const free = round / 2 - (FRONT[0] + BACK[0]) / 2, step = free / SIDE.length;
    for (const side of [1, -1]) SIDE.forEach((cut, i) => hang(side * (FRONT[0] / 2 + (i + 0.5) * step), cut, i % 2 ? 0 : 0.005));
    const count = this.strips.length, uv = new Float32Array(count * POINTS * 2), color = new Float32Array(count * POINTS * 3), index: number[] = [];
    tones.forEach((tone, s) => color.fill(tone ** 2.2, s * POINTS * 3, (s + 1) * POINTS * 3));
    this.strips.forEach((_, s) => {
      const first = s * POINTS, broad = s < 2, [left, right] = STRIPS[broad ? 'broad' : 'narrow'], down = this.down[broad ? 1 : 0];
      for (let i = 0; i < POINTS; i++) {
        const u = i === POINTS - 1 ? 0.5 : (i % 3) / 2;
        uv.set([lerp(left, right, u) / 512, 1 - down[Math.floor(i / 3)]!], (first + i) * 2);
      }
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < 2; c++) {
          const a = first + r * 3 + c, b = a + 3;
          if (r === ROWS - 1) index.push(a, first + POINTS - 1, a + 1);
          else index.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setIndex(index);
    this.mesh = shaded(new THREE.Mesh(geometry, surface(0xffffff, { ...dyedLeather(dye), coloured: true, doubleSided: true, roughness: 0.6, rim: 0.55 })));
    // Its points move every frame, so its first outline can't be trusted for hiding it.
    this.mesh.frustumCulled = false;
    this.update(0, new THREE.Vector3(), []);
  }

  /** Moves a point out of a thigh, `way` it lies on it, and says how far that was. */
  private lift(point: THREE.Vector3, { from, to, radius }: Thigh, way: THREE.Vector3, gap: number, most = Infinity): number {
    ALONG.subVectors(to, from), OFF.subVectors(point, from);
    const t = clamp(OFF.dot(ALONG) / ALONG.lengthSq(), 0, 1);
    OFF.addScaledVector(ALONG, -t);
    const size = lerp(radius[0], radius[1], t) + gap, ahead = OFF.dot(way), room = size * size - OFF.lengthSq() + ahead * ahead;
    const far = room > 0 ? clamp(Math.sqrt(room) - ahead, 0, most) : 0;
    if (far) point.addScaledVector(way, far);
    return far;
  }

  /** `drift` is his velocity in his own space, in metres per second. The strips lie on the given thighs. */
  update(time: number, drift: THREE.Vector3, thighs: Thigh[]): void {
    this.mesh.visible = this.gathered < 1;
    if (!this.mesh.visible) return;
    const at = this.mesh.geometry.getAttribute('position'), to = at.array, { middles } = this, speed = Math.min(1, Math.hypot(drift.x, drift.z) / 8);
    this.strips.forEach((strip, s) => {
      const { top, across, out, wide, long, stands, fan, clear, phase } = strip, down = this.down[s < 2 ? 1 : 0];
      // The side of a thigh that a strip lies on turns with it, so one in front lies on top of a raised thigh.
      thighs.forEach(({ turn }, l) => WAYS[l]!.copy(out).applyQuaternion(turn));
      for (let r = 0; r <= ROWS; r++) {
        const v = down[r]!, loose = v * v * long * 0.8, wave = Math.sin(time * (1.4 + speed * 6) - v * 4 + phase), point = middles[r]!;
        HANGS.copy(top).addScaledVector(out, stands[r]!).addScaledVector(fan, v);
        HANGS.x += -drift.x * 0.045 * loose + Math.sin(time * 1.1 + phase * 2 - v * 2) * 0.05 * loose;
        HANGS.y += speed * 0.16 * loose - clamp(drift.y * 0.04, -0.5, 0.5) * loose - long * v;
        HANGS.z += Math.max(-0.05, -drift.z * 0.05) * loose + wave * (0.05 + speed * 0.07) * loose;
        if (r) {
          // Row by row it goes on from the one above, always as far as it is long, and out over a thigh that is in its way.
          const before = middles[r - 1]!, step = STEP.subVectors(HANGS, ABOVE).length();
          point.copy(before).add(STEP);
          for (let n = 0; n < 2; n++) {
            let moved = 0;
            thighs.forEach((thigh, l) => {
              const way = WAYS[l]!, far = this.lift(point, thigh, way, clear);
              moved += far;
              if (far && way.y > 0) point.addScaledVector(ALONG.normalize(), Math.min(far, step) * 0.7 * way.y);
            });
            if (moved) point.sub(before).setLength(step).add(before);
          }
        } else point.copy(HANGS);
        ABOVE.copy(HANGS);
      }
      for (let r = 0; r <= ROWS; r++) {
        const point = middles[r]!, half = (wide / 2) * (0.9 + 0.1 * down[r]!);
        for (let c = r < ROWS ? 0 : 1; c < (r < ROWS ? 3 : 2); c++) {
          EDGE.copy(point);
          if (c !== 1) {
            // An edge that lies higher on the thigh than the middle tilts the strip.
            EDGE.addScaledVector(across, (c - 1) * half);
            let tilt = 0;
            if (r) thighs.forEach((thigh, l) => { tilt = Math.max(tilt, this.lift(EDGE, thigh, WAYS[l]!, clear, half * 0.85)); });
            if (tilt) EDGE.addScaledVector(across, (c - 1) * (Math.sqrt(half * half - tilt * tilt) - half));
          }
          if (this.gathered) EDGE.lerp(top, this.gathered);
          EDGE.toArray(to, (s * POINTS + r * 3 + (r < ROWS ? c : 0)) * 3);
        }
      }
    });
    at.needsUpdate = true;
    reshade(this.mesh.geometry);
  }
}

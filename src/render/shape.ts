import * as THREE from 'three';

// Smooth shapes for bodies, hair, feathers and cloth, built from a few control points.

type Vec = [number, number, number];

/** One slice through a body: its height, half-width, half-depth, and how far forward (-z) it sits. */
export type Slice = [y: number, width: number, depth: number, forward?: number];

/** Joins slices into a smooth closed body. Texture u runs around it with the front in the middle, v from bottom to top. */
export function body(slices: Slice[], around = 28, along = 6): THREE.BufferGeometry {
  const curve = (i: 0 | 1 | 2 | 3) => (t: number) => {
    const at = t * (slices.length - 1);
    const k = Math.min(slices.length - 2, Math.floor(at));
    const v = (n: number) => slices[Math.min(slices.length - 1, Math.max(0, n))]![i] ?? 0;
    return spline(v(k - 1), v(k), v(k + 1), v(k + 2), at - k);
  };
  const y = curve(0), width = curve(1), depth = curve(2), forward = curve(3);
  return grid(around, (slices.length - 1) * along, (u, v, out) => {
    const angle = (u - 0.5) * Math.PI * 2;
    out.set(Math.sin(angle) * Math.max(0, width(v)), y(v), -Math.cos(angle) * Math.max(0, depth(v)) - forward(v));
  });
}

/** A smooth curve from b to c, shaped by the values on either side. */
export function spline(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** A sheet of points. The front faces outwards when u runs left to right seen from outside. */
export function grid(columns: number, rows: number, place: (u: number, v: number, out: THREE.Vector3) => void): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  const point = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      place(c / columns, r / rows, point);
      positions.push(point.x, point.y, point.z);
      uvs.push(c / columns, r / rows);
      if (r === rows || c === columns) continue;
      const a = r * (columns + 1) + c, b = a + columns + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Smooths the shading of a shape after its points have moved. Cloth needs this every frame, so it works on the bare numbers. */
export function reshade(geometry: THREE.BufferGeometry): void {
  const at = geometry.getAttribute('position').array, normal = geometry.getAttribute('normal'), index = geometry.getIndex()!.array;
  const out = normal.array;
  out.fill(0);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
    const ux = at[c]! - at[b]!, uy = at[c + 1]! - at[b + 1]!, uz = at[c + 2]! - at[b + 2]!;
    const vx = at[a]! - at[b]!, vy = at[a + 1]! - at[b + 1]!, vz = at[a + 2]! - at[b + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      out[k]! += x;
      out[k + 1]! += y;
      out[k + 2]! += z;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const length = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    out[i]! /= length;
    out[i + 1]! /= length;
    out[i + 2]! /= length;
  }
  normal.needsUpdate = true;
}

/** A finger or limb along -z from the origin, round at both ends. */
export function limb(back: number, front: number, length: number, flat = 1, around = 12): THREE.BufferGeometry {
  const rows = 14;
  return grid(around, rows, (u, v, out) => {
    // The first and last quarter of the rows form the rounded ends.
    let z: number, r: number;
    if (v < 0.25) {
      const a = (v / 0.25) * (Math.PI / 2);
      z = back * Math.cos(a);
      r = back * Math.sin(a);
    } else if (v > 0.75) {
      const a = ((v - 0.75) / 0.25) * (Math.PI / 2);
      z = -length - front * Math.sin(a);
      r = front * Math.cos(a);
    } else {
      const t = (v - 0.25) / 0.5;
      z = -length * t;
      r = THREE.MathUtils.lerp(back, front, t);
    }
    const angle = u * Math.PI * 2;
    out.set(Math.cos(angle) * r, Math.sin(angle) * r * flat, z);
  });
}

/**
 * A lock of hair or a feather: a flattened tube along a curve that ends in a point.
 * `side` is the direction of its width, and `fullest` how far along it is widest.
 */
export function strand(points: Vec[], width: number, thickness: number, side: Vec, fullest = 0.3, start = 0.6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const at = new THREE.Vector3(), tangent = new THREE.Vector3(), across = new THREE.Vector3(), out = new THREE.Vector3();
  const around = 10;
  return grid(around, 14, (u, v, point) => {
    curve.getPoint(v, at);
    curve.getTangent(v, tangent);
    across.set(...side).addScaledVector(tangent, -tangent.dot(across)).normalize();
    out.crossVectors(tangent, across);
    const grow = v < fullest ? start + (1 - start) * Math.sin((v / fullest) * (Math.PI / 2)) : Math.cos(((v - fullest) / (1 - fullest)) * (Math.PI / 2)) ** 0.8;
    const angle = u * Math.PI * 2;
    point.copy(at).addScaledVector(across, Math.cos(angle) * width * grow).addScaledVector(out, -Math.sin(angle) * thickness * grow);
  });
}

/** A leg, as a rounded cone with a radius at each end. */
export interface Limb {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radius: [number, number];
  /** For a thigh: its turn, and where it ends at rest. Cloth hanging over it swings with it and falls again past the knee. */
  swing?: { turn: THREE.Quaternion; rest: THREE.Vector3 };
}

const MOVED = new THREE.Vector3(), THIGH = new THREE.Vector3(), ON = new THREE.Vector3();

/** A hanging piece of cloth that trails behind movement and stirs in the air. */
export class Cloth {
  readonly mesh: THREE.Mesh;
  private rest: Float32Array;
  private wing?: Float32Array;
  /** A stiff strip keeps its width: it moves as one across, and in the middle it hangs between the legs. */
  stiff = false;
  private middle = new THREE.Vector3();
  private pushes = new Float32Array(13 * 21);
  private most = new Float32Array(21);
  /** How far the cloth has turned into its wing, from 0 to 1, and how far the wing is swept forwards, as an angle. */
  unfolded = 0;
  sweep = 0;

  constructor(
    material: THREE.Material,
    place: (u: number, v: number, out: THREE.Vector3) => void,
    private length: number,
    private phase: number,
    /** How far it stays from the limbs under it, so that overlapping pieces keep their order. */
    private clearance = 0,
  ) {
    const geometry = grid(12, 20, place);
    this.rest = Float32Array.from(geometry.getAttribute('position').array);
    for (let i = 0; i < this.rest.length; i += 3) this.middle.x += this.rest[i]! / (this.rest.length / 3), this.middle.z += this.rest[i + 2]! / (this.rest.length / 3);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // Its points move every frame, so its first outline cannot be trusted for hiding it.
    this.mesh.frustumCulled = false;
  }

  /** Gives the cloth a second shape, a wing, that it can unfold into. */
  addWing(place: (u: number, v: number, out: THREE.Vector3) => void): void {
    const shape = grid(12, 20, place);
    this.wing = Float32Array.from(shape.getAttribute('position').array);
    shape.dispose();
  }

  /** Swings a point with the thighs that push against it from the inside. */
  private ride(point: THREE.Vector3, outwards: THREE.Vector3, limbs: Limb[]): void {
    let total = 0;
    MOVED.set(0, 0, 0);
    for (const { from, to, swing } of limbs) {
      if (!swing) continue;
      const pushed = outwards.x * (to.x - swing.rest.x) + outwards.z * (to.z - swing.rest.z);
      const side = Math.sign(from.x);
      const beside = this.stiff ? THREE.MathUtils.smoothstep(this.middle.x * side, 0.01, 0.07) : THREE.MathUtils.smoothstep(point.x * side, -0.05, 0.05);
      const pull = beside * THREE.MathUtils.smoothstep(pushed, 0.02, 0.2);
      if (!pull) continue;
      THIGH.subVectors(swing.rest, from);
      const length = THIGH.length();
      ON.subVectors(point, from);
      const past = Math.max(0, ON.dot(THIGH) / length - length);
      ON.addScaledVector(THIGH, -past / length).applyQuaternion(swing.turn).add(from);
      ON.y -= past;
      MOVED.addScaledVector(ON.sub(point), pull);
      total += pull;
    }
    if (total) point.addScaledVector(MOVED, 1 / Math.max(1, total));
  }

  /** `drift` is the wearer's velocity in their own space, in metres per second. The cloth is kept outside the given limbs. */
  update(time: number, drift: THREE.Vector3, limbs: Limb[] = []): void {
    const position = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const speed = Math.min(1, Math.hypot(drift.x, drift.z) / 8);
    const uv = this.mesh.geometry.getAttribute('uv');
    const point = new THREE.Vector3(), outwards = new THREE.Vector3(), along = new THREE.Vector3(), offset = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const v = uv.getY(i), u = uv.getX(i);
      const loose = v * v * this.length;
      const wave = Math.sin(time * (1.4 + speed * 6) - v * 4 + this.phase + u * 1.5);
      const x = -drift.x * 0.045 * loose + Math.sin(time * 1.1 + this.phase * 2 - v * 2) * 0.05 * loose;
      const z = Math.max(-0.05, -drift.z * 0.05) * loose + wave * (0.05 + speed * 0.07) * loose;
      const y = speed * 0.16 * loose - Math.max(-0.5, Math.min(0.5, drift.y * 0.04)) * loose;
      point.set(this.rest[i * 3]! + x, this.rest[i * 3 + 1]! + y, this.rest[i * 3 + 2]! + z);
      // Outwards from the body, which is the way a leg pushes the cloth.
      if (this.stiff) outwards.copy(this.middle).normalize();
      else outwards.set(this.rest[i * 3]!, 0, this.rest[i * 3 + 2]!).normalize();
      let pushed = 0;
      this.ride(point, outwards, limbs);
      for (const { from, to, radius } of limbs) {
        along.subVectors(to, from);
        offset.subVectors(point, from);
        const t = Math.min(1, Math.max(0, offset.dot(along) / along.lengthSq()));
        offset.addScaledVector(along, -t);
        const size = radius[0] + (radius[1] - radius[0]) * t + this.clearance;
        const out = offset.dot(outwards), beside = offset.lengthSq() - out * out;
        const needed = Math.sqrt(Math.max(0, size * size - beside));
        if (needed <= 0 || out >= needed) continue;
        const push = Math.min(0.3, needed - out);
        point.addScaledVector(outwards, push);
        pushed += push;
      }
      if (this.stiff) {
        const row = Math.round(v * 20);
        this.pushes[i] = pushed;
        this.most[row] = i % 13 ? Math.max(this.most[row]!, pushed) : pushed;
      }
      if (this.wing && this.unfolded > 0) {
        const wx = this.wing[i * 3]!;
        offset.set(wx * Math.cos(this.sweep), this.wing[i * 3 + 1]!, this.wing[i * 3 + 2]! - Math.abs(wx) * Math.sin(this.sweep));
        // The edge along the arm goes first and the rest streams after it.
        point.lerp(offset, THREE.MathUtils.smoothstep(this.unfolded * 1.5 - v * 0.5, 0, 1));
      }
      position.setXYZ(i, point.x, point.y, point.z);
    }
    if (this.stiff) {
      outwards.copy(this.middle).normalize();
      // It bends over a knee in a curve, not in a step.
      const { most } = this, bend = 0.03;
      for (let row = 1; row <= 20; row++) most[row] = Math.max(most[row]!, most[row - 1]! - bend);
      for (let row = 19; row > 0; row--) most[row] = Math.max(most[row]!, most[row + 1]! - bend);
      for (let i = 0; i < position.count; i++) {
        const more = this.most[Math.round(uv.getY(i) * 20)]! - this.pushes[i]!;
        position.setXYZ(i, position.getX(i) + outwards.x * more, position.getY(i), position.getZ(i) + outwards.z * more);
      }
    }
    position.needsUpdate = true;
    reshade(this.mesh.geometry);
  }
}

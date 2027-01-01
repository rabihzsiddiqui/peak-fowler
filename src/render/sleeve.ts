import * as THREE from 'three';
import { type Cloth, cuffAt } from './garb';
import type { Hand } from './hand';
import { wristShares } from './jointedHand';
import { shaded } from './palette';
import { grid } from './shape';
import type { Ray } from './surfaceRay';

/*
 * Kestrel's sleeve as she sees it herself, from the point on the back of her hand to where her arm leaves the view. It is the
 * cloth that her figure wears. Skin creases sharply where a wrist bends. Cloth spans that in one long curve and is pushed into
 * soft folds, so the end of the sleeve is laid over her wrist anew whenever that moves.
 */

const { lerp, smoothstep } = THREE.MathUtils;
/** Metres from her elbow to her wrist, and which place on the picture of her sleeve lies on the wrist. */
const LONG = 0.25, WRIST = 2.06;
/** From here on up the picture stays the same. */
const ELBOW = 0.97;
/** Points round her arm, and rows along it: turned in at the hem, over her wrist up to `NEAR.to`, and on to where she can't see it any more. */
const COLUMNS = 44, EDGE = [0.012, 0.0007, 0, 0.0007], NEAR = { rows: 30, to: 0.03 }, FAR = { rows: 10, to: 0.4 };
const ROWS = EDGE.length - 1 + NEAR.rows + FAR.rows, WIDE = COLUMNS + 1;

/** The stretch of cloth that shares out the bend of her wrist, in metres along her arm. Her skin does it within a shorter one. */
const BEND = { from: 0.02, to: -0.05 }, STEPS = 16;
/** How far the back of her wrist is from the middle of her arm. */
const BACK = 0.019;

/** Where the hem is along her arm, by the way round from the back of her hand towards the thumb. */
const hemAt = (angle: number) => (WRIST - cuffAt(angle)) * LONG;

/** How far the outside of the cloth is from her skin, by the way round and how far up from the hem. */
const thick = (angle: number, up: number) => 0.0021 + 0.0009 * smoothstep(up, 0.03, 0.12) + lerp(0.0008, 0.002, smoothstep(Math.abs(angle), 0.5, 1.3)) * Math.exp(-up / 0.013);

/** Small creases round the wrist, and longer ones further up. */
const creases = (angle: number, z: number) =>
  0.0007 * Math.sin(z * 210 + 1.9 * Math.sin(angle * 2 + 0.7)) * Math.exp(-(((z - 0.05) / 0.045) ** 2)) + 0.0011 * Math.sin(z * 74 + 1.5 * Math.sin(angle + 0.4) + 1) * smoothstep(z, 0.08, 0.2);

/** Folds across the back of her wrist: where they lie along her arm, half their width and their height in metres, and how far they lean towards her thumb. */
const FOLDS = [[0.0085, 0.0052, 0.0011, 0.0016], [-0.0025, 0.0056, 0.0017, -0.0012], [-0.0135, 0.005, 0.0013, 0.001]] as const;
/** How high the folds stand at a place on her arm once her wrist is bent back by one radian. They fan out from its sides. */
function folds(angle: number, z: number): number {
  const wide = 1.5, round = Math.cos(Math.min(1, Math.abs(angle) / wide) * (Math.PI / 2));
  let high = 0;
  for (const [at, half, height, lean] of FOLDS) high += height * Math.exp(-(((z - lerp(-0.006, at, round) - lean * Math.sin(angle)) / half) ** 2));
  return high * round ** 1.5;
}

export class Sleeve {
  readonly mesh: THREE.SkinnedMesh;
  /** Where each point lies while her wrist is straight, and how far the folds push it out from there. */
  private rest: Float32Array;
  private push: Float32Array;
  /** How many points bend with her wrist. They come first. */
  private moving: number;
  /** The middle of the arm along the bend, with the ways across it and up from it: nine numbers a step. */
  private frames = new Float32Array((STEPS + 1) * 9);
  /** How her wrist was turned when the cloth was last laid, and how high the folds were then. */
  private turn = new THREE.Quaternion(0, 0, 0, 0);
  private folded = 0;

  constructor(private hand: Hand, { material, place }: Cloth, ray: Ray) {
    const uvs: number[] = [], push: number[] = [], from = new THREE.Vector3(), way = new THREE.Vector3();
    const shape = grid(COLUMNS, ROWS, (u, v, out) => {
      const angle = Math.PI * (1 - 2 * u), hem = hemAt(angle), row = Math.round(v * ROWS), near = (row - EDGE.length + 1) / NEAR.rows;
      const z = hem + (EDGE[row] ?? 0) + (row < EDGE.length ? 0 : near < 1 ? near * (NEAR.to - hem) : NEAR.to - hem + (FAR.to - NEAR.to) * (((near - 1) * NEAR.rows) / FAR.rows) ** 1.5);
      from.set(0, hand.middle, z);
      way.set(-Math.sin(angle), Math.cos(angle), 0);
      const skin = ray(from, way)?.distance ?? 0.03;
      const lift = row === 0 ? 0.0005 : thick(angle, z - hem) - (row === 1 ? 0.0015 : row === 2 ? 0.0006 : 0);
      out.copy(from).addScaledVector(way, skin + lift + (row > 3 ? creases(angle, z) * smoothstep(z - hem, 0, 0.03) : 0));
      const high = folds(angle, z);
      push.push(way.x * high, way.y * high);
      uvs.push(...place(angle, row < 2 ? cuffAt(angle) - 0.1 : Math.max(ELBOW, WRIST - z / LONG)));
    });
    const at = shape.getAttribute('position'), count = at.count;
    this.rest = Float32Array.from(at.array);
    this.push = Float32Array.from(push);
    let last = 0;
    for (let i = 0; i < count; i++) if (at.getZ(i) < BEND.from) last = i;
    this.moving = (Math.floor(last / WIDE) + 1) * WIDE;
    shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    // All of it goes with her forearm, which is the last of the hand's bones.
    shape.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(count * 4).fill(hand.skin.skeleton.bones.length - 1), 4));
    shape.setAttribute('skinWeight', new THREE.Uint8BufferAttribute(Uint8Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 255)), 4, true));
    this.mesh = shaded(new THREE.SkinnedMesh(shape, material));
    this.mesh.frustumCulled = false;
    this.mesh.bind(hand.skin.skeleton, new THREE.Matrix4());
    this.update();
    this.shade(ROWS + 1);
  }

  /** Lays the cloth over her wrist as that is bent now. */
  update(): void {
    const turn = this.hand.palm.quaternion;
    if (Math.abs(turn.dot(this.turn)) > 1 - 1e-7) return;
    this.turn.copy(turn);
    this.span();
    const { rest, push, folded, moving } = this, at = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, out = at.array as Float32Array;
    for (let i = 0; i < moving; i++) this.lay(rest[i * 3]! + push[i * 2]! * folded, rest[i * 3 + 1]! + push[i * 2 + 1]! * folded, rest[i * 3 + 2]!, out, i * 3);
    this.shade(moving / WIDE);
  }

  /** How far a chain on her arm is held off her skin by the cloth under it, and how much of it lies on that. It comes up to the hem little by little. */
  under(angle: number, z: number): { lift: number; share: number } {
    const round = Math.atan2(Math.sin(angle), Math.cos(angle)), up = z - hemAt(round), share = smoothstep(up, -0.01, 0);
    return { lift: thick(round, Math.max(0, up)) * share, share };
  }

  /** Takes a place on the cloth at rest to where it is now. */
  carry(point: THREE.Vector3): THREE.Vector3 {
    const up = point.y - this.hand.middle, high = (folds(Math.atan2(-point.x, up), point.z) * this.folded) / Math.hypot(point.x, up);
    this.lay(point.x * (1 + high), point.y + up * high, point.z, SPOT, 0);
    return point.fromArray(SPOT);
  }

  /** Works out the curve that the middle of the sleeve takes round her wrist. */
  private span(): void {
    const { frames, turn, hand: { middle, palm } } = this, step = (BEND.to - BEND.from) / STEPS;
    const q = new THREE.Quaternion(), at = new THREE.Vector3(0, middle, BEND.from), way = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3(), skin = new THREE.Vector3(), bent = new THREE.Vector3(), half = new THREE.Quaternion().slerp(turn, 0.5);
    for (let k = 0; k <= STEPS; k++) {
      if (k) at.addScaledVector(way.set(0, 0, 1).applyQuaternion(q.identity().slerp(turn, smoothstep(k - 0.5, 0, STEPS))), step);
      q.identity().slerp(turn, smoothstep(k, 0, STEPS));
      across.set(1, 0, 0).applyQuaternion(q);
      up.set(0, 1, 0).applyQuaternion(q);
      // The long way round a bend is shorter for the cloth than for her skin, so there it is stretched over that.
      const z = BEND.from + step * k;
      const { palm: whole, arm, heel } = wristShares(z);
      skin.set(0, middle + BACK, z).multiplyScalar(arm);
      for (const [q, much] of [[turn, whole], [half, heel]] as const) skin.addScaledVector(bent.set(0, middle + BACK, z).sub(palm.position).applyQuaternion(q).add(palm.position), much);
      const short = skin.sub(at).dot(up) - BACK, lift = (short + Math.hypot(short, 0.0008)) / 2;
      at.toArray(frames, k * 9);
      for (let i = 0; i < 3; i++) frames[k * 9 + i]! += up.getComponent(i) * lift;
      across.toArray(frames, k * 9 + 3);
      up.toArray(frames, k * 9 + 6);
    }
    // Her wrist pushes the cloth together as it bends back.
    this.folded = smoothstep(2 * Math.asin(Math.min(1, Math.max(0, turn.x))), -0.1, 1.2) * 1.3;
  }

  /** Where a point beside the straight arm comes to lie. */
  private lay(x: number, y: number, z: number, out: Float32Array, i: number): void {
    const { frames } = this, along = ((z - BEND.from) / (BEND.to - BEND.from)) * STEPS;
    if (along <= 0) {
      out[i] = x, out[i + 1] = y, out[i + 2] = z;
      return;
    }
    const k = Math.min(STEPS - 1, Math.floor(along)), t = along - k, up = y - this.hand.middle;
    for (let j = 0; j < 3; j++) {
      const a = k * 9 + j, before = frames[a]! + frames[a + 3]! * x + frames[a + 6]! * up, after = frames[a + 9]! + frames[a + 12]! * x + frames[a + 15]! * up;
      out[i + j] = before + (after - before) * t;
    }
  }

  /** Works out which way the first rows face, from the points around each. */
  private shade(rows: number): void {
    const { geometry } = this.mesh, place = geometry.getAttribute('position') as THREE.BufferAttribute, normal = geometry.getAttribute('normal') as THREE.BufferAttribute, at = place.array, out = normal.array;
    for (let r = 0; r < rows; r++) {
      const under = Math.max(0, r - 1) * WIDE, over = Math.min(ROWS, r + 1) * WIDE;
      for (let c = 0; c < WIDE; c++) {
        // The first column and the last are the same line under her arm.
        const left = (r * WIDE + ((c + COLUMNS - 1) % COLUMNS)) * 3, right = (r * WIDE + ((c + 1) % COLUMNS)) * 3, a = (under + c) * 3, b = (over + c) * 3, i = (r * WIDE + c) * 3;
        const ux = at[b]! - at[a]!, uy = at[b + 1]! - at[a + 1]!, uz = at[b + 2]! - at[a + 2]!;
        const vx = at[right]! - at[left]!, vy = at[right + 1]! - at[left + 1]!, vz = at[right + 2]! - at[left + 2]!;
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, size = Math.hypot(x, y, z) || 1;
        out[i] = x / size, out[i + 1] = y / size, out[i + 2] = z / size;
      }
    }
    for (const attribute of [place, normal]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, rows * WIDE * 3);
      attribute.needsUpdate = true;
    }
  }
}

const SPOT = new Float32Array(3);

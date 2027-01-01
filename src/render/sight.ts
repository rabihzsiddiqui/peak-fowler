import * as THREE from 'three';
import { firstSolidHit, segmentVsSolid } from '../sim/collision';
import type { Room, Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import type { OwnView } from './ownView';

// Hunters are by far the most detailed things in the game, so they are only drawn when some part of them can be seen.
// What is seen of someone can also be just their shadow, on the ground in front of you while they are behind you. Most of the
// ground lies in the shade of walls, though, where no one throws a shadow of their own.

/**
 * Which of the renderer's layers something is on: seen with its shadow, only its shadow, neither, or seen without a shadow. The
 * camera draws the first and the last, and the light that casts shadows the first two.
 */
export const LAYERS = { seen: 0, shade: 1, none: 2, bare: 3 } as const;
export type Shown = keyof typeof LAYERS;

/** Lets a camera draw all that is seen, and nothing else. */
export function watch(camera: THREE.Camera): void {
  camera.layers.set(LAYERS.seen);
  camera.layers.enable(LAYERS.bare);
}

/** How far a hunter or an animal can reach from the place where they stand, with their cape or wings out. */
const REACH = { side: 1.7, below: 0.4, above: 2.7 };

/** Joins boxes that make up one larger box, because someone may be hidden by the two together and by neither alone. */
export function joined(solids: Solid[]): Solid[] {
  const boxes = solids.filter((s) => !s.rise).map((s) => ({ ...s, min: { ...s.min }, max: { ...s.max } }));
  const AXES = ['x', 'y', 'z'] as const;
  const join = (a: Solid, b: Solid): boolean => {
    const differ = AXES.filter((k) => a.min[k] !== b.min[k] || a.max[k] !== b.max[k]);
    if (differ.length !== 1) return false;
    const k = differ[0]!;
    if (a.max[k] < b.min[k] || b.max[k] < a.min[k]) return false;
    a.min[k] = Math.min(a.min[k], b.min[k]);
    a.max[k] = Math.max(a.max[k], b.max[k]);
    return true;
  };
  for (let i = 0; i < boxes.length; i++) {
    for (let k = i + 1; k < boxes.length; k++) {
      if (!join(boxes[i]!, boxes[k]!)) continue;
      boxes.splice(k, 1);
      k = i; // it has grown, so the others get another chance
    }
  }
  return [...boxes, ...solids.filter((s) => s.rise)];
}

/** Points on a body, from the head down to the feet and out to where a cape can blow, and how large the shadow around each of them is, in metres. */
const BODY: [number, number, number][] = [
  [0, 1.68, 0], [-0.3, 1.35, 0], [0.3, 1.35, 0], [0, 0.95, 0.3], [0, 0.95, -0.3], [-0.2, 0.4, 0.15], [0.2, 0.4, -0.15],
  [-0.85, 0.8, 0], [0.85, 0.8, 0], [0, 0.8, 0.85], [0, 0.8, -0.85],
];
const AROUND = 0.4;
/** How far away the light is, for finding what stands in its way. */
const TO_LIGHT = 80;
/**
 * Whether light reaches someone is found out for a whole cell of the room at a time, this many metres wide. All points where cells
 * meet are tried, up to so many cells to each side of theirs and above it.
 */
const CELL = 0.4;
const TRIED = { side: 2, above: 5 };
/** One number for a cell or a corner, counted from the middle of the room. */
const numbered = (i: number, j: number, k: number) => ((i + 512) * 1024 + k + 512) * 1024 + j + 512;

export class Sight {
  private readonly walls: Solid[];
  private readonly frustum = new THREE.Frustum();
  private readonly eye = new THREE.Vector3();
  private readonly corners = Array.from({ length: 16 }, () => new THREE.Vector3());
  private readonly solids: Solid[];
  /** All that keeps the light off. Floors throw no shadow. */
  private readonly shades: Solid[];
  private readonly spot = new THREE.Sphere(new THREE.Vector3(), AROUND);
  /** Which cells have light around them, and which of their corners are lit, as far as anyone has been there. */
  private readonly cells = new Map<number, boolean>();
  private readonly lights = new Map<number, boolean>();
  /** Whether there is still time in this frame to find it out for another cell. */
  private time = true;

  /** `light` is where the light that casts shadows comes from. */
  constructor({ solids }: Room, private readonly light: THREE.Vector3) {
    this.solids = solids;
    this.shades = solids.filter((s) => s.style !== 'floor');
    this.walls = joined(solids);
  }

  /** Call this each frame, once the camera is in place. */
  look(camera: THREE.PerspectiveCamera): void {
    this.frustum.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.time = true;
  }

  /** What can be seen of someone who stands here. When in doubt, they are drawn. */
  of(pos: Vec3): Shown {
    const { x, y, z } = pos;
    // The second eight corners are where the shadow of the first eight falls, at the latest.
    const fall = (y + REACH.above + 1) / this.light.y;
    for (let i = 0; i < 8; i++) {
      const corner = this.corners[i]!.set(x + (i & 1 ? 1 : -1) * REACH.side, y + (i & 2 ? REACH.above : -REACH.below), z + (i & 4 ? 1 : -1) * REACH.side);
      this.corners[i + 8]!.copy(corner).addScaledVector(this.light, -fall);
    }
    if (this.inView(8) && !this.behindWall()) return this.lit(pos) ? 'seen' : 'bare';
    return this.inView(16) && this.lit(pos) ? 'shade' : 'none';
  }

  /** Whether any light that casts shadows reaches the room that someone takes up who stands here. When in doubt, it does. */
  lit({ x, y, z }: Vec3): boolean {
    const [i, j, k] = [x, y, z].map((at) => Math.floor(at / CELL)) as [number, number, number], cell = numbered(i, j, k), known = this.cells.get(cell);
    if (known !== undefined) return known;
    if (!this.time) return true;
    this.time = false;
    const found = this.brightAround(i, j, k);
    this.cells.set(cell, found);
    return found;
  }

  private brightAround(i: number, j: number, k: number): boolean {
    const { side, above } = TRIED;
    return this.brightBetween([i - side, j, k - side], [i + side, j + above, k + side]);
  }

  /** Whether light gets into a box of the room, for things that stay where they are. */
  reaches({ min, max }: THREE.Box3): boolean {
    const cell = ({ x, y, z }: Vec3) => [x, y, z].map((at) => Math.floor(at / CELL)) as [number, number, number];
    return this.brightBetween(cell(min), cell(max));
  }

  /** Tries all corners of the cells from the first to the last one, along each axis. */
  private brightBetween(first: [number, number, number], last: [number, number, number]): boolean {
    for (let j = first[1]; j <= last[1] + 1; j++) {
      for (let i = first[0]; i <= last[0] + 1; i++) for (let k = first[2]; k <= last[2] + 1; k++) if (this.bright(i, j, k)) return true;
    }
    return false;
  }

  /** Whether nothing is between a corner and the light. */
  private bright(i: number, j: number, k: number): boolean {
    const corner = numbered(i, j, k), known = this.lights.get(corner);
    if (known !== undefined) return known;
    const from = { x: i * CELL, y: j * CELL, z: k * CELL }, to = this.along(from, TO_LIGHT);
    const found = !this.shades.some((s) => segmentVsSolid(from, to, s, 'steps') !== null);
    this.lights.set(corner, found);
    return found;
  }

  /** So many metres from a place towards the light. */
  private along({ x, y, z }: Vec3, far: number): Vec3 {
    const { light } = this;
    return { x: x + light.x * far, y: y + light.y * far, z: z + light.z * far };
  }

  /** Whether someone who stands here throws a shadow that is in view. For your own, which is around the view itself all the time. */
  shaded(pos: Vec3): boolean {
    const { solids, spot } = this;
    return this.lit(pos) && BODY.some(([aside, up, ahead]) => {
      const from = { x: pos.x + aside, y: pos.y + up, z: pos.z + ahead }, lands = firstSolidHit(from, this.along(from, -TO_LIGHT), solids, 'steps');
      if (lands === null) return false;
      spot.center.copy(this.along(from, -TO_LIGHT * lands));
      return this.frustum.intersectsSphere(spot) && firstSolidHit(from, this.along(from, TO_LIGHT), solids, 'steps') === null;
    });
  }

  private inView(count: number): boolean {
    return this.frustum.planes.every((plane) => {
      for (let i = 0; i < count; i++) if (plane.distanceToPoint(this.corners[i]!) > 0) return true;
      return false;
    });
  }

  /** A solid has no hollows, so when it hides all the corners it also hides everything between them. */
  private behindWall(): boolean {
    return this.walls.some((wall) => {
      for (let i = 0; i < 8; i++) if (segmentVsSolid(this.eye, this.corners[i]!, wall, 'core') === null) return false;
      return true;
    });
  }
}

const VIEW = new THREE.Matrix4();

/** Puts everything in a group on the right layer. `own` is for your own body seen through your own eyes, without the parts that would be in the way. */
export function reveal(group: THREE.Object3D, shown: Shown, own?: OwnView): void {
  const state = own ? `own ${shown}` : shown;
  if (group.userData.shown === state) return;
  group.userData.shown = state;
  group.traverse((object) => {
    // Turning a light on or off would call for different shaders.
    if (object instanceof THREE.Light) return;
    object.layers.set(LAYERS[own?.hides(object) ? (object.castShadow && shown === 'seen' ? 'shade' : 'none') : shown]);
  });
}

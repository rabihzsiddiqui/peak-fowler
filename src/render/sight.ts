import * as THREE from 'three';
import { firstSolidHit, segmentVsSolid } from '../sim/collision';
import type { Room, Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import type { OwnView } from './ownView';

// Hunters are by far the most detailed things in the game, so they are only drawn when some part of them can be seen.
// What is seen of someone can also be just their shadow, on the ground in front of you while they are behind you.

/** Which of the renderer's layers something is on. The camera sees the first, and the light that casts shadows also the second. */
export const LAYERS = { seen: 0, shade: 1, none: 2 } as const;
export type Shown = keyof typeof LAYERS;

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

/** Points on a body, from the head down to the feet, and how large the shadow around each of them is, in metres. */
const BODY: [number, number, number][] = [[0, 1.68, 0], [-0.3, 1.35, 0], [0.3, 1.35, 0], [0, 0.95, 0.3], [0, 0.95, -0.3], [-0.2, 0.4, 0.15], [0.2, 0.4, -0.15]];
const AROUND = 0.4;
/** How far away the light is, for finding what stands in its way. */
const TO_LIGHT = 80;

export class Sight {
  private readonly walls: Solid[];
  private readonly frustum = new THREE.Frustum();
  private readonly eye = new THREE.Vector3();
  private readonly corners = Array.from({ length: 16 }, () => new THREE.Vector3());
  private readonly solids: Solid[];
  private readonly spot = new THREE.Sphere(new THREE.Vector3(), AROUND);

  /** `light` is where the light that casts shadows comes from. */
  constructor({ solids }: Room, private readonly light: THREE.Vector3) {
    this.solids = solids;
    this.walls = joined(solids);
  }

  /** Call this each frame, once the camera is in place. */
  look(camera: THREE.PerspectiveCamera): void {
    this.frustum.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.eye.setFromMatrixPosition(camera.matrixWorld);
  }

  /** What can be seen of someone who stands here. When in doubt, they are drawn. */
  of({ x, y, z }: Vec3): Shown {
    // The second eight corners are where the shadow of the first eight falls, at the latest.
    const fall = (y + REACH.above + 1) / this.light.y;
    for (let i = 0; i < 8; i++) {
      const corner = this.corners[i]!.set(x + (i & 1 ? 1 : -1) * REACH.side, y + (i & 2 ? REACH.above : -REACH.below), z + (i & 4 ? 1 : -1) * REACH.side);
      this.corners[i + 8]!.copy(corner).addScaledVector(this.light, -fall);
    }
    if (this.inView(8) && !this.behindWall()) return 'seen';
    return this.inView(16) ? 'shade' : 'none';
  }

  /** Whether someone who stands here throws a shadow that is in view. For your own, which is around the view itself all the time. */
  shaded({ x, y, z }: Vec3): boolean {
    const { light, solids, spot } = this;
    return BODY.some(([aside, up, ahead]) => {
      const from = { x: x + aside, y: y + up, z: z + ahead }, at = (far: number) => ({ x: from.x + light.x * far, y: from.y + light.y * far, z: from.z + light.z * far });
      const lands = firstSolidHit(from, at(-TO_LIGHT), solids, 'steps');
      if (lands === null) return false;
      spot.center.copy(at(-TO_LIGHT * lands));
      return this.frustum.intersectsSphere(spot) && firstSolidHit(from, at(TO_LIGHT), solids, 'steps') === null;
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
  const state = own ? 'own' : shown;
  if (group.userData.shown === state) return;
  group.userData.shown = state;
  group.traverse((object) => {
    // Turning a light on or off would call for different shaders.
    if (object instanceof THREE.Light) return;
    object.layers.set(LAYERS[own?.hides(object) ? (object.castShadow ? 'shade' : 'none') : shown]);
  });
}

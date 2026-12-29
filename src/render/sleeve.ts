import * as THREE from 'three';
import { type Cloth, cuffAt } from './garb';
import type { Hand } from './hand';
import { shaded } from './palette';
import { grid } from './shape';
import type { Ray } from './surfaceRay';

/*
 * Kestrel's sleeve as she sees it herself, from the point on the back of her hand to where her arm leaves the view. It is the
 * cloth that her figure wears. It lies close to her skin, and goes along with that as her wrist bends.
 */

const { lerp, smoothstep } = THREE.MathUtils;
/** Metres from her elbow to her wrist, and which place on the picture of her sleeve lies on the wrist. */
const LONG = 0.25, WRIST = 2.06;
/** From here on up the picture stays the same. */
const ELBOW = 0.97;
const COLUMNS = 44, ROWS = 27;

/** Where the hem is along her arm, by the way round from the back of her hand towards the thumb. */
const hemAt = (angle: number) => (WRIST - cuffAt(angle)) * LONG;

/** How far the outside of the cloth is from her skin at a place on her arm, and nothing where it is bare. */
export function clothOn(angle: number, z: number): number {
  const along = z - hemAt(Math.atan2(Math.sin(angle), Math.cos(angle)));
  return along < -1e-6 ? 0 : 0.0021 + 0.0009 * smoothstep(along, 0.03, 0.12) + lerp(0.0008, 0.0032, smoothstep(Math.abs(angle), 0.5, 1.3)) * Math.exp(-along / 0.013);
}

/** Small creases round the wrist, and longer ones further up. */
const creases = (angle: number, z: number) =>
  0.0007 * Math.sin(z * 210 + 1.9 * Math.sin(angle * 2 + 0.7)) * Math.exp(-(((z - 0.05) / 0.045) ** 2)) + 0.0011 * Math.sin(z * 74 + 1.5 * Math.sin(angle + 0.4) + 1) * smoothstep(z, 0.08, 0.2);

export function makeSleeve(hand: Hand, { material, place }: Cloth, ray: Ray): THREE.SkinnedMesh {
  const { edge, radius } = hand.behind(ray), skin = hand.skin.geometry, bone = skin.getAttribute('skinIndex'), share = skin.getAttribute('skinWeight');
  const joints: number[] = [], weights: number[] = [], uvs: number[] = [], from = new THREE.Vector3(), way = new THREE.Vector3();
  const shape = grid(COLUMNS, ROWS, (u, v, out) => {
    const angle = Math.PI * (1 - 2 * u), hem = hemAt(angle), row = Math.round(v * ROWS);
    // It begins inside the cuff, and turns round the hem.
    const inside = [0.012, 0.0007, 0, 0.0007][row], z = hem + (inside ?? (0.4 - hem) * ((row - 3) / (ROWS - 3)) ** 1.7);
    from.set(0, hand.middle, z);
    way.set(-Math.sin(angle), Math.cos(angle), 0);
    const touch = z < edge ? ray(from, way) : undefined;
    const reach = (touch?.distance ?? radius(angle + Math.PI / 2, z)) + (row === 0 ? 0.0005 : clothOn(angle, z) - (row === 1 ? 0.0015 : row === 2 ? 0.0006 : 0)) + (row > 3 ? creases(angle, z) * smoothstep(z - hem, 0, 0.03) : 0);
    out.copy(from).addScaledVector(way, reach);
    for (let k = 0; k < 4; k++) {
      // What no skin lies under goes with her forearm, which is the last of the bones.
      joints.push(touch ? bone.getComponent(touch.vertex, k) : hand.bones.length);
      weights.push(touch ? share.getComponent(touch.vertex, k) : k ? 0 : 1);
    }
    uvs.push(...place(angle, row < 2 ? cuffAt(angle) - 0.1 : Math.max(ELBOW, WRIST - z / LONG)));
  });
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(joints, 4));
  shape.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  // The seam under her arm takes the light like the rest.
  const normal = shape.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let r = 0; r <= ROWS; r++) {
    const first = r * (COLUMNS + 1), last = first + COLUMNS;
    a.fromBufferAttribute(normal, first).add(b.fromBufferAttribute(normal, last)).normalize();
    for (const i of [first, last]) normal.setXYZ(i, a.x, a.y, a.z);
  }
  const sleeve = shaded(new THREE.SkinnedMesh(shape, material));
  sleeve.frustumCulled = false;
  sleeve.bind(hand.skin.skeleton, new THREE.Matrix4());
  return sleeve;
}

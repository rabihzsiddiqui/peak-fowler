import * as THREE from 'three';
import handData from '../assets/hand/hand.bin?inline';
import reliefPicture from '../assets/hand/relief.webp?inline';
import skinPicture from '../assets/hand/skin.webp?inline';
import { threes, toBytes } from './body';
import { shaded, surface } from './palette';
import { grid } from './shape';
import { surfaceRay } from './surfaceRay';

// A detailed right hand with bones, made by tools/bake-hand.mjs. With no rotation it lies palm down,
// fingers along -z, with the wrist at the origin.

export const DIGITS = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'] as const;

interface BoneData {
  name: string;
  parent: number;
  position: [number, number, number];
  rotation: [number, number, number, number];
  length?: number;
}

interface Header {
  vertices: number;
  indices: number;
  scale: number;
  bones: BoneData[];
  nails: { bone: number; columns: number; rows: number; points: number[] }[];
}

interface HandModel {
  bones: BoneData[];
  skin: THREE.BufferGeometry;
  nails: { bone: number; geometry: THREE.BufferGeometry }[];
  color: THREE.Texture;
  relief: THREE.Texture;
}

let model: HandModel | undefined;

/** Prepares the model once. Everything is part of the page itself, so nothing is downloaded. */
export async function loadHand(): Promise<void> {
  const bytes = toBytes(handData);
  const textLength = new DataView(bytes).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, textLength))) as Header;
  let offset = 4 + textLength;
  const next = <T extends THREE.TypedArray>(type: new (buffer: ArrayBuffer, offset: number, length: number) => T, length: number): T => {
    const array = new type(bytes, offset, length);
    offset += array.byteLength;
    return array;
  };
  const n = header.vertices;
  const position = threes(next(Int16Array, n * 4), (x) => x * header.scale);
  const skin = new THREE.BufferGeometry();
  skin.setAttribute('position', new THREE.BufferAttribute(position, 3));
  skin.setAttribute('normal', new THREE.BufferAttribute(next(Int8Array, n * 4), 4, true));
  skin.setAttribute('uv', new THREE.BufferAttribute(next(Uint16Array, n * 2), 2, true));
  skin.setAttribute('skinIndex', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4));
  skin.setAttribute('skinWeight', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4, true));
  skin.setIndex(new THREE.BufferAttribute(next(Uint16Array, header.indices), 1));

  const nails = header.nails.map(({ bone, columns, rows, points }) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const index: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const a = r * (columns + 1) + c, b = a + columns + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return { bone, geometry };
  });
  const [color, relief] = await Promise.all([picture(skinPicture), picture(reliefPicture)]);
  color.colorSpace = THREE.SRGBColorSpace;
  // Heights need only one channel, which takes a quarter of the memory.
  relief.format = THREE.RedFormat;
  model = { bones: header.bones, skin, nails, color, relief };
}

async function picture(source: string): Promise<THREE.Texture> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export class Hand {
  /** The forearm. Turning it turns the whole hand, as a real forearm does. */
  readonly root = new THREE.Bone();
  readonly palm: THREE.Bone;
  /** Where the index finger ends. */
  readonly tip = new THREE.Object3D();
  readonly bones: THREE.Bone[];
  readonly skin: THREE.SkinnedMesh;
  /** Where each bone is when the hand is at rest, in the forearm's space. */
  readonly restWorld: THREE.Matrix4[];
  private rest: THREE.Quaternion[];

  constructor(tint: number, nailColor: number) {
    if (!model) throw new Error('Call loadHand first');
    const { bones, skin, nails, color, relief } = model;
    const world = bones.map((b) => new THREE.Matrix4().compose(new THREE.Vector3(...b.position), new THREE.Quaternion(...b.rotation), new THREE.Vector3(1, 1, 1)));
    this.restWorld = world;
    this.bones = bones.map((b, i) => {
      const bone = new THREE.Bone();
      const local = b.parent < 0 ? world[i]!.clone() : world[b.parent]!.clone().invert().multiply(world[i]!);
      local.decompose(bone.position, bone.quaternion, bone.scale);
      return bone;
    });
    bones.forEach((b, i) => (b.parent < 0 ? this.root : this.bones[b.parent]!).add(this.bones[i]!));
    this.rest = this.bones.map((b) => b.quaternion.clone());
    this.palm = this.bones[0]!;

    const material = surface(tint, { map: color, roughness: 0.52, rim: 0.35 });
    material.bumpMap = relief;
    material.bumpScale = 1.6;
    const mesh = (this.skin = shaded(new THREE.SkinnedMesh(skin, material)));
    mesh.frustumCulled = false;
    this.root.updateMatrixWorld(true);
    // The forearm comes last in the model's list of bones.
    mesh.bind(new THREE.Skeleton([...this.bones, this.root]), new THREE.Matrix4());
    this.root.add(mesh);

    const polish = surface(nailColor, { roughness: 0.16, rim: 0.3, doubleSided: true });
    for (const { bone, geometry } of nails) {
      this.bones[bone]!.add(shaded(new THREE.Mesh(geometry, polish)));
    }
    this.tip.position.z = -bones[6]!.length! - 0.003;
    this.bones[6]!.add(this.tip);
  }

  /** The height of the middle of the forearm. */
  readonly middle = -0.002;

  /** Where the detailed skin ends, and how thick the arm behind it is by the way round and along it. `ray` finds places on the skin. */
  behind(ray = surfaceRay(this.skin.geometry)): { edge: number; radius(angle: number, z: number): number } {
    const position = this.skin.geometry.getAttribute('position');
    let end = 0;
    for (let i = 0; i < position.count; i++) end = Math.max(end, position.getZ(i));
    const edge = end - 0.003, sides = 48;
    // The outline of the skin near its end, as a distance for each direction.
    const middle = new THREE.Vector3(0, this.middle, edge);
    const outline = Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      return ray(middle, new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0))?.distance ?? 0.026;
    });
    return {
      edge,
      radius: (angle, z) => {
        const at = THREE.MathUtils.euclideanModulo((angle / (Math.PI * 2)) * sides, sides), i = Math.floor(at);
        // Slim at the wrist, fullest below the elbow.
        const round = THREE.MathUtils.smoothstep((Math.max(0, z - edge) / 0.4) ** (2 / 3), 0, 0.6);
        const grow = 1 + 0.62 * THREE.MathUtils.smoothstep(z, edge - 0.02, 0.26);
        return THREE.MathUtils.lerp(THREE.MathUtils.lerp(outline[i % sides]!, outline[(i + 1) % sides]!, at - i), 0.0265, round) * grow;
      },
    };
  }

  /** The rest of a bare arm, carrying on from where the detailed skin ends. */
  forearm(): THREE.BufferGeometry {
    const { edge, radius } = this.behind();
    return grid(48, 24, (u, v, out) => {
      const angle = -u * Math.PI * 2, z = edge + v ** 1.5 * 0.4, reach = radius(angle, z) - 0.0002;
      out.set(Math.cos(angle) * reach, this.middle + Math.sin(angle) * reach, z);
    });
  }

  /** Bends one digit. Curl bends each joint towards the palm, spread leans the digit towards the thumb's side,
   * and twist turns it about its own length, which decides the way it curls. */
  bend(digit: number, curl: readonly number[], spread: number, twist = 0): void {
    for (let joint = 0; joint < 3; joint++) {
      const i = 1 + digit * 3 + joint;
      TURN.set(-curl[joint]!, joint ? 0 : spread, joint ? 0 : twist, 'YXZ');
      this.bones[i]!.quaternion.copy(this.rest[i]!).multiply(EXTRA.setFromEuler(TURN));
    }
  }
}

const TURN = new THREE.Euler();
const EXTRA = new THREE.Quaternion();

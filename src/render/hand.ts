import * as THREE from 'three';
import handData from '../assets/hand/hand.bin?inline';
import reliefPicture from '../assets/hand/relief.webp?inline';
import skinPicture from '../assets/hand/skin.webp?inline';
import { threes, toBytes } from './body';
import { shaded, surface } from './palette';
import { grid, strand } from './shape';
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

  /** `brute` makes the hand thick and heavy, with claws in place of nails. */
  constructor(tint: number, nailColor: number, brute = false) {
    if (!model) throw new Error('Call loadHand first');
    const { nails, color, relief } = model;
    const { bones, skin } = brute ? broaden(model) : model;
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
    material.bumpScale = brute ? BROAD.relief : 1.6;
    const mesh = (this.skin = shaded(new THREE.SkinnedMesh(skin, material)));
    mesh.frustumCulled = false;
    this.root.updateMatrixWorld(true);
    // The forearm comes last in the model's list of bones.
    mesh.bind(new THREE.Skeleton([...this.bones, this.root]), new THREE.Matrix4());
    this.root.add(mesh);

    if (brute) {
      const hair = new THREE.SkinnedMesh(growHair(skin), surface(0xffffff, { coloured: true, roughness: 0.85, rim: 0.08, doubleSided: true }));
      hair.receiveShadow = true;
      hair.frustumCulled = false;
      hair.bind(mesh.skeleton, new THREE.Matrix4());
      this.root.add(hair);
    }

    const polish = surface(nailColor, { roughness: 0.16, rim: 0.3, doubleSided: true });
    for (const { bone, geometry } of nails) {
      this.bones[bone]!.add(shaded(new THREE.Mesh(brute ? claw(bones[bone]!.length!, bone === 3) : geometry, polish)));
    }
    // A claw reaches further than a nail.
    this.tip.position.z = -bones[6]!.length! - (brute ? 0.013 : 0.003);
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

/**
 * How a heavy hand differs from the slender one. The first three are its size against the slender hand's. `fat` is how
 * many times as thick each finger then grows around its bones, and `thumb` the same at its root, its knuckle, past the
 * knuckle and its end. `reach` is how long the digits stay against the palm, and `claw` the thickness of the claws.
 * `wrist` is flesh added there, in metres, starting `from` this far along the palm.
 */
export const BROAD = { across: 1.22, deep: 1.3, long: 0.97, thumb: [1.35, 1.4, 1.6, 1.5], fat: [1.22, 1.2, 1.22, 1.28], reach: 0.88, claw: 0.7, wrist: 0.009, from: -0.072, relief: 0.6 };

/**
 * The same hand built heavy. The palm widens along with the fingers and the bones move with it, so thick fingers
 * still have room between them.
 */
function broaden({ bones, skin }: HandModel): Pick<HandModel, 'bones' | 'skin'> {
  const size = new THREE.Vector3(BROAD.across, BROAD.deep, BROAD.long);
  const wide = bones.map((b) => {
    const turn = new THREE.Quaternion(...b.rotation);
    const along = new THREE.Vector3(0, 0, -1).applyQuaternion(turn), now = along.clone().multiply(size);
    const stretch = now.length();
    turn.premultiply(new THREE.Quaternion().setFromUnitVectors(along, now.normalize()));
    return {
      ...b,
      position: new THREE.Vector3(...b.position).multiply(size).toArray(),
      rotation: turn.toArray() as BoneData['rotation'],
      length: b.length === undefined ? undefined : b.length * stretch,
    };
  });

  // Each digit draws in towards its own knuckle.
  const drawn = wide.map((b, i) => {
    const joint = (i - 1) % 3;
    if (i < 1 || i > DIGITS.length * 3) return new THREE.Vector3();
    const knuckle = new THREE.Vector3(...wide[i - joint]!.position);
    return new THREE.Vector3(...b.position).sub(knuckle).multiplyScalar(BROAD.reach - 1);
  });

  const heavy = skin.clone();
  const position = heavy.getAttribute('position'), normal = heavy.getAttribute('normal');
  const joint = heavy.getAttribute('skinIndex'), weight = heavy.getAttribute('skinWeight');
  const axes = wide.map((b) => ({ from: new THREE.Vector3(...b.position), along: new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(...b.rotation)) }));
  const normals = new Float32Array(position.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), out = new THREE.Vector3(), swell = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(normal, i).divide(size).normalize();
    p.fromBufferAttribute(position, i).multiply(size);
    // Each finger grows around its own bones, and less where it joins the palm.
    swell.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const bone = joint.getComponent(i, k), share = weight.getComponent(i, k);
      if (!share || bone < 1 || bone >= axes.length) continue;
      const { from, along } = axes[bone]!;
      out.subVectors(p, from);
      const ahead = out.dot(along);
      out.addScaledVector(along, -ahead);
      swell.addScaledVector(out, share * (fatness(bone, ahead / wide[bone]!.length!) - 1));
      swell.addScaledVector(drawn[bone]!, share).addScaledVector(along, share * Math.max(0, ahead) * (BROAD.reach - 1));
    }
    p.add(swell);
    const wrist = BROAD.wrist * THREE.MathUtils.smoothstep(p.z, BROAD.from, 0.004) / Math.max(0.001, Math.hypot(p.x, p.y + 0.002));
    p.set(p.x * (1 + wrist), p.y + (p.y + 0.002) * wrist, p.z);
    position.setXYZ(i, p.x, p.y, p.z);
    n.toArray(normals, i * 3);
  }
  heavy.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  const bonesDrawn = wide.map((b, i) => ({
    ...b,
    position: new THREE.Vector3(...b.position).add(drawn[i]!).toArray(),
    length: b.length === undefined ? undefined : b.length * BROAD.reach,
  }));
  return { bones: bonesDrawn, skin: heavy };
}

/** How many times as thick a digit is, this far along one of its bones. The thumb changes smoothly from its root to its end. */
function fatness(bone: number, along: number): number {
  if (bone > 3) return BROAD.fat[Math.floor((bone - 4) / 3)]!;
  return THREE.MathUtils.lerp(BROAD.thumb[bone - 1]!, BROAD.thumb[bone]!, THREE.MathUtils.smoothstep(along, 0, bone === 2 ? 0.55 : 1));
}

/** Hair is close to his skin at the root and darkens towards the tip, like his mane. */
const HAIR = { root: new THREE.Color(0x5e3f30), tip: new THREE.Color(0x35241b) };
const HAIRS = 3000;

/**
 * Coarse hair on the back of a hand, thickest towards the wrist and the little finger, with a tuft on the first part of
 * each finger. It lies towards the fingertips and moves with the skin it grows from.
 */
function growHair(skin: THREE.BufferGeometry): THREE.BufferGeometry {
  const at = skin.getAttribute('position'), normal = skin.getAttribute('normal'), index = skin.getIndex()!;
  const joint = skin.getAttribute('skinIndex'), weight = skin.getAttribute('skinWeight');
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // Areas add up from one triangle to the next, so a random share of the total picks each patch of skin fairly.
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const patch = new THREE.Triangle(...corners);
  const middle = new THREE.Vector3(), up = new THREE.Vector3();
  const areas: number[] = [];
  let total = 0;
  for (let i = 0; i < index.count; i += 3) {
    corners.forEach((c, k) => c.fromBufferAttribute(at, index.getX(i + k)));
    patch.getMidpoint(middle);
    up.fromBufferAttribute(normal, index.getX(i)).normalize();
    total += patch.getArea() * hairiness(middle, up, joint.getX(index.getX(i)));
    areas.push(total);
  }

  const positions: number[] = [], normals: number[] = [], joints: number[] = [], weights: number[] = [], colors: number[] = [], faces: number[] = [];
  const root = new THREE.Vector3(), along = new THREE.Vector3(), across = new THREE.Vector3(), point = new THREE.Vector3(), bend = new THREE.Vector3();
  const tone = new THREE.Color();
  for (let h = 0; h < HAIRS; h++) {
    const goal = random() * total;
    let low = 0, high = areas.length - 1;
    while (low < high) {
      const half = (low + high) >> 1;
      if (areas[half]! < goal) low = half + 1;
      else high = half;
    }
    corners.forEach((c, k) => c.fromBufferAttribute(at, index.getX(low * 3 + k)));
    const from = index.getX(low * 3);
    up.fromBufferAttribute(normal, from).normalize();
    const u = random(), v = random() * (1 - u);
    root.copy(corners[0]).multiplyScalar(1 - u - v).addScaledVector(corners[1], u).addScaledVector(corners[2], v);

    // Combed towards the fingertips and the little finger, close to the skin.
    along.set(0.35 + (random() - 0.5) * 0.45, 0, -1);
    along.addScaledVector(up, -along.dot(up)).normalize();
    across.crossVectors(along, up);
    const long = 0.007 + random() * 0.007, wide = 0.00016 + random() * 0.00013, lift = 0.12 + random() * 0.2, shade = 0.8 + random() * 0.5;
    bend.copy(across).multiplyScalar((random() - 0.7) * 0.5);
    const start = positions.length / 3;
    for (let k = 0; k < 4; k++) {
      const t = k / 3;
      tone.copy(HAIR.root).lerp(HAIR.tip, t).multiplyScalar(shade);
      point.copy(root).addScaledVector(along, long * t).addScaledVector(bend, long * t * t).addScaledVector(up, long * lift * t * (1.6 - t) - 0.0002);
      for (const side of k < 3 ? [-1, 1] : [0]) {
        positions.push(point.x + across.x * side * wide * (1 - t * 0.4), point.y + across.y * side * wide * (1 - t * 0.4), point.z + across.z * side * wide * (1 - t * 0.4));
        normals.push(up.x, up.y, up.z);
        colors.push(tone.r, tone.g, tone.b);
        for (let b = 0; b < 4; b++) {
          joints.push(joint.getComponent(from, b));
          weights.push(weight.getComponent(from, b));
        }
      }
    }
    faces.push(start, start + 1, start + 2, start + 1, start + 3, start + 2, start + 2, start + 3, start + 4, start + 3, start + 5, start + 4, start + 4, start + 5, start + 6);
  }
  const hair = new THREE.BufferGeometry();
  hair.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  hair.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  hair.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  hair.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  hair.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  hair.setIndex(faces);
  return hair;
}

/** How thickly hair grows at a point on the hand, from 0 to 1. `bone` is the one the skin there follows most. */
function hairiness(at: THREE.Vector3, up: THREE.Vector3, bone: number): number {
  const { smoothstep } = THREE.MathUtils;
  const back = smoothstep(up.y, 0.3, 0.75);
  if (bone >= 1 && bone <= DIGITS.length * 3) return bone > 3 && (bone - 1) % 3 === 0 ? back * 0.32 : 0;
  return back * smoothstep(at.z, -0.095, -0.03) * (0.45 + 0.55 * smoothstep(at.x, -0.03, 0.03));
}

/** A claw that wraps the end of a finger and hooks down towards the palm. */
function claw(length: number, thumb: boolean): THREE.BufferGeometry {
  const size = (thumb ? 1.35 : 1.3) * BROAD.claw, end = -length, lift = thumb ? -0.001 : 0;
  return strand(
    [[0, 0.0015 + lift, end + 0.015], [0, 0.0085 + lift, end - 0.003], [0, 0.0025 + lift, end - 0.012], [0, -0.0045 + lift, end - 0.0185]],
    0.0082 * size, 0.0068 * size, [1, 0, 0], 0.3, 0.8,
  );
}

const TURN = new THREE.Euler();
const EXTRA = new THREE.Quaternion();

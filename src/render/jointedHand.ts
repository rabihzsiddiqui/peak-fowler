import * as THREE from 'three';
import { threes, toBytes } from './body';
import { surface } from './palette';

// What the hands that are seen in first person have in common: how their models and pictures are read, their skin, and how
// they bend. With no rotation a hand lies palm down, fingers along -z, with the wrist at the origin.

type Turn = [number, number, number, number];

/** Where a digit starts, how long its three parts are, how each faces from the one before it when the digit is straight, and how it did when the model was made. */
export interface Digit {
  at: [number, number, number];
  long: [number, number, number];
  straight: [Turn, Turn, Turn];
  bound: [Turn, Turn, Turn];
  /** How much of its first bend it makes where it starts, if not all. The next joint makes the rest, so that its end faces the same way. */
  share?: number;
}

interface Header {
  scale: number;
  digits: Digit[];
  parts: { name: string; vertices: number; indices: number; pictured: boolean }[];
}

/** Reads a model made by one of the tools: what it says about itself, and its shapes by name. */
export function readHand<T extends Header>(data: string): { header: T; shapes: Map<string, THREE.BufferGeometry> } {
  const bytes = toBytes(data), textLength = new DataView(bytes).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, textLength))) as T;
  let offset = 4 + textLength;
  const next = <A extends THREE.TypedArray>(type: new (buffer: ArrayBuffer, offset: number, length: number) => A, length: number): A => {
    const array = new type(bytes, offset, length);
    offset += Math.ceil(array.byteLength / 4) * 4;
    return array;
  };
  const shapes = new Map<string, THREE.BufferGeometry>();
  for (const { name, vertices: n, indices, pictured } of header.parts) {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.BufferAttribute(threes(next(Int16Array, n * 4), (x) => x * header.scale), 3));
    const facing = next(Int8Array, n * 4);
    shape.setAttribute('normal', new THREE.BufferAttribute(facing, 4, true));
    // How dark each point is while the hand is closed is kept beside the way it faces.
    shape.setAttribute('shade', new THREE.BufferAttribute(Int8Array.from({ length: n }, (_, i) => facing[i * 4 + 3]!), 1, true));
    if (pictured) shape.setAttribute('uv', new THREE.BufferAttribute(next(Uint16Array, n * 2), 2, true));
    shape.setAttribute('skinIndex', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4));
    shape.setAttribute('skinWeight', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4, true));
    shape.setIndex(new THREE.BufferAttribute(next(Uint16Array, indices), 1));
    shapes.set(name, shape);
  }
  return { header, shapes };
}

export interface Pictures {
  colour: THREE.Texture;
  /** Which way the surface faces: to the side on one picture, and up on the other. Each needs only one number to a dot. */
  across: THREE.Texture;
  upward: THREE.Texture;
  rough: THREE.Texture;
}

export async function readPictures(...[colour, across, upward, rough]: [string, string, string, string]): Promise<Pictures> {
  const [a, b, c, d] = await Promise.all([picture(colour), picture(across, true), picture(upward, true), picture(rough, true)]);
  return { colour: a, across: b, upward: c, rough: d };
}

/** `plain` is for a picture that holds one number to each dot instead of a colour. */
async function picture(source: string, plain = false): Promise<THREE.Texture> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.anisotropy = 8;
  if (plain) texture.format = THREE.RedFormat;
  else texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** The shared surface, with its details read from the pictures. `closed` is how far the hand is closed, for the shade in its hollows. */
export function detailed({ colour, across, upward, rough }: Pictures, rim: number, metalness = 0, closed = { value: 0 }): THREE.MeshStandardMaterial {
  const material = surface(0xffffff, { map: colour, facing: across, roughness: 1, rim, metalness });
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { upward: { value: upward }, coarse: { value: rough }, closed });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shade;\nuniform float closed;\nvarying float vShade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade * closed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D upward, coarse;\nvarying float vShade;')
      // Light that sinks into skin comes out red, so its shade is warm. The picture has the shade of an open hand.
      .replace('#include <opaque_fragment>', 'outgoingLight *= pow(vec3(1.0 - vShade), vec3(0.62, 0.82, 0.88));\n#include <opaque_fragment>')
      .replace('#include <roughnessmap_fragment>', 'float coarseness = texture2D(coarse, vNormalMapUv).r, roughnessFactor = coarseness;')
      .replace('#include <normal_fragment_maps>', `vec2 lean = vec2(texture2D(normalMap, vNormalMapUv).r, texture2D(upward, vNormalMapUv).r) * 2.0 - 1.0;
      normal = normalize(tbn * vec3(lean, sqrt(max(0.0, 1.0 - dot(lean, lean)))));
      // Where the surface turns a lot from dot to dot, its shine would break up into sparks.
      vec3 turn = fwidth(normal);
      roughnessFactor = min(1.0, sqrt(roughnessFactor * roughnessFactor + min(0.35, dot(turn, turn) * 0.35)));`)
      // Light along the edges follows the shape of the hand. In every fold it would draw a bright line.
      .replace('float edge = 1.0 - saturate(dot(normal,', 'float edge = 1.0 - saturate(dot(normalize(mix(nonPerturbedNormal, normal, 0.25)),')
      // The roughest places lie deep under a cuff, where the light of the sky doesn't reach.
      .replace('+= rimColor *', '+= rimColor * (1.0 - smoothstep(0.93, 1.0, coarseness)) *')
      // Light from behind a finger doesn't reach the folds on its front, however steep they are.
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/RE_Direct\( ?directLight/g, 'directLight.color *= smoothstep(-0.15, 0.2, dot(nonPerturbedNormal, directLight.direction));\n$&'));
  };
  material.customProgramCacheKey = () => `${key}detailed`;
  return material;
}

const JOINTS = 3;
/** Where a hand bends on its forearm. */
const WRIST = new THREE.Vector3(0, -0.002, -0.015);
/** How far Kestrel's skin spreads the bend of her wrist along her arm, to each side of the joint. The same as in tools/sculpt-kestrel-hand.mjs. */
const REACH = 0.027;

/** How much of the skin `z` along Kestrel's arm goes with her palm, with her forearm, and with the heel of her hand, which turns half as far. */
export function wristShares(z: number): { palm: number; arm: number; heel: number } {
  const past = (z - WRIST.z) / REACH, much = THREE.MathUtils.smoothstep(Math.abs(past), 0, 1);
  return { palm: past < 0 ? much : 0, arm: past < 0 ? 0 : much, heel: 1 - much };
}

/** The bones of a hand, and how they turn. */
export class JointedHand {
  /** The forearm. Turning it turns the whole hand, as a real forearm does. */
  readonly root = new THREE.Bone();
  readonly palm = new THREE.Bone();
  /** Where the index finger ends. */
  readonly tip = new THREE.Object3D();
  /** The palm, and then three to each digit, from the thumb to the little finger. */
  readonly bones: THREE.Bone[] = [this.palm];
  protected readonly skeleton: THREE.Skeleton;
  /** One more at each joint, that only turns half as far. The skin round a joint follows it, so that it keeps its thickness when it bends. */
  private halves: THREE.Bone[] = [];
  private heel = new THREE.Bone();
  private straight: THREE.Quaternion[] = [];
  private shares: number[] = [];
  private curled: number[] = [];
  /** How far the last three fingers are closed, from 0 to 1. */
  protected readonly closed = { value: 0 };

  /** `tip` is where the index finger ends on its last bone. */
  constructor(digits: Digit[], tip: [number, number, number]) {
    this.root.add(this.palm, this.heel);
    this.palm.position.copy(WRIST);
    this.heel.position.copy(WRIST);
    for (const { at, long, straight, bound, share = 1 } of digits) {
      let parent = this.palm;
      this.shares.push(share);
      for (let s = 0; s < JOINTS; s++) {
        const bone = new THREE.Bone(), half = new THREE.Bone(), from = new THREE.Quaternion(...straight[s]!).normalize();
        if (s) bone.position.z = -long[s - 1]!;
        else bone.position.fromArray(at).sub(WRIST);
        half.position.copy(bone.position);
        parent.add(bone, half);
        this.bones.push(bone);
        this.halves.push(half);
        this.straight.push(from);
        // As it was made, a digit is neither straight nor in any of its poses.
        this.turn(this.halves.length - 1, BENT.copy(from).invert().multiply(HALF.fromArray(bound[s]!).normalize()));
        parent = bone;
      }
    }
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton([...this.bones, ...this.halves, this.heel, this.root]);
    this.tip.position.fromArray(tip);
    this.bones[6]!.add(this.tip);
  }

  private turn(joint: number, bent: THREE.Quaternion): void {
    const straight = this.straight[joint]!;
    this.bones[joint + 1]!.quaternion.copy(straight).multiply(bent);
    this.halves[joint]!.quaternion.copy(straight).multiply(HALF.identity().slerp(bent, 0.5));
  }

  /** Bends one digit. Curl bends each joint towards the palm, spread leans the digit towards the thumb's side,
   * and twist turns it about its own length, which decides the way it curls. */
  bend(digit: number, curl: readonly number[], spread: number, twist = 0): void {
    this.curled[digit] = curl[0]! + curl[1]! + curl[2]!;
    const first = digit * JOINTS, share = this.shares[digit]!;
    for (let joint = 0; joint < JOINTS; joint++) {
      BENT.setFromEuler(TURN.set(-curl[joint]!, joint ? 0 : spread, joint ? 0 : twist, 'YXZ'));
      if (share < 1 && joint < 2) {
        // What the first joint leaves over, as the second one sees it.
        if (joint) BENT.premultiply(REST.multiply(this.straight[first + 1]!)).premultiply(HALF.copy(this.straight[first + 1]!).invert());
        else { REST.identity().slerp(BENT, 1 - share); BENT.slerp(HALF.identity(), 1 - share); }
      }
      this.turn(first + joint, BENT);
    }
  }

  /** Call it once the palm and all digits are in place. The heel of the hand bends half as far as the palm, and hollows of a closed hand get darker. */
  settle(): void {
    this.heel.quaternion.identity().slerp(this.palm.quaternion, 0.5);
    this.closed.value = THREE.MathUtils.smoothstep((this.curled[2]! + this.curled[3]! + this.curled[4]!) / 3, 2.2, 4);
  }
}

const TURN = new THREE.Euler();
const BENT = new THREE.Quaternion();
const HALF = new THREE.Quaternion();
const REST = new THREE.Quaternion();

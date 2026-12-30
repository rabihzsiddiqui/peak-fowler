import * as THREE from 'three';
import handData from '../assets/tusk-hand/hand.bin?inline';
import leatherPicture from '../assets/tusk-hand/leather.webp?inline';
import leatherAcross from '../assets/tusk-hand/leather-across.webp?inline';
import leatherRough from '../assets/tusk-hand/leather-rough.webp?inline';
import leatherUpward from '../assets/tusk-hand/leather-upward.webp?inline';
import skinPicture from '../assets/tusk-hand/skin.webp?inline';
import skinAcross from '../assets/tusk-hand/skin-across.webp?inline';
import skinRough from '../assets/tusk-hand/skin-rough.webp?inline';
import skinUpward from '../assets/tusk-hand/skin-upward.webp?inline';
import { threes, toBytes } from './body';
import { shaded, surface } from './palette';

// Tusk's own right hand and forearm in first person, made by tools/bake-tusk-hand.mjs. With no rotation it lies palm down,
// fingers along -z, with the wrist at the origin. It moves in the same way as Kestrel's in hand.ts. The hands of his body are
// the same ones, see tools/tusk-body-hands.mjs, and `handsLook` is what they are drawn with.

type Turn = [number, number, number, number];

interface Header {
  scale: number;
  /** Where each digit starts, how long its three parts are, how they face when it is straight, how it was bent when it was made, and where the point of its claw is on its last part. */
  digits: { at: [number, number, number]; long: [number, number, number]; straight: [Turn, Turn, Turn]; rest: [number, number, number, number, number]; claw: [number, number, number] }[];
  parts: { name: string; vertices: number; indices: number; pictured: boolean }[];
}

interface Pictures {
  colour: THREE.Texture;
  /** Which way the surface faces: to the side on one picture, and up on the other. Each needs only one number to a dot. */
  across: THREE.Texture;
  upward: THREE.Texture;
  rough: THREE.Texture;
}

let model: { header: Header; parts: Map<string, THREE.BufferGeometry>; skin: Pictures; leather: Pictures } | undefined;

/** Prepares the model once. Everything is part of the page itself, so nothing is downloaded. */
export async function loadTuskHand(): Promise<void> {
  const bytes = toBytes(handData), textLength = new DataView(bytes).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, textLength))) as Header;
  let offset = 4 + textLength;
  const next = <T extends THREE.TypedArray>(type: new (buffer: ArrayBuffer, offset: number, length: number) => T, length: number): T => {
    const array = new type(bytes, offset, length);
    offset += Math.ceil(array.byteLength / 4) * 4;
    return array;
  };
  const parts = new Map<string, THREE.BufferGeometry>();
  for (const { name, vertices: n, indices, pictured } of header.parts) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(threes(next(Int16Array, n * 4), (x) => x * header.scale), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(next(Int8Array, n * 4), 4, true));
    if (pictured) geometry.setAttribute('uv', new THREE.BufferAttribute(next(Uint16Array, n * 2), 2, true));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4, true));
    geometry.setIndex(new THREE.BufferAttribute(next(Uint16Array, indices), 1));
    parts.set(name, geometry);
  }
  const [skin, leather] = await Promise.all([pictures(skinPicture, skinAcross, skinUpward, skinRough), pictures(leatherPicture, leatherAcross, leatherUpward, leatherRough)]);
  // The leather's picture goes all the way round the arm.
  for (const texture of Object.values(leather)) texture.wrapS = THREE.RepeatWrapping;
  model = { header, parts, skin, leather };
}

async function pictures(...[colour, across, upward, rough]: [string, string, string, string]): Promise<Pictures> {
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

/**
 * Where the light round his edges can't reach, on the hand as it lies: the front of the palm, apart from its sides. And
 * where no light gets through him: the back of the hand.
 */
const PALM = 'smoothstep(-0.12, -0.095, position.z)';
const HOLLOW = `smoothstep(-0.2, 0.3, -normal.y) * smoothstep(-0.45, 0.1, -normal.x * sign(position.x)) * ${PALM}`, THICK = `smoothstep(0.3, 0.65, normal.y) * ${PALM}`;

/** The shared surface, with its details read from the pictures. */
function detailed({ colour, across, upward, rough }: Pictures, rim: number, metalness = 0, hollow = '0.0', thick = '0.0'): THREE.MeshStandardMaterial {
  const material = surface(0xffffff, { map: colour, facing: across, roughness: 1, rim, metalness });
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.defines = { ...material.defines, THICK: 'vThick' };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { upward: { value: upward }, coarse: { value: rough } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHollow, vThick;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvHollow = ${hollow};\nvThick = ${thick};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHollow, vThick;\nuniform sampler2D upward, coarse;')
      // The skin of a palm is dry and dull. A flame over it would leave a bright spot on its heel.
      .replace('#include <roughnessmap_fragment>', 'float coarseness = texture2D(coarse, vNormalMapUv).r, roughnessFactor = max(coarseness, 0.85 * vHollow);')
      .replace('#include <normal_fragment_maps>', `vec2 lean = vec2(texture2D(normalMap, vNormalMapUv).r, texture2D(upward, vNormalMapUv).r) * 2.0 - 1.0;
      normal = normalize(tbn * vec3(lean, sqrt(max(0.0, 1.0 - dot(lean, lean)))));
      // Where the surface turns a lot from dot to dot, its shine would break up into sparks.
      vec3 turn = fwidth(normal);
      roughnessFactor = min(1.0, sqrt(roughnessFactor * roughnessFactor + min(0.35, dot(turn, turn) * 0.35)));`)
      // Light along his edges follows the shape of the hand. In every fold it would draw a bright line.
      .replace('float edge = 1.0 - saturate(dot(normal,', 'float edge = 1.0 - saturate(dot(normalize(mix(nonPerturbedNormal, normal, 0.25)),')
      // The roughest places are deep inside the cuff, where the light of the sky doesn't reach.
      .replace('+= rimColor *', '+= rimColor * (1.0 - smoothstep(0.93, 1.0, coarseness)) * (1.0 - 0.9 * vHollow) *')
      // Light from behind a finger doesn't reach the folds on its front, however steep they are.
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/RE_Direct\( ?directLight/g, 'directLight.color *= smoothstep(-0.15, 0.2, dot(nonPerturbedNormal, directLight.direction));\n$&'));
  };
  material.customProgramCacheKey = () => `${key}detailed${hollow}`;
  return material;
}

/** On the leather's picture the gold band lies below this. */
const BAND = 0.945;
/** How bright his skin is on its picture, on average. */
const SKIN_TONE = 0.113;
/** What the hands and bracers of his body are drawn with: the same pictures as the hand in front of his eyes. A `pale` hide has this colour instead, and keeps its dark claws. */
export function handsLook(pale?: THREE.Color): { hands: THREE.MeshStandardMaterial; bracers: THREE.MeshStandardMaterial } {
  if (!model) throw new Error('Call loadTuskHand first');
  const bracers = detailed(model.leather, 0.3), before = bracers.onBeforeCompile, key = bracers.customProgramCacheKey();
  // Leather and gold are one shape there.
  bracers.onBeforeCompile = (shader, renderer) => {
    before.call(bracers, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', `float metalnessFactor = 0.85 * step(${BAND}, vMapUv.y);`);
  };
  bracers.customProgramCacheKey = () => `${key}gilded`;
  const hands = detailed(model.skin, 0.1);
  if (pale) {
    const dress = hands.onBeforeCompile, own = hands.customProgramCacheKey();
    hands.onBeforeCompile = (shader, renderer) => {
      dress.call(hands, shader, renderer);
      shader.uniforms.pale = { value: pale };
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 pale;').replace('#include <map_fragment>', `#include <map_fragment>
      // Skin is far redder than horn.
      float ruddy = smoothstep(0.35, 0.6, 1.0 - diffuseColor.b / max(diffuseColor.r, 0.001));
      diffuseColor.rgb = mix(diffuseColor.rgb, pale * min(1.25, pow(luminance(diffuseColor.rgb) / ${SKIN_TONE}, 0.6)), ruddy);`);
    };
    hands.customProgramCacheKey = () => `${own}pale`;
  }
  return { hands, bracers };
}

const JOINTS = 3;
/** Where the hand bends on the forearm. */
const WRIST = new THREE.Vector3(0, -0.002, -0.015);

export class TuskHand {
  /** The forearm. Turning it turns the whole hand, as a real forearm does. */
  readonly root = new THREE.Bone();
  readonly palm = new THREE.Bone();
  /** The point of the claw on his index finger. */
  readonly tip = new THREE.Object3D();
  /** The point of every claw, as seen from the last bone of its digit. */
  readonly claws: readonly THREE.Vector3[];
  /** The palm, and then three to each digit, from the thumb to the little finger. */
  readonly bones: THREE.Bone[] = [this.palm];
  /** One more at each joint, that only turns half as far. The skin round a joint follows it, so that thick fingers stay thick when they bend. */
  private halves: THREE.Bone[] = [];
  private heel = new THREE.Bone();
  private straight: THREE.Quaternion[] = [];

  constructor() {
    if (!model) throw new Error('Call loadTuskHand first');
    const { header, parts, skin, leather } = model;
    this.root.add(this.palm, this.heel);
    this.palm.position.copy(WRIST);
    this.heel.position.copy(WRIST);
    header.digits.forEach(({ at, long, straight }) => {
      let parent = this.palm;
      for (let s = 0; s < JOINTS; s++) {
        const bone = new THREE.Bone(), half = new THREE.Bone();
        if (s) bone.position.z = -long[s - 1]!;
        else bone.position.fromArray(at).sub(WRIST);
        half.position.copy(bone.position);
        parent.add(bone, half);
        this.bones.push(bone);
        this.halves.push(half);
        this.straight.push(new THREE.Quaternion(...straight[s]!));
        parent = bone;
      }
    });
    // It was made with its fingers a little bent.
    header.digits.forEach(({ rest: [a, b, c, spread, twist] }, digit) => this.bend(digit, [a, b, c], spread, twist));
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([...this.bones, ...this.halves, this.heel, this.root]);
    const hair = surface(0x1f150f, { roughness: 0.85, rim: 0.08, doubleSided: true });
    for (const [name, material] of [['skin', detailed(skin, 0.35, 0, HOLLOW, THICK)], ['leather', detailed(leather, 0.3)], ['gold', detailed(leather, 0.3, 0.85)], ['hair', hair]] as const) {
      const mesh = shaded(new THREE.SkinnedMesh(parts.get(name), material));
      mesh.frustumCulled = false;
      mesh.bind(skeleton, new THREE.Matrix4());
      this.root.add(mesh);
    }
    this.claws = header.digits.map(({ claw }) => new THREE.Vector3(...claw));
    this.tip.position.copy(this.claws[1]!);
    this.bones[6]!.add(this.tip);
  }

  /** Bends one digit. Curl bends each joint towards the palm, spread leans the digit towards the thumb's side,
   * and twist turns it about its own length, which decides the way it curls. */
  bend(digit: number, curl: readonly number[], spread: number, twist = 0): void {
    for (let joint = 0; joint < JOINTS; joint++) {
      const i = digit * JOINTS + joint, straight = this.straight[i]!;
      TURN.set(-curl[joint]!, joint ? 0 : spread, joint ? 0 : twist, 'YXZ');
      BENT.setFromEuler(TURN);
      this.bones[i + 1]!.quaternion.copy(straight).multiply(BENT);
      this.halves[i]!.quaternion.copy(straight).multiply(HALF.identity().slerp(BENT, 0.5));
    }
  }

  /** Bends the heel of the hand half as far as the palm. */
  settle(): void {
    this.heel.quaternion.identity().slerp(this.palm.quaternion, 0.5);
  }
}

const TURN = new THREE.Euler();
const BENT = new THREE.Quaternion();
const HALF = new THREE.Quaternion();

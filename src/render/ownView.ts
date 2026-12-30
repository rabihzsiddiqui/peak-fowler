import * as THREE from 'three';
import type { HunterId } from '../sim/arsenal';
import type { Body } from './body';

/*
 * Your own hunter as you see them when you look down. The arm in front of you is drawn separately, so the casting arm of the body
 * is folded away into its shoulder, and so is the head, which the view is inside of. Shadows are drawn by other shaders and stay whole.
 */

/** All angles are in degrees below the horizon. However a hunter moves, none of the body gets into a view that reaches no further down than this. Tusk swings his arms further ahead. */
const SEEN: Record<HunterId, number> = { kestrel: 60, tusk: 50 };
const LOOK = {
  /** In a view that reaches this far down, the body shows only right at the lower edge. */
  from: 50,
  /** For every degree further down, so many more degrees of the body show from the bottom up. */
  faster: 2.4,
  /** The edge up to where it shows is this soft. */
  soft: 7,
};
/** What is closer to the eye than this fades out, in metres. */
const CLOSE = { gone: 0.1, whole: 0.2 };

/** Whether any of your body can be in a view that reaches so many degrees down. */
export const looksDown = (reach: number, hunter: HunterId) => reach > SEEN[hunter];

export const OWN_VERTEX_PARS = /* glsl */ `
#ifdef USE_SKINNING
uniform float uOwn;
uniform uvec2 uFolded, uHands;
uniform vec4 uNeck, uShoulder;
uniform int uHead;
uniform vec3 uHandTint;
bool among(uvec2 bones, float bone) {
  int i = int(bone);
  return (((i < 32 ? bones.x : bones.y) >> uint(i & 31)) & 1u) == 1u;
}
/** Draws the bones of the head and the casting arm in to where they begin. */
mat4 folded(float bone, mat4 place) {
  if (!among(uFolded, bone)) return place;
  vec4 joint = int(bone) == uHead ? uNeck : uShoulder;
  vec3 at = (getBoneMatrix(joint.w) * vec4(joint.xyz, 1.0)).xyz;
  // A trace of its size is left, so that every point still faces some way.
  return mat4(place[0] * 0.001, place[1] * 0.001, place[2] * 0.001, vec4(at, 1.0));
}
#endif`;

export const OWN_VERTEX = /* glsl */ `
#ifdef USE_SKINNING
  if (uOwn > 0.0) {
    boneMatX = folded(skinIndex.x, boneMatX);
    boneMatY = folded(skinIndex.y, boneMatY);
    boneMatZ = folded(skinIndex.z, boneMatZ);
    boneMatW = folded(skinIndex.w, boneMatW);
    #ifdef USE_COLOR
      vColor.rgb *= mix(vec3(1.0), uHandTint, dot(skinWeight, vec4(among(uHands, skinIndex.x), among(uHands, skinIndex.y), among(uHands, skinIndex.z), among(uHands, skinIndex.w))));
    #endif
  }
#endif`;

export const OWN_FRAGMENT_PARS = /* glsl */ `
uniform float uOwn, uOwnEdge;`;

/** Goes at the start, before anything is worked out for what is not drawn. `vMeltSeen` is the place as seen from the eye. */
export const OWN_FRAGMENT = /* glsl */ `
if (uOwn > 0.0) {
  float far = length(vMeltSeen), down = -asin(clamp(dot(vMeltSeen / far, viewMatrix[1].xyz), -1.0, 1.0));
  float shows = min((down - uOwnEdge) * ${(180 / Math.PI / LOOK.soft).toFixed(3)}, (far - ${CLOSE.gone.toFixed(3)}) * ${(1 / (CLOSE.whole - CLOSE.gone)).toFixed(3)});
  if (shows < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
}`;

/** Goes where it is worked out what a surface gives off by itself. */
export const OWN_LIGHT = /* glsl */ `
if (uOwn > 0.0) totalEmissiveRadiance += diffuseColor.rgb * (1.0 - metalnessFactor) * vec3(0.477, 0.331, 0.263) * max(0.0, dot(normal, vec3(-0.359, 0.598, 0.717)));`;

/** For cloth, of which nothing is folded away. */
const NONE = { value: new THREE.Vector2() };
/** One bit for each of these bones. */
const bits = (bones: Iterable<number>, out: THREE.Vector2) => {
  out.set(0, 0);
  for (const i of bones) out.setComponent(i >> 5, out.getComponent(i >> 5) + 2 ** (i & 31));
};

export class OwnView {
  readonly uniforms = {
    uOwn: { value: 0 },
    uOwnEdge: { value: 0 },
    /** One bit for every bone that is folded away. */
    uFolded: { value: new THREE.Vector2() },
    /** Where the head and the casting arm begin, at rest, and the number of the bone that each hangs from. */
    uNeck: { value: new THREE.Vector4() },
    uShoulder: { value: new THREE.Vector4() },
    uHead: { value: 0 },
    /** The bones of both hands, and what the colour of their skin and nails is multiplied by. */
    uHands: { value: new THREE.Vector2() },
    uHandTint: { value: new THREE.Color(1, 1, 1) },
  };
  private tints = new Map<unknown, OwnView['uniforms']['uHandTint']>();
  /** What is left out as a whole. */
  private hidden = new Set<THREE.Object3D>();

  /** `figure` holds the body with everything on it. */
  constructor(private body: Body, figure: THREE.Object3D) {
    const { uFolded, uNeck, uShoulder, uHead, uHands } = this.uniforms, folded = new Set<number>(), hands = new Set<number>(), numberOver = (name: string) => body.number(body.bones.get(name)!.parent!.name);
    for (const name of ['head', 'upperarm_r']) {
      body.bones.get(name)!.traverse((part) => {
        if (part instanceof THREE.Bone) folded.add(body.number(part.name));
        else this.hidden.add(part);
      });
    }
    for (const name of ['hand_l', 'hand_r']) body.bones.get(name)!.traverse((part) => part instanceof THREE.Bone && hands.add(body.number(part.name)));
    bits(folded, uFolded.value);
    bits(hands, uHands.value);
    uHead.value = body.number('head');
    for (const [joint, name] of [[uNeck, 'head'], [uShoulder, 'upperarm_r']] as const) {
      const { x, y, z } = body.rest.get(name)!.start;
      joint.value.set(x, y, z, numberOver(name));
    }
    // What is left of a head without its face is the neck, right below the view, where it can't be seen.
    const above = new Set([...folded, numberOver('head')]);
    figure.traverse((part) => {
      if (body.moves(part) && heldBy((part as THREE.SkinnedMesh).geometry, above)) this.hidden.add(part);
    });
  }

  /** What a part of the body is drawn with. Cloth stays whole: it hangs from threads, whose numbers are not those of the bones. */
  drawing(part: THREE.Object3D): OwnView['uniforms'] {
    const cloth = part instanceof THREE.SkinnedMesh && !this.body.moves(part);
    if (cloth) return { ...this.uniforms, uFolded: NONE };
    const tint = this.tints.get((part as THREE.Mesh).material);
    return tint ? { ...this.uniforms, uHandTint: tint } : this.uniforms;
  }

  /** Gives the hands the colour of the one in front of your eyes, where a part of the body covers them. Only you see it. Call it before `drawing`. */
  tintHands(part: THREE.Mesh, tint: THREE.ColorRepresentation): void {
    this.tints.set(part.material, { value: new THREE.Color(tint) });
  }

  /** Something else that would be in the way. */
  leaveOut(group: THREE.Object3D): void {
    group.traverse((part) => this.hidden.add(part));
  }

  /** Whether something is there only for the shadow that it throws. */
  hides(part: THREE.Object3D): boolean {
    return this.hidden.has(part);
  }

  /** `reach` is how many degrees down the view reaches, or nothing while the body is seen from outside. */
  look(reach?: number): void {
    this.uniforms.uOwn.value = reach === undefined ? 0 : 1;
    if (reach !== undefined) this.uniforms.uOwnEdge.value = THREE.MathUtils.degToRad(LOOK.from - (reach - LOOK.from) * LOOK.faster);
  }
}

/** Whether these bones hold some of every point of a shape. */
function heldBy(shape: THREE.BufferGeometry, bones: Set<number>): boolean {
  const index = shape.getAttribute('skinIndex'), weight = shape.getAttribute('skinWeight');
  for (let i = 0; i < index.count; i++) {
    let share = 0;
    for (let k = 0; k < 4; k++) if (bones.has(index.getComponent(i, k))) share += weight.getComponent(i, k);
    if (share < 0.02) return false;
  }
  return true;
}

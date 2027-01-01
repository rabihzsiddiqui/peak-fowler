import * as THREE from 'three';
import { MOST } from './spellLight';

// Real shadows would take the arena six more times to draw for the light of every spell. Stone looks for a few simple
// shapes instead. A body is a handful of limbs between its joints, and they shade what is behind them. Whoever holds a
// spell also keeps its light off the ground below, with the hand under it and the arm behind it.

/** The most bodies that throw shade, one for each player. */
const BODIES = 4;
/** The joints of a body. Animals have the same ones. Arms are drawn straight from the chest to the hand. */
export const JOINTS = ['head', 'chest', 'hips', 'knee_l', 'foot_l', 'knee_r', 'foot_r', 'hand_l', 'hand_r'] as const;

/** How large the light of a spell is, in metres. It makes the edge of a shade softer, the further away it falls. */
const SIZE = 0.16;
/** How much of the light the hand and arm keep off, straight below and behind it, as a spell waits there and once it is charged. It grows larger than the hand then, so more of its light gets past. */
const HELD = { waiting: 0.94, charged: 0.65 };
/** Where that shade is, as they look straight ahead: mostly below, and somewhat behind. */
const BELOW = new THREE.Vector3(0, -0.985, 0.17).normalize();
/** Its edge, as cosines of the angle around that way: outside of the first it is gone, and inside of the second it is whole. */
const EDGE = [0.3, 0.88] as const;
/** How much wider that shade is on the ground than on a wall. The ground only lights up where they look. */
const GROUND = 0.6;

// What stone gets to know, in the space of the arena: the joints with how thick a body is there, and the middle of each
// body from above, how far it reaches around that, squared, and how solid it is. And for each light the bodies within its
// reach, one bit for each.
const joints = new Float32Array(BODIES * JOINTS.length * 4), bodies = new Float32Array(BODIES * 4), near = new Int32Array(MOST);
export const SILHOUETTES = { bodyJoint: { value: joints }, bodyAround: { value: bodies }, spellNear: { value: near } };

/** Anything that can say where its joints are. Each takes four numbers: its place, and half its thickness. */
export interface Jointed {
  joints(out: Float32Array, at: number): void;
}

/** Tells the stone which bodies are in the way of which lights in this frame, and how solid each of them is. Call it once they are all in place. */
export function castShade(shapes: { body: Jointed; solid: number }[], lights: readonly { from: THREE.Vector3; to: THREE.Vector3; reach: number }[]): void {
  near.fill(0);
  if (!lights.length) return;
  let count = 0;
  for (const { body, solid } of shapes) {
    if (solid <= 0 || count === BODIES) continue;
    const at = count * JOINTS.length * 4;
    body.joints(joints, at);
    BOX.makeEmpty();
    for (let i = at; i < at + JOINTS.length * 4; i += 4) {
      const thick = joints[i + 3]!;
      BOX.min.min(PLACE.fromArray(joints, i).subScalar(thick));
      BOX.max.max(PLACE.addScalar(2 * thick));
    }
    const { x, y, z } = BOX.getSize(PLACE), middle = BOX.getCenter(PLACE);
    middle.toArray(bodies, count * 4);
    bodies[count * 4 + 1] = middle.z;
    bodies[count * 4 + 2] = ((Math.hypot(x, z) + SIZE) / 2) ** 2;
    bodies[count * 4 + 3] = solid;
    lights.forEach(({ from, to, reach }, i) => {
      // A beam lights a place from all along it, so nobody can stand in its way.
      if (from.equals(to) && from.distanceTo(middle) < reach + Math.hypot(x, y, z) / 2) near[i]! |= 1 << count;
    });
    count++;
  }
}
const BOX = new THREE.Box3(), PLACE = new THREE.Vector3();

const TURN = new THREE.Euler(0, 0, 0, 'YXZ');
/** The shade of whoever holds a light and looks this way, for the shaders: which way it goes, and how dark it is. A light that nobody holds has four zeros. */
export function heldBy(yaw: number, pitch: number, charge: number, out = new THREE.Vector4()): THREE.Vector4 {
  const { x, y, z } = WAY.copy(BELOW).applyEuler(TURN.set(pitch, yaw, 0));
  return out.set(x, y, z, THREE.MathUtils.lerp(HELD.waiting, HELD.charged, charge));
}
const WAY = new THREE.Vector3();

const glsl = (x: number) => x.toFixed(4);
const joint = (name: (typeof JOINTS)[number]) => JOINTS.indexOf(name);
/** GLSL: how much of the light that lies `way` from a place gets past whoever holds it, and past everyone in between. */
export const SILHOUETTE_LOOKUP = /* glsl */ `
uniform vec4 bodyJoint[${BODIES * JOINTS.length}], bodyAround[${BODIES}];
uniform int spellNear[${MOST}];
/** Where a joint is on the way to the light: how far aside of it, and at which share of it. */
vec4 beside(int joint, vec3 place, vec3 way, float far) {
  vec3 off = bodyJoint[joint].xyz - place;
  float gone = dot(off, way) / far;
  return vec4(off - way * gone, gone);
}
/** How much of the light, so many metres away, the limb between two joints hides. The arm that holds it is right beside it, and doesn't count. */
float limb(vec4 from, vec4 to, float thin, float thick, float metres) {
  vec3 along = to.xyz - from.xyz;
  float down = clamp(-dot(from.xyz, along) / max(1e-6, dot(along, along)), 0.0, 1.0), gone = mix(from.w, to.w, down);
  float wide = mix(thin, thick, down), soft = 0.02 + ${glsl(SIZE)} * max(0.0, gone), gap = length(from.xyz + along * down);
  return clamp((wide + soft - gap) / (2.0 * soft), 0.0, 1.0) * min(1.0, wide / soft) * clamp((1.0 - gone) * metres * 3.3 - 0.4, 0.0, 1.0) * step(0.0, gone);
}
float passed(vec3 place, vec3 facing, vec3 way, vec4 held, int near) {
  float far = max(1e-4, dot(way, way)), metres = sqrt(far);
  float below = smoothstep(${glsl(EDGE[0])}, ${glsl(EDGE[1])}, -dot(way / metres + facing * clamp(way.y, 0.0, 1.0) * ${glsl(GROUND)}, held.xyz));
  float left = 1.0 - held.w * below;
  for (int i = 0; near > 0; i++, near >>= 1) {
    if ((near & 1) == 0) continue;
    vec4 around = bodyAround[i];
    int first = i * ${JOINTS.length};
    vec2 to = around.xy - place.xz;
    float past = clamp(dot(to, way.xz) / max(1e-4, dot(way.xz, way.xz)), 0.0, 1.0);
    to -= way.xz * past;
    // Most light goes past beside them or over their head.
    if (dot(to, to) > around.z || place.y + way.y * past > bodyJoint[first].y + 0.5) continue;
    #define JOINT(k) beside(first + k, place, way, far)
    #define LIMB(a, k, b, l) hidden = max(hidden, limb(a, b, bodyJoint[first + k].w, bodyJoint[first + l].w, metres))
    vec4 chest = JOINT(${joint('chest')}), hips = JOINT(${joint('hips')}), next = JOINT(${joint('head')}), last;
    float hidden = 0.0;
    LIMB(next, ${joint('head')}, chest, ${joint('chest')});
    LIMB(chest, ${joint('chest')}, hips, ${joint('hips')});
${(['l', 'r'] as const).map((s) => `    next = JOINT(${joint(`knee_${s}`)});
    LIMB(hips, ${joint('hips')}, next, ${joint(`knee_${s}`)});
    last = JOINT(${joint(`foot_${s}`)});
    LIMB(next, ${joint(`knee_${s}`)}, last, ${joint(`foot_${s}`)});
    next = JOINT(${joint(`hand_${s}`)});
    LIMB(next, ${joint(`hand_${s}`)}, chest, ${joint(`hand_${s}`)});`).join('\n')}
    left *= 1.0 - hidden * hidden * (3.0 - 2.0 * hidden) * around.w;
  }
  return left;
}`;

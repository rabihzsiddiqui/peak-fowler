import * as THREE from 'three';
import type { HunterId } from '../sim/arsenal';
import type { Space } from '../sim/collision';
import { AIRBORNE, pathOfTusk } from './tuskChange';
import { OWN_FRAGMENT, OWN_FRAGMENT_PARS, OWN_LIGHT, OWN_VERTEX, OWN_VERTEX_PARS, type OwnView } from './ownView';
import { WARD, WARD_PARS, wardOf, wardUniforms } from './ward';

// The move between a hunter and their animal. The rules switch at once, so the controls answer straight away.
// What is drawn takes a moment longer: the hunter leads into the animal's shape, the two swap inside a flash
// of light while they match, and the animal carries the motion through.

export interface Change {
  /** 0 as the hunter, 1 as the animal. */
  amount: number;
  /** 0 when it began on the ground, 1 in the air, where it is more acrobatic. */
  air: number;
  /** The way they tumble over: right and back, as a direction in their own space. Zero when they were not moving. */
  tumble: { x: number; z: number };
  /** 1 when they are heading forwards. Kestrel then leaps with open arms. */
  leap: number;
  /** 1 when changing back in the air without heading to a side. Kestrel's bird then dives, and she flips out of it. */
  dive: number;
  /** 1 when Tusk goes over in the air instead of pouncing: he was off the ground already, or is heading backwards. */
  flip: number;
  /** 1 when Tusk jumps from a run. It takes a moment to change, so that setting off late doesn't jerk him. */
  run: number;
  /** 1 when it began as the animal, and 0 when it began as the hunter. */
  back: number;
}

export const newChange = (): Change => ({ amount: 0, air: 0, tumble: { x: 0, z: 0 }, leap: 0, dive: 0, flip: 0, run: 0, back: 0 });

/** Seconds to turn into the animal, and back. Kestrel's take a little longer, so her feathers can be seen to open one by one. */
const INTO: Record<HunterId, number> = { kestrel: 0.74, tusk: 0.8 }, BACK: Record<HunterId, number> = { kestrel: 0.58, tusk: 0.62 }, LEAP = 0.8, DIVE = 0.74;
/** Both are drawn for a moment around the middle, one crumbling away while the other forms. */
const HUNTER_UNTIL = 0.66, ANIMAL_FROM = 0.4;

/** A smooth step from 0 to 1 while t goes between two values. */
export const ease = (t: number, from: number, to: number) => THREE.MathUtils.smoothstep(t, from, to);
/** A smooth rise and fall between two values, highest in the middle. */
export const swell = (t: number, from: number, to: number) => Math.sin(THREE.MathUtils.clamp((t - from) / (to - from), 0, 1) * Math.PI);

export const hunterShows = (change: Change) => change.amount < HUNTER_UNTIL;
export const animalShows = (change: Change) => change.amount > ANIMAL_FROM;
/** How much of each has crumbled away, 0 to 1. The new shape is nearly whole before the old one starts to go. */
export const hunterGone = (change: Change) => ease(change.amount, 0.48, HUNTER_UNTIL);
export const animalGone = (change: Change) => 1 - ease(change.amount, ANIMAL_FROM, 0.58);

/** Slower than this, they change without a tumble. */
const TUMBLE_SPEED = 2;
/** Room they need on the side they tumble towards. */
const TUMBLE_ROOM = 0.95;

/** The way to tumble for a velocity in their own space, where -z is forward. */
function tumbleFor(drift: { x: number; z: number }, space: Space): Change['tumble'] {
  const speed = Math.hypot(drift.x, drift.z), x = drift.x / speed, z = drift.z / speed;
  if (speed < TUMBLE_SPEED || (x > 0.4 && space.right < TUMBLE_ROOM) || (x < -0.4 && space.left < TUMBLE_ROOM)) return { x: 0, z: 0 };
  return { x, z };
}

const backTime = (change: Change, hunter: HunterId) => (change.dive && hunter === 'kestrel' ? DIVE : BACK[hunter]);

/** Moves a change along. Returns true at the moment the two swap, or when Tusk comes down on the ground. `drift` is their velocity in their own space. */
export function advance(change: Change, hunter: HunterId, inForm: boolean, grounded: boolean, drift: { x: number; z: number }, space: Space, dt: number): boolean {
  const goal = inForm ? 1 : 0;
  const before = change.amount;
  // The way is chosen as it begins, and kept if they turn back halfway. Setting off just after the button still counts.
  if (before === 1 - goal || (inForm && before < 0.12 && !change.flip && !change.leap && !change.tumble.x && !change.tumble.z)) {
    change.tumble = tumbleFor(drift, space);
    change.leap = drift.z < -TUMBLE_SPEED && -drift.z > Math.abs(drift.x) * 0.5 ? 1 : 0;
    change.dive = !inForm && !grounded && (!change.tumble.x || Math.abs(change.tumble.x) < 0.8) ? 1 : 0;
    // Turning back into the hunter plays the change in reverse, so the tumble has to be reversed to go the same way.
    if (!inForm) change.tumble = { x: -change.tumble.x, z: -change.tumble.z };
  }
  const run = change.tumble.x || change.tumble.z ? 1 : 0;
  if (before === 1 - goal) {
    change.back = 1 - goal;
    change.flip = !grounded || drift.z / Math.hypot(drift.x, drift.z) > 0.6 && run ? 1 : 0;
    change.run = run;
  } else change.run += (run - change.run) * (1 - Math.exp(-dt * 16));
  if (before === goal) {
    change.air = grounded ? 0 : 1;
    return false;
  }
  // Jumping just after pressing the button still counts as being in the air.
  if (!grounded && Math.abs(before - goal) > 0.7) change.air += (1 - change.air) * (1 - Math.exp(-dt * 20));
  change.amount = inForm ? Math.min(1, before + dt / (change.leap && hunter === 'kestrel' ? LEAP : INTO[hunter])) : Math.max(0, before - dt / backTime(change, hunter));
  const lands = change.back ? 1 - AIRBORNE.back.down : AIRBORNE.into.down;
  const middle = hunter === 'tusk' && change.air < 0.5 ? lands : (HUNTER_UNTIL + ANIMAL_FROM) / 2;
  return before < middle !== change.amount < middle;
}

/** Seconds the whole change takes. */
export const timeOf = (change: Change, hunter: HunterId) => (change.back ? backTime(change, hunter) : INTO[hunter]);

/** Seconds until Tusk leaves the ground as he changes, and until he is back on it. */
export function jumpTimes(inForm: boolean): { off: number; down: number } {
  const { off, down } = AIRBORNE[inForm ? 'into' : 'back'], time = (inForm ? INTO : BACK).tusk;
  return { off: off * time, down: down * time };
}

/** Seconds until someone turning back is wholly a hunter again. */
export const untilHunter = (change: Change, hunter: HunterId) => change.amount * backTime(change, hunter);

/** Where the middle of the body is during a change, and how it is turned. */
export interface Path {
  height: number;
  /** Upright is 0, lying forwards along the ground is a quarter turn below that. */
  pitch: number;
  /** Turn about the length of the body. */
  roll: number;
  /** A full turn head over heels in the direction they move. */
  spin: THREE.Quaternion;
  size: number;
  /** How brightly the body shines. */
  shine: number;
}

/** How high the middle of each hunter and animal is when standing. */
const MIDDLE: Record<HunterId, { hunter: number; animal: number }> = {
  kestrel: { hunter: 0.98, animal: 0.5 },
  tusk: { hunter: 0.95, animal: 0.55 },
};

export function pathOf(hunter: HunterId, change: Change): Path {
  const { amount: t, air, tumble, leap, dive } = change;
  const { lerp } = THREE.MathUtils;
  const shine = 0.55 * Math.max(0, 1 - Math.abs(t - 0.53) / 0.24) ** 1.2;
  if (hunter === 'tusk') return pathOfTusk(change, shine);
  const from = MIDDLE[hunter].hunter, to = MIDDLE[hunter].animal;
  // Turning about this axis tips the head over in the direction of travel: a somersault ahead or back, a cartwheel to the side.
  // Kestrel never flips forwards. Heading diagonally ahead, her leap turns into a roll to that side.
  const leaps = leap > 0;
  const x = leaps ? (Math.abs(tumble.x) > 0.4 ? Math.sign(tumble.x) : 0) : tumble.x, z = leaps ? 0 : tumble.z;
  const moving = x || z ? 1 : 0, axis = new THREE.Vector3(z, 0, -x);
  const turnOver = (from: number, to: number) => new THREE.Quaternion().setFromAxisAngle(axis, moving * Math.PI * 2 * ease(t, from, to));
  if (dive) {
    // Played from 1 to 0: the bird hops up, tips nose down into a dive, and she carries the turn on until she is upright.
    const back = 1 - t;
    return {
      height: lerp(to, from, ease(back, 0.1, 0.8)) + swell(back, 0, 0.85) * 0.42,
      pitch: -(Math.PI / 2) - Math.PI * 1.5 * (0.55 * ease(back, 0.04, 0.92) + 0.45 * ease(back, 0.2, 0.92)),
      roll: 0,
      spin: new THREE.Quaternion(),
      size: lerp(1, 0.78, ease(t, 0.25, 0.58)),
      shine,
    };
  }
  if (leaps) {
    // She springs up with her chest lifted and her arms opening wide, hangs there, and tips forwards into the glide.
    return {
      height: lerp(from, to, ease(t, 0.35, 1)) - swell(t, 0, 0.16) * 0.1 * (1 - air) + swell(t, 0.06, 1) * lerp(0.72, 0.4, air),
      pitch: -(Math.PI / 2) * ease(t, 0.26, 0.74) + swell(t, 0.04, 0.4) * 0.16,
      roll: 0,
      spin: turnOver(0.14, 0.94),
      size: lerp(1, 0.78, ease(t, 0.3, 0.6)),
      shine,
    };
  }
  // She dips, springs up and levels out into a glide, tumbling the way she moves. In the air without moving she spirals.
  return {
    height: lerp(from, to, ease(t, 0.3, 1)) - swell(t, 0, 0.28) * 0.16 * (1 - air) + swell(t, 0.15, 1) * lerp(0.55 + 0.2 * moving, 0.25, air),
    pitch: -(Math.PI / 2) * ease(t, 0.16, 0.58) + swell(t, 0, 0.22) * 0.12 + swell(t, 0.5, 1) * 0.35 * (1 - air),
    roll: air * (1 - moving) * Math.PI * 2 * ease(t, 0.12, 0.96),
    spin: turnOver(0.1, 0.94),
    size: lerp(1, 0.78, ease(t, 0.25, 0.58)),
    shine,
  };
}

const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3(0, 0, -1);
const twist = new THREE.Quaternion();

/** Puts an upright hunter on the path, turning about their middle. `lean` and `bob` come from walking. */
export function carryHunter(group: THREE.Object3D, hunter: HunterId, path: Path, lean = 0, bob = 0): void {
  group.quaternion.setFromAxisAngle(RIGHT, path.pitch + lean).multiply(twist.setFromAxisAngle(UP, path.roll)).premultiply(path.spin);
  group.scale.setScalar(path.size);
  group.position.set(0, -MIDDLE[hunter].hunter * path.size, 0).applyQuaternion(group.quaternion);
  group.position.y += path.height + bob;
}

/** Puts an animal on the path. `middle` is how high its middle is in its own model. */
export function carryAnimal(group: THREE.Object3D, path: Path, middle: number, lean = 0, bob = 0): void {
  group.quaternion.setFromAxisAngle(RIGHT, path.pitch + Math.PI / 2 + lean).multiply(twist.setFromAxisAngle(AHEAD, path.roll)).premultiply(path.spin);
  group.position.set(0, -middle, 0).multiply(group.scale).applyQuaternion(group.quaternion);
  group.position.y += path.height + bob;
}

// Cells of a few centimetres in the body's own rest shape, so the pattern stays on the body while it moves.
const MELT = /* glsl */ `
uniform float uMelt;
uniform vec3 uMeltColor;
uniform vec4 uWound;
varying vec3 vMelt, vMeltSeen;
float meltHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float meltNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(meltHash(i), meltHash(i + vec3(1, 0, 0)), f.x), mix(meltHash(i + vec3(0, 1, 0)), meltHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(meltHash(i + vec3(0, 0, 1)), meltHash(i + vec3(1, 0, 1)), f.x), mix(meltHash(i + vec3(0, 1, 1)), meltHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

const SPELLED = /* glsl */ `
uniform vec4 uLamp;
uniform vec3 uLampColor;
uniform float uSpared;
// How much of a spell's light they get. The soft light of a spell that waits in a hand is there all the time, so it leaves them their own colours.
float spelled(float far, float soft) { return mix(1.0, min(1.0, 0.1 + far * 0.35), max(uSpared, soft)) * (1.0 - 0.6 * soft); }`;

/** Makes everything in a group shine in one colour, whatever its own surfaces look like, and crumble away in patches. */
export class Shine {
  private surfaces: { material: THREE.MeshStandardMaterial; color: THREE.Color; strength: number }[] = [];
  private color: THREE.Color;
  private shown = 0;
  /** What stopped casting a shadow because most of the body is gone. */
  private shadows?: THREE.Object3D[];
  private melt = { value: 0 };
  /** Where a final blow landed, as seen from the camera. The last number is 1 while there is one. */
  private wound = { value: new THREE.Vector4() };
  private ward = wardUniforms();
  /** A light that shines on it from close by. The last number of its place is how bright it is. And how much it is spared from others. */
  private near = { uLamp: { value: new THREE.Vector4(0, 0, 0, 0) }, uLampColor: { value: new THREE.Color() }, uSpared: { value: 0 } };

  /** `own` is for a hunter, who can also be seen through their own eyes. */
  constructor(private group: THREE.Object3D, color: number, own?: OwnView) {
    this.color = new THREE.Color(color);
    const seen = new Set<THREE.Material>();
    group.traverse((object) => {
      const material = (object as THREE.Mesh).material;
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) return;
      seen.add(material);
      this.surfaces.push({ material, color: material.emissive.clone(), strength: material.emissiveIntensity });
      this.crumble(material, own?.drawing(object));
    });
  }

  private crumble(material: THREE.MeshStandardMaterial, own?: OwnView['uniforms']): void {
    const before = material.onBeforeCompile, key = material.customProgramCacheKey();
    // What a hunter is spared from is the strong light of a spell within some 1.6 metres.
    material.defines!['SPELL_SHADE(way, i)'] = 'spelled(dot(way, way), min(1.0, spellColor[i].w * 1.18 - 0.41))';
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.ward, this.near);
      shader.uniforms.uMelt = this.melt;
      shader.uniforms.uWound = this.wound;
      shader.uniforms.uMeltColor = { value: this.color };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMelt, vMeltSeen;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvMeltSeen = mvPosition.xyz;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vMelt = position;
          #ifdef USE_INSTANCING
            vMelt += float(gl_InstanceID) * vec3(0.37, 0.61, 0.23);
          #endif`,
        );
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${MELT}${WARD_PARS}${SPELLED}`).replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uMelt > 0.0) {
          float patches = meltNoise(vMelt * 30.0) * 0.6 + meltNoise(vMelt * 75.0) * 0.4;
          float left = patches - (uMelt * 1.1 - 0.05);
          // After a final blow a hole opens there and spreads, until it has reached everything within two metres.
          if (uWound.w > 0.0) left = patches * 0.3 + min(2.0, distance(vMeltSeen, uWound.xyz)) * 0.5 - uMelt * 1.31;
          if (left < 0.0) discard;
          totalEmissiveRadiance += uMeltColor * (1.6 + uWound.w) * (1.0 - smoothstep(0.0, 0.09 + uWound.w * 0.07, left));
        }
        if (uLamp.w > 0.0) {
          vec3 beam = (viewMatrix * vec4(uLamp.xyz, 1.0)).xyz - vMeltSeen;
          float far = dot(beam, beam);
          totalEmissiveRadiance += diffuseColor.rgb * uLampColor * uLamp.w * max(0.0, dot(normal, beam) / sqrt(far) * 0.8 + 0.2) * 0.13 / (0.07 + far);
        }
        ${WARD}`,
      );
      if (!own) return;
      Object.assign(shader.uniforms, own);
      shader.vertexShader = shader.vertexShader
        .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${OWN_VERTEX_PARS}`)
        .replace('#include <skinbase_vertex>', `#include <skinbase_vertex>\n${OWN_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${OWN_FRAGMENT_PARS}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${OWN_FRAGMENT}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${OWN_LIGHT}`);
    };
    material.customProgramCacheKey = () => `${key} melt${own ? ' own' : ''}`;
  }

  private dropShadow(drop: boolean): void {
    for (const object of this.shadows ?? []) object.castShadow = true;
    this.shadows = drop ? [] : undefined;
    this.group.traverse((object) => {
      if (!drop || !object.castShadow) return;
      object.castShadow = false;
      this.shadows!.push(object);
    });
  }

  /**
   * Turns it into light for the `left` seconds in which it can't be hurt. The light burns away from the point `from`
   * to `to`, both as seen from the camera.
   */
  guard(left: number, time: number, from: THREE.Vector3, to: THREE.Vector3): void {
    const { uWardLight, uWardFront, uWardWay, uWardTime } = this.ward, { light, front } = wardOf(left);
    uWardLight.value = light;
    if (!light) return;
    uWardFront.value = front;
    uWardTime.value = time;
    const way = new THREE.Vector3().subVectors(to, from);
    way.divideScalar(way.lengthSq());
    uWardWay.value.set(way.x, way.y, way.z, -way.dot(from));
  }

  /** Something it holds shines on it. */
  lamp(from: THREE.Object3D, color: THREE.Color, strength: number): void {
    const { uLamp, uLampColor } = this.near;
    uLamp.value.w = strength;
    if (!strength) return;
    const { x, y, z } = from.getWorldPosition(new THREE.Vector3());
    uLamp.value.set(x, y, z, strength);
    uLampColor.value.copy(color);
  }

  /** From 0 to 1, for someone who holds a fire so close that its light on the walls would wash out all their colours. Their lamp still shines on them. */
  spare(much: number): void {
    this.near.uSpared.value = much;
  }

  /** `gone` is how much has crumbled away, all over or outwards from `wound`, which is a place as seen from the camera. */
  set(amount: number, gone = 0, wound?: THREE.Vector3): void {
    if (wound) this.wound.value.set(wound.x, wound.y, wound.z, 1);
    else this.wound.value.w = 0;
    this.melt.value = gone;
    if (gone > 0.7 !== !!this.shadows) this.dropShadow(gone > 0.7);
    if (amount === this.shown) return;
    this.shown = amount;
    for (const { material, color, strength } of this.surfaces) {
      material.emissive.copy(color).multiplyScalar(strength).lerp(this.color, amount * 0.85);
      material.emissiveIntensity = 1 + amount * 0.7;
    }
  }
}

import * as THREE from 'three';
import type { HunterId } from '../sim/arsenal';

// The move between a hunter and their animal. The rules switch at once, so the controls answer straight away.
// What is drawn takes a moment longer: the hunter leads into the animal's shape, the two swap inside a flash
// of light while they match, and the animal carries the motion through.

export interface Change {
  /** 0 as the hunter, 1 as the animal. */
  amount: number;
  /** 0 when it began on the ground, 1 in the air, where it is more acrobatic. */
  air: number;
}

/** Seconds to turn into the animal, and back. */
const INTO = 0.62, BACK = 0.5;
/** Both are drawn for a moment around the middle, hidden in the light. */
const HUNTER_UNTIL = 0.56, ANIMAL_FROM = 0.5;

/** A smooth step from 0 to 1 while t goes between two values. */
export const ease = (t: number, from: number, to: number) => THREE.MathUtils.smoothstep(t, from, to);
/** A smooth rise and fall between two values, highest in the middle. */
export const swell = (t: number, from: number, to: number) => Math.sin(THREE.MathUtils.clamp((t - from) / (to - from), 0, 1) * Math.PI);

export const hunterShows = (change: Change) => change.amount < HUNTER_UNTIL;
export const animalShows = (change: Change) => change.amount > ANIMAL_FROM;

/** Moves a change along. Returns true at the moment the two swap. */
export function advance(change: Change, inForm: boolean, grounded: boolean, dt: number): boolean {
  const goal = inForm ? 1 : 0;
  const before = change.amount;
  if (before === goal) {
    change.air = grounded ? 0 : 1;
    return false;
  }
  // Jumping just after pressing the button still counts as being in the air.
  if (!grounded && Math.abs(before - goal) > 0.7) change.air += (1 - change.air) * (1 - Math.exp(-dt * 20));
  change.amount = inForm ? Math.min(1, before + dt / INTO) : Math.max(0, before - dt / BACK);
  const middle = (HUNTER_UNTIL + ANIMAL_FROM) / 2;
  return before < middle !== change.amount < middle;
}

/** Where the middle of the body is during a change, and how it is turned. */
export interface Path {
  height: number;
  /** Upright is 0, lying forwards along the ground is a quarter turn below that. */
  pitch: number;
  /** Turn about the length of the body. */
  roll: number;
  size: number;
  /** How brightly the body shines. */
  shine: number;
}

/** How high the middle of each hunter and animal is when standing. */
const MIDDLE: Record<HunterId, { hunter: number; animal: number }> = {
  kestrel: { hunter: 0.98, animal: 0.42 },
  tusk: { hunter: 0.95, animal: 0.55 },
};

export function pathOf(hunter: HunterId, { amount: t, air }: Change): Path {
  const { lerp } = THREE.MathUtils;
  const from = MIDDLE[hunter].hunter, to = MIDDLE[hunter].animal;
  const shine = Math.max(0, 1 - Math.abs(t - 0.53) / 0.2) ** 1.4;
  if (hunter === 'kestrel') {
    // She dips, springs up and forwards, and levels out into a glide. In the air she spirals once as well.
    return {
      height: lerp(from, to, ease(t, 0.3, 1)) - swell(t, 0, 0.28) * 0.16 * (1 - air) + swell(t, 0.15, 1) * lerp(0.55, 0.25, air),
      pitch: -(Math.PI / 2) * ease(t, 0.16, 0.58) + swell(t, 0, 0.22) * 0.12 + swell(t, 0.5, 1) * 0.35 * (1 - air),
      roll: air * Math.PI * 2 * ease(t, 0.12, 0.96),
      size: lerp(1, 0.78, ease(t, 0.25, 0.58)),
      shine,
    };
  }
  // He rears back and slams down onto his front feet. In the air he tucks up and rolls over forwards.
  return {
    height: lerp(from, to, ease(t, 0.28, 0.6)) + swell(t, 0.05, 0.5) * lerp(0.3, 0.45, air),
    pitch: 0.4 * swell(t, 0, 0.36) * (1 - air) - (Math.PI / 2) * ease(t, 0.24, 0.54) - air * Math.PI * 2 * ease(t, 0.06, 0.92),
    roll: 0,
    size: lerp(1, 0.86, ease(t, 0.25, 0.54)),
    shine,
  };
}

const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3(0, 0, -1);
const twist = new THREE.Quaternion();

/** Puts an upright hunter on the path, turning about their middle. `lean` and `bob` come from walking. */
export function carryHunter(group: THREE.Object3D, hunter: HunterId, path: Path, lean = 0, bob = 0): void {
  group.quaternion.setFromAxisAngle(RIGHT, path.pitch + lean).multiply(twist.setFromAxisAngle(UP, path.roll));
  group.scale.setScalar(path.size);
  group.position.set(0, -MIDDLE[hunter].hunter * path.size, 0).applyQuaternion(group.quaternion);
  group.position.y += path.height + bob;
}

/** Puts an animal on the path. `middle` is how high its middle is in its own model. */
export function carryAnimal(group: THREE.Object3D, path: Path, middle: number, lean = 0, bob = 0): void {
  group.quaternion.setFromAxisAngle(RIGHT, path.pitch + Math.PI / 2 + lean).multiply(twist.setFromAxisAngle(AHEAD, path.roll));
  group.position.set(0, -middle, 0).multiply(group.scale).applyQuaternion(group.quaternion);
  group.position.y += path.height + bob;
}

/** Makes everything in a group shine in one colour, whatever its own surfaces look like. */
export class Shine {
  private surfaces: { material: THREE.MeshStandardMaterial; color: THREE.Color; strength: number }[] = [];
  private color: THREE.Color;
  private shown = 0;

  constructor(group: THREE.Object3D, color: number) {
    this.color = new THREE.Color(color);
    const seen = new Set<THREE.Material>();
    group.traverse((object) => {
      const material = (object as THREE.Mesh).material;
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) return;
      seen.add(material);
      this.surfaces.push({ material, color: material.emissive.clone(), strength: material.emissiveIntensity });
    });
  }

  set(amount: number): void {
    if (amount === this.shown) return;
    this.shown = amount;
    for (const { material, color, strength } of this.surfaces) {
      material.emissive.copy(color).multiplyScalar(strength).lerp(this.color, amount * 0.85);
      material.emissiveIntensity = 1 + amount * 0.7;
    }
  }
}

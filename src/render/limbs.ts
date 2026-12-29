import * as THREE from 'three';
import type { Body } from './body';

// Arms and hands that can be posed the same way whatever body they belong to.

/**
 * How a hand is held, in radians. With everything at zero the arm hangs down, fingers straight, palm to her side.
 * The roll turns the palm back, and the wrist then bends it up to face forward.
 */
export interface HandPose {
  roll: number;
  wrist: number;
  thumb: number;
  index: number;
  middle: number;
  ring: number;
  pinky: number;
  /** Where the magic gathers: 0 is the fingertip, 1 is in front of the palm. */
  palm: number;
}

export const POSE_PARTS = ['roll', 'wrist', 'thumb', 'index', 'middle', 'ring', 'pinky', 'palm'] as const;
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

/** How much each joint of a finger bends, from the knuckle on. */
const CURL = [1, 1.1, 0.7];
/** A thumb is turned this far against the fingers, round its own length and in radians, so that it bends across the palm and not out of it. */
const THUMB = { turned: 1.13, bends: [0.3, 0.8, 0.9] };

const STILL = new THREE.Quaternion();
const TUCK = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
export const DOWN = new THREE.Vector3(0, -1, 0);
export const turn = (x: number, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));

/** Bends are in radians: the upper arm swung forwards, splayed outwards and turned inwards, then the elbow. */
export interface ArmPose {
  swing: number;
  splay: number;
  twist: number;
  elbow: number;
}

/** One arm, posed as if it hung straight down at rest, whatever its real resting pose is. */
export class Arm {
  /** How far the upper arm has turned from hanging straight down. */
  readonly swing = new THREE.Quaternion();
  private bones: Record<'shoulder' | 'upper' | 'lower' | 'hand', THREE.Bone>;
  /** Turns that take each part from its resting pose to hanging straight down with the palm to her side. */
  private hang: Record<'upper' | 'lower' | 'hand', THREE.Quaternion>;
  /** What the thumb turns about on its way to the fingers. */
  private inwards: THREE.Vector3;
  private fingers: { bones: THREE.Bone[]; axis: THREE.Vector3; bends: readonly number[] }[];
  /** The hand's own directions at rest: along the fingers, across towards the thumb, and out of its back. */
  readonly along: THREE.Vector3;
  readonly across: THREE.Vector3;
  readonly back: THREE.Vector3;
  readonly tip = new THREE.Vector3();
  readonly palm = new THREE.Vector3();

  /** `closes` is the furthest that any finger bends, and `tucks` how far the root of the thumb goes over to the fingers in a fist. */
  constructor(body: Body, readonly side: number, private closes = Infinity, private tucks = 0) {
    const s = side > 0 ? 'r' : 'l';
    const bone = (name: string) => body.bones.get(`${name}_${s}`)!;
    const start = (name: string) => body.rest.get(`${name}_${s}`)!.start;
    const way = (from: string, to: string) => start(to).clone().sub(start(from)).normalize();
    this.bones = { shoulder: bone('clavicle'), upper: bone('upperarm'), lower: bone('lowerarm'), hand: bone('hand') };

    const along = way('hand', 'middle_01');
    const across = way('pinky_01', 'index_01').addScaledVector(along, -way('pinky_01', 'index_01').dot(along)).normalize();
    const palm = new THREE.Vector3().crossVectors(across, along).multiplyScalar(side);
    this.along = along;
    this.across = across;
    this.back = palm.clone().negate();
    const frame = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Matrix4().makeBasis(a, b, new THREE.Vector3().crossVectors(a, b));
    const hand = new THREE.Quaternion().setFromRotationMatrix(
      frame(DOWN.clone(), new THREE.Vector3(0, 0, -1)).multiply(frame(along, across).transpose()),
    );
    const upper = new THREE.Quaternion().setFromUnitVectors(way('upperarm', 'lowerarm'), DOWN);
    const lower = new THREE.Quaternion().setFromUnitVectors(way('lowerarm', 'hand'), DOWN);
    // The forearm takes half of the hand's twist, as a real one does.
    const extra = hand.clone().multiply(lower.clone().invert());
    const twist = 2 * Math.atan2(extra.y, extra.w);
    lower.premultiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.atan2(Math.sin(twist), Math.cos(twist)) / 2));
    this.hang = { upper, lower, hand };

    this.fingers = FINGERS.map((name, i) => {
      const parts = [1, 2, 3].map((k) => `${name}_0${k}`), direction = way(parts[0]!, parts[2]!);
      // Which way the soft side faces.
      const pad = i ? palm : palm.clone().applyAxisAngle(direction, -side * THUMB.turned);
      return { bones: parts.map(bone), axis: new THREE.Vector3().crossVectors(direction, pad).normalize(), bends: i ? CURL : THUMB.bends };
    });
    // Out of the palm as well, so that it comes to lie on the fingers.
    this.inwards = way('thumb_01', 'thumb_02').cross(along.clone().addScaledVector(palm, 1.3)).normalize();
    const { start: last, end } = body.rest.get(`index_03_${s}`)!;
    this.tip.copy(end).addScaledVector(end.clone().sub(last).normalize(), 0.012).sub(start('hand'));
    this.palm.copy(along).multiplyScalar(0.05).addScaledVector(palm, 0.04);
  }

  /**
   * `sweep` moves an arm that is held out forwards. `base` turns the whole arm at the shoulder. The shoulder itself can go forwards and up,
   * in radians, which moves the arm but doesn't turn it.
   */
  pose({ swing, splay, twist, elbow }: ArmPose, hand: HandPose, sweep = 0, base = STILL, [ahead, up]: readonly [number, number] = [0, 0]): void {
    const { bones, hang, side } = this;
    this.swing.copy(base).multiply(turn(0, side * sweep)).multiply(turn(swing, 0, side * splay));
    bones.shoulder.quaternion.copy(turn(0, side * ahead, side * up));
    bones.upper.quaternion.copy(bones.shoulder.quaternion).invert().multiply(this.swing).multiply(hang.upper);
    // Half the roll happens in the forearm and half at the wrist.
    const bend = turn(0, side * twist).multiply(turn(elbow)).multiply(turn(0, (side * hand.roll) / 2));
    const parent = hang.upper.clone().invert();
    bones.lower.quaternion.copy(parent).multiply(bend).multiply(hang.lower);
    const wrist = turn(0, (side * hand.roll) / 2).multiply(turn(0, 0, side * hand.wrist));
    bones.hand.quaternion.copy(hang.lower).invert().multiply(wrist).multiply(hang.hand);
    this.fingers.forEach(({ bones: joints, axis, bends }, i) => {
      const curl = Math.min(this.closes, hand[FINGERS[i]!]);
      joints.forEach((joint, k) => joint.quaternion.setFromAxisAngle(axis, curl * bends[k]!));
      if (!i && this.tucks) joints[0]!.quaternion.premultiply(TUCK.setFromAxisAngle(this.inwards, this.tucks * THREE.MathUtils.smoothstep(curl, 0.4, 0.7)));
    });
  }
}

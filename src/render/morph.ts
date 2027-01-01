import * as THREE from 'three';
import type { Body } from './body';
import { type Change, ease } from './change';
import { type Jointed, JOINTS } from './silhouette';

/*
 * Makes a hunter and their animal grow into each other. Both are posed as usual, then each part of one is moved, turned
 * and resized part of the way to the same part of the other: head to head, arm to wing or front leg, and so on. At every
 * moment the two agree on where each part is and how big it is, so there is nothing to see when one takes over from the other.
 */

export type PartName = 'torso' | 'head' | 'tail' | `${'upper' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot'}_${'l' | 'r'}`;

/** A part of a body as a box around it, measured at rest. Its height runs towards the head, or down a limb. */
interface Block {
  bone: string;
  at: [number, number, number];
  /** Width, height and depth. */
  size: [number, number, number];
  /** Turn about the x axis from upright. An animal's back is level, so its torso is turned a quarter forwards. */
  tilt?: number;
}

/** A length of a limb between two points, measured at rest. */
interface Length {
  bone: string;
  from: [number, number, number];
  to: [number, number, number];
  /** Its thickness across and through. */
  size: [number, number];
  /** Which way its flat side faces: an arm that becomes a wing keeps its back to the sky. */
  flat?: boolean;
}

export type Anatomy = Partial<Record<PartName, Block | Length>>;

interface Frame {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  size: THREE.Vector3;
}

const frame = (): Frame => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), size: new THREE.Vector3() });
const X = new THREE.Vector3(1, 0, 0);

type Parts = Record<string, PartName | [PartName, PartName]>;
const HUNTER: Parts = { pelvis: 'torso', clavicle_l: 'torso', clavicle_r: 'torso', mantle_l: 'torso', mantle_r: 'torso', neck_01: ['torso', 'head'], head: 'head' };
for (const s of ['l', 'r'] as const) {
  Object.assign(HUNTER, { [`upperarm_${s}`]: `upper_${s}`, [`lowerarm_${s}`]: `fore_${s}`, [`hand_${s}`]: `hand_${s}`, [`thigh_${s}`]: `thigh_${s}`, [`calf_${s}`]: `shin_${s}`, [`foot_${s}`]: `foot_${s}` });
}
/** The part each of a hunter's bones goes with. Both hunters have the same skeleton. */
export const hunterPart = (bone: string) => HUNTER[bone];

/** How far the two have grown together: 0 for a hunter in their own shape, 1 for an animal in its own. */
export const blendOf = (change: Change) => ease(change.amount, 0.1, 0.96);

/** The part that each joint belongs to: a limb's joint is at its far end, and the chest and the hips are the ends of the torso. */
const JOINT_OF: Record<string, string> = { head: 'head', chest: 'torso', hips: 'torso', knee: 'thigh_', foot: 'shin_', hand: 'fore_' };

/** A joint goes with a bone, somewhere from the start of that. `thick` is half the thickness of the body there. */
interface Joint {
  bone: THREE.Object3D;
  at: THREE.Vector3;
  thick: number;
}

/** A posed skeleton whose parts can be measured and then pulled into other places and sizes. */
export class Morph implements Jointed {
  private raw = new Map<THREE.Object3D, THREE.Matrix4>();
  private frames = new Map<PartName, Frame>();
  private nodes: { node: THREE.Object3D; part: PartName; second?: PartName }[];
  private loose = false;
  private jointed?: Joint[];

  /** `parts` says which part each bone belongs to. Bones it leaves out go with the bone they hang from. */
  constructor(
    private body: Body,
    private anatomy: Anatomy,
    parts: (name: string) => PartName | [PartName, PartName] | undefined,
    /** Things hanging from a bone that go with a different part, such as a skirt that becomes a tail. */
    extra: { node: THREE.Object3D; part: PartName }[] = [],
  ) {
    const known = new Map<THREE.Object3D, { part: PartName; second?: PartName }>();
    // Bones are listed from the root outwards.
    this.nodes = [...body.bones].map(([name, node]) => {
      const own = parts(name), found = own ? (Array.isArray(own) ? { part: own[0], second: own[1] } : { part: own }) : known.get(node.parent!) ?? { part: 'torso' as const };
      known.set(node, found);
      return { node, ...found };
    });
    this.nodes.push(...extra);
    for (const name of Object.keys(anatomy) as PartName[]) this.frames.set(name, frame());
  }

  /** Where its joints are at the moment, for the shade it throws. */
  joints(out: Float32Array, at: number): void {
    this.jointed ??= this.findJoints();
    this.jointed.forEach(({ bone, at: place, thick }, i) => {
      SIZE.copy(place).applyMatrix4(bone.matrixWorld).toArray(out, at + i * 4);
      out[at + i * 4 + 3] = thick * bone.matrixWorld.getMaxScaleOnAxis();
    });
  }

  private findJoints(): Joint[] {
    const { body, anatomy } = this;
    return JOINTS.map((joint) => {
      const side = joint.slice(-2), part = anatomy[JOINT_OF[joint.replace(/_.$/, '')]!.replace('_', side) as PartName]!, at = new THREE.Vector3();
      let thick = 0;
      if ('at' in part) {
        const [wide, high, deep] = part.size;
        thick = joint === 'head' ? (wide + high + deep) / 6 : (wide + deep) / 4;
        at.set(0, joint === 'head' ? 0 : (joint === 'chest' ? 1 : -1) * Math.max(0, high / 2 - thick), 0).applyAxisAngle(X, part.tilt ?? 0).add(SIZE.set(...part.at));
      } else {
        thick = (part.size[0] + part.size[1]) / 4;
        at.set(...part.to);
      }
      return { bone: body.bones.get(part.bone)!, at: at.sub(body.rest.get(part.bone)!.start), thick };
    });
  }

  /** Works out where every part is in the pose the body has now. */
  measure(): ReadonlyMap<PartName, Frame> {
    this.body.root.updateWorldMatrix(true, false);
    for (const { node } of this.nodes) {
      let raw = this.raw.get(node);
      if (!raw) this.raw.set(node, (raw = new THREE.Matrix4()));
      raw.compose(node.position, node.quaternion, node.scale).premultiply(this.raw.get(node.parent!) ?? node.parent!.matrixWorld);
    }
    const lay = new THREE.Matrix4();
    for (const name of ['torso', ...this.frames.keys()] as PartName[]) {
      const part = this.anatomy[name]!, out = this.frames.get(name)!;
      const raw = this.raw.get(this.body.bones.get(part.bone)!)!, start = this.body.rest.get(part.bone)!.start;
      if ('at' in part) {
        lay.makeRotationX(part.tilt ?? 0).setPosition(part.at[0] - start.x, part.at[1] - start.y, part.at[2] - start.z).premultiply(raw);
        lay.decompose(out.at, out.turn, out.size);
        out.size.multiply(SIZE.set(...part.size));
        continue;
      }
      out.at.set(...part.from).sub(start).applyMatrix4(raw);
      DOWN.set(...part.to).sub(start).applyMatrix4(raw).sub(out.at);
      const length = DOWN.length(), thick = Math.cbrt(Math.abs(raw.determinant()));
      DOWN.divideScalar(length);
      const spine = this.frames.get('torso')!.turn;
      if (part.flat) {
        BACK.set(0, 0, 1).applyQuaternion(spine).addScaledVector(DOWN, -DOWN.dot(BACK)).normalize();
        SIDE.crossVectors(DOWN, BACK);
      } else {
        SIDE.copy(X).applyQuaternion(spine).addScaledVector(DOWN, -DOWN.dot(SIDE)).normalize();
        BACK.crossVectors(SIDE, DOWN);
      }
      out.turn.setFromRotationMatrix(lay.makeBasis(SIDE, DOWN, BACK));
      out.size.set(part.size[0] * thick, length, part.size[1] * thick);
    }
    return this.frames;
  }

  /** Pulls every part `amount` of the way to the other body's. Both have to be measured first. */
  meet(other: ReadonlyMap<PartName, Frame>, amount: number): void {
    const pulls = new Map<PartName, THREE.Matrix4>();
    for (const [name, mine] of this.frames) {
      const theirs = other.get(name);
      if (!theirs) continue;
      const ratio = (a: number, b: number) => a * (b / a) ** amount;
      MIDDLE.at.lerpVectors(mine.at, theirs.at, amount);
      MIDDLE.turn.slerpQuaternions(mine.turn, theirs.turn, amount);
      MIDDLE.size.set(ratio(mine.size.x, theirs.size.x), ratio(mine.size.y, theirs.size.y), ratio(mine.size.z, theirs.size.z));
      const pull = new THREE.Matrix4().compose(MIDDLE.at, MIDDLE.turn, MIDDLE.size);
      pulls.set(name, pull.multiply(OWN.compose(mine.at, mine.turn, mine.size).invert()));
    }
    const moved = new Map<THREE.Object3D, THREE.Matrix4>();
    for (const { node, part, second } of this.nodes) {
      const pull = pulls.get(part)!, place = new THREE.Matrix4().copy(pull);
      // A neck lies between two parts and goes halfway with each.
      if (second) pulls.get(second)!.elements.forEach((x, i) => (place.elements[i] = (place.elements[i]! + x) / 2));
      place.multiply(this.raw.get(node)!);
      moved.set(node, place);
      node.matrixAutoUpdate = false;
      node.matrix.copy(moved.get(node.parent!) ?? node.parent!.matrixWorld).invert().multiply(place);
      node.matrixWorldNeedsUpdate = true;
    }
    this.loose = true;
  }

  /** Lets the body have its own proportions again. */
  release(): void {
    if (!this.loose) return;
    for (const { node } of this.nodes) node.matrixAutoUpdate = true;
    this.loose = false;
  }
}

const DOWN = new THREE.Vector3(), BACK = new THREE.Vector3(), SIDE = new THREE.Vector3(), SIZE = new THREE.Vector3();
const MIDDLE = frame(), OWN = new THREE.Matrix4();

/** Runs after both have been posed for the frame. */
export function growTogether(hunter: Morph, animal: Morph, change: Change): void {
  const blend = blendOf(change);
  if (blend <= 0 || blend >= 1) {
    hunter.release();
    animal.release();
    return;
  }
  const mine = hunter.measure(), theirs = animal.measure();
  hunter.meet(theirs, blend);
  animal.meet(mine, 1 - blend);
}

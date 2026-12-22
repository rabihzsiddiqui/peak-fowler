import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { glowSprite, GOLD, HERO, LEATHER, PLAYER_COLOURS, shaded, SKIN, SPELL_COLOURS, surface } from './palette';
import { body, grid, type Slice } from './shape';

// The casting arm seen in first person. Each spell has its own hand gesture, and switching spells
// moves every joint from one gesture to the next.

/** Finger angles in radians. Curl bends towards the palm, spread leans away from the middle finger. */
interface Finger {
  curl: [number, number, number];
  spread: number;
}

interface Gesture {
  /** Wrist rotation. With none, the palm faces down and the fingers point forward. */
  wrist: [number, number, number];
  offset: [number, number, number];
  fingers: [Finger, Finger, Finger, Finger]; // index to little finger
  thumb: { out: number; up: number; curl: number };
  /** Where the magic gathers, relative to the wrist. Without one, it is the tip of the index finger. */
  focus?: [number, number, number];
  /** How casting moves the hand, at full strength. */
  cast: { tilt: number; push: number; open: number };
}

const finger = (a: number, b: number, c: number, spread = 0): Finger => ({ curl: [a, b, c], spread });

const GESTURES: Record<SpellId, Gesture> = {
  // One finger points at the target.
  bolt: {
    wrist: [0.1, 0.1, -0.5],
    offset: [0, 0, 0],
    fingers: [finger(-0.02, 0.06, 0.05), finger(1.2, 1.5, 0.75, 0.02), finger(1.32, 1.55, 0.8), finger(1.38, 1.55, 0.8, -0.05)],
    thumb: { out: 0.6, up: -0.35, curl: 0.45 },
    cast: { tilt: 0.3, push: 0.05, open: 0 },
  },
  // The palm turns up and cups a flame, then throws it.
  ember: {
    wrist: [0.25, -0.15, -2.95],
    offset: [-0.02, -0.035, -0.02],
    fingers: [finger(0.3, 0.45, 0.35, 0.2), finger(0.25, 0.4, 0.35, 0.05), finger(0.32, 0.46, 0.35, -0.09), finger(0.42, 0.5, 0.35, -0.26)],
    thumb: { out: 0.95, up: -0.5, curl: 0.3 },
    focus: [0, -0.1, -0.1],
    cast: { tilt: -0.7, push: -0.13, open: 1 },
  },
  // An open hand held up, palm to the enemy, fingers wide.
  ray: {
    wrist: [1.3, 0.1, 0.12],
    offset: [-0.01, -0.07, -0.02],
    fingers: [finger(0, 0.08, 0.06, 0.26), finger(-0.05, 0.05, 0.05, 0.07), finger(0.02, 0.1, 0.07, -0.13), finger(0.1, 0.14, 0.1, -0.36)],
    thumb: { out: 1, up: -0.1, curl: 0.15 },
    focus: [0, -0.09, -0.15],
    cast: { tilt: 0.12, push: 0.07, open: 0.3 },
  },
};

const FINGERS = [
  { x: -0.0255, z: -0.089, lengths: [0.044, 0.029, 0.021], width: 0.0084 },
  { x: -0.0085, z: -0.094, lengths: [0.049, 0.033, 0.022], width: 0.0086 },
  { x: 0.0085, z: -0.091, lengths: [0.045, 0.031, 0.022], width: 0.0082 },
  { x: 0.024, z: -0.083, lengths: [0.035, 0.022, 0.019], width: 0.0072 },
];

/** Hand and forearm shapes. Tusk's hand is the same hand, only heavier. */
const HANDS: Record<HunterId, { thick: number; nail: number }> = {
  kestrel: { thick: 1, nail: HERO.blue },
  tusk: { thick: 1.4, nail: 0x4b382c },
};

/** A body shape laid along -z, with its first number as the distance forward. */
const along = (slices: Slice[], around = 20) => body(slices, around).rotateX(-Math.PI / 2);

const ROWS = 26, AROUND = 14;

/**
 * A finger: joints that bend, and one smooth skin laid over them each frame so no seams show.
 * `axis` is the direction the joints bend around.
 */
class Digit {
  readonly joints: THREE.Group[];
  readonly mesh: THREE.Mesh;
  private end = new THREE.Object3D();
  private axis: THREE.Vector3;

  constructor(lengths: number[], private width: number, axis: 'x' | 'y', skin: THREE.Material, nail: THREE.Material) {
    this.axis = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, 0);
    this.joints = lengths.map(() => new THREE.Group());
    this.joints.slice(1).forEach((joint, i) => {
      joint.position.z = -lengths[i]!;
      this.joints[i]!.add(joint);
    });
    const last = this.joints.at(-1)!;
    const front = width * 0.62;
    this.end.position.z = -lengths.at(-1)! - front * 0.4;
    const plate = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10).scale(front * 0.72, front * 0.28, front * 1.45), nail);
    plate.position.set(0, front * 0.8, this.end.position.z + front * 0.1);
    plate.rotation.x = -0.1;
    last.add(this.end, plate);
    this.mesh = shaded(new THREE.Mesh(grid(AROUND, ROWS, () => {}), skin));
    this.mesh.frustumCulled = false;
  }

  /** Lays the skin along the joints. The joints and the skin share a parent, whose matrix must be up to date. */
  wrap(toParent: THREE.Matrix4): void {
    const bones = [...this.joints, this.end].map((bone) => bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(toParent));
    // Start inside the hand, so the knuckle grows out of it.
    const first = bones[0]!.clone().addScaledVector(bones[1]!.clone().sub(bones[0]!).setY(0).normalize(), -this.width);
    const side = this.axis.clone().transformDirection(this.joints[0]!.matrix);
    const path = [first, ...bones];
    const position = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const at = new THREE.Vector3(), along = new THREE.Vector3(), up = new THREE.Vector3(), point = new THREE.Vector3();
    for (let row = 0; row <= ROWS; row++) {
      const t = row / ROWS;
      bend(path, t, at, along);
      up.crossVectors(side, along).normalize();
      const tip = Math.max(0, (t - 0.9) / 0.1);
      const knuckles = 1 + 0.05 * Math.cos(t * (path.length - 1) * Math.PI * 2);
      const radius = this.width * (1 - 0.38 * t) * knuckles * Math.sqrt(1 - tip * tip * 0.999);
      at.addScaledVector(along, tip * this.width * 0.35);
      for (let i = 0; i <= AROUND; i++) {
        const angle = (i / AROUND) * Math.PI * 2;
        point.copy(at).addScaledVector(side, Math.cos(angle) * radius).addScaledVector(up, Math.sin(angle) * radius);
        position.setXYZ(row * (AROUND + 1) + i, point.x, point.y, point.z);
      }
    }
    position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

/** A point on a path of straight pieces whose corners are rounded off, and the direction there. */
function bend(path: THREE.Vector3[], t: number, at: THREE.Vector3, along: THREE.Vector3): void {
  const pieces = path.length - 1;
  const p = Math.min(pieces - 1e-6, t * pieces);
  const corner = Math.round(p);
  const reach = 0.36;
  const i = Math.floor(p);
  at.lerpVectors(path[i]!, path[i + 1]!, p - i);
  along.subVectors(path[i + 1]!, path[i]!).normalize();
  if (corner === 0 || corner === pieces || Math.abs(p - corner) > reach) return;
  const from = path[corner]!.clone().lerp(path[corner - 1]!, reach), to = path[corner]!.clone().lerp(path[corner + 1]!, reach);
  const k = (p - corner + reach) / (2 * reach);
  const a = from.clone().lerp(path[corner]!, k), b = path[corner]!.clone().lerp(to, k);
  at.lerpVectors(a, b, k);
  along.subVectors(b, a).normalize();
}

export class CastingArm {
  readonly group = new THREE.Group();
  private hand = new THREE.Group();
  private fingers: Digit[];
  private thumb: Digit;
  private tip = new THREE.Object3D();
  private magic = new THREE.Group();
  private halo = glowSprite(0xffffff, 1);
  private core = glowSprite(0xffffff, 1);
  private motes = Array.from({ length: 5 }, () => glowSprite(0xffffff, 0.012));
  private light = new THREE.PointLight(0xffffff, 0, 1.2, 1.6);
  private pose = { ...structuredClone(GESTURES.bolt), focus: [0, 0, -0.2] };
  private kick = 0;
  private recoil = 0;
  private flash = 0;
  private time = 0;

  constructor(hunter: HunterId) {
    const { thick, nail: nailColour } = HANDS[hunter];
    const skin = surface(SKIN[hunter], { roughness: 0.5, rim: 0.7 });
    const nail = surface(nailColour, { roughness: 0.2, rim: 0.4 });
    this.group.add(this.hand);
    this.group.scale.set(thick, thick, 1);

    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = shaded(new THREE.Mesh(geometry, material));
      parent.add(mesh);
      return mesh;
    };
    add(this.group, along([[-0.42, 0.05, 0.047], [-0.28, 0.046, 0.043], [-0.14, 0.036, 0.032], [-0.03, 0.0255, 0.0215], [0.004, 0.0225, 0.0198], [0.02, 0.012, 0.012], [0.024, 0, 0]]), skin);
    if (hunter === 'kestrel') this.dressHero(add);
    else this.dressTusk(add);

    // The back of the hand: narrow at the wrist, widest just before the knuckles.
    add(this.hand, along([[-0.026, 0, 0], [-0.02, 0.014, 0.013], [-0.004, 0.0222, 0.0196], [0.016, 0.0245, 0.017], [0.045, 0.031, 0.0155], [0.078, 0.0335, 0.0125], [0.096, 0.029, 0.0085], [0.103, 0.006, 0.002]], 24), skin);
    this.fingers = FINGERS.map((f) => {
      const digit = new Digit(f.lengths, f.width, 'x', skin, nail);
      digit.joints[0]!.position.set(f.x, 0.001, f.z);
      return digit;
    });
    this.thumb = new Digit([0.036, 0.03, 0.021], 0.0105, 'y', skin, nail);
    this.thumb.joints[0]!.position.set(-0.02, -0.005, -0.024);
    for (const digit of [...this.fingers, this.thumb]) this.hand.add(digit.joints[0]!, digit.mesh);
    this.tip.position.z = -FINGERS[0]!.lengths[2]! - 0.012;
    this.fingers[0]!.joints[2]!.add(this.tip);

    this.magic.add(this.halo, this.core, this.light, ...this.motes);
    this.hand.add(this.magic);
  }

  /** Bare arm, a gold band with a gem at the wrist, and violet cloth falling from the elbow. */
  private dressHero(add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => THREE.Mesh): void {
    const gold = surface(HERO.gold, { metalness: 0.8, roughness: 0.3 });
    const blue = surface(HERO.blue, { roughness: 0.45 });
    const { group } = this;
    add(group, along([[-0.1, 0.0365, 0.0325], [-0.095, 0.0375, 0.0335], [-0.05, 0.031, 0.0265], [-0.045, 0.03, 0.0255]]), blue);
    for (const [z, r] of [[0.1, 0.0365], [0.046, 0.0302]] as const) {
      add(group, new THREE.TorusGeometry(r, 0.0026, 8, 32).scale(1, 0.88, 1), gold).position.z = z;
    }
    const gem = add(group, new THREE.OctahedronGeometry(1, 0).scale(0.0085, 0.005, 0.015), surface(HERO.gem, { flat: true, roughness: 0.1, glow: 0.8 }));
    gem.position.set(0, 0.032, 0.073);
    for (const s of [-1, 1]) {
      for (const e of [-1, 1]) {
        const bar = add(group, new THREE.BoxGeometry(0.0025, 0.0025, 0.021), gold);
        bar.position.set(s * 0.0055, 0.0315, 0.073 + e * 0.0095);
        bar.rotation.y = -s * e * 0.52;
      }
    }
    // A pointed cuff: long underneath, short on top.
    const violet = surface(HERO.violet, { roughness: 0.6, doubleSided: true, rim: 0.9 });
    const sleeve = new THREE.CylinderGeometry(0.056, 0.115, 0.36, 36, 10, true).rotateX(-Math.PI / 2).translate(0, 0, 0.4);
    const pos = sleeve.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const angle = Math.atan2(pos.getX(i), pos.getY(i));
      const near = 1 - (pos.getZ(i) - 0.22) / 0.36;
      const fold = 1 + Math.sin(angle * 9) * 0.05;
      pos.setXYZ(i, pos.getX(i) * fold, pos.getY(i) * fold, pos.getZ(i) + (Math.cos(angle) + 0.2) * 0.05 * near);
    }
    sleeve.computeVertexNormals();
    add(group, sleeve, violet);
  }

  private dressTusk(add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => THREE.Mesh): void {
    const leather = surface(LEATHER, { roughness: 0.8 });
    const gold = surface(GOLD, { metalness: 0.7, roughness: 0.4 });
    add(this.group, along([[-0.2, 0.05, 0.046], [-0.12, 0.043, 0.039], [-0.03, 0.033, 0.028]]), leather);
    for (const z of [0.04, 0.1, 0.16]) add(this.group, new THREE.TorusGeometry(0.036 + z * 0.075, 0.004, 6, 24).scale(1, 0.9, 1), gold).position.z = z;
    add(this.group, along([[-0.5, 0.1, 0.1], [-0.3, 0.075, 0.07], [-0.2, 0.056, 0.052]]), surface(PLAYER_COLOURS[0]!));
  }

  cast(strength: number): void {
    this.kick = this.flash = Math.min(1, strength);
  }

  /** Where the magic is, in the space the arm is drawn in. */
  focus(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.magic.getWorldPosition(out);
  }

  update(p: Player, stride: number, aspect: number, dt: number): void {
    this.time += dt;
    // The hand is thrown back a moment after the spell has left it.
    this.kick *= Math.exp(-dt * 11);
    this.recoil += (this.kick - this.recoil) * (1 - Math.exp(-dt * 30));
    this.flash *= Math.exp(-dt * 16);
    const goal = GESTURES[p.spell];
    const ease = 1 - Math.exp(-dt * 16);
    const { pose, recoil } = this;
    blend(pose.wrist, goal.wrist, ease);
    blend(pose.offset, goal.offset, ease);
    pose.cast = goal.cast;
    pose.fingers.forEach((f, i) => {
      blend(f.curl, goal.fingers[i]!.curl, ease);
      f.spread += (goal.fingers[i]!.spread - f.spread) * ease;
    });
    for (const key of ['out', 'up', 'curl'] as const) pose.thumb[key] += (goal.thumb[key] - pose.thumb[key]) * ease;

    const { cast } = pose;
    const breath = Math.sin(this.time * 1.7) * 0.003;
    const shake = p.charge * 0.002;
    this.group.position.set(
      0.165 * Math.min(1, aspect) + pose.offset[0] + Math.sin(stride * 1.3) * 0.006 + (Math.random() - 0.5) * shake,
      -0.115 + pose.offset[1] + breath - Math.abs(Math.cos(stride * 1.3)) * 0.007 + (Math.random() - 0.5) * shake,
      -0.36 + pose.offset[2] + recoil * cast.push + p.charge * 0.03,
    );
    this.group.rotation.set(0.32, 0.28, 0);
    this.hand.rotation.set(pose.wrist[0] - 0.3 + recoil * cast.tilt, pose.wrist[1], pose.wrist[2]);

    pose.fingers.forEach((f, i) => {
      const { joints } = this.fingers[i]!;
      // A little life in the fingers, each slightly out of step.
      const idle = Math.sin(this.time * 2 + i * 0.8) * 0.03;
      const open = 1 - recoil * cast.open * 0.8;
      joints[0]!.rotation.set(-f.curl[0] * open + idle, f.spread, 0, 'YXZ');
      joints[1]!.rotation.x = -f.curl[1] * open;
      joints[2]!.rotation.x = -f.curl[2] * open;
    });
    const [base, middle, end] = this.thumb.joints;
    base!.rotation.set(pose.thumb.up, pose.thumb.out, 0, 'YXZ');
    middle!.rotation.y = -pose.thumb.curl * 0.7;
    end!.rotation.y = -pose.thumb.curl;

    const tip = new THREE.Vector3();
    this.group.updateMatrixWorld(true);
    const toHand = this.hand.matrixWorld.clone().invert();
    for (const digit of [...this.fingers, this.thumb]) digit.wrap(toHand);
    this.tip.getWorldPosition(tip).applyMatrix4(toHand);
    blend(pose.focus, goal.focus ?? tip.toArray(), ease);
    this.magic.position.fromArray(pose.focus);

    const color = SPELL_COLOURS[p.spell];
    const flicker = 1 + Math.sin(this.time * 23) * 0.06 + Math.sin(this.time * 37) * 0.05;
    // The magic flares as it leaves, then gathers again.
    const rest = p.spell === 'ember' ? 0.085 : p.spell === 'ray' ? 0.15 : 0.026;
    const size = (rest * (1 - recoil * 0.7) + p.charge * 0.075) * flicker + this.flash * 0.09;
    this.halo.material.color.set(color);
    this.halo.material.opacity = 0.85;
    this.halo.scale.setScalar(size * 2.4);
    this.core.scale.setScalar(size * 0.9);
    this.light.color.set(color);
    this.light.intensity = (0.05 + p.charge * 0.22 + this.flash * 0.3) * (p.spell === 'bolt' ? 1 : 1.6);
    this.motes.forEach((mote, i) => {
      const angle = this.time * (2.5 + p.charge * 9) + (i * Math.PI * 2) / 5;
      const reach = 0.012 + size * (0.75 - p.charge * 0.25);
      mote.material.color.set(color);
      mote.position.set(Math.cos(angle) * reach, Math.sin(angle * 1.3 + i) * reach * 0.8, Math.sin(angle) * reach);
      mote.scale.setScalar(0.007 + p.charge * 0.008);
    });
  }
}

function blend(from: number[], to: number[], amount: number): void {
  to.forEach((v, i) => (from[i]! += (v - from[i]!) * amount));
}

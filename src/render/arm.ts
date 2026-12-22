import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { GOLD, inked, LEATHER, PLAYER_COLOURS, SKIN, SPELL_COLOURS, tube } from './palette';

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
  /** Where the magic gathers, relative to the wrist. */
  focus: [number, number, number];
  /** How casting moves the hand, at full strength. */
  cast: { tilt: number; push: number; open: number };
}

const finger = (a: number, b: number, c: number, spread = 0): Finger => ({ curl: [a, b, c], spread });

const GESTURES: Record<SpellId, Gesture> = {
  // One finger points at the target.
  bolt: {
    wrist: [0.06, 0.08, -0.55],
    offset: [0, 0, 0],
    fingers: [finger(-0.02, 0.04, 0.04), finger(1.45, 1.75, 0.9), finger(1.5, 1.75, 0.9), finger(1.5, 1.7, 0.9)],
    thumb: { out: 0.75, up: 0.55, curl: 0.1 },
    focus: [-0.034, 0.004, -0.255],
    cast: { tilt: 0.45, push: -0.02, open: 0 },
  },
  // The palm turns up and cups a flame, then throws it.
  ember: {
    wrist: [0.25, -0.15, -2.95],
    offset: [-0.02, -0.035, -0.02],
    fingers: [finger(0.35, 0.55, 0.45, 0.22), finger(0.3, 0.5, 0.45, 0.06), finger(0.35, 0.55, 0.45, -0.08), finger(0.45, 0.6, 0.45, -0.26)],
    thumb: { out: 1.05, up: -0.55, curl: 0.35 },
    focus: [0, -0.1, -0.1],
    cast: { tilt: -0.7, push: -0.13, open: 1 },
  },
  // An open hand held up, palm to the enemy, fingers wide.
  ray: {
    wrist: [1.3, 0.1, 0.12],
    offset: [-0.01, -0.07, -0.02],
    fingers: [finger(0.02, 0.08, 0.05, 0.3), finger(-0.02, 0.05, 0.04, 0.08), finger(0.02, 0.08, 0.05, -0.14), finger(0.08, 0.1, 0.08, -0.4)],
    thumb: { out: 1.15, up: -0.05, curl: 0.1 },
    focus: [0, -0.09, -0.17],
    cast: { tilt: 0.12, push: 0.07, open: 0.3 },
  },
};

const FINGERS = [
  { x: -0.034, z: -0.1, lengths: [0.046, 0.032, 0.025], width: 0.0125 },
  { x: -0.011, z: -0.106, lengths: [0.052, 0.036, 0.027], width: 0.013 },
  { x: 0.012, z: -0.103, lengths: [0.048, 0.033, 0.026], width: 0.0125 },
  { x: 0.034, z: -0.095, lengths: [0.037, 0.025, 0.022], width: 0.011 },
];

/** Bones in a chain, each bending from the end of the one before. */
function chain(lengths: number[], width: number, skin: number): THREE.Group[] {
  const joints: THREE.Group[] = [];
  lengths.forEach((length, i) => {
    const joint = new THREE.Group();
    const back = width * (1 - i * 0.1);
    joint.add(inked(tube(back, back * 0.88, length, -length / 2, 6), skin, 0x5a3528));
    if (i) {
      joint.position.z = -lengths[i - 1]! * 0.96;
      joints[i - 1]!.add(joint);
    }
    joints.push(joint);
  });
  return joints;
}

export class CastingArm {
  readonly group = new THREE.Group();
  private hand = new THREE.Group();
  private fingers: THREE.Group[][] = [];
  private thumb: THREE.Group[] = [];
  private magic = new THREE.Group();
  private orb: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private motes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private pose = structuredClone(GESTURES.bolt);
  private recoil = 0;
  private time = 0;

  constructor(hunter: HunterId) {
    const skin = SKIN[hunter];
    const thick = hunter === 'tusk' ? 1.18 : 1;

    // A loose sleeve over a leather bracer, both widening back towards the elbow.
    const sleeve = inked(tube(0.12, 0.075, 0.34, 0.3), PLAYER_COLOURS[0]!);
    const cuff = inked(tube(0.081, 0.081, 0.025, 0.14), GOLD);
    const bracer = inked(tube(0.052, 0.042, 0.11, 0.08), LEATHER);
    this.group.add(sleeve, cuff, bracer, this.hand);
    this.group.scale.set(thick, thick, 1);

    const wrist = inked(tube(0.034, 0.036, 0.05, 0), skin, 0x5a3528);
    const palm = inked(new THREE.BoxGeometry(0.088, 0.032, 0.09).translate(0, 0, -0.06), skin, 0x5a3528);
    this.hand.add(wrist, palm);
    for (const f of FINGERS) {
      const joints = chain(f.lengths, f.width, skin);
      joints[0]!.position.set(f.x, 0, f.z);
      this.hand.add(joints[0]!);
      this.fingers.push(joints);
    }
    this.thumb = chain([0.05, 0.036], 0.015, skin);
    this.thumb[0]!.position.set(-0.036, -0.004, -0.035);
    this.hand.add(this.thumb[0]!);

    const glow = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9 });
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.02, 1), glow());
    this.magic.add(this.orb);
    for (let i = 0; i < 4; i++) {
      const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.006, 0), glow());
      this.motes.push(mote);
      this.magic.add(mote);
    }
    this.hand.add(this.magic);
  }

  cast(strength: number): void {
    this.recoil = Math.min(1, strength);
  }

  update(p: Player, stride: number, aspect: number, dt: number): void {
    this.time += dt;
    this.recoil *= Math.exp(-dt * 9);
    const goal = GESTURES[p.spell];
    const ease = 1 - Math.exp(-dt * 16);
    const { pose, recoil } = this;
    blend(pose.wrist, goal.wrist, ease);
    blend(pose.offset, goal.offset, ease);
    blend(pose.focus, goal.focus, ease);
    pose.cast = goal.cast;
    pose.fingers.forEach((f, i) => {
      blend(f.curl, goal.fingers[i]!.curl, ease);
      f.spread += (goal.fingers[i]!.spread - f.spread) * ease;
    });
    for (const key of ['out', 'up', 'curl'] as const) pose.thumb[key] += (goal.thumb[key] - pose.thumb[key]) * ease;

    const { cast } = pose;
    const breath = Math.sin(this.time * 1.7) * 0.003;
    const shake = p.charge * 0.0025;
    this.group.position.set(
      0.17 * Math.min(1, aspect) + pose.offset[0] + Math.sin(stride * 1.3) * 0.006 + (Math.random() - 0.5) * shake,
      -0.125 + pose.offset[1] + breath - Math.abs(Math.cos(stride * 1.3)) * 0.007 + (Math.random() - 0.5) * shake,
      -0.4 + pose.offset[2] + recoil * cast.push + p.charge * 0.03,
    );
    this.group.rotation.set(0.32, 0.28, 0);
    this.hand.rotation.set(pose.wrist[0] - 0.3 + recoil * cast.tilt, pose.wrist[1], pose.wrist[2]);

    pose.fingers.forEach((f, i) => {
      const joints = this.fingers[i]!;
      // A little life in the fingers, each slightly out of step.
      const idle = Math.sin(this.time * 2 + i * 0.8) * 0.03;
      const open = 1 - recoil * cast.open * 0.8;
      joints[0]!.rotation.set(-f.curl[0] * open + idle, f.spread, 0, 'YXZ');
      joints[1]!.rotation.x = -f.curl[1] * open;
      joints[2]!.rotation.x = -f.curl[2] * open;
    });
    this.thumb[0]!.rotation.set(pose.thumb.up, pose.thumb.out, 0, 'YXZ');
    this.thumb[1]!.rotation.y = -pose.thumb.curl;

    this.magic.position.set(...pose.focus);
    const color = SPELL_COLOURS[p.spell];
    const flicker = 1 + Math.sin(this.time * 23) * 0.08 + Math.sin(this.time * 37) * 0.06;
    // The magic is spent by a cast, then gathers again.
    const size = (p.spell === 'ember' ? 1.35 : p.spell === 'ray' ? 3.4 : 0.55) * (1 - recoil * 0.85) + p.charge * 1.5;
    this.orb.material.color.set(color);
    this.orb.scale.setScalar(size * flicker);
    this.orb.rotation.y = this.time * 3;
    this.motes.forEach((mote, i) => {
      const angle = this.time * (3 + p.charge * 9) + (i * Math.PI) / 2;
      const reach = 0.026 + size * 0.016;
      mote.material.color.set(color);
      mote.position.set(Math.cos(angle) * reach, Math.sin(angle * 1.3 + i) * reach * 0.6, Math.sin(angle) * reach);
      mote.rotation.set(angle, angle, 0);
    });
  }
}

function blend(from: number[], to: number[], amount: number): void {
  to.forEach((v, i) => (from[i]! += (v - from[i]!) * amount));
}

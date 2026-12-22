import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { openHand } from './figure';
import { Hand } from './hand';
import { glowSprite, GOLD, HERO, LEATHER, PLAYER_COLOURS, shaded, SKIN, SPELL_COLOURS, surface } from './palette';
import { body, type Slice } from './shape';

// The casting arm seen in first person. Each spell has its own hand gesture, and switching spells
// moves every joint from one gesture to the next.

/** Finger angles in radians. Curl bends towards the palm, spread leans away from the middle finger. */
interface Finger {
  curl: [number, number, number];
  spread: number;
}

interface Gesture {
  /** How the wrist bends: up, then towards the thumb. */
  wrist: [number, number];
  /** Turns the forearm. With none the palm faces down. */
  roll: number;
  offset: [number, number, number];
  digits: [Finger, Finger, Finger, Finger, Finger]; // thumb to little finger
  /** Where the magic gathers, relative to the wrist. Without one, it is the tip of the index finger. */
  focus?: [number, number, number];
  /** How big the magic is at rest. */
  glow: number;
  /** How casting moves the hand, at full strength. */
  cast: { tilt: number; push: number; open: number };
}

const finger = (a: number, b: number, c: number, spread = 0): Finger => ({ curl: [a, b, c], spread });

const GESTURES: Record<SpellId, Gesture> = {
  // A relaxed hand, as if resting on a computer mouse. It opens into CHARGED as the spell builds.
  bolt: {
    wrist: [0.6, 0.08],
    roll: 0.05,
    offset: [0, -0.02, 0],
    digits: [finger(0.3, 0.3, 0.35, -0.5), finger(0.2, 0.42, 0.28, 0.06), finger(0.16, 0.44, 0.28, 0.01), finger(0.22, 0.46, 0.3, -0.04), finger(0.3, 0.48, 0.3, -0.1)],
    focus: [-0.012, -0.055, -0.055],
    glow: 0.085,
    cast: { tilt: 0.2, push: 0.05, open: 0.35 },
  },
  // The palm turns up and cups a flame, then throws it.
  ember: {
    wrist: [-0.05, -0.1],
    roll: -2.95,
    offset: [-0.02, -0.035, -0.02],
    digits: [finger(0.1, 0.15, 0.2, -0.1), finger(0.3, 0.4, 0.3, 0.1), finger(0.28, 0.4, 0.3), finger(0.34, 0.44, 0.3, -0.04), finger(0.42, 0.45, 0.3, -0.12)],
    focus: [0, -0.08, -0.075],
    glow: 0.085,
    cast: { tilt: -0.7, push: -0.13, open: 1 },
  },
  // One finger points at the target.
  ray: {
    wrist: [-0.2, 0.1],
    roll: -0.5,
    offset: [0, 0, 0],
    digits: [finger(0.35, 0.35, 0.5, -0.55), finger(-0.02, 0.06, 0.04), finger(1.05, 1.35, 0.7, 0.02), finger(1.2, 1.45, 0.75), finger(1.25, 1.45, 0.75, -0.02)],
    glow: 0.034,
    cast: { tilt: 0.38, push: 0.07, open: 0 },
  },
};

/** Bolt at full charge: an open hand held up, palm to the enemy, fingers wide. */
const CHARGED: Gesture = {
  wrist: [1, 0.1],
  roll: 0.12,
  offset: [-0.01, -0.07, -0.02],
  digits: [finger(-0.1, 0, 0.05, 0.1), finger(-0.02, 0.08, 0.06, 0.14), finger(-0.06, 0.05, 0.05, 0.03), finger(0, 0.1, 0.07, -0.07), finger(0.06, 0.14, 0.1, -0.18)],
  focus: [-0.006, -0.06, -0.06],
  glow: 0.09,
  cast: { tilt: 0.12, push: 0.07, open: 0.3 },
};

/** The same hand serves both hunters. Tusk's is heavier and darker. */
const HANDS: Record<HunterId, { size: number; tint: number; nail: number }> = {
  kestrel: { size: 1, tint: 0xffffff, nail: HERO.blue },
  tusk: { size: 1.2, tint: 0xb07a58, nail: 0x4b382c },
};

/** A body shape laid along -z, with its first number as the distance forward. */
const along = (slices: Slice[], around = 20) => body(slices, around).rotateX(-Math.PI / 2);

export class CastingArm {
  readonly group = new THREE.Group();
  private hand: Hand;
  private magic = new THREE.Group();
  private halo = glowSprite(0xffffff, 1);
  private core = glowSprite(0xffffff, 1);
  private motes = Array.from({ length: 5 }, () => glowSprite(0xffffff, 0.012));
  private light = new THREE.PointLight(0xffffff, 0, 1.2, 1.6);
  private pose = { ...structuredClone(GESTURES.bolt), focus: [0, 0, -0.2] };
  private opened = 0;
  private kick = 0;
  private recoil = 0;
  private flash = 0;
  private time = 0;

  constructor(hunter: HunterId) {
    const { size, tint, nail } = HANDS[hunter];
    this.hand = new Hand(tint, nail);
    this.group.add(this.hand.root);
    this.group.scale.setScalar(size);

    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = shaded(new THREE.Mesh(geometry, material));
      parent.add(mesh);
      return mesh;
    };
    const skin = surface(SKIN[hunter], { roughness: 0.52, rim: 0.35 });
    add(this.hand.root, along([[-0.42, 0.05, 0.047], [-0.28, 0.046, 0.043], [-0.14, 0.036, 0.032], [-0.055, 0.026, 0.022]]), skin);
    if (hunter === 'kestrel') this.dressHero(add);
    else this.dressTusk(add);

    this.magic.add(this.halo, this.core, this.light, ...this.motes);
    this.hand.palm.add(this.magic);
  }

  /** Bare arm, a gold band with a gem at the wrist, and violet cloth falling from the elbow. */
  private dressHero(add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => THREE.Mesh): void {
    const gold = surface(HERO.gold, { metalness: 0.8, roughness: 0.3 });
    const blue = surface(HERO.blue, { roughness: 0.45 });
    const group = this.hand.root;
    add(group, along([[-0.1, 0.0355, 0.0325], [-0.095, 0.0365, 0.0335], [-0.05, 0.0305, 0.0268], [-0.045, 0.0295, 0.0258]]), blue);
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
    add(this.hand.root, along([[-0.2, 0.05, 0.046], [-0.12, 0.043, 0.039], [-0.03, 0.033, 0.028]]), leather);
    for (const z of [0.04, 0.1, 0.16]) add(this.hand.root, new THREE.TorusGeometry(0.036 + z * 0.075, 0.004, 6, 24).scale(1, 0.9, 1), gold).position.z = z;
    add(this.hand.root, along([[-0.5, 0.1, 0.1], [-0.3, 0.075, 0.07], [-0.2, 0.056, 0.052]]), surface(PLAYER_COLOURS[0]!));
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
    // The hand opens as Bolt charges, and closes again a moment after the charge is let go.
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * 6));
    const goal = p.spell === 'bolt' ? mix(GESTURES.bolt, CHARGED, this.opened) : GESTURES[p.spell];
    const ease = 1 - Math.exp(-dt * 16);
    const { pose, recoil } = this;
    blend(pose.wrist, goal.wrist, ease);
    blend(pose.offset, goal.offset, ease);
    pose.cast = goal.cast;
    pose.glow += (goal.glow - pose.glow) * ease;
    pose.roll += (goal.roll - pose.roll) * ease;
    pose.digits.forEach((f, i) => {
      blend(f.curl, goal.digits[i]!.curl, ease);
      f.spread += (goal.digits[i]!.spread - f.spread) * ease;
    });

    const { cast } = pose;
    const breath = Math.sin(this.time * 1.7) * 0.003;
    const shake = p.charge * 0.002;
    this.group.position.set(
      0.165 * Math.min(1, aspect) + pose.offset[0] + Math.sin(stride * 1.3) * 0.006 + (Math.random() - 0.5) * shake,
      -0.115 + pose.offset[1] + breath - Math.abs(Math.cos(stride * 1.3)) * 0.007 + (Math.random() - 0.5) * shake,
      -0.36 + pose.offset[2] + recoil * cast.push + p.charge * 0.03,
    );
    this.group.rotation.set(0.32, 0.28, 0);
    this.hand.root.rotation.z = pose.roll;
    this.hand.palm.rotation.set(pose.wrist[0] + recoil * cast.tilt, pose.wrist[1], 0);

    pose.digits.forEach((f, i) => {
      // A little life in the fingers, each slightly out of step.
      const idle = Math.sin(this.time * 2 + i * 0.8) * 0.03;
      const open = 1 - recoil * cast.open * 0.8;
      this.hand.bend(i, [f.curl[0] * open - idle, f.curl[1] * open, f.curl[2] * open], f.spread);
    });

    const tip = new THREE.Vector3();
    this.group.updateMatrixWorld(true);
    this.hand.palm.worldToLocal(this.hand.tip.getWorldPosition(tip));
    blend(pose.focus, goal.focus ?? tip.toArray(), ease);
    this.magic.position.fromArray(pose.focus);

    const color = SPELL_COLOURS[p.spell];
    const flicker = 1 + Math.sin(this.time * 23) * 0.06 + Math.sin(this.time * 37) * 0.05;
    // The magic flares as it leaves, then gathers again.
    const size = (pose.glow * (1 - recoil * 0.7) + p.charge * 0.075) * flicker + this.flash * 0.09;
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

/** The gesture part of the way from one to another. */
function mix(from: Gesture, to: Gesture, amount: number): Gesture {
  const pose = structuredClone(from);
  const between = (a: number, b: number) => a + (b - a) * amount;
  blend(pose.wrist, to.wrist, amount);
  blend(pose.offset, to.offset, amount);
  if (pose.focus && to.focus) blend(pose.focus, to.focus, amount);
  pose.roll = between(from.roll, to.roll);
  pose.glow = between(from.glow, to.glow);
  pose.digits.forEach((f, i) => {
    blend(f.curl, to.digits[i]!.curl, amount);
    f.spread = between(f.spread, to.digits[i]!.spread);
  });
  pose.cast = { tilt: between(from.cast.tilt, to.cast.tilt), push: between(from.cast.push, to.cast.push), open: between(from.cast.open, to.cast.open) };
  return pose;
}

function blend(from: number[], to: number[], amount: number): void {
  to.forEach((v, i) => (from[i]! += (v - from[i]!) * amount));
}

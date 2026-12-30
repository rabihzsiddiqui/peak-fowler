import * as THREE from 'three';
import birdData from '../assets/bird/bird.bin?inline';
import type { Player } from '../sim/game';
import { Body } from './body';
import { animalGone, carryAnimal, ease, pathOf, Shine } from './change';
import { birdEyeLook } from './face';
import type { Figure, Motion } from './figure';
import { type Anatomy, blendOf, Morph, type PartName } from './morph';
import { inlaid, worn } from './gem';
import { BIRD_FEATHER } from './plumage';
import { painted, recoloured, rehue, shaded, surface } from './palette';

const { lerp, clamp, degToRad, smoothstep } = THREE.MathUtils;

interface Facts {
  /** The long feathers: `turn` is each one's angle from straight back towards the wing tip when the wing is open. */
  fans: { bone: string; side: number; turn: number }[];
  /** Where its gem is, how far that place leans, and how the breast falls away around it (see tools/bake-bird.mjs). */
  jewel: { at: [number, number, number]; lean: number; falls: [number, number, number, number, number] };
}

/** How far each part of a wing turns to fold it, measured from its open position. */
const FOLD = { arm: -0.84, fore: 0.88, hand: -1.25 };
type Part = keyof typeof FOLD;
/** Where a folded wing's feathers point, as an angle from straight back. */
const TUCKED = { t: degToRad(3), s: degToRad(2), p: degToRad(0.5) };
/** Space to keep between a wing tip and a wall. */
const SPARE = 0.05;
/** How far a tucked wing turns down against its side. */
const TUCK_ROLL = -0.95;
/** It only runs on foot in tunnels: where the ceiling is lower over the floor than the first of these, until it is higher than the second. */
const TUNNEL = [1.88, 2] as const;
/**
 * How it shies away from a wall: metres at which it begins and at which it is over the furthest, how far it tilts, how far it
 * rears up before one ahead, and how far it swerves aside and rises meanwhile, so that its lower wing stays off the floor.
 */
const SHY = { from: 1.55, to: 0.5, tilt: 0.95, rear: 0.55, aside: 0.12, rise: 0.27 };
const closeTo = (room: number) => clamp((SHY.from - room) / (SHY.from - SHY.to), 0, 1);
/** How much larger it is than its model. */
const SIZE = 1.3;
/** How high the middle of its body is when it stands. */
const STANDING = 0.285 * SIZE;
/** How far a foot swings ahead and back, and how high it lifts, in a full run. */
const STEP = { swing: 0.13 * SIZE, lift: 0.075 * SIZE };
/** How far its beak is ahead of its middle. */
const BEAK = 0.4 * SIZE;
/** The same for the root of its tail, behind. */
const RUMP = 0.4 * SIZE;
/** Where its feet lie under the tail in flight, measured from the hip, and how far the toes turn back. */
const TRAILING = { down: 0.045, back: 0.235, toes: -2.5 };

/** Its parts, matched with Kestrel's in hero.ts. */
export const ANATOMY: Anatomy = {
  torso: { bone: 'body', at: [0, 0, 0], size: [0.24, 0.47, 0.21], tilt: -Math.PI / 2 },
  head: { bone: 'head', at: [0, 0.045, -0.315], size: [0.17, 0.2, 0.22] },
  tail: { bone: 'tail', at: [0, 0.01, 0.42], size: [0.24, 0.36, 0.06], tilt: -Math.PI / 2 },
};
for (const [s, side] of [['l', -1], ['r', 1]] as const) {
  ANATOMY[`upper_${s}`] = { bone: `arm_${s}`, from: [side * 0.09, 0.047, -0.115], to: [side * 0.205, 0.056, -0.04], size: [0.08, 0.055], flat: true };
  ANATOMY[`fore_${s}`] = { bone: `fore_${s}`, from: [side * 0.205, 0.056, -0.04], to: [side * 0.385, 0.056, -0.15], size: [0.07, 0.045], flat: true };
  ANATOMY[`hand_${s}`] = { bone: `hand_${s}`, from: [side * 0.385, 0.056, -0.15], to: [side * 0.5, 0.05, -0.118], size: [0.06, 0.035], flat: true };
  ANATOMY[`thigh_${s}`] = { bone: `drum_${s}`, from: [side * 0.051, -0.035, 0.055], to: [side * 0.051, -0.16, 0.055], size: [0.07, 0.08] };
  ANATOMY[`shin_${s}`] = { bone: `shank_${s}`, from: [side * 0.051, -0.16, 0.055], to: [side * 0.051, -0.285, 0.055], size: [0.025, 0.03] };
  ANATOMY[`foot_${s}`] = { bone: `foot_${s}`, from: [side * 0.051, -0.285, 0.055], to: [side * 0.051, -0.285, -0.02], size: [0.08, 0.03] };
}
const PARTS: Record<string, PartName> = { body: 'torso', head: 'head', tail: 'tail' };
for (const s of ['l', 'r'] as const) Object.assign(PARTS, { [`arm_${s}`]: `upper_${s}`, [`fore_${s}`]: `fore_${s}`, [`hand_${s}`]: `hand_${s}`, [`drum_${s}`]: `thigh_${s}`, [`shank_${s}`]: `shin_${s}`, [`foot_${s}`]: `foot_${s}` });
const partOf = (bone: string) => PARTS[bone];

const HUE = { h: 0, s: 0, l: 0 }, DYE = new THREE.Color();
/** Changes the feathers' colour around the eyes, but not the grey violet of the lids, which every Kestrel wears. */
const redye = (color: THREE.Color, cloth: number) => color.lerp(rehue(DYE.copy(color), cloth), smoothstep(color.getHSL(HUE, THREE.SRGBColorSpace).s, 0.17, 0.34));

const TURN = new THREE.Quaternion(), ROLL = new THREE.Euler();

interface Wing {
  side: number;
  arm: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  feathers: { bone: THREE.Bone; part: Part; fold: number; outer: number }[];
}

interface Leg {
  side: number;
  drum: THREE.Bone;
  shank: THREE.Bone;
  foot: THREE.Bone;
  hip: THREE.Vector3;
  /** Lengths of the thigh and the shin. */
  upper: number;
  lower: number;
}

/** A value that eases towards its goal without a jolt at either end. */
class Eased {
  private speed = 0;
  constructor(private rate: number, public value = 0) {}

  to(goal: number, dt: number): number {
    const gap = this.value - goal, push = (this.speed + this.rate * gap) * dt, fade = Math.exp(-this.rate * dt);
    this.speed = (this.speed - this.rate * push) * fade;
    this.value = goal + (gap + push) * fade;
    return this.value;
  }
}

/** Fine barbs on both sides of a pale shaft, with a few gaps along the edges. The tip is at the top. */
export function featherTexture(): THREE.Texture {
  return painted(128, 256, (c) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, 128, 256);
    for (const side of [-1, 1]) {
      for (let y = -40; y < 300; y += 3) {
        c.strokeStyle = `rgb(16 20 60 / ${0.1 + ((y * 7 + 400) % 5) * 0.045})`;
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(64, y + 30);
        c.quadraticCurveTo(64 + side * 34, y + 14, 64 + side * 66, y - 18);
        c.stroke();
      }
      for (const y of [70, 132, 171, 214]) {
        c.fillStyle = 'rgb(10 14 50 / 0.5)';
        c.beginPath();
        c.moveTo(64 + side * 64, y - 22 + side * 9);
        c.lineTo(64 + side * 26, y + side * 9);
        c.lineTo(64 + side * 64, y - 16 + side * 9);
        c.fill();
      }
      const edge = c.createLinearGradient(64 + side * 64, 0, 64 + side * 40, 0);
      edge.addColorStop(0, 'rgb(14 18 60 / 0.42)');
      edge.addColorStop(1, 'rgb(14 18 60 / 0)');
      c.fillStyle = edge;
      c.fillRect(0, 0, 128, 256);
    }
    c.fillStyle = 'rgb(20 24 70 / 0.35)';
    c.fillRect(61, 0, 6, 256);
    c.fillStyle = 'rgb(255 255 255 / 0.9)';
    c.fillRect(62.5, 0, 2.5, 256);
  });
}

/** Kestrel's bird: a small falcon with her fringe, her dress and her pendant. It flies wherever it can, tilting away from walls, and tucks its wings in to run through tunnels. */
export class Bird implements Figure {
  readonly group = new THREE.Group();
  private animal = new THREE.Group();
  private bird = new THREE.Group();
  private body = new Body(this.bird, birdData);
  private wings: Wing[];
  private tail: { bone: THREE.Bone; turn: number }[] = [];
  /** How far a wing tip reaches from the middle at each step from open to folded. */
  private reach: number[] = [];
  readonly shine: Shine;
  readonly morph = new Morph(this.body, ANATOMY, partOf);
  private legs: Leg[];
  /** How far it is on foot, from 0 in flight to 1 on the ground. */
  private onFoot = new Eased(19);
  private walking = false;
  private folds = [new Eased(22), new Eased(22)];
  /** How far it tilts away from a wall beside it, above zero with its right wing up, and how far it rears up before one ahead. */
  private tilt = new Eased(9);
  private rear = new Eased(9);
  /** The side it tilts to between two walls. */
  private favours = 1;
  /** How hard it beats its wings, from 0 when gliding low to 1 when it climbs. */
  private effort = new Eased(16);
  private beat = 0;
  /** How far it is through the hard flap that goes with a jump in the air, from 0 to 1. */
  private flap = 1;
  private jumps = 0;
  private step = 0;
  private pace = new Eased(12);
  /** How far its tail is lifted out of the way of a wall behind it, from 0 to 1. */
  private cocked = new Eased(26);
  /** How far it draws back from a wall right in front of it, or forwards from one behind. */
  private back = new Eased(26);

  /** `cloth` is the colour of her alternate look. The markings stay the same. */
  constructor(cloth?: number) {
    this.group.add(this.animal);
    this.animal.add(this.bird);
    this.bird.position.z = 0.07;
    this.animal.scale.setScalar(SIZE);
    const map = featherTexture();
    const looks = {
      plumes: surface(0xffffff, { coloured: true, map, doubleSided: true, roughness: 0.6, rim: 0.22 }),
      dyed: surface(cloth ?? 0x6c38c8, { coloured: true, map, doubleSided: true, roughness: 0.52, rim: 0.3 }),
      horn: surface(0xffffff, { coloured: true, roughness: 0.4, rim: 0.4 }),
      gold: worn(0.32, 0.16),
      eyes: birdEyeLook(),
      lids: surface(0xffffff, { coloured: true, doubleSided: true, roughness: 0.6, rim: 0 }),
    };
    for (const [name, material] of Object.entries(looks)) {
      const shape = this.body.geometry(name);
      const dyed = cloth !== undefined && (name === 'plumes' ? (color: THREE.Color) => rehue(color, cloth) : name === 'lids' && ((color: THREE.Color) => redye(color, cloth)));
      shaded(this.body.wear(dyed ? recoloured(shape, dyed) : shape, material));
    }

    const { fans, jewel } = this.body.facts as Facts;
    const bone = (name: string) => this.body.bones.get(name)!;
    this.wings = [-1, 1].map((side) => {
      const name = side > 0 ? 'r' : 'l';
      const parts = { arm: bone(`arm_${name}`), fore: bone(`fore_${name}`), hand: bone(`hand_${name}`) };
      for (const part of Object.values(parts)) part.rotation.order = 'ZYX';
      const feathers = fans.filter((f) => f.side === side).map(({ bone: id, turn }) => {
        const kind = id[0] as keyof typeof TUCKED, part: Part = ({ t: 'arm', s: 'fore', p: 'hand' } as const)[kind];
        bone(id).rotation.order = 'ZYX';
        return { bone: bone(id), part, fold: TUCKED[kind] - turn, outer: kind === 'p' ? (Number(id[1]) + 1) / 10 : 0 };
      });
      return { side, ...parts, feathers };
    });
    this.legs = [-1, 1].map((side) => {
      const name = side > 0 ? 'r' : 'l';
      const length = (id: string) => { const { start, end } = this.body.rest.get(id)!; return start.distanceTo(end); };
      return { side, drum: bone(`drum_${name}`), shank: bone(`shank_${name}`), foot: bone(`foot_${name}`), hip: this.body.rest.get(`drum_${name}`)!.start.clone(), upper: length(`drum_${name}`), lower: length(`shank_${name}`) };
    });
    this.tail = fans.filter((f) => !f.side).map(({ bone: id, turn }) => ({ bone: bone(id), turn }));

    const [a, b, c, d, e] = jewel.falls, gem = inlaid(0.55, (x, y) => a * x * x + b * y + c * y * y + d * x * x * y + e * y ** 3 + 0.0025);
    gem.position.set(...jewel.at);
    gem.rotation.x = jewel.lean;
    this.body.anchor('body').add(gem);

    // Measure how wide it is at each step of folding.
    const right = this.wings[1]!, tips = right.feathers.map(({ bone: b }) => {
      const { start, end } = this.body.rest.get(fans.find((f) => bone(f.bone) === b)!.bone)!;
      return { bone: b, tip: end.clone().sub(start) };
    });
    const at = new THREE.Vector3();
    for (let i = 0; i <= 20; i++) {
      this.poseWing(right, i / 20, 0, 0);
      this.animal.updateMatrixWorld(true);
      this.reach.push(Math.max(...tips.map(({ bone: b, tip }) => b.localToWorld(at.copy(tip)).x)) + 0.02);
    }
    this.shine = new Shine(this.animal, rehue(new THREE.Color(0x3f6dff), cloth).getHex());
  }

  /** Folds a wing and raises it. `bend` turns its outer half further, so it can trail behind the stroke. */
  private poseWing({ side, arm, fore, hand, feathers }: Wing, fold: number, raise: number, bend: number): void {
    arm.rotation.set(0, side * FOLD.arm * fold, side * raise);
    fore.rotation.set(0, side * (FOLD.fore - FOLD.arm) * fold, side * bend * 0.45);
    hand.rotation.set(0, side * (FOLD.hand - FOLD.fore) * fold, side * bend * 0.55);
    for (const { bone, part, fold: turn, outer } of feathers) bone.rotation.set(0, side * (turn - FOLD[part]) * fold, side * bend * 0.2 * outer);
  }

  /** The least fold at which its wings fit beside a wall this far away. */
  private foldFor(room: number): number {
    const i = this.reach.findIndex((r) => r <= room - SPARE);
    if (i < 0) return 1;
    if (!i) return 0;
    const wide = this.reach[i - 1]!, narrow = this.reach[i]!;
    return (i - (room - SPARE - narrow) / (wide - narrow)) / 20;
  }

  /** How far it wants to tilt away from the walls beside it. Between two of them it flies on edge. */
  private shy(left: number, right: number): number {
    const uneven = closeTo(right) - closeTo(left);
    if (Math.abs(uneven) > 0.15) this.favours = Math.sign(uneven);
    return clamp(uneven + Math.min(closeTo(left), closeTo(right)) * this.favours, -1, 1) * SHY.tilt;
  }

  /** Bends each leg so its foot meets the ground, and lays the legs back in flight. `pitch` is how far its nose points up. */
  private poseLegs(onFoot: number, pitch: number, drift: THREE.Vector3): void {
    const speed = Math.hypot(drift.x, drift.z), stretch = clamp(speed / 4, 0, 1) * STEP.swing;
    const ahead = drift.z / Math.max(speed, 0.01), across = drift.x / Math.max(speed, 0.01);
    const at = new THREE.Vector3(), turn = new THREE.Quaternion().copy(this.animal.quaternion).invert();
    for (const { side, drum, shank, foot, hip, upper, lower } of this.legs) {
      const beat = this.step + (side > 0 ? Math.PI : 0), swing = Math.cos(beat) * stretch, lift = Math.max(0, -Math.sin(beat)) * STEP.lift * (stretch / STEP.swing);
      at.set(0, (0.004 * SIZE) + lift, 0.045 * SIZE + swing * ahead).sub(this.animal.position).setX(0).applyQuaternion(turn).divideScalar(this.animal.scale.x).sub(this.bird.position).sub(hip);
      at.y = lerp(-TRAILING.down, at.y, onFoot);
      at.z = lerp(TRAILING.back, at.z, onFoot);
      const far = clamp(Math.hypot(at.y, at.z), 0.06, (upper + lower) * 0.995), way = Math.atan2(-at.z, -at.y);
      // The heel bends backwards, as a bird's does.
      const thigh = way - Math.acos((upper * upper + far * far - lower * lower) / (2 * upper * far));
      const shin = way + Math.acos(clamp((lower * lower + far * far - upper * upper) / (2 * lower * far), -1, 1));
      const sole = -pitch - (lift / STEP.lift) * 0.9;
      drum.rotation.set(thigh, 0, clamp((swing * across) / (0.22 * SIZE), -0.5, 0.5) * onFoot);
      shank.rotation.x = shin - thigh;
      foot.rotation.x = lerp(TRAILING.toes, sole, onFoot) - shin;
    }
  }

  update(p: Player, { time, dt, drift, pitch, change, space }: Motion): void {
    // Out of the change it carries on its last wing beat, then settles into its own rhythm.
    const settled = ease(change.amount, 0.62, 1);
    const bone = (name: string) => this.body.bones.get(name)!;
    const speed = Math.hypot(drift.x, drift.z), pace = this.pace.to(clamp(speed / 13, 0, 1), dt);
    this.walking = space.headroom < TUNNEL[this.walking ? 1 : 0];
    const foot = this.onFoot.to(this.walking ? 1 : 0, dt) * settled, flying = settled * (1 - foot);
    const tilt = this.tilt.to(this.walking ? 0 : this.shy(space.left, space.right), dt) * flying, tilted = Math.abs(tilt) / SHY.tilt;
    const rear = this.rear.to(closeTo(space.ahead), dt) * SHY.rear * flying;

    // It hovers on slow beats, rows itself along with deep ones as it moves, and beats fastest to climb.
    const effort = this.effort.to(p.grounded ? 0 : 1, dt), rowing = pace * (1 - effort) * (1 - foot);
    if (p.airJumps > this.jumps) this.flap = 0;
    this.jumps = p.airJumps;
    this.flap = Math.min(1, this.flap + dt / 0.34);
    // The wings are thrown up, then beaten down hard.
    const push = Math.sin(this.flap * Math.PI * 2) * 0.7;
    this.beat += dt * lerp(lerp(5, 11.5, pace), 17, effort);
    // The stroke down is quicker than the one up, and the outer half of each wing follows a little later.
    const stroke = (late: number) => Math.sin(this.beat - late - 0.32 * Math.sin(this.beat - late)), rising = Math.max(0, Math.cos(this.beat - 0.32 * Math.sin(this.beat)));
    // In a dive the wings sweep back, as a falcon's do.
    const stoop = change.dive * ease(1 - change.amount, 0, 0.26);
    const opening = -Math.cos((change.amount - 0.5) * Math.PI * 5), strength = lerp(lerp(0.18, 0.54, pace), 0.55, effort) * (1 - tilted * 0.45);
    // On foot they lie against its sides, and shake a little as it runs.
    const jog = Math.sin(this.step * 2) * 0.03 * pace;
    // Under a low ceiling they don't beat as high.
    const highest = lerp(0.1, 1.6, clamp((space.above - 0.2) / 0.9, 0, 1));
    for (const [i, wing] of this.wings.entries()) {
      const { side } = wing, up = side * tilt;
      // The wing by the wall is lifted out of its way, and only folds as far as it still has to. The other one stays off the floor.
      const least = Math.max(0, up + 0.12 - strength), room = (side < 0 ? space.left : space.right) + SHY.aside * (up / SHY.tilt);
      const fold = Math.max(this.folds[i]!.to(this.walking ? 1 : this.foldFor((room - SPARE) / Math.cos(least) + SPARE), dt), stoop * 0.68);
      const swing = strength * (1 - fold * 0.75), level = Math.max(0, -up - 0.2) * 0.6;
      // Near the ground the wings beat higher, so that their tips stay clear of it.
      const beating = 0.12 + rowing * 0.14 + level + stroke(0) * swing * (1 - Math.abs(push) * 0.8) + push * (1 - fold * 0.75) * (1 - tilted * 0.5);
      const raise = lerp(-0.1 + opening * 0.75, Math.min(beating, highest - up), settled) * (1 - stoop);
      const bend = lerp(-0.05 + opening * 0.55, -0.1 + stroke(1) * swing * 0.95, settled) * (1 - stoop);
      // They draw in a little on the way up and reach wide on the way down.
      const drawn = Math.max(fold, (rising * 0.26 - 0.05) * rowing * settled);
      this.poseWing(wing, drawn, lerp(raise, TUCK_ROLL + jog, foot), bend * (1 - foot));
      // Its feathers start as long as the ones her cape turned into.
      for (const { bone: feather } of wing.feathers) feather.scale.setScalar(lerp(1 / BIRD_FEATHER, 1, blendOf(change)));
    }

    const path = pathOf('kestrel', change);
    this.step += dt * Math.min(speed / STEP.swing, 32);
    // It stands tall, and leans into a run.
    const lean = (1 - stoop) * lerp(p.grounded ? pitch * 0.15 : clamp(drift.y * 0.05, -0.4, 0.5), lerp(0.5, 0.2, pace), foot) * settled + rear;
    const hop = Math.abs(Math.sin(this.step)) * 0.022 * SIZE * pace;
    this.animal.scale.setScalar(SIZE * lerp(0.86, 1, settled));
    carryAnimal(this.animal, path, 0, lean, lerp((Math.sin(time * 2.4) * 0.03 * (1 - rowing) - stroke(0.7) * 0.05 * rowing) * settled, STANDING + hop - path.height, foot));
    this.animal.quaternion.premultiply(TURN.setFromEuler(ROLL.set(0, tilt * 0.12, tilt)));
    this.animal.position.x -= (tilt / SHY.tilt) * SHY.aside;
    this.animal.position.y += tilted * (p.grounded ? SHY.rise : 0.1);
    this.animal.position.z += this.back.to((Math.max(0, BEAK + 0.02 - space.ahead) - Math.max(0, RUMP - space.behind)) * settled, dt);
    // Close to the ground it banks less, so nothing scrapes the floor.
    this.group.rotation.z *= lerp(p.grounded ? 0.6 : 1, 0.25, foot);
    this.poseLegs(foot, path.pitch + Math.PI / 2 + lean, drift);

    // The tail fans out to climb, turn and stop. On foot it is held level behind.
    const fan = lerp(clamp(0.7 + effort * 0.4 + Math.abs(drift.x) * 0.03, 0, 1.1), 0.3, foot) * settled + (1 - settled);
    for (const { bone: feather, turn } of this.tail) feather.rotation.y = turn * (fan - 1);
    const cocked = this.cocked.to((1 - clamp((space.behind - 0.8) / 0.6, 0, 1)) * change.amount, dt);
    bone('tail').rotation.set(-cocked * 1.3 - (lean + 0.06) * foot + effort * 0.12 * settled + Math.sin(time * 2.4 - 0.6) * 0.03, clamp(drift.x * 0.025, -0.3, 0.3) * (1 - foot * 0.5), 0);
    for (const [name, side] of [['l', -1], ['r', 1]] as const) {
      // The streamers grow out of the hem of her skirt.
      bone(`stream0_${name}`).scale.setScalar(lerp(0.15, 1, ease(change.amount, 0.44, 0.94)));
      for (let i = 0; i < 5; i++) {
        const wave = Math.sin(time * 5.2 - i * 0.9 + side * 0.5) * (0.05 + i * 0.022) * (1 - foot * 0.55);
        bone(`stream${i}_${name}`).rotation.set(-cocked * 0.1 - foot * 0.02 + wave + clamp(drift.y * 0.012, -0.12, 0.12), side * 0.03 * i * (1 - pace) * (1 - foot) - clamp(drift.x * 0.012, -0.12, 0.12) * (1 - foot * 0.6), 0);
      }
    }

    // Its head stays level while its body tips.
    bone('head').rotation.set(clamp(pitch * 0.35 - lean * lerp(0.6, 0.95, foot), -0.6, 0.4) * settled + Math.sin(time * 1.3) * 0.02, clamp(-drift.x * 0.03, -0.25, 0.25) + Math.sin(time * 0.7) * 0.08 * (1 - pace) * settled, -tilt * 0.6);
    this.shine.set(path.shine, animalGone(change));
  }
}

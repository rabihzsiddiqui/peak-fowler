import * as THREE from 'three';
import bodyData from '../assets/body/body.bin?inline';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryHunter, type Change, ease, hunterGone, pathOf, Shine, swell } from './change';
import { Expression } from './expression';
import { wearFace } from './face';
import { Fighter, type Style } from './fighter';
import { Gathering } from './gathering';
import { openHand, type Figure, type Motion } from './figure';
import type { Force } from './flick';
import { buildHair } from './hair';
import { kestrelLooks, kestrelMouth } from './kestrelLooks';
import { Arm, DOWN, POSE_PARTS, turn, type HandPose } from './limbs';
import { dress, type Outfit } from './outfit';
import { skinOn } from './skin';
import { HOLDERS } from './skirt';
import { dyes, glowSprite, HERO, magicColour, OVERCHARGED, rehue, shaded, SPELL_COLOURS, surface } from './palette';
import { Plumage } from './plumage';
import { type Anatomy, blendOf, hunterPart, Morph } from './morph';
import type { Rod } from './fabric';
import { grid } from './shape';
import { handAround, type Windup } from './windup';

const HAND_POSES: Record<SpellId | 'charged' | 'guard' | 'run' | 'wing', HandPose> = {
  bolt: { roll: 1.4, wrist: 0.6, thumb: 0.1, index: 0.1, middle: 0.38, ring: 0.55, pinky: 0.68, palm: 1 },
  charged: { roll: 1.5, wrist: 1.15, thumb: -0.1, index: -0.05, middle: -0.05, ring: -0.02, pinky: 0, palm: 1 },
  ember: { roll: -1.5, wrist: 0, thumb: 0.1, index: 0.3, middle: 0.32, ring: 0.36, pinky: 0.42, palm: 1 },
  ray: { roll: 0.75, wrist: 0.14, thumb: 0.5, index: 0.08, middle: 1.32, ring: 1.42, pinky: 1.45, palm: 0 },
  // Fingers long and together, like the tip of a wing.
  wing: { roll: 1.5, wrist: 0, thumb: 0.1, index: 0.02, middle: 0.04, ring: 0.06, pinky: 0.08, palm: 0.5 },
  // The free hand between casts: fingers hooked and ready.
  guard: { roll: 1, wrist: 0.35, thumb: 0.1, index: 0.16, middle: 0.34, ring: 0.44, pinky: 0.5, palm: 1 },
  // Running: palms to her sides, fingers loose.
  run: { roll: 0, wrist: 0, thumb: 0.2, index: 0.3, middle: 0.42, ring: 0.5, pinky: 0.56, palm: 1 },
};

/** Her hands are open to call the light in. */
const CALL: HandPose = { roll: -0.7, wrist: -0.3, thumb: -0.1, index: 0.04, middle: 0.1, ring: 0.16, pinky: 0.2, palm: 1 };
/** Charging Bolt, she sweeps the light together and holds it by her side, with one hand under it and the other over it. */
const CHARGE: Windup = {
  call: { right: [-0.05, 0.95, -0.45, 0.55], left: [0.75, 0.75, -0.5, 0.6], body: [-0.2, -0.15, -0.05, 0.03] },
  hold: { right: [-0.31, 0.54, 0.25, 1.47], left: [0.72, -0.02, 1.38, 1.43], body: [-0.62, -0.95, 0.15, 0.14] },
  full: { right: [-0.11, 0.49, 0.35, 0.99], left: [0.75, 0.04, 1.19, 1.55], body: [-0.7, -1.05, 0.1, 0.19] },
  knead: { right: [-0.06, 0.02, -0.16, 0.08], left: [-0.02, 0.06, 0.12, -0.01] },
  hands: {
    right: { call: CALL, hold: { roll: -1.62, wrist: -0.42, thumb: -0.05, index: 0.3, middle: 0.26, ring: 0.28, pinky: 0.34, palm: 1 }, knead: [0.3, 0.1] },
    left: { call: CALL, hold: { roll: 0.58, wrist: 0.25, thumb: -0.05, index: 0.26, middle: 0.24, ring: 0.28, pinky: 0.36, palm: 1 }, knead: [-0.25, 0.4] },
  },
  effort: { shake: 0.012, heave: 0.35, brace: 0.13 },
};

/** Light on her feet: side on, weight on her toes, one hand up and the other held out low. */
const STYLE: Style = {
  feet: { wide: 0.23, lead: 0.2, out: 0.35 },
  gaits: {
    run: { cycle: 4.1, ahead: 0.27, behind: 0.56, push: 0.15, swing: [[0.14, -0.38, 1], [0.34, 0.12, 2.05], [0.54, 0.86, 1.95], [0.7, 1.12, 1.4], [0.87, 0.86, 0.66]] },
    // Long, low strides that reach out to the side and cross in front of each other, with the chest still towards the opponent.
    strafe: { cycle: 5, ahead: 0.46, behind: 0.6, low: 0.1, push: 0.13, swing: [[0.16, -0.42, 1.15], [0.38, 0.12, 1.75], [0.6, 0.84, 1.75], [0.82, 1.16, 1.3]] },
    back: { cycle: 4.6, ahead: 0.5, behind: 0.36, low: 0.07, push: 0.13, swing: [[0.14, 1.09, 0.98], [0.3, 1.3, 1.53], [0.5, 1.04, 1.87], [0.7, 0.23, 1.47], [0.87, -0.41, 0.7]] },
  },
  run: { narrow: 0.055, lean: 0.3, bounce: 0.035, roll: 0.06, pump: 0.95 },
  restless: { pace: 2.3, sway: 0.022, bob: 0.008 },
  sprint: { right: [0.02, 0.16, -0.1, 1.4], left: [0.02, 0.16, -0.1, 1.4], body: [0, 0, 0.1, 0.05] },
  // Mostly her legs: her arms are drawn in over her knees and swing down past her hips, close to her body.
  beat: { up: [0.95, 0.16, 0.15, 1.25], down: [-0.4, 0.2, 0, 0.4] },
  casts: {
    // A quick flick of the palm.
    bolt: {
      idle: { right: [0.8, 0.14, 0.25, 1.15], left: [0.2, 0.6, 0.1, 0.75], body: [-0.38, -0.2, 0.17, 0.1] },
      ready: { right: [1.2, 0.12, 0.1, 0.8], left: [0.35, 0.55, 0.3, 1.1], body: [-0.2, 0, 0.14, 0.08] },
      charge: CHARGE,
      strike: { right: [1.6, 0.02, 0, 0.04], left: [-0.5, 0.65, 0.1, 0.9], body: [0.05, 0.42, 0.28, 0.11] },
      // Both palms, held out against the light.
      push: { right: [1.52, 0.02, 0.1, 0.12], left: [1.72, 0.1, 0.1, 0.14], body: [-0.05, 0.02, 0.3, 0.13] },
    },
    // An underarm throw: down and back, then up and through.
    ember: {
      idle: { right: [0.5, 0.14, 0.15, 1.2], left: [0.25, 0.6, 0.1, 0.8], body: [-0.4, -0.25, 0.14, 0.1] },
      ready: { right: [0.75, 0.3, 0, 1.25], left: [0.8, 0.5, 0.2, 0.7], body: [-0.35, -0.3, 0.14, 0.09] },
      charge: { right: [-0.5, 0.35, 0, 0.7], left: [1.1, 0.35, 0.2, 0.5], body: [-0.5, -0.6, 0.2, 0.15] },
      strike: { right: [2, 0.12, 0.1, 0.25], left: [-0.45, 0.7, 0.1, 0.6], body: [0.1, 0.45, 0.12, 0.05] },
      recover: 5,
    },
    // Side on like a fencer, arm straight out and pointing. The shot throws the arm and the shoulder back.
    ray: {
      idle: { right: [0.95, 0.06, 0.1, 0.65], left: [-0.15, 0.7, 0.1, 0.9], body: [-0.15, 0.2, 0.12, 0.09] },
      ready: { right: [1.54, 0.02, 0, 0.06], left: [-0.35, 1, 0.1, 0.85], body: [0.15, 0.6, 0.06, 0.09] },
      charge: { right: [1.54, 0.02, 0, 0.06], left: [-0.35, 1, 0.1, 0.85], body: [0.15, 0.6, 0.06, 0.09] },
      strike: { right: [1.35, 0.3, 0.1, 1.15], left: [-0.1, 0.95, 0.1, 1.1], body: [0, 0.05, -0.12, 0.13] },
    },
  },
};

const { lerp } = THREE.MathUtils;
const STILL = new THREE.Quaternion();
const AT = new THREE.Vector3(), HIPS = new THREE.Matrix4(), HELD = new THREE.Matrix4();
/** How thick her thigh is under her skirt, at the hip and at the knee: when she stands, and when it is raised. */
const THIGH = { hip: [0.066, 0.086], knee: [0.056, 0.064] } as const;
/** The bones that her clothes hang from and lie on, each after the one it hangs from. */
const CARRIED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', ...['l', 'r'].flatMap((s) => ['clavicle', 'upperarm', 'lowerarm', 'thigh', 'calf', 'foot'].map((name) => `${name}_${s}`))];
const GILDED = new THREE.Color(OVERCHARGED);
const HEAD = 1.2;
/** Jewellery is too thin to cast a shadow that shows. */
const fine = (mesh: THREE.Mesh) => Object.assign(mesh, { receiveShadow: true });

/** Her parts, matched with the falcon's in bird.ts. Her hair counts as part of her head, and her skirt becomes the tail. */
const ANATOMY: Anatomy = {
  torso: { bone: 'spine_02', at: [0, 1.15, -0.03], size: [0.26, 0.6, 0.2] },
  head: { bone: 'head', at: [0, 1.625, -0.04], size: [0.2, 0.24, 0.23] },
  tail: { bone: 'pelvis', at: [0, 0.66, 0.08], size: [0.5, 0.8, 0.46] },
};
for (const [s, side] of [['l', -1], ['r', 1]] as const) {
  ANATOMY[`upper_${s}`] = { bone: `upperarm_${s}`, from: [side * 0.148, 1.37, -0.02], to: [side * 0.301, 1.206, -0.024], size: [0.075, 0.075], flat: true };
  ANATOMY[`fore_${s}`] = { bone: `lowerarm_${s}`, from: [side * 0.301, 1.206, -0.024], to: [side * 0.408, 1.088, -0.156], size: [0.055, 0.055], flat: true };
  ANATOMY[`hand_${s}`] = { bone: `hand_${s}`, from: [side * 0.408, 1.088, -0.156], to: [side * 0.46, 1.0, -0.27], size: [0.06, 0.035], flat: true };
  ANATOMY[`thigh_${s}`] = { bone: `thigh_${s}`, from: [side * 0.072, 0.964, -0.013], to: [side * 0.066, 0.581, -0.046], size: [0.13, 0.14] };
  ANATOMY[`shin_${s}`] = { bone: `calf_${s}`, from: [side * 0.066, 0.581, -0.046], to: [side * 0.055, 0.133, -0.023], size: [0.08, 0.09] };
  ANATOMY[`foot_${s}`] = { bone: `foot_${s}`, from: [side * 0.055, 0.133, -0.023], to: [side * 0.061, 0.01, -0.16], size: [0.08, 0.07] };
}

export class Hero implements Figure {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Object3D();
  readonly eyes = new THREE.Object3D();
  private figure = new THREE.Group();
  private body = new Body(this.figure, bodyData);
  private outfit: Outfit;
  private plumage: Plumage;
  private arms = [-1, 1].map((side) => new Arm(this.body, side));
  /** The casting hand, and the one that isn't casting. */
  private pose = { ...HAND_POSES.bolt };
  private free = { ...HAND_POSES.guard };
  private opened = 0;
  private magic = glowSprite(SPELL_COLOURS.bolt, 0.3);
  private fighter = new Fighter(this.body, STYLE, 'kestrel');
  private expression: Expression;
  private gathering: Gathering;
  readonly shine: Shine;
  readonly morph: Morph;
  /** How far her wings have opened, and how hard they beat. */
  private wings = { open: 0, beat: 0 };
  /** For her clothes: where bones have moved since they were at rest, in her own upright space, and the limbs under the cloth. */
  private moved = new Map(CARRIED.map((name) => {
    const parent = this.body.bones.get(name)!.parent!, start = this.body.rest.get(name)!.start;
    return [name, { start, parent: CARRIED.find((other) => this.body.bones.get(other) === parent), matrix: new THREE.Matrix4() }] as const;
  }));
  private under = [-1, 1].flatMap((side) => {
    const s = side > 0 ? 'r' : 'l', rest = (name: string) => this.body.rest.get(`${name}_${s}`)!;
    const limb = (name: string, radius: [number, number], from = rest(name).start, to = rest(name).end) => ({ bone: `${name}_${s}`, from, to, rod: { from: new THREE.Vector3(), to: new THREE.Vector3(), radius } satisfies Rod });
    // Her forearm goes on as far as the hand. Of the foot only the heel comes near her skirt.
    const reach = rest('lowerarm').end.clone().addScaledVector(rest('lowerarm').end.clone().sub(rest('lowerarm').start).normalize(), 0.15);
    // Her thigh is fuller in front of the bone than behind it, and slim at the hip, so that the skirt lies flat there.
    const fuller = (name: string, end: 'start' | 'end', by: number) => rest(name)[end].clone().setZ(rest(name)[end].z - by);
    return [
      limb('thigh', [THIGH.hip[0], THIGH.knee[0]], fuller('thigh', 'start', 0.016), fuller('thigh', 'end', 0.006)), limb('calf', [0.058, 0.045]), limb('foot', [0.045, 0.02], rest('foot').start, new THREE.Vector3(...this.body.size.heels[side > 0 ? 1 : 0]!).setY(0.03)),
      limb('upperarm', [0.052, 0.042]), limb('lowerarm', [0.042, 0.03], rest('lowerarm').start, reach),
    ];
  });
  private legs = this.under.filter(({ bone }) => !bone.includes('arm')).map(({ rod }) => rod);
  private sleeves = this.under.filter(({ bone }) => bone.includes('arm')).map(({ rod }) => rod);
  private holders = HOLDERS.map((name) => this.moved.get(name)!.matrix);
  /** Seconds since her clothes last moved. */
  private still = 0;

  /** `cloth` is the colour of her alternate look, for her hair and clothes. */
  constructor(cloth?: number) {
    this.group.add(this.figure);
    shaded(skinOn(this.body));
    const mouth = kestrelMouth(this.body);
    this.expression = new Expression(kestrelLooks({ ...wearFace(this.body, cloth), mouth }, this.body.size.head.eyes), mouth);
    this.outfit = dress(this.body, dyes(cloth));
    this.plumage = new Plumage(this.body, dyes(cloth));
    this.figure.add(this.plumage.mesh);

    const { head } = this.body.size;
    const hair = buildHair(cloth);
    hair.position.set(0, head.eyes, (head.front + head.back) / 2);
    this.eyes.position.set(0, head.eyes, head.front);
    this.body.anchor('head').add(hair, this.eyes);
    // A head a little larger than life, as in an animated film.
    this.body.bones.get('head')!.scale.setScalar(HEAD);

    this.body.bones.get('hand_r')!.add(this.focus);
    this.focus.add(this.magic);
    for (const arm of this.arms) this.addJewellery(arm);
    this.morph = new Morph(this.body, ANATOMY, hunterPart, [{ node: this.outfit.hips, part: 'tail' }]);
    this.shine = new Shine(this.figure, rehue(new THREE.Color(0x3f6dff), cloth).getHex());
    this.gathering = new Gathering('air', this.shine);
    this.group.add(this.gathering.group);
  }

  /** What she wears on each hand: a bangle, with chains over the back of the hand to a gem and on to a ring. */
  private addJewellery(arm: Arm): void {
    const s = arm.side > 0 ? 'r' : 'l';
    const rest = (name: string) => this.body.rest.get(`${name}_${s}`)!;
    const gold = surface(HERO.gold, { metalness: 0.9, roughness: 0.28 });
    const band = (radius: number, thick: number, tall: number) => fine(new THREE.Mesh(
      grid(32, 8, (u, v, out) => {
        const a = u * Math.PI * 2, b = v * Math.PI * 2;
        const r = radius + Math.cos(b) * thick;
        out.set(Math.cos(a) * r, Math.sin(b) * tall, Math.sin(a) * r * 0.9);
      }),
      gold,
    ));
    const { start: elbow, end: wrist } = rest('lowerarm');
    const bangle = band(0.0275, 0.0012, 0.0032);
    bangle.position.lerpVectors(elbow, wrist, 0.93);
    bangle.quaternion.setFromUnitVectors(DOWN, wrist.clone().sub(elbow).normalize());
    this.body.anchor(`lowerarm_${s}`).add(bangle);

    const finger = rest('ring_01');
    const ring = band(0.0088, 0.0007, 0.0012);
    ring.position.lerpVectors(finger.start, finger.end, 0.55);
    ring.quaternion.setFromUnitVectors(DOWN, finger.end.clone().sub(finger.start).normalize());
    this.body.anchor(`ring_01_${s}`).add(ring);

    // Points on the back of the hand: so far along it from the wrist, and so far across towards the thumb.
    const { along, across, back } = arm;
    const on = (forward: number, aside: number, out: number) => wrist.clone().addScaledVector(along, forward).addScaledVector(across, aside).addScaledVector(back, out);
    const hand = this.body.anchor(`hand_${s}`);
    const gem = fine(new THREE.Mesh(new THREE.OctahedronGeometry(1), surface(HERO.gem, { roughness: 0.12, rim: 0.6 })));
    gem.scale.set(0.006, 0.0095, 0.003);
    const rim = fine(new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 6, 4), gold));
    rim.scale.set(0.0068, 0.0106, 0.004);
    const setting = new THREE.Group();
    setting.add(gem, rim);
    setting.position.copy(on(0.042, 0, 0.0165));
    setting.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(along, back), along, back));
    hand.add(setting);
    const knuckle = finger.start.clone().sub(wrist);
    const reach = knuckle.dot(along), side = knuckle.dot(across);
    for (const w of [-1, 1]) {
      const chains = [
        [on(-0.012, w * 0.019, 0.013), on(0.012, w * 0.011, 0.018), on(0.034, w * 0.001, 0.0175)],
        [on(0.05, w * 0.001, 0.0172), on(lerp(0.05, reach, 0.5), side / 2 + w * 0.004, 0.0165), on(reach + 0.012, side + w * 0.006, 0.0085)],
      ];
      for (const path of chains) hand.add(fine(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 12, 0.0008, 5), gold)));
    }
  }

  cast(spell: SpellId, charge: number, force?: Force): void {
    this.fighter.cast(spell, charge, force);
    this.expression.fire(charge, force === 'gold');
  }

  update(p: Player, motion: Motion): void {
    const { time, dt, drift, pitch, change, billow } = motion;
    this.fighter.update(p, motion);
    const { raised, arms } = this.fighter;

    // Turning into the bird: a dip with the arms gathered, then they sweep out and up, and beat down once.
    // Heading forwards it is a leap: one knee drives up, her chest lifts and her arms open early.
    // Coming out of the bird's dive she tucks up for the flip and opens again to land.
    const { amount, dive } = change, leap = change.leap * (1 - dive);
    const tuck = dive * swell(amount, 0.06, 0.6);
    const dip = swell(amount, 0, lerp(0.24, 0.16, leap)) * lerp(1, 0.6, leap), glide = ease(amount, lerp(0.2, 0.3, leap), lerp(0.5, 0.56, leap)) * (1 - dive);
    const spread = ease(amount, lerp(lerp(0.1, 0.03, leap), 0.34, dive), lerp(lerp(0.38, 0.27, leap), 0.56, dive)), soar = leap * swell(amount, 0.05, 0.62), drive = leap * swell(amount, 0.02, 0.5);
    const beat = 0.5 * swell(amount, 0.34, 0.6) - 0.45 * swell(amount, 0.12, 0.42);
    // How far the change has taken over from her fighting stance.
    const taken = ease(amount, 0, 0.14);
    if (taken) {
      const set = (name: string, x: number, y = 0, z = 0) => this.body.bones.get(name)!.quaternion.slerp(turn(x, y, z), taken);
      this.body.bones.get('pelvis')!.position.lerp(this.body.rest.get('pelvis')!.start, taken);
      for (const side of [-1, 1]) {
        const s = side > 0 ? 'r' : 'l';
        // She crouches to spring and then trails her legs out behind.
        let hip = lerp((side > 0 ? 0 : 0.1) + dip * 0.7, side > 0 ? 0.1 : -0.12, glide);
        let knee = lerp((side > 0 ? -0.04 : -0.2) - dip * 1.15, side > 0 ? -0.45 : -0.2, glide);
        hip = lerp(hip, side > 0 ? 1.05 : -0.5, drive);
        knee = lerp(knee, side > 0 ? -1.25 : -0.35, drive);
        hip = lerp(hip, side > 0 ? 1.55 : 1.35, tuck);
        knee = lerp(knee, -1.9, tuck);
        set(`thigh_${s}`, hip);
        set(`calf_${s}`, knee);
        set(`foot_${s}`, p.grounded && !glide ? -(hip + knee) : -0.35 - glide * 0.5);
      }
      set('pelvis', 0);
      set('spine_01', -0.02);
      set('spine_02', -0.02 + soar * 0.16 - tuck * 0.22);
      set('spine_03', 0.01 + soar * 0.2 - tuck * 0.22);
      // Her eyes stay on where she is going as her body tips forwards.
      set('neck_01', pitch * 0.2 + glide * 0.5 - tuck * 0.25);
      set('head', pitch * 0.3 + glide * 0.55);
    }

    this.expression.update(p, dt, motion.heard);
    this.holdHand(p, dt);
    this.arms.forEach((arm, i) => {
      const { pose, base } = arms[i]!;
      const changing = { swing: lerp(-0.04 + dip * 0.5 + tuck * 0.9, 0, spread), splay: lerp(0.16 - dip * 0.12, 1.62 + soar * 0.3, spread), twist: 0, elbow: lerp(0.2 + dip * 0.8 + tuck * 1.1, 0.06, spread) };
      for (const part of ['swing', 'splay', 'twist', 'elbow'] as const) pose[part] = lerp(pose[part], changing[part], taken);
      arm.pose(pose, spread > 0.3 ? HAND_POSES.wing : i ? this.fighter.gesture(this.pose) : this.fighter.loosen(this.free), beat * spread, base.slerp(STILL, taken));
    });
    this.focus.position.lerpVectors(this.arms[1]!.tip, this.arms[1]!.palm, this.pose.palm);
    // Light that she gathers floats between her hands.
    const { hug, wind } = this.fighter;
    this.focus.position.addScaledVector(this.arms[1]!.back, -hug * wind.closed * (0.05 + 0.06 * wind.grown));

    const path = pathOf('kestrel', change);
    carryHunter(this.figure, 'kestrel', path);
    this.shine.set(path.shine, hunterGone(change));
    const { flash, gilt } = this.fighter;
    magicColour(p, this.magic.material.color).lerp(GILDED, gilt);
    // A little magic stays in her hand between casts.
    const lit = Math.max(raised, 0.45 * (1 - taken)) * (p.spell === 'ember' ? this.fighter.held : 1);
    this.magic.material.opacity = lit * (1 - 0.6 * hug);
    this.gathering.update({ charge: p.spell === 'bolt' ? p.charge : 0, over: p.over, held: hug, from: this.focus, drift, dt });
    this.magic.scale.setScalar(lit * (p.spell === 'bolt' ? 0.11 : 0.2) + p.charge * 0.35 + (p.over >= 1 ? 0.3 + Math.sin(time * 34) * 0.05 : 0) + flash * 0.6);
    // Her cape is drawn up as feathers drop from under it, one after another out to her fingertips.
    const starts = lerp(lerp(0.05, 0.02, leap), 0.3, dive), ends = lerp(lerp(0.46, 0.42, leap), 0.56, dive);
    const open = THREE.MathUtils.clamp((amount - starts) / (ends - starts), 0, 1);
    this.wings = { open, beat: beat * spread };
    this.outfit.cape.gathered = ease(open, 0.04, 0.6);
    // Cloth that has been out of view for a while doesn't have to catch up.
    this.still = Math.min(0.05, this.still + dt);
    // What rushes in to her hands lifts her cape.
    const gale = hug * wind.strain;
    if (billow) this.sway(drift, gale * (1 + 0.35 * Math.sin(time * 9) * Math.sin(time * 5.3)));
  }

  /** Moves her skirt, cape and drape on over the pose she is in now. */
  private sway(drift: THREE.Vector3, gale: number): void {
    const { skirt, cape, drape } = this.outfit, { under } = this;
    const moved = this.moved;
    for (const name of CARRIED) {
      const { parent, start } = moved.get(name)!, bone = this.body.bones.get(name)!, now = moved.get(name)!.matrix;
      // Every bone turns about its start, and only the hips change places.
      now.makeRotationFromQuaternion(bone.quaternion).setPosition(AT.copy(start).applyQuaternion(bone.quaternion).negate().add(parent ? start : bone.position));
      if (parent) now.premultiply(moved.get(parent)!.matrix);
    }
    for (const { rod, bone, from, to } of under) {
      rod.from.copy(from).applyMatrix4(moved.get(bone)!.matrix);
      rod.to.copy(to).applyMatrix4(moved.get(bone)!.matrix);
      // A thigh that is raised fills out in front of the hip.
      if (!bone.startsWith('thigh')) continue;
      const raised = THREE.MathUtils.smoothstep((rod.to.y - rod.from.y) / rod.from.distanceTo(rod.to), -0.95, -0.5);
      rod.radius[0] = lerp(...THIGH.hip, raised), rod.radius[1] = lerp(...THIGH.knee, raised);
    }
    const flow = { dt: this.still, drift }, rush = new THREE.Vector3(0, -7, -2.6).multiplyScalar(gale).add(drift);
    // The top of the skirt goes along with the parts of her body that it lies on.
    const hips = moved.get('pelvis')!.matrix;
    HIPS.copy(hips).invert();
    this.holders.forEach((matrix, i) => skirt.threads.set(skirt.spare + i, HELD.multiplyMatrices(HIPS, matrix)));
    skirt.move({ ...flow, anchor: hips, limbs: this.legs, parts: this.holders });
    drape.follow(this.arms.map((arm) => arm.swing));
    cape.move({ ...flow, drift: rush, anchor: moved.get('spine_03')!.matrix, limbs: this.sleeves }, skirt);
    this.still = 0;
  }

  settle(change: Change): void {
    this.plumage.update(this.wings.open, this.wings.beat, blendOf(change));
  }

  /** Each spell has its own gesture, the same ones as in first person. */
  private holdHand(p: Player, dt: number): void {
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * (this.fighter.pushing > 0.5 ? 0 : this.fighter.throwing ? 2.5 : 6)));
    const open = p.spell === 'bolt' ? this.opened : 0;
    for (const part of POSE_PARTS) {
      const { sprinting, pushing, hug, wind, turned } = this.fighter;
      const casting = lerp(lerp(HAND_POSES[p.spell][part], HAND_POSES.charged[part], open), handAround(CHARGE.hands.right, part, wind, turned), hug);
      this.free[part] = lerp(lerp(lerp(HAND_POSES.guard[part], handAround(CHARGE.hands.left, part, wind, turned), hug), HAND_POSES.charged[part], pushing), HAND_POSES.run[part], sprinting);
      // Standing, the hand keeps the gesture of the spell it holds.
      const resting = lerp(HAND_POSES[p.spell][part], HAND_POSES.run[part], sprinting);
      this.pose[part] += (lerp(resting, casting, this.fighter.raised) - this.pose[part]) * (1 - Math.exp(-dt * 20));
    }
  }
}

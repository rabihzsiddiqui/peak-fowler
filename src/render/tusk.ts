import * as THREE from 'three';
import tuskData from '../assets/tusk/tusk.bin?inline';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryHunter, ease, hunterGone, pathOf, Shine } from './change';
import { Expression } from './expression';
import { Fighter, type Style } from './fighter';
import type { Flame } from './flame';
import { Gathering } from './gathering';
import { Held } from './held';
import { openHand, type Figure, type Motion } from './figure';
import { OwnView } from './ownView';
import type { Force } from './flick';
import { Arm, POSE_PARTS, turn, type HandPose } from './limbs';
import { atPeak, BRUTE, glowSprite, keep, type Look, outward, painted, recoloured, shaded, type Skin, surface } from './palette';
import { type Anatomy, hunterPart, Morph } from './morph';
import { armOf, chestOf, handOf, headingOf, legOf, running } from './tuskChange';
import { dyedLeather, goldwork, wrapwork } from './tuskGear';
import { CARRY, HURL } from './tuskHurl';
import { handsLook } from './tuskHand';
import { Lids, tuskLooks, tuskMouth } from './tuskLooks';
import { StripSkirt, type Thigh } from './tuskSkirt';
import { handAround, type Windup } from './windup';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

export const HAND_POSES: Record<SpellId | 'charged' | 'guard' | 'low' | 'run' | 'hang' | 'pump' | 'fist' | 'claw' | 'paw', HandPose> = {
  bolt: { roll: 1.4, wrist: 0.9, thumb: 0.1, index: 0.1, middle: 0.24, ring: 0.32, pinky: 0.4, palm: 1 },
  charged: { roll: 1.5, wrist: 1.05, thumb: -0.1, index: 0, middle: 0, ring: 0.03, pinky: 0.05, palm: 1 },
  ember: { roll: -1.7, wrist: 0.17, thumb: 0.1, index: 0.34, middle: 0.36, ring: 0.4, pinky: 0.46, palm: 1 },
  ray: { roll: 0.75, wrist: 0.12, thumb: 0.5, index: 0.06, middle: 1.15, ring: 1.22, pinky: 1.26, palm: 0 },
  // The free hand between casts: claws half closed, ready to grab.
  guard: { roll: 0.15, wrist: 0, thumb: 0.4, index: 0.6, middle: 0.66, ring: 0.7, pinky: 0.74, palm: 1 },
  // The same, on an arm that hangs heavily by his side.
  low: { roll: -0.26, wrist: -0.35, thumb: 0.2, index: 0.5, middle: 0.56, ring: 0.62, pinky: 0.68, palm: 1 },
  // Running: palms to his sides, claws half closed.
  run: { roll: 0, wrist: 0, thumb: 0.45, index: 0.7, middle: 0.78, ring: 0.82, pinky: 0.86, palm: 1 },
  // As he sees it himself when he looks down, hanging by his side with its back to the front.
  hang: { roll: 1.15, wrist: 0.2, thumb: -0.05, index: 0.04, middle: 0.09, ring: 0.15, pinky: 0.22, palm: 1 },
  // And on a run: a fist, turned over a little, so that the thumb lies across the fingers.
  pump: { roll: 0.55, wrist: 0, thumb: 0.85, index: 1.52, middle: 1.48, ring: 1.46, pinky: 1.42, palm: 1 },
  fist: { roll: 0.4, wrist: 0, thumb: 0.72, index: 1.42, middle: 1.42, ring: 1.4, pinky: 1.38, palm: 0.5 },
  // Torn open, with the claws spread.
  claw: { roll: 0.8, wrist: 0.55, thumb: -0.15, index: 0.3, middle: 0.26, ring: 0.3, pinky: 0.36, palm: 0.8 },
  // Flat on the ground, with the claws dug in.
  paw: { roll: 1.5, wrist: 1.2, thumb: 0, index: 0.25, middle: 0.25, ring: 0.25, pinky: 0.25, palm: 0.5 },
};
/** The furthest that his fingers bend. In a tighter fist his claws would come out of the back of his hand. */
export const CLAWED = 1.52;
/** How far the root of his thumb closes up to his fingers in a fist, or a gap would stay beside such thick ones. */
export const TUCKED = 0.36;

/** Charging Bolt, he scoops the light up from the ground and winds it up by his hip, with his other claw held out at his target. */
const CHARGE: Windup = {
  call: { right: [0.34, 0.3, 0.1, 0.08], left: [0.55, 0.75, 0.1, 0.95], body: [-0.3, -0.5, 0.5, 0.2] },
  hold: { right: [-0.5, 0.62, -0.16, 1.3], left: [1.25, 0.5, -0.4, 0.6], body: [-0.5, -0.8, 0.3, 0.17] },
  full: { right: [-0.6, 0.7, -0.2, 1.36], left: [1.45, 0.52, -0.4, 0.42], body: [-0.62, -1, 0.34, 0.27] },
  knead: { right: [0.05, 0.03, -0.08, -0.1], left: [0.05, -0.04, 0.05, 0.08] },
  hands: {
    right: {
      call: { roll: -1.7, wrist: -0.15, thumb: 0, index: 0.3, middle: 0.3, ring: 0.34, pinky: 0.4, palm: 1 },
      hold: { roll: -1.7, wrist: -0.55, thumb: 0, index: 0.42, middle: 0.4, ring: 0.42, pinky: 0.46, palm: 1 },
      knead: [0.16, 0.12],
    },
    left: {
      call: { roll: 0.8, wrist: 0.4, thumb: 0, index: 0.35, middle: 0.34, ring: 0.38, pinky: 0.44, palm: 1 },
      hold: { roll: 1.4, wrist: 0.95, thumb: -0.1, index: 0.24, middle: 0.2, ring: 0.24, pinky: 0.3, palm: 1 },
      knead: [0.1, 0.12],
    },
  },
  effort: { shake: 0.02, heave: 0.9, brace: 0.16 },
};

/** Heavy and low: feet planted wide, shoulders hunched, both claws out in front. */
export const STYLE: Style = {
  feet: { wide: 0.33, lead: 0.12, out: 0.4 },
  gaits: {
    run: { cycle: 3.7, ahead: 0.28, behind: 0.52, push: 0.14, swing: [[0.15, -0.32, 0.95], [0.36, 0.12, 1.7], [0.56, 0.76, 1.65], [0.72, 0.98, 1.25], [0.88, 0.78, 0.66]] },
    // Heavy side steps, close to the ground.
    strafe: { cycle: 4.5, ahead: 0.44, behind: 0.54, low: 0.08, push: 0.12, swing: [[0.16, -0.34, 1.1], [0.38, 0.12, 1.6], [0.6, 0.8, 1.65], [0.82, 1.1, 1.3]] },
    back: { cycle: 4.2, ahead: 0.46, behind: 0.36, low: 0.06, push: 0.12, swing: [[0.14, 1, 0.89], [0.3, 1.18, 1.41], [0.5, 0.93, 1.72], [0.7, 0.25, 1.39], [0.87, -0.32, 0.73]] },
  },
  run: {
    narrow: 0.12, lean: 0.36, bounce: 0.045, roll: 0.09,
    arms: { ahead: [0.88, 0.34, 0.4, 1.55], past: [0.08, 0.52, 0.3, 1.2], behind: [-0.75, 0.66, 0.25, 1.4], bends: 0.2, trails: 0.1, shoulder: { ahead: 0.2, up: 0.12 } },
  },
  restless: { pace: 1.7, sway: 0.03, bob: 0.01 },
  sprint: [0, 0, 0.2, 0.06],
  own: {
    hanging: [0.14, 0.42, 0.2, 0.62],
    arms: { ahead: [0.22, 0.34, 0.2, 1.45], past: [-0.1, 0.42, 0.15, 1.25], behind: [-0.5, 0.5, 0.1, 1.35], bends: 0.15 },
  },
  // Both arms are thrown up in front, and hammer down.
  beat: { up: [1.9, 0.55, 0.1, 0.9], down: [-0.55, 0.5, 0, 0.35] },
  casts: {
    // A heavy shove with the open hand.
    bolt: {
      idle: { right: [0.8, 0.35, 0.3, 1.15], left: [0.5, 0.85, 0.25, 1.3], body: [-0.2, -0.1, 0.36, 0.12] },
      ready: { right: [1.2, 0.2, 0.1, 0.8], left: [0.5, 0.6, 0.4, 1.2], body: [-0.15, 0, 0.24, 0.09] },
      charge: CHARGE,
      strike: { right: [1.6, 0.05, 0, 0.05], left: [-0.4, 0.7, 0.2, 1], body: [0.1, 0.4, 0.36, 0.12] },
    },
    // The fire burns on his palm, out in front of his side, and his other arm hangs ready. He hurls it like a boulder.
    ember: {
      idle: { right: [0.42, 0.61, -0.12, 1.42], left: [-0.3, 0.65, -0.41, 0.97], body: [-0.2, -0.15, 0.3, 0.11] },
      ready: HURL.ready, charge: HURL.full, strike: HURL.ready, recover: 4.5,
      carry: CARRY, hurl: HURL,
    },
    ray: {
      idle: { right: [0.95, 0.2, 0.2, 0.78], left: [0.4, 0.85, 0.25, 1.35], body: [-0.05, 0.15, 0.28, 0.11] },
      ready: { right: [1.54, 0.05, 0, 0.08], left: [0.3, 0.75, 0.4, 1.3], body: [0.1, 0.45, 0.16, 0.1] },
      charge: { right: [1.54, 0.05, 0, 0.08], left: [0.3, 0.75, 0.4, 1.3], body: [0.1, 0.45, 0.16, 0.1] },
      strike: { right: [1.35, 0.4, 0.1, 1.05], left: [0.15, 0.95, 0.3, 1.2], body: [0, 0.05, 0, 0.14] },
    },
  },
};

const STILL = new THREE.Quaternion();

/** His parts, matched with the boar's in boar.ts. His arms become its front legs. */
export const ANATOMY: Anatomy = {
  torso: { bone: 'spine_02', at: [0, 1.21, -0.05], size: [0.56, 0.74, 0.48] },
  head: { bone: 'head', at: [0, 1.67, -0.14], size: [0.26, 0.35, 0.46] },
};
for (const [s, side] of [['l', -1], ['r', 1]] as const) {
  ANATOMY[`upper_${s}`] = { bone: `upperarm_${s}`, from: [side * 0.3, 1.462, 0.024], to: [side * 0.507, 1.225, 0.027], size: [0.22, 0.22] };
  ANATOMY[`fore_${s}`] = { bone: `lowerarm_${s}`, from: [side * 0.507, 1.225, 0.027], to: [side * 0.658, 1.08, -0.189], size: [0.16, 0.16] };
  ANATOMY[`hand_${s}`] = { bone: `hand_${s}`, from: [side * 0.658, 1.08, -0.189], to: [side * 0.716, 1.004, -0.329], size: [0.14, 0.12] };
  ANATOMY[`thigh_${s}`] = { bone: `thigh_${s}`, from: [side * 0.135, 0.93, -0.01], to: [side * 0.192, 0.5, -0.04], size: [0.25, 0.27] };
  ANATOMY[`shin_${s}`] = { bone: `calf_${s}`, from: [side * 0.192, 0.5, -0.04], to: [side * 0.232, 0.1, 0.005], size: [0.17, 0.18] };
  ANATOMY[`foot_${s}`] = { bone: `foot_${s}`, from: [side * 0.232, 0.1, 0.005], to: [side * 0.245, 0.02, -0.2], size: [0.16, 0.1] };
}

interface Facts {
  /** The lower edge of his belt, for the skirt that hangs from it. */
  hips: number[][];
  jewel: { at: [number, number, number]; facing: [number, number, number] };
}

/** The brown of his hide, SKIN in tools/tusk-parts.mjs. */
const HIDE = 0x8a614a;
/** Turns the browns of his hide and mane into shades of ivory. The snout and lips stay pink, and creases stay dark. */
function bleach(color: THREE.Color, fur: boolean): void {
  color.getHSL(shade, THREE.SRGBColorSpace);
  const pink = !fur && (shade.h < 0.035 || shade.h > 0.9);
  color.setHSL(pink ? 0.02 : 0.1, pink ? 0.36 : 0.27, Math.min(0.9, fur ? 0.52 + shade.l * 0.85 : 0.23 + shade.l * 1.3), THREE.SRGBColorSpace);
}
const shade = { h: 0, s: 0, l: 0 };

/**
 * Puts on every part of a model made by tools/bake-tusk.mjs, and returns them by name. `coat` is the grain of the hide.
 */
export function wearHide(body: Body, { dye, pale }: Skin, coat: Look['grain'] = { strength: 0.18, scale: [210, 210, 210] }): Map<string, THREE.Mesh> {
  const worn = new Map<string, THREE.Mesh>(), ivory = pale ? new THREE.Color(HIDE) : undefined;
  if (ivory) bleach(ivory, false);
  const looks = {
    flesh: surface(0xffffff, { coloured: true, roughness: 0.62, rim: 0.32, grain: coat }),
    fur: surface(0xffffff, { coloured: true, roughness: 1, rim: 0.05 }),
    leather: surface(0xffffff, { ...wrapwork(), roughness: 0.74, rim: 0.2 }),
    cloth: surface(0xffffff, { ...dyedLeather(dye!), roughness: 0.6, rim: 0.55 }),
    gold: surface(0xffffff, { ...goldwork(), roughness: 0.4, metalness: 0.5, rim: 0.35, glow: 0.16 }),
    stone: surface(0xffffff, { coloured: true, roughness: 0.75, rim: 0.5, grain: { strength: 0.16, scale: [26, 26, 26] } }),
    horn: surface(0xffffff, { coloured: true, roughness: 0.36, rim: 0.5 }),
    eyes: surface(0xffffff, { coloured: true, roughness: 0.15, rim: 0 }),
    ...(body.geometry('hands') && handsLook(ivory)),
  };
  for (const [name, material] of Object.entries(looks)) {
    let geometry = body.geometry(name);
    if (!geometry) continue;
    if (pale && (name === 'flesh' || name === 'fur')) geometry = recoloured(geometry, (color) => bleach(color, name === 'fur'));
    // Fur has many small tips that would cost a lot in shadows and hardly change them.
    const mesh = shaded(body.wear(geometry, material));
    mesh.castShadow = name !== 'fur';
    worn.set(name, mesh);
  }
  return worn;
}

let lava: THREE.Texture | undefined;
/** Fire that breaks through a dark crust in bright veins. */
function drawLava(c: CanvasRenderingContext2D): void {
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#e8590c';
  c.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 46; i++) {
    const [x, y, r] = [random() * 128, random() * 128, 7 + random() * 13], crust = c.createRadialGradient(x, y, 0, x, y, r);
    crust.addColorStop(0, 'rgb(112 20 4 / 0.85)'), crust.addColorStop(1, 'rgb(150 30 4 / 0)');
    c.fillStyle = crust, c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  c.lineCap = c.lineJoin = 'round';
  const veins = new Path2D();
  for (let i = 0; i < 24; i++) {
    let [x, y, way] = [random() * 128, random() * 128, random() * 6.3];
    veins.moveTo(x, y);
    for (let k = 0; k < 7; k++) way += (random() - 0.5) * 2.2, x += Math.cos(way) * 6, y += Math.sin(way) * 6, veins.lineTo(x, y);
  }
  for (const [ink, wide] of [['rgb(255 130 20 / 0.35)', 8], ['rgb(255 176 50 / 0.8)', 3], ['rgb(255 246 196)', 1.2]] as const) c.strokeStyle = ink, c.lineWidth = wide, c.stroke(veins);
}

/** The live ember that sits in the gold setting on his strap. It faces -z. */
export class Ember {
  readonly group = new THREE.Group();
  private core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** His belly sticks out further than the setting. */
  private glow = outward(glowSprite(BRUTE.ember, 0.24, 0.5), 0.3);

  constructor(place: Facts['jewel'], size = 1) {
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.0285, 20, 14).scale(1, 1, 0.5), new THREE.MeshBasicMaterial({ map: (lava ??= keep(painted(128, 128, drawLava))) }));
    this.glow.position.z = -0.03;
    this.group.add(this.core, this.glow);
    this.group.position.set(...place.at);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(...place.facing).normalize());
    this.group.scale.setScalar(size);
  }

  /** `heat` runs from 0 to 1 as he charges his fire. */
  update(time: number, heat = 0): void {
    const beat = 0.9 + 0.12 * Math.sin(time * 3.1) + 0.05 * Math.sin(time * 11);
    this.core.material.color.setScalar(beat * (1 + heat * 1.5));
    this.glow.material.opacity = (0.42 + heat * 0.5) * beat;
    this.glow.scale.setScalar(0.24 * (1 + heat * 1.6));
  }
}

/** What the colours of his hands and bracers are multiplied by through his own eyes. The hand that he holds up in tuskHand.ts is lit by warmer lights than his body. */
const HANDS = { skin: new THREE.Color(0.76, 0.56, 0.25), leather: new THREE.Color(1.15, 1.2, 1) };

/** Tusk: a boar-headed brute with stone on his shoulders and an ember on his chest. */
export class Tusk implements Figure {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Object3D();
  readonly eyes = new THREE.Object3D();
  private figure = new THREE.Group();
  private body = new Body(this.figure, tuskData);
  private arms = [-1, 1].map((side) => new Arm(this.body, side, CLAWED, TUCKED));
  private skirt: StripSkirt;
  private ember: Ember;
  /** The casting hand, and the one that isn't casting. */
  private pose = { ...HAND_POSES.ember };
  private free = { ...HAND_POSES.guard };
  /** The hand he has at the moment while he changes. */
  private grip = { ...HAND_POSES.guard };
  private opened = 0;
  private held: Held;
  private blaze = 0;
  private flash = 0;
  private fighter = new Fighter(this.body, STYLE, 'tusk');
  private expression: Expression;
  private gathering = new Gathering('ground');
  private lids: Lids;
  readonly own: OwnView;
  readonly shine: Shine;
  readonly morph = new Morph(this.body, ANATOMY, hunterPart);

  constructor(skin: Skin) {
    this.group.add(this.figure);
    const mouth = tuskMouth(this.body), worn = wearHide(this.body, skin);
    this.expression = new Expression(tuskLooks(worn, mouth), mouth);
    this.lids = new Lids(worn.get('flesh')!);
    const { hips, jewel } = this.body.facts as Facts;
    this.ember = new Ember(jewel);
    this.body.anchor('spine_03').add(this.ember.group);
    this.skirt = new StripSkirt(skin.dye!, hips);
    this.body.anchor('pelvis').add(this.skirt.mesh);
    this.eyes.position.set(0, 1.72, -0.22);
    this.body.anchor('head').add(this.eyes, this.lids.mesh);
    this.body.bones.get('hand_r')!.add(this.focus);
    this.own = new OwnView(this.body, this.figure);
    if (!skin.pale) {
      this.own.tint(worn.get('hands')!, HANDS.skin);
      this.own.tint(worn.get('bracers')!, HANDS.leather);
    }
    this.shine = new Shine(this.figure, skin.pale ? skin.light.getHex() : BRUTE.ember, this.own);
    this.held = new Held(this.shine, 1.1, true);
    this.focus.add(this.held.group);
    this.own.leaveOut(this.held.group);
    this.own.leaveOut(this.gathering.group);
    this.group.add(this.gathering.group);
  }

  get flame(): Flame | undefined {
    return this.held.hot;
  }
  get inStep(): number {
    return this.fighter.inStep;
  }

  get glow(): number {
    return this.held.glow;
  }

  cast(spell: SpellId, charge: number, force?: Force): void {
    this.fighter.cast(spell, charge, force);
    // His Ember has nothing beyond a full charge.
    this.expression.fire(charge, force === 'gold' || (spell === 'ember' && charge >= 1));
  }

  update(p: Player, motion: Motion): void {
    const { time, dt, drift, pitch, change, billow } = motion;
    this.fighter.update(p, motion);
    const { arms } = this.fighter;

    // Jumping into the boar: see tuskChange.ts. His arms become its front legs.
    const { amount } = change, path = pathOf('tusk', change), down = ease(amount, 0.24, 0.5), chest = chestOf(change);
    // How far the change has taken over from his fighting stance.
    const taken = ease(amount, 0, change.back ? 0.24 : 0.12);
    if (taken) {
      const set = (name: string, x: number, y = 0, z = 0, share = taken) => this.body.bones.get(name)!.quaternion.slerp(turn(x, y, z), share);
      // Running, his step goes on into the jump.
      const stepping = change.back ? taken : lerp(taken, ease(amount, 0.06, 0.2), running(change));
      this.body.bones.get('pelvis')!.position.lerp(this.body.rest.get('pelvis')!.start, taken);
      for (const side of [-1, 1]) {
        const s = side > 0 ? 'r' : 'l';
        const { hip, knee, foot, out } = legOf(change, side, path.pitch);
        set(`thigh_${s}`, hip, 0, side * out, stepping);
        set(`calf_${s}`, knee, 0, 0, stepping);
        set(`foot_${s}`, foot, 0, 0, stepping);
      }
      const { arch, turn: twisted, lift } = chest, looking = clamp(-path.pitch * 0.74 - arch * 0.7 + lift, -0.7, 1.25);
      set('pelvis', 0, twisted * -0.3);
      set('spine_01', -0.03 + arch * 0.4, twisted * 0.3);
      set('spine_02', -0.02 + arch * 0.35, twisted * 0.5);
      set('spine_03', -0.02 + arch * 0.25, twisted * 0.5);
      // His eyes stay on where he is going.
      set('neck_01', pitch * 0.2 + looking * 0.48, twisted * -0.4);
      set('head', 0.02 + pitch * 0.3 + looking * 0.52, twisted * -0.4);
    }

    this.holdHand(p, dt);
    this.arms.forEach((arm, i) => {
      const { side } = arm;
      const { pose, base, shoulder } = arms[i]!;
      const own = i ? this.fighter.gesture(this.pose) : this.fighter.loosen(this.free);
      const changing = amount ? armOf(change, side) : undefined;
      if (changing) for (const part of ['swing', 'splay', 'twist', 'elbow'] as const) pose[part] = lerp(pose[part], changing[part], taken);
      arm.pose(pose, changing ? handOf([own, HAND_POSES.fist, HAND_POSES.claw, HAND_POSES.paw], changing.hand, this.grip) : own, 0, base.slerp(STILL, taken), [shoulder[0] * (1 - taken), shoulder[1] * (1 - taken)]);
      // The stone rides on the shoulder: it goes along with it on a run, its front tips up as the arm reaches ahead, and its end lifts with
      // raised fists.
      const reach = new THREE.Vector3(0, -1, 0).applyQuaternion(arm.swing);
      const ahead = Math.max(0, -reach.z) * (1 - down), lifted = Math.max(smoothstep(reach.y, -0.75, 0.6), down * 0.4);
      const s = side > 0 ? 'r' : 'l', stone = this.body.bones.get(`mantle_${s}`)!, tipped = ahead * 0.18;
      // It goes round the shoulder's own joint, a little less far than the shoulder does.
      const ride = turn(0, side * shoulder[0] * 0.85 * (1 - taken), side * shoulder[1] * 0.85 * (1 - taken)), joint = this.body.rest.get(`clavicle_${s}`)!.start;
      stone.quaternion.copy(ride).multiply(turn(tipped, 0, side * lifted * 0.5));
      stone.position.subVectors(this.body.rest.get(stone.name)!.start, joint).applyQuaternion(ride).add(joint).sub(this.body.rest.get('spine_03')!.start);
      // It tips over its lower end behind him, which would sink into his back otherwise.
      stone.position.y += tipped * 0.19;
      stone.position.z += tipped * 0.15;
      // The boar's stone plates are smaller.
      stone.scale.setScalar(lerp(1, 0.42, ease(amount, 0.18, 0.6)));
    });
    this.focus.position.lerpVectors(this.arms[1]!.tip, this.arms[1]!.palm, this.pose.palm);
    if (this.pose.palm > 0.5) this.focus.position.multiplyScalar(1.35);
    // The light that he gathers floats over his palm.
    const { hug, wind } = this.fighter;
    this.focus.position.addScaledVector(this.arms[1]!.back, -hug * lerp(0.03, 0.06 + 0.07 * wind.grown, wind.closed));

    path.spin.multiply(turn(0, -headingOf(change)));
    carryHunter(this.figure, 'tusk', path);
    this.shine.set(path.shine, hunterGone(change));
    // His fire: it grows with the charge, flares up when it is ready and then blazes on.
    const fed = p.spell === 'ember' && !taken ? Math.max(p.charge, this.fighter.leaving) : 0, peak = atPeak(p);
    if (peak && this.blaze === 0) this.flash = 1;
    this.flash *= Math.exp(-dt * 6);
    this.blaze = peak ? this.blaze + (1 - this.blaze) * (1 - Math.exp(-dt * 14)) : 0;
    const { blaze, flash } = this;
    this.ember.update(time, fed * 0.6 + blaze * 0.4 + flash);
    // Holding a full charge, he snarls the hardest.
    this.expression.update(peak && !p.over ? { ...p, over: 1 } : p, dt);
    this.lids.show(this.expression.now);
    this.gathering.update({ charge: p.spell === 'bolt' ? p.charge : 0, over: 0, held: hug, from: this.focus, drift, dt });
    this.held.update(p, { lit: (1 - taken) * (p.spell === 'ember' ? this.fighter.held : 1), hug, flash: Math.max(flash, this.fighter.flash), gilt: 0, fed, blaze, gathering: this.gathering }, motion);
    // The fire is right beside his face.
    this.shine.spare(this.fighter.heaving);
    const rush = new THREE.Vector3(0, -7 * hug * wind.strain * (1 + 0.35 * Math.sin(time * 8) * Math.sin(time * 5.3)), 0).add(drift);
    if (!billow) return;
    // The boar has no skirt, so its strips are drawn up under the belt.
    this.skirt.gathered = ease(amount, 0.16, 0.5);
    this.skirt.update(time, rush, this.thighs());
  }

  /** Where his thighs are, with the fur shorts on them, so that the skirt can lie over them. They stand out furthest in front. */
  private thighs(): Thigh[] {
    return ['l', 'r'].map((s) => {
      const { start, end } = this.body.rest.get(`thigh_${s}`)!, turn = this.body.bones.get(`thigh_${s}`)!.quaternion, ahead = new THREE.Vector3(0, 0, -0.048);
      return { from: ahead.clone().applyQuaternion(turn).add(start), to: end.clone().add(ahead).sub(start).applyQuaternion(turn).add(start), radius: [0.157, 0.15], turn };
    });
  }

  private holdHand(p: Player, dt: number): void {
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * (this.fighter.throwing ? 2.5 : 6)));
    const open = p.spell === 'bolt' ? this.opened : 0;
    for (const part of POSE_PARTS) {
      const { sprinting, within, hug, wind, turned, fiery } = this.fighter;
      const casting = lerp(lerp(HAND_POSES[p.spell][part], HAND_POSES.charged[part], open), handAround(CHARGE.hands.right, part, wind, turned), hug);
      const rest = lerp(lerp(HAND_POSES.guard[part], HAND_POSES.low[part], fiery), handAround(CHARGE.hands.left, part, wind, turned), hug);
      this.free[part] = lerp(lerp(rest, HAND_POSES.run[part], sprinting), lerp(HAND_POSES.hang[part], HAND_POSES.pump[part], sprinting), within);
      // Standing, the hand keeps the gesture of the spell it holds.
      const resting = lerp(HAND_POSES[p.spell][part], HAND_POSES.run[part], sprinting);
      this.pose[part] += (lerp(resting, casting, smoothstep(this.fighter.raised, 0, 1)) - this.pose[part]) * (1 - Math.exp(-dt * 18));
    }
  }
}

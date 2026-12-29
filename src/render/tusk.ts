import * as THREE from 'three';
import tuskData from '../assets/tusk/tusk.bin?inline';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryHunter, ease, hunterGone, pathOf, Shine } from './change';
import { Expression } from './expression';
import { Fighter, type Style } from './fighter';
import { Flame } from './flame';
import { Gathering } from './gathering';
import { openHand, type Figure, type Motion } from './figure';
import type { Force } from './flick';
import { Arm, POSE_PARTS, turn, type HandPose } from './limbs';
import { atPeak, BRUTE, css, glowSprite, magicColour, painted, recoloured, shaded, type Skin, SPELL_COLOURS, surface } from './palette';
import { type Anatomy, hunterPart, Morph } from './morph';
import { type Limb, Strip } from './shape';
import { armOf, chestOf, handOf, headingOf, legOf, running } from './tuskChange';
import { Lids, tuskLooks, tuskMouth } from './tuskLooks';
import { handAround, type Windup } from './windup';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

const HAND_POSES: Record<SpellId | 'charged' | 'guard' | 'run' | 'fist' | 'claw' | 'paw', HandPose> = {
  bolt: { roll: 1.4, wrist: 0.9, thumb: 0.1, index: 0.1, middle: 0.24, ring: 0.32, pinky: 0.4, palm: 1 },
  charged: { roll: 1.5, wrist: 1.05, thumb: -0.1, index: 0, middle: 0, ring: 0.03, pinky: 0.05, palm: 1 },
  ember: { roll: -1.5, wrist: 0, thumb: 0.1, index: 0.34, middle: 0.36, ring: 0.4, pinky: 0.46, palm: 1 },
  ray: { roll: 0.75, wrist: 0.12, thumb: 0.5, index: 0.06, middle: 1.15, ring: 1.22, pinky: 1.26, palm: 0 },
  // The free hand between casts: claws half closed, ready to grab.
  guard: { roll: 0.15, wrist: 0, thumb: 0.4, index: 0.6, middle: 0.66, ring: 0.7, pinky: 0.74, palm: 1 },
  // Running: palms to his sides, claws half closed.
  run: { roll: 0, wrist: 0, thumb: 0.45, index: 0.7, middle: 0.78, ring: 0.82, pinky: 0.86, palm: 1 },
  fist: { roll: 0.4, wrist: 0, thumb: 0.6, index: 1.15, middle: 1.2, ring: 1.2, pinky: 1.2, palm: 0.5 },
  // Torn open, with the claws spread.
  claw: { roll: 0.8, wrist: 0.55, thumb: -0.15, index: 0.3, middle: 0.26, ring: 0.3, pinky: 0.36, palm: 0.8 },
  // Flat on the ground, with the claws dug in.
  paw: { roll: 1.5, wrist: 1.2, thumb: 0, index: 0.25, middle: 0.25, ring: 0.25, pinky: 0.25, palm: 0.5 },
};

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
const STYLE: Style = {
  feet: { wide: 0.33, lead: 0.12, out: 0.4 },
  gaits: {
    run: { cycle: 3.7, ahead: 0.28, behind: 0.52, push: 0.14, swing: [[0.15, -0.32, 0.95], [0.36, 0.12, 1.7], [0.56, 0.76, 1.65], [0.72, 0.98, 1.25], [0.88, 0.78, 0.66]] },
    // Heavy side steps, close to the ground.
    strafe: { cycle: 4.5, ahead: 0.44, behind: 0.54, low: 0.08, push: 0.12, swing: [[0.16, -0.34, 1.1], [0.38, 0.12, 1.6], [0.6, 0.8, 1.65], [0.82, 1.1, 1.3]] },
    back: { cycle: 4.2, ahead: 0.46, behind: 0.36, low: 0.06, push: 0.12, swing: [[0.14, 1, 0.89], [0.3, 1.18, 1.41], [0.5, 0.93, 1.72], [0.7, 0.25, 1.39], [0.87, -0.32, 0.73]] },
  },
  run: { narrow: 0.12, lean: 0.36, bounce: 0.045, roll: 0.09, pump: 0.9 },
  restless: { pace: 1.7, sway: 0.03, bob: 0.01 },
  sprint: { right: [0.05, 0.38, 0.02, 1.4], left: [0.05, 0.38, 0.02, 1.4], body: [0, 0, 0.2, 0.06] },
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
    // A boulder throw: the fire is dragged back low, then hurled up and over.
    ember: {
      idle: { right: [0.5, 0.4, 0.3, 1.2], left: [0.5, 0.85, 0.25, 1.3], body: [-0.25, -0.15, 0.32, 0.12] },
      ready: { right: [0.7, 0.45, 0, 1.25], left: [0.85, 0.5, 0.35, 0.8], body: [-0.25, -0.25, 0.24, 0.1] },
      charge: { right: [-0.65, 0.5, 0, 0.75], left: [1.2, 0.4, 0.3, 0.5], body: [-0.45, -0.65, 0.3, 0.17] },
      strike: { right: [2.1, 0.2, 0.1, 0.3], left: [-0.4, 0.75, 0.2, 0.8], body: [0.15, 0.5, 0.3, 0.06] },
      recover: 4.5,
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
const ANATOMY: Anatomy = {
  torso: { bone: 'spine_02', at: [0, 1.17, -0.05], size: [0.52, 0.68, 0.42] },
  head: { bone: 'head', at: [0, 1.655, -0.09], size: [0.29, 0.36, 0.48] },
};
for (const [s, side] of [['l', -1], ['r', 1]] as const) {
  ANATOMY[`upper_${s}`] = { bone: `upperarm_${s}`, from: [side * 0.285, 1.4, -0.015], to: [side * 0.472, 1.185, -0.013], size: [0.2, 0.2] };
  ANATOMY[`fore_${s}`] = { bone: `lowerarm_${s}`, from: [side * 0.472, 1.185, -0.013], to: [side * 0.608, 1.055, -0.206], size: [0.15, 0.15] };
  ANATOMY[`hand_${s}`] = { bone: `hand_${s}`, from: [side * 0.608, 1.055, -0.206], to: [side * 0.66, 0.97, -0.33], size: [0.13, 0.12] };
  ANATOMY[`thigh_${s}`] = { bone: `thigh_${s}`, from: [side * 0.135, 0.93, -0.01], to: [side * 0.19, 0.5, -0.035], size: [0.25, 0.27] };
  ANATOMY[`shin_${s}`] = { bone: `calf_${s}`, from: [side * 0.19, 0.5, -0.035], to: [side * 0.235, 0.1, 0.005], size: [0.17, 0.18] };
  ANATOMY[`foot_${s}`] = { bone: `foot_${s}`, from: [side * 0.235, 0.1, 0.005], to: [side * 0.25, 0.02, -0.2], size: [0.16, 0.1] };
}

interface Facts {
  /** The outline of his hips under the belt, from the front towards his right. */
  hips: [number, number][];
  jewel: { at: [number, number, number]; facing: [number, number, number] };
}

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
export function wearHide(body: Body, { dye, pale }: Skin, coat: [number, number, number] = [150, 150, 150]): Map<string, THREE.Mesh> {
  const worn = new Map<string, THREE.Mesh>();
  const looks = {
    flesh: surface(0xffffff, { coloured: true, roughness: 0.62, rim: 0.45, grain: { strength: 0.26, scale: coat } }),
    fur: surface(0xffffff, { coloured: true, roughness: 1, rim: 0.05 }),
    leather: surface(0xffffff, { coloured: true, roughness: 0.72, rim: 0.5, grain: { strength: 0.28, scale: [110, 110, 110] } }),
    cloth: surface(dye!, { coloured: true, roughness: 0.62, rim: 0.6, grain: { strength: 0.25, scale: [120, 120, 120] } }),
    gold: surface(0xffffff, { coloured: true, roughness: 0.4, metalness: 0.5, rim: 0.5 }),
    stone: surface(0xffffff, { coloured: true, roughness: 0.75, rim: 0.5, grain: { strength: 0.16, scale: [26, 26, 26] } }),
    horn: surface(0xffffff, { coloured: true, roughness: 0.36, rim: 0.5 }),
    eyes: surface(0xffffff, { coloured: true, roughness: 0.15, rim: 0 }),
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

/** The live ember that sits in the gold setting on his strap. It faces -z. */
export class Ember {
  readonly group = new THREE.Group();
  private core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private glow = glowSprite(BRUTE.ember, 0.24, 0.5);

  constructor(place: Facts['jewel'], size = 1) {
    const lava = painted(128, 128, (c) => {
      c.fillStyle = '#c8320a';
      c.fillRect(0, 0, 128, 128);
      c.lineCap = 'round';
      // Bright cracks wander over darker crust.
      for (let i = 0; i < 46; i++) {
        const x = (i * 47) % 128, y = (i * 83) % 128, a = i * 2.4;
        c.strokeStyle = i % 3 ? 'rgb(255 150 40 / 0.8)' : 'rgb(255 236 150 / 0.95)';
        c.lineWidth = i % 3 ? 5 : 2.5;
        c.beginPath();
        c.moveTo(x, y);
        c.quadraticCurveTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14, x + Math.cos(a + 0.9) * 26, y + Math.sin(a + 0.9) * 26);
        c.stroke();
      }
    });
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.035, 20, 14).scale(1, 1, 0.45), new THREE.MeshBasicMaterial({ map: lava }));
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

/** A leather strip of the skirt with stitched edges and a gold point. */
function stripTexture(cloth: number, broad: boolean): THREE.Texture {
  return painted(128, 512, (c) => {
    c.fillStyle = css(cloth);
    c.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 90; i++) {
      c.fillStyle = i % 2 ? 'rgb(0 0 20 / 0.12)' : 'rgb(170 190 255 / 0.07)';
      c.fillRect((i * 37) % 128, (i * 101) % 512, 3 + (i % 5), 26 + ((i * 13) % 60));
    }
    c.strokeStyle = 'rgb(6 6 30 / 0.55)';
    c.lineWidth = 12;
    c.strokeRect(0, -20, 128, 560);
    c.strokeStyle = 'rgb(200 190 170 / 0.55)';
    c.setLineDash([9, 8]);
    c.lineWidth = 2.5;
    c.strokeRect(12, -20, 104, 560);
    c.setLineDash([]);
    // The tip is at the top of the picture.
    const end = broad ? 92 : 66;
    c.strokeStyle = c.fillStyle = css(BRUTE.gold);
    if (broad) {
      c.lineWidth = 26;
      c.strokeRect(0, 0, 128, end + 300);
      c.fillStyle = css(cloth);
      c.fillRect(0, end, 128, 512);
      c.fillStyle = css(BRUTE.gold);
      c.fillRect(0, 0, 128, 26);
      c.lineWidth = 11;
      c.stroke(new Path2D('M64 40 L104 104 L64 170 L24 104 Z'));
    } else {
      c.fillRect(0, 0, 128, end);
      c.fillStyle = 'rgb(60 34 10 / 0.75)';
      c.fill(new Path2D('M64 14 L98 38 L64 60 L30 38 Z'));
    }
    c.strokeStyle = 'rgb(60 34 10 / 0.6)';
    c.lineWidth = 3;
    c.strokeRect(3, 3, 122, end - 2);
  });
}

/** Tusk: a boar-headed brute with stone on his shoulders and an ember on his chest. */
export class Tusk implements Figure {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Object3D();
  readonly eyes = new THREE.Object3D();
  private figure = new THREE.Group();
  private body = new Body(this.figure, tuskData);
  private arms = [-1, 1].map((side) => new Arm(this.body, side));
  private skirt: Strip[] = [];
  private ember: Ember;
  /** The casting hand, and the one that isn't casting. */
  private pose = { ...HAND_POSES.ember };
  private free = { ...HAND_POSES.guard };
  /** The hand he has at the moment while he changes. */
  private grip = { ...HAND_POSES.guard };
  private opened = 0;
  private magic = glowSprite(SPELL_COLOURS.ember, 0.3);
  readonly flame = new Flame();
  private blaze = 0;
  private flash = 0;
  private fighter = new Fighter(this.body, STYLE, 'tusk');
  private expression: Expression;
  private gathering: Gathering;
  private lids: Lids;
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
    this.addSkirt(skin.dye!, hips);
    this.eyes.position.set(0, 1.7, -0.22);
    this.body.anchor('head').add(this.eyes, this.lids.mesh);
    this.body.bones.get('hand_r')!.add(this.focus);
    this.focus.add(this.magic, this.flame.mesh);
    this.shine = new Shine(this.figure, skin.pale ? skin.light.getHex() : BRUTE.ember);
    this.gathering = new Gathering('ground', this.shine);
    this.group.add(this.gathering.group);
  }

  /** Strips hang all the way round from the belt, with a broad one in front and behind. */
  private addSkirt(cloth: number, hips: [number, number][]): void {
    const [narrow, broad] = [false, true].map((wide) => surface(0xffffff, { map: stripTexture(cloth, wide), doubleSided: true, roughness: 0.6, rim: 0.6 }));
    const anchor = this.body.anchor('pelvis');
    const outline = (angle: number, out: THREE.Vector3) => {
      const at = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * hips.length, i = Math.floor(at), j = (i + 1) % hips.length;
      return out.set(lerp(hips[i]![0], hips[j]![0], at - i), 0, lerp(hips[i]![1], hips[j]![1], at - i));
    };
    const strip = (angle: number, width: number, length: number, wide: boolean, lift: number) => {
      const middle = outline(angle, new THREE.Vector3()), beside = outline(angle + 0.05, new THREE.Vector3());
      const across = beside.sub(middle).setLength(1), out = new THREE.Vector3(-across.z, 0, across.x);
      if (out.dot(middle) < 0) out.negate();
      const point = wide ? 0.13 : 0.1;
      const piece = new Strip(wide ? broad! : narrow!, (u, v, p) => {
        const end = Math.max(0, (v - 1 + point) / point);
        const half = (width / 2) * (0.86 + 0.14 * v) * (1 - end * 0.98);
        p.copy(middle).addScaledVector(across, (u * 2 - 1) * half).addScaledVector(out, lift + 0.022 + length * v * (wide ? 0.1 : 0.17));
        p.y = 1.01 - length * v;
      }, length * 0.8, angle, lift + 0.012);
      this.skirt.push(piece);
      anchor.add(piece.mesh);
    };
    for (const front of [0, Math.PI]) strip(front, 0.145, front ? 0.6 : 0.62, true, 0.02);
    for (const side of [-1, 1]) {
      [0.42, 0.76, 1.12, 1.5, 1.9, 2.3, 2.68].forEach((angle, i) => strip(side * angle, 0.082, 0.43 - (i % 2) * 0.015, false, i % 2 ? 0.005 : 0.012));
    }
  }

  cast(spell: SpellId, charge: number, force?: Force): void {
    this.fighter.cast(spell, charge, force);
    // His Ember has nothing beyond a full charge.
    this.expression.fire(charge, force === 'gold' || (spell === 'ember' && charge >= 1));
  }

  update(p: Player, motion: Motion): void {
    const { time, dt, drift, pitch, change, billow } = motion;
    this.fighter.update(p, motion);
    const { raised, arms } = this.fighter;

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
      const { pose, base } = arms[i]!;
      const own = i ? this.fighter.gesture(this.pose) : this.fighter.loosen(this.free);
      const changing = amount ? armOf(change, side) : undefined;
      if (changing) for (const part of ['swing', 'splay', 'twist', 'elbow'] as const) pose[part] = lerp(pose[part], changing[part], taken);
      arm.pose(pose, changing ? handOf([own, HAND_POSES.fist, HAND_POSES.claw, HAND_POSES.paw], changing.hand, this.grip) : own, 0, base.slerp(STILL, taken));
      // The stone rides on the shoulder: its front tips up as the arm reaches ahead, and its end lifts with raised fists.
      const reach = new THREE.Vector3(0, -1, 0).applyQuaternion(arm.swing);
      const ahead = Math.max(0, -reach.z) * (1 - down), lifted = Math.max(smoothstep(reach.y, -0.75, 0.6), down * 0.4);
      const stone = this.body.bones.get(`mantle_${side > 0 ? 'r' : 'l'}`)!;
      stone.quaternion.copy(turn(ahead * 0.28, 0, side * lifted * 0.5));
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
    const fed = p.spell === 'ember' && !taken ? p.charge : 0, peak = atPeak(p);
    if (peak && this.blaze === 0) this.flash = 1;
    this.flash *= Math.exp(-dt * 6);
    this.blaze = peak ? this.blaze + (1 - this.blaze) * (1 - Math.exp(-dt * 14)) : 0;
    const { blaze, flash } = this;
    this.flame.update(dt, fed ? 0.12 + fed * 0.15 + blaze * 0.08 + flash * 0.15 : 0, fed ? 0.25 + fed * 0.5 + blaze * 0.25 + flash * 0.35 : 0, Math.max(fed * 0.6, blaze));
    this.ember.update(time, fed * 0.6 + blaze * 0.4 + flash);
    // Holding a full charge, he snarls the hardest.
    this.expression.update(peak && !p.over ? { ...p, over: 1 } : p, dt);
    this.lids.show(this.expression.now);
    magicColour(p, this.magic.material.color);
    // A little magic smoulders in his hand between casts.
    const lit = Math.max(raised, 0.45 * (1 - taken)) * (p.spell === 'ember' ? this.fighter.held : 1);
    this.magic.material.opacity = lit * (1 - 0.6 * hug);
    this.gathering.update({ charge: p.spell === 'bolt' ? p.charge : 0, over: 0, held: hug, from: this.focus, drift, dt });
    this.magic.scale.setScalar(lit * (p.spell === 'bolt' ? 0.13 : 0.26) + p.charge * 0.35 + blaze * 0.25 + (flash + this.fighter.flash * 0.7) * 0.9);
    const limbs = this.legs(), rush = new THREE.Vector3(0, -7 * hug * wind.strain * (1 + 0.35 * Math.sin(time * 8) * Math.sin(time * 5.3)), 0).add(drift);
    if (!billow) return;
    for (const cloth of this.skirt) {
      // The boar has no skirt, so its strips are drawn up under the belt.
      cloth.gathered = ease(amount, 0.16, 0.5);
      cloth.update(time, rush, limbs);
    }
  }

  /** Where his thighs are, so that the skirt can lie over them. */
  private legs(): Limb[] {
    return ['l', 'r'].map((s) => {
      const { start, end } = this.body.rest.get(`thigh_${s}`)!;
      const knee = end.clone().sub(start).applyQuaternion(this.body.bones.get(`thigh_${s}`)!.quaternion).add(start);
      return { from: start, to: knee, radius: [0.15, 0.125], swing: { turn: this.body.bones.get(`thigh_${s}`)!.quaternion, rest: end } };
    });
  }

  private holdHand(p: Player, dt: number): void {
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * (this.fighter.throwing ? 2.5 : 6)));
    const open = p.spell === 'bolt' ? this.opened : 0;
    for (const part of POSE_PARTS) {
      const { sprinting, hug, wind, turned } = this.fighter;
      const casting = lerp(lerp(HAND_POSES[p.spell][part], HAND_POSES.charged[part], open), handAround(CHARGE.hands.right, part, wind, turned), hug);
      this.free[part] = lerp(lerp(HAND_POSES.guard[part], handAround(CHARGE.hands.left, part, wind, turned), hug), HAND_POSES.run[part], sprinting);
      // Standing, the hand keeps the gesture of the spell it holds.
      const resting = lerp(HAND_POSES[p.spell][part], HAND_POSES.run[part], sprinting);
      this.pose[part] += (lerp(resting, casting, smoothstep(this.fighter.raised, 0, 1)) - this.pose[part]) * (1 - Math.exp(-dt * 18));
    }
  }
}

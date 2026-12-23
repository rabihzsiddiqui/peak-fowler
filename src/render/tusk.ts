import * as THREE from 'three';
import tuskData from '../assets/tusk/tusk.bin?inline';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryHunter, ease, pathOf, Shine, swell } from './change';
import { openHand, type Figure, type Motion } from './figure';
import { Arm, POSE_PARTS, turn, type HandPose } from './limbs';
import { BRUTE, css, glowSprite, magicColour, painted, shaded, SPELL_COLOURS, surface } from './palette';
import { Cloth, type Limb } from './shape';

const { lerp, smoothstep } = THREE.MathUtils;

const HAND_POSES: Record<SpellId | 'charged' | 'idle' | 'fist' | 'paw', HandPose> = {
  bolt: { roll: 1.1, wrist: 0.25, thumb: 0.1, index: 0.12, middle: 0.36, ring: 0.5, pinky: 0.6, palm: 1 },
  charged: { roll: 1.5, wrist: 1.05, thumb: -0.1, index: 0, middle: 0, ring: 0.03, pinky: 0.05, palm: 1 },
  ember: { roll: -1.5, wrist: 0, thumb: 0.1, index: 0.34, middle: 0.36, ring: 0.4, pinky: 0.46, palm: 1 },
  ray: { roll: 0.6, wrist: 0, thumb: 0.45, index: 0, middle: 1, ring: 1.1, pinky: 1.15, palm: 0 },
  idle: { roll: 0.75, wrist: 0.05, thumb: 0.3, index: 0.4, middle: 0.46, ring: 0.52, pinky: 0.58, palm: 0.5 },
  fist: { roll: 0.4, wrist: 0, thumb: 0.6, index: 1.15, middle: 1.2, ring: 1.2, pinky: 1.2, palm: 0.5 },
  // Flat on the ground, with the claws dug in.
  paw: { roll: 1.5, wrist: 1.2, thumb: 0, index: 0.25, middle: 0.25, ring: 0.25, pinky: 0.25, palm: 0.5 },
};

interface Facts {
  /** The outline of his hips under the belt, from the front towards his right. */
  hips: [number, number][];
  jewel: { at: [number, number, number]; facing: [number, number, number] };
}

/**
 * Puts on every part of a model made by tools/bake-tusk.mjs. The strap is dyed in the player's colour, and `coat`
 * is the grain of the hide.
 */
export function wearHide(body: Body, cloth: number, coat: [number, number, number] = [150, 150, 150]): void {
  const looks = {
    flesh: surface(0xffffff, { coloured: true, roughness: 0.62, rim: 0.45, grain: { strength: 0.26, scale: coat } }),
    fur: surface(0xffffff, { coloured: true, roughness: 1, rim: 0.05 }),
    leather: surface(0xffffff, { coloured: true, roughness: 0.72, rim: 0.5, grain: { strength: 0.28, scale: [110, 110, 110] } }),
    cloth: surface(cloth, { coloured: true, roughness: 0.62, rim: 0.6, grain: { strength: 0.25, scale: [120, 120, 120] } }),
    gold: surface(0xffffff, { coloured: true, roughness: 0.4, metalness: 0.5, rim: 0.5 }),
    stone: surface(0xffffff, { coloured: true, roughness: 0.75, rim: 0.5, grain: { strength: 0.16, scale: [26, 26, 26] } }),
    horn: surface(0xffffff, { coloured: true, roughness: 0.36, rim: 0.5 }),
    eyes: surface(0xffffff, { coloured: true, roughness: 0.15, rim: 0 }),
  };
  for (const [name, material] of Object.entries(looks)) {
    const geometry = body.geometry(name);
    if (!geometry) continue;
    // Fur has many small tips that would cost a lot in shadows and hardly change them.
    shaded(body.wear(geometry, material)).castShadow = name !== 'fur';
  }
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

  update(time: number): void {
    const beat = 0.9 + 0.12 * Math.sin(time * 3.1) + 0.05 * Math.sin(time * 11);
    this.core.material.color.setScalar(beat);
    this.glow.material.opacity = 0.42 * beat;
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
  private figure = new THREE.Group();
  private body = new Body(this.figure, tuskData);
  private arms = [-1, 1].map((side) => new Arm(this.body, side));
  private skirt: Cloth[] = [];
  private ember: Ember;
  private pose = { ...HAND_POSES.ember };
  private opened = 0;
  private magic = glowSprite(SPELL_COLOURS.ember, 0.3);
  private raised = 0;
  private hold = 0;
  private shine: Shine;

  constructor(cloth: number) {
    this.group.add(this.figure);
    wearHide(this.body, cloth);
    const { hips, jewel } = this.body.facts as Facts;
    this.ember = new Ember(jewel);
    this.body.anchor('spine_03').add(this.ember.group);
    this.addSkirt(cloth, hips);
    this.body.bones.get('hand_r')!.add(this.focus);
    this.focus.add(this.magic);
    this.shine = new Shine(this.figure, BRUTE.ember);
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
      const piece = new Cloth(wide ? broad! : narrow!, (u, v, p) => {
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

  cast(): void {
    this.hold = 0.9;
    this.raised = 1;
  }

  update(p: Player, { time, dt, stride, drift, pitch, change, billow }: Motion): void {
    // Turning into the boar: both fists go up, then he drops onto all fours and his head comes up to look ahead.
    const { amount } = change;
    const up = swell(amount, 0, 0.44), down = ease(amount, 0.24, 0.5), busy = Math.max(up, down);
    if (amount > 0) this.hold = 0;
    this.hold = p.charge > 0 ? 0.5 : this.hold - dt;
    this.raised += ((this.hold > 0 ? 1 : 0) - this.raised) * (1 - Math.exp(-dt * 8));
    const bone = (name: string) => this.body.bones.get(name)!;

    const speed = Math.min(1, Math.hypot(drift.x, drift.z) / 6.5), still = 1 - speed;
    const step = stride * 1.75, forward = drift.z > 1 ? -1 : 1;
    for (const side of [-1, 1]) {
      const s = side > 0 ? 'r' : 'l';
      const phase = step + (side > 0 ? 0 : Math.PI);
      const lift = Math.max(0, Math.cos(phase));
      let hip = Math.sin(phase) * forward * 0.6 * speed + 0.06, knee = -(0.1 + lift * 0.95 * speed);
      if (!p.grounded) [hip, knee] = side > 0 ? [0.7, -1.1] : [0.1, -0.6];
      hip = lerp(hip + up * 0.25, 1.25, down);
      knee = lerp(knee - up * 0.5, -1.15, down);
      bone(`thigh_${s}`).quaternion.copy(turn(hip, 0, side * lerp(0.02 * still, 0.12, down)));
      bone(`calf_${s}`).rotation.x = knee;
      bone(`foot_${s}`).rotation.x = lerp(p.grounded ? -(hip + knee) * still + Math.max(0, -knee - 0.5) * -0.3 : -0.4, 0.1, down);
    }

    // He carries himself low, with his shoulders rolling from side to side as he walks.
    const breath = Math.sin(time * 1.3), sway = Math.sin(step) * speed;
    bone('pelvis').quaternion.copy(turn(0, sway * 0.12, sway * 0.05));
    bone('spine_01').quaternion.copy(turn(-0.03 - speed * 0.06 + up * 0.12, -sway * 0.08, -sway * 0.03));
    bone('spine_02').quaternion.copy(turn(-0.02 + breath * 0.008 + up * 0.1, -sway * 0.08, 0));
    bone('spine_03').quaternion.copy(turn(-0.02 + breath * 0.014 + up * 0.08, -sway * 0.08, -sway * 0.03));
    bone('neck_01').rotation.x = pitch * 0.2 + speed * 0.08 + down * 0.55;
    bone('head').quaternion.copy(turn(0.02 + pitch * 0.3 + speed * 0.08 + up * 0.15 + down * 0.6, sway * 0.08, 0.02 * still * Math.sin(time * 0.6)));

    this.holdHand(p, dt);
    for (const arm of this.arms) {
      const { side } = arm;
      const swing = Math.sin(step + (side > 0 ? Math.PI : 0)) * 0.42 * speed * forward;
      const raise = side > 0 ? this.raised : 0;
      const free = 1 - busy;
      arm.pose(
        lerp(swing + breath * 0.012, Math.PI / 2 + pitch - speed * 0.1, raise) * free + up * 2.75 + down * 1.62,
        lerp(lerp(0.3 + breath * 0.008, 0.06, raise), 0.1, busy),
        lerp(lerp(0.4 + speed * 0.5, 0.12, raise), 0.25, busy),
        down > 0.4 ? HAND_POSES.paw : up > 0.15 ? HAND_POSES.fist : side > 0 ? this.pose : HAND_POSES.idle,
      );
      // The stone rides on the shoulder: its front tips up as the arm reaches ahead, and its end lifts with raised fists.
      const ahead = raise * (1 - busy), lifted = Math.max(ahead * 0.18, up, down * 0.4);
      bone(`mantle_${side > 0 ? 'r' : 'l'}`).quaternion.copy(turn(ahead * 0.28, 0, side * (lifted * 0.55 + breath * 0.012)));
    }
    this.focus.position.lerpVectors(this.arms[1]!.tip, this.arms[1]!.palm, this.pose.palm);
    if (this.pose.palm > 0.5) this.focus.position.multiplyScalar(1.35);

    const path = pathOf('tusk', change);
    const bob = p.grounded ? Math.abs(Math.sin(step)) * 0.05 * speed : 0;
    carryHunter(this.figure, 'tusk', path, -speed * 0.1 * forward * (1 - busy), bob * (1 - busy));
    this.shine.set(path.shine);
    this.ember.update(time);
    magicColour(p, this.magic.material.color);
    this.magic.material.opacity = this.raised;
    this.magic.scale.setScalar(this.raised * (p.spell === 'bolt' ? 0.13 : 0.26) + p.charge * 0.35);
    const limbs = this.legs();
    if (billow) for (const cloth of this.skirt) cloth.update(time, drift, limbs);
  }

  /** Where his thighs are, so that the skirt can lie over them. */
  private legs(): Limb[] {
    return ['l', 'r'].map((s) => {
      const { start, end } = this.body.rest.get(`thigh_${s}`)!;
      const knee = end.clone().sub(start).applyQuaternion(this.body.bones.get(`thigh_${s}`)!.quaternion).add(start);
      return { from: start, to: knee, radius: [0.13, 0.105] };
    });
  }

  private holdHand(p: Player, dt: number): void {
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * 6));
    const open = p.spell === 'bolt' ? this.opened : 0;
    for (const part of POSE_PARTS) {
      const casting = lerp(HAND_POSES[p.spell][part], HAND_POSES.charged[part], open);
      this.pose[part] += (lerp(HAND_POSES.idle[part], casting, smoothstep(this.raised, 0, 1)) - this.pose[part]) * (1 - Math.exp(-dt * 18));
    }
  }
}

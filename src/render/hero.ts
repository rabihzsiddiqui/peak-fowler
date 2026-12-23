import * as THREE from 'three';
import bodyData from '../assets/body/body.bin?inline';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryHunter, ease, pathOf, Shine, swell } from './change';
import { wearFace } from './face';
import { openHand, type Figure, type Motion } from './figure';
import { buildHair } from './hair';
import { Arm, DOWN, POSE_PARTS, turn, type HandPose } from './limbs';
import { dress, type Outfit } from './outfit';
import { dyes, glowSprite, HERO, magicColour, rehue, shaded, SPELL_COLOURS, surface } from './palette';
import { grid, type Limb } from './shape';

const HAND_POSES: Record<SpellId | 'charged' | 'idle' | 'wing', HandPose> = {
  bolt: { roll: 1.1, wrist: 0.25, thumb: 0.1, index: 0.1, middle: 0.38, ring: 0.55, pinky: 0.68, palm: 1 },
  charged: { roll: 1.5, wrist: 1.15, thumb: -0.1, index: -0.05, middle: -0.05, ring: -0.02, pinky: 0, palm: 1 },
  ember: { roll: -1.5, wrist: 0, thumb: 0.1, index: 0.3, middle: 0.32, ring: 0.36, pinky: 0.42, palm: 1 },
  ray: { roll: 0.6, wrist: 0, thumb: 0.45, index: 0, middle: 1.1, ring: 1.2, pinky: 1.25, palm: 0 },
  // Fingers long and together, like the tip of a wing.
  wing: { roll: 1.5, wrist: 0, thumb: 0.1, index: 0.02, middle: 0.04, ring: 0.06, pinky: 0.08, palm: 0.5 },
  idle: { roll: 0.25, wrist: 0.05, thumb: 0.05, index: 0.14, middle: 0.2, ring: 0.26, pinky: 0.32, palm: 0.5 },
};

const { lerp } = THREE.MathUtils;
const HEAD = 1.2;
/** Jewellery is too thin to cast a shadow that shows. */
const fine = (mesh: THREE.Mesh) => Object.assign(mesh, { receiveShadow: true });

export class Hero implements Figure {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Object3D();
  private figure = new THREE.Group();
  private body = new Body(this.figure, bodyData);
  private outfit: Outfit;
  private arms = [-1, 1].map((side) => new Arm(this.body, side));
  private pose = { ...HAND_POSES.bolt };
  private opened = 0;
  private magic = glowSprite(SPELL_COLOURS.bolt, 0.3);
  private raised = 0;
  private hold = 0;
  private shine: Shine;

  /** Opponents have her hair and clothes in their own colour. */
  constructor(cloth?: number) {
    this.group.add(this.figure);
    shaded(this.body.wear(this.body.geometry('skin'), surface(HERO.skin, { roughness: 0.52, rim: 0.4 })));
    wearFace(this.body, cloth);
    this.outfit = dress(this.body, dyes(cloth));

    const { head } = this.body.size;
    const hair = buildHair(cloth);
    hair.position.set(0, head.eyes, (head.front + head.back) / 2);
    this.body.anchor('head').add(hair);
    // A head a little larger than life, as in an animated film.
    this.body.bones.get('head')!.scale.setScalar(HEAD);

    this.body.bones.get('hand_r')!.add(this.focus);
    this.focus.add(this.magic);
    for (const arm of this.arms) this.addJewellery(arm);
    this.shine = new Shine(this.figure, rehue(new THREE.Color(0x3f6dff), cloth).getHex());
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

  cast(): void {
    this.hold = 0.9;
    this.raised = 1;
  }

  update(p: Player, { time, dt, stride, drift, pitch, change, billow }: Motion): void {
    // Turning into the bird: a dip with the arms gathered, then they sweep out and up, and beat down once.
    // Heading forwards it is a leap: one knee drives up, her chest lifts and her arms open early.
    // Coming out of the bird's dive she tucks up for the flip and opens again to land.
    const { amount, dive } = change, leap = change.leap * (1 - dive);
    const tuck = dive * swell(amount, 0.06, 0.6);
    const dip = swell(amount, 0, lerp(0.24, 0.16, leap)) * lerp(1, 0.6, leap), glide = ease(amount, lerp(0.2, 0.3, leap), lerp(0.5, 0.56, leap)) * (1 - dive);
    const spread = ease(amount, lerp(lerp(0.1, 0.03, leap), 0.34, dive), lerp(lerp(0.38, 0.27, leap), 0.56, dive)), soar = leap * swell(amount, 0.05, 0.62), drive = leap * swell(amount, 0.02, 0.5);
    const beat = 0.5 * swell(amount, 0.34, 0.6) - 0.45 * swell(amount, 0.12, 0.42);
    if (amount > 0) this.hold = 0;
    this.hold = p.charge > 0 ? 0.5 : this.hold - dt;
    this.raised += ((this.hold > 0 ? 1 : 0) - this.raised) * (1 - Math.exp(-dt * 9));
    const bone = (name: string) => this.body.bones.get(name)!;

    const speed = Math.min(1, Math.hypot(drift.x, drift.z) / 7);
    const still = 1 - speed;
    const step = stride * 1.9;
    // She steps backwards when moving back, and floats a little when in the air.
    const forward = drift.z > 1 ? -1 : 1;
    for (const side of [-1, 1]) {
      const s = side > 0 ? 'r' : 'l';
      const phase = step + (side > 0 ? 0 : Math.PI);
      const lift = Math.max(0, Math.cos(phase));
      let hip = Math.sin(phase) * forward * 0.62 * speed, knee = -(0.04 + lift * 1.05 * speed);
      // Standing, one knee is a little bent.
      if (side < 0) { hip += 0.1 * still; knee -= 0.16 * still; }
      if (!p.grounded) [hip, knee] = side > 0 ? [0.55, -1] : [-0.1, -0.45];
      // Changing, she crouches to spring and then trails her legs out behind.
      hip = lerp(hip + dip * 0.7, side > 0 ? 0.1 : -0.12, glide);
      knee = lerp(knee - dip * 1.15, side > 0 ? -0.45 : -0.2, glide);
      hip = lerp(hip, side > 0 ? 1.05 : -0.5, drive);
      knee = lerp(knee, side > 0 ? -1.25 : -0.35, drive);
      hip = lerp(hip, side > 0 ? 1.55 : 1.35, tuck);
      knee = lerp(knee, -1.9, tuck);
      bone(`thigh_${s}`).quaternion.copy(turn(hip, side * -0.05 * still, side * 0.03 * still));
      bone(`calf_${s}`).rotation.x = knee;
      bone(`foot_${s}`).rotation.x = p.grounded && !glide ? -(hip + knee) * still - Math.max(0, -knee - 0.4) * 0.35 : -0.35 - glide * 0.5;
    }

    // Weight rests on one hip, and her chest turns against her steps.
    const breath = Math.sin(time * 1.6);
    const sway = Math.sin(step) * speed;
    bone('pelvis').quaternion.copy(turn(0, sway * 0.12, 0.03 * still));
    bone('spine_01').quaternion.copy(turn(-0.02, -sway * 0.08, -0.03 * still));
    bone('spine_02').quaternion.copy(turn(-0.02 + breath * 0.006 + soar * 0.16 - tuck * 0.22, -sway * 0.08, -0.015 * still));
    bone('spine_03').quaternion.copy(turn(0.01 + breath * 0.008 + soar * 0.2 - tuck * 0.22, -sway * 0.06, 0.01 * still));
    // Her eyes stay on where she is going as her body tips forwards.
    bone('neck_01').rotation.x = pitch * 0.2 + speed * 0.04 + glide * 0.5 - tuck * 0.25;
    bone('head').quaternion.copy(turn(pitch * 0.3 + speed * 0.06 + glide * 0.55, 0, 0.02 * still * Math.sin(time * 0.5)));

    this.holdHand(p, dt);
    for (const arm of this.arms) {
      const { side } = arm;
      const swing = Math.sin(step + (side > 0 ? Math.PI : 0)) * 0.45 * speed * forward;
      const raise = side > 0 ? this.raised : 0;
      arm.pose(
        lerp(lerp(swing - 0.04 + breath * 0.01, Math.PI / 2 + pitch - speed * 0.12, raise) + dip * 0.5 + tuck * 0.9, 0, spread),
        lerp(lerp(0.16 + speed * 0.1, 0.02, raise) - dip * 0.12, 1.62 + soar * 0.3, spread),
        lerp(lerp(0.2 + speed * 0.55, 0.05, raise) + dip * 0.8 + tuck * 1.1, 0.06, spread),
        spread > 0.3 ? HAND_POSES.wing : side > 0 ? this.pose : HAND_POSES.idle,
        beat * spread,
      );
    }
    this.focus.position.lerpVectors(this.arms[1]!.tip, this.arms[1]!.palm, this.pose.palm);

    if (billow) this.outfit.drape.follow(this.arms.map((arm) => arm.swing));
    const path = pathOf('kestrel', change);
    const bob = p.grounded ? Math.abs(Math.sin(step)) * 0.035 * speed - 0.004 * still : 0;
    carryHunter(this.figure, 'kestrel', path, -speed * 0.12 * forward * (1 - glide), bob * (1 - glide));
    this.shine.set(path.shine);
    magicColour(p, this.magic.material.color);
    this.magic.material.opacity = this.raised;
    this.magic.scale.setScalar(this.raised * (p.spell === 'bolt' ? 0.11 : 0.2) + p.charge * 0.35 + (p.over >= 1 ? 0.3 + Math.sin(time * 34) * 0.05 : 0));
    const limbs = this.legs();
    for (const cloth of this.outfit.cape) {
      cloth.unfolded = ease(amount, lerp(lerp(0.12, 0.05, leap), 0.3, dive), lerp(lerp(0.42, 0.32, leap), 0.56, dive));
      cloth.sweep = beat * spread;
      if (billow) cloth.update(time, drift);
    }
    if (billow) for (const cloth of this.outfit.skirt) cloth.update(time, drift, limbs);
  }

  /** Where her thighs and calves are, measured from her hips, so that the skirt can lie over them. */
  private legs(): Limb[] {
    return ['l', 'r'].flatMap((s) => {
      const hip = this.body.rest.get(`thigh_${s}`)!, shin = this.body.rest.get(`calf_${s}`)!;
      const thigh = this.body.bones.get(`thigh_${s}`)!.quaternion, calf = this.body.bones.get(`calf_${s}`)!.quaternion;
      const knee = hip.end.clone().sub(hip.start).applyQuaternion(thigh).add(hip.start);
      const ankle = shin.end.clone().sub(shin.start).applyQuaternion(calf).applyQuaternion(thigh).add(knee);
      return [{ from: hip.start, to: knee, radius: [0.094, 0.064] }, { from: knee, to: ankle, radius: [0.064, 0.045] }];
    });
  }

  /** Each spell has its own gesture, the same ones as in first person. */
  private holdHand(p: Player, dt: number): void {
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * 6));
    const open = p.spell === 'bolt' ? this.opened : 0;
    for (const part of POSE_PARTS) {
      const casting = lerp(HAND_POSES[p.spell][part], HAND_POSES.charged[part], open);
      this.pose[part] += (lerp(HAND_POSES.idle[part], casting, this.raised) - this.pose[part]) * (1 - Math.exp(-dt * 20));
    }
  }
}

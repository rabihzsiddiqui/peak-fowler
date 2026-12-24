import * as THREE from 'three';
import boarData from '../assets/tusk/boar.bin?inline';
import type { Player } from '../sim/game';
import { Body } from './body';
import { animalGone, carryAnimal, ease, pathOf, Shine, swell } from './change';
import type { Figure, Motion } from './figure';
import { type Anatomy, Morph, type PartName } from './morph';
import { BRUTE, type Skin } from './palette';
import { Ember, wearHide } from './tusk';

const { lerp, clamp } = THREE.MathUtils;

/** Its parts, matched with Tusk's in tusk.ts. */
const ANATOMY: Anatomy = {
  torso: { bone: 'body', at: [0, 0.6, 0.13], size: [0.68, 0.94, 0.6], tilt: -Math.PI / 2 },
  head: { bone: 'head', at: [0, 0.59, -0.55], size: [0.42, 0.48, 0.56], tilt: -0.3 },
};
const PARTS: Record<string, PartName> = { head: 'head' };
for (const [s, side] of [['l', -1], ['r', 1]] as const) {
  ANATOMY[`upper_${s}`] = { bone: `f${s}_upper`, from: [side * 0.2, 0.46, -0.14], to: [side * 0.2, 0.24, -0.14], size: [0.22, 0.3] };
  ANATOMY[`fore_${s}`] = { bone: `f${s}_lower`, from: [side * 0.2, 0.24, -0.14], to: [side * 0.2, 0.08, -0.14], size: [0.14, 0.15] };
  ANATOMY[`hand_${s}`] = { bone: `f${s}_lower`, from: [side * 0.2, 0.08, -0.14], to: [side * 0.2, 0, -0.17], size: [0.13, 0.14] };
  ANATOMY[`thigh_${s}`] = { bone: `b${s}_upper`, from: [side * 0.2, 0.46, 0.47], to: [side * 0.2, 0.24, 0.57], size: [0.22, 0.3] };
  ANATOMY[`shin_${s}`] = { bone: `b${s}_lower`, from: [side * 0.2, 0.24, 0.57], to: [side * 0.2, 0.08, 0.5], size: [0.13, 0.15] };
  ANATOMY[`foot_${s}`] = { bone: `b${s}_lower`, from: [side * 0.2, 0.08, 0.5], to: [side * 0.2, 0, 0.42], size: [0.13, 0.12] };
  Object.assign(PARTS, { [`f${s}_upper`]: `upper_${s}`, [`f${s}_lower`]: `fore_${s}`, [`b${s}_upper`]: `thigh_${s}`, [`b${s}_lower`]: `shin_${s}` });
}

/** Tusk's boar: the same mane, tusks, stone and ember on four legs. */
export class Boar implements Figure {
  readonly group = new THREE.Group();
  private animal = new THREE.Group();
  private body = new Body(this.animal, boarData);
  private ember: Ember;
  readonly shine: Shine;
  readonly morph = new Morph(this.body, ANATOMY, (name) => PARTS[name]);

  constructor(skin: Skin) {
    this.group.add(this.animal);
    wearHide(this.body, skin, [120, 90, 34]);
    this.ember = new Ember((this.body.facts as { jewel: ConstructorParameters<typeof Ember>[0] }).jewel, 1.05);
    this.body.anchor('body').add(this.ember.group);
    this.shine = new Shine(this.animal, skin.pale ? skin.light.getHex() : BRUTE.ember);
  }

  update(p: Player, { time, stride, drift, pitch, change }: Motion): void {
    const t = change.amount, settled = ease(t, 0.62, 1), path = pathOf('tusk', change);
    const pace = Math.hypot(drift.x, drift.z);
    const speed = Math.min(1, pace / 6) * settled, charge = clamp((pace - 10) / 8, 0, 1) * settled;
    const forward = drift.z > 1 ? -1 : 1;
    const bone = (name: string) => this.body.bones.get(name)!;

    // Opposite feet move together at a trot. When he charges, the front pair and the back pair take turns.
    const step = stride * lerp(3.1, 2.1, charge);
    const legs: [string, number, number][] = [['fr', 0, 0], ['bl', 0, 2.4], ['fl', Math.PI, 0.5], ['br', Math.PI, 2.9]];
    for (const [name, trot, gallop] of legs) {
      const phase = step + lerp(trot, gallop, charge), back = name[0] === 'b';
      let swing = Math.sin(phase) * forward * lerp(0.42, 0.75, charge) * speed;
      let bend = Math.max(0, Math.cos(phase)) * lerp(0.7, 1, charge) * speed;
      // In the air his legs reach out ahead and behind.
      if (!p.grounded) [swing, bend] = [lerp(swing, back ? -0.5 : 0.55, settled), lerp(bend, 0.35, settled)];
      // He lands on straight front legs with his hind legs gathered.
      const landing = swell(t, 0.48, 0.8);
      bone(`${name}_upper`).rotation.x = swing + landing * (back ? 0.35 : 0.2);
      bone(`${name}_lower`).rotation.x = (back ? 1 : -1) * bend - landing * (back ? 0.4 : 0);
    }

    // His head stays low, dips to put the tusks forward in a charge, and is thrown up as he takes shape.
    const breath = Math.sin(time * 1.9), calm = 1 - speed;
    const toss = 0.45 * swell(t, 0.5, 0.95);
    bone('head').rotation.set(
      toss + pitch * 0.2 * settled + breath * 0.025 * calm - speed * 0.05 - charge * 0.22 + Math.sin(step * 2) * 0.05 * speed,
      Math.sin(time * 0.5) * 0.08 * calm * settled, 0,
    );
    bone('tail').rotation.set(0.1 - speed * 0.7, 0, Math.sin(time * 2.3) * 0.25 + Math.sin(step) * 0.2 * speed);
    bone('body').scale.setScalar(1 + breath * 0.006);

    // He lands heavily: squashed by the slam, then springing back up past his full height.
    const squash = 0.26 * swell(t, 0.46, 0.7) - 0.12 * swell(t, 0.68, 0.98);
    this.animal.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.35);
    const bob = Math.abs(Math.sin(step)) * lerp(0.05, 0.11, charge) * speed;
    const lean = p.grounded ? Math.sin(step + 0.8) * lerp(0.02, 0.09, charge) * speed : clamp(drift.y * 0.04, -0.35, 0.35) * settled;
    carryAnimal(this.animal, path, 0.55, lean, bob - squash * 0.5);
    this.shine.set(path.shine, animalGone(change));
    this.ember.update(time);
  }
}

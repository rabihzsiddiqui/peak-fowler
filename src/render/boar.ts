import * as THREE from 'three';
import boarData from '../assets/tusk/boar.bin?inline';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryAnimal, ease, pathOf, Shine, swell } from './change';
import type { Figure, Motion } from './figure';
import { BRUTE } from './palette';
import { Ember, wearHide } from './tusk';

const { lerp, clamp } = THREE.MathUtils;

/** Tusk's boar: the same mane, tusks, stone and ember on four legs. */
export class Boar implements Figure {
  readonly group = new THREE.Group();
  private animal = new THREE.Group();
  private body = new Body(this.animal, boarData);
  private ember: Ember;
  private shine: Shine;

  constructor(cloth: number) {
    this.group.add(this.animal);
    wearHide(this.body, cloth, [120, 90, 34]);
    this.ember = new Ember((this.body.facts as { jewel: ConstructorParameters<typeof Ember>[0] }).jewel, 1.05);
    this.body.anchor('body').add(this.ember.group);
    this.shine = new Shine(this.animal, BRUTE.ember);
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
    this.shine.set(path.shine);
    this.ember.update(time);
  }
}

import * as THREE from 'three';
import boarData from '../assets/tusk/boar.bin?inline';
import type { Player } from '../sim/game';
import { Body } from './body';
import { BoarMoves, FEET, type Foot, type FootId } from './boarMoves';
import { animalGone, carryAnimal, ease, pathOf, Shine, swell, timeOf } from './change';
import type { Figure, Motion } from './figure';
import { type Anatomy, Morph, type PartName } from './morph';
import { BRUTE, type Skin } from './palette';
import { type Climb, gradeOf, Sole } from './treads';
import { Ember, wearHide } from './tusk';
import { AIRBORNE, flightOf, headingOf, stretchOf } from './tuskChange';

/** Its parts, matched with Tusk's in tusk.ts. */
export const ANATOMY: Anatomy = {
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

const { acos, atan, atan2, cos, exp, hypot, min, max, sin } = Math;
/** The point he tips and turns about, and how far his feet stand from the hips they hang from. */
const MIDDLE = new THREE.Vector3(0, 0.55, 0.12);
const LESS = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/** A leg of two parts that bends to reach the ground: the front ones like a knee, the hind ones like a heel. */
interface Leg {
  id: FootId;
  back: boolean;
  upper: THREE.Bone;
  lower: THREE.Bone;
  hoof: THREE.Bone;
  /** The bone it hangs from. */
  from: THREE.Bone;
  /** Where the hoof's joint stands, in his own space. */
  stands: THREE.Vector3;
  /** Both lengths, and how far ahead of straight down each part points at rest. */
  long: [number, number];
  rest: [number, number];
  /** What the hoof stands on. */
  sole: Sole;
}

const AT = new THREE.Vector3(), LOOSE = new THREE.Vector3(), ROOT = new THREE.Matrix4(), HANG = new THREE.Matrix4();
const forwards = (v: THREE.Vector3) => atan2(-v.z, -v.y);

/** Tusk's boar: the same mane, tusks, stone and ember on four legs. How he moves is in boarMoves.ts. */
export class Boar implements Figure {
  readonly group = new THREE.Group();
  private animal = new THREE.Group();
  /** All of him, turned and tipped as he runs. */
  private trunk = new THREE.Group();
  private body = new Body(this.trunk, boarData);
  private ember: Ember;
  private moves = new BoarMoves(Math.random, () => !!LESS?.matches);
  private legs: Leg[];
  /** How steeply the stairs below him climb the way he runs. He tips along with them. */
  private grade = 0;
  readonly shine: Shine;
  readonly morph = new Morph(this.body, ANATOMY, (name) => PARTS[name]);

  constructor(skin: Skin) {
    this.group.add(this.animal);
    this.animal.add(this.trunk);
    wearHide(this.body, skin, { strength: 0.52, scale: [150, 125, 24], lean: 0.55 });
    this.ember = new Ember((this.body.facts as { jewel: ConstructorParameters<typeof Ember>[0] }).jewel, 1.05);
    this.body.anchor('chest').add(this.ember.group);
    this.shine = new Shine(this.animal, skin.pale ? skin.light.getHex() : BRUTE.ember);
    this.legs = FEET.map((id) => {
      const [upper, lower, hoof] = ['upper', 'lower', 'hoof'].map((part) => this.bone(`${id}_${part}`)) as [THREE.Bone, THREE.Bone, THREE.Bone];
      // The leg swings to the side as a whole before it bends.
      upper.rotation.order = 'ZYX';
      return {
        id, back: id[0] === 'b', upper, lower, hoof, from: upper.parent as THREE.Bone, stands: this.body.rest.get(`${id}_hoof`)!.start,
        long: [lower.position.length(), hoof.position.length()], rest: [forwards(lower.position), forwards(hoof.position)], sole: new Sole(0.05, 0.03),
      };
    });
  }

  private bone(name: string): THREE.Bone {
    return this.body.bones.get(name)!;
  }

  /** Moves a bone from its place at rest. */
  private shift(name: string, x: number, y: number, z: number): void {
    const bone = this.bone(name), { rest } = this.body, from = bone.parent instanceof THREE.Bone ? rest.get(bone.parent.name)!.start : undefined;
    bone.position.copy(rest.get(name)!.start).add(AT.set(x, y, z));
    if (from) bone.position.sub(from);
  }

  update(p: Player, { time, drift, pitch, dt, change, climb }: Motion): void {
    const t = change.amount, whole = ease(t, 0.4, 0.64), path = pathOf('tusk', change);
    // The jump he changes in is only drawn, so it is added to how he really moves. His legs and his weight then follow it.
    const flight = t > 0 && t < 1 ? flightOf(change, timeOf(change, 'tusk')) : { aloft: false, up: 0 };
    const pose = this.moves.update({
      right: drift.x, up: drift.y + flight.up, ahead: -drift.z, yaw: this.group.rotation.y, pitch, grounded: p.grounded && !flight.aloft, cooldown: p.ramCooldown,
      ramming: p.ramTime > 0, dive: p.dive === null ? 0 : Math.asin(-p.ramDir.y),
    }, whole, dt);

    // He lands heavily: squashed by it, then springing back up past his full height. Before he jumps back up, he crouches.
    const { down } = AIRBORNE.into, { off } = AIRBORNE.back, low = change.back ? swell(1 - t, 0, off * 1.3) : swell(t, down - 0.03, down + 0.13);
    const squash = change.back ? 0.14 * low - 0.1 * swell(1 - t, off, off + 0.24) : 0.17 * low - 0.08 * swell(t, down + 0.12, 1), landing = change.back ? 0 : low;
    // Until he has turned towards the way he runs himself, the jump turns him.
    path.spin.multiply(TURNED.setFromAxisAngle(UP, -headingOf(change) * (1 - whole)));
    this.animal.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.35);
    carryAnimal(this.animal, path, MIDDLE.y, 0, -squash * 0.5);

    // Up and down stairs he keeps along with them.
    const { trunk } = this, steep = climb && p.grounded ? gradeOf(climb, sin(pose.heading), -cos(pose.heading)) * whole : 0;
    this.grade += (steep - this.grade) * (1 - exp(-dt * 14));
    trunk.rotation.set(pose.pitch + atan(this.grade) * 0.9, -pose.heading, pose.roll, 'YXZ');
    trunk.position.copy(MIDDLE).negate().applyEuler(trunk.rotation).add(MIDDLE);
    trunk.position.y += pose.height - this.grade * MIDDLE.z;

    for (const name of ['chest', 'rump', 'head'] as const) this.bone(name).rotation.set(...pose[name], 'YXZ');
    this.shift('chest', 0, 0, -pose.long * 0.5);
    this.shift('rump', 0, 0, pose.long * 0.5);
    // His head is thrown up as he lands.
    this.bone('head').rotation.x += change.back ? 0 : 0.4 * swell(t, down - 0.04, 1);
    pose.ears.forEach(([back, out], i) => this.bone(i ? 'ear_l' : 'ear_r').rotation.set(back, 0, i ? out : -out));
    this.bone('tail').rotation.set(-pose.tail[0], pose.tail[1], 0);
    this.bone('tail_tip').rotation.set(-pose.tip[0], pose.tip[1], 0);
    pose.mane.forEach(([x, y, z], i) => this.shift(`mane_${i + 1}`, x, y, z));
    this.shift('belly', 0, pose.belly.up, 0);
    this.bone('belly').scale.setScalar(1 + pose.belly.full);

    trunk.updateMatrix();
    this.bone('body').updateMatrix();
    const stretch = stretchOf(change);
    if (stretch) {
      for (const { id, back } of this.legs) {
        const { hang } = pose.feet[id];
        hang.ahead += (back ? -0.22 : 0.3) * stretch;
        hang.up += (back ? 0.06 : 0.16) * stretch;
      }
    }
    for (const leg of this.legs) this.stand(leg, pose.feet[leg.id], pose.heading, landing, climb, dt);
    this.shine.set(path.shine, animalGone(change));
    this.ember.update(time);
  }

  /** Bends a leg so that its foot is where it should be, whatever the body above it does. */
  private stand({ back, upper, lower, hoof, from, stands, long: [a, b], rest, sole }: Leg, foot: Foot, heading: number, landing: number, climb: Climb | undefined, dt: number): void {
    // On the ground a foot keeps to the ground. In the air it hangs from the body, tipped along with it.
    const { hang, loose } = foot;
    AT.set(stands.x + foot.right, stands.y + foot.up, stands.z - foot.ahead - landing * (back ? 0.1 : 0.05));
    AT.x -= MIDDLE.x;
    AT.z -= MIDDLE.z;
    AT.applyAxisAngle(UP, -heading).add(LOOSE.set(MIDDLE.x, 0, MIDDLE.z));
    AT.y += sole.under(climb, AT.x, AT.z, -heading, ease(foot.up, 0.03, 0.09), dt);
    AT.applyMatrix4(HANG.copy(this.trunk.matrix).invert());
    AT.lerp(LOOSE.set(stands.x, stands.y + hang.up, stands.z - hang.ahead), loose);
    from.updateMatrix();
    AT.applyMatrix4(ROOT.multiplyMatrices(this.bone('body').matrix, from.matrix).invert()).sub(upper.position);

    const out = atan2(AT.x - (lower.position.x + hoof.position.x), -AT.y), down = hypot(AT.x, AT.y);
    const far = min(hypot(down, AT.z), (a + b) * 0.999), way = atan2(-AT.z, down), side = back ? -1 : 1;
    const corner = (x: number, y: number, z: number) => acos(max(-1, min(1, (x * x + y * y - z * z) / (2 * x * y))));
    const thigh = way + side * corner(a, far, b) - rest[0], shin = way - side * corner(far, b, a) - rest[1];
    upper.rotation.set(thigh, 0, out);
    lower.rotation.x = shin - thigh;
    const tipped = (this.trunk.rotation.x + from.rotation.x) * (1 - loose);
    hoof.rotation.x = max(-1.5, min(1.1, -(foot.curl + (hang.curl - foot.curl) * loose) - shin * (1 - loose) - tipped));
  }
}

const UP = new THREE.Vector3(0, 1, 0), TURNED = new THREE.Quaternion();

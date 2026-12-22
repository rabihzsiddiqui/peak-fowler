import * as THREE from 'three';
import birdData from '../assets/bird/bird.bin?inline';
import type { Player } from '../sim/game';
import { Body } from './body';
import { carryAnimal, ease, pathOf, Shine } from './change';
import type { Figure, Motion } from './figure';
import { pendant } from './outfit';
import { HERO, painted, shaded, surface } from './palette';

const { lerp, clamp, degToRad } = THREE.MathUtils;

interface Facts {
  /** The long feathers: `turn` is each one's angle from straight back towards the wing tip when the wing is open. */
  fans: { bone: string; side: number; turn: number }[];
  jewel: { at: [number, number, number]; lean: number };
}

/** How far each part of a wing turns to fold it, measured from its open position. */
const FOLD = { arm: -0.84, fore: 0.88, hand: -1.25 };
type Part = keyof typeof FOLD;
/** Where a folded wing's feathers point, as an angle from straight back. */
const TUCKED = { t: degToRad(3), s: degToRad(2), p: degToRad(0.5) };
/** Space to keep between a wing tip and a wall. */
const SPARE = 0.05;

interface Wing {
  side: number;
  arm: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  feathers: { bone: THREE.Bone; part: Part; fold: number; outer: number }[];
  /** How far it is folded now, from 0 to 1. */
  fold: number;
}

/** Fine barbs on both sides of a pale shaft, with a few gaps along the edges. The tip is at the top. */
function featherTexture(): THREE.Texture {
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

/** Kestrel's bird: a small falcon with her fringe, her dress and her pendant. Its wings fold to fit the space it has. */
export class Bird implements Figure {
  readonly group = new THREE.Group();
  private animal = new THREE.Group();
  private bird = new THREE.Group();
  private body = new Body(this.bird, birdData);
  private wings: Wing[];
  private tail: { bone: THREE.Bone; turn: number }[] = [];
  /** How far a wing tip reaches from the middle at each step from open to folded. */
  private reach: number[] = [];
  private shine: Shine;
  /** How far its tail is lifted out of the way of a wall behind it, from 0 to 1. */
  private cocked = 0;

  /** `cloth` dyes the long feathers. */
  constructor(cloth = 0x6c38c8) {
    this.group.add(this.animal);
    this.animal.add(this.bird);
    this.bird.position.z = 0.07; // keeps its beak out of a wall it has run into
    const map = featherTexture();
    const looks = {
      plumes: surface(0xffffff, { coloured: true, map, doubleSided: true, roughness: 0.6, rim: 0.22 }),
      dyed: surface(cloth, { coloured: true, map, doubleSided: true, roughness: 0.52, rim: 0.3 }),
      horn: surface(0xffffff, { coloured: true, roughness: 0.4, rim: 0.4 }),
      gold: surface(HERO.gold, { metalness: 0.8, roughness: 0.32 }),
      eyes: surface(0xffffff, { coloured: true, roughness: 0.12, rim: 0 }),
    };
    for (const [name, material] of Object.entries(looks)) shaded(this.body.wear(this.body.geometry(name), material));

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
      return { side, ...parts, feathers, fold: 0 };
    });
    this.tail = fans.filter((f) => !f.side).map(({ bone: id, turn }) => ({ bone: bone(id), turn }));

    const gem = pendant();
    gem.scale.setScalar(0.62);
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
    this.shine = new Shine(this.animal, 0x3f6dff);
  }

  /** Folds a wing and raises it. `bend` lets its outer half trail behind the stroke. */
  private poseWing({ side, arm, fore, hand, feathers }: Wing, fold: number, raise: number, bend: number): void {
    const f = fold * fold * (3 - 2 * fold);
    arm.rotation.set(0, side * FOLD.arm * f, side * raise);
    fore.rotation.set(0, side * (FOLD.fore - FOLD.arm) * f, side * bend * 0.5);
    hand.rotation.set(0, side * (FOLD.hand - FOLD.fore) * f, side * bend * 0.6);
    for (const { bone, part, fold: turn, outer } of feathers) bone.rotation.set(0, side * (turn - FOLD[part]) * f, side * bend * 0.35 * outer);
  }

  /** The least fold at which a wing fits beside a wall this far away. */
  private foldFor(room: number): number {
    const i = this.reach.findIndex((r) => r <= room - SPARE);
    if (i < 0) return 1;
    if (!i) return 0;
    const wide = this.reach[i - 1]!, narrow = this.reach[i]!;
    return (i - (room - SPARE - narrow) / (wide - narrow)) / 20;
  }

  update(p: Player, { time, dt, drift, pitch, change, space }: Motion): void {
    // Out of the change it carries on its last wing beat, then settles into its own rhythm.
    const settled = ease(change.amount, 0.62, 1);
    const pace = clamp(Math.hypot(drift.x, drift.z) / 13, 0, 1), rising = !p.grounded && drift.y > -1.5;
    const bone = (name: string) => this.body.bones.get(name)!;

    // Skimming fast, the wings sweep back. It opens them wide to climb and half shuts them to drop.
    const wish = (p.grounded ? lerp(0.12, 0.42, pace) : rising ? 0 : 0.34) * settled;
    const speed = rising ? 15 : lerp(5, 7.5, pace), swing = rising ? 0.62 : lerp(0.2, 0.1, pace);
    const stroke = -Math.cos((change.amount - 0.5) * Math.PI * 5);
    for (const wing of this.wings) {
      const goal = Math.max(wish, this.foldFor(wing.side < 0 ? space.left : space.right));
      // It folds quickly for a wall and opens again at its ease.
      wing.fold += (goal - wing.fold) * (1 - Math.exp(-dt * (goal > wing.fold ? 26 : 9)));
      const open = 1 - wing.fold;
      const own = 0.1 * open + Math.sin(time * speed) * swing * open - 0.12 * wing.fold;
      const trail = -0.08 + Math.sin(time * speed - 1.1) * swing * 0.9;
      this.poseWing(wing, wing.fold, lerp((-0.1 + stroke * 0.8) * open, own, settled), lerp(stroke * 0.5, trail, settled) * open);
    }

    // The tail fans out to climb, turn and stop, and closes at speed.
    const fan = clamp(lerp(0.75, 0.25, pace) + (rising ? 0.5 : 0) + Math.abs(drift.x) * 0.05, 0.15, 1.1) * settled + (1 - settled);
    for (const { bone: feather, turn } of this.tail) feather.rotation.y = turn * (fan - 1);
    const behind = 1 - clamp((space.behind - 0.45) / 0.65, 0, 1);
    this.cocked += (behind * change.amount - this.cocked) * (1 - Math.exp(-dt * 24));
    bone('tail').rotation.set(-this.cocked * 1.35 + (rising ? 0.18 : 0.05) * settled + Math.sin(time * 2.4 - 0.6) * 0.03, clamp(drift.x * 0.025, -0.3, 0.3), 0);
    for (const [name, side] of [['l', -1], ['r', 1]] as const) {
      for (let i = 0; i < 5; i++) {
        const wave = Math.sin(time * 5.2 - i * 0.9 + side * 0.5) * (0.05 + i * 0.022);
        bone(`stream${i}_${name}`).rotation.set(-this.cocked * 0.1 + wave + clamp(drift.y * 0.012, -0.12, 0.12), side * 0.03 * i * (1 - pace) - clamp(drift.x * 0.012, -0.12, 0.12), 0);
      }
    }

    const path = pathOf('kestrel', change);
    const lean = p.grounded ? pitch * 0.15 : clamp(drift.y * 0.05, -0.4, 0.5);
    // Its head stays level while its body tips.
    bone('head').rotation.set(clamp(pitch * 0.35 - lean * 0.6, -0.4, 0.4) * settled + Math.sin(time * 1.3) * 0.02, clamp(-drift.x * 0.03, -0.25, 0.25) + Math.sin(time * 0.7) * 0.08 * (1 - pace) * settled, 0);
    this.animal.scale.setScalar(lerp(0.86, 1, settled));
    carryAnimal(this.animal, path, 0, lean * settled, Math.sin(time * 2.4) * 0.03 * settled);
    this.shine.set(path.shine);
  }
}

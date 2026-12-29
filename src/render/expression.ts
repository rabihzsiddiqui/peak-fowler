import * as THREE from 'three';
import type { Scale } from './mouth';

/*
 * What a hunter's face shows while they fight: one look as they fire, one while a charge builds, one as they let it go
 * with a shout, one when they are hurt, one when they cry out from it, and blinking while they stand still.
 *
 * Each look says how far places on the face move. The finished head is moved by it once, when the first of its kind is
 * made, and the graphics card blends the results. Without any of them the face is exactly as it was sculpted. How the
 * faces move is in kestrelLooks.ts and tuskLooks.ts.
 */

const { lerp, smoothstep } = THREE.MathUtils;

export type LookId = 'smirk' | 'stare' | 'wince' | 'cry' | 'blink' | 'shout';
/**
 * How far a look moves a place on the face: x towards their right, y up from the eyes and z forwards. `point` is the number
 * of the point that is there, because both lips have one where they touch.
 */
export type Bend = (look: LookId, x: number, y: number, z: number, out: THREE.Vector3, point: number) => THREE.Vector3;

const AT = new THREE.Vector3(), HERE = new THREE.Vector3(), BESIDE = new THREE.Vector3(), ABOVE = new THREE.Vector3(), AHEAD = new THREE.Vector3();
const STRETCH = new THREE.Matrix3();
const STEP = 0.5;

/** Gives a part of a face its looks. `unit` is what they are measured in, and `middle` and `behind` are the place that they are measured from. */
export function bend(part: THREE.Mesh, looks: LookId[], { unit, middle, behind }: Scale, move: Bend): void {
  const { geometry } = part;
  // Every hunter of a kind shares the result.
  if (!geometry.morphAttributes.position) {
    const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
    const moved: THREE.BufferAttribute[] = [], turned: THREE.BufferAttribute[] = [];
    for (const id of looks) {
      const by = new Float32Array(position.count * 3), tilt = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i) / unit, y = (position.getY(i) - middle) / unit, z = (behind - position.getZ(i)) / unit;
        if (move(id, x, y, z, HERE, i).lengthSq() < 1e-4) continue;
        by.set([HERE.x * unit, HERE.y * unit, -HERE.z * unit], i * 3);
        // How the light falls on the skin once it has been stretched like that.
        move(id, x + STEP, y, z, BESIDE, i).sub(HERE).divideScalar(STEP);
        move(id, x, y + STEP, z, ABOVE, i).sub(HERE).divideScalar(STEP);
        move(id, x, y, z + STEP, AHEAD, i).sub(HERE).divideScalar(STEP);
        STRETCH.set(1 + BESIDE.x, ABOVE.x, AHEAD.x, BESIDE.y, 1 + ABOVE.y, AHEAD.y, BESIDE.z, ABOVE.z, 1 + AHEAD.z).invert().transpose();
        AT.set(normal.getX(i), normal.getY(i), -normal.getZ(i)).applyMatrix3(STRETCH).normalize();
        tilt.set([AT.x - normal.getX(i), AT.y - normal.getY(i), -AT.z - normal.getZ(i)], i * 3);
      }
      moved.push(Object.assign(new THREE.BufferAttribute(by, 3), { name: id }));
      turned.push(new THREE.BufferAttribute(tilt, 3));
    }
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = moved;
    geometry.morphAttributes.normal = turned;
  }
  part.updateMorphTargets();
}

/** How quickly each look comes, and how quickly it goes again. */
const PACE = { smirk: [26, 6], stare: [9, 5], wince: [40, 5.5], cry: [55, 30], shout: [42, 11] } as const;
/** Seconds that the smirk stays after a shot, and the shortest and longest wince. */
const SMIRK = 0.55, WINCE = [0.16, 0.4] as const;
/**
 * Seconds that a shout lasts, as long as the voice does: with a charged shot, and with one at its strongest. `least` is the
 * charge from which they shout, and how far the mouth opens then. A full charge opens it `most`, and the strongest all the way.
 */
const SHOUT = { short: 0.3, long: 0.68, from: 0.5, least: 0.5, most: 0.85 };
/** How far the mouth opens, and how quickly, while they can be heard straining to charge a spell. */
const STRAIN = { wide: 0.3, pace: 16 };
/** How quickly the mouth follows the call of a jump, which is over in a moment. */
const CALL = 45;
/** Seconds between blinks, how often one is followed by another at once, and how long the eyes take to shut and to open. */
const BLINK = { least: 2, most: 5.5, twice: 0.15, shut: 0.06, open: 0.11 };

/** What can be heard from them right now: their voice straining to charge a spell, and how far a cry of pain or the call of a jump opens the mouth, from 0 to 1. */
export interface Heard {
  straining?: boolean;
  crying?: number;
  calling?: number;
}

/** What decides how they look. */
export interface Mood {
  charge: number;
  /** How far an overcharge has built up. */
  over: number;
  health: number;
  grounded: boolean;
  vel: { x: number; z: number };
}

/** Decides what a face shows, and moves from one look to the next. */
export class Expression {
  /** How strongly each look shows. They never add up to more than one. */
  readonly now: Record<LookId, number> = { smirk: 0, stare: 0, wince: 0, cry: 0, blink: 0, shout: 0 };
  private coming = { smirk: 0, stare: 0, wince: 0, cry: 0, shout: 0 };
  private smirking = 0;
  /** Seconds that are left of a shout, how long it lasts, and how wide the mouth opens. */
  private shouting = 0;
  private breath = 1;
  private wide = 0;
  private wincing = 0;
  private pain = 0;
  private health?: number;
  /** Seconds until the next blink, and since the last one began. */
  private rest = BLINK.least;
  private blinked = Infinity;
  private shapes: { part: THREE.Mesh; looks: LookId[] }[];

  /** `mouth` is what lies behind the lips, which is only drawn while they are apart. */
  constructor(parts: THREE.Mesh[], private mouth: THREE.Object3D) {
    this.shapes = parts.map((part) => ({ part, looks: Object.keys(part.morphTargetDictionary!) as LookId[] }));
  }

  /** They smirk after a quick shot, and let a charged one go with a shout. `strongest` is for a shot that nothing goes beyond. */
  fire(charge: number, strongest: boolean): void {
    const loud = charge >= SHOUT.from;
    this.smirking = loud ? 0 : SMIRK;
    this.shouting = this.breath = loud ? (strongest ? SHOUT.long : SHOUT.short) : 0;
    this.wide = strongest ? 1 : lerp(SHOUT.least, SHOUT.most, smoothstep(charge, SHOUT.from, 1));
  }

  update({ charge, over, health, grounded, vel }: Mood, dt: number, { straining = false, crying = 0, calling = 0 }: Heard = {}): void {
    const lost = (this.health ?? health) - health;
    this.health = health;
    if (lost > 0) {
      this.pain = Math.max(this.wincing > 0 ? this.pain : 0, Math.min(1, 0.55 + lost / 60));
      this.wincing = lerp(...WINCE, this.pain);
    }
    const { coming, now } = this;
    const go = (look: keyof typeof PACE, to: number, pace: number = PACE[look][to > coming[look] ? 0 : 1]) => {
      coming[look] += (to - coming[look]) * (1 - Math.exp(-dt * pace));
      if (coming[look] < 0.002) coming[look] = 0;
    };
    // Whoever is beaten doesn't recover from it.
    go('wince', health <= 0 ? 1 : this.wincing > 0 || crying > 0.2 ? this.pain : 0);
    go('cry', crying);
    go('stare', smoothstep(charge, 0.12, 0.9) * 0.62 + Math.min(1, over) * 0.38);
    go('smirk', this.smirking > 0 ? 1 : 0);
    // The mouth closes a little as the breath runs out.
    if (this.shouting > 0 && health > 0) go('shout', this.wide * lerp(0.7, 1, this.shouting / this.breath));
    else if (calling > 0 && health > 0) go('shout', calling, CALL);
    else if (straining && health > 0) go('shout', STRAIN.wide, STRAIN.pace);
    else go('shout', 0);
    this.wincing -= dt;
    this.smirking -= dt;
    this.shouting -= dt;
    this.blink(dt, grounded && Math.hypot(vel.x, vel.z) < 0.3 && !charge && this.smirking <= 0 && this.wincing <= 0 && this.shouting <= 0 && health > 0);

    // Pain comes before everything else, and the mouth opens as they cry out from it. Then a shout, a charge and last a smirk.
    let left = 1;
    for (const look of ['cry', 'wince', 'shout', 'stare', 'smirk'] as const) {
      now[look] = coming[look] * left;
      left -= now[look];
    }
    now.blink = lidded(this.blinked) * left;
    this.mouth.visible = now.shout > 0 || now.cry > 0;
    for (const { part, looks } of this.shapes) looks.forEach((id, i) => (part.morphTargetInfluences![i] = now[id]));
  }

  /** Standing still, they blink every few seconds. A blink that has begun is finished, whatever happens. */
  private blink(dt: number, idle: boolean): void {
    this.blinked += dt;
    if (!idle) this.rest = Math.max(this.rest, BLINK.least / 2);
    else if ((this.rest -= dt) <= 0) {
      this.blinked = 0;
      this.rest = Math.random() < BLINK.twice ? 0.3 : lerp(BLINK.least, BLINK.most, Math.random());
    }
  }
}

/** How far the lids are down, some seconds after a blink began. */
const lidded = (t: number) => smoothstep(t, 0, BLINK.shut) * (1 - smoothstep(t, BLINK.shut + 0.02, BLINK.shut + 0.02 + BLINK.open));

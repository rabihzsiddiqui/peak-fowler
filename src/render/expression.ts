import * as THREE from 'three';
import { LOWER, UNIT, UPPER } from './face';

/*
 * What Kestrel's face shows while she fights: a smirk as she fires, a hard stare while a charge builds, and a wince when
 * she is hurt. The looks follow the "Gentle smile" and "Determined" heads on her reference sheet.
 *
 * Each look says how far places on her face move. The finished head is moved by it once, when the first Kestrel is made,
 * and the graphics card blends the results. Without any of them her face is exactly as it was sculpted.
 *
 * Units are those of tools/sculpt-face.mjs, about a millimetre, from the point between the eyes: x towards her right,
 * y up and z forwards.
 */

const { lerp, smootherstep, smoothstep } = THREE.MathUtils;
const bump = (x: number, width: number) => Math.exp(-((x / width) ** 2));

/** Her left side and her right side. */
type Sides = [left: number, right: number];
interface Look {
  /** How far the inner and the outer ends of the brows go up, and how far the brows draw together. */
  inner: Sides;
  outer: Sides;
  pinch: number;
  /** How much of the open eye the upper lid covers, more so towards the nose, and how much the lower one does. */
  upper: Sides;
  lower: Sides;
  /** How far the cheeks are pushed up. */
  cheek: Sides;
  /** How far the corners of the mouth go outwards and up, and how far the middle goes up. */
  out: Sides;
  up: Sides;
  middle: number;
  /** How much thinner the lips are pressed. */
  press: number;
}

export type LookId = 'smirk' | 'stare' | 'wince';
const LOOKS: Record<LookId, Look> = {
  // Only on her left, away from the arm that casts, so that it can be seen past her hand.
  smirk: { inner: [1.4, -2.2], outer: [3.4, -0.8], pinch: 0.4, upper: [0.05, 0.1], lower: [0.24, 0.1], cheek: [1.2, 0.1], out: [6, 0.8], up: [6.8, -0.2], middle: 0.2, press: 0.12 },
  stare: { inner: [-6.4, -6.4], outer: [1, 1], pinch: 2.6, upper: [0.13, 0.13], lower: [0.26, 0.26], cheek: [0.2, 0.2], out: [1.4, 1.4], up: [-3, -3], middle: 0, press: 0.3 },
  // One eye shuts and the other nearly does.
  wince: { inner: [-6.6, -6], outer: [-3.2, -2], pinch: 3.6, upper: [0.58, 0.48], lower: [0.42, 0.36], cheek: [1.2, 1], out: [5, 3.8], up: [-1.4, -3], middle: 1.2, press: 0.42 },
};
export const LOOK_IDS = Object.keys(LOOKS) as LookId[];

/** A smooth line through points that go from left to right. */
function line(points: [number, number][]): (x: number) => number {
  const slope = points.map((_, i) => {
    const a = points[Math.max(0, i - 1)]!, b = points[Math.min(points.length - 1, i + 1)]!;
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x) => {
    const i = points.findIndex(([at]) => at >= x);
    if (i <= 0) return points.at(i ? -1 : 0)![1];
    const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!, long = x1 - x0, t = (x - x0) / long;
    return y0 * (1 + 2 * t) * (1 - t) ** 2 + slope[i - 1]! * long * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) + slope[i]! * long * t * t * (t - 1);
  };
}
/** The edges of the lids. In the picture of her face y points down. */
const upperLid = line(UPPER.map(([x, y]) => [x, -y])), lowerLid = line(LOWER.map(([x, y]) => [x, -y]));

const arc = (away: number, radius: number) => (away ** 2 / radius) * (0.5 + (away / radius) ** 2 / 8);
/** How far back the eye curves, as in tools/sculpt-face.mjs. The lids slide over it. */
const eyeball = (x: number, y: number) => -arc(Math.abs(x) - 21, 47) - arc(y + 1, 25);
/** How far back her face curves beside her mouth and up towards the nose. The corners of the mouth slide over it. */
const teeth = (x: number, y: number) => 0.2 * y - 41 * Math.abs(x / 47) ** 2.6;

/**
 * How far a look moves a place on her face. `stiff` is for the line and the lashes on the lids, which go along with the
 * edge of the lid instead of stretching with the skin.
 */
function shift(look: Look, x: number, y: number, stiff: boolean, out: THREE.Vector3): THREE.Vector3 {
  const a = Math.abs(x), right = smootherstep(x, -12, 12);
  const of = ([l, r]: Sides) => lerp(l, r, right);

  // The brows slide down over the eyes, and the skin between them and the lids folds up.
  // Over the bridge of the nose there is no lid to fold against, so it moves less and more evenly there.
  const beside = smootherstep(a, 0, 22);
  const brow = smootherstep(y, lerp(-24, 0, beside), 15) * (1 - smootherstep(y, 24, 60));
  const lift = lerp(of(look.inner), of(look.outer), smootherstep(a, 12, 60)) * lerp(0.6, 1, beside) * brow;
  const draw = -look.pinch * (x / 20) * Math.exp((1 - (x / 20) ** 2) / 2) * brow;

  const top = upperLid(a), bottom = lowerLid(a), gap = top - bottom;
  const shut = of(look.upper) + of(look.lower), slant = lerp(0.25, -0.2, smoothstep(a, 20, 54)) * (1 - shut);
  const drop = -gap * of(look.upper) * (1 + slant), rise = gap * of(look.lower);
  let lid = 0;
  if (y > top) lid = drop * bump(stiff ? 0 : y - top, 9);
  else if (y < bottom) lid = rise * bump(stiff ? 0 : bottom - y, 9);
  else if (gap > 0) lid = lerp(rise, drop, (y - bottom) / gap);
  // A closing lid is a little thicker, so that the eye doesn't show through halfway.
  const over = eyeball(x, y + lid) - eyeball(x, y) + 0.08 * Math.abs(lid);

  const cheek = of(look.cheek) * bump(a - 36, 17) * bump(y + 27, 13);

  // The corners of the mouth carry the skin around them along, further up the cheek than down to the chin.
  const u = a / 17, near = bump(y + 60, y > -60 ? 17 : 12);
  const across = Math.sign(x) * of(look.out) * u * Math.exp((1 - u * u) / 2) * near;
  const curl = (of(look.up) * u * u * Math.exp(1 - u * u) + look.middle * bump(x, 9)) * near;
  const thin = -look.press * (y + 60.3) * bump(y + 60.3, 8) * bump(x, 24);
  const round = teeth(x + across, y + curl) - teeth(x, y);

  return out.set(draw + across, lift + lid + 2.4 * cheek + curl + thin, over + 1.1 * cheek + round);
}

const AT = new THREE.Vector3(), BESIDE = new THREE.Vector3(), ABOVE = new THREE.Vector3();
const STEP = 0.5;

/** Moves a shape by each of the looks. `eyes` is the height of her eyes. Every Kestrel shares the result. */
function addLooks(geometry: THREE.BufferGeometry, eyes: number, stiff: boolean): void {
  if (geometry.morphAttributes.position) return;
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const moved: THREE.BufferAttribute[] = [], turned: THREE.BufferAttribute[] = [];
  for (const id of LOOK_IDS) {
    const look = LOOKS[id], by = new Float32Array(position.count * 3), tilt = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) / UNIT, y = (position.getY(i) - eyes) / UNIT;
      // The back of her head stays as it is.
      const share = smoothstep(-position.getZ(i) / UNIT, 52, 84);
      if (!share || y > 60) continue;
      shift(look, x, y, stiff, AT).multiplyScalar(share);
      shift(look, x + STEP, y, stiff, BESIDE).multiplyScalar(share).sub(AT).divideScalar(STEP);
      shift(look, x, y + STEP, stiff, ABOVE).multiplyScalar(share).sub(AT).divideScalar(STEP);
      by.set([AT.x * UNIT, AT.y * UNIT, -AT.z * UNIT], i * 3);
      // How the light falls on the skin once it has been stretched like that.
      const nx = normal.getX(i), ny = normal.getY(i), nz = -normal.getZ(i), wide = 1 + BESIDE.x, tall = 1 + ABOVE.y;
      AT.set(
        tall * nx - BESIDE.y * ny + (BESIDE.y * ABOVE.z - tall * BESIDE.z) * nz,
        -ABOVE.x * nx + wide * ny + (ABOVE.x * BESIDE.z - wide * ABOVE.z) * nz,
        (wide * tall - ABOVE.x * BESIDE.y) * nz,
      ).normalize();
      tilt.set([AT.x - nx, AT.y - ny, nz - AT.z], i * 3);
    }
    moved.push(new THREE.BufferAttribute(by, 3));
    turned.push(new THREE.BufferAttribute(tilt, 3));
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = moved;
  geometry.morphAttributes.normal = turned;
}

/** How quickly each look comes, and how quickly it goes again. */
const PACE: Record<LookId, [come: number, go: number]> = { smirk: [26, 6], stare: [9, 5], wince: [40, 5.5] };
/** Seconds that the smirk stays after a shot, and the shortest and longest wince. */
const SMIRK = 0.55, WINCE = [0.16, 0.4] as const;

/** Decides what her face shows, and moves from one look to the next. */
export class Expression {
  private shown: Record<LookId, number> = { smirk: 0, stare: 0, wince: 0 };
  private smirking = 0;
  private wincing = 0;
  private pain = 0;
  private health?: number;
  private parts: THREE.Mesh[];

  constructor({ face, lashes }: { face: THREE.Mesh; lashes: THREE.Mesh }, eyes: number) {
    addLooks(face.geometry, eyes, false);
    addLooks(lashes.geometry, eyes, true);
    this.parts = [face, lashes];
    for (const part of this.parts) part.updateMorphTargets();
  }

  /** She smirks after a quick shot. After a charged one her stare lasts until it has left her hand. */
  fire(quick: boolean): void {
    this.smirking = quick ? SMIRK : 0;
  }

  update({ charge, over, health }: { charge: number; over: number; health: number }, dt: number): void {
    const lost = (this.health ?? health) - health;
    this.health = health;
    if (lost > 0) {
      this.pain = Math.max(this.wincing > 0 ? this.pain : 0, Math.min(1, 0.55 + lost / 60));
      this.wincing = lerp(...WINCE, this.pain);
    }
    // Whoever is beaten doesn't recover from it.
    const hurt = health <= 0 ? 1 : this.wincing > 0 ? this.pain : 0;
    const stare = smoothstep(charge, 0.12, 0.9) * 0.62 + Math.min(1, over) * 0.38;
    this.wincing -= dt;
    this.smirking -= dt;
    const { shown } = this;
    const go = (look: LookId, to: number) => {
      shown[look] += (to - shown[look]) * (1 - Math.exp(-dt * PACE[look][to > shown[look] ? 0 : 1]));
      if (shown[look] < 0.002) shown[look] = 0;
    };
    go('wince', hurt);
    go('stare', stare);
    go('smirk', this.smirking > 0 ? 1 : 0);
    // Pain comes before everything else, and a charge before a smirk. Looks don't add up.
    const calm = 1 - shown.wince, free = calm * (1 - shown.stare);
    for (const { morphTargetInfluences: now } of this.parts) LOOK_IDS.forEach((id, i) => (now![i] = shown[id] * (id === 'wince' ? 1 : id === 'stare' ? calm : free)));
  }
}

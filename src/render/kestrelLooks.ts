import * as THREE from 'three';
import type { Body } from './body';
import { bend, type LookId } from './expression';
import { LOWER, UNIT, UPPER } from './face';
import { type Along, type Inside, isLow, type Lips, openMouth, part } from './mouth';

/*
 * How Kestrel's face moves for each of her looks: a smirk as she fires, a hard stare while a charge builds, a shout as she
 * lets it go, a wince when she is hurt, and blinking. They follow the "Gentle smile" and "Determined" heads on her reference sheet.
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
  /** How far her jaw drops and her upper lip lifts. */
  open: number;
  lift: number;
}

const LOOKS: Record<LookId, Look> = {
  // Only on her left, away from the arm that casts, so that it can be seen past her hand.
  smirk: { inner: [1.4, -2.2], outer: [3.4, -0.8], pinch: 0.4, upper: [0.05, 0.1], lower: [0.24, 0.1], cheek: [1.2, 0.1], out: [6, 0.8], up: [6.8, -0.2], middle: 0.2, press: 0.12, open: 0, lift: 0 },
  stare: { inner: [-6.4, -6.4], outer: [1, 1], pinch: 2.6, upper: [0.13, 0.13], lower: [0.26, 0.26], cheek: [0.2, 0.2], out: [1.4, 1.4], up: [-3, -3], middle: 0, press: 0.3, open: 0, lift: 0 },
  // One eye shuts and the other nearly does.
  wince: { inner: [-6.6, -6], outer: [-3.2, -2], pinch: 3.6, upper: [0.58, 0.48], lower: [0.42, 0.36], cheek: [1.2, 1], out: [5, 3.8], up: [-1.4, -3], middle: 1.2, press: 0.42, open: 0, lift: 0 },
  blink: { inner: [0, 0], outer: [0, 0], pinch: 0, upper: [0.86, 0.86], lower: [0.14, 0.14], cheek: [0, 0], out: [0, 0], up: [0, 0], middle: 0, press: 0, open: 0, lift: 0 },
  shout: { inner: [-6.8, -6.8], outer: [2.4, 2.4], pinch: 2.8, upper: [0.08, 0.08], lower: [0.24, 0.24], cheek: [1.1, 1.1], out: [-0.6, -0.6], up: [0, 0], middle: 0, press: 0, open: 14, lift: 2.6 },
};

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

/** Her lips part along the line painted between them in face.ts. */
const LIPS: Lips = {
  line: line([[0, -60.1], [3.7, -60.4], [7.8, -60.3], [12.2, -59.7], [17, -58.8]]),
  half: 15.4, cut: 17.2, front: 100, thick: [4, 8], reach: [13, 16, 22], corner: 0.4,
};
const MOUTH: Inside = {
  deep: 36, roof: 8, floor: 8,
  rows: [
    { low: false, count: 12, half: 16.5, arch: 17, front: 127, root: -54, edge: -62.4, thick: 2.4, point: 0.14, uneven: 0 },
    { low: true, count: 10, half: 14.5, arch: 15, front: 124.5, root: -70, edge: -59, thick: 2.2, point: 0.07, uneven: 0 },
  ],
  tongue: { at: [0, -64, 106], size: [10.5, 6.5, 15] },
  colors: { lip: 0xb04552, flesh: 0x7c2632, throat: 0x24080e, tooth: 0xf6f0ea, tongue: 0xc45360 },
};

const arc = (away: number, radius: number) => (away ** 2 / radius) * (0.5 + (away / radius) ** 2 / 8);
/** How far back the eye curves, as in tools/sculpt-face.mjs. The lids slide over it. */
const eyeball = (x: number, y: number) => -arc(Math.abs(x) - 21, 47) - arc(y + 1, 25);
/** How far back her face curves beside her mouth and up towards the nose. The corners of the mouth slide over it. */
const teeth = (x: number, y: number) => 0.2 * y - 41 * Math.abs(x / 47) ** 2.6;

/**
 * How far a look moves a place on her face. `stiff` is for the line and the lashes on the lids, which go along with the
 * edge of the lid instead of stretching with the skin. `low` is for what goes along with the lower lip.
 */
function shift(look: Look, x: number, y: number, stiff: boolean, low: boolean, out: THREE.Vector3): THREE.Vector3 {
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
  const jaw = look.open ? part(LIPS, x, y, low, look.open, look.lift) : 0;
  const round = teeth(x + across, y + curl + jaw) - teeth(x, y);

  return out.set(draw + across, lift + lid + 2.4 * cheek + curl + thin + jaw, over + 1.1 * cheek + round);
}

/** Opens her mouth, and returns what is inside. */
export const kestrelMouth = (body: Body): THREE.Mesh => openMouth(body, 'head', { unit: UNIT, middle: body.size.head.eyes }, LIPS, MOUTH);

/** Gives her face its looks, and returns the parts that show them. `eyes` is the height of her eyes. */
export function kestrelLooks({ face, lashes, mouth }: { face: THREE.Mesh; lashes: THREE.Mesh; mouth: THREE.Mesh }, eyes: number): THREE.Mesh[] {
  const parts = [face, lashes, mouth];
  for (const part of parts) {
    const { geometry } = part, along = geometry.userData.along as Along[] | undefined;
    bend(part, Object.keys(LOOKS) as LookId[], { unit: UNIT, middle: eyes }, (id, x, y, z, out, point) => {
      const look = LOOKS[id];
      // Bone doesn't bend.
      if (along?.[point] === 'skull') return out.set(0, 0, 0);
      if (along?.[point] === 'jaw') return out.set(0, -look.open, -0.2 * look.open);
      // The back of her head stays as it is.
      const share = y > 60 ? 0 : smoothstep(z, 52, 84);
      return share ? shift(look, x, y, part === lashes, isLow(geometry, LIPS.line, x, y, point), out).multiplyScalar(share) : out.set(0, 0, 0);
    });
  }
  return parts;
}

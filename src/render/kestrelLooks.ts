import * as THREE from 'three';
import { bend, type LookId } from './expression';
import { LOWER, UNIT, UPPER } from './face';

/*
 * How Kestrel's face moves for each of her looks: a smirk as she fires, a hard stare while a charge builds, a wince when
 * she is hurt, and blinking. They follow the "Gentle smile" and "Determined" heads on her reference sheet.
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

const LOOKS: Record<LookId, Look> = {
  // Only on her left, away from the arm that casts, so that it can be seen past her hand.
  smirk: { inner: [1.4, -2.2], outer: [3.4, -0.8], pinch: 0.4, upper: [0.05, 0.1], lower: [0.24, 0.1], cheek: [1.2, 0.1], out: [6, 0.8], up: [6.8, -0.2], middle: 0.2, press: 0.12 },
  stare: { inner: [-6.4, -6.4], outer: [1, 1], pinch: 2.6, upper: [0.13, 0.13], lower: [0.26, 0.26], cheek: [0.2, 0.2], out: [1.4, 1.4], up: [-3, -3], middle: 0, press: 0.3 },
  // One eye shuts and the other nearly does.
  wince: { inner: [-6.6, -6], outer: [-3.2, -2], pinch: 3.6, upper: [0.58, 0.48], lower: [0.42, 0.36], cheek: [1.2, 1], out: [5, 3.8], up: [-1.4, -3], middle: 1.2, press: 0.42 },
  blink: { inner: [0, 0], outer: [0, 0], pinch: 0, upper: [0.86, 0.86], lower: [0.14, 0.14], cheek: [0, 0], out: [0, 0], up: [0, 0], middle: 0, press: 0 },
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

/** Gives her face its looks, and returns the parts that show them. `eyes` is the height of her eyes. */
export function kestrelLooks({ face, lashes }: { face: THREE.Mesh; lashes: THREE.Mesh }, eyes: number): THREE.Mesh[] {
  for (const part of [face, lashes]) {
    bend(part, Object.keys(LOOKS) as LookId[], { unit: UNIT, middle: eyes }, (id, x, y, z, out) => {
      // The back of her head stays as it is.
      const share = y > 60 ? 0 : smoothstep(z, 52, 84);
      return share ? shift(LOOKS[id], x, y, part === lashes, out).multiplyScalar(share) : out.set(0, 0, 0);
    });
  }
  return [face, lashes];
}

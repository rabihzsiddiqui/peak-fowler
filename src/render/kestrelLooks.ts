import * as THREE from 'three';
import type { Body } from './body';
import { bend, type LookId } from './expression';
import { LOWER, UNIT, UPPER } from './face';
import { type Along, type Inside, isLow, type Lips, openMouth, part, type Scale } from './mouth';

/*
 * How Kestrel's face moves for each of her looks: a smirk as she fires, a hard stare while a charge builds, a shout as she
 * lets it go, a wince when she is hurt, the same with her mouth open as she cries out, and blinking. They follow the "Gentle smile" and "Determined" heads on her reference sheet.
 *
 * Units are those of tools/sculpt-face.mjs, about a millimetre, from the point between the eyes: x towards her right,
 * y up and z forwards.
 */

const { clamp, lerp, smootherstep, smoothstep } = THREE.MathUtils;
/** From 0 to 1 at nearly the same pace, with soft ends. */
const even = (t: number) => lerp(t, t * t * (3 - 2 * t), 0.6);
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
  /** How far her jaw swings open, in degrees, and how far her upper lip lifts. */
  open: number;
  lift: number;
}

const LOOKS: Record<LookId, Look> = {
  // Only on her left, away from the arm that casts, so that it can be seen past her hand.
  smirk: { inner: [1.4, -2.2], outer: [3.4, -0.8], pinch: 0.4, upper: [0.05, 0.1], lower: [0.24, 0.1], cheek: [1.2, 0.1], out: [6, 0.8], up: [6.8, -0.2], middle: 0.2, press: 0.12, open: 0, lift: 0 },
  stare: { inner: [-6.4, -6.4], outer: [1, 1], pinch: 2.6, upper: [0.13, 0.13], lower: [0.26, 0.26], cheek: [0.2, 0.2], out: [1.4, 1.4], up: [-3, -3], middle: 0, press: 0.3, open: 0, lift: 0 },
  // One eye shuts and the other nearly does.
  wince: { inner: [-6.6, -6], outer: [-3.2, -2], pinch: 3.6, upper: [0.58, 0.48], lower: [0.42, 0.36], cheek: [1.2, 1], out: [5, 3.8], up: [-1.4, -3], middle: 1.2, press: 0.42, open: 0, lift: 0 },
  // The same eyes, so that only her mouth moves with her voice.
  cry: { inner: [-6.2, -5.4], outer: [-3.6, -2.6], pinch: 3.6, upper: [0.58, 0.5], lower: [0.42, 0.38], cheek: [1.4, 1.3], out: [3.4, 2.8], up: [-1, -1.8], middle: 0, press: 0, open: 8.5, lift: 3 },
  blink: { inner: [0, 0], outer: [0, 0], pinch: 0, upper: [0.86, 0.86], lower: [0.14, 0.14], cheek: [0, 0], out: [0, 0], up: [0, 0], middle: 0, press: 0, open: 0, lift: 0 },
  shout: { inner: [-6.8, -6.8], outer: [2.4, 2.4], pinch: 2.8, upper: [0.08, 0.08], lower: [0.24, 0.24], cheek: [1.1, 1.1], out: [1.6, 1.6], up: [0, 0], middle: 0, press: 0, open: 8, lift: 2.6 },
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
  half: 15.4, cut: 17.2, front: 100, thick: [4, 8], reach: [13, 16, 22], corner: 0.4, soft: 1.6,
};
const MOUTH: Inside = {
  deep: 36, roof: 8, floor: 8,
  rows: [
    { low: false, count: 0, half: 17.2, arch: 3, front: 127, root: -54, edge: -62.6, curve: -0.6, thick: 2.4, point: 0, uneven: 0 },
    { low: true, count: 0, half: 16.6, arch: 3, front: 125.5, root: -70, edge: -60, curve: 0.6, thick: 2.2, point: 0, uneven: 0 },
  ],
  tongue: { at: [0, -64, 106], size: [10.5, 6.5, 15] },
  colors: { lip: 0xb04552, flesh: 0x7c2632, throat: 0x24080e, tooth: 0xffffff, tongue: 0xc45360 },
};

/** Her jaw swings from right below her ears. As it opens it glides forwards a little too. */
const HINGE = { y: -26, z: 10, glide: 4 };
/** How high the cheekbones are, and the lower edge of her jaw, from its corner forwards to the chin. */
const bone = (z: number) => -14 - 0.12 * z;
const edge = (z: number) => -48.6 - 0.37 * z;

/** Swings a place with her jaw, as far as `share` says, and adds how far that moves it to `out`. */
function swing(open: number, share: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const turn = open * share * THREE.MathUtils.DEG2RAD, cos = Math.cos(turn) - 1, sin = Math.sin(turn), up = y - HINGE.y, ahead = z - HINGE.z;
  out.y += up * cos - ahead * sin;
  out.z += ahead * cos + up * sin + (HINGE.glide * open * share) / LOOKS.shout.open;
  return out;
}

const arc = (away: number, radius: number) => (away ** 2 / radius) * (0.5 + (away / radius) ** 2 / 8);
/** How far back the eye curves, as in tools/sculpt-face.mjs. The lids slide over it. */
const eyeball = (x: number, y: number) => -arc(Math.abs(x) - 21, 47) - arc(y + 1, 25);
/** How far back her face curves beside her mouth and up towards the nose. The corners of the mouth slide over it. */
const teeth = (x: number, y: number) => 0.2 * y - 41 * Math.abs(x / 47) ** 2.6;

/**
 * How far a look moves a place on her face. `stiff` is for the line and the lashes on the lids, which go along with the
 * edge of the lid instead of stretching with the skin. Her jaw comes on top of this.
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

/**
 * Opens her jaw, and adds how far that moves a place on her face to `out`. `share` is how much the place goes along with the
 * front of her face, and `within` is for what lies behind the edges of her lips, and goes where they go.
 */
function openJaw(look: Look, x: number, y: number, z: number, low: boolean, within: boolean, share: number, out: THREE.Vector3): THREE.Vector3 {
  const a = Math.abs(x), lips = -part(LIPS, x, y, low, 1, 0), at = within ? Math.max(z, LIPS.front) : z;
  // Beside the mouth the skin stretches evenly, all the way from the cheekbones to the lower edge of the jaw.
  const cheek = even(clamp((bone(at) - y) / (bone(at) - edge(at)), 0, 1));
  // Under the jaw it hands over to the neck, and behind it to the ears.
  const rest = (1 - smoothstep(edge(at) - y, 4, 40)) * smoothstep(at, 4, 36);
  out.y += part(LIPS, x, y, low, 0, look.lift) * (within ? 1 : share);
  return swing(look.open, lerp(lips, cheek, smoothstep(a, 12, 26)) * rest, y, z, out);
}

/** Opens her mouth, and returns what is inside. */
type Head = Pick<Body['size']['head'], 'eyes' | 'held'>;
const scaleOf = ({ eyes, held }: Head): Scale => ({ unit: UNIT, middle: eyes, behind: held });

export const kestrelMouth = (body: Body): THREE.Mesh => openMouth(body, 'head', scaleOf(body.size.head), LIPS, MOUTH);

/** Gives her face its looks, and returns the parts that show them. */
export function kestrelLooks({ face, lashes, mouth }: { face: THREE.Mesh; lashes: THREE.Mesh; mouth: THREE.Mesh }, head: Head): THREE.Mesh[] {
  const parts = [face, lashes, mouth];
  for (const part of parts) {
    const { geometry } = part, along = geometry.userData.along as Along[] | undefined;
    bend(part, Object.keys(LOOKS) as LookId[], scaleOf(head), (id, x, y, z, out, point) => {
      const look = LOOKS[id], of = along?.[point];
      out.set(0, 0, 0);
      // Bone doesn't bend.
      if (of === 'skull') return out;
      if (of === 'jaw') return swing(look.open, 1, y, z, out);
      // The back of her head stays as it is.
      const share = y > 60 ? 0 : smoothstep(z, 52, 84);
      if (share) shift(look, x, y, part === lashes, out).multiplyScalar(share);
      return look.open ? openJaw(look, x, y, z, isLow(geometry, LIPS.line, x, y, point), !!along, share, out) : out;
    });
  }
  return parts;
}

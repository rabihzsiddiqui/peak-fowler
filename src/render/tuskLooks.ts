import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Body } from './body';
import { bend, type LookId } from './expression';
import { type Along, type Inside, isLow, type Lips, openMouth, part } from './mouth';
import { grid } from './shape';

/*
 * How Tusk's face moves for each of his looks: a lopsided sneer as he fires, a snarl while a charge builds, a roar as he
 * lets it go, and a pained bellow when he is hurt. His ears say as much as the rest of his face, and can be seen from further away.
 *
 * Units are millimetres from the point between his eyes: x towards his right, y up and z forwards. The places on his
 * face are those of tools/sculpt-tusk.mjs.
 */

const { clamp, lerp, smootherstep, smoothstep } = THREE.MathUtils;
const SCALE = { unit: 0.001, middle: 1.72, behind: 0 };
const bump = (x: number, width: number) => Math.exp(-((x / width) ** 2));

/** His left side and his right side. */
type Sides = [left: number, right: number];
interface Look {
  /** How far the inner and the outer ends of the brows go up. */
  inner: Sides;
  outer: Sides;
  /** How far his cheeks push up under his eyes. */
  squint: number;
  /** How far his snout goes up and to his right, and how far its nostrils spread. */
  snout: number;
  aside: number;
  flare: number;
  /** How far the upper lip is drawn up beside the snout, and the corners of his mouth go up. */
  sneer: Sides;
  corner: Sides;
  /** How far his lower jaw drops while his lips stay shut. */
  open: number;
  /** How far it drops and his upper lip lifts when they part. */
  drop: number;
  lift: number;
  /** How far his ears are laid back, in radians. */
  ears: Sides;
}

const LOOKS: Record<Exclude<LookId, 'blink' | 'cry'>, Look> = {
  // On his right, where the broken tusk leaves his mouth in view.
  smirk: { inner: [-8, 1], outer: [-5, 13], squint: 2, snout: 5, aside: 6, flare: 4, sneer: [-2, 15], corner: [-5, 20], open: 2, drop: 0, lift: 0, ears: [-0.12, -0.35] },
  stare: { inner: [-13, -13], outer: [-3, -3], squint: 3, snout: 7, aside: 0, flare: 4, sneer: [8, 8], corner: [-6, -6], open: 3, drop: 0, lift: 0, ears: [0.5, 0.5] },
  wince: { inner: [-10, -10], outer: [-7, -7], squint: 7, snout: 4, aside: 0, flare: 0, sneer: [8, 8], corner: [2, 5], open: 10, drop: 0, lift: 0, ears: [0.95, 0.95] },
  shout: { inner: [-13, -13], outer: [3, 3], squint: 5, snout: 13, aside: 0, flare: 8, sneer: [0, 0], corner: [0, 0], open: 0, drop: 38, lift: 9, ears: [0.75, 0.75] },
};

/** His lips part along the crease between them, whose ends turn down. */
const LINE: [number, number][] = [[0, -121], [20, -120.6], [40, -119.3], [50, -120.2], [60, -122.8], [70, -124.3], [80, -125.9], [92, -130.6], [104, -135.5], [112, -140]];
/** How far forward that crease lies. */
const CREASE: [number, number][] = [[0, 291], [20, 290], [40, 285], [50, 283], [60, 276], [70, 267], [80, 259], [92, 241], [104, 218], [112, 200]];
/** Reads a height off a line through points. */
const along = (points: [number, number][], away: number) => {
  const i = points.findIndex(([x]) => x > away);
  return i < 0 ? points.at(-1)![1] : lerp(points[i - 1]![1], points[i]![1], smoothstep(away, points[i - 1]![0], points[i]![0]));
};
const LIPS: Lips = {
  line: (away) => along(LINE, away),
  half: 99, cut: 107, front: 190, thick: [9, 13], reach: [30, 34, 60], corner: 0.35, soft: 0,
};
const MOUTH: Inside = {
  deep: 150, roof: 12, floor: 17,
  rows: [
    { low: false, count: 14, half: 72, arch: 62, front: 263, root: -108, edge: -130, curve: 0, thick: 10, point: 0.55, uneven: 0.35 },
    { low: true, count: 12, half: 66, arch: 58, front: 256, root: -144, edge: -118, curve: 0, thick: 10, point: 0.5, uneven: 0.35 },
  ],
  tongue: { at: [0, -139, 196], size: [40, 18, 60] },
  colors: { lip: 0x7a3a34, flesh: 0x6a221c, throat: 0x1c0806, tooth: 0xcbb684, tongue: 0xa84a48 },
};

/** The middle of each ear's root, and from there to its tip. */
const ROOT = new THREE.Vector3(92, 38, 95), EAR = new THREE.Vector3(106, 80, -65), LONG = EAR.lengthSq();
/** His jaw hangs from below his ears, so the further forward a place on it is, the further it drops. */
const hinge = (z: number) => clamp((z - 80) / 200, 0, 1.2);
/** What an ear turns about as it is laid back. */
const HINGE = new THREE.Vector3().crossVectors(EAR, new THREE.Vector3(0.1, -0.6, -1)).normalize();
const FROM = new THREE.Vector3(), TO = new THREE.Vector3();

/** `low` is for what goes along with his lower lip, and `hide` for his skin, which his ears are a part of. */
function shift(look: Look, x: number, y: number, z: number, low: boolean, out: THREE.Vector3, hide = false): THREE.Vector3 {
  const a = Math.abs(x), side = Math.sign(x), right = smootherstep(x, -25, 25);
  const of = ([l, r]: Sides) => lerp(l, r, right);
  out.set(0, 0, 0);

  // The ears are thin and stand out from his head. They bend from just above their roots.
  if (hide && a > 92 && y > 0) {
    FROM.set(a, y, z).sub(ROOT);
    const angle = (x < 0 ? look.ears[0] : look.ears[1]) * smootherstep(FROM.dot(EAR) / LONG, 0.08, 0.6) * smoothstep(a, 92, 104);
    if (angle) {
      TO.copy(FROM).applyAxisAngle(HINGE, angle).sub(FROM);
      out.set(side * TO.x, TO.y, TO.z);
    }
  }

  const front = smoothstep(z, 110, 180);
  // His brows are thick ridges that come down over his eyes.
  const brow = smootherstep(y, -6, 22) * (1 - smootherstep(y, 45, 95)) * front;
  out.y += lerp(of(look.inner), of(look.outer), smootherstep(a, 12, 88)) * brow;
  out.y += look.squint * bump(a - 55, 38) * bump(y + 14, 14) * front;

  // The snout goes up and wrinkles the skin behind it.
  const snout = bump(x, 72) * smootherstep(y, -124, -98) * (1 - smootherstep(y, -48, 12)) * smoothstep(z, 190, 260);
  out.y += look.snout * snout;
  out.x += look.aside * snout;
  out.z -= 0.3 * look.snout * snout;
  out.x += look.flare * (x / 25) * Math.exp((1 - (x / 25) ** 2) / 2) * bump(y + 70, 32) * smoothstep(z, 270, 300);

  const crease = LIPS.line(a), lip = bump(a - 66, 28) * smootherstep(y - crease, -5, 5) * (1 - smootherstep(y, -92, -35)) * front;
  out.y += of(look.sneer) * lip;
  out.y += of(look.corner) * bump(a - 106, 34) * bump(y + 136, 34) * front;

  // His jaw hangs from below his ears, so its front drops the furthest. It parts from the rest along the crease between
  // his lips, and what lies in between is drawn into his mouth.
  out.z -= 1.2 * look.open * bump(y - crease, 6) * bump(a, 90) * smoothstep(z, 200, 260);
  const swing = smootherstep(y, -260, -170) * hinge(z), jaw = (1 - smootherstep(y, crease - 5, crease + 5)) * swing;
  // Between his tusks and his lips are hollows that would show in the open mouth. They are pressed flat behind the lips.
  if (look.drop && a > 34 && a < 104) {
    const above = y - crease, hollow = smoothstep(along(CREASE, a) - z, 12, 20) * (1 - smoothstep(a, 94, 104)) * front;
    if (above > -16 && above < 14) out.y += ((low ? -24 : 14) - above) * hollow;
  }
  const parted = look.drop ? part(LIPS, x, y, low, look.drop, look.lift) * swing : 0;
  out.y += parted - look.open * jaw;
  out.z += 0.25 * (Math.min(0, parted) - look.open * jaw);
  return out;
}

/** Where his eyes are, and how large the lids over them are. The eyes themselves are 17.5 across from the middle. */
const EYES = { apart: 54, up: 0.5, ahead: 210 }, LID = 18.8;
/** How high the edge of the lids is, as an angle from the middle of the eyes: open, in a stare, and shut. */
const LIDS = { open: 0.17, stare: 0.01, shut: -0.6 };

/** His upper lids: two shells that turn down over his eyes, and hang low even when they are open. They have the colour and the grain of the hide round them. */
export class Lids {
  readonly mesh: THREE.Mesh;

  /** `hide` is the mesh with his skin. */
  constructor(hide: THREE.Mesh) {
    const shells = [-1, 1].map((side) => {
      const shell = grid(16, 12, (u, v, out) => {
        const across = (u * 2 - 1) * 1.5, up = v * 1.9;
        out.set(Math.sin(across), Math.cos(across) * Math.sin(up), -Math.cos(across) * Math.cos(up)).multiplyScalar(LID / 1000);
        out.x += (side * EYES.apart) / 1000;
      });
      const skin = colourAt(hide.geometry, side * 55, 12, 236), colors = new Float32Array(shell.getAttribute('position').count * 3);
      // The edge is a little darker, like the hide round his eyes.
      for (let i = 0; i < colors.length; i += 3) skin.clone().multiplyScalar(i / 3 < 17 ? 0.45 : 1).toArray(colors, i);
      return shell.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    });
    this.mesh = new THREE.Mesh(mergeGeometries(shells), hide.material);
    this.mesh.position.set(0, SCALE.middle + EYES.up / 1000, -EYES.ahead / 1000);
    this.show({ smirk: 0, stare: 0, wince: 0, blink: 0, shout: 0 });
  }

  show({ stare, wince, blink, shout }: Omit<Record<LookId, number>, 'cry'>): void {
    this.mesh.rotation.x = LIDS.open + (LIDS.stare - LIDS.open) * (stare + 0.7 * shout) + (LIDS.shut - LIDS.open) * (wince + blink);
  }
}

/** The colour stored in a shape closest to a place on his face. */
function colourAt(shape: THREE.BufferGeometry, x: number, y: number, z: number): THREE.Color {
  const place = new THREE.Vector3(x, y + SCALE.middle * 1000, -z).divideScalar(1000), position = shape.getAttribute('position');
  let best = Infinity, found = 0;
  for (let i = 0; i < position.count; i++) {
    const far = FROM.fromBufferAttribute(position, i).distanceToSquared(place);
    if (far < best) [best, found] = [far, i];
  }
  return new THREE.Color().fromBufferAttribute(shape.getAttribute('color') as THREE.BufferAttribute, found);
}

/** Opens his mouth, and returns what is inside. */
export const tuskMouth = (body: Body): THREE.Mesh => openMouth(body, 'flesh', SCALE, LIPS, MOUTH);

/** Gives his face its looks, and returns the parts that show them. */
export function tuskLooks(worn: Map<string, THREE.Mesh>, mouth: THREE.Mesh): THREE.Mesh[] {
  const parts = [...['flesh', 'fur', 'horn'].map((name) => worn.get(name)!), mouth];
  parts.forEach((part, i) => {
    const { geometry } = part, goes = geometry.userData.along as Along[] | undefined;
    bend(part, Object.keys(LOOKS) as LookId[], SCALE, (id, x, y, z, out, point) => {
      const look = LOOKS[id as keyof typeof LOOKS];
      if (y < -270 || goes?.[point] === 'skull') return out.set(0, 0, 0);
      if (goes?.[point] === 'jaw') return out.set(0, -look.drop * hinge(z), -0.25 * look.drop * hinge(z));
      // Tusks don't bend. They go where their roots go.
      if (i === 2) return z < 225 ? out.set(0, 0, 0) : shift(look, Math.sign(x) * (Math.abs(x) > 74 ? 85 : 62), -138, 262, true, out);
      return shift(look, x, y, z, isLow(geometry, LIPS.line, x, y, point), out, i === 0);
    });
  });
  return parts;
}

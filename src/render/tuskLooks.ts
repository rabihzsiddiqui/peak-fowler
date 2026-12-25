import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bend, type LookId } from './expression';
import { grid } from './shape';

/*
 * How Tusk's face moves for each of his looks: a lopsided sneer as he fires, a snarl while a charge builds, and a pained
 * bellow when he is hurt. His ears say as much as the rest of his face, and can be seen from further away.
 *
 * Units are millimetres from the point between his eyes: x towards his right, y up and z forwards. The places on his
 * face are those of tools/bake-tusk.mjs.
 */

const { clamp, lerp, smootherstep, smoothstep } = THREE.MathUtils;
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
  /** How far his lower jaw drops. */
  open: number;
  /** How far his ears are laid back, in radians. */
  ears: Sides;
}

const LOOKS: Record<Exclude<LookId, 'blink'>, Look> = {
  // On his right, where the broken tusk leaves his mouth in view.
  smirk: { inner: [-8, 1], outer: [-5, 13], squint: 2, snout: 5, aside: 6, flare: 4, sneer: [-2, 15], corner: [-5, 20], open: 2, ears: [-0.12, -0.35] },
  stare: { inner: [-13, -13], outer: [-3, -3], squint: 3, snout: 7, aside: 0, flare: 4, sneer: [8, 8], corner: [-6, -6], open: 3, ears: [0.5, 0.5] },
  wince: { inner: [-10, -10], outer: [-7, -7], squint: 7, snout: 4, aside: 0, flare: 0, sneer: [8, 8], corner: [2, 5], open: 10, ears: [0.95, 0.95] },
};

/** The middle of each ear's root, and from there to its tip. */
const ROOT = new THREE.Vector3(88, 52, 100), EAR = new THREE.Vector3(104, 110, -70), LONG = EAR.lengthSq();
/** What an ear turns about as it is laid back. */
const HINGE = new THREE.Vector3().crossVectors(EAR, new THREE.Vector3(0.1, -0.6, -1)).normalize();
const FROM = new THREE.Vector3(), TO = new THREE.Vector3();

function shift(look: Look, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const a = Math.abs(x), side = Math.sign(x), right = smootherstep(x, -25, 25);
  const of = ([l, r]: Sides) => lerp(l, r, right);
  out.set(0, 0, 0);

  // The ears are thin and stand out from his head. They bend from just above their roots.
  if (a > 92 && y > 40) {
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
  const snout = bump(x, 72) * smootherstep(y, -118, -92) * (1 - smootherstep(y, -48, 12)) * smoothstep(z, 190, 260);
  out.y += look.snout * snout;
  out.x += look.aside * snout;
  out.z -= 0.3 * look.snout * snout;
  out.x += look.flare * (x / 25) * Math.exp((1 - (x / 25) ** 2) / 2) * bump(y + 70, 32) * smoothstep(z, 270, 300);

  const lip = bump(a - 64, 28) * smootherstep(y, -109, -99) * (1 - smootherstep(y, -80, -25)) * front;
  out.y += of(look.sneer) * lip;
  out.y += of(look.corner) * bump(a - 96, 34) * bump(y + 104, 34) * front;

  // His jaw hangs from below his ears, so its front drops the furthest. It parts from the rest along the crease between
  // his lips, which runs lower under his snout, and what lies in between is drawn into his mouth.
  const crease = lerp(-121, -107, smootherstep(a, 40, 68));
  out.z -= 1.2 * look.open * bump(y - crease, 6) * bump(a, 90) * smoothstep(z, 200, 260);
  const jaw = (1 - smootherstep(y, crease - 5, crease + 5)) * smootherstep(y, -260, -170) * clamp((z - 80) / 200, 0, 1.2);
  out.y -= look.open * jaw;
  out.z -= 0.25 * look.open * jaw;
  return out;
}

/** Where his eyes are, and how large the lids over them are. The eyes themselves are 17.5 across from the middle. */
const EYES = { apart: 54, up: 0.5, ahead: 210 }, LID = 18.8;
/** How high the edge of the lids is, as an angle from the middle of the eyes: open, in a stare, and shut. */
const LIDS = { open: 1.1, stare: 0.3, shut: -0.6 };

/**
 * His upper lids: two shells that turn down over his eyes. Open, they are out of sight under his brows. They have the
 * colour and the grain of the hide round them.
 */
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
      const skin = colourAt(hide.geometry, side * 55, 1712, 236), colors = new Float32Array(shell.getAttribute('position').count * 3);
      // The edge is a little darker, like the hide round his eyes.
      for (let i = 0; i < colors.length; i += 3) skin.clone().multiplyScalar(i / 3 < 17 ? 0.45 : 1).toArray(colors, i);
      return shell.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    });
    this.mesh = new THREE.Mesh(mergeGeometries(shells), hide.material);
    this.mesh.position.set(0, 1.7 + EYES.up / 1000, -EYES.ahead / 1000);
    this.show({ smirk: 0, stare: 0, wince: 0, blink: 0 });
  }

  show({ stare, wince, blink }: Record<LookId, number>): void {
    this.mesh.rotation.x = LIDS.open + (LIDS.stare - LIDS.open) * stare + (LIDS.shut - LIDS.open) * (wince + blink);
  }
}

/** The colour stored in a shape closest to a place, given in millimetres. */
function colourAt(shape: THREE.BufferGeometry, x: number, y: number, z: number): THREE.Color {
  const place = new THREE.Vector3(x, y, -z).divideScalar(1000), position = shape.getAttribute('position');
  let best = Infinity, found = 0;
  for (let i = 0; i < position.count; i++) {
    const far = FROM.fromBufferAttribute(position, i).distanceToSquared(place);
    if (far < best) [best, found] = [far, i];
  }
  return new THREE.Color().fromBufferAttribute(shape.getAttribute('color') as THREE.BufferAttribute, found);
}

/** Gives his face its looks, and returns the parts that show them. */
export function tuskLooks(worn: Map<string, THREE.Mesh>): THREE.Mesh[] {
  const parts = ['flesh', 'fur', 'horn'].map((name) => worn.get(name)!);
  parts.forEach((part, i) => {
    bend(part, Object.keys(LOOKS) as LookId[], { unit: 0.001, middle: 1.7 }, (id, x, y, z, out) => {
      if (y < -270) return out.set(0, 0, 0);
      // Tusks don't bend. They go where their roots go.
      if (i === 2) return z < 240 ? out.set(0, 0, 0) : shift(LOOKS[id as keyof typeof LOOKS], Math.sign(x) * (Math.abs(x) > 74 ? 85 : 62), -114, 270, out);
      return shift(LOOKS[id as keyof typeof LOOKS], x, y, z, out);
    });
  });
  return parts;
}

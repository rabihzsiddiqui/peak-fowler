import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HERO, painted, shaded, surface } from './palette';
import { grid } from './shape';

const { lerp, smoothstep } = THREE.MathUtils;

/** Heights around the middle of the head, in metres. */
const TOP = 0.13, WIDEST = 0.02;
/** Angles from the middle of the face: where the fringe ends, and where the long sides begin. */
const TEMPLE = 0.54, SIDE = 0.72;

const DARK = new THREE.Color(HERO.hair).multiplyScalar(0.42);
const MAIN = new THREE.Color(HERO.hair).lerp(new THREE.Color(HERO.hairLight), 0.35);
const BRIGHT = new THREE.Color(HERO.hairLight);
const GLINT = new THREE.Color(0x5fa0ff);

/** A point on the smooth outline of the hair, raised by lift. Angle 0 is the middle of the face. */
function onHead(angle: number, y: number, lift: number, out: THREE.Vector3): void {
  const low = Math.max(0, WIDEST - y) / 0.19;
  const height = Math.max(0, y - WIDEST) / (TOP - WIDEST);
  const dome = height > 0 ? Math.sqrt(Math.max(0, 1 - height ** 2)) : 1 - 0.2 * low ** 1.8;
  const cos = Math.cos(angle);
  const wide = 0.0945 + 0.012 * Math.exp(-(((y + 0.035) / 0.05) ** 2));
  const deep = cos > 0 ? -(cos ** 0.9) * 0.106 : -cos * (0.117 - 0.03 * low);
  const x = -Math.sin(angle) * wide * dome, z = deep * dome;
  const outwards = 1 + (lift * Math.sqrt(1 - height ** 2)) / Math.max(1e-4, Math.hypot(x, z));
  out.set(x * outwards, y + lift * height, z * outwards);
}

interface Lock {
  /** Middle of the lock at the crown and at its tip. */
  from: number;
  to: number;
  /** Height of the tip. */
  tip: number;
  /** Half the width, as an angle. */
  width: number;
  /** How far it lies above the layer below. */
  lift: number;
  /** Where along its length it starts to narrow. */
  fullest?: number;
  /** How far the tip kicks outwards. */
  flick?: number;
  /** Brightness, 1 being the hair's own colour. */
  shade?: number;
  /** Gives the lock a sharp ridge with a light and a dark side. */
  crease?: boolean;
  /** A wide, smooth section that follows the head and only turns under at its edges. */
  broad?: boolean;
}

let seed = 0;

/** Colours a shape made by grid(), and moves it to its own part of the strand picture. */
function dye(shape: THREE.BufferGeometry, tone: (u: number, v: number, out: THREE.Color) => void, strands: number): THREE.BufferGeometry {
  const uv = shape.getAttribute('uv');
  const colors = new Float32Array(uv.count * 3);
  const color = new THREE.Color();
  const start = (seed++ * 0.381) % 1;
  for (let i = 0; i < uv.count; i++) {
    tone(uv.getX(i), uv.getY(i), color);
    color.toArray(colors, i * 3);
    uv.setX(i, start + uv.getX(i) * strands);
  }
  return shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** A lock lying on the head, from the crown down to a point. */
function lock({ from, to, tip, width, lift, fullest = 0.74, flick = 0, shade = 1, crease = false, broad = false }: Lock): THREE.BufferGeometry {
  const phase = seed * 1.7;
  const shape = grid(crease || broad ? 32 : 14, 30, (u, v, out) => {
    const across = u * 2 - 1;
    const taper = v < fullest ? 1 : 1 - ((v - fullest) / (1 - fullest)) ** (crease ? 1.05 : 1.8);
    const angle = lerp(from, to, v ** 1.4) + across * width * taper;
    const round = crease ? 1.3 - 1.9 * Math.abs(across) ** 0.9 : broad ? 1 - 3 * across ** 10 : 1 - 2.2 * across ** 2;
    const grooves = Math.sin(across * 7 + phase) * (broad ? 0.0004 : 0.0007) + Math.sin(across * 15 + phase * 2) * (broad ? 0.0002 : 0.0004);
    const settled = crease ? smoothstep(v, 0.1, 0.75) : Math.min(1, v * 3);
    onHead(angle, lerp(TOP, tip, v ** 1.7), lift * (0.4 + 0.6 * settled) + (round * 0.0055 + grooves) * settled * Math.min(1, taper * 3) + flick * smoothstep(v, 0.6, 1) ** 2, out);
  });
  return dye(shape, (u, v, out) => {
    out.copy(DARK).lerp(MAIN, smoothstep(v, 0, 0.45)).lerp(BRIGHT, 0.4 * smoothstep(v, 0.6, 1));
    if (crease) out.lerp(u > 0.5 ? GLINT : DARK, u > 0.5 ? 0.8 * (1 - 0.7 * (u * 2 - 1)) : 0.3);
    // Edges sit in the shadow of the lock beside them.
    out.multiplyScalar(shade * (1 - (broad ? 0.35 : 0.5) * Math.abs(u * 2 - 1) ** (broad ? 14 : 4)));
  }, width * 0.55);
}

/** A ridged spike of hair along a curve. */
function spike(points: [number, number, number][], width: number, shade = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const middle = new THREE.Vector3(), tangent = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3();
  const shape = grid(24, 24, (u, v, out) => {
    curve.getPoint(v, middle);
    curve.getTangent(v, tangent);
    across.set(0, 1, 0.2).addScaledVector(tangent, -tangent.dot(across)).normalize();
    up.crossVectors(tangent, across);
    const grow = Math.min(1, 0.75 + v) * (1 - v ** 2.1);
    const angle = u * Math.PI * 2;
    const ridges = 1 + 0.09 * Math.cos(angle * 6) + 0.05 * Math.cos(angle * 11 + 1);
    out.copy(middle).addScaledVector(across, Math.cos(angle) * width * grow * ridges).addScaledVector(up, -Math.sin(angle) * width * 0.42 * grow * ridges);
  });
  return dye(shape, (_, v, out) => out.copy(DARK).lerp(MAIN, smoothstep(v, 0, 0.5)).lerp(BRIGHT, 0.55 * smoothstep(v, 0.45, 1)).multiplyScalar(shade), 0.3);
}

/** The dark layer under the locks, which fills any gap between them. */
function cap(): THREE.BufferGeometry {
  const hem = (angle: number) => {
    if (angle < TEMPLE) return 0.012 + 0.062 * (angle / TEMPLE) ** 0.85;
    if (angle < SIDE) return lerp(0.074, -0.08, (angle - TEMPLE) / (SIDE - TEMPLE));
    return -0.08 + 0.025 * ((angle - SIDE) / (Math.PI - SIDE)) ** 0.62;
  };
  const shape = grid(120, 30, (u, v, out) => {
    const angle = (u - 0.5) * Math.PI * 2;
    onHead(angle, lerp(TOP, hem(Math.abs(angle)), v ** 1.7), -0.001, out);
  });
  return dye(shape, (_, v, out) => out.copy(DARK).lerp(MAIN, 0.35 * v), 1);
}

/** Fine strands running down the picture, with a band of shine across them. The second one is for the relief. */
function strandTextures(): [THREE.Texture, THREE.Texture] {
  const draw = (c: CanvasRenderingContext2D, shine: boolean) => {
    c.fillStyle = shine ? '#d2d2d2' : '#808080';
    c.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 900; i++) {
      const x = (i * 619) % 1024, wide = 1 + ((i * 7) % 3);
      c.fillStyle = i % 2 ? `rgb(255 255 255 / ${0.05 + ((i * 13) % 10) * 0.018})` : `rgb(20 24 70 / ${0.05 + ((i * 17) % 10) * 0.022})`;
      c.fillRect(x, 0, wide, 256);
      if (!shine) continue;
      // Each strand catches the light at a slightly different height.
      const middle = 104 + Math.sin(x * 0.021) * 9 + ((i * 29) % 23), reach = 16 + ((i * 11) % 26);
      const glow = c.createLinearGradient(0, middle - reach, 0, middle + reach);
      glow.addColorStop(0, 'rgb(255 255 255 / 0)');
      glow.addColorStop(0.5, `rgb(255 255 255 / ${0.25 + ((i * 5) % 7) * 0.07})`);
      glow.addColorStop(1, 'rgb(255 255 255 / 0)');
      c.fillStyle = glow;
      c.fillRect(x, middle - reach, wide, reach * 2);
    }
  };
  const textures = [painted(1024, 256, (c) => draw(c, true)), painted(1024, 256, (c) => draw(c, false))] as const;
  for (const texture of textures) texture.wrapS = THREE.RepeatWrapping;
  textures[1].colorSpace = THREE.NoColorSpace;
  return [...textures];
}

/** The main character's angular bob: a V between the brows, long points beside the chin, shorter at the nape, spikes behind. */
export function buildHair(): THREE.Mesh {
  seed = 0;
  const parts = [cap()];
  for (const s of [-1, 1]) {
    const add = (from: number, to: number, tip: number, width: number, lift: number, more: Partial<Lock> = {}) =>
      parts.push(lock({ from: s * from, to: s * to, tip, width, lift, ...more }));
    // Underneath, in shadow.
    add(1.05, 0.95, -0.108, 0.24, 0.001, { shade: 0.72 });
    add(1.45, 1.4, -0.1, 0.25, 0.001, { shade: 0.7 });
    add(1.85, 1.85, -0.1, 0.25, 0.001, { shade: 0.7 });
    add(2.27, 2.3, -0.092, 0.25, 0.001, { shade: 0.7 });
    add(2.72, 2.8, -0.086, 0.26, 0.001, { shade: 0.7 });
    // On top, a few broad sections. The front one frames the face down to a long point, and the hem climbs
    // from there to the nape.
    add(2.72, 2.62, -0.09, 0.44, 0.003, { broad: true, fullest: 0.66, shade: 0.95 });
    add(2.12, 1.9, -0.096, 0.44, 0.0045, { broad: true, fullest: 0.62 });
    add(1.5, 1.24, -0.11, 0.42, 0.006, { broad: true, fullest: 0.58, shade: 0.97 });
    add(0.86, 0.62, -0.15, 0.4, 0.0078, { broad: true, fullest: 0.5, shade: 1.03 });
    // Loose ends along the hem break up its outline.
    add(1.2, 0.98, -0.128, 0.09, 0.0075, { fullest: 0.5 });
    add(1.8, 1.56, -0.104, 0.1, 0.006, { fullest: 0.5, shade: 0.94 });
    add(2.42, 2.3, -0.094, 0.1, 0.0045, { fullest: 0.5, shade: 0.94 });
    // Two spikes sweep back and out on each side.
    const x = (v: number) => s * v;
    parts.push(
      spike([[x(0.05), 0.045, 0.03], [x(0.082), 0.036, 0.062], [x(0.122), 0.03, 0.082], [x(0.162), 0.036, 0.1]], 0.034),
      spike([[x(0.056), 0.02, 0.028], [x(0.086), 0.004, 0.056], [x(0.12), -0.02, 0.07], [x(0.152), -0.046, 0.08]], 0.036, 0.94),
    );
  }
  parts.push(lock({ from: Math.PI, to: Math.PI, tip: -0.084, width: 0.36, lift: 0.0062, fullest: 0.62, broad: true }));
  parts.push(lock({ from: 0, to: 0, tip: 0.002, width: TEMPLE + 0.02, lift: 0.0085, fullest: 0.7, crease: true }));

  const [map, relief] = strandTextures();
  const material = surface(0xffffff, { map, roughness: 0.62, rim: 0.2, doubleSided: true });
  material.vertexColors = true;
  material.bumpMap = relief;
  material.bumpScale = 0.4;
  return shaded(new THREE.Mesh(mergeGeometries(parts), material));
}

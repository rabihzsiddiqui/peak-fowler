import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HERO, painted, shaded, surface } from './palette';
import { grid } from './shape';

const { lerp, smoothstep } = THREE.MathUtils;

/** Heights around the middle of the head, in metres. */
const TOP = 0.13, WIDEST = 0.02;
/** Angles from the middle of the face: where the fringe ends, and where the long sides begin. */
const TEMPLE = 0.86, SIDE = 1.02;

const DARK = new THREE.Color(HERO.hair).multiplyScalar(0.42);
const MAIN = new THREE.Color(HERO.hair);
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
function lock({ from, to, tip, width, lift, fullest = 0.74, flick = 0, shade = 1, crease = false }: Lock): THREE.BufferGeometry {
  const phase = seed * 1.7;
  const shape = grid(crease ? 32 : 14, 30, (u, v, out) => {
    const across = u * 2 - 1;
    const taper = v < fullest ? 1 : 1 - ((v - fullest) / (1 - fullest)) ** (crease ? 1.05 : 1.8);
    const angle = lerp(from, to, v ** 1.4) + across * width * taper;
    const round = crease ? 1.3 - 1.9 * Math.abs(across) ** 0.9 : 1 - 1.25 * across ** 2;
    const grooves = Math.sin(across * 7 + phase) * 0.0007 + Math.sin(across * 15 + phase * 2) * 0.0004;
    const settled = crease ? smoothstep(v, 0.1, 0.75) : Math.min(1, v * 3);
    onHead(angle, lerp(TOP, tip, v ** 1.7), lift * (0.4 + 0.6 * settled) + (round * 0.0055 + grooves) * settled * Math.min(1, taper * 3) + flick * smoothstep(v, 0.6, 1) ** 2, out);
  });
  return dye(shape, (u, v, out) => {
    out.copy(DARK).lerp(MAIN, smoothstep(v, 0, 0.45)).lerp(BRIGHT, 0.4 * smoothstep(v, 0.6, 1));
    if (crease) out.lerp(u > 0.5 ? GLINT : DARK, u > 0.5 ? 0.8 * (1 - 0.7 * (u * 2 - 1)) : 0.3);
    // Edges sit in the shadow of the lock beside them.
    out.multiplyScalar(shade * (1 - 0.5 * Math.abs(u * 2 - 1) ** 4));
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
    if (angle < TEMPLE) return 0.004 + 0.066 * (angle / TEMPLE) ** 0.85;
    if (angle < SIDE) return lerp(0.07, -0.12, (angle - TEMPLE) / (SIDE - TEMPLE));
    return -0.12 + 0.06 * ((angle - SIDE) / (Math.PI - SIDE)) ** 0.62;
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
      const x = (i * 619) % 1024, wide = 1 + ((i * 7) % 4);
      c.fillStyle = i % 2 ? `rgb(255 255 255 / ${0.08 + ((i * 13) % 10) * 0.03})` : `rgb(20 24 70 / ${0.08 + ((i * 17) % 10) * 0.035})`;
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
    add(1.36, 1.27, -0.158, 0.22, 0.001, { shade: 0.72 });
    add(1.7, 1.63, -0.141, 0.24, 0.001, { shade: 0.7 });
    add(2.05, 2.02, -0.124, 0.24, 0.001, { shade: 0.7 });
    add(2.42, 2.42, -0.112, 0.24, 0.001, { shade: 0.7 });
    add(2.82, 2.84, -0.104, 0.24, 0.001, { shade: 0.7 });
    // On top, longest beside the face.
    add(1.22, 1.07, -0.184, 0.27, 0.006, { fullest: 0.6 });
    add(1.55, 1.46, -0.15, 0.25, 0.004, { flick: 0.004, shade: 0.94 });
    add(1.88, 1.82, -0.131, 0.26, 0.005, { flick: 0.007 });
    add(2.24, 2.24, -0.115, 0.26, 0.004, { flick: 0.01, shade: 0.93 });
    add(2.62, 2.66, -0.103, 0.26, 0.005, { flick: 0.012 });
    add(3, 3.02, -0.093, 0.24, 0.004, { flick: 0.012, shade: 0.96 });
    // Loose strands: beside the cheek.
    add(1.06, 0.95, -0.125, 0.045, 0.009, { fullest: 0.4, shade: 1.15 });
    add(1.4, 1.2, -0.165, 0.05, 0.0105, { fullest: 0.4, shade: 1.05 });
  }
  parts.push(lock({ from: 0, to: 0, tip: -0.012, width: TEMPLE + 0.03, lift: 0.007, fullest: 0.66, crease: true }));

  parts.push(
    spike([[-0.012, 0.085, 0.055], [-0.036, 0.074, 0.115], [-0.068, 0.074, 0.165], [-0.11, 0.102, 0.222]], 0.031),
    spike([[-0.03, 0.045, 0.065], [-0.06, 0.026, 0.118], [-0.09, 0.014, 0.16], [-0.132, 0.022, 0.205]], 0.029, 0.94),
    spike([[0.012, 0.055, 0.07], [0.012, 0.04, 0.125], [0, 0.043, 0.168], [-0.028, 0.066, 0.216]], 0.027),
    spike([[-0.04, 0.07, 0.05], [-0.068, 0.058, 0.1], [-0.094, 0.052, 0.138], [-0.128, 0.062, 0.17]], 0.019, 1.08),
    spike([[0.034, 0.02, 0.07], [0.042, 0.002, 0.115], [0.04, -0.008, 0.148], [0.03, -0.004, 0.182]], 0.021, 0.92),
    spike([[-0.01, 0.01, 0.075], [-0.024, -0.018, 0.12], [-0.042, -0.036, 0.15], [-0.07, -0.042, 0.182]], 0.021, 1.02),
  );

  const [map, relief] = strandTextures();
  const material = surface(0xffffff, { map, roughness: 0.48, rim: 0.2, doubleSided: true });
  material.vertexColors = true;
  material.bumpMap = relief;
  material.bumpScale = 0.6;
  return shaded(new THREE.Mesh(mergeGeometries(parts), material));
}

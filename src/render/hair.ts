import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HERO, painted, shaded, surface } from './palette';
import { grid } from './shape';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Every length here is measured off the head sheet, in its own pixels. Heights start at the eyes, and angles
 * at the middle of the face.
 */
const PIXEL = 0.000714;
const TOP = 203;

const DARK = new THREE.Color(HERO.hair).multiplyScalar(0.42);
const MAIN = new THREE.Color(HERO.hair).lerp(new THREE.Color(HERO.hairLight), 0.35);
const BRIGHT = new THREE.Color(HERO.hairLight);

/** A smooth line through points given from the highest down: height, value. */
function along(points: [number, number][]): (y: number) => number {
  return (y) => {
    const i = points.findIndex(([h]) => h <= y);
    if (i <= 0) return points[i ? points.length - 1 : 0]![1];
    const [h1, a] = points[i - 1]!, [h2, b] = points[i]!;
    const [h0, before] = points[i - 2] ?? [h1 + (h1 - h2), a], [h3, after] = points[i + 1] ?? [h2 - (h1 - h2), b];
    const t = (h1 - y) / (h1 - h2);
    const m1 = ((b - before) / (h0 - h2)) * (h1 - h2), m2 = ((after - a) / (h1 - h3)) * (h1 - h2);
    return (2 * t ** 3 - 3 * t ** 2 + 1) * a + (t ** 3 - 2 * t ** 2 + t) * m1 + (3 * t ** 2 - 2 * t ** 3) * b + (t ** 3 - t ** 2) * m2;
  };
}

/** Half the width of the front tuft at each height, as an angle. It ends in a V between the brows. */
const TUFT = along([[203, 0.8], [170, 0.76], [154, 0.76], [138, 0.7], [114, 0.59], [90, 0.475], [62, 0.315], [42, 0.19], [22, 0.06], [13, 0]]);
/** Where the hair at the sides begins. It comes out from under the tuft and passes the outer corner of the eye. */
const EDGE = along([[203, 0.4], [110, 0.4], [88, 0.44], [58, 0.53], [30, 0.6], [6, 0.63], [-30, 0.645], [-62, 0.67], [-92, 0.695], [-132, 0.8], [-177, 0.95]]);

/** A point on the smooth outline of the hair, raised by lift: a round crown, long at the front, drawn in at the nape. */
function onHead(angle: number, y: number, lift: number, out: THREE.Vector3): void {
  const high = clamp(y / TOP, 0, 1), low = Math.max(0, -y);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const behind = smoothstep(-cos, 0, 0.6);
  const wide = 133 * Math.sqrt(1 - high ** 2.15) * (1 - 0.2 * (low / 84) ** 1.5) * (1 - 0.46 * behind * Math.min(1.2, low / 92) ** 1.5);
  // The hair in front of the forehead comes to a soft ridge.
  const ridge = 32 * Math.max(0, 1 - Math.abs(angle) / 0.75) ** 1.3;
  const deep = cos > 0
    ? (cos * 117 + ridge) * Math.sqrt(1 - high ** 2.4)
    : cos * 157 * Math.sqrt(1 - high ** 3.2) * (1 - 0.46 * Math.max(0, (60 - y) / 152) ** 1.3);
  const x = -sin * wide, z = -deep;
  const outwards = 1 + (lift * Math.sqrt(1 - high ** 2)) / Math.max(1, Math.hypot(x, z));
  out.set(x * outwards, y + lift * high, z * outwards);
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

interface Section {
  /** The angles of its two edges at a height. */
  from: (y: number) => number;
  to: (y: number) => number;
  /** Height of its lower edge, for u from one side to the other. */
  hem: (u: number) => number;
  /** How far it lies above the layer below. */
  lift: number;
  columns: number;
  strands: number;
  /** Its far edge runs into the hair behind it. */
  blend?: boolean;
  /** Brightness, 1 being the hair's own colour. */
  shade?: (u: number, v: number) => number;
}

/** A wide layer of hair from the crown to its hem, with shallow furrows and edges that turn under. */
function section({ from, to, hem, lift, columns, strands, blend = false, shade = () => 1 }: Section): THREE.BufferGeometry {
  const phase = seed * 1.7;
  const border = (u: number) => (blend && u > 0.5 ? 0 : Math.abs(u * 2 - 1) ** (columns / 4));
  const shape = grid(columns, 44, (u, v, out) => {
    const y = lerp(TOP, hem(u), v ** 1.6);
    const angle = lerp(from(y), to(y), u);
    const furrows = Math.sin(angle * 9 + phase) * 1.1 + Math.sin(angle * 23 + phase * 2) * 0.6;
    const rest = blend ? lift * (1 - smoothstep(u, 0.7, 1) * smoothstep(y, -20, 40)) : lift;
    onHead(angle, y, rest * smoothstep(v, 0, 0.35) + furrows * smoothstep(v, 0.25, 0.8) - 5 * border(u) * smoothstep(v, 0.05, 0.3) - 3 * smoothstep(v, 0.93, 1), out);
  });
  return dye(shape, (u, v, out) => {
    out.copy(DARK).lerp(MAIN, smoothstep(v, -0.3, 0.4)).lerp(BRIGHT, 0.4 * smoothstep(v, 0.6, 1));
    out.multiplyScalar(shade(u, v) * (1 - 0.35 * border(u)));
  }, strands);
}

/** The outline of a hem that breaks into points: 0 at a tip and 1 in the gap between two. */
function points(u: number, count: number): number {
  const at = u * count + 0.3 * Math.sin(u * count * 2.4);
  return Math.abs((((at % 1) + 1) % 1) * 2 - 1) ** 0.8;
}

/** A ridged spike of hair along a curve. */
function spike(line: THREE.Vector3[], width: number, shade = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(line);
  const middle = new THREE.Vector3(), tangent = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3();
  const shape = grid(24, 30, (u, v, out) => {
    curve.getPoint(v, middle);
    curve.getTangent(v, tangent);
    across.set(0, 1, 0.2).addScaledVector(tangent, -tangent.dot(across)).normalize();
    up.crossVectors(tangent, across);
    const grow = smoothstep(v, -0.12, 0.5) * (1 - v ** 2.1);
    const angle = u * Math.PI * 2;
    const ridges = 1 + 0.07 * Math.cos(angle * 6) + 0.04 * Math.cos(angle * 11 + 1);
    out.copy(middle).addScaledVector(across, Math.cos(angle) * width * grow * ridges).addScaledVector(up, -Math.sin(angle) * width * 0.4 * grow * ridges);
  });
  return dye(shape, (_, v, out) => out.copy(DARK).lerp(MAIN, smoothstep(v, -0.2, 0.4)).lerp(BRIGHT, 0.5 * smoothstep(v, 0.45, 1)).multiplyScalar(shade), 0.3);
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
  const parts: THREE.BufferGeometry[] = [];
  const on = (angle: number, y: number, lift: number) => { const p = new THREE.Vector3(); onHead(angle, y, lift, p); return p; };
  // The back, and the shadowed layer under the sides.
  const START = 1.05;
  parts.push(section({
    from: () => START, to: () => Math.PI * 2 - START, lift: 0, columns: 168, strands: 3,
    hem: (u) => { const back = 1 - Math.abs(u * 2 - 1); return lerp(-62, -80, smoothstep(back, 0.12, 0.42)) - 20 * smoothstep(back, 0.4, 0.9) + 22 * points(u, 13); },
    shade: (u, v) => 1 - 0.35 * smoothstep(v, 0.5, 0.85) * (1 - smoothstep(1 - Math.abs(u * 2 - 1), 0.3, 0.45)),
  }));
  for (const s of [-1, 1]) {
    // The sides fall to a long point beside the chin, and the hem climbs steeply from there towards the ear.
    const rise = along([[0, -177], [-0.12, -168], [-0.3, -128], [-0.5, -84], [-0.72, -54], [-1, -26]]);
    const side = section({
      from: (y) => s * EDGE(y), to: (y) => s * lerp(1.75, 3.1, smoothstep(y, -10, 150)), lift: 4, columns: 60, strands: 1.2, blend: true,
      hem: (u) => rise(-u) + 9 * points(u, 7) * smoothstep(u, 0.1, 0.3),
    });
    parts.push(side);
    // Two spikes sweep back and out on each side.
    const at = (x: number, y: number, z: number) => new THREE.Vector3(s * x, y, z);
    parts.push(
      spike([on(-s * 1.8, 142, -2), on(-s * 2.05, 108, 2), at(124, 80, 114), at(170, 60, 158)], 36),
      spike([on(-s * 1.72, 84, -2), on(-s * 1.95, 46, 3), at(136, 12, 84), at(172, -26, 122)], 34, 0.95),
    );
  }
  parts.push(section({
    from: (y) => -TUFT(y), to: (y) => TUFT(y), hem: () => 13, lift: 8, columns: 40, strands: 1,
    shade: (u) => (u > 0.5 ? 1.16 : 0.9),
  }));

  const [map, relief] = strandTextures();
  const material = surface(0xffffff, { map, roughness: 0.62, rim: 0.2, doubleSided: true });
  material.vertexColors = true;
  material.bumpMap = relief;
  material.bumpScale = 0.4;
  const shape = mergeGeometries(parts);
  shape.scale(PIXEL, PIXEL, PIXEL);
  return shaded(new THREE.Mesh(shape, material));
}

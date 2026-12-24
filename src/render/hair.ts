import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HERO, painted, rehue, shaded, surface } from './palette';
import { grid } from './shape';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Every length here is measured off the head sheet, in its own pixels. Heights start at the eyes, and angles
 * at the middle of the face.
 */
const PIXEL = 0.000714;
const TOP = 203;

// Set by buildHair for the head it is working on.
const DARK = new THREE.Color(), MAIN = new THREE.Color(), BRIGHT = new THREE.Color();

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
/** How far forward the tuft reaches along its middle. */
const KEEL = along([[150, 114], [136, 127], [120, 138], [104, 146], [88, 150], [64, 153], [46, 152], [34, 150], [22, 146], [13, 141]]);
/** How far forward its two edges are: they lie on the forehead, and leave it only at the tip. */
const TUCK = along([[120, 92], [99, 104], [83, 111], [59, 122.5], [33, 133], [22, 137], [13, 141]]);
/** Where the hair at the sides begins. It comes out from under the tuft and passes the outer corner of the eye. */
const EDGE = along([[203, 0.4], [110, 0.4], [88, 0.455], [58, 0.57], [30, 0.64], [6, 0.665], [-30, 0.675], [-62, 0.695], [-92, 0.72], [-132, 0.82], [-177, 0.97]]);
/** How far the back of the head has drawn in towards the neck, in depth and in width: full and round above, cut away below. */
const NAPE = along([[70, 1], [46, 0.995], [22, 0.97], [-2, 0.92], [-26, 0.81], [-50, 0.68], [-74, 0.58], [-98, 0.53], [-120, 0.52]]);
const NECK = along([[40, 1], [10, 0.98], [-20, 0.9], [-50, 0.74], [-75, 0.61], [-98, 0.54], [-120, 0.52]]);

/** A point on the smooth outline of the hair, raised by lift: a round crown, long at the front, drawn in at the nape. */
function onHead(angle: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  const high = clamp(y / TOP, 0, 1), low = Math.max(0, -y);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const behind = smoothstep(-cos, -0.1, 0.55);
  // Seen from above, a head is an egg with its wide end at the back.
  const round = cos > 0 ? sin : Math.sign(sin) * Math.abs(sin) ** 0.8;
  const wide = 128 * Math.sqrt(1 - high ** 2.15) * lerp(1 - 0.2 * (low / 84) ** 1.5, NECK(y), behind);
  // The hair in front of the forehead comes to a soft ridge.
  const ridge = 38 * Math.max(0, 1 - Math.abs(angle) / 0.75) ** 1.3;
  const deep = cos > 0 ? (cos * 109 + ridge) * Math.sqrt(1 - high ** 2.4) : cos * 157 * Math.sqrt(1 - high ** 3) * NAPE(y);
  const x = -round * wide, z = -deep;
  const outwards = 1 + (lift * Math.sqrt(1 - high ** 2)) / Math.max(1, Math.hypot(x, z));
  return out.set(x * outwards, y + lift * high, z * outwards);
}

/** A point on the front tuft, from one edge at -1 to the other at 1. It is a full, keeled lock, not a shell in front of the face. */
function onTuft(across: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  onHead(across * TUFT(y), y, lift, out);
  const edge = TUCK(y), deep = lerp(edge, KEEL(y), 1 - Math.abs(across) ** 1.5);
  return out.setZ(lerp(-deep - (lift - 9) / 2, out.z, smoothstep(y, 105, 145)));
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
  /** Where it splits into separate locks, for u from one side to the other. */
  splits?: number[];
  /** Brightness, 1 being the hair's own colour. */
  shade?: (u: number, v: number) => number;
  /** Where a point lies, if not on the outline of the head. */
  place?: (u: number, y: number, lift: number, out: THREE.Vector3) => THREE.Vector3;
}

/** A wide layer of hair from the crown to its hem, with edges that turn under. */
function section({ from, to, hem, lift, columns, strands, splits = [], shade = () => 1, place }: Section): THREE.BufferGeometry {
  const phase = seed * 1.7;
  const border = (u: number) => Math.abs(u * 2 - 1) ** (columns / 4);
  const split = (u: number) => splits.reduce((sum, at) => sum + Math.exp(-(((u - at) / 0.035) ** 2)), 0);
  const shape = grid(columns, 44, (u, v, out) => {
    const y = lerp(TOP, hem(u), v ** 1.6);
    const angle = lerp(from(y), to(y), u);
    const furrows = Math.sin(angle * 23 + phase * 2) * 0.6 * smoothstep(v, 0.25, 0.8) - 5 * split(u) * smoothstep(v, 0.45, 0.85);
    const raised = lift * smoothstep(v, 0, 0.35) + furrows - 5 * border(u) * smoothstep(v, 0.05, 0.3) - 3 * smoothstep(v, 0.93, 1);
    if (place) place(u, y, raised, out);
    else onHead(angle, y, raised, out);
  });
  return dye(shape, (u, v, out) => {
    out.copy(DARK).lerp(MAIN, smoothstep(v, -0.3, 0.4)).lerp(BRIGHT, 0.4 * smoothstep(v, 0.6, 1));
    out.multiplyScalar(shade(u, v) * (1 - 0.4 * border(u)) * (1 - 0.45 * split(u) * smoothstep(v, 0.45, 0.85)));
  }, strands);
}

interface Lock {
  /** The angle of its middle at each height. */
  path: (y: number) => number;
  /** Half its width, as an angle. */
  width: number;
  tip: number;
  lift: number;
  /** How far its middle stands out from its edges. */
  full?: number;
  shade?: number;
}

/** A rounded lock lying on the head, from the crown down to a point. */
function lock({ path, width, tip, lift, full = 7, shade = 1 }: Lock): THREE.BufferGeometry {
  const phase = seed * 1.7;
  const shape = grid(16, 40, (u, v, out) => {
    const across = u * 2 - 1, y = lerp(TOP, tip, v ** 1.4);
    const taper = 1 - Math.max(0, (v - 0.74) / 0.26) ** 1.5;
    const settled = smoothstep(v, 0.1, 0.55);
    onHead(path(y) + across * width * taper, y, lift * settled + (full * (1 - across ** 2) - 3 + Math.sin(across * 9 + phase)) * settled * Math.min(1, taper * 1.6), out);
  });
  return dye(shape, (u, v, out) => {
    out.copy(DARK).lerp(MAIN, smoothstep(v, -0.1, 0.55)).lerp(BRIGHT, 0.4 * smoothstep(v, 0.65, 1));
    out.multiplyScalar(shade * (1.06 - 0.45 * Math.abs(u * 2 - 1) ** 3));
  }, width * 1.2);
}

/** The outline of a hem that breaks into points: 0 at a tip and 1 in the gap between two. */
function points(u: number, count: number): number {
  const at = u * count + 0.3 * Math.sin(u * count * 2.4);
  return Math.abs((((at % 1) + 1) % 1) * 2 - 1) ** 0.8;
}

interface Flick {
  /** The angle of its middle at each height, down to where it leaves the head. */
  path: (y: number) => number;
  leaves: number;
  width: number;
  tip: THREE.Vector3;
  /** The way it points at its tip. */
  aim: THREE.Vector3;
}

/** A lock that follows the head from the crown, then breaks away and ends in a cupped spike. */
function flick({ path, leaves, width, tip, aim }: Flick): THREE.BufferGeometry {
  const BREAK = 0.55;
  const onto = (across: number, v: number, out: THREE.Vector3) => {
    const y = lerp(TOP, leaves, (v / BREAK) ** 1.3);
    const settled = smoothstep(v, 0.12, BREAK);
    return onHead(path(y) + across * width, y, 8 * smoothstep(v, 0, 0.2) + (15 * (1 - across ** 2) - 3) * settled, out);
  };
  const root = new THREE.Vector3(), start = new THREE.Vector3(), edge = new THREE.Vector3(), middle = new THREE.Vector3();
  onto(0, BREAK, root);
  onto(0, BREAK - 0.03, start).sub(root).negate().normalize();
  const far = root.distanceTo(tip);
  const outward = root.clone().normalize();
  const shape = grid(18, 48, (u, v, out) => {
    const across = u * 2 - 1;
    if (v <= BREAK) return void onto(across, v, out);
    const t = (v - BREAK) / (1 - BREAK);
    middle.copy(root).multiplyScalar(2 * t ** 3 - 3 * t ** 2 + 1).addScaledVector(start, (t ** 3 - 2 * t ** 2 + t) * far)
      .addScaledVector(tip, 3 * t ** 2 - 2 * t ** 3).addScaledVector(aim, (t ** 3 - t ** 2) * far);
    onto(across, BREAK, edge).sub(root);
    out.copy(middle).addScaledVector(edge, 1 - t ** 1.4)
      .addScaledVector(outward, -15 * across ** 2 * Math.sin(Math.PI * t ** 0.8) ** 2);
  });
  return dye(shape, (u, v, out) => {
    out.copy(DARK).lerp(MAIN, smoothstep(v, -0.3, 0.4)).lerp(BRIGHT, 0.5 * smoothstep(v, 0.6, 1));
    out.multiplyScalar(1.05 - 0.4 * Math.abs(u * 2 - 1) ** 4 * smoothstep(v, 0.2, 0.5));
  }, width * 1.2);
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
export function buildHair(cloth?: number): THREE.Mesh {
  seed = 0;
  const base = rehue(new THREE.Color(HERO.hair), cloth);
  BRIGHT.copy(rehue(new THREE.Color(HERO.hairLight), cloth));
  DARK.copy(base).multiplyScalar(0.42);
  MAIN.copy(base).lerp(BRIGHT, 0.35);
  const parts: THREE.BufferGeometry[] = [];
  // A dark layer next to the head, which shows only between the locks.
  const START = 1.25;
  parts.push(section({
    from: () => START, to: () => Math.PI * 2 - START, lift: 0, columns: 120, strands: 3,
    hem: (u) => -52 + 10 * points(u, 13), shade: () => 0.62,
  }));
  // Behind, one broad panel narrows to a point over the nape, and locks sweep in under it from both sides.
  parts.push(lock({ path: () => Math.PI, width: 0.3, tip: -93, lift: 1, shade: 0.8 }));
  const panel = along([[203, 1.5], [120, 1.12], [60, 0.86], [20, 0.62], [-20, 0.36], [-50, 0.14], [-66, 0]]);
  for (const s of [-1, 1]) {
    const swept = (points: [number, number][]) => { const path = along(points); return (y: number) => s * path(y); };
    parts.push(
      lock({ path: swept([[203, 2.3], [60, 2.3], [0, 2.55], [-50, 2.88], [-100, 3.02]]), width: 0.36, tip: -100, lift: 1, shade: 0.86 }),
      lock({ path: swept([[203, 2.1], [60, 2.1], [0, 2.32], [-50, 2.62], [-90, 2.74]]), width: 0.38, tip: -90, lift: 2, shade: 0.9 }),
      lock({ path: swept([[203, 1.9], [60, 1.94], [0, 2.1], [-50, 2.32], [-100, 2.42]]), width: 0.38, tip: -100, lift: 3, shade: 0.92 }),
      lock({ path: swept([[203, 1.8], [60, 1.86], [0, 1.9], [-50, 1.98], [-88, 2.06]]), width: 0.38, tip: -88, lift: 4, shade: 0.94 }),
      lock({ path: swept([[203, 1.7], [60, 1.8], [0, 1.74], [-50, 1.65], [-112, 1.52]]), width: 0.34, tip: -112, lift: 5 }),
    );
  }
  parts.push(section({
    from: (y) => Math.PI - panel(y), to: (y) => Math.PI + panel(y), hem: () => -66, lift: 9, columns: 64, strands: 1.6, splits: [0.24, 0.42, 0.61, 0.8],
  }));
  for (const s of [-1, 1]) {
    // The sides fall to a long point beside the chin, and the hem climbs steeply from there towards the ear.
    const rise = along([[0, -177], [-0.12, -168], [-0.3, -136], [-0.4, -116], [-0.46, -120], [-0.58, -92], [-0.7, -66], [-0.86, -30], [-1, 0]]);
    parts.push(section({
      from: (y) => s * EDGE(y), to: (y) => s * lerp(1.68, 1.95, smoothstep(y, 0, 90)), lift: 8, columns: 64, strands: 1.2, splits: [0.41, 0.66, 0.85],
      hem: (u) => rise(-u) + 7 * points(u, 7) * smoothstep(u, 0.12, 0.3),
    }));
    // Two locks sweep back over the sides and end in spikes.
    const swept = (points: [number, number][]) => { const path = along(points); return (y: number) => -s * path(y); };
    parts.push(
      flick({
        path: swept([[203, 1.2], [140, 1.36], [90, 1.58], [44, 1.84]]), leaves: 48, width: 0.35,
        tip: new THREE.Vector3(s * 172, -24, 122), aim: new THREE.Vector3(s * 0.62, -0.55, 0.56),
      }),
      flick({
        path: swept([[203, 1.6], [160, 1.74], [120, 1.94], [90, 2.14]]), leaves: 96, width: 0.42,
        tip: new THREE.Vector3(s * 166, 62, 180), aim: new THREE.Vector3(s * 0.45, -0.08, 0.89),
      }),
    );
  }
  parts.push(section({
    from: (y) => -TUFT(y), to: (y) => TUFT(y), hem: () => 13, lift: 9, columns: 40, strands: 1,
    shade: (u) => (u > 0.5 ? 1.16 : 0.9), place: (u, y, lift, out) => onTuft(u * 2 - 1, y, lift, out),
  }));
  // The tuft is closed behind, so that nobody sees into it from below or from the side.
  parts.push(dye(grid(6, 24, (u, v, out) => {
    const y = lerp(110, 13, v), across = 0.98 - u * 1.96;
    onTuft(across, y, 4, out).setZ(-TUCK(y) + (2 - 2 * (1 - across ** 2)) * smoothstep(y, 13, 32));
  }), (_u, _v, out) => out.copy(DARK).lerp(MAIN, 0.35), 0.6));

  const [map, relief] = strandTextures();
  const material = surface(0xffffff, { map, roughness: 0.62, rim: 0.2, doubleSided: true, inside: 0.3 });
  material.vertexColors = true;
  material.bumpMap = relief;
  material.bumpScale = 0.4;
  const shape = mergeGeometries(parts);
  shape.scale(PIXEL, PIXEL, PIXEL);
  return shaded(new THREE.Mesh(shape, material));
}

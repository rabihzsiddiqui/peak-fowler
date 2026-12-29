import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HERO, painted, rehue, shaded, surface } from './palette';
import { grid } from './shape';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Every length here is measured off the art, in the pixels of the head sheet. Heights start at the eyes, and angles
 * at the middle of the face.
 */
const PIXEL = 0.000714;
const TOP = 209;

// Set by buildHair for the head it is working on.
const DARK = new THREE.Color(), MAIN = new THREE.Color(), BRIGHT = new THREE.Color(), ENDS = new THREE.Color();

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
const TUFT = along([[209, 0.75], [185, 0.74], [159, 0.704], [140, 0.645], [122, 0.58], [101, 0.5], [87, 0.435], [63, 0.285], [38, 0.14], [22, 0.045], [12, 0]]);
/** How far forward the tuft reaches along its middle. */
const KEEL = along([[178, 90], [150, 116], [136, 129], [118, 140], [104, 146], [88, 150], [64, 153], [46, 153], [34, 151], [22, 147], [12, 142]]);
/** How far forward its two edges are: they lie on the forehead, and leave it only at the tip. */
const TUCK = along([[145, 74], [120, 91], [99, 104], [83, 111], [59, 122.5], [33, 133], [22, 137], [12, 142]]);
/** The lock beside the face: where it begins, coming out from under the tuft and passing the outer corner of the eye, and where it ends. */
const EDGE = along([[209, 0.4], [112, 0.4], [88, 0.465], [58, 0.57], [30, 0.63], [6, 0.66], [-30, 0.7], [-62, 0.75], [-92, 0.785], [-132, 0.835], [-155, 0.88], [-168, 0.92]]);
const REAR = along([[209, 2], [120, 1.9], [70, 1.72], [35, 1.62], [-5, 1.53], [-47, 1.38], [-88, 1.23], [-129, 1.07], [-155, 0.97], [-168, 0.92]]);
/** How far the back of the head has drawn in towards the neck, in depth and in width: full and round above, cut away below. */
const NAPE = along([[70, 1], [46, 1], [22, 0.985], [-2, 0.935], [-25, 0.83], [-44, 0.735], [-68, 0.6], [-88, 0.48], [-120, 0.44]]);
/** The same for the sides, which narrow towards their points. */
const SIDES = along([[40, 1], [14, 0.99], [-10, 0.96], [-30, 0.922], [-47, 0.88], [-75, 0.795], [-102, 0.711], [-138, 0.614], [-168, 0.51]]);
const NECK = along([[40, 1], [10, 0.97], [-18, 0.87], [-45, 0.7], [-70, 0.54], [-90, 0.47], [-120, 0.45]]);

/** A point on the smooth outline of the hair, raised by lift: a round crown, long at the front, drawn in at the nape. */
function onHead(angle: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  const high = clamp(y / TOP, 0, 1);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const behind = smoothstep(-cos, -0.1, 0.55);
  // Seen from above, a head is an egg with its wide end at the back.
  const round = cos > 0 ? sin : Math.sign(sin) * Math.abs(sin) ** 0.8;
  const wide = 128 * Math.sqrt(1 - high ** 2.9) * lerp(SIDES(y), NECK(y), behind);
  // The hair in front of the forehead comes to a soft ridge.
  const ridge = 38 * Math.max(0, 1 - Math.abs(angle) / 0.75) ** 1.3;
  const deep = cos > 0 ? (cos * 109 + ridge) * Math.sqrt(1 - high ** 2.4) : cos * 157 * Math.sqrt(1 - high ** 2.2) * NAPE(y);
  const x = -round * wide, z = -deep;
  const outwards = 1 + (lift * Math.sqrt(1 - high ** 2)) / Math.max(1, Math.hypot(x, z));
  out.set(x * outwards, y + lift * high, z * outwards);
  // The two sides of the tuft meet in a crease, which makes a soft point of the crown.
  out.y += 5 * Math.max(0, 1 - Math.abs(out.x) / 45) * clamp(1 - out.z / 70, 0, 1) * smoothstep(y, 110, 190);
  return out;
}

/** A point on the front tuft, from one edge at -1 to the other at 1. It is a full, keeled lock, not a shell in front of the face. */
function onTuft(across: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  onHead(across * TUFT(y), y, lift, out);
  const edge = TUCK(y), deep = lerp(edge, KEEL(y), 1 - Math.abs(across) ** 1.2);
  return out.setZ(lerp(-deep - (lift - 9) / 2, out.z, smoothstep(y, 110, 160)));
}

/** All layers start from one point at the crown, and lie on top of each other from this height on. */
const risen = (y: number) => 1 - smoothstep(y, 160, TOP);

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
  /** How far it lies above the layer below, at each height. */
  lift: (y: number) => number;
  columns: number;
  rows: number;
  strands: number;
  /** Where it splits into separate locks, for u from one side to the other. */
  splits?: number[];
  /** Brightness, 1 being the hair's own colour. */
  shade?: (u: number, v: number) => number;
  /** How far its ends have turned to a lighter blue. */
  ends?: number;
}

/** A wide layer of hair from the crown to its hem, with edges that turn under. */
function section({ from, to, hem, lift, columns, rows, strands, splits = [], shade = () => 1, ends = 0 }: Section): THREE.BufferGeometry {
  const phase = seed * 1.7;
  const border = (u: number) => Math.abs(u * 2 - 1) ** (columns / 4);
  const split = (u: number) => splits.reduce((sum, at) => sum + Math.exp(-(((u - at) * columns / 1.3) ** 2)), 0);
  // Its front has to face outwards on both sides of the head, or it would lie in its own shadow.
  const turned = from(0) > to(0), way = (u: number) => (turned ? 1 - u : u);
  const shape = grid(columns, rows, (c, v, out) => {
    const u = way(c), y = lerp(TOP, hem(u), v ** 1.6);
    const angle = lerp(from(y), to(y), u);
    const furrows = Math.sin(angle * 23 + phase * 2) * 0.6 * smoothstep(v, 0.25, 0.8) - 0.6 * split(u) * smoothstep(v, 0.35, 0.8);
    const raised = lift(y) * risen(y) + furrows - 5 * border(u) * smoothstep(v, 0.1, 0.4) - 3 * smoothstep(v, 0.93, 1);
    onHead(angle, y, raised, out);
  });
  return dye(shape, (c, v, out) => {
    const u = way(c);
    out.copy(MAIN).lerp(BRIGHT, 0.3 * smoothstep(v, 0.6, 1)).lerp(ENDS, ends * smoothstep(v, 0.8, 1));
    out.multiplyScalar(shade(u, v) * (1 - 0.35 * border(u) * smoothstep(v, 0.2, 0.5)) * (1 - 0.5 * split(u) * smoothstep(v, 0.3, 0.8)));
  }, strands);
}

/** One side of the front tuft, from its middle to its edge. The two meet in a crisp ridge that catches the light. */
function facet(side: number, shade: number): THREE.BufferGeometry {
  const shape = grid(14, 34, (u, v, out) => {
    const across = side > 0 ? u : u - 1, y = lerp(TOP, 12, v ** 1.6), turned = Math.abs(across) ** 8;
    onTuft(across, y, lerp(11, 7, smoothstep(y, 130, 190)) * risen(y) - 5 * turned * smoothstep(v, 0.05, 0.3) - 3 * smoothstep(v, 0.93, 1), out);
  });
  return dye(shape, (u, v, out) => {
    const across = side > 0 ? u : 1 - u;
    out.copy(MAIN).lerp(BRIGHT, 0.2 * smoothstep(v, 0.6, 1));
    out.multiplyScalar(shade * (1 - 0.35 * across ** 8 * smoothstep(v, 0.25, 0.5))).lerp(BRIGHT, 0.75 * Math.max(0, 1 - across * 14) * smoothstep(v, 0.1, 0.4));
  }, 0.5);
}

/** The outline of a hem with a point for each lock between two splits: 0 at a tip and 1 in the gap between two. */
function ragged(u: number, splits: number[]): number {
  const next = splits.findIndex((at) => at > u), from = splits.at(next < 0 ? -1 : next - 1)! * (next ? 1 : 0), to = splits[next] ?? 1;
  return Math.abs(((u - from) / (to - from)) * 2 - 1) ** 1.3;
}

interface Spike {
  /** Her right is 1, her left -1. */
  side: number;
  /** The angle of its middle at each height, down to where it leaves the head. */
  path: [number, number][];
  /** Half its width there, and how thick it is. */
  width: number;
  thick: number;
  tip: [number, number, number];
  /** The way it points at its tip. */
  aim: [number, number, number];
}

/** A lock that sweeps back over the head from the crown, then breaks away and ends in a spike. Its underside is hollow and dark. */
function spike({ side, path, width, thick, tip, aim }: Spike): THREE.BufferGeometry[] {
  const COLUMNS = 12, BREAK = 0.45, ROUND = 140, UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
  const middle = along(path), leaves = path.at(-1)![0];
  // Which way it runs over the head where it leaves it. Its width lies across that.
  const slope = new THREE.Vector2((middle(leaves) - middle(leaves + 12)) * ROUND, -12).normalize();
  const onto = (across: number, v: number, out: THREE.Vector3) => {
    const y = lerp(TOP, leaves, (v / BREAK) ** 1.3), turned = smoothstep(v, 0.1, BREAK), settled = smoothstep(v, 0.02, BREAK);
    const angle = middle(y) + across * (width / ROUND) * lerp(1, -slope.y, turned);
    // Its edges sink into the hair around it, so that it seems to grow out of it.
    return onHead(-side * angle, y + across * width * slope.x * turned, 5 * risen(y) - 1 + (12 * (1 - across ** 2) - 6) * settled, out);
  };
  const root = onto(0, BREAK, new THREE.Vector3()), end = new THREE.Vector3(...tip).setX(side * tip[0]), point = new THREE.Vector3(...aim).setX(side * aim[0]);
  const start = root.clone().sub(onto(0, BREAK - 0.03, new THREE.Vector3())).normalize(), far = root.distanceTo(end);
  const spine = (t: number, out: THREE.Vector3) => out.copy(root).multiplyScalar(2 * t ** 3 - 3 * t ** 2 + 1).addScaledVector(start, (t ** 3 - 2 * t ** 2 + t) * far)
    .addScaledVector(end, 3 * t ** 2 - 2 * t ** 3).addScaledVector(point, (t ** 3 - t ** 2) * far);
  const edges = [-1, 1].map((across) => onto(across, BREAK, new THREE.Vector3()).sub(root)) as [THREE.Vector3, THREE.Vector3];
  const outward = new THREE.Vector3().crossVectors(start, edges[1].clone().sub(edges[0])).normalize();
  const hand = Math.sign(outward.dot(root));
  outward.multiplyScalar(hand);
  /** Its own directions at a place: along it, across it, out of its upper side, which turns towards the sky as it leaves the head, and down. */
  const along3 = new THREE.Vector3(), across3 = new THREE.Vector3(), out3 = new THREE.Vector3(), down3 = new THREE.Vector3(), before = new THREE.Vector3();
  const frame = (t: number) => {
    spine(Math.min(1, t + 0.02), along3).sub(spine(Math.max(0, t - 0.02), before)).normalize();
    out3.copy(outward).lerp(UP, 0.6 * smoothstep(t, 0, 0.6));
    out3.addScaledVector(along3, -out3.dot(along3)).normalize();
    across3.crossVectors(out3, along3).multiplyScalar(hand);
    down3.copy(outward).multiplyScalar(-1).lerp(DOWN, smoothstep(t, 0, 0.12));
    down3.addScaledVector(along3, -down3.dot(along3)).normalize();
  };
  frame(0);
  const own = (p: THREE.Vector3) => new THREE.Vector3(p.dot(across3), p.dot(out3), p.dot(along3)), place = new THREE.Vector3();
  const corners = edges.map(own) as [THREE.Vector3, THREE.Vector3];
  const surfaceAt = Array.from({ length: COLUMNS + 1 }, (_, i) => own(onto((i / COLUMNS) * 2 - 1, BREAK, new THREE.Vector3()).sub(root)));
  /** A point of its cross section carried along to a place. `roof` lets its two sides hang lower than its middle. */
  const put = (p: THREE.Vector3, t: number, roof: number, out: THREE.Vector3) => {
    frame(t);
    const left = 1 - t ** 1.2;
    return spine(t, out).addScaledVector(across3, p.x * left).addScaledVector(out3, (p.y - roof * smoothstep(t, 0, 0.3)) * left).addScaledVector(along3, p.z * left);
  };
  const turned = (u: number) => (hand > 0 ? u : 1 - u), ROOF = 0.3 * width;
  const upper = dye(grid(COLUMNS, 30, (c, v, out) => {
    const u = turned(c), across = u * 2 - 1;
    if (v <= BREAK) onto(across, v, out);
    else put(surfaceAt[Math.round(u * COLUMNS)]!, (v - BREAK) / (1 - BREAK), ROOF * across ** 2, out);
  }), (u, v, out) => {
    out.copy(MAIN).lerp(BRIGHT, 0.35 * smoothstep(v, BREAK, 1));
    out.multiplyScalar(1 - 0.3 * Math.abs(u * 2 - 1) ** 6 * smoothstep(v, BREAK - 0.1, BREAK + 0.1));
  }, 0.4);
  const lower = dye(grid(8, 16, (c, t, out) => {
    const u = turned(c);
    put(place.lerpVectors(corners[1], corners[0], u), t, ROOF, out).addScaledVector(down3, thick * (1 - (u * 2 - 1) ** 2) ** 0.7 * (1 - t));
  }), (_u, t, out) => out.copy(MAIN).multiplyScalar(lerp(0.45, 0.75, t)), 0.3);
  return [upper, lower];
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

/** The main character's angular bob: a V between the brows, long points beside the chin, a short ragged nape, spikes behind. */
export function buildHair(cloth?: number): THREE.Mesh {
  seed = 0;
  const base = rehue(new THREE.Color(HERO.hair), cloth);
  BRIGHT.copy(rehue(new THREE.Color(HERO.hairLight), cloth));
  ENDS.copy(rehue(new THREE.Color(HERO.hairEnds), cloth));
  DARK.copy(base).multiplyScalar(0.42);
  MAIN.copy(base).lerp(BRIGHT, 0.35);
  const parts: THREE.BufferGeometry[] = [];
  // A dark layer next to the head, which shows only between the locks.
  const START = 1.25;
  parts.push(section({
    from: () => START, to: () => Math.PI * 2 - START, lift: () => -3, columns: 40, rows: 16, strands: 3,
    hem: (u) => lerp(-64, 0, smoothstep(Math.abs(u * 2 - 1), 0.62, 0.86)), shade: () => 0.4,
  }));
  // Behind, it falls straight from the crown and ends in ragged points above the collar.
  const NAPES = [0.07, 0.16, 0.24, 0.35, 0.43, 0.52, 0.6, 0.7, 0.78, 0.86, 0.94], back = along([[209, 1.7], [120, 1.8], [40, 1.92], [-96, 1.92]]);
  parts.push(section({
    from: back, to: (y) => Math.PI * 2 - back(y), lift: () => 5, columns: 88, rows: 34, strands: 2.6, splits: NAPES,
    hem: (u) => -92 + 5 * Math.sin(u * 31) + 20 * ragged(u, NAPES) + 14 * Math.abs(u * 2 - 1) ** 3, shade: (_u, v) => 1 - 0.42 * smoothstep(v, 0.45, 1),
  }));
  for (const s of [-1, 1]) {
    // The sides fall to a long point beside the chin, with a shorter lock behind it that bends in towards the neck.
    const lock = (points: [number, number][]) => { const path = along(points); return (y: number) => s * path(y); };
    parts.push(
      section({
        from: lock([[209, 1.45], [35, 1.45], [-5, 1.46], [-50, 1.5], [-98, 1.57]]), to: lock([[209, 2.1], [35, 2.1], [-5, 2.07], [-30, 2.02], [-52, 1.93], [-75, 1.8], [-98, 1.57]]),
        lift: (y) => lerp(8, 4, smoothstep(y, 90, 170)) - 24 * smoothstep(-y, 20, 98), hem: () => -98, columns: 16, rows: 34, strands: 0.5, splits: [0.45], shade: (_u, v) => 1 - 0.12 * smoothstep(v, 0.6, 1),
      }),
      section({
        from: (y) => s * EDGE(y), to: (y) => s * REAR(y), lift: (y) => lerp(8, 6, smoothstep(y, 90, 170)), hem: () => -168, columns: 32, rows: 42, strands: 0.9, splits: [0.3, 0.72], ends: 0.85,
        // It comes out of the shade under the tuft.
        shade: (u, v) => 1 - 0.3 * Math.exp(-((u / 0.16) ** 2)) * smoothstep(v, 0.15, 0.4) * (1 - smoothstep(v, 0.55, 0.7)),
      }),
    );
  }
  // Locks sweep back over the sides and end in spikes: two on her right, one on her left.
  parts.push(
    ...spike({ side: 1, path: [[209, 1.3], [150, 1.46], [112, 1.7], [88, 1.94]], width: 36, thick: 38, tip: [192, -20, 151], aim: [0.55, -0.62, 0.56] }),
    ...spike({ side: 1, path: [[209, 1.45], [160, 1.56], [130, 1.7], [108, 1.9]], width: 37, thick: 44, tip: [215, 83, 226], aim: [0.62, 0.1, 0.77] }),
    ...spike({ side: -1, path: [[209, 1.35], [160, 1.48], [122, 1.68], [100, 1.88]], width: 38, thick: 38, tip: [177, -22, 140], aim: [0.55, -0.65, 0.53] }),
  );
  parts.push(facet(1, 1.2), facet(-1, 0.84));
  // The tuft is closed behind, so that nobody sees into it from below or from the side.
  parts.push(dye(grid(6, 16, (u, v, out) => {
    const y = lerp(110, 12, v), across = 0.98 - u * 1.96;
    onTuft(across, y, 4, out).setZ(-TUCK(y) + (2 - 2 * (1 - across ** 2)) * smoothstep(y, 12, 32));
  }), (_u, _v, out) => out.copy(DARK).lerp(MAIN, 0.35), 0.6));

  const [map, relief] = strandTextures();
  const material = surface(0xffffff, { map, roughness: 0.62, rim: 0.2, doubleSided: true, inside: 0.3 });
  material.vertexColors = true;
  material.bumpMap = relief;
  material.bumpScale = 0.28;
  const shape = mergeGeometries(parts);
  shape.scale(PIXEL, PIXEL, PIXEL);
  return shaded(new THREE.Mesh(shape, material));
}

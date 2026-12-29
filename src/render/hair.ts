import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HERO, painted, rehue, shaded, surface } from './palette';
import { scatter } from './scatter';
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
  const round = cos > 0 ? sin : Math.sign(sin) * Math.abs(sin) ** 0.66;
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
  /** Its lower edge: one height, or the points of the locks and the gaps between them, as how far across and how high. */
  hem: number | readonly (readonly [number, number])[];
  /** How far it lies above the layer below, at each height. */
  lift: (y: number) => number;
  /** With a ragged edge, these are for each stretch between a gap and a point. */
  columns: number;
  rows: number;
  strands: number;
  /** Where it splits into separate locks, for u from one side to the other. */
  splits?: number[];
  /** Brightness, 1 being the hair's own colour. */
  shade?: (u: number, v: number) => number;
  /** How far its ends have turned to a lighter blue. */
  ends?: number;
  /** Whether its edges sink away gently into the hair under it, instead of turning under. */
  blends?: boolean;
}

/** A wide layer of hair from the crown to its hem, with edges that turn under. */
function section({ from, to, hem, lift, columns: each, rows, strands, splits = [], shade = () => 1, ends = 0, blends = false }: Section): THREE.BufferGeometry {
  const phase = seed * 1.7, points = typeof hem === 'number' ? undefined : hem, columns = each * (points ? points.length - 1 : 1);
  const border = (u: number) => Math.abs(u * 2 - 1) ** (blends ? 5 : columns / 4), dim = blends ? 0.12 : 0.35;
  const split = (u: number) => splits.reduce((sum, at) => sum + Math.exp(-(((u - at) * columns / 1.3) ** 2)), 0);
  // Its front has to face outwards on both sides of the head, or it would lie in its own shadow.
  const turned = from(0) > to(0);
  /** How far across a column is, and the height of the edge there. The points are drawn out and the gaps are round. */
  const across = Array.from({ length: columns + 1 }, (_, c): readonly [number, number] => {
    if (!points) return [c / columns, hem as number];
    const k = Math.min(points.length - 2, Math.floor(c / each)), t = c / each - k, [u, a] = points[k]!, [v, b] = points[k + 1]!;
    return [lerp(u, v, t), a < b ? lerp(a, b, t ** 0.75) : lerp(b, a, (1 - t) ** 0.75)];
  });
  const at = (c: number) => across[Math.round((turned ? 1 - c : c) * columns)]!;
  const shape = grid(columns, rows, (c, v, out) => {
    const [u, low] = at(c), y = lerp(TOP, low, v ** 1.6);
    const angle = lerp(from(y), to(y), u);
    const furrows = Math.sin(angle * 23 + phase * 2) * 0.6 * smoothstep(v, 0.25, 0.8) - 0.6 * split(u) * smoothstep(v, 0.35, 0.8);
    const raised = lift(y) * risen(y) + furrows - 5 * border(u) * smoothstep(v, 0.1, 0.4) - 3 * smoothstep(v, 0.93, 1);
    onHead(angle, y, raised, out);
  });
  return dye(shape, (c, v, out) => {
    const [u] = at(c);
    out.copy(MAIN).lerp(BRIGHT, 0.3 * smoothstep(v, 0.6, 1)).lerp(ENDS, ends * smoothstep(v, 0.8, 1));
    out.multiplyScalar(shade(u, v) * (1 - dim * border(u) * smoothstep(v, 0.2, 0.5)) * (1 - 0.5 * split(u) * smoothstep(v, 0.3, 0.8)));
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

/** The edges of the layer that covers the back of her head, as angles: below the spikes they run together, and then apart a little again. */
const MANTLE = along([[209, 1.7], [150, 2.05], [100, 2.25], [68, 2.3], [34, 2.32], [7, 2.46], [-20, 2.7], [-45, 2.93], [-65, 2.98], [-105, 2.9]]);
/** The front and back edges of the layer under it, on one side. It sweeps in towards the middle. */
const UNDER = [along([[209, 1.75], [60, 1.86], [0, 1.92], [-40, 2.03], [-96, 2.18]]), along([[209, 2.3], [60, 2.42], [20, 2.56], [-20, 2.8], [-50, 3], [-96, 3.06]])] as const;
/** The points and gaps along the lower edges of the dark layer next to her head, of the one that covers its back, and of both sides of the one between. */
const DEEP = [[0, 12], [0.09, 2], [0.155, -70], [0.19, -56], [0.25, -80], [0.3, -62], [0.5, -72], [0.7, -62], [0.76, -78], [0.81, -55], [0.845, -72], [0.91, 2], [1, 12]] as const;
const MIDDLE = [[0, -84], [0.2, -100], [0.38, -87], [0.6, -105], [0.75, -88], [0.88, -99], [1, -84]] as const;
const SIDE = { right: [[0, -56], [0.12, -91], [0.25, -64], [0.4, -93], [0.52, -72], [0.66, -103], [0.77, -83], [0.88, -98], [1, -84]], left: [[0, -58], [0.1, -88], [0.22, -63], [0.36, -96], [0.49, -72], [0.61, -98], [0.72, -84], [0.86, -104], [1, -85]] } as const;

interface Spike {
  /** Her right is 1, her left -1. */
  side: number;
  /** Its two edges on her head, the front one and the back one: the angle at each height, down to where it leaves the head. */
  edges: [[number, number][], [number, number][]];
  /** How much higher the middle of it leaves her head: it stands up as a crest between its edges. */
  crest: number;
  /** How far its hollow underside hangs below the edges. */
  hang: number;
  tip: [number, number, number];
  /** The way it points at its tip. */
  aim: [number, number, number];
}

/** A broad lock that comes down from the crown like the hair around it, then flicks out and draws together in a short spike. Its underside is hollow and dark. */
function spike({ side, edges, crest, hang, tip, aim }: Spike): THREE.BufferGeometry[] {
  const COLUMNS = 12, BREAK = 0.5, [front, back] = edges.map(along) as [(y: number) => number, (y: number) => number], [low, high] = edges.map((edge) => edge.at(-1)![0]) as [number, number];
  const end = new THREE.Vector3(...tip).setX(side * tip[0]), point = new THREE.Vector3(...aim).setX(side * aim[0]).normalize();
  /** A place on the lock while it lies on the head: `u` goes from its front edge to its back one. The edges sink into the hair around it. */
  const onto = (u: number, v: number, out: THREE.Vector3, sunk = 0) => {
    const middle = 1 - (u * 2 - 1) ** 2, y = lerp(TOP, lerp(low, high, u) + (sunk ? 0 : crest * middle), (v / BREAK) ** 1.3);
    return onHead(-side * lerp(front(y), back(y), u), y - sunk, 7 * risen(y) + (sunk ? -4 : (9 * middle - 5) * smoothstep(v, 0.05, BREAK)), out);
  };
  const root = new THREE.Vector3(), before = new THREE.Vector3(), centre = onto(0.5, BREAK, new THREE.Vector3()), long = centre.distanceTo(end);
  /** A strand from where it leaves the head to the tip: it carries on the way it came, then swings round to where the spike points. All of them close up evenly on the way. */
  const strand = (u: number, t: number, out: THREE.Vector3) => {
    onto(u, BREAK, root), before.subVectors(root, onto(u, BREAK - 0.03, before)).normalize();
    const start = 2 * t ** 3 - 3 * t ** 2 + 1;
    return out.copy(centre).multiplyScalar(start).addScaledVector(root.sub(centre), 1 - t ** 1.3).addScaledVector(before, (t ** 3 - 2 * t ** 2 + t) * long * lerp(0.85, 0.5, u))
      .addScaledVector(end, 1 - start).addScaledVector(point, (t ** 3 - t ** 2) * long * 0.8);
  };
  // Its right side has to face out on both sides of the head.
  const turned = (c: number) => (side > 0 ? 1 - c : c);
  const upper = dye(grid(COLUMNS, 30, (c, v, out) => (v <= BREAK ? onto(turned(c), v, out) : strand(turned(c), (v - BREAK) / (1 - BREAK), out))), (c, v, out) => {
    out.copy(MAIN).lerp(BRIGHT, 0.35 * smoothstep(v, BREAK, 1));
    out.multiplyScalar(1 - 0.25 * Math.abs(c * 2 - 1) ** 6 * smoothstep(v, 0.15, BREAK) * (1 - smoothstep(v, BREAK, 0.8)));
  }, 0.5);
  const far = new THREE.Vector3(), base = new THREE.Vector3();
  const lower = dye(grid(8, 14, (c, t, out) => {
    const u = 1 - turned(c), round = (1 - (u * 2 - 1) ** 2) ** 0.7;
    // Between the two edges, and from there down to the head.
    strand(0, t, out).lerp(strand(1, t, far), u);
    base.copy(onto(0, BREAK, base)).lerp(onto(1, BREAK, far), u).multiplyScalar(-1).add(onto(u, BREAK, far, hang * round + 0.01));
    out.addScaledVector(base, (1 - t) ** 1.2 * Math.min(1, round * 3));
  }), (_u, t, out) => out.copy(MAIN).multiplyScalar(lerp(0.5, 0.8, t)), 0.4);
  return [upper, lower];
}

/** Fine strands running down the picture, with a band of shine across them. The second one is for the relief. */
function strandTextures(): [THREE.Texture, THREE.Texture] {
  const draw = (c: CanvasRenderingContext2D, shine: boolean) => {
    const random = scatter(17);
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
    // They lie together in locks of uneven width. The gaps between those open and close on the way down.
    for (let i = 0; i < 46; i++) {
      const x = random() * 1024, from = random() * 170 - 20, long = 60 + random() * 190, wide = 2 + random() * 5, lean = (random() - 0.5) * 16;
      for (const [off, tone, more] of [[0, 'rgb(10 14 60 / 0.32)', 1], [wide * 1.1, `rgb(255 255 255 / ${shine ? 0.2 : 0.3})`, 0.8]] as const) for (const turn of [0, 1024, -1024]) {
        c.fillStyle = tone;
        c.beginPath();
        c.moveTo(x + off + turn, from);
        c.quadraticCurveTo(x + off + turn + wide * more, from + long * 0.6, x + off + turn + lean, from + long);
        c.quadraticCurveTo(x + off + turn - wide * more * 0.4, from + long * 0.6, x + off + turn, from);
        c.fill();
      }
    }
  };
  const textures = [painted(1024, 256, (c) => draw(c, true)), painted(1024, 256, (c) => draw(c, false))] as const;
  for (const texture of textures) texture.wrapS = THREE.RepeatWrapping;
  textures[1].colorSpace = THREE.NoColorSpace;
  textures[1].format = THREE.RedFormat;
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
    from: () => START, to: () => Math.PI * 2 - START, lift: () => -3, columns: 4, rows: 14, strands: 3,
    hem: DEEP, shade: () => 0.45,
  }));
  // Behind there are two layers. The lower one comes out from under the spikes and ends in uneven points.
  for (const s of [-1, 1]) {
    parts.push(section({
      from: (y) => s * UNDER[0](y), to: (y) => s * UNDER[1](y), lift: () => 3, columns: 4, rows: 24, strands: 1, hem: s > 0 ? SIDE.right : SIDE.left, splits: s > 0 ? [0.25, 0.52] : [0.22, 0.49], shade: (_u, v) => 1 - 0.3 * smoothstep(v, 0.45, 1),
    }));
  }
  // The upper one covers the back of her head. Its strands draw together above the nape.
  parts.push(section({
    from: MANTLE, to: (y) => Math.PI * 2 - MANTLE(y), lift: (y) => lerp(5.5, lerp(9, 6, smoothstep(y, 90, 170)), smoothstep(y, -60, 40)), columns: 8, rows: 34, strands: 2.4, hem: MIDDLE, blends: true,
    shade: (_u, v) => 1 - 0.25 * smoothstep(v, 0.6, 1),
  }));
  for (const s of [-1, 1]) {
    // The sides fall to a long point beside the chin, with a shorter lock behind it that bends in towards the neck.
    const lock = (points: [number, number][]) => { const path = along(points); return (y: number) => s * path(y); };
    parts.push(
      section({
        from: lock([[209, 1.45], [35, 1.45], [-5, 1.46], [-50, 1.5], [-98, 1.57]]), to: lock([[209, 2.1], [35, 2.1], [-5, 2.07], [-30, 2.02], [-52, 1.93], [-75, 1.8], [-98, 1.57]]),
        lift: (y) => lerp(8, 4, smoothstep(y, 90, 170)) - 24 * smoothstep(-y, 20, 98), hem: -98, columns: 16, rows: 34, strands: 0.5, splits: [0.45], shade: (_u, v) => 1 - 0.12 * smoothstep(v, 0.6, 1),
      }),
      section({
        from: (y) => s * EDGE(y), to: (y) => s * REAR(y), lift: (y) => lerp(8, 6, smoothstep(y, 90, 170)), hem: -168, columns: 32, rows: 42, strands: 0.9, splits: [0.3, 0.72], ends: 0.85,
        // It comes out of the shade under the tuft.
        shade: (u, v) => 1 - 0.3 * Math.exp(-((u / 0.16) ** 2)) * smoothstep(v, 0.15, 0.4) * (1 - smoothstep(v, 0.55, 0.7)),
      }),
    );
  }
  // Broad locks come down over both sides and end in short spikes, one above the other.
  for (const side of [1, -1]) {
    parts.push(
      ...spike({ side, edges: [[[209, 1.35], [150, 1.55], [100, 1.74], [60, 1.86], [28, 1.92]], [[209, 1.7], [150, 1.95], [100, 2.15], [60, 2.3], [26, 2.38]]], crest: 36, hang: 30, tip: [187, -20, 160], aim: [0.6, -0.62, 0.5] }),
      ...spike({ side, edges: [[[209, 1.6], [150, 1.85], [100, 2.02], [70, 2.08]], [[209, 1.95], [150, 2.3], [100, 2.48], [68, 2.54]]], crest: 38, hang: 32, tip: [170, 71, 198], aim: [0.62, 0.1, 0.77] }),
    );
  }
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

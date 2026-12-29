// Tusk's head, beard and mane, and how his trunk is shaped, all measured on his reference sheets. bake-tusk.mjs puts them
// on his body. Lengths are in metres, and he faces -z, so his right side is +x.
import * as THREE from 'three';
import { ball, bar, blend, gradient, mesh as clay, pair, path, press } from './clay.mjs';
import { clip } from './mesh.mjs';
import { refine } from './simplify.mjs';
import { COLOURS, ear, eye, goldRing, hex, hollows, mix, noise, paint, scatter, shade, tufts, tusk, V } from './tusk-parts.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const bump = (x, width) => Math.exp(-((x / width) ** 2));
const { SKIN, DEEP, LIGHT, PINK, MANE, IVORY } = COLOURS;

/** The head was first sculpted this much lower. Its shapes keep those heights and are lifted where they become a mesh. */
export const LIFT = 0.02;
const lifted = (shape) => (x, y, z) => shape(x, y - LIFT, z);
const lowered = (shape) => (x, y, z) => shape(x, y + LIFT, z);

/** A smooth line through [place, value] pairs. */
export const line = (list) => (at) => {
  const last = list.length - 1;
  if (at <= list[0][0]) return list[0][1];
  if (at >= list[last][0]) return list[last][1];
  const i = list.findIndex(([x]) => x > at) - 1, [a, b] = [list[i], list[i + 1]], long = b[0] - a[0], t = (at - a[0]) / long;
  const slope = (k) => (k <= 0 || k >= last ? 0 : (list[k + 1][1] - list[k - 1][1]) / (list[k + 1][0] - list[k - 1][0]));
  return a[1] * (2 * t ** 3 - 3 * t * t + 1) + b[1] * (3 * t * t - 2 * t ** 3) + long * (slope(i) * (t ** 3 - 2 * t * t + t) + slope(i + 1) * (t ** 3 - t * t));
};

// ---- Trunk ----
/** Where each height of the base body goes. His chest and shoulders ride up, close under his jaw. */
export const HEIGHT = line([[0.8, 0.8], [0.95, 0.95], [1.05, 1.06], [1.25, 1.3], [1.42, 1.485], [1.53, 1.6], [1.7, 1.77]]);
/** By height: how far he reaches in front and behind, and to each side. */
export const FRONT = line([[0.8, -0.17], [0.9, -0.215], [0.97, -0.26], [1.04, -0.282], [1.1, -0.302], [1.16, -0.31], [1.22, -0.298], [1.28, -0.276], [1.34, -0.262], [1.4, -0.243], [1.47, -0.205], [1.54, -0.16], [1.6, -0.13]]);
export const BACK = line([[0.8, 0.15], [0.9, 0.16], [0.97, 0.148], [1.04, 0.13], [1.1, 0.132], [1.16, 0.148], [1.22, 0.168], [1.28, 0.186], [1.34, 0.198], [1.4, 0.204], [1.47, 0.198], [1.54, 0.18], [1.6, 0.16]]);
export const HALF = line([[0.8, 0.2], [0.9, 0.215], [0.97, 0.222], [1.04, 0.226], [1.1, 0.24], [1.16, 0.246], [1.22, 0.246], [1.28, 0.254], [1.34, 0.268], [1.4, 0.284], [1.47, 0.29], [1.54, 0.25], [1.6, 0.18]]);

/** How far a point is from a line through points, all as seen from the front or from behind. */
const along = (points) => (x, y) => {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i], dx = points[i + 1][0] - ax, dy = points[i + 1][1] - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
};
const PEC = along([[0.0, 1.335], [0.03, 1.316], [0.075, 1.301], [0.13, 1.299], [0.18, 1.315], [0.215, 1.345], [0.24, 1.39]]);
const RIBS = [[[0.165, 1.262], [0.235, 1.225]], [[0.155, 1.222], [0.235, 1.182]], [[0.15, 1.18], [0.23, 1.145]]].map(along);
const BLADE = [[[0.075, 1.275], [0.15, 1.305], [0.22, 1.375]], [[0.075, 1.38], [0.13, 1.35], [0.2, 1.345]]].map(along);
/** How far his muscles stand out, or are pressed in, at a place on his trunk. `n` is the way it faces. */
export function muscle({ x, y, z }, n) {
  const a = Math.abs(x), ahead = smoothstep(-n.z, 0.05, 0.45), behind = smoothstep(n.z, 0.05, 0.45);
  let out = 0;
  if (ahead) {
    const pec = PEC(a, y), above = y > 1.3 ? 1 : 0, inner = 1 - smoothstep(a, 0.17, 0.235);
    out += ahead * (-0.017 * inner * bump(pec, 0.013) + 0.016 * above * bump(pec, 0.05) * smoothstep(pec, 0, 0.02) * smoothstep(a, 0.005, 0.05) - 0.009 * bump(a, 0.013) * smoothstep(y, 1.31, 1.35) * (1 - smoothstep(y, 1.45, 1.5)));
    out += ahead * (-0.006 * bump(a, 0.016) * smoothstep(y, 1.06, 1.12) * (1 - smoothstep(y, 1.26, 1.31)));
    for (const rib of RIBS) out -= ahead * 0.006 * bump(rib(a, y), 0.01) * (1 - smoothstep(a, 0.2, 0.24));
  }
  if (behind) {
    out += behind * (-0.016 * bump(a, 0.024) * smoothstep(y, 1.05, 1.12) + 0.007 * bump(a - 0.062, 0.035) * bump(y - 1.13, 0.09));
    for (const blade of BLADE) out -= behind * 0.008 * bump(blade(a, y), 0.016);
    out += behind * 0.008 * bump(a - 0.15, 0.05) * bump(y - 1.42, 0.05);
  }
  // The roll of flesh over his belt.
  out += 0.01 * bump(y - 1.115, 0.035) * smoothstep(a, 0.1, 0.2) * (1 - smoothstep(a, 0.29, 0.33));
  return out;
}
/** Where the trunk needs small triangles for its creases. */
export const creased = ({ x, y }) => { const a = Math.abs(x); return a < 0.26 && y > 1.1 && y < 1.5 && (PEC(a, y) < 0.03 || a < 0.03 || [...RIBS, ...BLADE].some((d) => d(a, y) < 0.02)); };

// ---- Head ----
/** Neck and the muscles from it down to his shoulders, where they really are. */
export const NECK = blend(0.06, path([[0, 1.72, -0.03, 0.1], [0, 1.61, 0.015, 0.142], [0, 1.47, 0.03, 0.165]], 0.03), pair(bar([0.05, 1.6, 0.07], [0.26, 1.475, 0.045], 0.075, 0.055), 0.03));
const lowerLip = pair(path([[0, 1.5665, -0.285, 0.0135], [0.045, 1.565, -0.277, 0.0145], [0.08, 1.559, -0.249, 0.0145], [0.104, 1.552, -0.212, 0.009]]), 0.02);
const upperLip = pair(path([[0, 1.5925, -0.28, 0.0095], [0.05, 1.5915, -0.273, 0.0105], [0.084, 1.586, -0.245, 0.0105], [0.108, 1.576, -0.205, 0.007]]), 0.02);
const disc = blend(0.014, ball([0, 1.634, -0.303], [0.055, 0.05, 0.022], [-0.24, 0, 0]), ball([0, 1.612, -0.3], [0.059, 0.034, 0.022], [-0.24, 0, 0]));
/** The crease between his lips. Its ends turn down. */
const crease = (back, wide = 0) => pair(path([[0, 1.5812, -0.2985 + back, 0.0062 + wide], [0.045, 1.5805, -0.2935 + back, 0.005 + wide], [0.086, 1.5735, -0.259 + back, 0.0032 + wide], [0.114, 1.562, -0.205 + back, 0.0026 + wide]]));
const nostril = pair(ball([0.0245, 1.631, -0.33], [0.0142, 0.0258, 0.026], [-0.24, 0, 0.3]));
const face = blend(0.03,
  ball([0, 1.695, -0.1], [0.104, 0.1, 0.125]),
  // Cheekbones, muzzle, the pads his tusks grow through, and his heavy jaw.
  pair(ball([0.07, 1.662, -0.155], [0.05, 0.05, 0.068])),
  bar([0, 1.664, -0.19], [0, 1.632, -0.272], 0.06, 0.047),
  pair(ball([0.052, 1.615, -0.222], [0.05, 0.036, 0.052], [0, 0, -0.25])),
  ball([0, 1.565, -0.185], [0.112, 0.05, 0.092]),
  ball([0, 1.546, -0.198], [0.094, 0.034, 0.078]),
  pair(ball([0.084, 1.6, -0.125], [0.05, 0.078, 0.072])),
  pair(ball([0.066, 1.725, -0.135], [0.04, 0.045, 0.075])),
  lowered(NECK));
const head = press(0.004,
  blend(0.005,
    blend(0.012,
      press(0.012,
        blend(0.018, face,
          // Low brows that come down to the bridge of his snout.
          pair(path([[0.014, 1.71, -0.234, 0.016], [0.045, 1.7255, -0.23, 0.019], [0.078, 1.7375, -0.194, 0.018]]), 0.024),
          bar([0, 1.712, -0.222], [0, 1.668, -0.276], 0.026, 0.024)),
        pair(ball([0.055, 1.7, -0.247], [0.03, 0.013, 0.026], [0, 0.15, 0.2]))),
      lowerLip, upperLip),
    disc,
    // His lids, and the bags under his eyes.
    pair(path([[0.032, 1.6935, -0.2255, 0.0045], [0.054, 1.688, -0.2245, 0.0055], [0.077, 1.696, -0.206, 0.0045]])),
    pair(path([[0.036, 1.68, -0.232, 0.0035], [0.06, 1.676, -0.226, 0.005], [0.085, 1.686, -0.203, 0.0035]]))),
  nostril, crease(0),
  // Wrinkles over the snout, between his brows and across his forehead.
  ...[1.69, 1.677].map((y, i) => pair(path([[0, y, -0.285 + (y - 1.676) * 1.2, 0.0028], [0.024, y - 0.004 + i * 0.001, -0.277 + (y - 1.676) * 1.2, 0.0016]]))),
  pair(path([[0.012, 1.748, -0.232, 0.0028], [0.009, 1.724, -0.2525, 0.0036]])),
  // From the wings of his snout down around the corners of his mouth.
  pair(path([[0.058, 1.65, -0.268, 0.0022], [0.092, 1.627, -0.247, 0.0032], [0.12, 1.59, -0.203, 0.0026]])),
  pair(path([[0, 1.757, -0.2215, 0.0024], [0.04, 1.763, -0.2125, 0.0026], [0.08, 1.77, -0.18, 0.0016]])),
  pair(path([[0, 1.772, -0.211, 0.002], [0.04, 1.776, -0.201, 0.0022], [0.07, 1.779, -0.177, 0.0014]])),
);

/** How much beard grows at a point: from in front of his ears along the jaw to the chin, and under it. */
export function beard({ x, y, z }) {
  const a = Math.abs(x), h = y - LIFT;
  // It starts further forward the lower it grows, so the cheeks and mouth stay bare.
  const front = line([[1.5, -0.285], [1.525, -0.25], [1.545, -0.215], [1.588, -0.17], [1.641, -0.13], [1.69, -0.1]])(h), back = lerp(-0.075, -0.035, smoothstep(h, 1.53, 1.6));
  const jaw = smoothstep(a, 0.05, 0.07) * smoothstep(1.715 - h, 0, 0.03) * smoothstep(z, front - 0.012, front + 0.016) * (1 - smoothstep(z, back - 0.015, back + 0.015)) * smoothstep(h, 1.455, 1.48);
  const chin = smoothstep(1.532 - h, 0, 0.012) * (1 - smoothstep(z, -0.13, -0.09)) * smoothstep(h, 1.455, 1.48);
  return clamp(Math.max(jaw, chin), 0, 1);
}

export const headOnly = (m, only) => { for (const v of m.verts) v.w = only; return m; };

/** An old scar from the corner of his mouth over the bridge of his snout, with stitches across it: points on the skin. */
const SCAR = [[0.106, 1.59], [0.096, 1.608], [0.084, 1.627], [0.071, 1.645], [0.058, 1.662], [0.045, 1.677], [0.032, 1.69], [0.018, 1.699], [0.004, 1.703], [-0.01, 1.702], [-0.024, 1.695], [-0.037, 1.683], [-0.048, 1.667], [-0.056, 1.65]].map(([x, y]) => {
  let z = -0.42;
  while (head(x, y, z) > 0) z += 0.0005;
  return [x, y, z];
});
const scar = path(SCAR.map((p) => [...p, 0.0014]));
/** How far along the scar a point is, in metres. */
const alongScar = (p) => { let best = Infinity, far = 0, at = 0; SCAR.slice(1).forEach((b, i) => { const a = V(...SCAR[i]), way = V(...b).sub(a), long = way.length(), t = clamp(p.clone().sub(a).dot(way) / long ** 2, 0, 1), d = a.addScaledVector(way, t).distanceTo(p); if (d < best) best = d, at = far + t * long; far += long; }); return at; };
/** Wrinkles that are only painted: across his forehead, round his eyes and over his cheeks, as seen from the front. */
const LINES = [
  [[0, 1.764], [0.034, 1.77], [0.07, 1.776]], [[0, 1.778], [0.03, 1.784], [0.058, 1.788]], [[0.006, 1.732], [0.008, 1.75], [0.016, 1.766]], [[0.022, 1.738], [0.05, 1.752], [0.08, 1.762], [0.1, 1.758]],
  [[0.036, 1.681], [0.056, 1.674], [0.078, 1.679], [0.092, 1.692]], [[0.046, 1.669], [0.066, 1.664], [0.088, 1.67]], [[0.084, 1.703], [0.1, 1.708], [0.112, 1.718]], [[0.084, 1.697], [0.1, 1.697], [0.114, 1.7]],
  [[0.064, 1.652], [0.08, 1.638], [0.096, 1.618], [0.11, 1.594]], [[0.03, 1.665], [0.046, 1.654], [0.058, 1.64]],
].map(along);
const wrinkle = ({ x, y, z }) => (z > -0.12 ? 1 : Math.min(...LINES.map((d) => d(Math.abs(x), y - LIFT))));
/** Where his face needs smaller triangles still. */
export const scarred = (p) => scar(p.x, p.y - LIFT, p.z) < 0.007 || wrinkle(p) < 0.004;

/** His head with its neck. `only` and `between` give bone weights by name. */
export function sculptHead({ only, between }) {
  const full = lifted(head), shape = (x, y, z) => full(x, y, z);
  // His face in small steps, and the rest of his head in larger ones.
  const m = refine(clip(clay(shape, [-0.3, 1.4, -0.375], [0.3, 1.86, 0.23], 0.0054), (p) => p.y - 1.425), scarred);
  for (const v of m.verts) {
    v.n = gradient(shape, v.p).normalize();
    const y = v.p.y - LIFT;
    v.w = y > 1.56 ? only('head') : between('spine_03', y > 1.5 ? 'head' : 'neck_01', smoothstep(y, 1.4, y > 1.5 ? 1.52 : 1.5));
  }
  const inNostril = pair(ball([0.0245, 1.632, -0.33], [0.0128, 0.0238, 0.032], [-0.28, 0, 0.29])), inMouth = crease(0.003), socket = pair(ball([0.055, 1.706, -0.23], [0.034, 0.02, 0.02]));
  const brow = pair(path([[0.02, 1.722, -0.25, 0.004], [0.05, 1.738, -0.243, 0.005], [0.086, 1.752, -0.198, 0.004]]));
  const hollow = hollows(m, 2);
  return paint(m, (p, v, i) => {
    const near = (s, far) => 1 - smoothstep(s(p.x, p.y - LIFT, p.z), 0, far);
    let c = shade(SKIN, DEEP, 0.35 * noise(p, 30) + 0.25 * noise(p, 90) + clamp(hollow[i] * 1000, 0, 0.9));
    c = mix(c, LIGHT, clamp(-hollow[i] * 500, 0, 0.4));
    c = mix(c, PINK, 0.85 * Math.max(near(disc, 0.006), 0.8 * near(lowerLip, 0.005), 0.6 * near(upperLip, 0.004)));
    c = mix(c, hex(0x231110), Math.max(near(inNostril, 0.003), near(inMouth, 0.003)));
    c = mix(c, DEEP, 0.75 * near(socket, 0.012));
    c = mix(c, DEEP, 0.6 * (1 - smoothstep(wrinkle(p), 0, 0.0055)));
    c = mix(c, MANE, 0.7 * near(brow, 0.008));
    // Stubble under the beard.
    c = mix(c, MANE, 0.85 * beard(p));
    const long = alongScar(V(p.x, p.y - LIFT, p.z)), stitch = (long % 0.0125) < 0.0042 ? 1 : 0;
    c = mix(c, DEEP, 0.6 * near(scar, 0.008));
    return mix(c, hex(0xb9745a), Math.max(near(scar, 0.0028), 0.85 * stitch * near(scar, 0.0075)));
  });
}

// ---- Beard and mane ----
const HAIR = hex(0x15100e), TIP = hex(0x3c2e26);
/** The bulk of his mane, from his brow over his head and down between his shoulders: height, z, half width and thickness. */
const RIDGE = [[1.787, -0.15, 0.06, 0.012], [1.805, -0.1, 0.076, 0.018], [1.81, -0.04, 0.086, 0.026], [1.8, 0.025, 0.09, 0.034], [1.755, 0.09, 0.094, 0.042], [1.69, 0.136, 0.098, 0.046], [1.61, 0.166, 0.094, 0.044], [1.53, 0.19, 0.076, 0.036], [1.46, 0.206, 0.05, 0.026], [1.41, 0.212, 0.026, 0.016]];
/** Where his hair begins: how far back at each height, from behind his ears down the sides of his neck. */
const hairline = line([[1.6, 0.17], [1.64, 0.145], [1.698, 0.088], [1.745, 0.012], [1.775, -0.04], [1.795, -0.12], [1.81, -0.2]]);
const skull = (x, y, z) => Math.min(NECK(x, y, z), lifted(head)(x, y, z));
/** Hair that lies close to his head and neck, thinner towards its edge. It hides the scalp under the locks. */
const cap = (x, y, z) => { const behind = z - hairline(y - 0.012 * (x / 0.085) ** 2); return Math.max(skull(x, y, z) - lerp(-0.006, 0.013, smoothstep(behind, 0, 0.05)), 1.6 - y); };
const bulk = blend(0.03, cap, ...RIDGE.flatMap((from, i) => {
  if (i + 1 === RIDGE.length) return [ball([0, from[0], from[1]], [from[2], from[3] * 1.2, from[3]])];
  const to = RIDGE[i + 1], turn = Math.atan2(to[1] - from[1], from[0] - to[0]);
  return [0, 0.5].map((t) => {
    const [y, z, wide, thick] = from.map((v, k) => lerp(v, to[k], t));
    return ball([0, y, z], [wide, Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.75, thick], [-turn, 0, 0]);
  });
}));
/** The bulk of the beard along his jaw. */
const jaws = lifted(blend(0.02, pair(path([[0.103, 1.7, -0.07, 0.012], [0.118, 1.655, -0.078, 0.02], [0.121, 1.605, -0.09, 0.024], [0.112, 1.56, -0.118, 0.026], [0.08, 1.527, -0.165, 0.024], [0, 1.512, -0.212, 0.022]], 0.015), 0.02)));

export function growHair({ only, between }, back, simplify) {
  const fur = [];
  const hold = (p) => (p.y > 1.64 ? only('head') : between('spine_03', 'head', smoothstep(p.y, 1.5, 1.64)));
  const BOX = [[-0.18, 1.36, -0.22], [0.18, 1.9, 0.27]];
  const mass = simplify(clip(clay(bulk, ...BOX, 0.012), (p) => skull(p.x, p.y, p.z) + 0.004), 0.002);
  for (const v of mass.verts) v.w = hold(v.p);
  fur.push(paint(mass, (p) => shade(HAIR, TIP, 0.4 * noise(V(p.x, p.y * 0.3, p.z * 0.3), 60))));
  const shell = clay(bulk, ...BOX, 0.013);
  for (const v of shell.verts) v.w = hold(v.p);
  const outside = ({ x, y, z }) => (skull(x, y, z) > -0.002 && y > 1.4 ? 1 : 0);
  // Over his neck long locks lie over each other like feathers, down to a point between his shoulders. At its sides they lie flat.
  fur.push(tufts(scatter(shell, 400, (p) => (p.z > -0.03 && p.y < 1.83 ? outside(p) : 0), 0.0145).filter(({ n }) => n.z > -0.8).map((v) => {
    const top = smoothstep(v.p.y, 1.72, 1.83), side = smoothstep(Math.abs(v.p.x), 0.05, 0.11);
    return { ...v, size: lerp(1, 0.75, top) * lerp(1, 0.6, side), way: v.n.clone().multiplyScalar(lerp(0.36, 0.5, top) * lerp(1, 0.9, side)).add(V(-v.p.x * lerp(2.5, 3, top), lerp(-0.85, -0.1, top), lerp(0.42, 0.8, top))) };
  }), { length: 0.118, width: 0.0175, root: HAIR, tip: TIP, bend: 0.2, rings: [[0, 0.85], [0.42, 1]] }));
  // On his head finer spikes stand up, short at the sides and long along the middle, where they come to a peak.
  fur.push(tufts(scatter(shell, 300, (p) => (p.z < 0.02 && p.y > 1.785 ? outside(p) : 0), 0.0072).filter(({ n }) => n.y > -0.3).map((v) => {
    const back = smoothstep(v.p.z, -0.17, -0.06), middle = bump(v.p.x, 0.036);
    return { ...v, size: lerp(0.62, 1, back) * lerp(0.52, 1.34, middle), way: v.n.clone().multiplyScalar(lerp(1, 0.55, middle)).add(V(-v.p.x * lerp(2, 7, middle), lerp(0.75, 0.55, back), lerp(0.18, 0.75, back))) };
  }), { length: 0.075, width: 0.0092, root: HAIR, tip: TIP, bend: 0.12, rings: [[0, 1], [0.5, 0.72]] }));

  // Where his forehead ends they stand close together, so no edge shows.
  fur.push(tufts(scatter(shell, 120, (p) => (p.z < -0.085 && p.y > 1.765 ? outside(p) : 0), 0.0066).filter(({ n }) => n.z < 0.2).map((v) => ({ ...v, size: lerp(0.8, 1.15, bump(v.p.x, 0.05)) * lerp(0.75, 1, smoothstep(v.p.z, -0.17, -0.12)), way: v.n.clone().multiplyScalar(0.42).add(V(-v.p.x * 1.5, 0.85, 0.12)) })), { length: 0.042, width: 0.0078, root: HAIR, tip: TIP, bend: 0.1, fine: true }));

  const whiskers = simplify(clay(jaws, [-0.16, 1.5, -0.25], [0.16, 1.77, -0.02], 0.012), 0.002);
  for (const v of whiskers.verts) v.w = only('head');
  fur.push(paint(whiskers, (p) => shade(HAIR, TIP, 0.5 * noise(V(p.x, p.y * 0.4, p.z), 90))));
  const chops = clay(jaws, [-0.16, 1.5, -0.25], [0.16, 1.77, -0.02], 0.01);
  for (const v of chops.verts) v.w = only('head');
  const seen = ({ x, y, z }) => (lifted(head)(x, y, z) > 0.002 ? 1 : 0);
  fur.push(tufts(scatter(chops, 560, seen, 0.0068).map((v) => {
    const chin = 1 - smoothstep(Math.abs(v.p.x), 0.03, 0.1);
    return { ...v, size: 0.8 + 0.3 * chin, way: v.n.clone().multiplyScalar(0.7).add(V(0, lerp(-0.45, -0.75, chin), lerp(0.42, 0.05, chin))) };
  }), { length: 0.031, width: 0.0062, root: HAIR, tip: TIP, fine: true }));
  // Short hair in front of the beard, on his cheeks, which gets thinner towards his mouth.
  const cheeks = clay(lifted(head), [-0.16, 1.5, -0.3], [0.16, 1.76, -0.04], 0.012);
  for (const v of cheeks.verts) v.w = only('head');
  fur.push(tufts(scatter(cheeks, 420, (p) => beard(p) * (jaws(p.x, p.y, p.z) > -0.003 ? 1 : 0), 0.0066).map((v) => ({ ...v, size: lerp(0.6, 1, beard(V(v.p.x, v.p.y, v.p.z - 0.03))), way: v.n.clone().multiplyScalar(0.55).add(V(0, -0.55, 0.42)) })), { length: 0.039, width: 0.005, root: HAIR, tip: TIP, fine: true }));
  // His brows, thick and low.
  const brows = lifted(pair(path([[0.02, 1.716, -0.244, 0.008], [0.048, 1.7315, -0.242, 0.0095], [0.082, 1.7445, -0.201, 0.0085]])));
  const ridge = clay(brows, [-0.12, 1.73, -0.28], [0.12, 1.82, -0.16], 0.006);
  for (const v of ridge.verts) v.w = only('head');
  fur.push(tufts(scatter(ridge, 110, ({ x, y, z }) => (Math.abs(x) > 0.018 && lifted(head)(x, y, z) > -0.003 ? 1 : 0), 0.0045).map((v) => ({ ...v, way: v.n.clone().multiplyScalar(0.12).add(V(Math.sign(v.p.x) * 0.9, 0.4, 0.3)) })), { length: 0.016, width: 0.0036, root: MANE, tip: hex(0x4a352b), fine: true }));
  return fur;
}

// ---- Ears, eyes, tusks and the earring ----
export function faceParts(only) {
  const on = (m) => { for (const v of m.verts) v.p.y += LIFT, v.w = only('head'); return m; };
  const ears = [1, -1].map((side) => on(ear({ base: V(0.092, 1.738, -0.095), tip: V(0.198, 1.818, -0.03), front: V(0.5, -0.28, -0.82), width: 0.05, cup: 0.7, taper: 0.75, side, outside: SKIN, inside: hex(0x5b372a), edge: DEEP })));
  const eyes = [1, -1].map((side) => on(eye(V(side * 0.054, 1.7005, -0.21), 0.0175, V(side * 0.06, -0.02, -1), hex(0x6e3410), hex(0xc8741f), hex(0x6a5042), 0.5)));
  const ivory = [], root = hex(0x8a6238);
  // The long one is on his left. The one on his right broke off long ago.
  ivory.push(on(tusk([[-0.081, 1.562, -0.262], [-0.096, 1.589, -0.302], [-0.103, 1.622, -0.342], [-0.097, 1.654, -0.37], [-0.084, 1.682, -0.386]], [0.018, 0.0205, 0.0175, 0.0105, 0.0008], IVORY, root)));
  ivory.push(on(tusk([[0.084, 1.562, -0.252], [0.099, 1.586, -0.28], [0.107, 1.611, -0.295], [0.109, 1.626, -0.3]], [0.0165, 0.0195, 0.0185, 0.0145], IVORY, hex(0x7c5a35), true)));
  for (const s of [1, -1]) ivory.push(on(tusk([[s * 0.06, 1.564, -0.284], [s * 0.065, 1.586, -0.3], [s * 0.064, 1.608, -0.306]], [0.0105, 0.0095, 0.0008], IVORY, root)));
  // A heavy hoop through the lower edge of his left ear.
  const hoop = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, n = V(Math.cos(a) * 0.62, Math.sin(a), Math.cos(a) * 0.78); return { p: V(-0.126, 1.7, -0.088).addScaledVector(n, 0.0225), n }; });
  return { ears, eyes, ivory, earring: on(goldRing(hoop, 0.0115, 0.0062)) };
}

// ---- Collar ----
/**
 * Half of the collar: a slab of cut stone from his neck out over the shoulder to a point, with one tip on his chest and one on
 * his back. Corners are [x, y, z] on his right. Its cut edges are lighter, as on worn stone.
 */
export const COLLAR = {
  inner: [[0.142, 1.506, -0.172], [0.16, 1.632, -0.06], [0.17, 1.682, -0.003], [0.165, 1.688, 0.088], [0.11, 1.62, 0.17], [0.068, 1.516, 0.226]],
  ridge: [[0.2, 1.568, -0.112], [0.288, 1.612, -0.012], [0.29, 1.608, 0.1], [0.172, 1.592, 0.178]],
  outer: [[0.122, 1.406, -0.262], [0.2, 1.452, -0.224], [0.238, 1.492, -0.178], [0.365, 1.533, -0.08], [0.47, 1.548, 0.06], [0.345, 1.53, 0.17], [0.19, 1.498, 0.228], [0.125, 1.443, 0.246]],
};

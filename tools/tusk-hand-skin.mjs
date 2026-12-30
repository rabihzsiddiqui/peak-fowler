// Everything on Tusk's first-person hand that is too fine to build: folds over the knuckles, the net of small wrinkles,
// lines in the palm, veins, streaks along the claws, and their colours. Lengths in here are in millimetres.
import * as THREE from 'three';
import { FLAT, seenFrom } from './sculpt-tusk-hand.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const bell = (d, w) => Math.exp(-((d / w) ** 2));
export const hash = (x, y = 0, z = 0) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth blotches from 0 to 1, one to each unit of length. */
export function noise(x, y = 0, z = 0) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t) => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), w = e(z - k);
  const row = (b, c) => { const p = hash(i, j + b, k + c); return p + (hash(i + 1, j + b, k + c) - p) * u; };
  const a = row(0, 0), b = row(0, 1), p = a + (row(1, 0) - a) * v, q = b + (row(1, 1) - b) * v;
  return p + (q - p) * w;
}
export const clouds = (x, y, z) => noise(x, y, z) * 0.57 + noise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.15;
/** Distance to the nearest edge between scattered cells, which looks like the plates of skin under a glass. */
export function cells(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let a = 9, b = 9;
  for (let p = i - 1; p < i + 2; p++) for (let q = j - 1; q < j + 2; q++) for (let r = k - 1; r < k + 2; r++) {
    const d = (p + hash(p, q, r) - x) ** 2 + (q + hash(q, r, p) - y) ** 2 + (r + hash(r, p, q) - z) ** 2;
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return Math.sqrt(b) - Math.sqrt(a);
}
/** Fine furrows across `c`, about one to each unit, that wander, fade and break off along their length. */
export function furrows(c, along, seed) {
  const i = Math.floor(c);
  let most = 0;
  for (let k = i - 1; k <= i + 1; k++) {
    const r = hash(k, seed, 1.7), at = k + 0.5 + (r - 0.5) * 0.7 + (noise(along * 0.12, k * 3.1, seed) - 0.5) * 0.5;
    const live = smoothstep(noise(along * 0.2 + r * 91, k * 7.7, seed), 0.28, 0.6) * (0.5 + 0.5 * hash(k, seed, 3.3));
    most = Math.max(most, live * bell(c - at, 0.13 + 0.09 * hash(k, seed, 9.1)));
  }
  return most;
}
/** Distance to a smooth line through [x, z] points, below zero on one side of it, and how far along it from 0 to 1. */
function curve(points) {
  const at = new THREE.CatmullRomCurve3(points.map(([x, z]) => V(x, 0, z))).getPoints(48);
  return (x, z) => {
    let best = Infinity, t = 0, side = 1;
    for (let i = 0; i < 48; i++) {
      const a = at[i], b = at[i + 1], dx = b.x - a.x, dz = b.z - a.z, k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1), d = (x - a.x - dx * k) ** 2 + (z - a.z - dz * k) ** 2;
      if (d < best) { best = d; t = (i + k) / 48; side = Math.sign(dx * (z - a.z) - dz * (x - a.x)); }
    }
    return [Math.sqrt(best) * side, t];
  };
}
const ends = (t, a = 0.12) => smoothstep(t, 0, a) * (1 - smoothstep(t, 1 - a, 1));

// ---- Lines of the hand, seen from above as [x, z] ----
/** The creases of the palm, each with how deep and how wide it is: round the ball of the thumb, across the middle, under the fingers, and smaller ones. */
const PALM_LINES = [
  [curve([[-45, -95], [-27, -90], [-10, -76], [-1, -56], [-3, -35], [-10, -19]]), 1, 1.25],
  [curve([[-45, -97], [-22, -93], [4, -81], [25, -65], [38, -50]]), 0.7, 0.95],
  [curve([[53, -80], [37, -89], [16, -97], [-4, -104], [-16, -117]]), 0.8, 1.05],
  [curve([[4, -28], [1, -50], [-3, -74]]), 0.22, 0.9], [curve([[-38, -58], [-22, -52], [-7, -45]]), 0.25, 0.8],
  [curve([[44, -36], [28, -43], [13, -55]]), 0.3, 0.9], [curve([[46, -52], [30, -59], [17, -69]]), 0.22, 0.8], [curve([[36, -22], [22, -28], [11, -36]]), 0.25, 0.8],
  [curve([[-33, -111], [-16, -108], [0, -111]]), 0.3, 0.7], [curve([[8, -109], [24, -104], [39, -96]]), 0.3, 0.7],
];
const VEINS = [
  curve([[25, -8], [24, -32], [16, -52], [10, -72], [7, -94]]), curve([[16, -52], [27, -68], [30, -88]]),
  curve([[-18, -6], [-23, -32], [-21, -58], [-16, -90]]), curve([[-23, -36], [-8, -54], [6, -66]]),
];

/**
 * The folds over the back of a joint, as on the sheet: a pair that bows round a smooth cushion like lids round an eye, and
 * shorter ones before and behind it. Where each lies, how much it bows, half its length and how deep it is.
 */
const FOLDS = [[-0.25, 0.85, 1.15, 1], [0.27, 0.85, 1.15, 1], [-0.52, 0.45, 0.8, 0.6], [0.58, 0.4, 0.75, 0.5], [-0.78, 0.3, 0.55, 0.32], [0.86, 0.3, 0.5, 0.25], [0.03, 0, 0.36, 0.3]];

/** Colours as light, from the sheet: brown hide that is redder on the knuckles and paler in the palm. */
const tone = (n) => new THREE.Color(n).toArray();
export const TONES = { hide: tone(0x725036), deep: tone(0x362016), warm: tone(0x9e654b), light: tone(0xbd8b6c), palm: tone(0xad7958), palmDeep: tone(0x683d2a), hair: tone(0x231913), horn: tone(0x3a3024), hornLight: tone(0x7d6a4c), hornTip: tone(0x1a140f), hornRaw: tone(0x8f7a5a), grime: tone(0x1c130c), mud: tone(0x4f3b29) };
export const mix = (a, b, t) => { const k = t < 0 ? 0 : t > 1 ? 1 : t; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };

/** Reads the skin of a hand in the pose it was sculpted in. */
export function skinOf({ bones, thick, lines }) {
  const at = V(), read = (bone) => { const seen = seenFrom(bone); return (p, out) => { seen(p, at); out[0] = at.x * 1000; out[1] = at.y * 1000; out[2] = at.z * 1000; return out; }; };
  const palmQ = new THREE.Quaternion(), knuckles = bones.map(([{ p }]) => [p.x * 1000, p.z * 1000]);
  const digits = bones.map((parts, d) => {
    // Half way between the parts that meet in a joint.
    const joints = parts.map(({ p, q }, j) => read({ p, q: (j ? parts[j - 1].q : d ? palmQ : q).clone().slerp(q, 0.5) }));
    return { r: thick[d] * 1000, long: parts.map(({ long }) => long * 1000), parts: parts.map(read), joints, ups: parts.map(({ q }) => V(0, 1, 0).applyQuaternion(q)), clawRoot: lines[d].map((c) => c.map((x) => x * 1000)) };
  });
  const a = [0, 0, 0], b = [0, 0, 0];

  /**
   * The height of the skin above the sculpt at a place `p`, with what it is made of. `n` is the way the sculpt faces, and
   * `held` how much each digit has of this place.
   */
  return function skin(p, n, held, full = true) {
    const x = p.x * 1000, y = p.y * 1000, z = p.z * 1000;
    let d = 0;
    for (let i = 1; i < 5; i++) if (held[i] > held[d]) d = i;
    const on = smoothstep(held[d], 0.25, 0.75), { r, long, parts, joints, ups, clawRoot } = digits[d];
    let h = 0, crease = 0, red = 0, pale = 0, shine = 0, dark = 0, soil = 0;
    const cut = (deep, how) => { h -= deep * how; crease = Math.max(crease, how * Math.min(1, deep * 2.2)); };

    // ---- The back of the hand and the palm ----
    const back = smoothstep(n.y, -0.05, 0.45), under = 1 - smoothstep(n.y, -0.5, 0.05), off = 1 - on;
    // The paler hide of the palm ends in a ragged edge.
    const ragged = (clouds(x * 0.2, y * 0.2, z * 0.2) - 0.5) * 0.5 + (noise(x * 0.8, y * 0.8, z * 0.8) - 0.5) * 0.2;
    const wx = x + (noise(x * 0.09, z * 0.09, 3) - 0.5) * 7, wz = z + (noise(x * 0.09, z * 0.09, 8) - 0.5) * 7;
    if (off > 0.01 && back > 0.01) {
      // Loose hide wrinkles in long furrows that cross each other.
      const k = off * back, fine = Math.max(furrows((wz * 0.86 + wx * 0.5) / 2.1, wx, 11), 0.85 * furrows((wz * 0.8 - wx * 0.62) / 2.3, wx, 23), 0.5 * furrows((wx + wz * 0.12) / 3.1, wz, 37));
      cut(0.13, fine * k);
    }
    if (back > 0.01) {
      // Skin bunches up over the knuckles in rings.
      for (let i = 1; i < 5; i++) {
        const [kx, kz] = knuckles[i], dx = x - kx, dz = z - kz - 1, near = bell(Math.hypot(dx, dz * 0.9), 13);
        if (near < 0.03) continue;
        red += near * back * 0.75; shine += near * back * 0.5;
        const ring = dz + Math.sign(dz) * dx * dx * 0.022 + (noise(x * 0.3, z * 0.3, i) - 0.5) * 2.4;
        cut(0.3, 0.75 * furrows(ring / 2.5, dx, 50 + i) * near * back);
      }
      if (off > 0.01) for (const vein of VEINS) { const [far, t] = vein(wx, wz); if (Math.abs(far) < 6) h += 0.34 * bell(far, 1.7) * ends(t, 0.2) * back * off; }
      // Folds across the wrist, where the hand bends back.
      if (z > -34) for (const [at, deep] of [[-23, 0.12], [-14, 0.24], [-6, 0.22]]) { const far = z - at + Math.abs(x) * 0.09 - (noise(x * 0.07, at, 2) - 0.5) * 9, live = back * smoothstep(noise(x * 0.09, at, 5), 0.2, 0.6); cut(deep, bell(far, 0.7) * live); h -= 0.35 * deep * bell(far, 2.6) * live; }
    }
    if (off > 0.01 && under > 0.01) {
      const k = under * off;
      for (const [line, deep, wide] of PALM_LINES) {
        const [far, t] = line(x, z);
        if (Math.abs(far) > 6) continue;
        const wander = far + (noise(x * 0.35, z * 0.35, 4) - 0.5) * 1.1, how = ends(t) * k;
        cut(0.5 * deep, bell(wander, 0.5 * wide) * how * (0.55 + 0.45 * noise(x * 0.22, z * 0.22, 14)));
        h -= 0.8 * deep * bell(wander, 2.7 * wide) * how;
      }
      cut(0.12, k * Math.max(furrows((wx * 0.75 + wz * 0.66) / 2.4, wz, 61), 0.8 * furrows((wx * 0.6 - wz * 0.8) / 2.9, wx, 67)));
      red += k * 0.12 * noise(x * 0.12, z * 0.12, 6);
      for (const [at, deep] of [[-9, 0.2], [-3, 0.42], [6, 0.35]]) { const far = z - at + x * x * 0.006 - (noise(x * 0.06, at, 1) - 0.5) * 6, live = k * (0.35 + 0.65 * smoothstep(noise(x * 0.08, at, 7), 0.25, 0.6)); cut(deep, bell(far, 0.6) * live); h -= 0.8 * deep * bell(far, 2.6) * live; }
    }

    // All round the thumb and its ball the hide is nearly as pale as in the palm.
    const thumb = Math.max(d ? 0 : on, bell(Math.hypot(x + 46, (y + 16) * 1.1, z + 46), 26));
    pale += off * 0.9 * (1 - smoothstep(n.y + ragged - 0.45 * thumb, -0.5, 0.25));

    // ---- Digits ----
    if (on > 0.01) {
      // The part of the digit that is nearest.
      let s = 0;
      for (let j = 1; j < 3; j++) if (parts[j](p, a)[2] < 0) s = j;
      parts[s](p, a);
      const [ax, ay, az] = a, round = Math.atan2(ax, ay), width = Math.hypot(ax, ay), along = -az + (s ? long[0] : 0) + (s > 1 ? long[1] : 0), over = round * r, up = clamp(n.dot(ups[s]), -1, 1);
      const top = smoothstep(up, -0.1, 0.55), below = 1 - smoothstep(up, -0.55, 0.1);
      const wob = (noise(along * 0.16, over * 0.16, d * 9) - 0.5) * 3;
      // A net of furrows, mostly across the digit.
      const net = Math.max(furrows((along * 0.92 + over * 0.36 + wob) / 1.75, over, 71 + d), 0.85 * furrows((along * 0.92 - over * 0.36 + wob) / 1.95, over, 81 + d), 0.45 * furrows((over + along * 0.1) / 2.9, along, 91 + d));
      cut(0.15, net * on * (0.45 + 0.55 * top) * (1 - 0.7 * below));
      for (let j = 1; j < 3; j++) {
        const [cx, , cz] = joints[j](p, b), e = -cz, near = bell(e, r * 0.62);
        if (Math.abs(e) > r * 1.5) continue;
        // The middle joint of a finger and the last one of the thumb bend the most, so they have the deepest folds.
        const across = cx / r, size = d ? [1, 0.7][j - 1] : [0.45, 1][j - 1], wander = (noise(cx * 0.3, e * 0.12, j * 5 + d) - 0.5) * 1.5;
        red += near * top * on * 0.55 * size; shine += near * top * on * 0.45;
        FOLDS.forEach(([at, bow, half, deep], k) => {
          const seed = d * 17 + j * 7 + k, off2 = e - at * r * lerp(0.62, 1, size) * (0.85 + 0.3 * hash(seed, 3)) * (1 - bow * across * across) - wander * 0.45, t = Math.abs(across - (hash(seed, 1) - 0.5) * 0.5 * (1 - bow)) / half;
          const live = (1 - smoothstep(t, 0.5, 1)) * top * on * (0.7 + 0.3 * noise(cx * 0.35, at * 9, d));
          cut(0.56 * deep * size, bell(off2, 0.42 + 0.14 * hash(at, d, j)) * live);
          h += (0.18 * bell(Math.abs(off2) - 1.35, 0.8) - 0.3 * bell(off2, 1.25)) * deep * size * live;
        });
        // The smooth cushion between the two deepest.
        h += 0.3 * size * bell(e / (0.24 * r), 1) * bell(across, 0.62) * top * on;
        // Creases round the front, where the digit closes.
        for (const [at, deep] of j === 1 ? [[-0.12, 0.95], [0.16, 0.8]] : [[0, 0.95], [0.24, 0.35]]) { const far = e - at * r - wander * 0.7 - across * across * 0.8 * Math.sign(at || 1), live = (1 - smoothstep(up, -0.5, 0.45)) * on * (0.35 + 0.65 * smoothstep(noise(cx * 0.22, at * 7, d * 3 + j), 0.22, 0.62)); cut(0.62 * deep, bell(far, 0.5) * live); h -= 0.3 * deep * bell(far, 2.1) * live; }
      }
      if (d) for (const [at, deep] of [[0.5, 0.95], [0.6, 0.6]]) { parts[0](p, b); const far = -b[2] - at * long[0] - (noise(b[0] * 0.16, at, d) - 0.5) * 3.4, live = (1 - smoothstep(up, -0.6, 0.2)) * on * (0.4 + 0.6 * smoothstep(noise(b[0] * 0.2, at * 9, d), 0.2, 0.6)); cut(0.85 * deep, bell(far, 0.55) * live); h -= 0.4 * deep * bell(far, 2.3) * live; }
      pale += on * 0.85 * (d ? 1 - smoothstep(up + ragged, -0.6, 0.2) : 1 - smoothstep(up + ragged, -0.4, 1.3));
      if (s === 2) {
        const [, , tipLong] = long, tip = smoothstep(-az, tipLong * 0.25, tipLong * 0.9);
        pale += 0.25 * tip * below; red += 0.3 * tip;
        // Skin gathers round the root of the claw.
        let far = 99;
        for (let i = 0; i < 4; i++) { const [, qy, qz, w] = clawRoot[i]; far = Math.min(far, Math.hypot(ax, (ay - qy) / FLAT, az - qz) - w); }
        h += 0.6 * bell(far - 1.7, 1.1) * on;
        cut(0.35, bell(far - 3.3, 0.42) * smoothstep(-az, tipLong * 0.1, tipLong * 0.35) * on * top);
        dark += bell(far, 1.1) * 0.8 * on;
        // Dirt has worked its way into the fold round it.
        soil = Math.max(soil, (1 - smoothstep(far, 0.4, 2.2 + 3.4 * clouds(x * 0.5, y * 0.5, z * 0.5))) * on);
        red += bell(far - 1.4, 1.2) * 0.35 * on;
      }
    }

    // ---- All over ----
    const plate = 1 - smoothstep(cells(x * 0.95, y * 0.95, z * 1.15), 0.02, 0.3), little = 1 - 0.5 * Math.max(pale, 0);
    h -= 0.022 * plate * little;
    // Lumps under the skin, and its pores.
    h += 0.5 * (clouds(x * 0.17, y * 0.17, z * 0.17) - 0.5) + 0.012 * (noise(x * 2.3, y * 2.3, z * 2.3) - 0.5);
    if (!full) return h;

    const blotch = clouds(x * 0.055, y * 0.055, z * 0.055) - 0.5, fleck = noise(x * 0.9, y * 0.9, z * 0.9) - 0.5;
    pale = clamp(pale, 0, 1); red = clamp(red, 0, 1);
    let colour = mix(TONES.hide, TONES.palm, pale * 0.85);
    colour = mix(colour, TONES.warm, red * 0.6);
    colour = mix(colour, TONES.light, clamp(shine * 0.75 + blotch * 0.55, 0, 0.75) * (1 - pale * 0.6));
    colour = mix(colour, TONES.deep, clamp(-blotch * 0.8, 0, 0.45) * (1 - pale * 0.6));
    colour = mix(colour, pale > 0.5 ? TONES.palmDeep : TONES.deep, clamp(crease * lerp(0.8, 0.5, pale) + plate * 0.1 * little, 0, 0.8));
    colour = mix(colour, TONES.deep, clamp(dark, 0, 0.85));
    colour = mix(colour, TONES.grime, soil * 0.62);
    colour = colour.map((c) => c * (1 + fleck * 0.12));
    const rough = lerp(clamp(0.6 - shine * 0.13 - pale * 0.03 + crease * 0.2 + fleck * 0.08 + blotch * 0.12, 0.35, 0.92), 1, smoothstep(dark, 0.25, 0.6));
    return { h, colour, rough, crease };
  };
}

/**
 * A claw's surface: `u` runs around it from its underside, `v` from its root to its point. It is old horn that has never
 * been cleaned: ridged along its length, grown in rings, split and chipped towards the point, with dirt in every hollow
 * and dried mud round the root and underneath.
 */
export function horn(d, u, v) {
  const round = u * Math.PI * 2, x = Math.cos(round) * 2.4, y = Math.sin(round) * 2.4, long = v * 34, below = smoothstep(Math.cos(round), 0.1, 0.85);
  const lump = clouds(x * 1.5, y * 1.5 + d * 5, long * 0.42), thin = noise(x * 9, y * 9, long * 1.6 + d);
  // Ridges and grooves along it, which wander and run into each other.
  const wander = (noise(long * 0.09, d * 3.7, x * 0.3) - 0.5) * 2.2, wide = furrows(u * 11 + wander, long * 0.8, 101 + d), narrow = furrows(u * 27 + wander * 1.8, long, 111 + d), hairline = furrows(u * 58 + wander * 3, long * 1.4, 121 + d);
  const groove = Math.max(wide, 0.6 * narrow), swell = noise(x * 1.5 + d * 9, y * 1.5, long * 0.06);
  // Each ring of growth lies a little over the next, worn away towards the point.
  const rings = long / 3.4 + (noise(x * 0.6, y * 0.6, d + 2) - 0.5) * 1.9 + (lump - 0.5) * 0.5, step = rings - Math.floor(rings), young = 1 - smoothstep(v, 0.45, 0.85), ledge = bell(step - 0.88, 0.13) * young * smoothstep(noise(x * 1.1, y * 1.1, Math.floor(rings) * 3.1 + d), 0.3, 0.6);
  // Splits that run back from the point.
  let split = 0;
  for (let k = 0; k < 4; k++) {
    const at = 0.22 + 0.17 * k + (hash(d, k, 4) - 0.5) * 0.12 + (noise(long * 0.35, k, d) - 0.5) * 0.035, start = 0.42 + 0.4 * hash(k, d, 8);
    split = Math.max(split, bell((u - at) * 40, 0.24 + 0.4 * smoothstep(v, start, 1)) * smoothstep(v, start, start + 0.12));
  }
  // Flakes have broken off and left pale, stringy hollows with sharp rims.
  const bite = noise(x * 0.95 + d * 3, y * 0.95, long * 0.19 + d * 11) + smoothstep(v, 0.35, 1) * 0.13 + (thin - 0.5) * 0.09 + (lump - 0.5) * 0.3 - groove * 0.05, chip = smoothstep(bite, 0.86, 0.92) * smoothstep(v, 0.4, 0.6), rim = bell(bite - 0.855, 0.025) * smoothstep(v, 0.4, 0.6);
  const scratch = smoothstep(noise(x * 0.9, y * 0.9, long * 0.2 + d * 6), 0.5, 0.65) * furrows((long + u * 14) / 1.7, u * 60, 141 + d);
  // The ridges stand up between the grooves. They are dry and scuffed pale, the more so towards the point.
  const streak = noise(x * 3.4 + d * 11, y * 3.4, long * 0.05), crest = smoothstep(streak * 0.6 + swell * 0.5 - groove * 0.7, 0.42, 0.72), scuffed = crest * smoothstep(v, 0.22, 0.6) * (0.45 + 0.55 * smoothstep(thin * 0.5 + lump * 0.6, 0.4, 0.62));
  // Dirt fills the grooves and the splits, sits round the root and underneath, and runs along the claw in smears. Mud has dried on top where it is thick.
  const root = 1 - smoothstep(v + (streak - 0.5) * 0.3 + (thin - 0.5) * 0.1, 0.22, 0.46), smear = smoothstep(noise(x * 1.9 + d * 5, y * 1.9, long * 0.07 + d) * 0.75 + thin * 0.25, 0.52, 0.72);
  const dirt = clamp(root * (0.3 + 0.45 * smoothstep(0.75 - streak * 0.7 + thin * 0.2, 0.3, 0.6)) + below * 0.4 + smear * 0.5 + groove * 0.85 + ledge * 0.5 + split * 0.9 - chip * 0.2, 0, 1), crust = smoothstep(root * 0.42 + below * 0.25 + wide * 0.35 + thin * 0.4 + lump * 0.5, 0.82, 1.04);
  const h = 0.3 * (swell - 0.5) + 0.12 * (streak - 0.5) - 0.5 * wide - 0.26 * narrow - 0.06 * hairline + 0.08 * (Math.min(step, (1 - step) * 5) - 0.5) * young - 0.05 * ledge - 0.5 * split - 0.4 * chip * (1 + 0.4 * (narrow - 0.3)) - 0.06 * scratch + crust * (0.14 + 0.2 * (thin - 0.4)) + 0.05 * (thin - 0.5);
  let colour = mix(TONES.horn, TONES.hornTip, clamp((0.62 - streak) * 1.2 + smoothstep(v, 0.55, 1) * 0.25, 0, 0.8));
  colour = mix(colour, TONES.hornLight, scuffed * 0.6);
  colour = mix(colour, TONES.hornRaw, clamp(chip * (0.36 - 0.3 * narrow - 0.25 * hairline) + rim * 0.2 + scratch * 0.3 + smoothstep(v, 0.93, 1) * 0.25, 0, 0.7));
  colour = mix(colour, TONES.grime, clamp(dirt * 0.9, 0, 0.92));
  colour = mix(colour, TONES.mud, crust * (0.25 + 0.4 * thin));
  return { h, colour, rough: clamp(0.64 + dirt * 0.24 + crust * 0.1 + chip * 0.14 + (thin - 0.5) * 0.12, 0.55, 0.92) };
}

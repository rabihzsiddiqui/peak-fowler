// What Tusk wears on his forearm in first person, after the HAND picture on his sheet: a stiff leather cuff that runs to a
// point over the back of his hand, a thin gold band with rivets, and straps wound over each other up the arm.
// Lengths in here are in millimetres. A place on the arm is a way round it (none at the little finger, a quarter turn at
// the back of the hand) and a distance along it, from the wrist up.
import * as THREE from 'three';
import { bell, cells, clouds, furrows, hash, mix, noise } from './tusk-hand-skin.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TURN = Math.PI * 2, tone = (n) => new THREE.Color(n).toArray();
const LEATHER = { dark: tone(0x120c08), base: tone(0x382619), worn: tone(0x6c4d32), scuff: tone(0x926a46), red: tone(0x4a2816) };
const GOLD = { base: tone(0xb47f33), light: tone(0xdcae5e), deep: tone(0x40280d) };
/** How far one way round is from another. */
const apart = (a, b) => ((((a - b) % TURN) + TURN * 1.5) % TURN) - Math.PI;

/** Where the cuff ends in front: slanting over the back of the hand, to a rounded point on the little finger's side. */
export function edge(round) {
  const d = apart(round, 0.62), far = Math.sqrt(d * d + 0.03) - 0.173;
  return lerp(-43, -5, smoothstep(far, d > 0 ? -0.5 : -0.35, d > 0 ? 2.15 : 1.45)) + 0.9 * Math.sin(round * 3 + 1);
}

/** The straps, from the lowest layer to the top one: where the middle runs, half the width, how far it slants and towards which side, and how thick it is. */
export const STRAPS = [
  { at: 45, half: 16, tilt: 9, to: 3.5, thick: 2.2 }, { at: 101, half: 21, tilt: 12, to: 3.9, thick: 2.2 }, { at: 72, half: 19, tilt: 17, to: 0.7, thick: 2.5 },
  { at: 164, half: 22, tilt: 11, to: 2.6, thick: 2.2 }, { at: 131, half: 21, tilt: 20, to: 0.4, thick: 2.5 }, { at: 196, half: 22, tilt: 18, to: 5.6, thick: 2.4 },
  { at: 230, half: 22, tilt: 12, to: 2.2, thick: 2.2 }, { at: 266, half: 24, tilt: 18, to: 5.2, thick: 2.4 }, { at: 304, half: 24, tilt: 12, to: 1.9, thick: 2.2 }, { at: 342, half: 26, tilt: 14, to: 5, thick: 2.4 },
];
const middle = (i, round) => { const { at, tilt, to } = STRAPS[i]; return at + tilt * Math.cos(round - to) + 1.5 * Math.sin(round * 2 + i * 2.1) + 0.8 * Math.sin(round * 5 + i * 4.7); };
/** The cuff goes on under the straps, as a sleeve. */
const END = 366;
/** Where the gold band runs, and half its width. */
const goldLine = (round) => 19 - 8 * Math.cos(round - 0.6), GOLD_WIDE = 4.9, RIVETS = 28;

/** How high the leather lies above the arm with the straps up to `last` on it, and what is on top there. `foot` is how near the hem of a strap ends. */
export function lie(round, z, last = STRAPS.length - 1, fine = true) {
  let h = 0, top = -1, rim = 99, seam = 0, foot = 99;
  const front = z - edge(round), side = apart(round, 2.05) * 55 + (z - 5) * 0.12;
  // The cuff is one stiff piece. Its ends overlap in a seam from front to back.
  const lap = smoothstep(side, -0.3, 0.7) * (1 - smoothstep(side, 60, 110));
  h += 1.2 + lap * 1.2 + 1.0 * bell(front - 1.9, 1.7) - 0.45 * bell(front - 4.8, 1.0) + 0.5 * bell(side - 2, 1.3) * lap - 0.25 * bell(side - 5, 0.7);
  seam = Math.max(bell(side, 0.8), 0.5 * bell(side - 5, 0.6), 0.5 * bell(front - 5, 0.7));
  rim = Math.min(front, Math.abs(side) + 0.5);
  for (let i = 0; i <= last; i++) {
    const { at, half, tilt, thick } = STRAPS[i];
    if (Math.abs(z - at) > half + tilt + 4) continue;
    const from = half - Math.abs(z - middle(i, round));
    if (from < -1) { continue; }
    // A strap is thickest at its hem, where it is folded over.
    h += smoothstep(from, -0.35, 0.55) * (thick + 0.8 * bell(from - 1.9, 1.7) - 0.4 * bell(from - 4.8, 1.0));
    if (from > 0) { top = i; rim = from; seam = 0.5 * bell(from - 5, 0.7); foot = from; } else { rim = Math.min(rim, 0.4 - from); foot = Math.min(foot, -from); }
  }
  if (!fine) return { h, top, rim, seam, foot, crease: 0, grain: 0, dents: 0 };
  const seed = top + 2, over = round * 57, along = top < 0 ? z - 0.3 * over : z - middle(top, round);
  // Long creases that follow the strap, short ones across it, cracks, and the grain of old hide.
  const w = (noise(over * 0.05, z * 0.05, seed) - 0.5) * 9, crease = Math.max(furrows((along + w) / 6.3, over, 201 + seed), 0.7 * furrows((along * 0.5 - w + over * 0.35) / 7.7, z, 211 + seed));
  const crack = 0.8 * smoothstep(noise(over * 0.06, z * 0.06, seed + 9), 0.55, 0.85) * (1 - smoothstep(cells(over * 0.17 + w * 0.12, z * 0.3 + w * 0.05, seed), 0, 0.09));
  const grain = 1 - smoothstep(cells(over * 0.55, z * 0.55, seed + 5), 0.03, 0.36), dents = clouds(over * 0.11, z * 0.11, seed) - 0.5;
  h += -0.45 * crease - 0.36 * crack - 0.05 * grain + 0.85 * dents + 0.02 * (noise(over * 1.4, z * 1.4, seed) - 0.5);
  return { h, top, rim, seam, foot, crease: Math.max(crease, crack), grain, dents };
}

/** The leather's colour and roughness. `open` is how much light reaches it. */
function hide(round, z, at, open) {
  const over = round * 57, { top, rim, seam, foot, crease, grain, dents } = at, seed = top + 2;
  const patch = clouds(over * 0.035, z * 0.035, seed * 3) - 0.5, wear = smoothstep(noise(over * 0.21, z * 0.21, seed + 31), 0.55, 0.85) * smoothstep(noise(over * 0.9, z * 0.9, seed), 0.3, 0.7);
  const scratch = furrows((over * 0.8 + z * 0.55) / 9, z, 231 + seed) * smoothstep(noise(over * 0.05, z * 0.05, 77), 0.5, 0.7);
  let colour = mix(LEATHER.base, LEATHER.red, clamp(0.3 + patch * 1.6, 0, 0.7)).map((c) => c * (0.84 + 0.3 * hash(seed, 4)));
  colour = mix(colour, LEATHER.worn, clamp(wear * 0.55 + dents * 0.8 + 0.1, 0, 0.6));
  // Hems are rubbed pale.
  const hem = bell(rim - 1.8, 1.5);
  colour = mix(colour, LEATHER.scuff, clamp(hem * (0.2 + 0.55 * noise(over * 0.3, z * 0.3, 5)) + scratch * 0.4, 0, 0.6));
  colour = mix(colour, LEATHER.dark, clamp(crease * 0.75 + grain * 0.22 + seam * 0.6 + bell(foot, 0.8) * 0.9, 0, 0.92));
  const dim = clamp(open, 0.08, 1);
  return { colour: colour.map((c, i) => c * dim ** [0.9, 1, 1.05][i]), rough: lerp(clamp(0.66 - wear * 0.18 - hem * 0.14 + crease * 0.2 - dents * 0.3 + 0.1 * (noise(over * 1.1, z * 1.1, 3) - 0.5), 0.36, 0.92), 1, 1 - smoothstep(foot, 0.8, 1.6)) };
}

/** The gold band, `v` from one edge to the other. It is drawn twice on the way round. */
function gold(round, v) {
  const k = round * 2, x = Math.cos(k) * 28, y = Math.sin(k) * 28, across = (v - 0.5) * GOLD_WIDE * 2.4, near = ((((round % (TURN / RIVETS)) + TURN) % (TURN / RIVETS)) - TURN / RIVETS / 2) * 58, far = Math.hypot(near, across);
  const dents = clouds(x * 0.3, y * 0.3, across * 0.4) - 0.5, scratch = Math.max(furrows((across + dents * 3) / 1.4, x + y, 301), 0.8 * furrows((x - y + across * 1.7) / 7, across, 307)), lip = bell(Math.abs(across) - GOLD_WIDE + 0.8, 0.5);
  const grime = clamp(bell(far - 1.5, 0.7) + bell(Math.abs(across) - GOLD_WIDE + 1.9, 0.45) * 0.6 + smoothstep(Math.abs(across), GOLD_WIDE - 0.1, GOLD_WIDE + 0.6) + smoothstep(noise(x * 0.4, y * 0.4, across * 0.5), 0.55, 0.8) * 0.5, 0, 0.9);
  const colour = mix(mix(GOLD.base, GOLD.light, clamp(0.3 + dents * 0.9 + lip * 0.5, 0, 0.8)), GOLD.deep, grime);
  return { h: 0.3 * lip - 0.25 * bell(Math.abs(across) - GOLD_WIDE + 1.9, 0.5) + 0.4 * dents - 0.07 * scratch, colour, rough: clamp(0.25 + grime * 0.4 + scratch * 0.14 + (noise(x, y, across) - 0.5) * 0.12, 0.16, 0.8) };
}

// ---- Where things are on the picture, from top to bottom: the lining, the leather, the band ----
const LINING = [0, 0.03], OUTSIDE = [0.036, 0.94], BAND = [0.95, 1], FIRST = -48, BEND = 140, first = Math.atan(FIRST / BEND), whole = Math.atan(END / BEND) - first;
/** The leather is drawn finest at the wrist, which is nearest to the middle of the screen. */
const rowOf = (z) => lerp(...OUTSIDE, (Math.atan(z / BEND) - first) / whole), zOf = (v) => Math.tan(first + whole * ((v - OUTSIDE[0]) / (OUTSIDE[1] - OUTSIDE[0]))) * BEND;

/** The bracer. `arm` says how far the skin reaches from the middle of the arm: one way round it, so far along it, with the middle so low, all in metres. A `plain` one has the same shape with few triangles, and no rivets. */
export function bracer(arm, plain = false) {
  const MANY = plain ? 32 : 96, HALF = MANY / 2;
  /** Half the arm's width and height, and how low its middle lies. */
  const girth = (z) => { const s = smoothstep(z, -30, 240), slim = 1 - smoothstep(z, -46, 8); return [46 + 46 * s - 4 * slim, 37 + 48 * s - 7 * slim, 1.5 * (1 - smoothstep(z, 0, 100))]; };
  const oval = (round, z) => { const [a, b] = girth(z); return 1 / Math.hypot(Math.cos(round) / a, Math.sin(round) / b); };
  // The cuff keeps clear of the skin under it. This is how far that reaches, all the way round, evened out as stiff leather does.
  const ROUND = 72, LONG = 30, STEP = 3.6, START = -60;
  let clear = Array.from({ length: LONG + 1 }, (_, j) => Array.from({ length: ROUND }, (_, i) => {
    const z = START + j * STEP, round = (i / ROUND) * TURN;
    return Math.max(oval(round, z), arm(round, z / 1000, girth(z)[2] / 1000) * 1000 + 2.2);
  }));
  for (let pass = 0; pass < 3; pass++) clear = clear.map((row, j) => row.map((r, i) => {
    const mean = (row[(i + 1) % ROUND] + row[(i + ROUND - 1) % ROUND] + (clear[Math.max(0, j - 1)][i] + clear[Math.min(LONG, j + 1)][i])) / 4;
    return Math.max(r, lerp(r, mean, 0.7));
  }));
  const reach = (round, z) => {
    if (z >= START + LONG * STEP - 0.01) return oval(round, z);
    const j = clamp((z - START) / STEP, 0, LONG - 0.001), i = ((((round % TURN) + TURN) % TURN) / TURN) * ROUND, j0 = Math.floor(j), i0 = Math.floor(i) % ROUND, i1 = (i0 + 1) % ROUND, u = i - Math.floor(i), v = j - j0;
    return lerp(lerp(clear[j0][i0], clear[j0][i1], u), lerp(clear[j0 + 1][i0], clear[j0 + 1][i1], u), v);
  };
  /** A place on the arm, `h` above it, in metres. The cuff widens a little towards its edge. */
  const place = (round, z, h, out = V()) => {
    const front = z - edge(round), r = reach(round, z) + h + (front < 16 ? 1.8 * (1 - clamp(front, -4, 16) / 16) ** 2 : 0);
    return out.set(Math.cos(round) * r, girth(z)[2] + Math.sin(round) * r, z).multiplyScalar(0.001);
  };

  /** Rows of points all the way round, joined up. `at` gives a point, and `keep` says whether anything there can be seen. */
  const rings = (rows, many, at, keep) => {
    const points = [], faces = [], order = [[0, 0], [1, 0], [0, 1], [0.5, 0.5], [0.5, 0], [0, 0.5], [0.33, 0.33], [0.7, 0.15], [0.15, 0.7], [0.15, 0.15]];
    for (let r = 0; r < rows; r++) for (let c = 0; c <= many; c++) points.push({ n: V(), ...at(r, (c / many) * TURN, c / many) });
    const add = (...f) => {
      const [a, b, c] = f.map((i) => points[i]), n = b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p));
      for (const v of [a, b, c]) v.n.add(n);
      if (!keep || a.lining || order.some(([u, v]) => keep(a.round + (b.round - a.round) * u + (c.round - a.round) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v))) faces.push(f);
    };
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < many; c++) { const a = r * (many + 1) + c, b = a + many + 1; add(a, a + 1, b + 1); add(a, b + 1, b); }
    // The two ends meet.
    for (let r = 0; r < rows; r++) { const a = points[r * (many + 1)], b = points[r * (many + 1) + many]; a.n.add(b.n); b.n.copy(a.n); }
    for (const v of points) v.n.normalize();
    return { points, faces };
  };
  const join = (pieces) => {
    const points = [], faces = [];
    pieces.forEach((piece) => {
      const known = new Map(), at = (i) => { if (!known.has(i)) known.set(i, points.push(piece.points[i]) - 1); return known.get(i); };
      for (const f of piece.faces) faces.push(f.map(at));
    });
    return { points, faces };
  };

  /** Whether a place on the strap `i` can be seen, and is not under another one. */
  const bare = (i) => (round, z) => { const { top } = lie(round, z, undefined, false); return top <= i || STRAPS[top].half - Math.abs(z - middle(top, round)) < 1; };
  // The cuff: from deep inside it, where the lining closes round the wrist, round its edge, and back over the outside.
  const inside = plain ? [[24, -20], [6, -2.9], [0, -1.4]] : [[24, -20], [14, -4.2], [6, -2.9], [1.5, -2.5], [0.45, -2.2], [0, -1.4], [0.2, -0.6]], outside = plain ? [0.8, 5, 17, 30] : [0.8, 1.9, 3.2, 5, 8, 12, 17, 23, 30];
  const under = plain ? [64, 108, 160, 225, END] : [40, 52, 64, 78, 92, 108, 124, 142, 160, 180, 200, 225, 250, 280, 310, 340, END];
  const cuff = rings(inside.length + outside.length + under.length, MANY, (r, round, u) => {
    const front = edge(round);
    if (r < inside.length) {
      const [d, h] = inside[r], z = front + d;
      return { p: place(round, z, lie(round, front + 0.8, -1, false).h + h), round, z, lining: 1, uv: [u, lerp(LINING[1], LINING[0], d / 24)] };
    }
    const k = r - inside.length, z = k < outside.length ? front + outside[k] : under[k - outside.length];
    return { p: place(round, z, lie(round, z, -1, false).h), round, z, uv: [u, rowOf(z)] };
  }, bare(-1));
  const straps = STRAPS.map(({ half, at }, i) => {
    const across = plain ? [-half - 0.4, -half + 0.9, 0, half - 0.9, half + 0.4] : [-half - 0.4, -half + 0.2, -half + 0.9, -half + 2, -half + 4.8, -half * 0.45, 0, half * 0.45, half - 4.8, half - 2, half - 0.9, half - 0.2, half + 0.4];
    return rings(across.length, plain ? MANY : at > 170 ? 56 : MANY, (r, round, u) => { const z = middle(i, round) + across[r]; return { p: place(round, z, lie(round, z, i, false).h), round, z, uv: [u, rowOf(z)] }; }, bare(i));
  });

  // The band is stiff, so it lies on the highest places and leaves the rest clear.
  const highest = Array.from({ length: 96 }, (_, c) => { const round = (c / 96) * TURN; let r = 0; for (let k = -4; k <= 4; k++) { const z = goldLine(round) + (k / 4) * GOLD_WIDE; r = Math.max(r, reach(round, z) + lie(round, z, undefined, false).h); } return r; });
  const bandRadius = highest.map((_, c) => { let sum = 0, all = 0; for (let k = -12; k <= 12; k++) { const w = bell(k, 6); all += w; sum += highest[(c + k + 96) % 96] * w; } return sum / all + 0.55; });
  const profile = plain ? [[-1, -1.5, 0], [-0.97, 1, 0.08], [0, 1.6, 0.5], [0.97, 1, 0.92], [1, -1.5, 1]] : [[-1, -1.5, 0], [-1, 0.5, 0.05], [-0.93, 1.15, 0.1], [-0.76, 1.45, 0.18], [0, 1.6, 0.5], [0.76, 1.45, 0.82], [0.93, 1.15, 0.9], [1, 0.5, 0.95], [1, -1.5, 1]];
  const onBand = (round, across, h) => { const c = (round / TURN) * 96, a = Math.floor(c), r = lerp(bandRadius[((a % 96) + 96) % 96], bandRadius[(((a + 1) % 96) + 96) % 96], c - a) + h, z = goldLine(round) + across; return V(Math.cos(round) * r, girth(z)[2] + Math.sin(round) * r, z).multiplyScalar(0.001); };
  const bandUv = (round, v) => [((round / TURN) * 2) % 1, lerp(...BAND, 0.06 + 0.88 * v)];
  // Both halves of the band use the same part of the picture.
  const band = rings(profile.length, MANY, (r, round) => { const [across, h, v] = profile[r]; return { p: onBand(round, across * GOLD_WIDE, h), half: 0, uv: bandUv(round, v) }; });
  band.faces = band.faces.map((f) => { const half = +(Math.min(...f.map((i) => i % (MANY + 1))) >= HALF); return f.map((i) => { const c = i % (MANY + 1); return half || c === HALF ? band.points.push({ ...band.points[i], half, uv: [(c - half * HALF) / HALF, band.points[i].uv[1]] }) - 1 : i; }); });
  const rivets = Array.from({ length: plain ? 0 : RIVETS }, (_, i) => {
    const round = ((i + 0.5) / RIVETS) * TURN, at = onBand(round, 0, 1.4), up = onBand(round, 0, 2.4).sub(at).normalize(), side = onBand(round + 0.01, 0, 1.4).sub(at).normalize(), along = up.clone().cross(side), points = [], faces = [], MANY = 8;
    [[1.35, -0.1], [1.05, 0.62]].forEach(([r, h]) => { for (let k = 0; k < MANY; k++) { const a = (k / MANY) * TURN, n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(along, Math.sin(a)); points.push({ p: at.clone().addScaledVector(n, r / 1000).addScaledVector(up, h / 1000), n: n.multiplyScalar(r / 1.2).addScaledVector(up, h + 0.35).normalize(), uv: bandUv(round + 0.045 + k * 0.004, 0.42 + h * 0.1) }); } });
    points.push({ p: at.clone().addScaledVector(up, 0.00092), n: up, uv: bandUv(round + 0.05, 0.45) });
    for (let k = 0; k < MANY; k++) { const a = k, b = (k + 1) % MANY; faces.push([a, b, b + MANY], [a, b + MANY, a + MANY], [a + MANY, b + MANY, MANY * 2]); }
    return { points, faces };
  });

  /** The colour and roughness at a dot of the picture. `out` gets the way the surface faces there, and `n` is the way the simple mesh faces. */
  const paint = (u, v, n, out) => {
    const round = u * TURN;
    if (v >= BAND[0]) {
      const t = clamp(((v - BAND[0]) / (BAND[1] - BAND[0]) - 0.06) / 0.88, 0, 1), at = (way, s) => { const k = profile.findIndex(([, , e], i) => i > 0 && e >= s), [a0, h0, v0] = profile[k - 1], [a1, h1, v1] = profile[k], f = (s - v0) / (v1 - v0); return onBand(way, lerp(a0, a1, f) * GOLD_WIDE, lerp(h0, h1, f) + gold(way, s).h); };
      const way = round / 2, s = clamp(t, 0.01, 0.98), a = at(way, s), b = at(way + 0.003, s).sub(a), c = at(way, s + 0.012).sub(a);
      out.copy(b.cross(c).normalize());
      // The rounded edges of the simple mesh already show in the way it faces.
      if (s < 0.12 || s > 0.88) out.lerp(n, 0.7).normalize();
      return gold(way, t);
    }
    if (v < (LINING[1] + OUTSIDE[0]) / 2) {
      const deep = 1 - v / LINING[1], spot = clouds(Math.cos(round) * 9, Math.sin(round) * 9, v * 90);
      out.copy(n);
      return { colour: mix(LEATHER.worn, LEATHER.dark, clamp(0.45 + deep * 2.6 + (spot - 0.5) * 0.6, 0, 1)).map((c) => c * (1 - 0.95 * smoothstep(deep, 0, 0.4))), rough: lerp(0.85, 1, smoothstep(deep, 0, 0.12)) };
    }
    const z = zOf(v), one = (way) => {
      const at = lie(way, z), E = 0.16;
      let closed = 0;
      for (let k = 0; k < 6; k++) for (const far of [1.4, 4]) closed += Math.max(0, lie(way + (Math.cos(k * TURN / 6) * far) / 57, z + Math.sin(k * TURN / 6) * far, undefined, false).h - at.h + 0.2) / far;
      // The band keeps light away from what is beside it.
      const open = (1 / (1 + closed * 0.55)) * lerp(0.35, 1, smoothstep(Math.abs(z - goldLine(way)) - GOLD_WIDE, -0.5, 3.2));
      const a = place(way, z, at.h), b = place(way + E / 57, z, lie(way + E / 57, z).h), c = place(way, z + E, lie(way, z + E).h);
      return { ...hide(way, z, at, open), n: b.sub(a).cross(c.sub(a)).normalize() };
    };
    // The two ends of the picture meet.
    const meet = smoothstep(u, 0.955, 1), here = one(round);
    if (meet > 0) { const there = one(round - TURN); here.colour = mix(here.colour, there.colour, meet); here.rough = lerp(here.rough, there.rough, meet); here.n.lerp(there.n, meet).normalize(); }
    out.copy(here.n);
    return here;
  };
  /** How far in front of the cuff's edge a place on the skin lies. */
  const ahead = (p) => edge(Math.atan2(p.y * 1000 - girth(p.z * 1000)[2], p.x * 1000)) - p.z * 1000;
  return { leather: join([cuff, ...straps]), gold: join([band, ...rivets]), paint, ahead };
}

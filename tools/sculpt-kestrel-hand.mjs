// The shape of Kestrel's right hand and forearm, as she sees them herself. They start from those of a real young woman (the
// MakeHuman body, CC0, see real-hand.mjs), so that bones, joints and flesh are where they belong, and get her own long and
// slender proportions. Pads, knuckles and sinews are added on top, as on the jewellery sheet.
// It lies palm down, fingers along -z, thumb at -x, with the wrist at the origin. Lengths are in metres.
// tools/bake-kestrel-hand.mjs makes the model from it.
import * as THREE from 'three';
import { curve, noise } from './noise.mjs';
import { bell, bonesOf, CORNERS, dome, facing, holding, lineOn, realHand, round, seenFrom, slice } from './real-hand.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const mm = 0.001;

/** MakeHuman's own shape sliders: the same woman that Kestrel's body is made from. */
const SLIDERS = {
  'macrodetails/caucasian-female-young': 0.6, 'macrodetails/asian-female-young': 0.4,
  'macrodetails/universal-female-young-averagemuscle-averageweight': 0.45, 'macrodetails/universal-female-young-averagemuscle-minweight': 0.55,
};
/** How much larger than that woman's the whole hand is, and against a big man's. The game shows it at nine tenths of this. */
const SIZE = 1.17, AGAINST = 0.98;
/** The forearm follows the real one this far. From there it goes on straight, out of sight. */
const REAL = 0.2, END = 0.42;

/** Where each digit starts and how long its three parts are, from the thumb to the little finger, in millimetres. The thumb's first bone starts at the wrist, and those of the fingers at the knuckles. */
const DIGIT = [
  { at: [-18.4, -9.4, -22.5], long: [49, 34.5, 27] },
  { at: [-22.4, -7.4, -88.5], long: [48.5, 26.7, 25.3] }, { at: [-2.2, -3.6, -91], long: [50.2, 30.3, 27.5] },
  { at: [15.8, -6.2, -86], long: [45.9, 29.2, 26.1] }, { at: [32, -11.6, -75.5], long: [37, 22.3, 23.6] },
];
/** How wide and high each finger is at its middle joint and its last one, in millimetres, and how much slimmer the thumb is at its joints than the real one. */
const WIDE = [null, [16.4, 16, 13.5, 12.6], [16.8, 16.6, 13.9, 12.8], [15.6, 15.2, 12.9, 12.2], [13.8, 13, 11.7, 11]], THIN = [0.94, 0.9, 0.85];

/** Takes a place in the palm or the arm of the real hand to hers: a slimmer palm and wrist, and a forearm that lies straight along z. */
function slim(p, out = V()) {
  const up = Math.max(0, p.z), bow = up - 0.012 * (1 - Math.exp(-up / 0.012)), wide = p.z > 0 ? 0.94 : lerp(0.94, 0.905, smoothstep(-p.z, 0, 0.07));
  return out.set((p.x + 0.122 * bow) * wide, (p.y + 0.0082 * smoothstep(p.z, 0.02, 0.23)) * lerp(0.98, 0.95, smoothstep(p.z, -0.03, 0.03)), p.z);
}

/** How much each part of a digit has of a place on it, by how far it lies past the joints. */
const partsAt = (seen, p, l) => { const past = [1, 2].map((s) => smoothstep(-seen[s](p, l).z, -0.006, 0.006)); return [1 - past[0], past[0] * (1 - past[1]), past[0] * past[1]]; };

/** Leaves each place with the two digits that hold it most, so that few bones move it. The third one takes its share off all of them, which keeps the change from place to place smooth. */
const two = (held) => { const third = [...held].sort((a, b) => b - a)[2]; return held.map((x) => Math.max(0, x - third)); };

/** Gives the real hand her proportions. Returns its points and bones in their new places. */
function fit({ P, S, F }, held, bones) {
  const seen = bones.map((b) => b.map(seenFrom)), l = V(), at = DIGIT.map((d) => V(...d.at).multiplyScalar(mm)), shift = bones.map(([{ p }], d) => at[d].clone().sub(slim(p))), from = bones.map(([{ p }]) => slim(p));
  const made = bones.map((b, d) => { let p = at[d]; return b.map(({ q }, s) => { const bone = { p, q: q.clone(), long: DIGIT[d].long[s] * mm }; p = p.clone().add(V(0, 0, -bone.long).applyQuaternion(q)); return bone; }); });
  // How much slimmer each digit is at its three joints.
  const thin = bones.map((b, d) => (d ? [[0.92, 1], ...[1, 2].map((s) => { const { left, right, below, above } = slice({ P, S, F }, d, b[s].p, V(0, 0, -1).applyQuaternion(b[s].q), V(0, 1, 0).applyQuaternion(b[s].q)); return [WIDE[d][s * 2 - 2] * mm / (right - left), WIDE[d][s * 2 - 1] * mm / (above - below)]; })] : THIN.map((k) => [k, k])));
  const points = P.map((p, i) => {
    const all = held[i].reduce((a, b) => a + b, 0), out = slim(p), drift = V();
    // The palm follows the places where the digits start, and the wrist stays.
    let sum = 0;
    for (const [q, by] of [...from.map((q, d) => [q, shift[d]]), ...[-0.022, 0, 0.022].map((x) => [V(x, 0, 0.004), null])]) { const w = 1 / ((q.x - out.x) ** 2 + (q.z - out.z) ** 2 + 0.008 ** 2) ** 1.5; sum += w; if (by) drift.addScaledVector(by, w); }
    out.addScaledVector(drift, 1 / sum * smoothstep(-p.z, -0.01, 0.02)).multiplyScalar(1 - all);
    held[i].forEach((much, d) => {
      if (!much) return;
      partsAt(seen[d], p, l).forEach((w, s) => {
        if (!w) return;
        seen[d][s](p, l);
        const t = clamp(-l.z / bones[d][s].long, 0, 1), a = thin[d][s], b = thin[d][Math.min(2, s + 1)];
        l.set(l.x * lerp(a[0], b[0], t), l.y * lerp(a[1], b[1], t), l.z * (made[d][s].long / bones[d][s].long)).applyQuaternion(bones[d][s].q).add(made[d][s].p);
        out.addScaledVector(l, much * w);
      });
    });
    return out;
  });
  return { points, bones: made };
}

/** Where the end of each digit starts to close, as a share of its last part, and how full its back stays there, under the nail, and its pad. */
const CLOSES = 0.36, FULL = { back: 5, pad: 2.2, side: 2.6 };
/** Rounds off the ends of the digits into slender tips, where the real hand has flat nails. Gives how far each reaches to the sides, up and down. */
function tips({ P, S, F }, bones, points) {
  return bones.map((b, d) => {
    const { q, p, long } = b[2], way = V(0, 0, -1).applyQuaternion(q), up = V(0, 1, 0).applyQuaternion(q), seen = seenFrom(b[2]), l = V();
    const { left, right, below, above } = slice({ P, S, F }, d, p.clone().addScaledVector(way, long * 0.16), way, up), a = ((right - left) / 2) * TIP[d][0], high = above * TIP[d][1], low = -below * TIP[d][2], middle = (left + right) / 2, deep = (1 - CLOSES) * long;
    points.forEach((v, i) => {
      if (S[i][d] < 0.5) return;
      seen(v, l);
      const t = -l.z / long, k = smoothstep(t, CLOSES - 0.26, CLOSES + 0.04);
      if (!k) return;
      const z = Math.min(0, l.z + CLOSES * long), x = l.x - middle, y = l.y, top = smoothstep(y / Math.hypot(x, y, 1e-9), -0.3, 0.6), full = lerp(lerp(FULL.side, FULL.pad, smoothstep(-y / Math.hypot(x, y, 1e-9), 0, 0.7)), FULL.back, top);
      // How much larger or smaller this place has to be to lie on the tip's shape.
      const flat = Math.hypot(x / a, y / (y > 0 ? high : low)) ** 2, far = Math.abs(z / deep);
      let r = 1 / Math.sqrt(flat + far ** 2 || 1);
      for (let n = 0; n < 12; n++) { const f = flat * r * r + (far * r) ** full - 1; r = Math.max(0.05, r - f / (2 * flat * r + full * far ** full * r ** (full - 1) || 1)); }
      l.set(middle * (1 - k) + lerp(x, x * r, k), lerp(y, y * r, k), l.z - z + lerp(z, z * r, k));
      v.copy(l.applyQuaternion(q).add(p));
    });
    return { side: a, high, low, long };
  });
}
/** How wide, how high and how deep below its bone each fingertip is against the digit at its last joint. */
const TIP = [[0.9, 0.94, 0.88], [0.95, 0.88, 0.94], [0.95, 0.88, 0.92], [0.95, 0.88, 0.92], [0.95, 0.9, 0.9]];

// ---- Nails ----
/** Half the width of each nail against its fingertip, and where it begins, turns free of the flesh and ends, as shares of the digit's last part. */
export const NAIL = { wide: [0.82, 0.77, 0.77, 0.77, 0.76], from: 0.42, free: 0.94, to: [1.0, 1.015, 1.015, 1.015, 1.02] };
/** Where the nail comes out from under the skin, by how far to the side one is, from -1 to 1. */
export const cuticle = (u) => NAIL.from + 0.1 * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(u)) ** 2.4)));
/** How wide a nail is along its length, against its widest. It ends in a soft almond. */
export const almond = (d, t) => { const e = clamp((t - 0.74) / (NAIL.to[d] - 0.74), 0, 0.985); return Math.sqrt(1 - e ** 2.4) * lerp(0.94, 1, smoothstep(t, NAIL.from, 0.62)); };
/** The height of the middle of a nail over its bone, against the fingertip's. */
const nailLine = (t) => 0.985 - 0.35 * Math.max(0, (t - 0.45) / 0.62) ** 1.9;
/**
 * A nail as rows of points: `u` goes across it from -1 to 1, and `v` along the digit's last part. The rows after `turn` are
 * its underside, from the edge back to where it meets the flesh.
 */
export function nail({ side, high, long }, { p: from, q }, d, ACROSS = 10, ALONG = 13, UNDER = 3) {
  const wide = side * NAIL.wide[d], end = NAIL.to[d], place = (u, t, down) => {
    const x = u * wide * almond(d, t), arch = high * nailLine(t) - high * 0.92 * (1 - Math.sqrt(1 - (x / (side * 1.03)) ** 2)), sunk = 1 - smoothstep(t - cuticle(u), -0.035, 0.03), edge = smoothstep(Math.abs(u), 0.86, 1) * (1 - smoothstep(t, NAIL.free - 0.06, NAIL.free + 0.02));
    return V(x, arch + (0.28 - 0.95 * sunk - 0.55 * edge - down) * mm, -t * long).applyQuaternion(q).add(from);
  };
  const rows = Array.from({ length: ALONG + 1 }, (_, r) => { const t = lerp(NAIL.from - 0.05, end, 1 - (1 - r / ALONG) ** 1.35); return Array.from({ length: ACROSS + 1 }, (_, c) => { const u = (c / ACROSS) * 2 - 1; return { p: place(u, t, 0), u, v: t }; }); });
  for (let r = 1; r <= UNDER; r++) { const t = lerp(end, 0.86, (r / UNDER) ** 1.2); rows.push(Array.from({ length: ACROSS + 1 }, (_, c) => { const u = (c / ACROSS) * 2 - 1; return { p: place(u * 0.985, t, 0.3), u, v: t, under: true }; })); }
  return rows;
}

const key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
/** How many faces share each edge. */
const edges = (F) => { const count = new Map(); for (const f of F) f.forEach((a, k) => { const q = key(a, f[(k + 1) % 4]); count.set(q, (count.get(q) ?? 0) + 1); }); return count; };
/** Takes off the faces that stick out where the arm was cut, so that it ends in a whole ring. */
function trim(mesh) {
  let keep = mesh.F.map((_, i) => i);
  for (let last = 0; last !== keep.length;) { last = keep.length; const count = edges(keep.map((i) => mesh.F[i])); keep = keep.filter((i) => mesh.F[i].filter((a, k) => count.get(key(a, mesh.F[i][(k + 1) % 4])) === 1).length < 2); }
  const known = new Map(), old = [], id = (i) => { if (!known.has(i)) known.set(i, old.push(i) - 1); return known.get(i); }, F = keep.map((i) => mesh.F[i].map(id));
  return { ...mesh, F, T: keep.map((i) => mesh.T[i]), P: old.map((i) => mesh.P[i]), S: old.map((i) => mesh.S[i]) };
}

/** Carries the arm on from its open end, straight and a little slimmer, to where nobody can see it. */
function reach({ P, S, F, T, UV }) {
  const next = new Map(), count = edges(F);
  F.forEach((f, i) => f.forEach((a, k) => { const b = f[(k + 1) % 4]; if (count.get(key(a, b)) === 1) next.set(b, { to: a, t: [T[i][(k + 1) % 4], T[i][k]] }); }));
  // Goes round the open end once.
  const ring = []; let at = next.keys().next().value;
  do { const { to, t } = next.get(at); ring.push({ i: at, t }); at = to; } while (at !== ring[0].i);
  const middle = ring.reduce((sum, { i }) => sum.add(P[i]), V()).multiplyScalar(1 / ring.length), ROWS = 5, spots = new Map();
  /** Where a place on the picture moves to for each row. The forearm lies along the picture's first axis. */
  const spot = (t, r) => { if (!r) return t; const q = `${t},${r}`; if (!spots.has(q)) spots.set(q, UV.push([UV[t][0] + 0.018 * r, UV[t][1]]) - 1); return spots.get(q); };
  let below = ring.map(({ i }) => i);
  for (let r = 1; r <= ROWS; r++) {
    const k = r / ROWS, z = lerp(middle.z, END, k), row = ring.map(({ i }) => { const p = P[i], thin = lerp(1, 0.96, k); S.push(S[i].slice()); return P.push(V(lerp(middle.x, 0, k) + (p.x - middle.x) * thin, lerp(middle.y, -0.002, k) + (p.y - middle.y) * thin, z + (p.z - middle.z) * Math.max(0, 1 - 2 * k))) - 1; });
    ring.forEach(({ t: [a, b] }, c) => { const n = (c + 1) % ring.length; F.push([below[c], below[n], row[n], row[c]]); T.push([spot(a, r - 1), spot(b, r - 1), spot(b, r), spot(a, r)]); });
    below = row;
  }
}

// ---- What a hand has on top of its bones: knuckles, sinews and pads ----
/**
 * The lines of her palm, seen from above as [x, z] in millimetres, with how deep and how wide each is and how much of it fades
 * at its ends: round the ball of the thumb, under the fingers, across the middle, and small ones beside them. The flesh rises
 * beside the first three, so that they lie where cushions meet.
 */
export const PALM = [
  { line: curve([[-31, -86], [-20, -83], [-11, -75], [-4, -62], [0, -47], [2, -32], [5, -17]]), deep: 1, wide: 0.9, fade: [0.12, 0.45], swell: 1.5 },
  { line: curve([[46, -70], [36, -73.5], [24, -75.5], [11, -81], [0, -89], [-7, -98]]), deep: 0.9, wide: 0.8, fade: [0.1, 0.4], swell: 0.9 },
  { line: curve([[-29, -87], [-16, -83.5], [-1, -75], [13, -66], [23, -57], [29, -48]]), deep: 0.8, wide: 0.85, fade: [0.12, 0.5], swell: 0.5 },
  { line: curve([[-39, -54], [-32, -62], [-27, -69], [-20, -69.5], [-13, -63]]), deep: 0.45, wide: 0.9, fade: [0.3, 0.4] },
  { line: curve([[-36, -72], [-27, -75], [-18, -72]]), deep: 0.4, wide: 0.8, fade: [0.3, 0.4] },
  { line: curve([[8, -24], [7, -42], [5, -60], [1, -76]]), deep: 0.24, wide: 0.8, fade: [0.3, 0.35] },
  { line: curve([[34, -40], [24, -46], [13, -51]]), deep: 0.2, wide: 0.7, fade: [0.4, 0.4] },
  { line: curve([[-14, -99], [-3, -96], [8, -91]]), deep: 0.26, wide: 0.7, fade: [0.35, 0.35] },
  { line: curve([[14, -93], [23, -87], [30, -82]]), deep: 0.24, wide: 0.7, fade: [0.35, 0.35] },
];

/** How far each sinew, each knuckle and each bone on the back of her hand stands out, from the index finger to the little one, and how deep the skin sinks in between the bones, in millimetres. */
const SINEW = [1.25, 1.2, 1.1, 1], KNUCKLE = [1.5, 1.5, 1.45, 1.3], BONE = [0.8, 0.25, 0.25, 0.8], HOLLOW = [0.5, 0.6, 0.6];
/** How much of the base of her thumb is taken off, so that it runs on to the wrist in one soft line, in millimetres. */
const SOFT = 2.8;

/** The lines on the back of her hand from the wrist to the `knuckles`: sinews, bones, and half way between each two sinews. */
export function linesOver(knuckles) {
  // Sinews fan out from the middle of the wrist.
  const paths = knuckles.map((k) => [[k.x * 0.32 + 0.001, -0.004], [k.x * 0.52, -0.036], [k.x * 0.8, k.z * 0.78], [k.x, k.z + 0.004]]);
  // The bones run straighter. Those of the index and the little finger show, as nothing lies beside them.
  const beams = knuckles.map((k) => [[k.x * 0.62, -0.02], [k.x * 0.8, (k.z - 0.02) / 2], [k.x, k.z]]);
  return { sinews: paths.map(lineOn), beams: beams.map(lineOn), between: paths.slice(1).map((path, i) => lineOn(path.map((at, j) => at.map((x, k) => (x + paths[i][j][k]) / 2)))) };
}

/** How far the flesh stands out above the plain hand at a place, in metres. */
function relief(bones, thick) {
  const half = bones.map((b) => [1, 2].map((s) => seenFrom({ p: b[s].p, q: b[s - 1].q.clone().slerp(b[s].q, 0.5) }))), ups = bones.map((b) => b.map(({ q }) => V(0, 1, 0).applyQuaternion(q))), l = V();
  const knuckles = bones.slice(1).map(([{ p }]) => p), thumb = bones[0].map(seenFrom);
  const { sinews, beams, between } = linesOver(knuckles);
  return (p, n, held) => {
    let h = 0, d = 0;
    for (let i = 1; i < 5; i++) if (held[i] > held[d]) d = i;
    const on = smoothstep(held[d], 0.3, 0.8), back = smoothstep(n.y, 0.1, 0.7), under = smoothstep(-n.y, 0.1, 0.7);
    if (back > 0) {
      const off = back * (1 - on);
      knuckles.forEach((k, i) => {
        // The end of the bone is round, and what lies behind it a little lower.
        const size = [1, 1.05, 0.95, 0.85][i], along = p.z - k.z + 0.001;
        h += KNUCKLE[i] * mm * bell(Math.hypot(p.x - k.x, along * 0.85), 0.0078 * size) * back;
        h -= 0.25 * mm * bell(p.x - k.x, 0.007) * bell(along - 0.015, 0.007) * back;
        const [far, t] = sinews[i](p.x + (noise(p.z * 45, i * 5, 1) - 0.5) * 0.0024, p.z);
        h += SINEW[i] * mm * (0.8 + 0.4 * noise(t * 7, i * 3, 2)) * bell(far, 0.0019 + 0.0007 * noise(t * 5, i * 3, 6)) * smoothstep(t, 0.03, 0.32) * (1 - 0.35 * smoothstep(t, 0.8, 1)) * off;
        const [wide, b] = beams[i](p.x, p.z);
        h += BONE[i] * mm * bell(wide, i % 3 ? 0.004 : 0.0052) * smoothstep(b, 0, 0.3) * off;
        if (i > 2) return;
        // The skin dips between the knuckles, and sinks in a little between the bones behind them.
        const o = knuckles[i + 1], [away, u] = between[i](p.x, p.z);
        h -= 1.2 * mm * bell(p.x - (k.x + o.x) / 2, 0.0048) * bell(p.z - (k.z + o.z) / 2 + 0.003, 0.012) * back;
        h -= HOLLOW[i] * mm * bell(away, 0.0036) * smoothstep(u, 0.2, 0.7) * off;
      });
    }
    {
      // The thumb's joint stands out on a real hand. Hers doesn't.
      const s = thumb[1](p, l).z < 0 ? 1 : 0, t = s ? 1 - l.z / bones[0][0].long : -thumb[0](p, l).z / bones[0][0].long;
      if (t > 0 && t < 2 && l.length() < 0.06) h -= SOFT * mm * bell(t - 0.92, 0.33) * dome(Math.atan2(l.x, l.y) + 0.56, 1.13);
    }
    if (under > 0) {
      // The balls of the thumb and of the little finger, the pads under the knuckles, and the hollow in the middle.
      h += under * mm * (1.5 * bell(Math.hypot(p.x + 0.026, (p.z + 0.044) * 0.8), 0.017) + 1.5 * bell(Math.hypot(p.x - 0.022, (p.z + 0.042) * 0.55), 0.013) - 1.2 * bell(Math.hypot(p.x - 0.003, (p.z + 0.058) * 0.8), 0.013));
      for (const { line, fade, swell } of PALM) if (swell) { const [far, t] = line(p.x * 1000, p.z * 1000), side = Math.abs(far); if (side < 26) h += under * mm * swell * (far > 0 ? 1 : 0.35) * (1 - Math.exp(-side / 5)) * (1 - smoothstep(side, 8, 26)) * smoothstep(t, 0, fade[0]) * (1 - smoothstep(t, 1 - fade[1], 1)) * (swell > 1 ? 1 : 1 - on); }
      knuckles.forEach((k, i) => { h += under * mm * (1 - on) * (0.9 * bell(Math.hypot(p.x - k.x, p.z - k.z + 0.006), 0.0085) - (i < 3 ? 0.5 * bell(p.x - (k.x + knuckles[i + 1].x) / 2, 0.004) * bell(p.z - k.z + 0.01, 0.009) : 0)); });
    }
    if (on > 0) {
      const [one, two, end] = bones[d].map(({ long }) => long), r = thick[d], size = r / 0.0145;
      const past = [1, 2].map((j) => { half[d][j - 1](p, l); return { e: -l.z, x: l.x }; }), [m, e] = past;
      // Which part of the digit this is, evened out over the joints.
      const parts = [1 - smoothstep(m.e, -0.004, 0.004), 0, smoothstep(e.e, -0.004, 0.004)]; parts[1] = 1 - parts[0] - parts[2];
      const up = clamp(parts.reduce((sum, w, s) => sum + w * n.dot(ups[d][s]), 0), -1, 1), top = smoothstep(up, 0.05, 0.75), below = smoothstep(-up, 0.05, 0.75), side = 1 - Math.abs(up);
      // Joints are a little bony at the back and the sides, and the bones between them slimmer.
      h += on * size * mm * ((d ? 0.55 * dome(m.e, 0.0095 * size) * dome(m.x, 0.011 * size) * top + 0.22 * bell(m.e, 0.008 * size) * side : 0) + 0.3 * dome(e.e, 0.0065 * size) * dome(e.x, 0.0098 * size) * top + 0.2 * bell(e.e, 0.0055 * size) * side);
      h -= on * size * mm * ((d ? 0.35 : 0.15) * bell(m.e - 0.52 * two, 0.22 * two) * (top + 0.7 * side) + 0.3 * bell(m.e + 0.42 * one, 0.17 * one) * (d ? top + 0.5 * side : 0));
      // Full pads on the front, with a dip at each joint between them.
      h += on * below * size * mm * ((d ? 0.45 : 0.3) * bell(m.e + 0.3 * one, 0.2 * one) + 0.35 * bell(m.e - 0.5 * two, 0.3 * two) + 0.55 * bell(e.e - 0.42 * end, 0.3 * end) + 0.1 * bell(e.e, 0.005) - 0.12 * bell(m.e, 0.003));
    }
    return h;
  };
}

/** How many small faces each face of the model has along a side in the full sculpt. */
export const PARTS = 4;
/** How far the bend of her wrist spreads along the arm, to each side of the joint, in metres. */
export const REACH = 0.027;
/** How far from where a digit starts its skin still keeps its fullness when it bends. The webs lie further out, and fold in. */
export const LOOSE = 0.013;
/**
 * How much of its first bend each digit makes where it starts. The bone of her thumb starts at the wrist, half as long again
 * as that of the hand her poses were made for. With this share it moves the thumb just as far.
 */
export const SHARES = [0.66, 1, 1, 1, 1];
/**
 * How each part of a digit faces from the one before it when it is straight, from the thumb to the little finger. Her poses in
 * arm.ts are bends from there. They were made for an earlier hand, whose joints these are.
 */
const STRAIGHT = [
  [[0.0063, 0.3772, 0.6291, 0.6797], [0.0837, -0.0774, -0.0835, 0.99], [0.0586, 0.0647, 0.0846, 0.9926]],
  [[-0.0362, -0.0157, 0.0321, 0.9987], [-0.0104, -0.0102, -0.0282, 0.9995], [0.072, -0.0271, -0.0146, 0.9969]],
  [[-0.0474, -0.0471, -0.0092, 0.9977], [-0.0023, -0.0088, -0.0104, 0.9999], [0.093, -0.0048, -0.0337, 0.9951]],
  [[-0.0455, -0.1117, -0.0511, 0.9914], [-0.0093, -0.0145, -0.0343, 0.9993], [0.0251, 0.0291, -0.005, 0.9992]],
  [[-0.0511, -0.1136, -0.1202, 0.9849], [0.009, -0.0585, -0.0383, 0.9975], [0.0241, 0.0491, 0.0013, 0.9985]],
];

/**
 * Kestrel's hand from the MakeHuman data in the folder `source`. `once` is the grid that the model uses, and `fine` the full
 * sculpt, whose points begin with those of `once`. `lattice` has the points of `fine` on each face of `once`, row by row.
 */
export function grow(source) {
  const real = trim(realHand(source, SLIDERS, { size: SIZE, end: REAL })), woman = round(real), was = bonesOf(woman, real.rig, { knuckle: 0.0118, root: V(-0.0225, -0.0105, -0.0235).multiplyScalar(SIZE) }), held = holding(woman, facing(woman), was, AGAINST).map(two);
  const { points, bones } = fit({ ...real, S: real.S }, held, was), ends = tips({ ...real, P: points, S: held }, bones, points), whole = { ...real, P: points, S: held.slice(0, points.length) };
  reach(whole);
  // On the finer grid it can be told again, and closer, which finger has which skin.
  const base = round(whole), once = { ...base, S: holding(base, facing(base), bones, AGAINST, 12).map(two) };
  const thick = bones.map((b, d) => { const { left, right } = slice(once, d, b[1].p, V(0, 0, -1).applyQuaternion(b[1].q), V(0, 1, 0).applyQuaternion(b[1].q)); return (right - left) / 2; });
  const plain = round(round({ ...once, spot: once.F.map((_, face) => ({ face, at: CORNERS })) })), N = facing(plain), rise = relief(bones, thick);
  const fine = { ...plain, P: plain.P.map((p, i) => p.clone().addScaledVector(N[i], rise(p, N[i], plain.S[i]))) };
  const lattice = new Int32Array(once.F.length * (PARTS + 1) ** 2);
  fine.F.forEach((f, i) => { const { face, at } = fine.spot[i]; f.forEach((v, k) => { lattice[face * (PARTS + 1) ** 2 + Math.round(at[k][1] * PARTS) * (PARTS + 1) + Math.round(at[k][0] * PARTS)] = v; }); });
  return { once, fine: { ...fine, N: facing(fine) }, lattice, bones, thick, ends, nails: ends.map((end, d) => nail(end, bones[d][2], d)), straight: STRAIGHT };
}

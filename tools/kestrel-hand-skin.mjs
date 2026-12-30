// Everything on Kestrel's first-person hand that is too fine to build, after the jewellery sheet: the lines of her palm and
// joints as soft folds, faint small wrinkles, veins, nails, and the colours of her skin. Lengths in here are in millimetres.
import * as THREE from 'three';
import { seenFrom } from './real-hand.mjs';
import { bell, cells, clouds, curve, furrows, hash, mix, noise } from './noise.mjs';
import { almond, cuticle, linesOver, NAIL, PALM } from './sculpt-kestrel-hand.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Colours as light: the skin of her body, a little pinker in the palm, on the pads and round the joints. */
const tone = (n) => new THREE.Color(n).toArray();
const TONES = { skin: tone(0xf2ccba), palm: tone(0xf2c3b1), warm: tone(0xe6a592), rose: tone(0xe09b94), pale: tone(0xfae0d2), fold: tone(0xc98472), vein: tone(0xd8b8b8), blue: tone(0xaba9cc), shade: tone(0xd6a598), nail: tone(0xf1c0b0), moon: tone(0xf6dacd), rim: tone(0xf5dfd2), under: tone(0xe8c2b1) };

/** Fades a line in and out at its ends. */
const ends = (t, a = 0.15, b = a) => smoothstep(t, 0, a) * (1 - smoothstep(t, 1 - b, 1));

/** Veins under the skin on the back of her hand, beside the sinews, and on the inside of her wrist. */
const VEINS = [curve([[13, 12], [15, -18], [10, -36], [9, -58], [8, -74]]), curve([[10, -36], [20, -52], [24, -68]]), curve([[-6, 10], [-10, -20], [-11, -42], [-12, -70]]), curve([[-10, -30], [1, -44], [9, -56]])];
const INNER = [curve([[-9, 70], [-7, 44], [-8, 20], [-5, 0]]), curve([[8, 90], [6, 58], [9, 28], [7, 4]]), curve([[-7, 44], [2, 26], [9, 14]])];

/** The folds over the back of a joint, a soft cushion with thin lines round it: where each lies, how much it bows, half its length and how deep it is. */
const FOLDS = [[-0.17, 0.5, 0.95, 0.8], [0.13, 0.42, 1, 1], [-0.38, 0.4, 0.8, 0.6], [0.36, 0.36, 0.82, 0.7], [-0.6, 0.3, 0.6, 0.35], [0.58, 0.28, 0.6, 0.4], [-0.02, 0.05, 0.5, 0.45]];

/** A fold where two soft sides meet: a thin valley with rounded shoulders. Gives its height and how much of it is in the shade. */
function fold(far, wide) {
  const x = Math.abs(far) / wide, valley = 1 / (1 + x * x) ** 1.4;
  return { h: -valley + 0.24 * bell(x - 2.6, 1.7), dark: valley ** 1.25 };
}

/** Reads the skin of a hand in the pose it was sculpted in. */
export function skinOf({ bones, thick, ends: tips }) {
  const at = V(), read = (bone) => { const seen = seenFrom(bone); return (p, out) => { seen(p, at); out[0] = at.x * 1000; out[1] = at.y * 1000; out[2] = at.z * 1000; return out; }; };
  const palmQ = new THREE.Quaternion(), knuckles = bones.map(([{ p }]) => [p.x * 1000, p.z * 1000]), { sinews, between } = linesOver(bones.slice(1).map(([{ p }]) => p));
  const digits = bones.map((parts, d) => {
    // Half way between the parts that meet in a joint.
    const joints = parts.map(({ p, q }, j) => read({ p, q: (j ? parts[j - 1].q : d ? palmQ : q).clone().slerp(q, 0.5) }));
    return { r: thick[d] * 1000, long: parts.map(({ long }) => long * 1000), parts: parts.map(read), joints, ups: parts.map(({ q }) => V(0, 1, 0).applyQuaternion(q)), nail: tips[d].side * 1000 * NAIL.wide[d] };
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
    const on = smoothstep(held[d], 0.25, 0.75), off = 1 - on, { r, long, parts, joints, ups, nail } = digits[d];
    let h = 0, crease = 0, red = 0, pale = 0, vein = 0, blue = 0, rose = 0, shade = 0, smooth = 0, grain = 0;
    /** Lays a fold `far` away: how deep in tenths of a millimetre, how wide, and how much of it is there. */
    const cut = (far, deep, wide, much) => { if (much < 0.004 || Math.abs(far) > wide * 9) return; const f = fold(far, wide); h += 0.1 * deep * much * f.h; crease = Math.max(crease, f.dark * much * Math.min(1, deep / 2)); };

    // ---- The palm and the back of the hand ----
    const back = smoothstep(n.y, -0.05, 0.45), under = 1 - smoothstep(n.y, -0.5, 0.05), arm = smoothstep(z, -14, 14);
    const wx = x + (noise(x * 0.09, z * 0.09, 3) - 0.5) * 5, wz = z + (noise(x * 0.09, z * 0.09, 8) - 0.5) * 5;
    if (off > 0.01 && under > 0.01) {
      const k = under * off * (1 - arm);
      if (k > 0.004) for (const [i, { line, deep, wide, fade }] of PALM.entries()) {
        const [far, t] = line(x, z);
        if (Math.abs(far) > 6) continue;
        // A line wanders a little, and is deeper in some places than in others.
        const wander = far + (noise(x * 0.16, z * 0.16, 4 + i) - 0.5) * 1.3 + (noise(x * 0.5, z * 0.5, 14 + i) - 0.5) * 0.35, live = ends(t, ...fade) * k * (0.62 + 0.38 * noise(t * 9, i * 3.1, 2));
        cut(wander, 1.3 * deep, wide * (0.8 + 0.5 * noise(t * 7, i, 9)), live);
        h -= 0.2 * deep * bell(wander, 3.2) * live;
        red += 0.42 * deep * bell(wander, 3) * live;
      }
      // Faint small lines that cross the palm.
      if (k > 0.004) { const fine = Math.max(furrows((wx * 0.75 + wz * 0.66) / 2.7, wz, 61), 0.8 * furrows((wx * 0.55 - wz * 0.84) / 3.1, wx, 67)); h -= 0.03 * fine * k; crease = Math.max(crease, 0.13 * fine * k); }
      // Soft lines where the heel of the hand meets the wrist.
      for (const [line, deep] of [[-7.5, 0.55], [-1.5, 0.8], [4.5, 0.4]]) { const far = z - line + (x - 1) ** 2 * 0.0065 - (noise(x * 0.07, line, 1) - 0.5) * 3.4; cut(far, 0.95 * deep, 0.8, under * off * (0.35 + 0.65 * smoothstep(noise(x * 0.09, line, 7), 0.25, 0.65))); }
    }
    if (off > 0.01 && back > 0.01) {
      const k = off * back, loose = k * (1 - 0.7 * arm);
      const fine = Math.max(furrows((wz * 0.88 + wx * 0.42) / 2.4, wx, 11), 0.85 * furrows((wz * 0.84 - wx * 0.52) / 2.7, wx, 23));
      h -= 0.022 * fine * loose;
      grain = k * (1 - arm);
      for (const line of VEINS) { const [far, t] = line(wx, wz); if (Math.abs(far) < 6) { const v = bell(far, 1.6) * Math.sqrt(ends(t, 0.4)) * k; h += 0.16 * v; blue = Math.max(blue, v); } }
      // Light from the front flattens the back of the hand. A little shade between the sinews keeps them in sight.
      for (const line of between) { const [far, t] = line(p.x, p.z); shade = Math.max(shade, bell(far * 1000, 3.6) * smoothstep(t, 0.12, 0.5) * k); }
      let taut = 0;
      for (const line of sinews) { const [far, t] = line(p.x, p.z); taut = Math.max(taut, bell(far * 1000, 2.4) * smoothstep(t, 0.03, 0.32) * k); }
      shade *= 1 - taut; pale = Math.max(pale, 0.8 * taut);
    }
    if (back > 0.01) for (let i = 1; i < 5; i++) {
      // The knuckles are a little pinker, with a few faint rings.
      const [kx, kz] = knuckles[i], dx = x - kx, dz = z - kz + 1, near = bell(Math.hypot(dx, dz * 0.85), 10.5);
      if (near < 0.03) continue;
      red += near * back * 0.12;
      rose += bell(Math.hypot(dx, dz * 0.9), 7.6) * back * (i < 4 ? 0.36 : 0.24);
      const ring = dz + Math.sign(dz) * dx * dx * 0.02 + (noise(x * 0.3, z * 0.3, i) - 0.5) * 1.8, line = furrows(ring / 2.1, dx, 50 + i) * near * back;
      h -= 0.035 * line; crease = Math.max(crease, 0.09 * line);
    }
    if (arm > 0.01 && under > 0.01) for (const line of INNER) { const [far, t] = line(wx, wz); if (Math.abs(far) < 7) vein = Math.max(vein, 0.55 * bell(far, 2.1) * ends(t, 0.25) * under * arm); }

    // ---- Pinker pads, and paler places between them ----
    const pads = under * off * (1 - arm);
    red += pads * (0.3 * bell(Math.hypot(x + 24, z + 42), 17) + 0.38 * bell(Math.hypot(x - 27, (z + 44) * 0.7), 15) + 0.3 * bell(z + 96 + Math.abs(x - 2) * 0.35, 10));

    // ---- Digits ----
    let own = 0;
    if (on > 0.01) {
      // The part of the digit that is nearest.
      let s = 0;
      for (let j = 1; j < 3; j++) if (parts[j](p, a)[2] < 0) s = j;
      parts[s](p, a);
      const [ax, ay, az] = a, round = Math.atan2(ax, ay), along = -az + (s ? long[0] : 0) + (s > 1 ? long[1] : 0), over = round * r, up = clamp(n.dot(ups[s]), -1, 1);
      const top = smoothstep(up, -0.1, 0.55), below = 1 - smoothstep(up, -0.55, 0.1);
      own = on * below;
      // Ray's light sits right in front of her fingertips, and would sparkle on a coarser grain there.
      grain = Math.max(grain, on * top * lerp(0.8, 0.25, smoothstep(along, long[0] + long[1] - 12, long[0] + long[1])));
      // A net of tiny furrows, mostly across the digit.
      const wob = (noise(along * 0.16, over * 0.16, d * 9) - 0.5) * 2.4, net = Math.max(furrows((along * 0.92 + over * 0.36 + wob) / 1.9, over, 71 + d), 0.85 * furrows((along * 0.92 - over * 0.36 + wob) / 2.1, over, 81 + d));
      h -= 0.018 * net * on * (1 - 0.5 * below);
      for (let j = 1; j < 3; j++) {
        const [cx, , cz] = joints[j](p, b), e = -cz, near = bell(e, r * 0.75);
        if (Math.abs(e) > r * 1.7) continue;
        const across = cx / r, size = d ? [1, 0.62][j - 1] : [0.35, 0.9][j - 1], wander = (noise(cx * 0.22, e * 0.1, j * 5 + d) - 0.5) * 1.3 + (noise(cx * 0.7, e * 0.3, j * 5 + d) - 0.5) * 0.4;
        red += near * on * below * 0.22;
        rose += near * on * top * 0.52 * size;
        if (top > 0.01) FOLDS.forEach(([place, bow, half, deep], k) => {
          const seed = d * 17 + j * 7 + k, far = e - place * r * lerp(0.7, 1, size) * (0.88 + 0.24 * hash(seed, 3)) * (1 - bow * across * across) - wander * 0.6, t = Math.abs(across - (hash(seed, 1) - 0.5) * 0.35 * (1 - bow)) / half;
          cut(far, (j < 2 ? 1.5 : 1.1) * deep * size, 0.36 + 0.12 * hash(seed, 5), (1 - smoothstep(t, 0.35, 1)) * top * on * (0.55 + 0.45 * noise(cx * 0.4, place * 9, seed)));
        });
        h += 0.09 * size * bell(e / (0.3 * r), 1) * bell(across, 0.6) * top * on;
        // Lines round the front, where the digit closes: two at its middle joint, and one at its last.
        if (below > 0.01) for (const [place, deep, wide] of j === 1 ? [[-0.17, 0.75, 0.7], [0.19, 0.95, 0.75], [0.02, 0.4, 0.55], [-0.36, 0.3, 0.5]] : [[0.02, 0.9, 0.7], [-0.2, 0.4, 0.55]]) {
          const seed = place * 7 + d * 3 + j, far = e - place * r - wander * 0.75 + across * across * 0.7 * (place > 0.1 ? 1 : -0.6), live = (1 - smoothstep(up, -0.55, 0.3)) * on * (0.5 + 0.5 * smoothstep(noise(cx * 0.24, seed, 1), 0.2, 0.65));
          cut(far, 0.95 * deep * (d ? 1 : [0.5, 1][j - 1]), wide, live);
          red += 0.26 * deep * bell(far, 2.4) * live;
        }
      }
      // The line where a finger leaves the palm.
      if (d) for (const [place, deep] of [[0.47, 1], [0.545, 0.4]]) { parts[0](p, b); const far = -b[2] - place * long[0] - (noise(b[0] * 0.15, place, d) - 0.5) * 2.2 - (noise(b[0] * 0.6, place, d) - 0.5) * 0.4 + b[0] * b[0] * 0.012, live = (1 - smoothstep(up, -0.6, 0.15)) * on * (0.45 + 0.55 * smoothstep(noise(b[0] * 0.2, place * 9, d), 0.2, 0.6)); cut(far, 1.05 * deep, 0.8, live); red += 0.26 * deep * bell(far, 2.6) * live; }
      if (s === 2) {
        const t = -az / long[2], tip = smoothstep(t, 0.3, 0.95);
        red += on * tip * (0.42 * below + 0.24);
        // Skin gathers into a soft rim round the nail, and dips where it meets that.
        const u = ax / nail, w = almond(d, clamp(t, NAIL.from, 0.95)), side = (Math.abs(u) - w) * nail, root = (cuticle(clamp(u, -0.98, 0.98)) - t) * long[2], far = t > NAIL.to[d] - 0.08 ? 9 : Math.abs(u) > 0.9 && root > 0 ? Math.hypot(Math.max(0, side), root) : Math.max(side, root);
        if (ay > 0 && far < 4) {
          const live = on * smoothstep(up, -0.1, 0.35) * (1 - smoothstep(t, 0.84, 0.96));
          h += 0.2 * bell(far - 0.75, 0.62) * live - 0.26 * bell(far + 0.05, 0.3) * live;
          red += 0.55 * bell(far - 0.4, 1) * live;
          crease = Math.max(crease, 0.75 * bell(far, 0.32) * live);
          smooth = Math.max(smooth, 0.5 * bell(far - 0.7, 0.6) * live);
          cut(root - 1.9, 0.55, 0.32, live * (1 - smoothstep(Math.abs(u), 0.5, 0.95)));
        }
      }
    }

    // ---- All over ----
    const fine = 1 - 0.75 * arm;
    h += 0.16 * (clouds(x * 0.14, y * 0.14, z * 0.14) - 0.5) - 0.007 * fine * (1 - smoothstep(cells(x * 1.15, y * 1.15, z * 1.3), 0.02, 0.32)) + 0.006 * fine * (noise(x * 2.6, y * 2.6, z * 2.6) - 0.5);
    // The back of the hand has a clearer grain than its front.
    const net = grain > 0.01 ? grain * (1 - smoothstep(cells(x * 0.95, y * 0.95, z * 0.95), 0, 0.26)) : 0;
    h -= 0.032 * net;
    if (!full) return h;

    const blotch = clouds(x * 0.06, y * 0.06, z * 0.06) - 0.5, mottle = clouds(x * 0.24, y * 0.24, z * 0.24) - 0.5, fleck = noise(x * 1.1, y * 1.1, z * 1.1) - 0.5;
    const inside = Math.max(under * off * lerp(1, 0.35, arm), own);
    pale = clamp(0.3 + blotch * 0.9 + mottle * 0.5 * inside, 0, 1) * (1 - 0.4 * inside);
    let colour = mix(TONES.skin, TONES.palm, inside * 0.9);
    colour = mix(colour, TONES.pale, pale * 0.42);
    colour = mix(colour, TONES.shade, shade * 0.55);
    colour = mix(colour, TONES.vein, vein * 0.55);
    colour = mix(colour, TONES.blue, blue * 0.46);
    colour = mix(colour, TONES.warm, clamp(red * 0.72 + (mottle * 0.5 + Math.max(0, -blotch) * 0.3) * (0.35 + inside * 0.5), 0, 0.8));
    colour = mix(colour, TONES.rose, clamp(rose * 0.8, 0, 0.7));
    colour = mix(colour, TONES.fold, clamp(crease * 0.58, 0, 0.7));
    colour = colour.map((c) => c * (1 + fleck * 0.035) * (1 - 0.085 * net));
    return { h, colour, rough: clamp(0.53 + crease * 0.16 - (red + rose) * 0.05 - smooth * 0.12 + fleck * 0.05 + blotch * 0.06, 0.34, 0.85), crease };
  };
}

/** Her nail, by how far to the side a place lies on it, from -1 to 1, and how far along the digit's last part: clear and pink over the flesh, with a pale moon at its root and a pale rim. */
export function polish(d, u, t) {
  const root = (t - cuticle(u)) * 26, free = t - (NAIL.free + 0.022 - 0.05 * u * u), moon = 1 - smoothstep(Math.hypot(u * 3.1, root + 0.4), 2.2, 3.2), rim = smoothstep(free, -0.006, 0.012), line = noise(u * 9 + d * 7, t * 0.8, d), streak = noise(u * 26, t * 0.6, d + 4);
  let colour = mix(TONES.nail, TONES.moon, clamp(0.55 * moon * (d ? (d === 4 ? 0.3 : 0.7) : 1) + (line - 0.5) * 0.16, 0, 1));
  colour = mix(colour, TONES.warm, 0.32 * bell(free + 0.03, 0.026) + 0.35 * (1 - smoothstep(root, 0, 1.4)) + 0.22 * smoothstep(Math.abs(u), 0.72, 1) * (1 - rim));
  colour = mix(colour, TONES.rim, rim * 0.75);
  return { h: 0.012 * (line - 0.5) + 0.004 * (streak - 0.5), colour, rough: clamp(0.23 + 0.12 * rim + (streak - 0.5) * 0.05 + 0.25 * (1 - smoothstep(root, 0.1, 0.9)), 0.16, 0.7) };
}
/** What shows under the end of a nail. */
export const beneath = () => ({ h: 0, colour: TONES.under, rough: 0.5 });

// Kestrel's boots, for bake-body.mjs: up to the knee, with a pointed toe on a slim heel, an ivory shin that narrows down to the
// ankle, and a guard over the knee with a wing on either side of it. They are built around her right leg, after the outlines
// on the reference sheet, and mirrored. Their picture is painted and their gold laid on in src/render/boots.ts.
import * as THREE from 'three';
import { join, normals } from './mesh.mjs';

const { smoothstep, lerp, clamp, degToRad, RAD2DEG } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A value between points in a list, in order of the first number, on a smooth line through them. */
function through(list) {
  const slope = list.map((_, i) => { const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return (x) => {
    const j = clamp(list.findIndex(([at]) => at >= x), 1, list.length - 1), k = x > list.at(-1)[0] ? list.length - 1 : j, [a, from] = list[k - 1], [b, to] = list[k];
    const t = clamp((x - a) / (b - a), 0, 1), long = b - a;
    return from * (1 + 2 * t) * (1 - t) ** 2 + to * t * t * (3 - 2 * t) + slope[k - 1] * long * t * (1 - t) ** 2 - slope[k] * long * t * t * (1 - t);
  };
}

// ---- Outlines, in millimetres ----
// The shaft and the heel's cup, by height: half as wide as they are from the front, where they reach in front and at the back, and
// where their middle is.
const WIDE = through([[70, 25.5], [80, 29], [90, 30.8], [100, 31.5], [120, 31.6], [140, 31], [160, 30], [180, 28.8], [200, 28.3], [220, 28.3], [240, 30], [260, 32], [280, 34.3], [300, 37.3], [320, 40.8], [340, 44], [360, 46.8], [380, 48.2], [400, 48.7], [440, 48.6], [480, 48.6], [520, 49.2], [560, 51]]);
const FRONT = through([[70, -44], [100, -49], [130, -52.5], [160, -53], [180, -51.5], [200, -50.7], [220, -50.8], [240, -51.4], [260, -52.2], [280, -53], [300, -54.2], [320, -55.6], [340, -57], [360, -58.6], [380, -60.8], [400, -63.8], [420, -67.2], [440, -70.8], [460, -74.4], [480, -78.2], [500, -82.4], [520, -87.4], [540, -92.4], [560, -96.4]]);
const BACK = through([[70, 38.4], [80, 39.6], [90, 40], [100, 38.8], [120, 32.5], [140, 24.8], [160, 18.8], [180, 14.2], [200, 11.8], [220, 12.4], [240, 15], [260, 19], [280, 24], [300, 28.6], [320, 34], [340, 39.5], [360, 44], [380, 46.8], [400, 48], [420, 47.2], [440, 44.6], [460, 41], [480, 36.8], [500, 32.6], [520, 28.6], [560, 24]]);
const MIDDLE = through([[70, 65.2], [100, 64.6], [140, 62.8], [200, 61.5], [260, 63.5], [340, 66.5], [420, 68], [500, 68.5], [560, 68]]);
/** How much of the front is a ridge down the middle of the ivory, by height. */
const RIDGE = through([[180, 1.8], [240, 2.4], [330, 2.8], [410, 4.4], [500, 5.4], [560, 5.4]]);
/** How far round from the front the edge of the ivory is, by height, in degrees. */
const IVORY = through([[180, 21], [210, 23], [250, 22], [290, 19.5], [335, 19], [370, 21.5], [400, 30], [420, 41], [440, 54], [470, 74], [500, 92], [560, 92]]);

// The foot, by how far along it a place is from the back of the heel: half the width of the sole, how high it is on top of the sole and
// on top of the foot, and where its middle is.
const LONG = 197, HEEL = 0.04;
const SOLE = through([[0, 0], [1.5, 7.5], [5, 14], [11, 20], [20, 24], [32, 25.2], [50, 24.4], [70, 25], [92, 30.5], [110, 36.6], [126, 38.2], [141, 35.6], [157, 28.6], [172, 19.8], [183, 12.4], [190, 7.4], [195, 3.2], [197, 0]]);
const UNDER = through([[0, 78.5], [12, 76.6], [24, 71.6], [36, 64.2], [48, 53.6], [60, 38.4], [71, 23.6], [82, 12], [93, 6], [106, 4.6], [130, 4.4], [160, 4.8], [180, 6.4], [197, 9.6]]);
const OVER = through([[50, 250], [70, 218], [84, 182], [95, 151], [107, 126], [124, 93], [141, 67.5], [158, 51.5], [172, 43], [182, 37], [189, 30.6], [193.5, 24.4], [196, 17.5], [197, 11]]);
const FOOT = through([[0, 65.5], [40, 65.5], [80, 64.5], [120, 62.2], [197, 60]]);
/** How thick the sole is, and where along the foot the gold line down its side turns back along the heel. */
const THICK = 0.004, TURN = 72;

/** The height where the shaft becomes the foot, and the top of the boot by the way round it. Where the guard starts under it in front. */
const ANKLE = 0.185, topAt = (round) => lerp(0.5415, 0.5165, smoothstep(Math.abs(round), 1.45, 2.6));
/** How far along the foot the rows of its points are, on the line down its middle, from the tip of the toe to the ankle. */
const INSTEP = [197, 195.9, 193, 187.5, 179, 167, 151, 133, 115, 98, 83];
/** Where the point of the ivory's lower end is, in front. */
const POINT = 0.177;
/** The guard's upper edge and the edges of the wings beside it, by the way round in degrees, in millimetres. */
const GUARD = through([[0, 648.5], [10, 634], [20, 620.5], [32, 604], [45, 586], [57, 567], [70, 551], [84, 541], [96, 536]]);
const WINGS = { front: [[36, 566], [40, 586], [54, 611], [70, 634], [88, 651]], back: [[80, 533], [93, 556], [104, 584], [102, 619], [88, 651]] };

/** Columns of the foot, from the front to the gold line and on to the back: shares of the way along the sole's edge, and of the way round the ankle. */
const AHEAD = [0, 0.035, 0.09, 0.18, 0.31, 0.47, 0.64, 0.82, 1], BEHIND = [0.13, 0.26, 0.39, 0.52, 0.65, 0.76, 0.86, 0.94, 1];
/** How far round the picture the gold line is, from 0 in front to 1 at the back, and the shares of it that have columns on the shaft, low and high. */
const LINE = 0.3;
const FEW = [0, 4, 8], MORE = [0, 2, 4, 6, 8];
const RISE = INSTEP.length - 1, UP = [0.2, 0.222, 0.244, 0.268, 0.294, 0.322, 0.35, 0.376, 0.4, 0.42, 0.44, 0.462, 0.484, 0.505, 0.525];

/**
 * Where everything lies in the picture, in shares of it: the boot unrolled, with its front in the middle, the guard, the
 * outer and the inner wing, the emblem, and spots of plain colour.
 */
export const PLACES = {
  boot: { left: 0, right: 0.75, low: 0.03, ankle: 0.27, high: 1, from: ANKLE, to: 0.5415 },
  guard: { left: 0.765, right: 0.995, low: 0.7, high: 0.995, from: 0.525, to: 0.6485, round: 100 },
  wings: [{ left: 0.765, right: 0.875, low: 0.45, high: 0.69 }, { left: 0.765, right: 0.875, low: 0.2, high: 0.44 }],
  emblem: { left: 0.885, right: 0.995, low: 0.5, high: 0.69 },
  heel: [0.81, 0.12], sole: [0.94, 0.14], welt: [0.94, 0.05], gold: [0.94, 0.4],
};
/** The guard's upper edge on the picture, from its point in front round to one side. */
export const RIM = [0, 5, 10, 15, 20, 26, 32, 38, 45, 51, 57, 63, 70, 77, 84, 90, 96].map((turn) => [lerp(PLACES.guard.left, PLACES.guard.right, 0.5 + turn / PLACES.guard.round / 2), lerp(PLACES.guard.low, PLACES.guard.high, (GUARD(turn) / 1000 - PLACES.guard.from) / (PLACES.guard.to - PLACES.guard.from))].map((x) => +x.toFixed(4)));

/** The way out from the middle of her leg, by the angle round from the front. */
const way = (round) => V(Math.sin(round), 0, -Math.cos(round));
/** The shaft at a height and a way round, with the ridge in front or without. */
function shaftAt(angle, y, ridge = true) {
  const h = y * 1000, front = (FRONT(h) + RIDGE(h)) / 1000, back = BACK(h) / 1000, wide = WIDE(h) / 1000, deep = (back - front) / 2, middle = V(MIDDLE(h) / 1000, y, (front + back) / 2), out = way(angle);
  const edge = degToRad(IVORY(h)), far = 1 / (Math.abs(out.x / wide) ** 2.15 + Math.abs(out.z / deep) ** 2.15) ** (1 / 2.15) + (ridge ? (RIDGE(h) / 1000) * Math.max(0, 1 - Math.abs(angle) / edge) : 0);
  return { middle, out, far, p: middle.clone().addScaledVector(out, far) };
}
/** Draws a point of her right leg in as far as it has to be to fit into the boot. */
export function intoBoot(p) {
  const { middle } = shaftAt(0, p.y), from = V(p.x - middle.x, 0, p.z - middle.z), room = shaftAt(Math.atan2(from.x, -from.z), p.y, false).far - 0.0028, far = from.length();
  if (far > room) p.copy(middle).addScaledVector(from, lerp(room / far, 1, smoothstep(p.y, 0.542, 0.575)));
}
/** The middle of her knee at a height, which the guard is laid out around. */
const kneeAt = (y) => V(MIDDLE(clamp(y * 1000, 70, 560)) / 1000, y, lerp((FRONT(540) + RIDGE(540) + BACK(540)) / 2000, -0.047, smoothstep(y, 0.53, 0.65)));
/** Draws a point of her right leg in where the guard covers it. */
export function behindGuard(p) {
  const middle = kneeAt(p.y), from = V(p.x - middle.x, 0, p.z - middle.z), turn = Math.abs(Math.atan2(from.x, -from.z)) * RAD2DEG;
  from.setLength(0.013 * smoothstep(GUARD(turn) / 1000 - p.y, 0.002, 0.03) * (1 - smoothstep(turn, 88, 104)));
  p.sub(from);
}

/**
 * `leg` finds her leg, in its leggings, on a line out from its middle: how far away it is, and the bones that hold it. `mirrored` gives
 * a mesh for her other side.
 */
export function makeBoots({ joint, leg, bones, mirrored }) {
  const ankle = joint('foot_r'), calf = bones.indexOf('calf_r'), foot = bones.indexOf('foot_r');

  // ---- The outside of the boot, as how far a place is from it, in metres ----
  const shaft = (p) => {
    const y = clamp(p.y * 1000, 70, 560), front = FRONT(y) / 1000, back = BACK(y) / 1000, wide = WIDE(y) / 1000, deep = (back - front) / 2;
    const at = Math.hypot(...[(p.x - MIDDLE(y) / 1000) / wide, (p.z - (front + back) / 2) / deep].map((x) => Math.abs(x) ** 1.08));
    return (at ** (1 / 1.08) - 1) * Math.min(wide, deep) + Math.max(0, 0.07 - p.y);
  };
  const upper = (p) => {
    const along = (HEEL - p.z) * 1000, s = clamp(along, 48, LONG - 0.4), low = UNDER(s) / 1000, high = OVER(s) / 1000 - low, wide = SOLE(s) / 1000, across = Math.abs(p.x - FOOT(s) / 1000) / wide, up = Math.max(0, p.y - low) / high;
    // It swells a little over the edge of the sole.
    const swell = 1 + 0.07 * Math.sin(clamp(up * 2.6, 0, 1) * Math.PI);
    const at = ((across / swell) ** 2.25 + up ** 2.1) ** (1 / 2.17);
    return (at - 1) * Math.min(wide, high) + Math.max(0, along - s, s - along) / 1000;
  };
  /** Both together, running into each other over the instep. */
  const away = (p) => {
    const a = shaft(p), b = upper(p), soft = 0.016, h = clamp(0.5 + (b - a) / (2 * soft), 0, 1);
    return lerp(b, a, h) - soft * h * (1 - h);
  };
  const slope = (p) => { const e = 0.0004; return V(away(V(p.x + e, p.y, p.z)) - away(V(p.x - e, p.y, p.z)), away(V(p.x, p.y + e, p.z)) - away(V(p.x, p.y - e, p.z)), away(V(p.x, p.y, p.z + e)) - away(V(p.x, p.y, p.z - e))).divideScalar(2 * e); };
  const settle = (p) => { for (let i = 0; i < 12; i++) { const g = slope(p); p.addScaledVector(g, -clamp(away(p), -0.01, 0.01) / Math.max(0.2, g.lengthSq())); } return p; };

  // ---- Bones ----
  /** The foot turns about her ankle. In front its leather bends higher up than at the heel. */
  const crease = V(0, 0.908, 0.418);
  const held = (p) => { const share = smoothstep(-p.clone().sub(ankle).dot(crease), -0.03, 0.026); return new Map([[calf, 1 - share], [foot, share]].filter(([, x]) => x > 0)); };
  /** Up at the knee the boot goes along with the leg inside it. */
  const holds = (p, y = p.y) => {
    const h = clamp(y * 1000, 300, 560), middle = V(MIDDLE(h) / 1000, y, (FRONT(h) + BACK(h)) / 2000), found = leg(middle, V(p.x - middle.x, 0, p.z - middle.z).normalize());
    return found.w;
  };

  // ---- The boot ----
  const { boot } = PLACES, across = (share, side) => lerp(boot.left, boot.right, 0.5 + (side * share) / 2);
  const share = (c) => (c <= 8 ? (c / 8) * LINE : lerp(LINE, 1, (c - 8) / 9));
  /** The points along half of the sole's edge, from the toe to the heel, each a share of the way along its part. */
  const rim = (() => {
    const path = Array.from({ length: 400 }, (_, i) => { const s = LONG * (0.5 + 0.5 * Math.cos((i / 399) * Math.PI)); return { s, x: SOLE(s) }; });
    const walk = (list) => { const long = [0]; list.slice(1).forEach((b, i) => long.push(long[i] + Math.hypot(b.s - list[i].s, b.x - list[i].x))); return (t) => { const goal = t * long.at(-1), k = clamp(long.findIndex((x) => x >= goal), 1, list.length - 1); return lerp(list[k - 1].s, list[k].s, (goal - long[k - 1]) / (long[k] - long[k - 1])); }; };
    const front = walk(path.filter(({ s }) => s >= TURN)), rear = walk(path.filter(({ s }) => s <= TURN));
    return [...AHEAD.map(front), ...BEHIND.map(rear)];
  })();
  const onSole = (s, side) => V((FOOT(s) + side * SOLE(s)) / 1000, UNDER(s) / 1000, HEEL - s / 1000);
  const angleAt = (c, y) => { const edge = degToRad(IVORY(y * 1000)); return c <= 8 ? (c / 8) * edge : lerp(edge, Math.PI, (c - 8) / 9); };

  const half = (side) => {
    const rows = [];
    // The foot: from the edge of the sole up to the ankle, laid onto its outside and evened out there.
    const net = Array.from({ length: RISE + 1 }, (_, r) => rim.map((s, c) => {
      const t = r / RISE, low = onSole(s, side), high = shaftAt(side * angleAt(c, ANKLE), ANKLE).p;
      if (r === 0) return low;
      if (r === RISE) return high;
      const p = low.clone().lerp(high, t);
      // Down the middle it follows the line of the instep, and up the back that of the heel.
      if (c === 0) return V(lerp(low.x, high.x, t), OVER(INSTEP[r]) / 1000, HEEL - INSTEP[r] / 1000);
      if (c === rim.length - 1) return V(lerp(low.x, high.x, t), p.y, BACK(p.y * 1000) / 1000);
      return settle(p);
    }));
    for (let k = 0; k < 24; k++) for (let r = 1; r < RISE; r++) for (let c = 1; c < rim.length - 1; c++) {
      const near = [net[r - 1][c], net[r + 1][c], net[r][c - 1], net[r][c + 1]].reduce((sum, p) => sum.add(p), V()).multiplyScalar(0.25);
      settle(net[r][c].lerp(near, 0.4));
    }
    net.forEach((row, r) => rows.push(row.map((p, c) => ({ p, w: held(p), c, uv: [across(share(c), side), lerp(boot.low, boot.ankle, r / RISE)] }))));
    // The shaft.
    for (const at of [...UP, Infinity]) rows.push([...(at < 0.39 ? FEW : MORE), 9, 10, 11, 12, 13, 14, 15, 16, 17].map((c) => {
      const turn = angleAt(c, Math.min(at, 0.54)), y = Math.min(at, topAt(turn)), end = at > 0.54 || y < at, { p } = shaftAt(side * angleAt(c, y), y);
      return { p, w: y < 0.3 ? held(p) : holds(p), c, end, uv: [across(share(c), side), lerp(boot.ankle, boot.high, (y - boot.from) / (boot.to - boot.from))] };
    }));
    // At the top it turns in and meets the leggings.
    rows.push(rows.at(-1).map((v) => {
      const { middle, out } = shaftAt(side * angleAt(v.c, v.p.y), v.p.y), found = leg(middle, out);
      return { ...v, p: middle.addScaledVector(out, found.far - 0.0008).add(V(0, -0.001, 0)), w: found.w };
    }));
    const verts = rows.flat(), faces = [], start = rows.reduce((list, row) => [...list, list.at(-1) + row.length], [0]);
    // Rows can have a different number of points: each new triangle goes on along the row that is behind.
    for (let r = 0; r + 1 < rows.length; r++) {
      const [a, b] = [rows[r], rows[r + 1]];
      let i = 0, j = 0;
      while (i + 1 < a.length || j + 1 < b.length) {
        const low = j + 1 === b.length || (i + 1 < a.length && a[i + 1].c + a[i].c <= b[j + 1].c + b[j].c), tri = low ? [start[r] + i, start[r] + i + 1, start[r + 1] + j] : [start[r] + i, start[r + 1] + j + 1, start[r + 1] + j];
        if (low) i++; else j++;
        const [p, q, s] = tri.map((n) => verts[n].p);
        if (V().subVectors(q, p).cross(V().subVectors(s, p)).length() > 1e-9) faces.push(side < 0 ? tri : [...tri].reverse());
      }
    }
    const made = { verts, faces };
    normals(made);
    return { ...made, rows };
  };
  const [outer, inner] = [half(1), half(-1)];
  // Both halves are lit as one, but for the ridge down the ivory, which stays sharp.
  outer.rows.forEach((row, r) => {
    const other = inner.rows[r];
    for (const c of [0, row.length - 1]) {
      const sharp = c === 0 ? smoothstep(row[c].p.y, POINT - 0.004, POINT + 0.002) : 0, n = row[c].n.clone().add(other[c].n).normalize();
      for (const v of [row[c], other[c]]) v.n = v.n.clone().lerp(n, 1 - sharp).normalize();
    }
  });

  // ---- The sole and the heel ----
  const rigid = new Map([[foot, 1]]), plain = (m, uv) => ({ ...m, verts: m.verts.map((v) => ({ ...v, uv })) });
  const sole = (() => {
    const loop = [...rim.map((s) => [s, 1]), ...rim.slice(1, -1).reverse().map((s) => [s, -1])], n = loop.length, verts = [], faces = [];
    for (const [down, inwards] of [[0, 0], [THICK, 0.0006]]) for (const [s, side] of loop) verts.push({ p: onSole(s, side).add(V(-side * inwards, -down, 0)), w: rigid });
    for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
    const under = verts.slice(n).map((v) => ({ ...v, p: v.p.clone() }));
    verts.push(...under);
    for (let i = 0; i + 1 < rim.length; i++) { const a = 2 * n + i, b = a + 1, left = (k) => 2 * n + ((n - k) % n); faces.push(i === 0 ? [b, left(1), a] : i + 2 === rim.length ? [b, left(i), a] : [b, left(i + 1), left(i), a]); }
    const made = { verts, faces };
    normals(made);
    // Its edge has a darker colour of its own.
    return { faces, verts: verts.map((v, i) => ({ ...v, uv: i < 2 * n ? PLACES.welt : PLACES.sole })) };
  })();
  const heel = (() => {
    const verts = [], faces = [], SIDES = 12, STEPS = 6;
    for (let r = 0; r <= STEPS; r++) for (let k = 0; k < SIDES; k++) {
      const down = (r / STEPS) ** 1.35, thin = (1 - down) ** 2.6, turn = (k / SIDES) * Math.PI * 2, corner = 1 / Math.max(Math.abs(Math.sin(turn)), Math.abs(Math.cos(turn))) ** 0.35;
      // It is hollowed out in front, where it runs into the sole, and its back leans in.
      const back = lerp(1.6, 12.5, 1 - (1 - down) ** 1.5), front = lerp(lerp(39.5, 31, 1 - thin), 29.5, down), wide = lerp(8, 19.6, thin) + 1.4 * (1 - down);
      const s = (front + back) / 2 - (Math.cos(turn) * corner * (front - back)) / 2, top = UNDER(clamp(s, 0.5, 60)) / 1000 - THICK + 0.0008;
      verts.push({ p: V(FOOT(20) / 1000 + (Math.sin(turn) * corner * wide) / 1000, lerp(top, 0.0004, down), HEEL - s / 1000), w: rigid });
      if (r < STEPS) faces.push([r * SIDES + k, (r + 1) * SIDES + k, (r + 1) * SIDES + ((k + 1) % SIDES), r * SIDES + ((k + 1) % SIDES)]);
    }
    // The tip is flat underneath.
    faces.push(Array.from({ length: SIDES }, (_, k) => verts.push({ ...verts[STEPS * SIDES + SIDES - 1 - k] }) - 1));
    const made = { verts, faces };
    normals(made);
    return plain(made, PLACES.heel);
  })();

  // ---- The guard over the knee ----
  /** A place on her knee, so far off her leggings. The bones are those a little lower down, so that the guard goes along with her shin. */
  const onKnee = (angle, y, lift) => {
    const middle = kneeAt(y), out = way(angle), found = leg(middle, out);
    return { p: middle.clone().addScaledVector(out, found.far + lift), n: out, w: holds(middle.clone().add(out), y - 0.022), leg: { p: middle.clone().addScaledVector(out, found.far - 0.0008), w: found.w } };
  };
  const spot = (place, u, v) => [lerp(place.left, place.right, u), lerp(place.low, place.high, v)];
  /** A sheet of points, given by rows, with one more row that closes it against her leggings if there is one. */
  const sheet = (rows, flip) => {
    const wide = rows[0].length, verts = rows.flat(), faces = [];
    for (let r = 0; r + 1 < rows.length; r++) for (let c = 0; c + 1 < wide; c++) { const a = r * wide + c, f = [a, a + 1, a + wide + 1, a + wide]; faces.push(flip ? f : f.reverse()); }
    const made = { verts, faces };
    normals(made);
    return made;
  };
  const guard = join(...[1, -1].map((side) => {
    const place = PLACES.guard, turns = [0, 14, 29, 45, 61, 78, 96], levels = [0, 0.3, 0.62, 1];
    const rows = levels.map((v) => turns.map((turn) => {
      const low = place.from, high = GUARD(turn) / 1000, y = lerp(low, high, v), stand = 0.0022 + 0.0052 * Math.max(0, 1 - turn / 46) + 0.001 * v;
      const at = onKnee(side * degToRad(turn), y, stand);
      // Its lowest part is tucked in behind the top of the boot.
      if (v === 0) at.p = shaftAt(side * degToRad(turn), y).p.addScaledVector(at.n, -0.0026);
      return { p: at.p, w: at.w, leg: at.leg, uv: spot(place, 0.5 + (side * turn) / place.round / 2, (y - place.from) / (place.to - place.from)) };
    }));
    rows.push(rows.at(-1).map((v) => ({ ...v, ...v.leg })));
    return sheet(rows, side < 0);
  }));

  // ---- The wings beside it, which run out to a point at her side ----
  const wings = [1, -1].map((side, i) => {
    const place = PLACES.wings[i], LEVELS = 6, WIDTH = 3, [front, back] = [WINGS.front, WINGS.back].map((list) => {
      const [turn, y] = [0, 1].map((k) => through(list.map((at, i) => [i / (list.length - 1), at[k]])));
      return (t) => [turn(t), y(t)];
    });
    const rows = Array.from({ length: LEVELS + 1 }, (_, r) => Array.from({ length: WIDTH + 1 }, (_, c) => {
      const t = r / LEVELS, a = front(t), b = back(t), u = c / WIDTH, turn = lerp(a[0], b[0], u);
      // Those between her knees are shorter, and lie closer to her.
      const y = lerp(0.535, lerp(a[1], b[1], u) / 1000, side > 0 ? 1 : 0.82), stand = 0.0016 + (side > 0 ? 0.0056 : 0.0008) * t ** 1.6 + 0.0014 * Math.sin(u * Math.PI) - 0.0045 * (1 - smoothstep(t, 0.15, 0.5)) * (1 - u);
      const at = onKnee(side * degToRad(turn), y, stand);
      if (side < 0) at.p.x = Math.max(at.p.x, 0.0036);
      return { p: at.p, w: at.w, uv: spot(place, u, t) };
    }));
    return sheet(rows, side < 0);
  });

  // ---- What the emblem lies on: a stiff diamond, folded down its middle, that stands clear of the boot and the guard ----
  const emblem = (() => {
    const place = PLACES.emblem, wide = 0.0305, [top, low, middle] = [0.579, 0.4705, 0.525], x = MIDDLE(525) / 1000, ray = new THREE.Ray(V(), V(0, 0, 1)), hit = V();
    const parts = [outer, inner, guard].flatMap(({ verts, faces }) => faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]].map((i) => verts[i].p))));
    /** How far in front everything below it reaches. */
    const front = (x, y) => { ray.origin.set(x, y, -0.5); return parts.reduce((least, [a, b, c]) => (ray.intersectTriangle(a, b, c, false, hit) ? Math.min(least, hit.z) : least), 0); };
    const corners = [V(x, top, front(x, top)), V(x, low, front(x, low)), V(x + wide, middle, front(x + wide, middle)), V(x - wide, middle, front(x - wide, middle))], N = 14;
    for (let k = 0; k < 40; k++) for (const third of [2, 3]) for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
      const shares = [i / N, j / N, 1 - (i + j) / N], held = [corners[0], corners[1], corners[third]], at = V();
      held.forEach((p, n) => at.addScaledVector(p, shares[n]));
      const short = at.z - (front(at.x, at.y) - 0.0016);
      if (short > 0) held.forEach((p, n) => { p.z -= (short * shares[n]) / shares.reduce((sum, s) => sum + s * s, 0); });
    }
    const w = holds(shaftAt(0, 0.527).p, 0.505), uv = [[0.5, 1], [0.5, 0], [1, (middle - low) / (top - low)], [0, (middle - low) / (top - low)]].map(([u, v]) => spot(place, u, v));
    const verts = [[0, 1, 2], [0, 3, 1]].flatMap((half) => half.map((n) => ({ p: corners[n].clone(), w, uv: uv[n] }))), faces = [[2, 1, 0], [5, 4, 3]];
    // Its edges go back to what is behind it.
    for (const [a, b] of [[0, 2], [2, 1], [1, 3], [3, 0]]) {
      const n = verts.length;
      for (const c of [a, b]) for (const back of [0, 0.007]) verts.push({ p: corners[c].clone().add(V((x - corners[c].x) * back * 12, 0, back)), w, uv: PLACES.gold });
      faces.push([n + 1, n + 3, n + 2, n]);
    }
    const made = { verts, faces };
    normals(made);
    return made;
  })();

  const right = join(outer, inner, sole, heel, guard, ...wings, emblem);
  return join(right, mirrored(right));
}

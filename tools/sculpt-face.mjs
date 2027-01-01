// Turns the base head into a stylised one, like a character from an animated film: a smooth face with
// wide tilted eyes, a small nose and full lips. The skull and neck keep their shape. Everything about the face
// is given in millimetres from the point between the eyes, with x towards her side and y up.
import * as THREE from 'three';
import { ball as egg, blend } from './clay.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const MM = 0.000972;
const bump = (x, width) => Math.exp(-((x / width) ** 2));

/** A smooth line through points given from top to bottom as [height, value]. */
function through(points) {
  const slope = points.map((_, i) => { const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return (y) => {
    if (y >= points[0][0]) return points[0][1];
    const i = points.findIndex(([h]) => h <= y);
    if (i < 0) return points.at(-1)[1];
    const [h0, v0] = points[i - 1], [h1, v1] = points[i], long = h1 - h0, t = (y - h0) / long;
    return v0 * (1 + 2 * t) * (1 - t) ** 2 + slope[i - 1] * long * t * (1 - t) ** 2 + v1 * t * t * (3 - 2 * t) + slope[i] * long * t * t * (t - 1);
  };
}
/** The same for points given from left to right. A line that starts in the middle of her face is level there, as the other half mirrors it. */
const along = (points) => through([...points].reverse().concat(points[0][0] ? [] : [[-points[1][0], points[1][1]]]));

// The lines below are measured off the front, side and three-quarter views of the head sheet.
/** Half the width of the face at each height, down to the chin. */
const outline = through([[30, 70], [6, 67], [-8, 64], [-20, 65], [-32, 61.8], [-44, 55.4], [-50, 52.4], [-55.9, 48.7], [-62.5, 43.7], [-68, 39.2], [-72.2, 35.3], [-77.7, 29.4], [-83.2, 23.8], [-88.4, 18.6], [-91.9, 11.4], [-96, 3]]);
/** How the face curves back from its middle to its sides: 2 and 2 is an ellipse, a higher first number is broader in front, a lower second one flatter beside the mouth. */
const broad = through([[-10, 2.6], [-30, 2.65], [-45, 2.65], [-60, 2.55], [-70, 2.42], [-80, 2.22], [-88, 2.05], [-92, 2]]);
const flat = through([[-10, 1.95], [-20, 1.95], [-30, 2.05], [-38, 2.2], [-46, 2.2], [-52, 2.05], [-60, 1.8], [-65, 1.58], [-70, 1.35], [-78, 1.18], [-86, 1.15], [-92, 1.3]]);
/** How far forward the middle of the face is below the eyes, without the nose and lips. */
const front = through([[0, 134.4], [-11.1, 134.6], [-21.2, 135.5], [-36.3, 136.3], [-48.5, 135.4], [-55, 134], [-60, 132], [-65, 129.7], [-70, 128], [-75, 126.8], [-80, 127.5], [-85.4, 127.7], [-88, 127.6], [-91, 126.8], [-96, 123]]);
/** How far forward the edge of the jaw is: it climbs from the chin to the corner under the ear, then goes up. */
const jaw = through([[-21.2, 40], [-47.5, 45], [-56, 56], [-62.5, 66], [-70, 76], [-75, 83], [-80.6, 90], [-85.8, 94.5], [-88.4, 98.6], [-94, 108], [-99, 118]]);
/** The underside of the chin in the middle: its height, from the front back to the throat. */
const beneath = through([[122, -97], [116, -95.3], [108, -93.2], [97, -89.2], [85, -86], [70, -83.9], [50, -82.8]]);
/** Her profile from the brow to the chin: how far forward the middle of her face is, with the nose and lips. */
const profile = through([[12, 141.3], [6, 139.8], [0, 138.2], [-5.9, 137], [-10.3, 137.3], [-14.7, 138.3], [-19.1, 140], [-23.4, 142.2], [-27.7, 144.8], [-32, 147.7], [-34.2, 149.1], [-36.4, 150.1], [-38.4, 150.4], [-40.6, 149.7], [-42.8, 147.5], [-45.1, 143.5], [-47.4, 139.7], [-49.6, 138], [-52, 137.5], [-54.5, 137.3], [-56.7, 137.9], [-58.9, 137.4], [-60.2, 135.8], [-61.3, 133.8], [-63.3, 133.4], [-65.5, 133.8], [-67.7, 133.4], [-69.9, 130.9], [-72.1, 128.3], [-74.3, 127], [-76.5, 126.3], [-78.7, 126.2], [-80.9, 126], [-83.1, 125.6], [-85.4, 125.1], [-87.6, 124.6], [-89.8, 123.4]]);
/** How far the root of the nose stands out between the eyes. */
const root = through([[24, 0], [10, 1.6], [2, 2.6], [-6, 2.7], [-13.1, 3.3], [-19.2, 4.9]]);
/** How far the forehead rounds out over the eyes, up to where her hair covers it. */
const forehead = through([[88, 0], [66, 4], [50, 6.4], [36, 7.2], [24, 7], [15, 5.6], [8, 3.8], [2, 1.4], [-4, 0]]);
/** The edges of the eyelids, from the inner corner to the outer one, which is the higher of the two. */
const UPPER = [[18.5, -7.4], [22, -4.3], [26, -1], [30, 1.7], [34.5, 3.6], [40, 4.6], [46, 4.9], [51, 4.8], [55.5, 4.3]];
const LOWER = [[18.5, -7.4], [22.5, -6.7], [28, -7.5], [35, -8.3], [41, -7.8], [46, -6.2], [50.5, -3], [53.5, 0.7], [55.5, 4.3]];
/** The dark line on the upper lid: its upper edge, and the wing that carries it past the outer corner. */
const LINER = [[18.5, -7.4], [21.5, -3.8], [25, 0.2], [30, 3.8], [35, 6.2], [40, 7.8], [45.5, 8.8], [51, 9.1], [57, 8.9], [63, 7.8]];
const WING = [[55.5, 4.3], [58.5, 5], [63, 7.4]];
/** The middle of each iris. */
const IRIS = [36.5, 0];
const LID = 80;
/**
 * The surface of the eye: where it is furthest forward, how far that is, and how round it is from side to side and
 * from top to bottom. It is furthest forward beside the nose and follows the face round from there. A rounder eye
 * that is furthest forward in its middle bulges when she is seen from three-quarters.
 */
const EYE = { x: 21, y: -1, front: 125.2, wide: 47, tall: 25 };

const curve = (points, count = LID) => new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal').getSpacedPoints(count).map((p) => [p.x, p.y]);
const upper = curve(UPPER), lower = curve(LOWER);
const contour = [...upper, ...lower.slice(1, -1).reverse()];

/** How far a point is from the edge of the eye, below zero inside it, the nearest place on that edge, and whether it is on the upper lid. */
function fromEye(x, y) {
  x = Math.abs(x);
  let best = Infinity, top = false, inside = false, edge;
  for (let i = 0, n = contour.length; i < n; i++) {
    const [ax, ay] = contour[i], [bx, by] = contour[(i + 1) % n];
    const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1);
    const near = [ax + t * (bx - ax), ay + t * (by - ay)], d = Math.hypot(x - near[0], y - near[1]);
    if (d < best) { best = d; edge = near; top = i < LID; }
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return { d: inside ? -best : best, edge: inside ? [x, y] : edge, top };
}

/** How far the face curves back beside the eyes. The brow over them is broad and reaches the hair. */
const bend = (x, y) => 16 * smoothstep(Math.abs(x), 38, 70) * (1 - below(y)) * (1 - smoothstep(y, -4, 14));
/** From 0 at the eyes to 1 where the cheeks, jaw and chin take their shape from the lines above. */
const below = (y) => smoothstep(-y, 8, 30);
const softMax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (h * h * k) / 4; };

/** Below zero inside the lower half of the face. z is how far forward. */
function lowerFace(x, y, z) {
  const wide = outline(y), corner = jaw(y);
  const side = (Math.sqrt((Math.abs(x) / wide) ** broad(y) + (Math.max(0, z - corner) / (front(y) - corner)) ** flat(y)) - 1) * wide;
  // Underneath, the edge of the jaw is higher than the middle, more so towards the throat.
  let edge = -94;
  for (let i = 0; i < 20; i++) edge = clamp(edge + (jaw(edge) - z) * 0.3, -94, -46);
  const under = lerp(beneath(z), edge, Math.min(1, Math.abs(x) / outline(edge)) ** 2);
  return softMax(side, under - y, 4.5);
}

/** How far the face stands out from its smooth base, but for the nose and lips. */
function relief(x, y) {
  const a = Math.abs(x);
  let out = forehead(y) * bump(a, lerp(22, 38, smoothstep(y, 8, 35)));
  // The brow is broad: beside the eyes it comes forward to meet the hair.
  out += 5.5 * bump(a - 61, 12) * smoothstep(y, -4, 20) * (1 - smoothstep(y, 22, 46));
  // Beside the nose the cheeks are further back, so that it stands on her face with clear sides.
  out -= 2.8 * bump(a - 15, 8) * smoothstep(-y, 12, 24) * (1 - smoothstep(-y, 40, 66));
  // The mouth stands out a little from the cheeks.
  out += 2.3 * bump(a, 13) * bump(y + 53, 7);
  // The cheekbones are the widest part of the face, below the eyes.
  out += 5 * bump(a - 47, 14) * bump(y + 27, 14);
  return out;
}

// ---- The nose and the lips ----
// They are solid shapes that melt into the face. Each is a function of x, y and how far forward, which gives the distance to its surface, below zero inside.
/** How round the front of the nose is at each height, and how much its sides lean: 0 is straight back, 1 is flat. */
const round = through([[0, 4.4], [-10, 3.6], [-18, 3.4], [-25, 4.1], [-31, 4.9], [-38, 5.2], [-42, 4.6], [-46, 3.2], [-50, 3]]);
const lean = through([[0, 0.75], [-10, 0.66], [-18, 0.56], [-26, 0.48], [-34, 0.42], [-40, 0.4], [-46, 0.35]]);
/** The nose without its wings. At every height it is a small circle in front and a larger one behind it, with straight sides from one to the other. */
function ridge(x, y, z) {
  const DEEP = 14, small = round(y), cos = lean(y), sin = Math.sqrt(1 - cos * cos), back = profile(y) - 6 * smoothstep(-y, 47, 52) - small - z, on = x * cos + back * sin;
  const d = on < 0 ? Math.hypot(x, back) - small : on > sin * DEEP ? Math.hypot(x, back - DEEP) - small - DEEP * cos : x * sin - back * cos - small;
  return d / Math.hypot(1, (profile(y + 0.3) - profile(y - 0.3)) / 0.6);
}
const wing = egg([4.9, -39.3, 134.2], [3.7, 5.4, 6.6], [-0.35, -0.25, 0]), nose = blend(5, ridge, wing);

/** Her mouth is this much wider than on her sheet, as Rabih likes it. The same number is in src/render/lips.ts. */
const WIDE = 1.14;
const across = (points) => along(points.map(([x, y]) => [x * WIDE, y]));
/** The lines of the mouth, from the middle to the corner: between the lips, and the outer edges of the upper lip, which has a bow, and of the lower one. */
const parting = across([[0, -60.8], [1.5, -60.65], [3, -60.25], [4.5, -59.95], [6.5, -59.75], [9, -59.7], [12, -59.7], [14.5, -59.65], [16.5, -59.4], [18.2, -59]]);
const over = across([[0, -56.5], [1.5, -56.25], [3, -55.85], [4.5, -55.85], [6, -56.1], [8, -56.7], [10, -57.3], [12, -57.9], [14.5, -58.4], [18.2, -58.1]]);
const under = across([[0, -69.4], [3, -69.2], [4.5, -68.8], [6, -68.1], [8, -66.9], [10, -65.2], [12, -63.3], [14, -61.7], [16, -60.6], [18.2, -59.6]]);
/** How far forward the line between the lips is. It follows the arch of her teeth. */
const arch = along([[0, 133.6], [5, 133], [8, 132], [11, 130.6], [14, 129.3], [16.5, 128], [18.2, 127], [23, 124]]);
/** The lips from the side: how far they stand out in front of that line, from the edge of the upper lip (1) over the line (0) to the edge of the lower one (-1). They flatten towards the corners. */
const lips = through([[1, 4.3], [0.8, 4.35], [0.55, 3.9], [0.3, 2.8], [0.12, 1.5], [0, 0], [-0.08, -0.5], [-0.2, -0.25], [-0.4, 0.15], [-0.6, 0.25], [-0.8, -0.2], [-1, -1.7]]);
const full = across([[0, 1], [4, 1], [8, 0.78], [11, 0.42], [14, 0.14], [17, 0.03], [19, 0]]);
/** The mouth, laid over the face around it. */
function mouth(x, y, face) {
  const out = x / WIDE, line = parting(x), up = Math.max(0.9, over(x) - line), down = Math.max(0.9, line - under(x)), at = y > line ? (y - line) / up : (y - line) / down;
  const beyond = Math.max(0, y > line ? y - line - up : line - down - y);
  // Towards the corners all of it slopes back as the cheeks do there, or a ledge would catch the light. Under the lower lip the skin dips.
  const slope = (y > line ? 0.34 : 0.5) * smoothstep(out, 8, 17), dip = y < line ? 0.9 * full(x) ** 1.5 + 0.42 * smoothstep(out, 4, 12) - slope : 0;
  const z = arch(x) + full(x) * lips(clamp(at, -1, 1)) + slope * clamp(y - line, -14, 10) - dip * Math.min(beyond, 8);
  const share = (1 - smoothstep(out, 13, 22)) * (1 - smoothstep(beyond, 0, 8));
  return lerp(face, z, share);
}

/** How far forward the skin is where the nose and lips stand on it, given how far forward it is without them. */
function features(x, y, bare) {
  // Between the eyes the root of the nose rises softly out of the face.
  const between = bare + root(y - 0.035 * Math.min(x, 9) ** 2) * (0.8 * Math.exp(-((x / 5) ** 2.2)) + 0.2 * bump(x, 12));
  if (x > 28 || y > -3 || y < -78) return y > -3 ? between : bare;
  bare = mouth(x, y, bare);
  const all = blend(lerp(7, 1.8, smoothstep(-y, 26, 38)), (_x, _y, z) => (z - bare) * 0.93, nose);
  let z = 156;
  for (let i = 0; i < 90; i++) {
    const d = all(x, y, z);
    if (d < 0.004) break;
    z -= Math.max(0.004, d * 0.95);
  }
  return lerp(between, z, smoothstep(-y, 4, 16));
}
/** How much is missing from her profile in the middle of her face at each height. It is measured once the smooth head is there. */
let missing = () => 0;
const mend = (x, y) => missing(y) * bump(x, y > -50 ? 4.5 : lerp(9, 18, smoothstep(-y, 66, 78)));

/** The eye under its lids, well behind the bridge of the nose. */
const arc = (away, radius) => radius - Math.sqrt(radius ** 2 - Math.min(Math.abs(away), radius * 0.95) ** 2);
const ball = (x, y) => EYE.front - arc(Math.abs(x) - EYE.x, EYE.wide) - arc(y - EYE.y, EYE.tall);

/** The socket the eye sits in, at a place outside the lids: how much of it is felt there, and how far forward the lids are. */
function socket(x, y) {
  const { d, edge, top } = fromEye(x, y), near = Math.max(0, d);
  // It is narrow towards the nose and the brow, and wide towards the cheek and the temple.
  const across = (Math.abs(x) - edge[0]) / (near || 1), up = (y - edge[1]) / (near || 1);
  const reach = (across < 0 ? 13 : 16) * across ** 2 + (up > 0 ? 14 : lerp(24, 14, smoothstep(edge[0], 36, 54))) * up ** 2;
  return { near, top, share: 1 - smoothstep(near, 0, reach || 1), level: ball(...edge) };
}

/** How far forward her skin is, given the smooth base of the head at that place. */
function skin(x, y, smooth) {
  const a = Math.abs(x), z = features(a, y, smooth + relief(x, y)) + mend(a, y);
  if (a > 80 || y > 30 || y < -44) return z;
  // The skin sinks from the bridge, the brow and the cheek to the lids.
  const { near, top, share, level } = socket(a, y);
  let sunk = (level - z) * share;
  // Away from the lids it is evened out, or a crease would run down from each corner of the eye.
  const even = smoothstep(near, 1, 6);
  if (even) sunk = lerp(sunk, [[-4, 0], [-2, 0], [2, 0], [4, 0], [0, -2.5], [0, 2.5]].reduce((sum, [i, j]) => { const s = socket(a + i, y + j); return sum + ((s.level - z) * s.share) / 6; }, 0), even);
  const lid = (top ? 0.9 * bump(near - 1.5, 3) - 0.6 * bump(near - 5.4, 1.8) : 0.4 * bump(near - 1, 2.2)) * smoothstep(a, 14, 27) * (1 - smoothstep(a, 48, 58));
  return z + sunk + lid;
}

/** How firmly a place on the face keeps its shape when the skin is evened out, as a power of ten: from loose on the open cheeks to firm at the lids and firmest at the nose and lips. */
function firm(x, y) {
  const a = Math.abs(x), lids = Math.abs(y) < 40 ? 1 - smoothstep(fromEye(x, y).d, 2, y > 0 ? 12 : 9) : 0;
  const low = smoothstep(-y, 24, 36), sides = 1 - smoothstep(a, lerp(5, 14, low), lerp(13, 20, low)), nose = sides * smoothstep(-y, -12, 2) * (1 - smoothstep(-y, 48, 54));
  const lips = (1 - smoothstep(a, 17, 27)) * smoothstep(-y, 51, 57) * (1 - smoothstep(-y, 70, 78));
  const chin = 0.2 * (1 - smoothstep(a, 4, 30)) * smoothstep(-y, 70, 80);
  return Math.max(lerp(-3.6, 0.6, Math.max(lids, nose, chin)), lerp(-3.6, 2, Math.max(nose * smoothstep(-y, 8, 18), lips)));
}

/** Angles from the first to the last one of a list, in steps that change along it as [angle, step] says. */
function spread(list) {
  const size = along(list), end = list.at(-1)[0], out = [list[0][0]];
  while (out.at(-1) < end) out.push(out.at(-1) + size(out.at(-1)));
  const [first, last] = [out[0], out.at(-1)];
  return out.map((at) => first + ((at - first) * (end - first)) / (last - first));
}

/**
 * Evens out the skin between the features, like a sheet of thin metal that is held at the firm places and only
 * leans on the shape elsewhere. Every point moves along its own direction. `hold` says how firmly it is held.
 */
function evenOut(points, faces, directions, hold) {
  const n = points.length, links = Array.from({ length: n }, () => new Map()), area = new Float64Array(n);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const [a, b, c, d] of faces) for (const t of [[a, b, c], [a, c, d], [a, b, d], [b, c, d]]) t.forEach((i, k) => {
    const j = t[(k + 1) % 3], l = t[(k + 2) % 3];
    e1.subVectors(points[j], points[i]);
    e2.subVectors(points[l], points[i]);
    const cross = e1.clone().cross(e2).length();
    if (cross < 1e-9) return;
    const w = clamp(e1.dot(e2) / cross, 0.02, 20) / 4;
    links[j].set(l, (links[j].get(l) ?? 0) + w);
    links[l].set(j, (links[l].get(j) ?? 0) + w);
    area[i] += cross / 12;
  });
  const free = hold.map((h) => h < Infinity), rows = links.map((m, i) => (free[i] || [...m.keys()].some((j) => free[j]) ? [...m] : null));
  /** How much the sheet is bent at each point. */
  const bent = (at) => rows.map((row, i) => { const out = new THREE.Vector3(); if (row) for (const [j, w] of row) out.addScaledVector(at(j), w).addScaledVector(at(i), -w); return out.divideScalar(area[i] || 1); });
  /** The same turned back into a push on every point along its direction. */
  const push = (curve) => {
    const out = new Float64Array(n), sum = Array.from({ length: n }, () => new THREE.Vector3());
    rows.forEach((row, i) => { if (row) for (const [j, w] of row) { sum[j].addScaledVector(curve[i], w); sum[i].addScaledVector(curve[i], -w); } });
    for (let i = 0; i < n; i++) if (free[i]) out[i] = sum[i].dot(directions[i]);
    return out;
  };
  const apply = (x) => { const moved = directions.map((d, i) => d.clone().multiplyScalar(x[i])), out = push(bent((i) => moved[i])); for (let i = 0; i < n; i++) if (free[i]) out[i] += hold[i] * area[i] * x[i]; return out; };
  const scale = rows.map((row, i) => { if (!row || !free[i]) return 1; let own = 0, total = 0; for (const [j, w] of row) { total += w; own += w * w / (area[j] || 1); } return own + total * total / (area[i] || 1) + hold[i] * area[i]; });
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const x = new Float64Array(n), rest = push(bent((i) => points[i])).map((v) => -v);
  let z = rest.map((v, i) => v / scale[i]), go = z.slice(), size = dot(rest, z);
  const start = size;
  for (let k = 0; k < 600 && size > start * 1e-9; k++) {
    const next = apply(go), step = size / dot(go, next);
    for (let i = 0; i < n; i++) { x[i] += step * go[i]; rest[i] -= step * next[i]; }
    z = rest.map((v, i) => v / scale[i]);
    const now = dot(rest, z);
    go = z.map((v, i) => v + (now / size) * go[i]);
    size = now;
  }
  return x;
}

export function sculptFace({ source, eyeLevel, cut, clip, loops, normals }) {
  const centre = new THREE.Vector3(0, eyeLevel - 0.035, -0.045);
  const across = (degrees) => (degrees * Math.PI) / 180;

  // Distance from the middle of the head to its surface in every direction.
  const COLUMNS = 120, ROWS = 90;
  const triangles = source.faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]].map((i) => source.verts[i].p)));
  const towards = (turn, tilt, out) => out.set(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), -Math.cos(turn) * Math.cos(tilt));
  const ray = new THREE.Ray(centre.clone()), hit = new THREE.Vector3();
  let table = Array.from({ length: ROWS + 1 }, (_, r) => Array.from({ length: COLUMNS }, (_, c) => {
    towards((c / COLUMNS) * Math.PI * 2, across(-89 + (r / ROWS) * 178), ray.direction);
    let far = 0;
    for (const [a, b, d] of triangles) if (ray.intersectTriangle(a, b, d, false, hit)) far = Math.max(far, hit.distanceTo(centre));
    return far || (cut - 0.01 - centre.y) / Math.min(-0.05, ray.direction.y);
  }));
  const at = (r, c) => table[clamp(r, 0, ROWS)][((c % COLUMNS) + COLUMNS) % COLUMNS];
  // The base face loses its features, and the ears go under her hair.
  for (let k = 0; k < 70; k++) {
    table = table.map((row, r) => row.map((value, c) => {
      const turn = Math.min(c, COLUMNS - c) * (360 / COLUMNS), tilt = -89 + (r / ROWS) * 178;
      const face = smoothstep(tilt, -48, -34) * smoothstep(-tilt, -48, -32) * smoothstep(-turn, -135, -115);
      const mean = (at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1) + (at(r, c) + at(r, -c)) * 2) / 8;
      return lerp(value, mean, k < 3 ? 1 : face);
    }));
  }
  const reach = (direction) => {
    const c = ((Math.atan2(direction.x, -direction.z) / (Math.PI * 2) + 1) % 1) * COLUMNS, r = clamp((((Math.asin(clamp(direction.y, -1, 1)) * 180) / Math.PI + 89) / 178) * ROWS, 0, ROWS);
    const r0 = Math.min(ROWS - 1, Math.floor(r)), c0 = Math.floor(c);
    return lerp(lerp(at(r0, c0), at(r0, c0 + 1), c - c0), lerp(at(r0 + 1, c0), at(r0 + 1, c0 + 1), c - c0), r - r0);
  };

  // Fit the outline of the face to the sheet.
  const direction = new THREE.Vector3();
  const widest = new Map();
  for (let r = 0; r <= 360; r++) for (let c = 0; c <= 90; c++) {
    towards(across(c), across(-89 + r / 2), direction);
    const p = direction.multiplyScalar(reach(direction)).add(centre), y = Math.round((p.y - eyeLevel) / MM / 3);
    widest.set(y, Math.max(widest.get(y) ?? 0, p.x / MM));
  }
  const ratio = (row) => { const y = clamp(row * 3, -90, 30); return clamp(outline(y) / (widest.get(Math.round(y / 3)) ?? 60), 0.75, 1.3); };
  const fit = (y, z) => {
    const row = y / 3, k = Math.floor(row);
    let sum = 0;
    for (let j = -2; j <= 3; j++) sum += lerp(ratio(k + j), ratio(k + j + 1), row - k) / 6;
    return lerp(1, sum, smoothstep(-z, -0.02, 0.03) * smoothstep(-y, -55, -20) * smoothstep(y, -112, -92));
  };
  /** The head in a direction, with the lower face shaped by the lines at the top of this file. */
  const shape = (turn, tilt) => {
    towards(turn, tilt, direction);
    const p = direction.clone().multiplyScalar(reach(direction));
    p.x *= fit((p.y + centre.y - eyeLevel) / MM, p.z);
    const long = p.length(), share = below((p.y + centre.y - eyeLevel) / MM) * smoothstep(-Math.abs(turn), across(-115), across(-85));
    if (!share) return long;
    // Follow the direction out to the edge of the lower face, or of the neck where that is further. This neck is slimmer than her
    // real one, so that the skin of the face ends inside it.
    let near = 0, far = 0.15, neck = 0;
    for (let i = 0; i < 16; i++) {
      const t = (near + far) / 2;
      if (lowerFace((direction.x * t) / MM, (centre.y + direction.y * t - eyeLevel) / MM, -(centre.z + direction.z * t) / MM) < 0) near = t; else far = t;
    }
    for (let t = 0; t < 0.15; t += 0.001) {
      const y = (centre.y + direction.y * t - eyeLevel) / MM, z = -(centre.z + direction.z * t) / MM;
      const up = smoothstep(y, -126, -92);
      if (y < -60 && (Math.abs(direction.x * t) / MM / 31) ** 2.2 + (Math.abs(z - lerp(-2, 22, up)) / lerp(27, 34, up)) ** 2.2 < 1) neck = t;
    }
    return lerp(long, softMax(near, neck, 0.012), share);
  };
  // One value per degree, from her middle to her side and from below to above, evened out a little.
  let shaped = Array.from({ length: 179 }, (_, r) => Array.from({ length: 181 }, (_, c) => shape(across(c), across(r - 89))));
  const value = (r, c) => shaped[clamp(r, 0, 178)][c < 0 ? -c : c > 180 ? 360 - c : c];
  for (let k = 0; k < 14; k++) shaped = shaped.map((row, r) => row.map((x, c) => (x * 4 + value(r - 1, c) + value(r + 1, c) + value(r, c - 1) + value(r, c + 1)) / 8));
  const radius = (turn, tilt) => {
    const c = clamp((Math.abs(turn) * 180) / Math.PI, 0, 180), r = clamp((tilt * 180) / Math.PI + 89, 0, 178), r0 = Math.floor(r), c0 = Math.floor(c);
    return lerp(lerp(value(r0, c0), value(r0, c0 + 1), c - c0), lerp(value(r0 + 1, c0), value(r0 + 1, c0 + 1), c - c0), r - r0);
  };
  /** The smooth base of the head in a direction, before the features are added. */
  const base = (turn, tilt) => towards(turn, tilt, new THREE.Vector3()).multiplyScalar(radius(turn, tilt)).add(centre);

  /** How far forward the smooth base is at a place on the face. */
  const depth = (x, y) => {
    let z = -0.06;
    for (let i = 0; i < 30; i++) {
      const p = new THREE.Vector3(x * MM, eyeLevel + y * MM - centre.y, z);
      z -= (radius(Math.atan2(p.x, -p.z), Math.asin(p.y / p.length())) - p.length()) * 0.8;
    }
    return z + centre.z + bend(x, y) * MM;
  };

  {
    missing = () => 0;
    const heights = Array.from({ length: 181 }, (_, i) => -i / 2), short = heights.map((y) => (profile(y) - skin(0, y, -depth(0, y) / MM)) * smoothstep(-y, 4, 12) * (1 - smoothstep(-y, 82, 90)));
    missing = (y) => { const i = clamp(-y * 2, 0, 179.999), k = Math.floor(i); return lerp(short[k], short[k + 1], i - k); };
  }

  /** How far the skin has come forward by evening it out, at a place on the face. */
  let settled = () => 0;
  /** How far forward her skin is at a place on the face. */
  const surface = (x, y) => skin(x, y, -depth(x, y) / MM) + settled(x, y);

  const nearest = (p) => {
    let best = Infinity, found;
    for (const v of source.verts) { const d = v.p.distanceToSquared(p); if (d < best) { best = d; found = v; } }
    return found.w;
  };
  const point = (p, w) => ({ p, w: w ?? nearest(p) });

  // The head itself: a net of points that is finest around the nose, eyes and mouth.
  const turns = spread([[0, 0.42], [9, 0.45], [14, 0.62], [20, 1], [34, 1.7], [64, 2.9], [110, 4.6], [180, 6]]), tilts = spread([[-89, 5], [-60, 3.2], [-44, 1.4], [-38, 1], [-26, 0.75], [-22, 0.48], [-10, 0.42], [4, 0.42], [9, 0.6], [16, 1], [24, 1.15], [34, 1.7], [50, 2.6], [89.9, 4.5]]);
  const columns = [...turns.slice(1).reverse().map((turn) => -turn), ...turns], U = columns.length - 1, R = tilts.length - 1;
  const verts = [], faces = [];
  for (let r = 0; r <= R; r++) for (let u = 0; u <= U; u++) {
    const p = base(across(columns[u]), across(tilts[r]));
    const x = p.x / MM, y = (p.y - eyeLevel) / MM;
    const smooth = -p.z / MM - bend(x, y);
    p.z = lerp(p.z, -skin(x, y, smooth) * MM, smoothstep(centre.z - p.z, 0.012, 0.04));
    verts.push(point(p));
    if (r < R && u < U) { const a = r * (U + 1) + u; faces.push([a, a + U + 1, a + U + 2, a + 1]); }
  }
  // Even out the skin. In front it moves straight forward and back, at the sides and under the chin in and out.
  {
    const at = verts.map(({ p }) => new THREE.Vector3(p.x, p.y - eyeLevel, p.z).divideScalar(MM));
    const middle = new THREE.Vector3(0, centre.y - eyeLevel, centre.z).divideScalar(MM), forward = new THREE.Vector3(0, 0, -1);
    const directions = at.map((p) => forward.clone().lerp(p.clone().sub(middle).normalize(), Math.max(smoothstep(Math.abs(p.x), 42, 64), smoothstep(-p.y, 66, 86), smoothstep(p.y, 34, 60))).normalize());
    // Loosely held, the skin loses every bump narrower than about 50 mm and keeps the larger shape.
    const hold = at.map((p, i) => {
      const u = i % (U + 1);
      if (p.z > -28 || p.y < -100 || p.y > 74 || u < 2 || u > U - 2 || i < (U + 1) * 3) return Infinity;
      const edge = Math.max(smoothstep(p.z, -52, -30), smoothstep(-p.y, 90, 99), smoothstep(p.y, 40, 70));
      return 10 ** Math.max(lerp(-3.6, 0.6, edge), firm(p.x, p.y));
    });
    const moved = evenOut(at, faces, directions, hold);
    const cells = new Map(), cell = (x, y) => `${Math.floor(x / 4)},${Math.floor(y / 4)}`;
    faces.forEach((f, k) => {
      if (at[f[0]].z > -60) return;
      const xs = f.map((i) => at[i].x), ys = f.map((i) => at[i].y);
      for (let x = Math.floor(Math.min(...xs) / 4); x <= Math.floor(Math.max(...xs) / 4); x++) for (let y = Math.floor(Math.min(...ys) / 4); y <= Math.floor(Math.max(...ys) / 4); y++) {
        const key = `${x},${y}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(k);
      }
    });
    settled = (x, y) => {
      for (const k of cells.get(cell(x, y)) ?? []) {
        const [a, b, c, d] = faces[k];
        for (const [i, j, l] of [[a, b, c], [a, c, d]]) {
          const [p, q, o] = [at[i], at[j], at[l]], all = (q.y - o.y) * (p.x - o.x) + (o.x - q.x) * (p.y - o.y);
          const s = ((q.y - o.y) * (x - o.x) + (o.x - q.x) * (y - o.y)) / all, t = ((o.y - p.y) * (x - o.x) + (p.x - o.x) * (y - o.y)) / all;
          if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) return s * moved[i] + t * moved[j] + (1 - s - t) * moved[l];
        }
      }
      return 0;
    };
    verts.forEach((v, i) => { v.p.addScaledVector(directions[i], moved[i] * MM); });
  }
  const head = clip({ verts, faces }, (p) => {
    const x = p.x / MM, y = (p.y - eyeLevel) / MM;
    const eye = p.z < centre.z && Math.abs(y) < 30 ? fromEye(x, y).d * MM : 1;
    return Math.min(eye, p.y - cut);
  });
  // Cutting the eyes out leaves their edge uneven, so it is laid back on the line of the lids.
  for (const v of head.verts) {
    const x = v.p.x / MM, y = (v.p.y - eyeLevel) / MM;
    if (v.p.z < centre.z && Math.abs(y) < 20 && Math.abs(fromEye(x, y).d) < 0.05) v.p.z = -surface(x, y) * MM;
  }
  normals(head);
  // Around the eyes the light follows the true shape, not the net, whose cut edge is uneven there.
  for (const v of head.verts) {
    const x = v.p.x / MM, y = (v.p.y - eyeLevel) / MM;
    if (v.p.z > centre.z || Math.abs(y) > 34 || Math.abs(x) > 72) continue;
    const wide = lerp(7, 17, smoothstep(y, -8, 3)), share = 1 - smoothstep(fromEye(x, y).d, wide / 2, wide);
    if (share) v.n.lerp(new THREE.Vector3(surface(x - 0.7, y) - surface(x + 0.7, y), surface(x, y - 0.7) - surface(x, y + 0.7), -1.4).normalize(), share).normalize();
  }
  // The seam at the back of the head shares its direction of light.
  for (const v of head.verts) if (Math.abs(v.p.x) < 1e-5) { v.n.x = 0; v.n.normalize(); }

  // Eyelids have thickness: a rim runs back from the edge.
  const rim = { verts: [], faces: [] };
  for (const loop of loops(head).filter((l) => l.every((v) => Math.abs(v.p.x) > 10 * MM && Math.abs(v.p.y - eyeLevel) < 14 * MM && v.p.z < centre.z))) {
    const first = rim.verts.length, n = loop.length;
    loop.forEach((v, i) => {
      const back = v.p.clone().add(new THREE.Vector3(-Math.sign(v.p.x) * 1.5 * MM, 0, 5 * MM));
      rim.verts.push(point(v.p.clone(), v.w), point(back, v.w));
      const a = first + i * 2, b = first + ((i + 1) % n) * 2;
      rim.faces.push([b, a, a + 1, b + 1]);
    });
  }
  normals(rim);

  // The eyes are a little behind the lids, with a gentle dome over each iris.
  const eyes = { verts: [], faces: [] }, lashes = { verts: [], faces: [] };
  for (const side of [-1, 1]) {
    const first = eyes.verts.length, N = 34;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = lerp(13, 63, i / N), y = lerp(-14, 13, j / N);
      const dome = 1.1 * bump(Math.hypot(x - IRIS[0], y - IRIS[1]), 11);
      eyes.verts.push(point(new THREE.Vector3(side * x * MM, eyeLevel + y * MM, (1.4 - dome - ball(x, y)) * MM)));
      const a = first + j * (N + 1) + i;
      if (i < N && j < N && fromEye(x, y).d < 5) eyes.faces.push(side > 0 ? [a, a + N + 1, a + N + 2, a + 1] : [a, a + 1, a + N + 2, a + N + 1]);
    }
    const put = (x, y, lift) => lashes.verts.push(point(new THREE.Vector3(side * x * MM, eyeLevel + y * MM, -(surface(x, y) + lift) * MM))) - 1;
    // The dark line lies along the lid, thickest over the outer half, and runs out into the wing.
    const low = [...upper, ...curve(WING, 16).slice(1)], high = curve(LINER, low.length - 1);
    const rows = [[-0.08, 0.3], [0.12, 0.8], [0.55, 0.8], [1, 0.3]];
    low.forEach(([x, y], i) => {
      const flat = 1 - 0.6 * smoothstep(x, 44, 56);
      const at = rows.map(([k, lift]) => put(lerp(x, high[i][0], k), lerp(y, high[i][1], k), lift * flat));
      if (i) for (let k = 1; k < rows.length; k++) lashes.faces.push([at[k - 1] - rows.length, at[k - 1], at[k], at[k] - rows.length]);
    });
    /** One lash: two thin blades across each other, on a curve from the lid towards its bend and on to its tip. */
    const lash = (root, towards, tip, wide) => {
      const along = [0, 0.3, 0.6].map((t) => root.map((v, k) => v * (1 - t) ** 2 + towards[k] * 2 * t * (1 - t) + tip[k] * t * t));
      for (const [w, h] of [[wide, 0], [0, wide]]) {
        const at = along.map(([x, y, lift], i) => [-1, 1].map((k) => put(x + k * w * (1 - i * 0.25), y + k * h * (1 - i * 0.25), lift)));
        lashes.faces.push(...[0, 1].map((i) => [at[i][0], at[i][1], at[i + 1][1], at[i + 1][0]]), [...at[2], put(...tip)]);
      }
    };
    // The upper lashes curl forward and up. They get shorter towards the outer corner, where they would break the line of her face.
    for (let k = 0; k < 10; k++) {
      const t = 0.26 + k * 0.062, [x, y] = upper[Math.round(t * LID)], long = (k % 2 ? 1 : 1.25) * (1 - 0.65 * smoothstep(t, 0.5, 0.82));
      lash([x, y + 0.5, 0.5], [x + 0.8 * long, y + 0.4, 3.4 * long], [x + 2 * long, y + 3.6 * long, 4.6 * long], 0.2);
    }
    // The lower ones are fine and lie against her cheek, only below the outer half of the eye.
    for (let k = 0; k < 11; k++) {
      const t = 0.56 + k * 0.036, i = Math.round(t * LID), [x, y] = lower[i], [bx, by] = lower[i + 2];
      const turn = Math.atan2(by - y, bx - x) - 0.95, long = (k % 2 ? 2.1 : 2.9) * smoothstep(t, 0.48, 0.7);
      const cos = Math.cos(turn) * long, sin = Math.sin(turn) * long;
      lash([x, y, 0.2], [x + cos * 0.5, y + sin * 0.7, 0.4], [x + cos * 1.05, y + sin * 0.9, 0.4], 0.18);
    }
  }
  for (const m of [eyes, lashes]) normals(m);
  for (const v of eyes.verts) if (v.n.z > 0) v.n.negate();
  const first = head.verts.length;
  head.verts.push(...rim.verts);
  head.faces.push(...rim.faces.map((f) => f.map((i) => i + first)));
  return {
    head, eyes, lashes,
    irises: [-1, 1].map((side) => new THREE.Vector3(side * IRIS[0] * MM, eyeLevel + IRIS[1] * MM, -ball(...IRIS) * MM)),
    mouth: eyeLevel - 60.1 * MM,
  };
}

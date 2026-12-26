// The eyes of Kestrel's bird form: her own almond shape, dark winged line, violet lids and lashes, laid onto the side of
// its head. The opening is taller than hers, so that the iris still shows from afar.
import * as THREE from 'three';
import { join, normals } from './mesh.mjs';
import { hex, mix, V } from './tusk-parts.mjs';

const { lerp, smoothstep } = THREE.MathUtils;

/** A step of the drawing, about a millimetre as in tools/sculpt-face.mjs: x from the beak towards the back of the head, y up, 0 the middle of the iris. */
const UNIT = 0.00108;
/** The edges of the lids from the inner corner outwards. The upper one matches src/render/face.ts. */
const UPPER = [[-18, -7.4], [-14.5, -2.5], [-10.5, 1.8], [-6.5, 5], [-2, 7], [3.5, 7.8], [9.5, 7.4], [14.5, 6.2], [19, 4.3]];
const LOWER = [[-18, -7.4], [-14, -7.9], [-8.5, -9.4], [-1.5, -10.4], [4.5, -9.9], [9.5, -7.9], [14, -4], [17, 0.2], [19, 4.3]];
/** The dark line on the upper lid: its upper edge, and the wing that carries it past the outer corner. */
const LINER = [[-18, -7.4], [-15, -1.8], [-11.5, 2.6], [-6.5, 6.9], [-1.5, 9.5], [3.5, 11], [9, 11.4], [14.5, 11.1], [20.5, 10.4], [28, 9.6]];
const WING = [[19, 4.3], [22.5, 5.6], [28, 9.4]];
/** The edges of the slim brow. */
const BROW = [[[-21, 9.5], [-18.5, 13.6], [-13.5, 18], [-7, 21.2], [1, 23], [10, 23.6], [20, 23], [31, 21]], [[-21, 9.5], [-15.5, 12.4], [-9.5, 15.8], [-3, 18.6], [4, 20.5], [12, 21.8], [21, 22.1], [31, 21]]];
/** How much of the picture of an eye is one step: the 43 across that src/render/face.ts gives it. */
const PICTURE = 43;
/** How round the eyeball is and how far it stands out of the head, in steps. */
const ROUND = 31, OUT = 3.4;
/** How far the bare skin of the lids reaches from the opening. The upper lid is wider, up to so many times. */
const BARE = 8, HOOD = 1.45;

const LINE = hex(0x0c0c1e), LID = hex(0x968ab2), DUSK = hex(0x2f2a48), PINK = hex(0x9e6a6e), PALE = hex(0xb9a9c4), BLUE = hex(0x15299a);

const COUNT = 40;
const curve = (points, count = COUNT) => new THREE.CatmullRomCurve3(points.map(([x, y]) => V(x, y, 0)), false, 'centripetal').getSpacedPoints(count).map((p) => [p.x, p.y]);
const upper = curve(UPPER), lower = curve(LOWER);
const contour = [...upper, ...lower.slice(1, -1).reverse()];

/** How far a place in the drawing is outside the opening. It is below zero inside. */
function outside(x, y) {
  let best = Infinity, inside = false;
  contour.forEach(([bx, by], i) => {
    const [ax, ay] = contour.at(i - 1), dx = bx - ax, dy = by - ay;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    if (ay > y !== by > y && x < ax + ((y - ay) / dy) * dx) inside = !inside;
  });
  return inside ? -best : best;
}

/**
 * Both eyes of a head. `middle` is a place near the right one, `look` where it looks, and `coat` gives the head's colour
 * at a place. Also gives how far a place is `from` them, and where the feathers `around` the right one grow.
 */
export function birdEyes(head, middle, look, coat) {
  const out = look.clone().normalize(), up = V(0, 1, 0).addScaledVector(out, -out.y).normalize(), back = V().crossVectors(up, out).normalize();
  if (back.z < 0) back.negate();
  const at = (x, y, h) => middle.clone().addScaledVector(back, x * UNIT).addScaledVector(up, y * UNIT).addScaledVector(out, h * UNIT);
  /** How high the head is at a place in the drawing. */
  const skull = (x, y) => {
    let low = -40, high = 25;
    for (let i = 0; i < 24; i++) { const h = (low + high) / 2, p = at(x, y, h); if (head(p.x, p.y, p.z) < 0) low = h; else high = h; }
    return low;
  };
  const front = skull(0, 0) + OUT;
  const ball = (x, y) => Math.max(front - ROUND + Math.sqrt(Math.max(ROUND * ROUND - x * x - y * y, 0)), skull(x, y) + 0.5);
  /** The lids lie over the ball and run out onto the head. */
  const lid = (x, y) => { const a = skull(x, y), b = ball(x, y), k = 3, t = Math.max(k - Math.abs(a - b), 0); return Math.max(a, b) + (t * t) / (4 * k); };

  /** Where a place of the head is in the drawing of the eye on its side. */
  const place = (p) => { const d = V(Math.abs(p.x), p.y, p.z).sub(middle); return [d.dot(back) / UNIT, d.dot(up) / UNIT, d.dot(out)]; };
  /** How far a place of the head is from the opening. */
  const from = (p) => { const [x, y, h] = place(p); return h < -0.03 || Math.hypot(x, y) > 45 ? Infinity : outside(x, y); };

  const balls = { verts: [], faces: [] }, lids = { verts: [], faces: [] };
  const COLUMNS = 28, ROWS = 10;
  for (let i = 0; i <= COLUMNS; i++) for (let j = 0; j <= ROWS; j++) {
    const k = Math.round((i / COLUMNS) * COUNT), t = lerp(-0.12, 1.12, j / ROWS), x = lerp(lower[k][0], upper[k][0], t), y = lerp(lower[k][1], upper[k][1], t);
    balls.verts.push({ p: at(x, y, ball(x, y)), uv: [x / PICTURE, y / PICTURE] });
    const a = i * (ROWS + 1) + j;
    if (i < COLUMNS && j < ROWS) balls.faces.push([a, a + ROWS + 1, a + ROWS + 2, a + 1]);
  }

  // The lids: rings around the opening, from its edge out to the feathers.
  const RINGS = [-0.5, 0, 0.55, 0.75, 2, 3.6, 5.2, 5.5, 5.8, BARE, BARE + 3], FOLD = 5.5;
  contour.forEach(([x, y], i) => {
    const [ax, ay] = contour.at(i - 1), [bx, by] = contour[(i + 1) % contour.length], long = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / long, ny = (bx - ax) / long, above = i <= COUNT, t = smoothstep(x, -14, 18);
    const hood = above ? lerp(1, HOOD, Math.sin((i / COUNT) * Math.PI)) : 1;
    RINGS.forEach((d, k) => {
      const far = d > 0.75 ? d * hood : d, px = x + nx * far, py = y + ny * far, lift = d < 0 ? -0.6 : d > BARE ? -1.5 : lerp(0.7, 0.3, d / BARE);
      const p = at(px, py, (d < 0 ? ball(px, py) : lid(px, py)) + lift);
      const skin = above ? mix(LID, DUSK, 0.6 * t) : mix(PALE, DUSK, 0.75 * smoothstep(x, 4, 18));
      const c = d <= 0.55 ? (above ? LINE : mix(PINK, LINE, 0.25 + 0.75 * smoothstep(x, 2, 14))) : mix(d === FOLD && above ? mix(skin, DUSK, 0.8 * smoothstep(x, -17, -2)) : skin, coat(p), smoothstep(d, above ? 5 : 2, BARE));
      lids.verts.push({ p, c });
      const a = i * RINGS.length + k, b = ((i + 1) % contour.length) * RINGS.length + k;
      if (k + 1 < RINGS.length) lids.faces.push([a, b, b + 1, a + 1]);
    });
  });

  const put = (x, y, lift, c = LINE) => lids.verts.push({ p: at(x, y, lid(x, y) + lift), c }) - 1;
  // The dark line lies along the upper lid, thickest over the outer half, and runs out into the wing.
  const low = [...upper, ...curve(WING, 10).slice(1)], high = curve(LINER, low.length - 1);
  const across = [[-0.06, 0.5], [0.12, 1.5], [0.6, 1.5], [1, 0.5]];
  low.forEach(([x, y], i) => {
    const row = across.map(([k, lift]) => put(lerp(x, high[i][0], k), lerp(y, high[i][1], k), lift));
    if (i) for (let k = 1; k < row.length; k++) lids.faces.push([row[k - 1] - across.length, row[k - 1], row[k], row[k] - across.length]);
  });
  const [ridge, foot] = BROW.map((edge) => curve(edge, 24));
  ridge.forEach(([x, y], i) => {
    const [a, b] = foot[i], row = [[0, 0.6], [0.3, 2.4], [0.7, 2.4], [1, 0.6]].map(([k, lift]) => put(lerp(x, a, k), lerp(y, b, k), lift, BLUE));
    if (i) for (let k = 1; k < 4; k++) lids.faces.push([row[k - 1] - 4, row[k - 1], row[k], row[k] - 4]);
  });
  /** One lash: two thin blades across each other, on a curve from the lid towards its bend and on to its tip. */
  const lash = (root, bend, tip, wide) => {
    const along = [0, 0.3, 0.65].map((t) => root.map((v, k) => v * (1 - t) ** 2 + bend[k] * 2 * t * (1 - t) + tip[k] * t * t));
    for (const [w, h] of [[wide, 0], [0, wide]]) {
      const row = along.map(([x, y, lift], i) => [-1, 1].map((k) => put(x + k * w * (1 - i * 0.25), y + k * h * (1 - i * 0.25), lift)));
      lids.faces.push(...[0, 1].map((i) => [row[i][0], row[i][1], row[i + 1][1], row[i + 1][0]]), [...row[2], put(...tip)]);
    }
  };
  // The upper lashes curl out from the dark line and sweep back, longest over the outer corner.
  for (let k = 0; k < 9; k++) {
    const t = 0.27 + k * 0.088, i = Math.round(t * COUNT), [ax, ay] = upper[i], [bx, by] = high[Math.round(t * COUNT)], x = lerp(ax, bx, 0.6), y = lerp(ay, by, 0.6);
    const long = lerp(7.5, 14, smoothstep(t, 0.25, 0.95)) * (k % 2 ? 0.84 : 1), way = lerp(1.45, 0.5, t), cos = Math.cos(way) * long, sin = Math.sin(way) * long;
    lash([x, y, 1.2], [x + cos * 0.65, y + sin * 0.3, 1.2 + long * 0.42], [x + cos, y + sin, 1.5 + long * 0.42], 0.72);
  }
  // The lower ones are fine, below the outer half of the eye.
  for (let k = 0; k < 8; k++) {
    const t = 0.46 + k * 0.062, i = Math.round(t * COUNT), [x, y] = lower[i], [bx, by] = lower[i + 2];
    const way = Math.atan2(by - y, bx - x) - 1, long = (k % 2 ? 3.2 : 4.4) * smoothstep(t, 0.3, 0.6);
    lash([x, y, 0.5], [x + Math.cos(way) * long * 0.5, y + Math.sin(way) * long * 0.7, 1.6], [x + Math.cos(way) * long * 1.05, y + Math.sin(way) * long, 1.6], 0.4);
  }

  /** Where the small feathers around the right eye grow, and which way they lie. */
  const around = Array.from({ length: 30 }, (_, k) => {
    const i = Math.round((k / 30) * contour.length), [ax, ay] = contour.at(i - 1), [bx, by] = contour[(i + 1) % contour.length], long = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / long, ny = (bx - ax) / long, far = BARE * (i <= COUNT ? lerp(1, HOOD, Math.sin((i / COUNT) * Math.PI)) : 1) + 0.5;
    const spot = (d, lift) => { const x = contour[i][0] + nx * d, y = contour[i][1] + ny * d; return at(x + (d - far) * 0.9, y, lid(x, y) + lift); };
    const p = spot(far, 0);
    return { p, along: spot(far + 6, 1.5).sub(p).normalize(), up: out };
  });

  for (const m of [balls, lids]) {
    normals(m);
    for (const v of m.verts) if (v.n.dot(out) < 0) v.n.negate();
  }
  /** The same for the other side, with its half of the picture. */
  const both = (m) => join(...[1, -1].map((s) => ({
    verts: m.verts.map(({ p, n, c, uv }) => ({ p: V(s * p.x, p.y, p.z), n: V(s * n.x, n.y, n.z), ...(c && { c }), ...(uv && { uv: [0.5 - s * (0.25 + uv[0] / 2), 0.5 + uv[1]] }) })),
    faces: s < 0 ? m.faces : m.faces.map((f) => [...f].reverse()),
  })));
  return { eyes: both(balls), lids: both(lids), from, around };
}

// Turns the base head into a stylised one, like a character from an animated film: a smooth face with
// wide tilted eyes, a small nose and full lips. The skull and neck keep their shape. Everything about the face
// is given in millimetres from the point between the eyes, with x towards her side and y up.
import * as THREE from 'three';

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
// The lines below are measured off the front and side views of the head sheet.
/** Half the width of the face at each height, down to the chin. */
const outline = through([[30, 70], [0, 69], [-20, 66], [-34, 61], [-46, 55.5], [-54, 50.5], [-61, 43.5], [-65, 39], [-70, 33], [-76, 25.5], [-82, 19], [-88, 12], [-94, 7]]);
/** How far forward the middle of the face is below the eyes, without the nose and lips. */
const front = through([[0, 134.4], [-10, 134.6], [-20, 135.5], [-35, 136.3], [-47, 135.4], [-58, 132.5], [-68, 128.9], [-74, 127.2], [-80, 126.2], [-86, 125.4], [-94, 123.5]]);
/** How far forward the edge of the jaw is: it climbs from the chin to the corner under the ear, then goes up. */
const jaw = through([[-20, 40], [-46, 45], [-58, 50], [-66, 58], [-78, 82], [-91, 108], [-96, 118]]);
/** How far the nose stands out, from the brow to the lip: a gentle dip, then a small tip that turns up. */
const nose = through([[24, 0], [10, 1.6], [2, 2.6], [-5, 2.7], [-12, 3.3], [-18, 4.9], [-24.5, 8.1], [-31, 12], [-35.4, 13.7], [-37.8, 13.4], [-40, 11.8], [-42, 9], [-44, 4.6], [-46.4, 1.3], [-49, 0]]);
/** The eyelids, from the inner corner to the outer one. */
const UPPER = [[19, -6.3], [23, -1.4], [27.5, 2.2], [33, 4.4], [39, 5.1], [46, 4.9], [52.5, 3.8], [57, 2]];
const LOWER = [[19, -6.3], [27, -7.7], [36, -8.6], [44, -8], [50.5, -5.3], [55, -1.4], [57, 2]];
/** The middle of each iris. */
const IRIS = [36.5, -0.8];
const LID = 80;

const curve = (points) => new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal').getSpacedPoints(LID).map((p) => [p.x, p.y]);
const upper = curve(UPPER), lower = curve(LOWER);
const contour = [...upper, ...lower.slice(1, -1).reverse()];

/** How far a point is from the edge of the eye, below zero inside it, and whether the upper lid is the nearest. */
function fromEye(x, y) {
  x = Math.abs(x);
  let best = Infinity, top = false, inside = false;
  for (let i = 0, n = contour.length; i < n; i++) {
    const [ax, ay] = contour[i], [bx, by] = contour[(i + 1) % n];
    const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1);
    const d = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
    if (d < best) { best = d; top = i < LID; }
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return { d: inside ? -best : best, top };
}

/** How far the face curves back towards the temples. */
const bend = (x, y) => 11 * smoothstep(Math.abs(x), 16, 70) ** 1.4 * (1 - below(y));
/** From 0 at the eyes to 1 where the cheeks, jaw and chin take their shape from the lines above. */
const below = (y) => smoothstep(-y, 14, 36);
const softMax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (h * h * k) / 4; };

/** Below zero inside the lower half of the face. z is how far forward. */
function lowerFace(x, y, z) {
  const wide = outline(y), corner = jaw(y);
  const side = (Math.sqrt((Math.abs(x) / wide) ** 2.6 + (Math.max(0, z - corner) / (front(y) - corner)) ** 2) - 1) * wide;
  // Underneath, the edge of the jaw is higher than the middle, more so towards the throat.
  let edge = -91;
  for (let i = 0; i < 20; i++) edge = clamp(edge + (jaw(edge) - z) * 0.3, -91, -46);
  const under = lerp(-91 + 5 * smoothstep(-z, -108, -50), edge, Math.min(1, Math.abs(x) / outline(edge)) ** 2);
  return softMax(side, under - y, 7);
}

/** How far the face stands out from its smooth base. */
function relief(x, y) {
  const a = Math.abs(x);
  let out = 0;
  // A slim bridge that opens into a small round tip, with soft wings beside it.
  const tip = smoothstep(-y, 16, 36);
  out += nose(y - 0.035 * Math.min(a, 9) ** 2) * (0.8 * Math.exp(-((a / lerp(5, 7, tip)) ** 2.2)) + 0.2 * bump(a, 12));
  out += 5 * bump(a - 7.6, 3.2) * bump(y + 38, 4.6);
  // The mouth stands out a little from the cheeks.
  out += 2.3 * bump(a, 14) * bump(y + 49.5, 7) - 0.8 * bump(a, 12) * bump(y + 69, 4);
  // The groove over the lips, the lips, and the hollow under them.
  out -= 0.8 * bump(a, 2.2) * bump(y + 49.5, 4);
  const line = -58.6 + 0.0016 * a * a;
  out += 2.6 * bump(a - 2.6, 9) * bump(y - line - 3.2, 2.7) + 3.8 * bump(a, 10) * bump(y - line + 5, 3.9);
  out -= 1.9 * bump(a, 13) * bump(y - line, 1);
  out -= 0.8 * bump(a - 17.5, 2.6) * bump(y + 57.6, 3);
  // Soft cheeks.
  out += 1.8 * bump(a - 40, 16) * bump(y + 27, 15);
  // The eyes sit back a little beside the nose.
  out -= 1.8 * bump(a - 15, 9) * bump(y - 1, 11);
  if (a > 8 && a < 76 && Math.abs(y) < 26) {
    const { d, top } = fromEye(x, y);
    const near = Math.max(0, d);
    out += (top ? 1.7 * bump(near - 1.5, 3) - 0.9 * bump(near - 6.6, 1.5) : 0.4 * bump(near - 1, 2.2)) * smoothstep(a, 14, 27);
  }
  return out;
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
    // Follow the direction out to the edge of the lower face, or of the neck where that is further.
    let near = 0, far = 0.13, neck = 0;
    for (let i = 0; i < 16; i++) {
      const t = (near + far) / 2;
      if (lowerFace((direction.x * t) / MM, (centre.y + direction.y * t - eyeLevel) / MM, -(centre.z + direction.z * t) / MM) < 0) near = t; else far = t;
    }
    for (let t = 0; t < 0.13; t += 0.001) {
      const y = (centre.y + direction.y * t - eyeLevel) / MM, z = -(centre.z + direction.z * t) / MM;
      const up = smoothstep(y, -126, -92);
      if (y < -60 && (Math.abs(direction.x * t) / MM / 42.5) ** 2.2 + (Math.abs(z - lerp(-3, 25, up)) / lerp(36, 45, up)) ** 2.2 < 1) neck = t;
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

  const nearest = (p) => {
    let best = Infinity, found;
    for (const v of source.verts) { const d = v.p.distanceToSquared(p); if (d < best) { best = d; found = v; } }
    return found.w;
  };
  const point = (p, w) => ({ p, q: p.clone(), w: w ?? nearest(p) });

  // The head itself: a net of points that is finest around the nose, eyes and mouth.
  const U = 132, R = 112;
  const verts = [], faces = [];
  const even = (t, k) => k * t + (1 - k) * t ** 3;
  for (let r = 0; r <= R; r++) for (let u = 0; u <= U; u++) {
    const p = base(Math.PI * even((u / U) * 2 - 1, 0.3), across(clamp(-3 + 93 * even((r / R) * 2 - 1, 0.4), -89, 89.9)));
    const x = p.x / MM, y = (p.y - eyeLevel) / MM;
    p.z -= (relief(x, y) - bend(x, y)) * MM * smoothstep(centre.z - p.z, 0.012, 0.04);
    verts.push(point(p));
    if (r < R && u < U) { const a = r * (U + 1) + u; faces.push([a, a + U + 1, a + U + 2, a + 1]); }
  }
  const head = clip({ verts, faces }, (p) => {
    const x = p.x / MM, y = (p.y - eyeLevel) / MM;
    const eye = p.z < centre.z && Math.abs(y) < 30 ? fromEye(x, y).d * MM : 1;
    return Math.min(eye, p.y - cut);
  });
  normals(head);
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

  /** How far forward the smooth base is at a place on the face. */
  const depth = (x, y) => {
    let z = -0.06;
    for (let i = 0; i < 30; i++) {
      const p = new THREE.Vector3(x * MM, eyeLevel + y * MM - centre.y, z);
      z -= (radius(Math.atan2(p.x, -p.z), Math.asin(p.y / p.length())) - p.length()) * 0.8;
    }
    return z + centre.z + bend(x, y) * MM;
  };

  // The eyes follow the curve of the face, a little behind the lids, with a gentle dome over each iris.
  const eyes = { verts: [], faces: [] }, lashes = { verts: [], faces: [] };
  for (const side of [-1, 1]) {
    const first = eyes.verts.length, N = 34;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = lerp(13, 63, i / N), y = lerp(-14, 13, j / N);
      const dome = 1.8 * bump(Math.hypot(x - IRIS[0], y - IRIS[1]), 11);
      eyes.verts.push(point(new THREE.Vector3(side * x * MM, eyeLevel + y * MM, depth(side * x, y) + (3 - dome) * MM)));
      const a = first + j * (N + 1) + i;
      if (i < N && j < N && fromEye(x, y).d < 5) eyes.faces.push(side > 0 ? [a, a + N + 1, a + N + 2, a + 1] : [a, a + 1, a + N + 2, a + N + 1]);
    }
    // Lashes: a dark sweep along the upper lid that grows into a wing at the outer corner.
    const start = lashes.verts.length;
    upper.forEach(([x, y], i) => {
      const t = i / LID, before = upper[Math.max(0, i - 1)], after = upper[Math.min(LID, i + 1)];
      const slope = Math.atan2(after[1] - before[1], after[0] - before[0]);
      const lean = lerp(Math.PI / 2, 0.62, smoothstep(t, 0.6, 1)) + slope * 0.6;
      const long = lerp(0.4, 5.6, t ** 2.6);
      [[-0.7, 0.2], [0.5, 0.9 + long * 0.25], [1, 0.4 + long * 0.55]].forEach(([k, lift]) => {
        const px = x + Math.cos(lean) * long * k, py = y + Math.sin(lean) * (k < 0 ? 0.7 * k : long * k);
        lashes.verts.push(point(new THREE.Vector3(side * px * MM, eyeLevel + py * MM, depth(side * Math.min(px, 62), py) - (relief(px, py) + lift) * MM)));
      });
      if (i < LID) for (const k of [0, 1]) { const a = start + i * 3 + k; lashes.faces.push([a, a + 3, a + 4, a + 1]); }
    });
  }
  for (const m of [eyes, lashes]) normals(m);
  for (const v of eyes.verts) if (v.n.z > 0) v.n.negate();
  const first = head.verts.length;
  head.verts.push(...rim.verts);
  head.faces.push(...rim.faces.map((f) => f.map((i) => i + first)));
  return {
    head, eyes, lashes,
    irises: [-1, 1].map((side) => new THREE.Vector3(side * IRIS[0] * MM, eyeLevel + IRIS[1] * MM, depth(side * IRIS[0], IRIS[1]))),
    mouth: eyeLevel - 58.3 * MM,
  };
}

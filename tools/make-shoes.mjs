// Kestrel's shoes, for bake-body.mjs: slim pumps with a pointed toe, open at the sides, with straps that cross over the
// instep and close around the ankle. They are built around her right foot as it stands in them, and mirrored.
import * as THREE from 'three';
import { band, join } from './mesh.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A value between points in a list, in order of the first number, on a smooth line through them. */
function through(list) {
  const slope = list.map((_, i) => { const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return (x) => {
    const i = clamp(list.findIndex(([at]) => at >= x), 1, list.length - 1), [a, from] = list[x > list.at(-1)[0] ? list.length - 2 : i - 1], j = x > list.at(-1)[0] ? list.length - 1 : i, [b, to] = list[j];
    const t = clamp((x - a) / (b - a), 0, 1), long = b - a;
    return from * (1 + 2 * t) * (1 - t) ** 2 + to * t * t * (3 - 2 * t) + slope[j - 1] * long * t * (1 - t) ** 2 - slope[j] * long * t * t * (1 - t);
  };
}

// Everything is measured along the foot from the back of the heel, in millimetres. `foot` says where that is.
/** Half the width of the sole. */
const WIDE = through([[0, 0], [1.5, 7], [5, 13], [11, 18.6], [20, 22.4], [32, 23.6], [50, 22.6], [70, 22.6], [92, 28], [112, 34.6], [128, 35.8], [142, 33], [158, 26], [172, 17], [183, 9], [190, 3.6], [193, 0]]);
/** How high the top of the sole is, and how far its middle is from the foot's own middle, towards the outside. */
const HIGH = through([[0, 93.5], [12, 86.5], [22, 81.5], [32, 74.8], [42, 67.6], [52, 59.6], [62, 51], [72, 42], [82, 33], [92, 24], [102, 15.6], [112, 9.4], [122, 6], [140, 5], [170, 6.5], [193, 10]]);
const LONG = 193, THICK = 0.0042;
/** Where the shoe's opening is: how far along the foot the toe piece and the heel piece start at the sides, and their highest points. */
const VAMP = { side: 71, middle: 129, high: 0.047 }, CUP = { side: 41, high: 0.136 };

/** `stick` puts a point onto her skin and says which way it faces there and which bones hold it. */
export function makeShoes({ joint, stick, bones, mirrored }) {
  const ankle = joint('foot_r'), hold = new Map([[bones.indexOf('foot_r'), 1]]);
  /** The middle of the foot from heel to toe, and where the heel ends at the back. */
  const middle = through([[0, 0.0655], [40, 0.0655], [80, 0.0645], [120, 0.0622], [LONG, 0.0605]]), back = 0.0405;
  const onSole = (along, side) => V(middle(along) + (WIDE(along) / 1000) * side, HIGH(along) / 1000, back - along / 1000);

  // Once round the sole, from the tip of the toe along the outside to the heel, and back along the inside.
  const AROUND = 56, RISE = 7, loop = [];
  for (let i = 0; i < AROUND; i++) {
    const t = i / AROUND, side = t < 0.5 ? 1 : -1, way = t < 0.5 ? t * 2 : 2 - t * 2;
    // Closer together at both ends, where it turns.
    const along = LONG * (0.5 + 0.5 * Math.cos(way * Math.PI)) ** 1;
    loop.push({ along, side: way === 0 || way === 1 ? 0 : side, o: onSole(along, way === 0 || way === 1 ? 0 : side) });
  }
  const upper = { verts: [], faces: [] };
  /** One piece of the upper: rows of points from the sole up to its top edge. */
  const piece = (columns, close) => {
    const first = upper.verts.length, wide = RISE + 1;
    for (const column of columns) upper.verts.push(...column.map((p) => ({ p, w: hold })));
    const n = columns.length;
    for (let c = 0; c + 1 < n + (close ? 1 : 0); c++) for (let r = 0; r < RISE; r++) {
      const a = first + c * wide + r, b = first + ((c + 1) % n) * wide + r;
      upper.faces.push([a, b, b + 1, a + 1]);
    }
  };
  const bezier = (a, b, c, d, t) => a.clone().multiplyScalar((1 - t) ** 3).addScaledVector(b, 3 * t * (1 - t) ** 2).addScaledVector(c, 3 * t * t * (1 - t)).addScaledVector(d, t ** 3);
  // The toe: its top edge runs from the sole on one side over the toes to the other.
  {
    const COLUMNS = 34;
    piece(Array.from({ length: COLUMNS + 1 }, (_, i) => {
      const t = i / COLUMNS, turn = (t - 0.5) * 2, off = Math.abs(turn), side = Math.sign(turn) || 0;
      const along = lerp(LONG, VAMP.side, off ** 1.7), o = onSole(along, side);
      // The top edge, on her skin.
      const over = Math.cos((1 - off) * Math.PI / 2), z = lerp(VAMP.middle, VAMP.side, 1 - Math.sqrt(1 - (off * 0.999) ** 2)), foot = onSole(z, side * over);
      const top = off > 0.93 ? o.clone() : stick(foot.clone().setY(lerp(VAMP.high, foot.y, off ** 6)), 0.0022).p;
      top.lerp(o, smoothstep(off, 0.8, 1));
      const high = top.y - o.y, flat = top.clone().setY(o.y).sub(o), low = lerp(0.42, 0.62, smoothstep(off, 0.05, 0.4));
      const b = o.clone().add(V(0, high * low, 0)), c = top.clone().addScaledVector(flat, -0.5).add(V(0, -high * lerp(0.26, 0.04, smoothstep(off, 0.05, 0.5)), 0));
      return Array.from({ length: RISE + 1 }, (_, r) => bezier(o, b, c, top, r / RISE));
    }));
  }
  // The heel: a cup that is highest at the back.
  {
    const COLUMNS = 22;
    piece(Array.from({ length: COLUMNS + 1 }, (_, i) => {
      const turn = (i / COLUMNS - 0.5) * 2, off = Math.abs(turn), side = Math.sign(turn) || 0, along = CUP.side * off ** 1.6, o = onSole(along, side);
      const high = lerp(CUP.high, o.y, smoothstep(off, 0, 1) ** 0.75);
      return Array.from({ length: RISE + 1 }, (_, r) => {
        const v = r / RISE, at = V(o.x, lerp(o.y, high, v), o.z);
        return o.clone().lerp(stick(at, 0.0022).p, smoothstep(v, 0, 0.3)).setY(at.y);
      });
    }).reverse());
  }
  // The sole: a thin golden edge, and leather across it.
  const edge = { verts: [], faces: [] }, sole = { verts: [], faces: [] };
  loop.forEach(({ along, side, o }, i) => {
    const out = loop[(i + 1) % AROUND].o.clone().sub(loop[(i + AROUND - 1) % AROUND].o).cross(V(0, 1, 0)).setY(0).normalize();
    if (out.dot(o.clone().sub(V(middle(along), o.y, back - Math.min(LONG - 40, Math.max(20, along)) / 1000))) < 0) out.negate();
    for (const [by, down] of [[0, 0.0004], [0.0011, -0.0008], [0.0009, -THICK], [-0.0016, -THICK - 0.0004]]) edge.verts.push({ p: o.clone().addScaledVector(out, by).add(V(0, down, 0)), w: hold });
    const a = i * 4, b = ((i + 1) % AROUND) * 4;
    for (let k = 0; k < 3; k++) edge.faces.push([a + k, a + k + 1, b + k + 1, b + k]);
  });
  for (let i = 0; i <= AROUND / 2; i++) for (const j of [i, (AROUND - i) % AROUND]) sole.verts.push({ p: loop[j].o.clone().add(V(0, -0.0012, 0)), w: hold });
  for (let i = 0; i < AROUND / 2; i++) sole.faces.push([i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1]);

  // The heel under it, which leans in and runs out to a slim end.
  const heel = { verts: [], faces: [] }, SIDES = 12, STEPS = 8;
  for (let r = 0; r <= STEPS; r++) for (let k = 0; k < SIDES; k++) {
    const down = (r / STEPS) ** 1.25, a = (k / SIDES) * Math.PI * 2, thin = (1 - down) ** 2.5, out = V(Math.cos(a) * lerp(0.0052, 0.0212, thin), 0, Math.sin(a) * lerp(0.0056, 0.0185, thin));
    // Its top follows the slope of the sole.
    const at = V(middle(20), 0, lerp(0.0185, 0.0225, thin)).add(out), top = HIGH(clamp((back - at.z) * 1000, 1, 60)) / 1000 - THICK + 0.0006;
    heel.verts.push({ p: at.setY(lerp(top, 0.0004, down)), w: hold });
    if (r < STEPS) heel.faces.push([r * SIDES + k, r * SIDES + ((k + 1) % SIDES), (r + 1) * SIDES + ((k + 1) % SIDES), (r + 1) * SIDES + k]);
  }
  heel.faces.push(Array.from({ length: SIDES }, (_, k) => STEPS * SIDES + k));

  // Straps from the sole on one side, over the instep, to the other side of the ankle and round its back.
  const spot = (x, y, z) => V(ankle.x + x, y, z), straps = [];
  for (const s of [-1, 1]) {
    const start = onSole(63, s), curve = new THREE.CatmullRomCurve3([
      start.clone().add(V(0, 0.001, 0)), spot(s * 0.044, 0.063, -0.03), spot(s * 0.034, 0.081, -0.04), spot(s * 0.02, 0.105, -0.062), spot(0, 0.1235, -0.07),
      spot(-s * 0.026, 0.144, -0.05), spot(-s * 0.036, 0.158, -0.018), spot(-s * 0.02, 0.157, 0.012), spot(s * 0.004, 0.155, 0.018),
    ]);
    // It is sewn to the edge of the sole, and comes up from there onto the side of her foot.
    const lay = (at, i) => { const t = i / 36, on = stick(at, 0.0024 + (s > 0 ? 0.0008 : 0) * Math.exp(-(((t - 0.5275) / 0.105) ** 2))); return { ...on, p: on.p.lerp(at, 1 - smoothstep(t, 0, 0.1)) }; };
    let line = curve.getPoints(36).map(lay);
    // It is drawn straight over the small dents in what it lies on.
    for (let k = 0; k < 4; k++) line = line.map(({ p }, i) => (line[i - 1] && line[i + 1] ? p.clone().multiplyScalar(2).add(line[i - 1].p).add(line[i + 1].p).divideScalar(4) : p)).map(lay);
    straps.push(band(line, 0.0044, 0.0014, false, 6));
  }
  // The tab at the back that the ankle strap runs through, with its buckle, and a stud where the straps cross.
  const tab = Array.from({ length: 9 }, (_, i) => { const at = stick(spot(0.004, lerp(0.126, 0.173, i / 8), 0.02), 0.0052); return i === 8 ? { ...at, p: at.p.addScaledVector(at.n, -0.002) } : at; });
  straps.push(band(tab, 0.0042, 0.0015, false, 6));
  const buckle = (() => {
    const at = stick(spot(0.004, 0.156, 0.02), 0.0072), up = V(0, 1, 0).addScaledVector(at.n, -at.n.y).normalize(), aside = V().crossVectors(up, at.n);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y], i, all) => { const [u, v] = all[(i + 1) % 4]; return [0, 0.5].map((t) => [lerp(x, u, t), lerp(y, v, t)]); });
    return band(corners.map(([x, y]) => ({ p: at.p.clone().addScaledVector(aside, x * 0.0062).addScaledVector(up, y * 0.0068), n: at.n, w: at.w })), 0.001, 0.0009, true, 4, 0);
  })();
  const stud = (() => {
    const at = stick(spot(0, 0.1235, -0.07), 0.0052), up = V(0, 1, 0).addScaledVector(at.n, -at.n.y).normalize(), aside = V().crossVectors(up, at.n), verts = [{ p: at.p.clone().addScaledVector(at.n, 0.0019), w: at.w }], faces = [];
    for (const [r, lift] of [[0.0021, 0.0012], [0.0031, -0.0012]]) for (let k = 0; k < 8; k++) verts.push({ p: at.p.clone().addScaledVector(aside, Math.cos((k / 8) * Math.PI * 2) * r).addScaledVector(up, Math.sin((k / 8) * Math.PI * 2) * r).addScaledVector(at.n, lift), w: at.w });
    for (let k = 0; k < 8; k++) { const n = (k + 1) % 8; faces.push([0, 1 + k, 1 + n], [1 + k, 9 + k, 9 + n, 1 + n]); }
    return { verts, faces };
  })();
  const shoes = join(upper, sole, heel, ...straps), gilt = join(edge, buckle, stud);
  return { shoes: join(shoes, mirrored(shoes)), gilt: join(gilt, mirrored(gilt)) };
}

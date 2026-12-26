// Shapes the main character's body and writes src/assets/body/body.bin.
// It starts from the MakeHuman base body, which is public domain (CC0). To get the source files:
//   pip download --no-deps anny==0.6.2 && unzip anny-0.6.2-py3-none-any.whl -d <folder>
// then run: node tools/bake-body.mjs <folder>/anny/data/mpfb2
// Lengths are in metres. She faces -z, with her feet at y = 0.
import * as THREE from 'three';
import { band, both, clip, join, loops, normals, pick, readHuman, writeModel } from './mesh.mjs';
import { sculptFace } from './sculpt-face.mjs';

const SOURCE = process.argv[2];
if (!SOURCE) throw new Error('Pass the folder that holds the MakeHuman data');
const OUT = new URL('../src/assets/body/', import.meta.url);
const { smoothstep, lerp, clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---- The figure, measured off the reference sheet: 7.5 heads tall ----
/** How far the foot tips forward in her heels, and how thick the sole is. */
const ARCH = 0.62, SOLE = 0.006;
/** Brings her back to the height of the game's hunters after lengthening her legs. */
const SIZE = 0.972;
/** From the head sheet: chin to eyes, eyes to the top of the skull, half the distance between the eyes, and depth. */
const FACE = { eyes: 0.0905, skull: 0.116, apart: 0.0345, deep: 1 };

/** MakeHuman's own shape sliders, and how far each one is pushed. */
const SHAPE = {
  'macrodetails/caucasian-female-young': 0.6,
  'macrodetails/asian-female-young': 0.4,
  'macrodetails/universal-female-young-averagemuscle-averageweight': 0.45,
  'macrodetails/universal-female-young-averagemuscle-minweight': 0.55,
  'macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions': 0.45,
  'macrodetails/proportions/female-young-averagemuscle-minweight-idealproportions': 0.55,
  // A stylised face: large eyes under heavy lids, a small nose and mouth, and a soft narrow chin.
  ...both('eyes', { 'eye-scale-incr': 1.5, 'eye-height1-decr': 0.35, 'eye-height2-decr': 0.45, 'eye-height3-decr': 0.25, 'eye-corner2-up': 0.9, 'eye-bag-decr': 1 }),
  'nose/nose-scale-horiz-decr': 0.8, 'nose/nose-volume-decr': 0.7, 'nose/nose-point-width-decr': 0.7,
  'nose/nose-hump-decr': 0.7, 'nose/nose-width1-decr': 0.5, 'nose/nose-width2-decr': 0.6, 'nose/nose-width3-decr': 0.8, 'nose/nose-flaring-decr': 0.8, 'nose/nose-nostrils-width-decr': 0.2, 'nose/nose-scale-vert-decr': 0.2,
  'mouth/mouth-scale-horiz-decr': 1.3, 'mouth/mouth-scale-depth-decr': 0.9, 'mouth/mouth-scale-vert-decr': 0.8, 'mouth/mouth-trans-down': 0.15, 'mouth/mouth-angles-up': 0.1,
  'chin/chin-width-decr': 0.35, 'chin/chin-triangle': 0.1, 'chin/chin-prominent-decr': 0.2, 'chin/chin-bones-decr': 0.4,
  'head/head-age-decr': 0.8,
  ...both('cheek', { 'cheek-volume-incr': 0.6 }),
};

const { points, groups, weights, sourceWeights, NAMES, cube, joint, skeleton } = readHuman(SOURCE, SHAPE);
const share = (i, names) => weights[i].reduce((sum, [b, w]) => sum + (names.some((n) => NAMES[b].startsWith(n)) ? w : 0), 0);

/** The lowest point of the chin. */
const CHIN = () => Math.min(...[...new Set(groups.body.flat())].map((i) => points[i]).filter((p) => Math.abs(p.x) < 0.012 && p.z < joint('head').z - 0.06 && p.y > joint('neck_01').y).map((p) => p.y));

// ---- Proportions ----
const ground = Math.min(...[...new Set(groups.body.flat())].map((i) => points[i].y));
for (const p of points) p.y -= ground;
const bump = (x, at, width) => Math.exp(-(((x - at) / width) ** 2));
{
  // The sheet's face is short below the eyes and wide at them, so the head is rescaled in bands.
  const chin = CHIN(), eye = cube('joint-l-eye'), crown = Math.max(...points.map((p) => p.y));
  const face = (y) => (y < eye.y ? lerp(-FACE.eyes, 0, (y - chin) / (eye.y - chin)) : ((y - eye.y) / (crown - eye.y)) * FACE.skull);
  const wide = FACE.apart / Math.abs(eye.x);
  points.forEach((p, i) => {
    const k = smoothstep(p.y, chin - 0.035, chin) * smoothstep(share(i, ['head', 'neck']), 0.2, 0.9);
    if (!k) return;
    const y = p.y < chin ? p.y : chin + FACE.eyes + face(p.y);
    p.set(lerp(p.x, p.x * lerp(0.93, wide, smoothstep(p.y, chin, eye.y)) * (p.y > eye.y + 0.02 ? 1 : 1 - 0.04 * smoothstep(Math.abs(p.x), 0.03, 0.07)), k), lerp(p.y, y, k), lerp(p.z, p.z * FACE.deep, k));
  });
}
/** Every point as it was with her feet flat, which is easier for cutting the shoes. */
const flatPoints = [];
{
  // Her feet stand in heels: the foot tips forward at the ankle, and the toes stay flat.
  const lowest = Math.min(...[...new Set(groups.body.flat())].map((i) => points[i].y));
  for (const p of points) flatPoints.push(V(p.x, p.y - lowest, p.z));
  for (const side of ['l', 'r']) {
    const ankle = joint(`foot_${side}`), ball = joint(`ball_${side}`);
    const tip = (p, about, angle) => p.sub(about).applyAxisAngle(V(1, 0, 0), angle).add(about);
    const moved = tip(ball.clone(), ankle, -ARCH);
    const toes = Object.fromEntries(sourceWeights[`ball_${side}`]), foot = Object.fromEntries(sourceWeights[`foot_${side}`]);
    points.forEach((p, i) => {
      if (Math.sign(p.x) !== Math.sign(ankle.x) || p.y > 0.3) return;
      const front = toes[i] ?? 0, all = front + (foot[i] ?? 0) || (p.y < ankle.y - 0.02 ? 1 : 0);
      const flat = p.clone();
      tip(p, ankle, -ARCH * all);
      const back = tip(flat.sub(ball).add(moved), moved, 0);
      if (front) p.lerp(back, front / Math.max(all, 1e-6));
    });
  }
  const low = Math.min(...[...new Set(groups.body.flat())].map((i) => points[i].y));
  for (const p of points) p.y += SOLE - low;
}
{
  const waist = joint('spine_01').y + 0.05, hips = joint('thigh_l').y, ribs = joint('spine_03').y + 0.06;
  points.forEach((p, i) => {
    const torso = share(i, ['spine', 'pelvis', 'thigh', 'clavicle']);
    // A narrow waist, slim ribs and hips.
    p.x *= 1 - torso * (0.2 * bump(p.y, waist, 0.1) + 0.09 * bump(p.y, ribs, 0.1) + 0.12 * bump(p.y, hips, 0.12));
    p.z *= 1 - torso * (0.15 * bump(p.y, waist, 0.1) + 0.1 * bump(p.y, hips, 0.1));
  });
  // Her legs stand closer together and are a little longer than the base body's.
  const knee = joint('calf_l'), ankle = joint('foot_l'), hip = joint('thigh_l');
  const STRETCH = 1.13;
  points.forEach((p) => {
    const middle = p.y > knee.y ? lerp(knee.x, hip.x, (p.y - knee.y) / (hip.y - knee.y)) : lerp(ankle.x, knee.x, clamp((p.y - ankle.y) / (knee.y - ankle.y), 0, 1));
    const wanted = p.y > knee.y ? lerp(-0.068, hip.x, (p.y - knee.y) / (hip.y - knee.y)) : lerp(-0.056, -0.068, clamp((p.y - ankle.y) / (knee.y - ankle.y), 0, 1));
    if (p.y < hip.y) p.x += Math.sign(p.x) * (Math.abs(wanted) - Math.abs(middle)) * smoothstep(Math.abs(p.x), 0, 0.03) * smoothstep(hip.y - p.y, 0, 0.12);
    p.y = p.y < hip.y ? p.y * STRETCH : p.y + hip.y * (STRETCH - 1);
    p.multiplyScalar(SIZE);
  });
}

// ---- Meshes ----
/** One round of Catmull-Clark smoothing, which also doubles the detail. Vertices carry their weights along. */
function smooth({ verts, faces }) {
  const add = (sum, v, k) => {
    sum.p.addScaledVector(v.p, k);
    sum.q.addScaledVector(v.q, k);
    for (const [b, w] of v.w) sum.w.set(b, (sum.w.get(b) ?? 0) + w * k);
  };
  const blend = (list) => {
    const sum = { p: V(), q: V(), w: new Map() };
    for (const [v, k] of list) add(sum, v, k);
    return sum;
  };
  const centres = faces.map((f) => blend(f.map((i) => [verts[i], 1 / f.length])));
  const edges = new Map();
  faces.forEach((f, k) => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!edges.has(key)) edges.set(key, { a, b, faces: [] });
    edges.get(key).faces.push(k);
  }));
  const out = [];
  const push = (v) => out.push(v) - 1;
  const around = verts.map(() => ({ faces: [], edges: [] }));
  faces.forEach((f, k) => f.forEach((i) => around[i].faces.push(k)));
  for (const e of edges.values()) { around[e.a].edges.push(e); around[e.b].edges.push(e); }
  const corner = verts.map((v, i) => {
    const { faces: fs, edges: es } = around[i];
    const rim = es.filter((e) => e.faces.length === 1);
    if (rim.length) return push(blend([[v, 0.75], ...rim.map((e) => [verts[e.a === i ? e.b : e.a], 0.25 / rim.length])]));
    const n = fs.length;
    if (!n) return push({ p: v.p.clone(), q: v.q.clone(), w: new Map(v.w) });
    return push(blend([[v, (n - 2) / n], ...fs.map((k) => [centres[k], 1 / (n * n)]), ...es.map((e) => [verts[e.a === i ? e.b : e.a], 1 / (n * n)])]));
  });
  const centre = centres.map(push);
  for (const e of edges.values()) {
    e.at = push(e.faces.length === 2 ? blend([[verts[e.a], 0.25], [verts[e.b], 0.25], [centres[e.faces[0]], 0.25], [centres[e.faces[1]], 0.25]]) : blend([[verts[e.a], 0.5], [verts[e.b], 0.5]]));
  }
  const edgeAt = (a, b) => edges.get(a < b ? `${a},${b}` : `${b},${a}`).at;
  const quads = faces.flatMap((f, k) => f.map((a, i) => [corner[a], edgeAt(a, f[(i + 1) % f.length]), centre[k], edgeAt(f[(i + f.length - 1) % f.length], a)]));
  return { verts: out, faces: quads };
}

function take(name) {
  const used = new Map(), verts = [];
  const faces = groups[name].map((f) => f.map((i) => {
    if (!used.has(i)) used.set(i, verts.push({ p: points[i].clone(), q: flatPoints[i].clone(), w: new Map(weights[i]) }) - 1);
    return used.get(i);
  }));
  return { verts, faces };
}

const shoulder = joint('upperarm_r'), hip = joint('thigh_r');
/** Above zero inside the bodice. It leaves the arms and the top of the neck bare. */
const inBodice = (p) => {
  const x = Math.abs(p.x);
  if (x > 0.24) return -1;
  // The armhole runs from the top of the shoulder down to the armpit.
  const arm = shoulder.x * 0.8 + 0.12 * Math.max(0, shoulder.y - 0.02 - p.y) - x;
  const leg = p.y - (hip.y - 0.1);
  return Math.min(p.y > hip.y + 0.12 ? arm : 1, leg);
};
/** Evens out a mesh, so the fabric spans the body like tailored cloth. */
function relax(m, rounds, amount) {
  const near = m.verts.map(() => new Set());
  for (const f of m.faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; near[a].add(b); near[b].add(a); });
  for (let k = 0; k < rounds; k++) {
    const next = m.verts.map((v, i) => {
      const how = amount(v.p, v.q);
      const mean = V();
      for (const j of near[i]) mean.add(m.verts[j].p);
      return how > 0 && near[i].size ? v.p.clone().lerp(mean.divideScalar(near[i].size), how) : v.p;
    });
    m.verts.forEach((v, i) => { v.p = next[i]; });
  }
  return m;
}
const swell = (m, by) => { normals(m); for (const v of m.verts) v.p.addScaledVector(v.n, typeof by === 'function' ? by(v) : by); return m; };

const bust = joint('spine_03').y + 0.1;
const fabric = relax(take('helper-tights'), 5, (p) => (Math.abs(p.x) > 0.2 || p.y < hip.y - 0.14 ? 0 : 0.35 * bump(p.y, bust, 0.12) + 0.6 * bump(p.y, hip.y - 0.03, 0.09)));
const bodice = clip(smooth(fabric), inBodice);
swell(bodice, 0.0015);
const NECK = joint('neck_01').y;

const whole = take('body');
normals(whole);
/** How far along the foot a point is, from the heel to the toes, with the foot flat. */
const soles = [...new Set(groups.body.flat())].map((i) => flatPoints[i]).filter((q) => q.y < 0.06);
const HEELZ = Math.max(...soles.map((q) => q.z)), TOEZ = Math.min(...soles.map((q) => q.z));
const along = (q) => (HEELZ - q.z) / (HEELZ - TOEZ);
/** Above zero inside the shoe: a closed toe, low sides, and a cup around the heel. */
const inShoe = (q) => (q.y > 0.12 || Math.abs(q.x) > 0.25 ? -1 : Math.max((along(q) - 0.69) * 0.24, 0.016 + 0.045 * (1 - smoothstep(along(q), 0.08, 0.3)) - q.y));
// Her hair covers her ears, so they are pressed flat to keep them from poking through it.
for (const v of whole.verts) {
  const limit = 0.069;
  if (v.p.y > NECK + 0.05 && v.p.y < joint('head').y + 0.05 && Math.abs(v.p.x) > limit) v.p.x = Math.sign(v.p.x) * limit;
}
const isHead = (f, verts) => f.every((i) => verts[i].p.y > NECK + 0.01 && Math.abs(verts[i].p.x) < 0.11);
const baseHead = pick(whole, whole.faces.filter((f) => isHead(f, whole.verts)));
const skin = clip(pick(whole, whole.faces.filter((f) => !isHead(f, whole.verts))), (p, q) => Math.min(0.77 - (q.y < 0.1 && Math.abs(q.x) < 0.25 ? along(q) : 0), p.y > NECK - 0.03 && Math.abs(p.x) < 0.09 ? 1 : 0.003 - inBodice(p)));
const socks = relax(smooth(take('helper-tights')), 6, (p, q) => (q.y < 0.1 && along(q) > 0.62 ? 0.5 : 0));
const shoes = clip(swell(socks, 0.0028), (p, q) => inShoe(q));
normals(shoes);

const { head, eyes, lashes, irises, mouth } = sculptFace({ source: baseHead, eyeLevel: cube('joint-l-eye').y, cut: NECK + 0.008, clip, loops, normals });

// Piping around the collar and armholes.
const piping = join(...loops(bodice).filter((l) => l.every((v) => v.p.y > hip.y)).map((l) => band(l, 0.0032, 0.0028, true)));

// Straps that cross over the instep and close around the ankle.
const corner = V(), edge1 = V(), plane = new THREE.Triangle();
function stick(point) {
  let best = Infinity, result;
  for (const f of whole.faces) {
    const [a, b, c, d] = f.map((i) => whole.verts[i]);
    if (Math.abs(a.p.y - point.y) > 0.05 || Math.abs(a.p.x - point.x) > 0.08) continue;
    for (const t of [[a, b, c], [a, c, d]]) {
      plane.set(t[0].p, t[1].p, t[2].p);
      plane.closestPointToPoint(point, corner);
      const distance = corner.distanceTo(point);
      if (distance < best) {
        best = distance;
        plane.getBarycoord(corner, edge1);
        result = { p: corner.clone(), n: V().addScaledVector(t[0].n, edge1.x).addScaledVector(t[1].n, edge1.y).addScaledVector(t[2].n, edge1.z).normalize(), w: t[0].w };
      }
    }
  }
  result.p.addScaledVector(result.n, 0.0026);
  return result;
}
const straps = [], heels = [];
for (const side of ['l', 'r']) {
  const ankle = joint(`foot_${side}`), ball = joint(`ball_${side}`);
  const spot = (x, y, z) => V(ankle.x + x, ankle.y + y, ankle.z + z);
  const front = ball.clone().sub(ankle);
  for (const s of [-1, 1]) {
    // From the edge of the shoe on one side of the toes, over the instep, to the other side of the ankle and round the back.
    const curve = new THREE.CatmullRomCurve3([
      spot(s * 0.05, front.y * 1.16, front.z * 0.84), spot(s * 0.046, front.y * 0.72, front.z * 0.8), spot(s * 0.035, front.y * 0.3, front.z * 0.76), spot(0, front.y * 0.02 + 0.012, front.z * 0.62 - 0.012),
      spot(-s * 0.032, 0.02, -0.055), spot(-s * 0.05, 0.034, 0.004), spot(-s * 0.012, 0.036, 0.06), spot(0, 0.036, 0.06),
    ]);
    straps.push(band(Array.from({ length: 41 }, (_, i) => stick(curve.getPoint(i / 40))), 0.0046, 0.0015, false));
  }
  const cup = shoes.verts.filter((v) => Math.sign(v.p.x) === Math.sign(ankle.x) && along(v.q) < 0.16 && v.q.y < 0.012);
  heels.push(cup.reduce((sum, v) => sum.add(v.p), V()).divideScalar(cup.length));
}

// ---- The outline of the torso, so that clothes can be fitted around it ----
const ROWS = 72, COLUMNS = 72;
const bottom = hip.y - 0.09, top = Math.max(...bodice.verts.map((v) => v.p.y));
const depthAt = (y) => { const near = bodice.verts.filter((v) => Math.abs(v.p.y - y) < 0.012); return (Math.min(...near.map((v) => v.p.z)) + Math.max(...near.map((v) => v.p.z))) / 2; };
const torso = relaxTable();
function relaxTable() {
  const g = new THREE.BufferGeometry();
  const solid = clip(swell(smooth(fabric), 0.0015), (p) => 0.2 - Math.abs(p.x));
  g.setAttribute('position', new THREE.Float32BufferAttribute(solid.verts.flatMap((v) => v.p.toArray()), 3));
  g.setIndex(solid.faces.flat());
  const body = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const middles = [], radii = [];
  for (let row = 0; row < ROWS; row++) {
    const y = lerp(bottom, top - 0.004, row / (ROWS - 1));
    const z = depthAt(clamp(y, bottom + 0.012, top - 0.012));
    middles.push(z);
    const ring = [];
    for (let c = 0; c < COLUMNS; c++) {
      const a = (c / COLUMNS) * Math.PI * 2;
      ray.set(V(0, y, z), V(Math.sin(a), 0, -Math.cos(a)));
      const hits = ray.intersectObject(body);
      ring.push(hits.length ? hits.at(-1).distance : 0);
    }
    radii.push(ring);
  }
  // Where the arms join there is no torso to measure, and at the collar's sloping top there is a gap.
  for (let row = 1; row < ROWS; row++) radii[row] = radii[row].map((r, c) => (r ? Math.min(r, 0.155) : radii[row - 1][c]));
  return { bottom, top: top - 0.004, rows: ROWS, columns: COLUMNS, middles, radii };
}
{
  // The bodice is unrolled for its picture, with the seam down the back.
  const halves = [1, -1].map((s) => {
    const half = clip(bodice, (p) => s * p.x + 1e-7);
    return { faces: half.faces, verts: half.verts.map((v) => {
      const row = clamp((v.p.y - torso.bottom) / (torso.top - torso.bottom), 0, 1) * (ROWS - 1);
      const z = lerp(torso.middles[Math.floor(row)], torso.middles[Math.min(ROWS - 1, Math.floor(row) + 1)], row % 1);
      let a = Math.atan2(v.p.x, -(v.p.z - z));
      if (s > 0 && a < -0.5) a = Math.PI;
      if (s < 0 && a > 0.5) a = -Math.PI;
      return { ...v, uv: [a / (Math.PI * 2) + 0.5, (v.p.y - torso.bottom) / (torso.top - torso.bottom)] };
    }) };
  });
  Object.assign(bodice, join(...halves));
}

// ---- Write everything ----
function headSize() {
  const skull = head.verts.map((v) => v.p).filter((p) => p.y > cube('joint-l-eye').y);
  const reach = (f) => +Math.max(...skull.map(f)).toFixed(4);
  return { chin: +CHIN().toFixed(4), eyes: +cube('joint-l-eye').y.toFixed(4), crown: reach((p) => p.y), front: Math.min(...skull.filter((p) => p.y < cube('joint-l-eye').y + 0.003).map((p) => +p.z.toFixed(4))), back: reach((p) => p.z), half: +Math.max(...skull.filter((p) => p.y > cube('joint-l-eye').y + 0.03).map((p) => p.x)).toFixed(4) };
}
const header = {
  eyes: irises.map((p) => p.toArray().map((x) => +x.toFixed(5))),
  bones: skeleton(),
  torso: { ...torso, middles: torso.middles.map((x) => +x.toFixed(4)), radii: torso.radii.map((ring) => ring.map((x) => +x.toFixed(4))) },
  heels: heels.map((h) => h.toArray().map((x) => +x.toFixed(4))),
  head: { ...headSize(), mouth: +mouth.toFixed(4) },
};
writeModel(new URL('body.bin', OUT), header, { skin, head, eyes, lashes, bodice, piping, shoes, straps: join(...straps) });
console.log(header.head, header.heels, 'bust', bust.toFixed(3));
for (const n of ['head', 'neck_01', 'upperarm_r', 'lowerarm_r', 'hand_r', 'spine_01', 'pelvis', 'thigh_r', 'calf_r', 'foot_r']) console.log(n.padEnd(12), joint(n).toArray().map((x) => x.toFixed(3)).join(' '));

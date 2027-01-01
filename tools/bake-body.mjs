// Shapes the main character's body and writes src/assets/body/body.bin.
// It starts from the MakeHuman base body, which is public domain (CC0). To get the source files:
//   pip download --no-deps anny==0.6.2 && unzip anny-0.6.2-py3-none-any.whl -d <folder>
// then run: node tools/bake-body.mjs <folder>/anny/data/mpfb2
// Lengths are in metres. She faces -z, with her feet at y = 0.
import * as THREE from 'three';
import { behindGuard, intoBoot, makeBoots, PLACES, RIM } from './make-boots.mjs';
import { both, clip, join, loops, normals, pick, readHuman, writeModel } from './mesh.mjs';
import { sculptFace } from './sculpt-face.mjs';
import { downArm, hemAt, measureArm, sewSleeve } from './sew-sleeves.mjs';
import { simplify } from './simplify.mjs';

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
/** The number of the same bone on her other side. */
const OTHER = NAMES.map((name) => NAMES.indexOf(name.replace(/_[lr]$/, (side) => (side === '_r' ? '_l' : '_r'))));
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
{
  // Her feet stand in heels: the foot tips forward at the ankle, and the toes stay flat.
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

// ---- The figure of the newest sheet: a higher bust and waist, a slimmer chest, neck and shoulders, and her head held back ----
/** Reads a value off a smooth line through points, given in order of the first number. */
const through = (list) => (x) => {
  const i = clamp(list.findIndex(([at]) => at >= x), 1, list.length - 1), last = x > list.at(-1)[0], [a, from] = list[last ? i : i - 1], [b, to] = list[last ? list.length - 1 : i];
  return last ? to : lerp(from, to, smoothstep(x, a, b));
};
/** How far back her neck and head are held, by height, and how much higher her head is. */
const heldBack = through([[1.36, 0], [1.44, 0.017], [1.505, 0.03]]), RAISED = 0.015;
{
  const arm = points.map((_, i) => share(i, ['upperarm', 'lowerarm', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky'])), torso = points.map((_, i) => share(i, ['spine', 'pelvis', 'clavicle', 'neck', 'thigh']));
  const skin = [...new Set(groups.body.flat())], shoulder = joint('upperarm_r'), top = points.map((_, i) => share(i, ['head']));
  // The joints are marked by small cubes, which are held by the bone before them.
  for (const i of ['joint-l-shoulder', 'joint-r-shoulder'].flatMap((name) => groups[name].flat())) arm[i] = 1, torso[i] = 0;
  for (const i of groups['joint-head'].flat()) top[i] = 1, torso[i] = 0;
  const rise = through([[0.62, 0], [0.96, 0.01], [1.12, 0.03], [1.3, 0.029], [1.39, 0.007], [1.45, 0]]), risen = rise(shoulder.y);
  // Her arms keep their shape, and go along with the shoulder.
  points.forEach((p, i) => { p.y += lerp(rise(p.y), risen, arm[i]) + RAISED * top[i]; });
  /** Half her width at each height, measured off the sheet. */
  const width = through([[0.98, 0.127], [1.02, 0.126], [1.05, 0.1235], [1.09, 0.1165], [1.11, 0.11], [1.122, 0.104], [1.139, 0.0935], [1.16, 0.0845], [1.184, 0.082], [1.221, 0.0875], [1.264, 0.1005], [1.307, 0.109], [1.33, 0.112]]);
  const half = (y) => Math.max(...skin.filter((i) => torso[i] > 0.75 && Math.abs(points[i].y - y) < 0.014).map((i) => Math.abs(points[i].x)));
  const slim = through([[0.94, 1], ...Array.from({ length: 18 }, (_, k) => 0.98 + k * 0.02).map((y) => [y, width(y) / half(y)]), [1.36, 0.855], [1.42, 0.85], [1.47, 0.82]]);
  const inwards = shoulder.x * (1 - slim(shoulder.y));
  points.forEach((p, i) => {
    const body = Math.min(1, torso[i] + top[i] * (1 - smoothstep(p.y, 1.515, 1.56)));
    p.x -= p.x * (1 - slim(p.y)) * body + Math.sign(p.x) * inwards * arm[i];
    // Slimmer from front to back as well, from her shoulders up.
    const middle = lerp(-0.012, -0.004, smoothstep(p.y, 1.36, 1.46));
    p.z = lerp(p.z, middle + (p.z - middle) * 0.84, body * smoothstep(p.y, 1.36, 1.47));
    p.z += heldBack(p.y) * (1 - arm[i]) - 0.014 * bump(p.y, 1.18, 0.07) * torso[i] + 0.035 * arm[i];
  });
  // Longer arms, which reach halfway down her thighs.
  for (const side of ['l', 'r']) {
    const [start, elbow, wrist] = ['upperarm', 'lowerarm', 'hand'].map((name) => joint(`${name}_${side}`)), upper = elbow.clone().sub(start), lower = wrist.clone().sub(elbow);
    const far = (p, from, way) => clamp(p.clone().sub(from).dot(way) / way.lengthSq(), 0, 1);
    points.forEach((p, i) => {
      if (!arm[i] || Math.sign(p.x) !== Math.sign(start.x)) return;
      const a = far(p, start, upper), b = far(p, elbow, lower);
      p.addScaledVector(upper, 0.06 * a * arm[i]).addScaledVector(lower, 0.165 * b * arm[i]);
    });
  }
}

// ---- Meshes ----
/** One round of Catmull-Clark smoothing, which also doubles the detail. Vertices carry their weights along. */
function smooth({ verts, faces }) {
  const add = (sum, v, k) => {
    sum.p.addScaledVector(v.p, k);
    for (const [b, w] of v.w) sum.w.set(b, (sum.w.get(b) ?? 0) + w * k);
  };
  const blend = (list) => {
    const sum = { p: V(), w: new Map() };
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
    if (!n) return push({ p: v.p.clone(), w: new Map(v.w) });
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
    if (!used.has(i)) used.set(i, verts.push({ p: points[i].clone(), w: new Map(weights[i]) }) - 1);
    return used.get(i);
  }));
  return { verts, faces };
}

const shoulder = joint('upperarm_r'), hip = joint('thigh_r'), arm = measureArm(joint);
/** The plane through her shoulder where the sleeve is sewn on, which leans in towards the armpit. */
const ARMHOLE = new THREE.Plane().setFromNormalAndCoplanarPoint(V(1, -0.19, 0).normalize(), shoulder);
/** Half the width of the collar's opening at a height. It closes at the base of her throat. */
const opening = (y) => (y < 1.4866 ? ((y - 1.4414) / 0.0452) * 0.0078 : 0.0078 + (y - 1.4866) * 0.75);
/** Above zero inside the bodice. */
const inBodice = (p) => {
  const x = Math.abs(p.x);
  if (x > 0.24) return -1;
  // Below her armpits her sides are part of it, and so are her hips.
  const side = Math.max(-ARMHOLE.distanceToPoint(V(x, p.y, p.z)), Math.min(1.312 - p.y, 0.12 + 0.08 * smoothstep(1.04 - p.y, 0, 0.03) - x));
  // It runs on down her legs as leggings, which end inside her boots.
  return Math.min(side, p.y - 0.49, p.z < 0 && p.y > 1.43 ? x - opening(p.y) : 1);
};
/** Evens out a mesh, so the fabric spans the body like tailored cloth. */
function relax(m, rounds, amount) {
  const near = m.verts.map(() => new Set());
  for (const f of m.faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; near[a].add(b); near[b].add(a); });
  for (let k = 0; k < rounds; k++) {
    const next = m.verts.map((v, i) => {
      const how = amount(v.p);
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
/** All of the cloth that lies on her: her bodice is cut from it here, and her sleeves further down. */
const garment = swell(smooth(fabric), 0.0015);
// The tops of her sleeves are a little fuller than her shoulders, above all behind, and cloth lies thicker over her shoulders.
const CAPS = [[V(0.158, 1.408, 0.008), 0.012, 0.0038], [V(0.156, 1.374, 0.062), 0.02, 0.003]];
swell(garment, (v) => {
  const at = V(Math.abs(v.p.x), v.p.y, v.p.z);
  return CAPS.reduce((sum, [middle, by, wide]) => sum + by * Math.exp(-(at.distanceTo(middle) ** 2) / wide), 0.006 * smoothstep(v.n.y, 0.3, 0.8) * smoothstep(at.x, 0.042, 0.062) * smoothstep(at.y, 1.38, 1.42));
});
{
  // Her legs in their leggings, after the newest sheet: how far in and out they reach, seen from the front, and how far back at the side.
  const legs = garment.verts.filter(({ p }) => Math.abs(p.x) < 0.2 && p.y < 0.9), levels = Array.from({ length: 23 }, (_, i) => 0.45 + i * 0.02);
  const reach = (f) => through(levels.map((y) => [y, Math.max(...legs.filter(({ p }) => p.x > 0.004 && Math.abs(p.y - y) < 0.014).map(({ p }) => f(p)))]));
  const now = { inner: reach((p) => -p.x), outer: reach((p) => p.x), back: reach((p) => p.z), front: reach((p) => -p.z) };
  const drawn = {
    inner: through([[0.5, -0.0215], [0.54, -0.018], [0.58, -0.0112], [0.62, -0.006], [0.66, -0.0025], [0.7, -0.0014], [0.86, -0.0014]]),
    outer: through([[0.5, 0.1155], [0.54, 0.1165], [0.58, 0.1185], [0.62, 0.125], [0.66, 0.13], [0.7, 0.1345], [0.74, 0.137], [0.86, 0.138]]),
    back: through([[0.5, 0.0285], [0.54, 0.022], [0.58, 0.015], [0.62, 0.0118], [0.68, 0.0135], [0.74, 0.0205], [0.86, 0.03]]),
  };
  const [inner, outer, back] = ['inner', 'outer', 'back'].map((edge) => (y) => lerp(now[edge](y), drawn[edge](y), smoothstep(y, 0.47, 0.53) * (1 - smoothstep(y, 0.74, 0.84))));
  for (const { p } of legs) {
    const x = Math.abs(p.x), across = (x + now.inner(p.y)) / (now.outer(p.y) + now.inner(p.y)), middle = (now.back(p.y) - now.front(p.y)) / 2;
    p.x = Math.sign(p.x) * lerp(-inner(p.y), outer(p.y), across);
    if (p.z > middle) p.z = lerp(middle, back(p.y), (p.z - middle) / (now.back(p.y) - middle));
    if (p.y > 0.575) continue;
    const right = V(Math.abs(p.x), p.y, p.z);
    intoBoot(right);
    p.set(Math.sign(p.x) * right.x, p.y, right.z);
  }
  // The source holds her left knee a little differently from her right one, but both boots are the same.
  const far = (a, b) => (a.p.x + b.p.x) ** 2 + (a.p.y - b.p.y) ** 2 + (a.p.z - b.p.z) ** 2, rights = legs.filter(({ p }) => p.x > 0);
  for (const v of legs) if (v.p.x < 0) v.w = new Map([...rights.reduce((a, b) => (far(b, v) < far(a, v) ? b : a)).w].map(([bone, share]) => [OTHER[bone], share]));
}
normals(garment);
const bodice = clip(garment, inBodice);
const NECK = joint('neck_01').y;

const whole = take('body');
normals(whole);
// Her hair covers her ears, so they are pressed flat to keep them from poking through it.
for (const v of whole.verts) {
  const limit = 0.069;
  if (v.p.y > NECK + 0.05 && v.p.y < joint('head').y + 0.05 && Math.abs(v.p.x) > limit) v.p.x = Math.sign(v.p.x) * limit;
}
const isHead = (f, verts) => f.every((i) => verts[i].p.y > NECK - 0.012 && Math.abs(verts[i].p.x) < 0.11);
const baseHead = pick(whole, whole.faces.filter((f) => isHead(f, whole.verts)));
baseHead.verts = baseHead.verts.map((v) => ({ ...v, p: v.p.clone() }));
// Below her neck only her hands are bare. Her skin runs on for a bit under the hems of her sleeves.
const skin = clip(whole, (p) => (Math.abs(p.x) > 0.2 || (p.y > 1.2 && Math.abs(p.x) > 0.1 && inBodice(p) < 0) ? (downArm(arm, p) - 1.88) * 0.2 : -1));
// In front the tops of her thighs are a little slimmer, where her skirt always covers them, so that they can't come through its folds as a knee is raised.
for (const { p, n } of bodice.verts) if (Math.abs(p.x) < 0.2 && p.y < 0.93) p.addScaledVector(n, -0.011 * smoothstep(p.y, 0.755, 0.835) * smoothstep(0.93 - p.y, 0, 0.03) * smoothstep(-n.z, 0, 0.6));

// Her neck is the body's own, from under her collar up into the face that is made below.
const JAW = CHIN();
const neck = clip({ faces: whole.faces, verts: whole.verts.map((v) => ({ ...v, p: v.p.clone() })) }, (p) => Math.min(p.y - NECK + 0.03, JAW + 0.014 - p.y, p.z + 0.042, 0.11 - Math.abs(p.x)));
for (const { p, n } of neck.verts) {
  const front = Math.exp(-((p.x / 0.011) ** 2)) * smoothstep(-p.z, 0, 0.01) * smoothstep(p.y, 1.448, 1.462);
  // Under the collar it is a little slimmer, so that it can't show through, but for the front, where the collar is open.
  p.addScaledVector(n, -0.006 * (1 - smoothstep(p.y, NECK, NECK + 0.03)) * (1 - front));
  p.y += 0.009 * smoothstep(p.y, JAW - 0.024, JAW - 0.004);
}
for (const v of baseHead.verts) v.p.z -= heldBack(v.p.y);
const { head, eyes, lashes, irises, mouth } = sculptFace({ source: baseHead, eyeLevel: cube('joint-l-eye').y, cut: NECK - 0.014, clip, loops, normals });
for (const p of new Set([...head.verts, ...eyes.verts, ...lashes.verts].map((v) => v.p).concat(irises))) p.z += heldBack(p.y);

/**
 * How far each point of the lower face stands out from her neck. Where the two meet, they take the light the same way. Beside
 * her throat the skin of the face would run down along the neck as a loose flap, so there it sinks in.
 */
const clear = new Map();
{
  const parts = neck.faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]].map((i) => neck.verts[i]))), ray = new THREE.Ray(), hit = V(), part = V(), light = V();
  for (const { p, n } of head.verts) {
    if (p.y > JAW + 0.03) continue;
    ray.origin.set(0, p.y, 0.01), ray.direction.set(p.x, 0, p.z - 0.01).normalize();
    let far = 0;
    for (const [a, b, c] of parts) {
      if (!ray.intersectTriangle(a.p, b.p, c.p, false, hit) || hit.distanceTo(ray.origin) < far) continue;
      far = hit.distanceTo(ray.origin);
      THREE.Triangle.getBarycoord(hit, a.p, b.p, c.p, part);
      light.set(0, 0, 0).addScaledVector(a.n, part.x).addScaledVector(b.n, part.y).addScaledVector(c.n, part.z);
    }
    if (!far) continue;
    const off = p.distanceTo(ray.origin) - far, sunk = 0.0045 * smoothstep(JAW + 0.018 - p.y, 0, 0.012) * (1 - smoothstep(-n.y, 0.4, 0.9)) * (1 - smoothstep(off, 0.003, 0.009));
    p.addScaledVector(ray.direction, -sunk);
    clear.set(p, off - sunk);
    n.lerp(light, 1 - smoothstep(clear.get(p), 0, 0.006)).normalize();
  }
}

// ---- Boots ----
/** Finds her right leg, in its leggings, on a line out from its middle: how far away it is, and the bones that hold it there. */
const leg = (() => {
  const parts = garment.faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]].map((i) => garment.verts[i]))).filter((t) => t.every(({ p }) => p.x > 0 && p.x < 0.2 && p.y < 0.9));
  const ray = new THREE.Ray(), hit = V(), part = V();
  return (from, way) => {
    ray.set(from, way);
    let far = 0, w;
    for (const [a, b, c] of parts) {
      if (!ray.intersectTriangle(a.p, b.p, c.p, false, hit) || hit.distanceTo(from) < far) continue;
      far = hit.distanceTo(from), w = new Map();
      THREE.Triangle.getBarycoord(hit, a.p, b.p, c.p, part);
      for (const [v, share] of [[a, part.x], [b, part.y], [c, part.z]]) for (const [bone, x] of v.w) w.set(bone, (w.get(bone) ?? 0) + x * share);
    }
    return { far, w };
  };
})();
/** The same mesh on her other side. */
const mirrored = ({ verts, faces }) => ({
  verts: verts.map((v) => ({ ...v, p: V(-v.p.x, v.p.y, v.p.z), n: v.n && V(-v.n.x, v.n.y, v.n.z), w: new Map([...v.w].map(([b, w]) => [OTHER[b], w])) })),
  faces: faces.map((f) => [...f].reverse()),
});
const boots = makeBoots({ joint, leg, bones: NAMES, mirrored });
// Her leggings are slimmer behind the guards on her knees, so that they can't come through as she bends them.
for (const { p } of bodice.verts) {
  if (Math.abs(p.x) > 0.2 || p.y > 0.66) continue;
  const right = V(Math.abs(p.x), p.y, p.z);
  behindGuard(right);
  p.set(Math.sign(p.x) * right.x, p.y, right.z);
}
/** The underside of each heel. */
const heels = [-1, 1].map((side) => V(side * 0.0655, 0.0917, 0.0301));

// ---- The outline of the torso, so that clothes can be fitted around it ----
const ROWS = 72, COLUMNS = 72;
const bottom = hip.y - 0.09, top = Math.max(...bodice.verts.map((v) => v.p.y));
const depthAt = (y) => { const near = bodice.verts.filter((v) => Math.abs(v.p.y - y) < 0.012); return (Math.min(...near.map((v) => v.p.z)) + Math.max(...near.map((v) => v.p.z))) / 2; };
const torso = relaxTable();
function relaxTable() {
  const g = new THREE.BufferGeometry();
  const solid = clip(garment, (p) => 0.14 - Math.abs(p.x));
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
  for (let row = 1; row < ROWS; row++) radii[row] = radii[row].map((r, c) => (r ? Math.min(r, shoulder.x * 1.05) : radii[row - 1][c]));
  return { bottom, top: top - 0.004, rows: ROWS, columns: COLUMNS, middles, radii };
}

// ---- The picture of her clothes: the bodice on the left, unrolled with its front in the middle, and a sleeve on the right ----
/** The heights the bodice's picture reaches from and to, how much of the width it has, and what the sleeve's picture spans down her arm. */
const PICTURE = { low: 0.985, high: 1.53, bodice: 0.75, sleeve: { from: -0.2, to: 2.25, margin: 0.015 } };
/** Whatever is one plain dark blue takes its colour from the bottom of the picture, at the middle of a thread, where its weave is flat (70 times 16 threads go into its width). */
const PLAIN = [(26 + 2.5 / 16) / 70, 0];
/** The way round her at a point of the bodice, for one half of it: the seam runs down her back. */
function wayRound(p, side) {
  const row = clamp((p.y - torso.bottom) / (torso.top - torso.bottom), 0, 1) * (ROWS - 1);
  const z = lerp(torso.middles[Math.floor(row)], torso.middles[Math.min(ROWS - 1, Math.floor(row) + 1)], row % 1), a = Math.atan2(p.x, -(p.z - z));
  return a * side < -0.5 ? side * Math.PI : a;
}
const rims = loops(bodice).filter((l) => l.every((v) => v.p.y > 1.43));
/** The collar's top edge on her right, from her back round to the base of her throat, as angles and heights. */
const collar = rims.flat().filter((v) => v.p.x > 1e-4).map((v) => [wayRound(v.p, 1), v.p.y]).sort((a, b) => b[0] - a[0]);
const garb = (() => {
  const halves = [1, -1].map((side) => {
    // Her leggings need far fewer triangles than what is above them, and are one plain colour.
    const half = simplify(clip(bodice, (p) => side * p.x + 1e-7), 0.0005, (p) => (p.y > 0.83 ? Infinity : 1));
    return { faces: half.faces, verts: half.verts.map((v) => ({ ...v, uv: v.p.y < 0.9 ? PLAIN : [(wayRound(v.p, side) / (Math.PI * 2) + 0.5) * PICTURE.bodice, clamp((v.p.y - PICTURE.low) / (PICTURE.high - PICTURE.low), 0, 1)] })) };
  });
  const { from, to, margin } = PICTURE.sleeve, sleeve = sewSleeve({ arm, hole: ARMHOLE, cloth: garment, skin: whole });
  for (const v of sleeve.verts) v.uv = [PICTURE.bodice + (1 - PICTURE.bodice) * lerp(margin, 1 - margin, v.angle / (Math.PI * 2) + 0.5), 1 - (v.s - from) / (to - from)];
  // The collar's top edge is folded over, so that it has some thickness.
  const folds = rims.map((l) => {
    const rows = [[0, 0], [0.0024, 0.0004], [0.0032, -0.01]].map(([inwards, up]) => l.map((v) => ({ p: v.p.clone().addScaledVector(v.n, -inwards).add(V(0, up, 0)), w: v.w, uv: PLAIN })));
    return { verts: rows.flat(), faces: [0, 1].flatMap((r) => l.map((_, i) => [r * l.length + i, (r + 1) * l.length + i, (r + 1) * l.length + ((i + 1) % l.length), r * l.length + ((i + 1) % l.length)])) };
  });
  for (const m of [sleeve, ...folds]) normals(m);
  // Her hand and wrist are a little slimmer where the cloth covers them, so that they can't show through it.
  for (const v of skin.verts) if (Math.abs(v.p.x) > 0.3) {
    const at = V(Math.abs(v.p.x), v.p.y, v.p.z), near = sleeve.verts.reduce((a, b) => (b.p.distanceToSquared(at) < a.p.distanceToSquared(at) ? b : a));
    v.p.addScaledVector(v.n, -0.0045 * smoothstep(hemAt(near.angle) - near.s, 0.004, 0.05));
  }
  // The first and last columns of the sleeve are the same line of cloth, and around the shoulder it is lit like the bodice.
  for (let i = 0; i < sleeve.verts.length; i += sleeve.wide) { const a = sleeve.verts[i].n, b = sleeve.verts[i + sleeve.wide - 1].n; a.add(b).normalize(); b.copy(a); }
  for (const v of sleeve.verts) if (v.lit) v.n.lerp(v.lit, 1 - smoothstep(v.s, 0, 0.25)).normalize();
  return join(...halves, sleeve, mirrored(sleeve), ...folds);
})();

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
  head: { ...headSize(), mouth: +mouth.toFixed(4), held: heldBack(2) },
  picture: PICTURE,
  boots: { ...PLACES, rim: RIM },
  collar: collar.filter((_, i) => i % Math.ceil(collar.length / 40) === 0 || i === collar.length - 1).map((at) => at.map((x) => +x.toFixed(4))),
};
// Her hair covers the back and the top of her head, and her neck its lower end, so those parts are left out: how far back it is kept, at
// each height from her eyes.
const COVERED = [[-0.04, 0.08], [-0.03, 0.04], [-0.01, 0.031], [0, 0.02], [0.011, -0.028], [0.021, -0.053], [0.082, -0.06], [0.092, -0.11]];
const kept = (y) => { const i = y > COVERED.at(-1)[0] ? COVERED.length - 1 : COVERED.findIndex(([h]) => h >= y), [[a, from], [b, to]] = [COVERED[i - 1], COVERED[i]]; return lerp(from, to, clamp((y - a) / (b - a), 0, 1)); };
const shown = clip(head, (p) => (p.y - header.head.eyes < -0.04 ? Math.min(p.y - JAW + 0.012, (clear.get(p) ?? 1) + 0.002) : kept(p.y - header.head.eyes) - p.z));
// The net is as fine all around her head as it has to be at her lips, so what lies flat gets simpler. Around her eyes, nose and
// mouth, where the light and her looks bend it most, nearly all of it stays.
const FEATURES = [[0, -0.062, 0.03, 0.02, 9], [0, -0.036, 0.021, 0.024, 7], [0.037, 0.001, 0.036, 0.022, 9], [0.037, 0.022, 0.034, 0.014, 6]];
const lean = simplify(shown, 0.00022, ({ x, y, z }) => (z > 0.02 ? 1.5 : Math.max(2.6, ...FEATURES.map(([across, up, wide, high, care]) => care * (1 - smoothstep(Math.hypot((Math.abs(x) - across) / wide, (y - header.head.eyes - up) / high), 0.75, 1.15))))));
console.log('head from', shown.faces.reduce((n, f) => n + f.length - 2, 0), 'to', lean.faces.length, 'triangles');
writeModel(new URL('body.bin', OUT), header, { skin, head: join(lean, neck), eyes, lashes, bodice: garb, boots });
console.log(header.head, header.heels, 'bust', bust.toFixed(3));
for (const n of ['head', 'neck_01', 'upperarm_r', 'lowerarm_r', 'hand_r', 'spine_01', 'pelvis', 'thigh_r', 'calf_r', 'foot_r']) console.log(n.padEnd(12), joint(n).toArray().map((x) => x.toFixed(3)).join(' '));

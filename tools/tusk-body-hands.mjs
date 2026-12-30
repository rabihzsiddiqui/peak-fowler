// The hands and bracers of Tusk's body. They are the ones that he holds up in front of his own eyes, taken from the model
// that bake-tusk-hand.mjs made, so that both look the same: larger, one for each side, and with fewer triangles, since
// they are seen from further away. They use the same pictures, so run bake-tusk-hand.mjs first if that hand has to change.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { clip, join } from './mesh.mjs';
import { heel } from './sculpt-tusk-hand.mjs';
import { simplify } from './simplify.mjs';
import { solid } from './solid.mjs';
import { bracer } from './tusk-bracer.mjs';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** How much larger his body is than the hand in front of his eyes. */
const SIZE = 1.4;
/** How far the skin may move to save triangles, in metres. */
const OFF = 0.0018;
const DIGITS = ['thumb', 'index', 'middle', 'ring', 'pinky'], JOINTS = 3;
/** The numbers of the bones in that model: the palm, three to each digit, one half way round each joint, one half way round the wrist, and the forearm. */
const HALF = 1 + DIGITS.length * JOINTS, WRIST = HALF * 2 - 1, FOREARM = WRIST + 1;
/** Where that hand bends on its forearm. */
const BEND = V(0, -0.002, -0.015);

/** The parts of the model as lists of points, and what its file says about its digits. */
function read() {
  const file = readFileSync(new URL('../src/assets/tusk-hand/hand.bin', import.meta.url)), length = file.readUInt32LE(0), header = JSON.parse(file.toString('utf8', 4, 4 + length));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.length), parts = {};
  let offset = 4 + length;
  const next = (Type, count) => { const array = new Type(bytes, offset, count); offset += Math.ceil(array.byteLength / 4) * 4; return array; };
  for (const { name, vertices: n, indices, pictured } of header.parts) {
    const p = next(Int16Array, n * 4), normal = next(Int8Array, n * 4), uv = pictured && next(Uint16Array, n * 2), bones = next(Uint8Array, n * 4), shares = next(Uint8Array, n * 4), order = next(Uint16Array, indices);
    parts[name] = {
      verts: Array.from({ length: n }, (_, i) => ({
        p: V(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]).multiplyScalar(header.scale), n: V(normal[i * 4], normal[i * 4 + 1], normal[i * 4 + 2]).normalize(),
        ...(uv && { uv: [uv[i * 2] / 65535, uv[i * 2 + 1] / 65535] }), holds: [0, 1, 2, 3].map((k) => [bones[i * 4 + k], shares[i * 4 + k] / 255]).filter(([, much]) => much),
      })),
      faces: Array.from({ length: indices / 3 }, (_, i) => [order[i * 3], order[i * 3 + 1], order[i * 3 + 2]]),
    };
  }
  return { digits: header.digits, parts };
}

/** Where the joints of each digit are in that model, with the end of its flesh. */
const jointsOf = (digits) => digits.map(({ at, long, straight, rest: [a, b, c, spread, twist] }) => {
  const p = V(...at), q = new THREE.Quaternion(), line = [p.clone()];
  [a, b, c].forEach((curl, s) => {
    q.multiply(new THREE.Quaternion(...straight[s])).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-curl, s ? 0 : spread, s ? 0 : twist, 'YXZ')));
    line.push(p.addScaledVector(V(0, 0, -1).applyQuaternion(q), long[s]).clone());
  });
  return line;
});

/** Points that lie in the same place, where the picture is cut. If one of them went, the skin would tear there. */
function pinned(mesh) {
  const known = new Map();
  for (const v of mesh.verts) { const key = v.p.toArray().map((x) => Math.round(x * 2e5)).join(), list = known.get(key) ?? known.set(key, []).get(key); list.push(v); }
  for (const list of known.values()) if (list.length > 1) for (const v of list) v.fixed = true;
  return mesh;
}

/**
 * Both hands. `bone` gives where a bone of his body starts, `number` its number, and `wide` how thick his arm is meant to be so far from
 * his wrist, in metres. The leather ends where `within` drops below zero. Gives new places for the bones of his fingers, and the parts for each side.
 */
export function bodyHands({ bone, number, wide, within }) {
  const { digits, parts } = read(), joints = jointsOf(digits);
  const skin = parts.skin, worn = plainBracer(parts.skin), hairs = strands(parts.hair);
  const wrist = bone('hand_r').start, elbow = bone('lowerarm_r').start, back = wrist.clone().sub(bone('middle_01_r').start).normalize(), up = bone('index_01_r').start.sub(bone('pinky_01_r').start).cross(back).normalize();
  const basis = (z) => { const side = up.clone().cross(z).normalize(); return new THREE.Matrix4().makeBasis(side, z.clone().cross(side).normalize(), z); };
  // The hand lies the way his own does, and the bracer along his forearm.
  const hand = basis(back), arm = basis(elbow.clone().sub(wrist).normalize()), toHand = (p) => p.clone().sub(BEND).multiplyScalar(SIZE).applyMatrix4(hand).add(wrist);
  const mirrored = (p) => V(-p.x, p.y, p.z), sides = [['r', (p) => p], ['l', mirrored]];
  const places = {};
  for (const [s, turn] of sides) joints.forEach((line, d) => line.slice(0, JOINTS).forEach((p, k) => (places[`${DIGITS[d]}_0${k + 1}_${s}`] = { start: turn(toHand(p)), end: turn(toHand(line[k + 1])) })));

  /** The bones of his body that hold what those of the model hold. His body has none that turn half way. */
  const held = (holds, s) => {
    const w = new Map(), add = (name, much) => w.set(number(`${name}_${s}`), (w.get(number(`${name}_${s}`)) ?? 0) + much), digit = (i) => `${DIGITS[Math.floor(i / JOINTS)]}_0${(i % JOINTS) + 1}`;
    for (const [b, much] of holds) {
      if (!b) add('hand', much);
      else if (b < HALF) add(digit(b - 1), much);
      else if (b < WRIST) { add(digit(b - HALF), much / 2); add((b - HALF) % JOINTS ? digit(b - HALF - 1) : 'hand', much / 2); }
      else if (b === WRIST) { add('hand', much / 2); add('lowerarm', much / 2); }
      else add('lowerarm', much);
    }
    return w;
  };

  /** How far the leather reaches from the middle of the arm, on average, so far from the wrist. */
  const girth = (z) => { let sum = 0, all = 0; for (const { p } of worn.verts) { const near = Math.exp(-(((p.z - z) / 0.012) ** 2)); sum += near * Math.hypot(p.x, p.y); all += near; } return (sum / all) * SIZE; };
  /** It is as thick as that arm at the wrist, and as his body's further up. */
  const alongArm = (p) => {
    const q = p.clone().sub(BEND).multiplyScalar(SIZE), slim = lerp(1, wide(q.z) / girth(p.z), smoothstep(p.z, 0, 0.06));
    q.x *= slim; q.y *= slim;
    return q.applyMatrix4(arm).add(wrist);
  };

  for (const v of skin.verts) { v.p = toHand(v.p); v.n.applyMatrix4(hand); v.w = held(v.holds, 'r'); }
  const moved = worn.verts.map(({ p }) => alongArm(p));
  worn.verts.forEach((v, i) => { v.p = moved[i]; v.n.applyMatrix4(arm); v.w = held(v.holds, 'r'); });
  for (const v of hairs.verts) { v.p = toHand(v.p); v.n.applyMatrix4(hand); v.w = held(v.holds, 'r'); }
  // His claws and the back of his hand matter most. Nobody looks far into his cuff.
  const less = simplify(pinned(skin), OFF), cuff = clip(worn, within);
  const left = ({ verts, faces }) => ({
    verts: verts.map((v) => ({ ...v, p: mirrored(v.p), n: mirrored(v.n), w: new Map([...v.w].map(([b, much]) => [mirrorOf(b), much])) })),
    faces: faces.map((f) => [...f].reverse()),
  });
  const names = ['hand', 'lowerarm', ...DIGITS.flatMap((d) => [1, 2, 3].map((k) => `${d}_0${k}`))], other = new Map(names.map((name) => [number(`${name}_r`), number(`${name}_l`)])), mirrorOf = (b) => other.get(b);
  const two = (mesh) => join(mesh, left(mesh));
  return { places, skin: two(less), worn: two(cuff), hair: two(hairs) };
}

/** The same bracer with fewer triangles, made to fit that hand. */
function plainBracer({ verts, faces }) {
  // Only the arm itself is under it. Thumb and fingers don't count.
  const own = faces.filter((f) => f.every((i) => verts[i].holds.every(([b]) => !b || b >= WRIST))), body = solid(verts.flatMap(({ p }) => p.toArray()), own.flat());
  const { leather, gold } = bracer((round, z, low) => { const x = Math.cos(round), y = Math.sin(round), far = 0.1; return far - body.ray(x * far, low + y * far, z, -x, -y, 0, far); }, true);
  const held = (z) => [...heel(z)], made = ({ points, faces }, holds) => ({ verts: points.map(({ p, n, uv }) => ({ p, n, uv, holds: holds(p.z) })), faces });
  return join(made(leather, held), made(gold, () => [[FOREARM, 1]]));
}

/** Some of the hair, with fewer points to each and thicker for that. Every hair of the model is four pieces long, with a pair of points for each and one at its end. */
function strands({ verts }) {
  const EACH = 9, out = { verts: [], faces: [] };
  for (let i = 0; i + EACH <= verts.length; i += EACH * 3) {
    const first = out.verts.length, thick = (a, b) => { const [p, q] = [verts[i + a], verts[i + b]], middle = p.p.clone().lerp(q.p, 0.5); for (const v of [p, q]) out.verts.push({ ...v, p: middle.clone().lerp(v.p, 2.2) }); };
    thick(0, 1); thick(4, 5);
    out.verts.push({ ...verts[i + 8] });
    out.faces.push([first, first + 1, first + 3], [first, first + 3, first + 2], [first + 2, first + 3, first + 4]);
  }
  return out;
}

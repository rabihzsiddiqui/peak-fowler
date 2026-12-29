// The arms of Kestrel's bodice, for bake-body.mjs: long sleeves that follow her arms, sewn on around her shoulders.
import * as THREE from 'three';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Her right arm at rest: where it starts, bends and ends, the ways along its parts, and where the outside of each is. The left one mirrors it. */
export function measureArm(joint) {
  const [start, elbow, wrist, middle, index, pinky] = ['upperarm', 'lowerarm', 'hand', 'middle_01', 'index_01', 'pinky_01'].map((name) => joint(`${name}_r`));
  const way = (from, to) => to.clone().sub(from).normalize(), upper = way(start, elbow), lower = way(elbow, wrist), hand = way(wrist, middle);
  // The outside is what faces away from her once the arm hangs at her side, worked out as in src/render/limbs.ts.
  const DOWN = V(0, -1, 0), basis = (a, b) => new THREE.Matrix4().makeBasis(a, b, V().crossVectors(a, b));
  const across = way(pinky, index).addScaledVector(hand, -way(pinky, index).dot(hand)).normalize();
  const hang = {
    upper: new THREE.Quaternion().setFromUnitVectors(upper, DOWN),
    lower: new THREE.Quaternion().setFromUnitVectors(lower, DOWN),
    hand: new THREE.Quaternion().setFromRotationMatrix(basis(DOWN.clone(), V(0, 0, -1)).multiply(basis(hand, across).transpose())),
  };
  const extra = hang.hand.clone().multiply(hang.lower.clone().invert()), twist = 2 * Math.atan2(extra.y, extra.w);
  hang.lower.premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(Math.sin(twist), Math.cos(twist)) / 2));
  const outer = Object.fromEntries(Object.entries(hang).map(([part, turn]) => [part, V(1, 0, 0).applyQuaternion(turn.invert())]));
  return { start, elbow, wrist, upper, lower, hand, outer, long: [start.distanceTo(elbow), elbow.distanceTo(wrist)] };
}

/** How far down an arm a point is: 0 at the shoulder, 1 at the bend of the elbow and 2 at the wrist. */
export function downArm({ start, elbow, wrist, upper, lower, long }, at) {
  const p = V(Math.abs(at.x), at.y, at.z), bend = upper.clone().add(lower).normalize();
  const before = elbow.clone().sub(p).dot(bend) / upper.dot(bend);
  if (before > 0) { const from = p.clone().sub(start).dot(upper); return from / Math.max(1e-6, from + before); }
  const after = p.clone().sub(elbow).dot(bend) / lower.dot(bend), left = wrist.clone().sub(p).dot(lower);
  return left > 0 ? 1 + after / (after + left) : 2 - left / long[1];
}

/** Finds where a line out of the middle of an arm meets a mesh: how far away, the way it faces there, and the bones that hold it. */
function caster(mesh) {
  const triangles = mesh.faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]].map((i) => mesh.verts[i]))).filter((t) => t.every((v) => v.p.x > 0.05 && v.p.y > 0.98));
  const ray = new THREE.Ray(), at = V(), part = V(), flat = new THREE.Triangle();
  return (from, way) => {
    ray.set(from, way);
    let best = Infinity, found;
    for (const t of triangles) {
      if (!ray.intersectTriangle(t[0].p, t[1].p, t[2].p, false, at)) continue;
      const far = at.distanceTo(from);
      if (far < best) best = far, found = t;
    }
    if (!found) return;
    const p = from.clone().addScaledVector(way, best), n = V(), w = new Map();
    flat.set(...found.map((v) => v.p)).getBarycoord(p, part);
    part.toArray().forEach((share, k) => { n.addScaledVector(found[k].n, share); for (const [bone, x] of found[k].w) w.set(bone, (w.get(bone) ?? 0) + x * share); });
    return { far: best, n: n.normalize(), w };
  };
}

/** Points around and down each sleeve, where its hem is, how far the hem's point reaches onto the hand, and how far the cloth is from her skin. */
const AROUND = 28, DOWN = 34, HEM = 2.05, POINT = 0.15, ROOM = 0.0026;
/** How far down the arm the hem is at a place round it. It sweeps out to a point on the back of her hand, and is a little higher on the inside. */
export const hemAt = (angle) => HEM + POINT * Math.max(0, 1 - Math.abs(angle) / 1.9) ** 1.6 - 0.03 * smoothstep(Math.abs(angle), 1.2, Math.PI);
/** How much wider or slimmer than her arm the sleeve is cut: flat in front of the armpit, close around the elbow, above all from front to back, and opening out at the hem. */
const cut = (s, angle) => (1 - (0.07 + 0.17 * Math.sin(angle) ** 2) * Math.exp(-(((s - 1.02) / 0.2) ** 2))) * (1 + 0.2 * smoothstep(s, 1.65, 2.05))
  * (1 - 0.2 * Math.exp(-(((s - 0.18) / 0.13) ** 2) - ((angle - 1.8) / 0.75) ** 2));

/**
 * Her right sleeve. `cloth` is the garment before the bodice was cut from it and `skin` is her body. `hole` is the plane it is
 * sewn on along. Every point has `s`, how far down the arm it is, and `angle`, the way round it: 0 on the outside, then to the front.
 */
export function sewSleeve({ arm, hole, cloth, skin }) {
  const { start, elbow, wrist, upper, lower, hand, outer, long } = arm, onCloth = caster(cloth), onSkin = caster(skin), out = hole.normal;
  const rows = Array.from({ length: DOWN + 1 }, (_, r) => {
    // Rows lie closer together around the elbow, where it bends.
    const t = r / DOWN, even = t * HEM, down = even + 0.05 * Math.sin((even - 1) * Math.PI);
    return Array.from({ length: AROUND + 1 }, (_, c) => {
      const angle = (c / AROUND) * Math.PI * 2 - Math.PI, s = down + (hemAt(angle) - HEM) * smoothstep(t, 0.72, 1);
      const middle = s < 1 ? start.clone().lerp(elbow, s) : s < 2 ? elbow.clone().lerp(wrist, s - 1) : wrist.clone().addScaledVector(hand, (s - 2) * long[1]);
      const across = out.clone().lerp(upper, smoothstep(s, 0, 0.5)).lerp(lower, smoothstep(s, 0.65, 1.35)).lerp(hand, smoothstep(s, 1.8, 2.15)).normalize();
      const aside = outer.upper.clone().lerp(outer.lower, smoothstep(s, 0.75, 1.25)).lerp(outer.hand, smoothstep(s, 1.75, 2.05));
      aside.addScaledVector(across, -aside.dot(across)).normalize();
      const ahead = V().crossVectors(across, aside);
      if (ahead.z > 0) ahead.negate();
      const way = aside.multiplyScalar(Math.cos(angle)).addScaledVector(ahead, Math.sin(angle));
      const worn = s < 1.7 ? onCloth(middle, way) : undefined, bare = onSkin(middle, way), own = smoothstep(s, 0, 0.35);
      return { s, angle, middle, way, far: (worn ? lerp(worn.far, (bare ?? worn).far + ROOM, own) : bare.far + ROOM) * cut(s, angle), n: worn?.n, w: (worn && own < 0.5 ? worn : (bare ?? worn)).w };
    });
  });
  // Cloth lies more evenly than the arm under it.
  for (let k = 0; k < 3; k++) {
    const far = rows.map((row) => row.map((v) => v.far)), at = (r, c) => far[clamp(r, 0, DOWN)][(c + AROUND) % AROUND];
    rows.forEach((row, r) => row.forEach((v, c) => { v.far = lerp(v.far, (at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1)) / 4, 0.5 * smoothstep(v.s, 0.05, 0.4)); }));
  }
  const place = ({ middle, way }, far) => middle.clone().addScaledVector(way, far);
  /** `lit` is the way the garment faces there. */
  const net = rows.map((row) => row.map((v) => ({ p: place(v, v.far), w: v.w, s: v.s, angle: v.angle, lit: v.n })));
  // Its top is tucked in under the bodice. Its hem is a raised edge that turns in towards her wrist.
  net.unshift(...[[0.024, 0.006], [0.007, 0.0012]].map(([inwards, under]) => net[0].map((v) => ({ ...v, p: v.p.clone().addScaledVector(out, -inwards).addScaledVector(v.lit, -under) }))));
  const last = rows.at(-1), before = rows.at(-2);
  const lip = (share, lift, drop) => last.map((v, c) => ({
    p: place({ middle: before[c].middle.clone().lerp(v.middle, share), way: v.way }, lerp(before[c].far, v.far, share) + lift).addScaledVector(hand, drop),
    w: v.w, s: lerp(before[c].s, v.s, share), angle: v.angle,
  }));
  net.splice(-1, 1, lip(0.62, 0, 0), lip(0.66, 0.0013, 0), lip(1, 0.0014, 0), lip(1, -0.0016, 0.0008));
  const wide = AROUND + 1, verts = net.flat(), faces = [];
  for (let r = 0; r + 1 < net.length; r++) for (let c = 0; c + 1 < wide; c++) { const a = r * wide + c; faces.push([a, a + wide, a + wide + 1, a + 1]); }
  return { verts, faces, wide };
}

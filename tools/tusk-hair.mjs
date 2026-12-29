// The hair on Tusk's first-person hand: a dark fringe that spills out from under his cuff, thickest on the little finger's
// side, and thinner hair over the back of the hand. Every hair is a narrow ribbon of its own.
import * as THREE from 'three';
import { furrows, hash, noise } from './tusk-hand-skin.mjs';

const { lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PARTS = 4;

/** How thickly hair grows at a place on the skin, from 0 to 1, `ahead` being how far in millimetres it lies in front of the cuff. */
export function hairiness(p, n, ahead) {
  const x = p.x * 1000, z = p.z * 1000, back = smoothstep(n.y + n.x * 0.75, 0.05, 0.6) * smoothstep(x, -44, -34);
  if (ahead < -7 || !back) return 0;
  const outer = smoothstep(x, 8, 44), clumps = smoothstep(noise(x * 0.13, z * 0.09, 3), 0.25, 0.7);
  const fringe = Math.exp(-Math.max(0, ahead) / lerp(8, 16, outer)) * lerp(0.75, 1, outer), rest = 0.05 * smoothstep(z, -112, -80) + 0.09 * outer * smoothstep(z, -100, -70);
  return back * (fringe * (0.45 + 0.55 * clumps) + rest);
}

/** How much of the skin is dark with the roots of hair, and with hair too fine to build. */
export function stubble(p, n, ahead) {
  const x = p.x * 1000, z = p.z * 1000, bend = (noise(x * 0.11, z * 0.11, 5) - 0.5) * 9, thick = hairiness(p, n, ahead);
  return thick && Math.min(1, thick * (0.3 + 1.5 * Math.max(furrows((x + z * 0.45 + bend) / 0.95, z, 401), furrows((x + z * 0.8 - bend * 0.7) / 1.2, z, 409))));
}

/**
 * Grows `many` hairs on a mesh. `far` gives the distance to the skin for a point of it, and `ahead` how far something lies
 * in front of the cuff.
 */
export function hair(mesh, many, far, slope, ahead) {
  let seed = 1;
  const random = () => hash(seed++, 2.7, 5.1);
  // Where they grow: more on big triangles, and where hair is thick.
  const sum = [];
  let all = 0;
  for (const f of mesh.faces) {
    const [a, b, c] = f.map((i) => mesh.points[i]), middle = a.p.clone().add(b.p).add(c.p).divideScalar(3);
    all += a.claw ? 0 : b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p)).length() * hairiness(middle, a.n, ahead(middle));
    sum.push(all);
  }
  const points = [], faces = [];
  for (let h = 0; h < many; h++) {
    const at = random() * all;
    let low = 0, high = sum.length - 1;
    while (low < high) { const half = (low + high) >> 1; if (sum[half] < at) low = half + 1; else high = half; }
    const f = mesh.faces[low].map((i) => mesh.points[i]);
    let u = random(), v = random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const root = V().addScaledVector(f[0].p, 1 - u - v).addScaledVector(f[1].p, u).addScaledVector(f[2].p, v), n = V().addScaledVector(f[0].n, 1 - u - v).addScaledVector(f[1].n, u).addScaledVector(f[2].n, v).normalize();
    const w = new Map();
    f.forEach((corner, i) => { for (const [bone, much] of corner.w) w.set(bone, (w.get(bone) ?? 0) + much * [1 - u - v, u, v][i]); });
    const skin = far(f[0]), front = ahead(root), outer = smoothstep(root.x * 1000, 5, 42), near = Math.exp(-Math.max(0, front) / 13);
    // Hair of one tuft leans the same way, towards the fingers and away from the thumb.
    const tuft = (noise(root.x * 130, root.z * 130, 9) - 0.5) * lerp(0.9, 1.6, near), lean = 0.3 + 0.35 * outer + tuft + (random() - 0.5) * lerp(0.45, 0.8, near);
    const way = V(Math.sin(lean), 0, -Math.cos(lean)), long = lerp(0.0085, lerp(0.0145, 0.021, outer), near) * (0.5 + 0.8 * random()), bow = (random() - 0.5) * 1.9 + tuft * 0.5, rise = lerp(0.22, 0.42, random()) + 0.15 * near, wide = lerp(0.00017, 0.00028, random()) * lerp(0.55, 1, near);
    const p = root.clone(), up = n.clone(), first = points.length;
    for (let s = 0; s <= PARTS; s++) {
      const t = s / PARTS;
      way.addScaledVector(up, -way.dot(up)).normalize();
      const side = way.clone().cross(up).normalize(), thin = wide * (1 - 0.8 * t * t), high = p.clone();
      // The light on a hair depends on how it lies.
      const facing = up.clone().addScaledVector(way, 0.5 - t).addScaledVector(side, (random() - 0.5) * 0.4).normalize();
      if (s < PARTS) for (const k of [-1, 1]) points.push({ p: high.clone().addScaledVector(side, k * thin), n: facing, uv: [0, 0], w });
      else points.push({ p: high, n: facing, uv: [0, 0], w });
      if (s === PARTS) break;
      // It rises off the skin and falls back towards it.
      p.addScaledVector(way, long / PARTS).addScaledVector(up, (long / PARTS) * rise * (1 - 1.7 * t));
      const g = V(), away = skin(p.x, p.y, p.z);
      slope(skin, p, g);
      up.copy(g).normalize();
      if (away < 0.0002) p.addScaledVector(up, 0.0002 - away);
      way.applyAxisAngle(up, bow / PARTS);
    }
    for (let s = 0; s < PARTS; s++) { const a = first + s * 2; if (s < PARTS - 1) faces.push([a, a + 1, a + 3], [a, a + 3, a + 2]); else faces.push([a, a + 1, a + 2]); }
  }
  return { points, faces };
}

// Fewer triangles for the same shape. Points are taken away one by one, those that matter least first, by sliding each
// into a neighbour. The points that stay keep their place, normal, colour and bones, so the light falls on the
// simpler mesh as it did on the fine one. (Garland and Heckbert's way of measuring, with whole points only.)
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A heap of [cost, ...] with the lowest first. */
class Heap {
  list = [];
  push(item) {
    const { list } = this;
    let i = list.push(item) - 1;
    for (let up = (i - 1) >> 1; i && list[up][0] > item[0]; i = up, up = (i - 1) >> 1) list[i] = list[up], list[up] = item;
  }
  pop() {
    const { list } = this, top = list[0], last = list.pop();
    if (!list.length) return top;
    let i = 0;
    for (;;) {
      let low = 2 * i + 1;
      if (low >= list.length) break;
      if (low + 1 < list.length && list[low + 1][0] < list[low][0]) low++;
      if (list[low][0] >= last[0]) break;
      list[i] = list[low];
      i = low;
    }
    list[i] = last;
    return top;
  }
}

/**
 * Simplifies a mesh until the next step would move its surface by more than `off` metres. `care` says how much more a
 * place matters than others, and points that are `fixed` stay. A change of colour from black to white counts as much as `tint` metres.
 */
export function simplify({ verts, faces }, off, care = () => 1, tint = 0.012) {
  const triangles = faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]])).filter(([a, b, c]) => a !== b && b !== c && a !== c);
  const around = verts.map(() => new Set()), gone = new Uint8Array(triangles.length), dead = new Uint8Array(verts.length), turn = new Uint32Array(verts.length);
  triangles.forEach((t, i) => t.forEach((v) => around[v].add(i)));
  const weight = verts.map((v) => care(v.p, v)), Q = verts.map(() => new Float64Array(10)), share = new Float64Array(verts.length);
  const plane = (q, n, d, w) => {
    const { x, y, z } = n;
    [x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d].forEach((v, i) => (q[i] += v * w));
  };
  const cross = (a, b, c) => V().subVectors(b, a).cross(V().subVectors(c, a));
  const edges = new Map();
  triangles.forEach((t, i) => {
    const [a, b, c] = t.map((v) => verts[v].p), n = cross(a, b, c), area = n.length() / 2;
    if (area < 1e-14) return;
    n.normalize();
    for (const v of t) plane(Q[v], n, -n.dot(a), area), share[v] += area;
    t.forEach((v, k) => { const u = t[(k + 1) % 3], key = v < u ? v * 1e6 + u : u * 1e6 + v; edges.set(key, edges.has(key) ? null : [v, u, n]); });
  });
  // Open edges keep their line.
  const rim = new Uint8Array(verts.length);
  for (const edge of edges.values()) {
    if (!edge) continue;
    const [v, u, n] = edge, along = verts[u].p.clone().sub(verts[v].p), long = along.lengthSq(), wall = along.cross(n).normalize();
    for (const k of [v, u]) plane(Q[k], wall, -wall.dot(verts[v].p), long * 6), rim[k] = 1;
  }
  const isRim = (v, u) => { let n = 0; for (const t of around[v]) if (triangles[t].includes(u)) n++; return n === 1; };
  const far = (q, { x, y, z }) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  const both = new Float64Array(10);
  /** How far the surface moves when `v` slides into `u`. */
  const cost = (v, u) => {
    for (let i = 0; i < 10; i++) both[i] = Q[v][i] + Q[u][i];
    const moved = Math.sqrt(Math.max(0, far(both, verts[u].p)) / (share[v] || 1e-12));
    const c = verts[v].c, d = verts[u].c, tone = c ? Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]) * tint : 0;
    let held = 0;
    for (const [bone, much] of verts[v].w) held += Math.abs(much - (verts[u].w.get(bone) ?? 0));
    for (const [bone, much] of verts[u].w) if (!verts[v].w.has(bone)) held += much;
    const turned = verts[v].n && verts[u].n ? (1 - verts[v].n.dot(verts[u].n)) * 0.003 : 0;
    return (moved + tone + held * 0.003 + turned) * Math.max(weight[v], weight[u]);
  };
  const heap = new Heap();
  const near = (v) => { const out = new Set(); for (const t of around[v]) for (const u of triangles[t]) if (u !== v) out.add(u); return out; };
  const offer = (v) => {
    if (verts[v].fixed) return;
    let best, least = Infinity;
    for (const u of near(v)) {
      if (rim[v] && !(rim[u] && isRim(v, u))) continue;
      const c = cost(v, u);
      if (c < least) least = c, best = u;
    }
    if (best !== undefined && least < off) heap.push([least, v, best, turn[v]]);
  };
  verts.forEach((_, v) => offer(v));
  const possible = (v, u) => {
    const mine = near(v), theirs = near(u);
    let shared = 0;
    for (const x of mine) if (theirs.has(x)) shared++;
    let between = 0;
    for (const t of around[v]) if (triangles[t].includes(u)) between++;
    if (shared !== between) return false;
    for (const t of around[v]) {
      if (triangles[t].includes(u)) continue;
      const before = triangles[t].map((k) => verts[k].p), after = triangles[t].map((k) => verts[k === v ? u : k].p);
      const a = cross(...before), b = cross(...after), long = b.length();
      if (a.dot(b) < 0.35 * a.length() * long) return false;
      // No slivers.
      const longest = Math.max(after[0].distanceToSquared(after[1]), after[1].distanceToSquared(after[2]), after[2].distanceToSquared(after[0]));
      if (long < longest * 0.12) return false;
    }
    return true;
  };
  while (heap.list.length) {
    const [, v, u, when] = heap.pop();
    if (dead[v] || dead[u] || turn[v] !== when) continue;
    if (!possible(v, u)) continue;
    for (const t of [...around[v]]) {
      if (triangles[t].includes(u)) {
        gone[t] = 1;
        for (const k of triangles[t]) around[k].delete(t);
      } else {
        triangles[t] = triangles[t].map((k) => (k === v ? u : k));
        around[u].add(t);
      }
    }
    dead[v] = 1;
    for (let i = 0; i < 10; i++) Q[u][i] += Q[v][i];
    share[u] += share[v];
    weight[u] = Math.max(weight[u], weight[v] * 0.8);
    for (const k of [u, ...near(u)]) turn[k]++, offer(k);
  }
  const left = triangles.filter((_, i) => !gone[i]), used = new Map(), out = [];
  return { faces: left.map((t) => t.map((i) => { if (!used.has(i)) used.set(i, out.push(verts[i]) - 1); return used.get(i); })), verts: out };
}

/** Splits every triangle that `where` picks into four, with new points on the middle of its sides. Neighbours that stay are cut to fit. */
export function refine({ verts, faces }, where, rounds = 1) {
  const triangles = faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]]));
  const all = [...verts], halves = new Map(), chosen = triangles.map((t) => t.some((i) => where(verts[i].p)));
  const half = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!halves.has(key)) {
      const w = new Map();
      for (const v of [a, b]) for (const [bone, much] of all[v].w) w.set(bone, (w.get(bone) ?? 0) + much / 2);
      // A curved side, from the way the surface faces at both ends.
      const [p, q] = [all[a], all[b]], middle = p.p.clone().lerp(q.p, 0.5), n = p.n && q.n ? p.n.clone().add(q.n).normalize() : undefined;
      if (n) for (const v of [p, q]) middle.addScaledVector(v.n, 0.25 * v.p.clone().sub(middle).dot(v.n));
      halves.set(key, all.push({ p: middle, n, w }) - 1);
    }
    return halves.get(key);
  };
  triangles.forEach((t, i) => { if (chosen[i]) t.forEach((a, k) => half(a, t[(k + 1) % 3])); });
  const known = (a, b) => halves.get(a < b ? `${a},${b}` : `${b},${a}`);
  const out = [];
  for (const [a, b, c] of triangles) {
    const cut = [known(a, b), known(b, c), known(c, a)], n = cut.filter((x) => x !== undefined).length;
    if (!n) out.push([a, b, c]);
    else if (n === 3) out.push([a, cut[0], cut[2]], [b, cut[1], cut[0]], [c, cut[2], cut[1]], cut);
    else {
      // Turned so that the first side is cut, and with two cuts the second one as well.
      const k = n === 1 ? cut.findIndex((x) => x !== undefined) : (cut.findIndex((x) => x === undefined) + 1) % 3, t = [a, b, c], [p, q, r] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
      const m = cut[k], s = cut[(k + 1) % 3];
      if (n === 1) out.push([p, m, r], [m, q, r]);
      else out.push([m, q, s], [p, m, s], [p, s, r]);
    }
  }
  const made = { verts: all, faces: out };
  return rounds > 1 ? refine(made, where, rounds - 1) : made;
}

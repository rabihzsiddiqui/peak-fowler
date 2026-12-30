// Flattens the skin of a mesh onto a picture with as little stretching as possible, piece by piece. It starts from a flat
// layout that is already right but stretched, and lets every triangle pull towards its true size and shape.
// (Liu and others' "as rigid as possible" way: turn each triangle to fit, then place the points, over and over.)
// A mesh is { verts: [{ p }], uv: [[u, v]], faces: [[{ v, t } x 3]] }, with places on the picture counted by `t`.

/** The pieces of the picture, as lists of faces. */
export function pieces({ uv, faces }) {
  const root = uv.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (const [a, b, c] of faces) root[find(a.t)] = find(b.t), root[find(b.t)] = find(c.t);
  const all = new Map();
  for (const f of faces) { const r = find(f[0].t); all.set(r, [...(all.get(r) ?? [])]); all.get(r).push(f); }
  return [...all.values()].sort((a, b) => b.length - a.length);
}

/** Flattens one piece. Gives a map from picture point to its place in metres. `place` may give points a different place for this. */
export function unfold(mesh, faces, rounds = 120, place = (v) => v.p) {
  const number = new Map(), ids = [];
  for (const f of faces) for (const { t } of f) if (!number.has(t)) number.set(t, ids.push(t) - 1);
  const n = ids.length, m = faces.length;
  // Each triangle flat on the ground, and how strongly each of its sides holds.
  const flat = new Float64Array(m * 6), hold = new Float64Array(m * 3), at = new Int32Array(m * 3);
  let real = 0, drawn = 0;
  faces.forEach((f, i) => {
    const [a, b, c] = f.map(({ v }) => place(mesh.verts[v])), ab = b.clone().sub(a), ac = c.clone().sub(a), long = ab.length(), x = ab.dot(ac) / long, y = Math.sqrt(Math.max(1e-16, ac.lengthSq() - x * x));
    const [ua, ub, uc] = f.map(({ t }) => mesh.uv[t]), turn = (ub[0] - ua[0]) * (uc[1] - ua[1]) - (uc[0] - ua[0]) * (ub[1] - ua[1]);
    flat.set([0, 0, long, 0, x, Math.sign(turn) * y], i * 6);
    real += (long * y) / 2; drawn += Math.abs(turn) / 2;
    f.forEach(({ t }, k) => (at[i * 3 + k] = number.get(t)));
    // The cotangent of the corner across from each side.
    for (let k = 0; k < 3; k++) {
      const p = [a, b, c], o = p[(k + 2) % 3], s = p[k].clone().sub(o), r = p[(k + 1) % 3].clone().sub(o);
      hold[i * 3 + k] = Math.max(0.05, Math.min(6, s.dot(r) / Math.max(1e-12, s.clone().cross(r).length())));
    }
  });
  const grow = Math.sqrt(real / drawn), X = new Float64Array(n * 2);
  ids.forEach((t, i) => { X[i * 2] = mesh.uv[t][0] * grow; X[i * 2 + 1] = mesh.uv[t][1] * grow; });
  // Points and what they are tied to.
  const rows = Array.from({ length: n }, () => new Map());
  for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) {
    const a = at[i * 3 + k], b = at[i * 3 + ((k + 1) % 3)], w = hold[i * 3 + k];
    rows[a].set(b, (rows[a].get(b) ?? 0) + w); rows[b].set(a, (rows[b].get(a) ?? 0) + w);
  }
  const from = new Int32Array(n + 1), to = [], tie = [], sum = new Float64Array(n);
  rows.forEach((row, i) => { for (const [j, w] of row) to.push(j), tie.push(w), (sum[i] += w); from[i + 1] = to.length; });
  const times = (x, out) => { for (let i = 0; i < n; i++) { let a = (sum[i] + 1e-7) * x[i * 2], b = (sum[i] + 1e-7) * x[i * 2 + 1]; for (let k = from[i]; k < from[i + 1]; k++) a -= tie[k] * x[to[k] * 2], b -= tie[k] * x[to[k] * 2 + 1]; out[i * 2] = a; out[i * 2 + 1] = b; } };
  const B = new Float64Array(n * 2), R = new Float64Array(n * 2), D = new Float64Array(n * 2), AD = new Float64Array(n * 2), dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < n * 2; i++) B[i] = 1e-7 * X[i];
    for (let i = 0; i < m; i++) {
      // The turn that best takes the flat triangle to where its corners are now.
      let c = 0, s = 0;
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3, w = hold[i * 3 + k], fx = flat[i * 6 + k * 2] - flat[i * 6 + j * 2], fy = flat[i * 6 + k * 2 + 1] - flat[i * 6 + j * 2 + 1], a = at[i * 3 + k] * 2, b = at[i * 3 + j] * 2, ux = X[a] - X[b], uy = X[a + 1] - X[b + 1];
        c += w * (fx * ux + fy * uy); s += w * (fx * uy - fy * ux);
      }
      const l = Math.hypot(c, s) || 1;
      c /= l; s /= l;
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3, w = hold[i * 3 + k], fx = flat[i * 6 + k * 2] - flat[i * 6 + j * 2], fy = flat[i * 6 + k * 2 + 1] - flat[i * 6 + j * 2 + 1], a = at[i * 3 + k] * 2, b = at[i * 3 + j] * 2, x = w * (c * fx - s * fy), y = w * (s * fx + c * fy);
        B[a] += x; B[a + 1] += y; B[b] -= x; B[b + 1] -= y;
      }
    }
    // Places the points, by conjugate gradients from where they are.
    times(X, AD);
    for (let i = 0; i < n * 2; i++) D[i] = R[i] = B[i] - AD[i];
    let r = dot(R, R);
    for (let step = 0; step < 60 && r > 1e-16; step++) {
      times(D, AD);
      const a = r / dot(D, AD);
      for (let i = 0; i < n * 2; i++) X[i] += a * D[i], R[i] -= a * AD[i];
      const next = dot(R, R);
      for (let i = 0; i < n * 2; i++) D[i] = R[i] + (next / r) * D[i];
      r = next;
    }
  }
  return { points: new Map(ids.map((t, i) => [t, [X[i * 2], X[i * 2 + 1]]])), area: real };
}

/**
 * Lays flat pieces side by side on a square picture, as large as they will go. Each piece is a list of triangles of [x, y] in
 * metres. Gives, for each, a function from its own places to the picture's, and how many metres the picture is wide.
 */
export function pack(shapes, turns = 24, cells = 176, gap = 1) {
  const order = shapes.map((_, i) => i).sort((a, b) => areaOf(shapes[b]) - areaOf(shapes[a]));
  const stamp = (tris, scale, angle) => {
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale, points = tris.map((t) => t.map(([x, y]) => [c * x - s * y, s * x + c * y]));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of points) for (const [x, y] of t) x0 = Math.min(x0, x), y0 = Math.min(y0, y), x1 = Math.max(x1, x), y1 = Math.max(y1, y);
    const w = Math.ceil(x1 - x0) + 2 * gap + 1, h = Math.ceil(y1 - y0) + 2 * gap + 1, on = new Uint8Array(w * h);
    for (const t of points) {
      const [a, b, d] = t.map(([x, y]) => [x - x0 + gap, y - y0 + gap]), area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]) - gap)); y <= Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], d[1]) + gap)); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]) - gap)); x <= Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], d[0]) + gap)); x++) {
        // Whether this cell is within a gap of the triangle.
        const inside = [[a, b], [b, d], [d, a]].every(([p, q]) => ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) * Math.sign(area || 1) >= -gap * Math.hypot(q[0] - p[0], q[1] - p[1]));
        if (inside) on[y * w + x] = 1;
      }
    }
    const spots = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x] && !(on[y * w + x - 1] && on[y * w + x + 1] && on[(y - 1) * w + x] && on[(y + 1) * w + x])) spots.push([x, y]);
    const all = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x]) all.push([x, y]);
    return { w, h, spots, all, c, s, x0, y0 };
  };
  const attempt = (metres) => {
    const scale = cells / metres, taken = new Uint8Array(cells * cells), out = [];
    for (const i of order) {
      let best = null;
      for (let k = 0; k < (shapes[i].still ? 1 : turns); k++) {
        const m = stamp(shapes[i], scale, (k / turns) * Math.PI * 2);
        if (m.w > cells || m.h > cells) continue;
        search: for (let y = 0; y <= cells - m.h; y++) for (let x = 0; x <= cells - m.w; x++) {
          const cost = Math.max(x + m.w, (y + m.h) * 1.0001) * 4 + x + y;
          if (best && cost >= best.cost) continue;
          if (m.spots.some(([a, b]) => taken[(y + b) * cells + x + a])) continue;
          best = { cost, m, x, y };
          if (x === 0) break search;
          break;
        }
      }
      if (!best) return null;
      const { m, x, y } = best;
      for (const [a, b] of m.all) taken[(y + b) * cells + x + a] = 1;
      out[i] = ([p, q]) => [(m.c * p - m.s * q - m.x0 + gap + x) / cells, (m.s * p + m.c * q - m.y0 + gap + y) / cells];
    }
    return out;
  };
  let low = Math.sqrt(shapes.reduce((sum, s) => sum + areaOf(s), 0)), high = low * 2.2, best;
  for (let i = 0; i < 9; i++) {
    const middle = (low + high) / 2, laid = attempt(middle);
    if (laid) best = { laid, metres: middle }, high = middle;
    else low = middle;
  }
  return best;
}
const areaOf = (tris) => tris.reduce((sum, [a, b, c]) => sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0);

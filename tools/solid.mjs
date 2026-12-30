// Answers questions about where a skin of small triangles lies: how far one can see from a place, and what is nearest to it.
import * as THREE from 'three';

/**
 * Sorts the triangles into small boxes, so that what lies near a place is found at once. `P` has the points one number after
 * the other, and `F` the triangles.
 */
export function solid(P, F, cell = 0.0035) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { low[i % 3] = Math.min(low[i % 3], P[i]); high[i % 3] = Math.max(high[i % 3], P[i]); }
  for (let k = 0; k < 3; k++) { low[k] -= cell / 2; high[k] += cell / 2; }
  const [nx, ny, nz] = low.map((a, k) => Math.ceil((high[k] - a) / cell)), start = new Int32Array(nx * ny * nz + 1), many = F.length / 3;
  const span = (t, k) => { const a = P[F[t * 3] * 3 + k], b = P[F[t * 3 + 1] * 3 + k], c = P[F[t * 3 + 2] * 3 + k]; return [Math.floor((Math.min(a, b, c) - low[k]) / cell), Math.floor((Math.max(a, b, c) - low[k]) / cell)]; };
  const each = (t, what) => { const [x0, x1] = span(t, 0), [y0, y1] = span(t, 1), [z0, z1] = span(t, 2); for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) what(x + nx * (y + ny * z)); };
  for (let t = 0; t < many; t++) each(t, (c) => start[c + 1]++);
  for (let c = 0; c < nx * ny * nz; c++) start[c + 1] += start[c];
  const next = start.slice(), list = new Int32Array(start[nx * ny * nz]);
  for (let t = 0; t < many; t++) each(t, (c) => { list[next[c]++] = t; });

  /** How far a ray goes from a place before it meets the skin, or `far`. It passes through the triangles that `skip` picks. */
  const ray = (x, y, z, dx, dy, dz, far, skip) => {
    const at = [x - low[0], y - low[1], z - low[2]], way = [dx, dy, dz], c = at.map((v) => Math.floor(v / cell)), step = way.map(Math.sign), size = [nx, ny, nz];
    const each = way.map((v) => (v ? cell / Math.abs(v) : Infinity)), until = way.map((v, k) => (v ? ((v > 0 ? c[k] + 1 : c[k]) * cell - at[k]) / v : Infinity));
    let best = far;
    for (let t = 0; t < best;) {
      if (c.every((v, k) => v >= 0 && v < size[k])) {
        const box = c[0] + nx * (c[1] + ny * c[2]);
        for (let i = start[box]; i < start[box + 1]; i++) {
          const f = list[i] * 3, a = F[f] * 3, b = F[f + 1] * 3, d = F[f + 2] * 3;
          const ex = P[b] - P[a], ey = P[b + 1] - P[a + 1], ez = P[b + 2] - P[a + 2], gx = P[d] - P[a], gy = P[d + 1] - P[a + 1], gz = P[d + 2] - P[a + 2];
          const px = dy * gz - dz * gy, py = dz * gx - dx * gz, pz = dx * gy - dy * gx, det = ex * px + ey * py + ez * pz;
          if (Math.abs(det) < 1e-18) continue;
          const sx = x - P[a], sy = y - P[a + 1], sz = z - P[a + 2], u = (sx * px + sy * py + sz * pz) / det;
          if (u < 0 || u > 1) continue;
          const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (dx * qx + dy * qy + dz * qz) / det;
          if (v < 0 || u + v > 1) continue;
          const l = (gx * qx + gy * qy + gz * qz) / det;
          if (l > 0 && l < best && !(skip && skip(F[f]))) best = l;
        }
      }
      const k = until[0] < until[1] ? (until[0] < until[2] ? 0 : 2) : until[1] < until[2] ? 1 : 2;
      t = until[k]; until[k] += each[k]; c[k] += step[k];
    }
    return best;
  };

  const p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Triangle();
  /** The place on the skin nearest to `at`, the way it faces there, and how far above it `at` lies. Looks no further than `reach`. */
  const near = (at, reach = 0.006) => {
    const c = at.toArray().map((v, k) => Math.floor((v - low[k]) / cell)), r = Math.ceil(reach / cell), seen = new Set();
    let best = Infinity, up = null, place = null;
    for (let z = Math.max(0, c[2] - r); z <= Math.min(nz - 1, c[2] + r); z++) for (let y = Math.max(0, c[1] - r); y <= Math.min(ny - 1, c[1] + r); y++) for (let x = Math.max(0, c[0] - r); x <= Math.min(nx - 1, c[0] + r); x++) {
      const box = x + nx * (y + ny * z);
      for (let i = start[box]; i < start[box + 1]; i++) {
        if (seen.has(list[i])) continue;
        seen.add(list[i]);
        const f = list[i] * 3;
        t.a.fromArray(P, F[f] * 3); t.b.fromArray(P, F[f + 1] * 3); t.c.fromArray(P, F[f + 2] * 3);
        t.closestPointToPoint(at, q);
        const d = q.distanceToSquared(at);
        if (d < best) { best = d; up = t.getNormal(n).clone(); place = q.clone(); }
      }
    }
    return up && { place, up, away: Math.sqrt(best) * (p.subVectors(at, place).dot(up) < 0 ? -1 : 1) };
  };
  return { ray, near };
}

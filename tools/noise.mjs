// Patterns for painted skin: blotches, small cells, furrows and lines. One unit of length is whatever the caller takes it to be.
import * as THREE from 'three';

const { clamp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const bell = (d, w) => Math.exp(-((d / w) ** 2));
export const hash = (x, y = 0, z = 0) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth blotches from 0 to 1, one to each unit of length. */
export function noise(x, y = 0, z = 0) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t) => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), w = e(z - k);
  const row = (b, c) => { const p = hash(i, j + b, k + c); return p + (hash(i + 1, j + b, k + c) - p) * u; };
  const a = row(0, 0), b = row(0, 1), p = a + (row(1, 0) - a) * v, q = b + (row(1, 1) - b) * v;
  return p + (q - p) * w;
}
export const clouds = (x, y, z) => noise(x, y, z) * 0.57 + noise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.15;
/** Distance to the nearest edge between scattered cells, which looks like the plates of skin under a glass. */
export function cells(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let a = 9, b = 9;
  for (let p = i - 1; p < i + 2; p++) for (let q = j - 1; q < j + 2; q++) for (let r = k - 1; r < k + 2; r++) {
    const d = (p + hash(p, q, r) - x) ** 2 + (q + hash(q, r, p) - y) ** 2 + (r + hash(r, p, q) - z) ** 2;
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return Math.sqrt(b) - Math.sqrt(a);
}
/** Fine furrows across `c`, about one to each unit, that wander, fade and break off along their length. */
export function furrows(c, along, seed) {
  const i = Math.floor(c);
  let most = 0;
  for (let k = i - 1; k <= i + 1; k++) {
    const r = hash(k, seed, 1.7), at = k + 0.5 + (r - 0.5) * 0.7 + (noise(along * 0.12, k * 3.1, seed) - 0.5) * 0.5;
    const live = smoothstep(noise(along * 0.2 + r * 91, k * 7.7, seed), 0.28, 0.6) * (0.5 + 0.5 * hash(k, seed, 3.3));
    most = Math.max(most, live * bell(c - at, 0.13 + 0.09 * hash(k, seed, 9.1)));
  }
  return most;
}
/** Distance to a smooth line through [x, z] points, below zero on one side of it, and how far along it from 0 to 1. */
export function curve(points) {
  const at = new THREE.CatmullRomCurve3(points.map(([x, z]) => V(x, 0, z))).getPoints(48);
  return (x, z) => {
    let best = Infinity, t = 0, side = 1;
    for (let i = 0; i < 48; i++) {
      const a = at[i], b = at[i + 1], dx = b.x - a.x, dz = b.z - a.z, k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1), d = (x - a.x - dx * k) ** 2 + (z - a.z - dz * k) ** 2;
      if (d < best) { best = d; t = (i + k) / 48; side = Math.sign(dx * (z - a.z) - dz * (x - a.x)); }
    }
    return [Math.sqrt(best) * side, t];
  };
}
export const mix = (a, b, t) => { const k = t < 0 ? 0 : t > 1 ? 1 : t; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };

// Shared by the tools that build the hunters: reading the MakeHuman body, working on meshes, and writing models.
// A mesh is { verts, faces }. A vertex has a place `p`, a normal `n`, bone weights `w` (bone number to amount), and
// optionally a picture position `uv` or a colour `c`. Lengths are in metres.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

const { clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The same sliders for the left and right side. */
export const both = (folder, sliders) => Object.fromEntries(['l', 'r'].flatMap((side) => Object.entries(sliders).map(([name, amount]) => [`${folder}/${side}-${name}`, amount])));

/** Reads the MakeHuman body with its shape sliders applied, facing -z. `laid` holds the same faces as `groups`, as places on its picture. */
export function readHuman(source, shape) {
  const points = [], groups = {}, uv = [], laid = {};
  let group = '';
  for (const line of readFileSync(`${source}/3dobjs/base.obj`, 'utf8').split('\n')) {
    const [kind, ...rest] = line.trim().split(/\s+/);
    if (kind === 'v') points.push(V(...rest.map(Number)));
    else if (kind === 'g') group = rest[0];
    else if (kind === 'vt') uv.push(rest.map(Number));
    else if (kind === 'f') [groups, laid].forEach((list, k) => (list[group] ??= []).push(rest.map((p) => Number(p.split('/')[k]) - 1)));
  }
  for (const [name, amount] of Object.entries(shape)) {
    for (const line of gunzipSync(readFileSync(`${source}/targets/${name}.target.gz`)).toString().split('\n')) {
      const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
      if (line && line[0] !== '#' && z !== undefined) points[i].add(V(x, y, z).multiplyScalar(amount));
    }
  }
  // From decimetres facing +z to metres facing -z.
  for (const p of points) p.set(-p.x / 10, p.y / 10, -p.z / 10);

  // ---- Skeleton ----
  const rig = JSON.parse(readFileSync(`${source}/rigs/standard/rig.game_engine.json`));
  const sourceWeights = JSON.parse(readFileSync(`${source}/rigs/standard/weights.game_engine.json`)).weights;
  const NAMES = Object.keys(rig).filter((n) => n !== 'Root' && !n.startsWith('ball'));
  const depth = (n) => (rig[n].parent && rig[n].parent !== 'Root' ? 1 + depth(rig[n].parent) : 0);
  NAMES.sort((a, b) => depth(a) - depth(b));
  const middle = (indices) => indices.reduce((sum, i) => sum.add(points[i]), V()).divideScalar(indices.length);
  const cube = (name) => middle([...new Set(groups[name].flat())]);
  const locate = (end) => (end.cube_name ? cube(end.cube_name) : middle(end.vertex_indices ?? [end.vertex_index]));
  const joint = (name) => locate(rig[name].head);
  const weights = points.map(() => []);
  for (const [name, list] of Object.entries(sourceWeights)) {
    const bone = NAMES.indexOf(name.startsWith('ball') ? name.replace('ball', 'foot') : name);
    if (bone >= 0) for (const [i, w] of list) weights[i].push([bone, w]);
  }
  /** Every bone with where it starts and ends now. */
  const skeleton = () => NAMES.map((name) => ({ name, parent: NAMES.indexOf(rig[name].parent), position: joint(name).toArray().map((x) => +x.toFixed(5)), end: locate(rig[name].tail).toArray().map((x) => +x.toFixed(5)) }));
  return { points, groups, uv, laid, weights, sourceWeights, NAMES, cube, joint, skeleton };
}

/** Keeps the part of a mesh where the value is above zero, cutting triangles so that the edge is clean. */
export function clip({ verts, faces }, value) {
  const amount = verts.map((v) => value(v.p));
  const out = [], kept = new Map(), cuts = new Map(), triangles = [], rim = [];
  const keep = (i) => { if (!kept.has(i)) kept.set(i, out.push(verts[i]) - 1); return kept.get(i); };
  const cut = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!cuts.has(key)) {
      const t = amount[a] / (amount[a] - amount[b]);
      const w = new Map();
      for (const [bone, x] of verts[a].w) w.set(bone, x * (1 - t));
      for (const [bone, x] of verts[b].w) w.set(bone, (w.get(bone) ?? 0) + x * t);
      const n = verts[a].n?.clone().lerp(verts[b].n, t).normalize();
      const uv = verts[a].uv && verts[a].uv.map((x, k) => x + (verts[b].uv[k] - x) * t);
      cuts.set(key, out.push({ p: verts[a].p.clone().lerp(verts[b].p, t), w, n, ...(uv && { uv }) }) - 1);
    }
    return cuts.get(key);
  };
  for (const f of faces) {
    for (let k = 1; k + 1 < f.length; k++) {
      const t = [f[0], f[k], f[k + 1]], polygon = [];
      const crossing = [];
      t.forEach((a, i) => {
        const b = t[(i + 1) % 3];
        if (amount[a] > 0) polygon.push(keep(a));
        if (amount[a] > 0 !== amount[b] > 0) { const c = cut(a, b); polygon.push(c); crossing.push(c); }
      });
      for (let j = 1; j + 1 < polygon.length; j++) triangles.push([polygon[0], polygon[j], polygon[j + 1]]);
      if (crossing.length === 2) rim.push(crossing);
    }
  }
  return { verts: out, faces: triangles, rim };
}

export function normals({ verts, faces }) {
  for (const v of verts) v.n = V();
  const ab = V(), ac = V();
  for (const f of faces) {
    for (let k = 1; k + 1 < f.length; k++) {
      const [a, b, c] = [verts[f[0]], verts[f[k]], verts[f[k + 1]]];
      ab.subVectors(b.p, a.p).cross(ac.subVectors(c.p, a.p));
      for (const v of [a, b, c]) v.n.add(ab);
    }
  }
  for (const v of verts) v.n.normalize();
}

export const pick = ({ verts }, faces) => {
  const used = new Map(), out = [];
  return { faces: faces.map((f) => f.map((i) => { if (!used.has(i)) used.set(i, out.push(verts[i]) - 1); return used.get(i); })), verts: out };
};

export const join = (...meshes) => {
  const verts = [], faces = [];
  for (const m of meshes) { const at = verts.length; verts.push(...m.verts); faces.push(...m.faces.map((f) => f.map((i) => i + at))); }
  return { verts, faces };
};

/** The open edges of a mesh, as loops of points. */
export function loops({ verts, faces }) {
  const count = new Map();
  for (const f of faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`; count.set(key, count.has(key) ? null : [a, b]); });
  const next = new Map([...count.values()].filter(Boolean));
  const all = [];
  while (next.size) {
    const loop = [];
    let i = next.keys().next().value;
    while (next.has(i)) { loop.push(verts[i]); const j = next.get(i); next.delete(i); i = j; }
    if (loop.length > 12) all.push(loop);
  }
  return all;
}
/** A flat or round band that follows a line of points and bends with them. `even` is how far along the line it is evened out. */
export function band(line, width, thick, closed, sides = 8, even = 4) {
  const n = line.length, verts = [], faces = [];
  const smoothLine = line.map((v, i) => {
    const mean = V();
    let total = 0;
    for (let k = -even; k <= even; k++) {
      const j = closed ? (i + k + n * 4) % n : i + k;
      if (j < 0 || j >= n) continue;
      mean.addScaledVector(line[j].p, even + 1 - Math.abs(k));
      total += even + 1 - Math.abs(k);
    }
    return mean.divideScalar(total);
  });
  line.forEach((v, i) => {
    const ahead = smoothLine[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], behind = smoothLine[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
    const forward = ahead.clone().sub(behind).normalize(), up = v.n.clone().addScaledVector(forward, -v.n.dot(forward)).normalize(), side = V().crossVectors(forward, up);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const out = side.clone().multiplyScalar(Math.cos(a) * width).addScaledVector(up, Math.sin(a) * thick);
      verts.push({ p: smoothLine[i].clone().add(out), n: side.clone().multiplyScalar(Math.cos(a) / width).addScaledVector(up, Math.sin(a) / thick).normalize(), w: v.w });
      if (closed || i + 1 < n) faces.push([i * sides + k, ((i + 1) % n) * sides + k, ((i + 1) % n) * sides + ((k + 1) % sides), i * sides + ((k + 1) % sides)]);
    }
  });
  return { verts, faces };
}

const SCALE = 1 / 16000;

/** Packs meshes and the facts about them into one file. */
export function writeModel(url, facts, meshes) {
  const parts = Object.entries(meshes).map(([name, { verts, faces }]) => {
    const triangles = faces.flatMap((f) => Array.from({ length: f.length - 2 }, (_, k) => [f[0], f[k + 1], f[k + 2]])).flat();
    const n = verts.length;
    const position = new Int16Array(n * 4), normal = new Int8Array(n * 4), bones = new Uint8Array(n * 4), share = new Uint8Array(n * 4);
    verts.forEach((v, i) => {
      position.set([v.p.x, v.p.y, v.p.z].map((x) => Math.round(x / SCALE)), i * 4);
      normal.set([v.n.x, v.n.y, v.n.z].map((x) => Math.round(x * 127)), i * 4);
      const top = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = top.reduce((sum, [, w]) => sum + w, 0) || 1;
      top.forEach(([b, w], k) => { bones[i * 4 + k] = b; share[i * 4 + k] = Math.round((w / total) * 255); });
      share[i * 4] += 255 - share.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0);
    });
    const pictured = !!verts[0].uv, coloured = !!verts[0].c;
    const extra = [];
    if (pictured) extra.push(new Uint16Array(verts.flatMap((v) => v.uv.map((x) => Math.round(clamp(x, 0, 1) * 65535)))));
    if (coloured) extra.push(new Uint8Array(verts.flatMap((v) => [...v.c, 1].map((x) => Math.round(clamp(x, 0, 1) * 255)))));
    console.log(name, n, 'vertices', triangles.length / 3, 'triangles');
    return { name, vertices: n, indices: triangles.length, pictured, coloured, arrays: [position, normal, bones, share, ...extra, n > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles)] };
  });
  const header = { scale: SCALE, ...facts, parts: parts.map(({ arrays, ...part }) => part) };
  const pad = (b, to = 4) => Buffer.concat([b, Buffer.alloc((to - (b.length % to)) % to, 32)]);
  const length = Buffer.alloc(4);
  const text = pad(Buffer.from(JSON.stringify(header)));
  length.writeUInt32LE(text.length);
  const file = Buffer.concat([length, text, ...parts.flatMap((p) => p.arrays.map((a) => pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength))))]);
  writeFileSync(url, file);
  console.log(String(url).split('/').at(-1), (file.length / 1024).toFixed(0), 'kB');
}

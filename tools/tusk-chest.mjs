// Tusk's chest: two heavy pectorals that hang a little over his ribs and run into his shoulders, measured on his turnaround.
// Lengths are in metres, and he faces -z. Places on his chest are given by how far round it they are, in degrees from the
// front, and by their height.
import * as THREE from 'three';
import { normals } from './mesh.mjs';
import { refine } from './simplify.mjs';
import { line } from './sculpt-tusk.mjs';
import { random, scatter } from './tusk-parts.mjs';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bump = (x, width) => Math.exp(-((x / width) ** 2));
const RADIANS = Math.PI / 180;

/**
 * The base body holds its arms out, and the sheets show them hanging, which pulls the skin beside his armpits along. So his
 * chest is shaped with his arms this far down, in radians, and the skin then goes back to where it was with them held out.
 */
const HANG = 0.397;

// How far his chest reaches at each height: forward, and to the side.
/** His ribs and the top of his belly, as they run on behind the pectorals. */
const RIBS = { front: line([[1.12, 0.296], [1.16, 0.295], [1.2, 0.287], [1.24, 0.27], [1.27, 0.255], [1.29, 0.246], [1.31, 0.237], [1.34, 0.226], [1.4, 0.204], [1.47, 0.166]]), side: line([[1.12, 0.246], [1.16, 0.25], [1.2, 0.256], [1.24, 0.257], [1.28, 0.253], [1.34, 0.25], [1.4, 0.25], [1.47, 0.245]]), round: 2.15 };
const PECS = { front: line([[1.28, 0.224], [1.3, 0.2315], [1.32, 0.236], [1.34, 0.2365], [1.36, 0.2335], [1.38, 0.227], [1.4, 0.2185], [1.42, 0.2085], [1.44, 0.197], [1.46, 0.184], [1.48, 0.17], [1.5, 0.156]]), side: line([[1.28, 0.262], [1.34, 0.268], [1.42, 0.272], [1.48, 0.268]]), round: 2.3 };
/** The lower edge of a pectoral. */
const EDGE = line([[0, 1.343], [6, 1.332], [13, 1.32], [23, 1.307], [34, 1.2985], [44, 1.2945], [52, 1.298], [60, 1.31], [68, 1.328], [77, 1.348], [90, 1.385]]);
/** How high its rounded lower side is, and how deep the fold under it. */
const UNDER = line([[0, 0.018], [15, 0.026], [40, 0.035], [60, 0.036], [80, 0.03]]), FOLD = line([[0, 0], [6, 0.0005], [14, 0.002], [30, 0.0035], [60, 0.004], [80, 0.002]]);
/** The muscles over his ribs: soft lumps, each with its place, size and height. */
const LUMPS = [[46, 1.262, 0.0155, 0.007], [57, 1.27, 0.0145, 0.0075], [69, 1.288, 0.016, 0.0075], [51, 1.23, 0.0165, 0.0065], [63, 1.238, 0.016, 0.0085], [76, 1.254, 0.018, 0.008], [56, 1.196, 0.017, 0.006], [69, 1.204, 0.018, 0.0075], [83, 1.218, 0.018, 0.0065]];
const NIPPLE = [46, 1.328];
/** How far forward the furrow between pectoral and shoulder lies. */
const GROOVE = line([[1.34, 0.044], [1.37, 0.054], [1.4, 0.066], [1.44, 0.077], [1.5, 0.08]]);
/** Folds in the skin that fan out from his armpit. */
const PLEATS = [[[75, 1.378], [71.5, 1.398], [69, 1.42]], [[73.5, 1.368], [69, 1.382], [65.5, 1.396]], [[72, 1.36], [67.5, 1.368], [64, 1.375]]];

/** How far out an oval reaches in a direction, given how far it reaches ahead and to the side. */
const oval = ({ front, side, round }, turn, y) => (Math.abs(Math.sin(turn) / side(y)) ** round + Math.abs(Math.cos(turn) / front(y)) ** round) ** (-1 / round);
/** How far apart two places are on his skin, about 0.26 m from his middle. */
const apart = (a, y, b, h) => Math.hypot((a - b) * RADIANS * 0.26, y - h);
/** How far a place is from a line through others. */
const beside = (points, a, y) => {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const [[a0, y0], [a1, y1]] = [points[i], points[i + 1]], wide = 0.26 * RADIANS, dx = (a1 - a0) * wide, dy = y1 - y0;
    const t = clamp(((a - a0) * wide * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1);
    best = Math.min(best, apart(a, y, a0 + (a1 - a0) * t, y0 + dy * t));
  }
  return best;
};

/** The neighbours of every point of a mesh. */
const around = ({ faces }) => {
  const near = new Map();
  for (const f of faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; for (const [k, j] of [[a, b], [b, a]]) (near.get(k) ?? near.set(k, new Set()).get(k)).add(j); });
  return near;
};
const middle = ({ verts }, near) => { const sum = V(); for (const j of near) sum.add(verts[j].p); return sum.divideScalar(near.size); };

/** How far out his skin is, at a place. */
export function chest(degrees, y) {
  const turn = degrees * RADIANS, ribs = oval(RIBS, turn, y), over = y - EDGE(degrees), t = clamp(over / UNDER(degrees), 0, 1), across = ribs * Math.sin(turn);
  let out = lerp(ribs, oval(PECS, turn, y), (1 - (1 - t) ** 2) ** 0.8 * (1 - 0.75 * bump(degrees, 9))) - FOLD(degrees) * bump(over, 0.007);
  // The valley along his breastbone gets shallow towards his throat, and ends where the pectorals do.
  out -= (0.006 * bump(across, 0.03) + 0.0035 * bump(across, 0.009)) * smoothstep(y, 1.2, 1.36) * (1 - 0.75 * smoothstep(y, 1.4, 1.48));
  if (over < 0.01) for (const [a, h, size, high] of LUMPS) out += high * bump(apart(degrees, y, a, h), size) * smoothstep(-over, 0, 0.012);
  const from = apart(degrees, y, ...NIPPLE);
  return out + 0.0035 * (1 - smoothstep(from, 0.0025, 0.0065)) + 0.0014 * (1 - smoothstep(from, 0.009, 0.015));
}

/** Works on the chest of his whole skin. `arm` tells how much a point goes along with his arm, and `shoulder` where that turns. */
export function chestOf({ arm, shoulder }) {
  const turned = [1, -1].map((side) => new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationZ(-side * HANG)));
  const at = [1, -1].map((side) => shoulder.clone().setX(shoulder.x * side)), off = at.map((p, i) => p.clone().sub(p.clone().applyMatrix3(turned[i])));
  /** Lets his arms hang, or holds them out again. */
  const hang = (v, p, back = false) => {
    const side = p.x < 0 ? 1 : 0, w = arm(v.w);
    if (!w) return p;
    const m = turned[side].clone();
    for (let i = 0; i < 9; i++) m.elements[i] = m.elements[i] * w + (i % 4 ? 0 : 1 - w);
    return back ? p.addScaledVector(off[side], -w).applyMatrix3(m.invert()) : p.applyMatrix3(m).addScaledVector(off[side], w);
  };
  /** Where a point is on his chest, with his arms hanging. */
  const place = (p) => ({ degrees: Math.atan2(Math.abs(p.x), -p.z) / RADIANS, far: Math.hypot(p.x, p.z), y: p.y });

  /** How much of a point is shaped here, and how much of it stays as it was. */
  const share = (v, { degrees, y }) => smoothstep(y, 1.1, 1.2) * (1 - smoothstep(y, 1.45, 1.52)) * (1 - smoothstep(degrees, 74, 100)) * (1 - smoothstep(arm(v.w), 0.3, 0.75));

  function shape(whole, snap) {
    for (const v of whole.verts) {
      const { p } = v;
      if (p.y < 1.08 || p.y > 1.56 || Math.abs(p.x) > 0.36 || p.z > 0.08) continue;
      const at = place(p), much = share(v, at);
      if (!much) continue;
      // The points nearest to the fold move onto it, so that it runs clean.
      const over = p.y - EDGE(at.degrees);
      if (Math.abs(over) < snap) p.y -= over * much;
      const goal = lerp(at.far, chest(at.degrees, p.y), much) / at.far;
      p.x *= goal, p.z *= goal;
    }
  }

  /** The skin between his chest and his arm reaches further down in front of his armpit than on the base body. */
  function web(whole) {
    for (const { p } of whole.verts) if (p.z < 0.06) p.y -= 0.032 * bump(Math.abs(p.x) - 0.272, 0.034) * (1 - smoothstep(p.y, 1.385, 1.46)) * smoothstep(p.y, 1.29, 1.36) * (1 - smoothstep(p.z, -0.02, 0.06));
  }

  /** Rounds the front of his shoulder, which starts right beside the pectoral, and makes it a little slimmer. */
  function shoulders(whole) {
    for (const { p } of whole.verts) {
      const a = Math.abs(p.x), over = a - 0.266;
      if (over <= 0 || a > 0.5 || p.z > 0.2) continue;
      const cut = Math.max(0, -p.z - (GROOVE(p.y) - 0.3 * over - 1.7 * over * over));
      p.z += (cut * cut / (cut + 0.01)) * smoothstep(p.y, 1.32, 1.38) * (1 - smoothstep(p.y, 1.47, 1.54));
      p.x -= Math.sign(p.x) * 0.02 * smoothstep(a, 0.31, 0.44) * smoothstep(p.y, 1.29, 1.4) * (1 - smoothstep(p.y, 1.48, 1.56)) * (1 - smoothstep(p.z, 0.04, 0.2));
    }
  }

  /** Fills the gap between his pectoral and his shoulder, so that one runs into the other. Only hollows move, and only outwards. */
  function bridge(whole, rounds) {
    const { verts } = whole, near = around(whole), chosen = [];
    verts.forEach(({ p }, i) => {
      const a = Math.abs(p.x), much = smoothstep(a, 0.19, 0.23) * (1 - smoothstep(a, 0.33, 0.37)) * smoothstep(p.y, 1.342, 1.362) * (1 - smoothstep(p.y, 1.5, 1.55)) * (1 - smoothstep(p.z, -0.02, 0.05));
      if (much > 0.01 && near.has(i)) chosen.push([i, much, near.get(i)]);
    });
    for (let k = 0; k < rounds; k++) {
      if (k % 5 === 0) normals(whole);
      const moves = chosen.map(([i, much, near]) => {
        const n = verts[i].n.clone();
        for (const j of near) n.add(verts[j].n);
        n.normalize();
        return n.multiplyScalar(much * 0.7 * Math.max(0, middle(whole, near).sub(verts[i].p).dot(n)));
      });
      chosen.forEach(([i], c) => verts[i].p.add(moves[c]));
    }
  }

  /** Evens out the corner where chest, arm and armpit meet. */
  function soften(whole, rounds) {
    const near = around(whole), chosen = [];
    whole.verts.forEach(({ p }, i) => {
      const much = 1 - smoothstep(Math.hypot(Math.abs(p.x) - 0.262, p.y - 1.362, (p.z + 0.055) * 0.8), 0.026, 0.05);
      if (much > 0.01 && near.has(i)) chosen.push([i, much]);
    });
    for (let k = 0; k < rounds; k++) {
      const middles = chosen.map(([i]) => middle(whole, near.get(i)));
      chosen.forEach(([i, much], c) => whole.verts[i].p.lerp(middles[c], much * 0.6));
    }
  }

  return {
    /** Gives his whole skin his chest. */
    sculpt(whole) {
      for (const v of whole.verts) hang(v, v.p);
      web(whole);
      shoulders(whole);
      normals(whole);
      shape(whole, 0);
      // Along the folds his skin needs smaller triangles.
      const fine = [
        (a, y) => Math.abs(y - EDGE(a)) < 0.04 || LUMPS.some(([b, h, size]) => apart(a, y, b, h) < size) || (a < 9 && y > 1.3),
        (a, y) => Math.abs(y - EDGE(a)) < 0.014 || (a > 62 && a < 92 && y > 1.33 && y < 1.385) || apart(a, y, ...NIPPLE) < 0.018 || (a < 3.5 && y > 1.32 && y < 1.47) || PLEATS.some((points) => beside(points, a, y) < 0.007),
        (a, y) => apart(a, y, ...NIPPLE) < 0.013,
      ];
      fine.forEach((where, k) => {
        normals(whole);
        whole = refine(whole, (p) => { const { degrees, y } = place(p); return y > 1.15 && y < 1.5 && p.z < 0.02 && Math.abs(p.x) < 0.29 && where(degrees, y); });
        shape(whole, k ? 0.0014 : 0);
      });
      bridge(whole, 60);
      soften(whole, 60);
      normals(whole);
      for (const v of whole.verts) {
        const { degrees, y } = place(v.p);
        if (y < 1.34 || y > 1.45 || degrees < 60 || degrees > 84) continue;
        v.p.addScaledVector(v.n, -0.0016 * Math.max(...PLEATS.map((points) => bump(beside(points, degrees, y), 0.0026))));
      }
      for (const v of whole.verts) hang(v, v.p, true);
      normals(whole);
      return whole;
    },
    /**
     * For a point of his skin: how much of it was shaped here, how dark it is in the folds and how light on the muscles over
     * his ribs, how far it is from the lower edge of his pectoral, and from its nipple.
     */
    look(v) {
      const p = hang(v, v.p.clone()), at = place(p), { degrees, y } = at, over = y - EDGE(degrees), pit = Math.hypot(Math.abs(p.x) - 0.266, y - 1.35, p.z + 0.04);
      let core = 0, wide = 0;
      for (const [a, h, size] of LUMPS) core += bump(apart(degrees, y, a, h), size), wide = Math.max(wide, bump(apart(degrees, y, a, h), size * 2));
      return {
        on: share(v, at),
        dark: clamp(0.7 * bump(over, over > 0 ? 0.01 : 0.004) * (1 - smoothstep(degrees, 80, 90)) * (1 - 0.7 * bump(degrees, 13)) + 0.7 * (1 - smoothstep(pit, 0.008, 0.04)) + 0.28 * Math.max(0, wide - core), 0, 0.9),
        light: 0.1 * Math.min(1, core),
        edge: degrees < 82 ? Math.abs(over) : 1,
        nipple: apart(degrees, y, ...NIPPLE),
      };
    },
    /** Hair that grows from the middle of his chest and belly, up and to both sides. */
    hair(skin, root, tip) {
      const thick = ({ x, y, z }) => (z > -0.08 || y < 1.07 || y > 1.48 ? 0 : Math.min(1, bump(x, y > 1.3 ? 0.03 : 0.022) + 0.13 * bump(x, 0.075) + 0.8 * bump(x, 0.09) * bump(y - 1.085, 0.03)));
      const verts = [], faces = [];
      for (const { p, n, w } of scatter(skin, 560, thick)) {
        const a = Math.abs(p.x), way = V(Math.sign(p.x) * (0.35 + 0.6 * smoothstep(a, 0, 0.07)), 1 - 0.35 * smoothstep(a, 0.03, 0.12), 0).add(V(random() - 0.5, random() - 0.5, 0).multiplyScalar(0.7));
        way.addScaledVector(n, -way.dot(n)).normalize();
        const long = 0.015 + 0.013 * random(), wide = V().crossVectors(n, way).multiplyScalar(0.0006), bend = (random() - 0.5) * 5, tone = 0.8 + 0.5 * random(), first = verts.length;
        const half = p.clone().addScaledVector(way, long / 2).addScaledVector(wide, bend).addScaledVector(n, 0.0016);
        for (const [at, c] of [[p.clone().addScaledVector(n, -0.0004), root], [half.clone().add(wide), root], [half.clone().sub(wide), root], [p.clone().addScaledVector(way, long).addScaledVector(n, 0.0014), tip]]) verts.push({ p: at, n, w, c: c.map((x) => x * tone) });
        faces.push([first, first + 2, first + 1], [first + 2, first + 3, first + 1]);
      }
      return { verts, faces };
    },
  };
}

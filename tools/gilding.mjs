// Raised gold trim with a sharp ridge, like the trim on Kestrel's dress (src/render/needlework.ts), for lines that run
// anywhere in space instead of on a flat pattern.
import { V } from './tusk-parts.mjs';
import { join, normals } from './mesh.mjs';

/** Its shape across: so far from its middle, and so high, or so deep below zero. */
const RIDGE = [[-1, -1], [-1, 0.45], [0, 1], [1, 0.45], [1, -1], [-1, -1]];
/** A turn sharper than this is a corner with a crease across it. */
const CORNER = Math.cos(0.6);

/**
 * Lays trim along a line of places `p` with the way out from what they lie on, `n`, and bone weights `w`. `width` and
 * `height` are in metres, and its sides reach `deep` below the line, so that no gap shows under it. `shape` gives the width along it as shares, evenly spaced, and spikes run out to nothing.
 */
export function gild(line, { width, height, deep = height * 0.35, closed = false, shape }) {
  const count = line.length, size = (t) => {
    if (!shape) return 1;
    const at = t * (shape.length - 1), i = Math.min(shape.length - 2, Math.floor(at));
    return shape[i] + (shape[i + 1] - shape[i]) * (at - i);
  };
  const heading = (i, n) => { const d = line[(i + 1 + count) % count].p.clone().sub(line[(i + count) % count].p); return d.addScaledVector(n, -d.dot(n)).normalize(); };
  const joints = line.map(({ p, n, w }, i) => {
    const before = heading(closed || i ? i - 1 : i, n), after = closed || i < count - 1 ? heading(i, n) : before;
    const across = V().crossVectors(n, before.clone().add(after)), wide = (width / 2) * size(i / (count - (closed ? 0 : 1)));
    // Where it turns, both sides meet on the line that halves the corner.
    across.divideScalar(Math.max(0.35, across.lengthSq() / 2));
    return { p, n, w, across, wide, corner: before.dot(after) < CORNER };
  });
  const place = ({ p, n, w, across, wide }, [side, up]) => ({ p: p.clone().addScaledVector(across, side * wide).addScaledVector(n, up * (up < 0 ? deep : height * Math.min(1, (wide * 2) / width + 0.15))), w });
  const strips = [];
  for (let f = 0; f + 1 < RIDGE.length; f++) {
    let strip;
    for (let i = 0; i <= (closed ? count : count - 1); i++) {
      const joint = joints[i % count], pair = () => [place(joint, RIDGE[f]), place(joint, RIDGE[f + 1])];
      if (strip) {
        const a = strip.verts.push(...pair()) - 4;
        strip.faces.push([a, a + 1, a + 3, a + 2]);
      }
      if (!strip || joint.corner) strips.push((strip = { verts: pair(), faces: [] }));
    }
  }
  const made = join(...strips.filter((s) => s.faces.length));
  normals(made);
  return made;
}

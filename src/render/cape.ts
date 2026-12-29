import * as THREE from 'three';
import type { Body } from './body';
import { type Cut, type Hold, type Piece, Sheet } from './fabric';
import { deep } from './garb';
import { curve, Needlework, type Point, through } from './needlework';
import { css, type Dyes, keep, surface } from './palette';
import { scatter } from './scatter';

// Kestrel's cape: two long tails of heavy violet cloth. Each is sewn on beside her collar, over the back of her shoulder, and
// sweeps outwards in a crescent that ends in a point. They are matte, with a few long folds and a fine rolled hem.

const { smoothstep, lerp } = THREE.MathUtils;

/** The tails move as one sheet that is cut in two: four columns for the one on her right, from its outer edge to its inner one, and four for the other. */
const HALF = 4, CAPE = { columns: HALF * 2, rows: 9 };
/** How far down a tail each row is. They lie closer together at the top, where the cloth lies on her back. */
const DOWN = [0, 0.03, 0.09, 0.2, 0.34, 0.49, 0.65, 0.82, 1], ROWS = DOWN.map((_, row) => row);
/** Its top edge: how far across the tail from its outer edge, how far aside, and how high. It lies over the ridge of her right shoulder, and ends behind that beside her collar. */
const TOP = [[0, 0.106], [0.16, 0.0935], [0.333, 0.08], [0.5, 0.0665], [0.667, 0.053], [0.85, 0.0375, 1.4745], [1, 0.0195, 1.473]] as const;
/** Both edges of her right tail below that: how far down the tail, how far aside, how high and how far back. They follow the sheet, but the tails are wider and longer than there. */
const OUTER = [[0.03, 0.131, 1.413, 0.054], [0.055, 0.149, 1.377, 0.066], [0.14, 0.206, 1.284, 0.073], [0.25, 0.286, 1.162, 0.08], [0.38, 0.39, 1.016, 0.112], [0.52, 0.48, 0.862, 0.172], [0.66, 0.518, 0.702, 0.202], [0.82, 0.503, 0.52, 0.202], [1, 0.418, 0.316, 0.2]] as const;
const INNER = [[0.03, 0.0205, 1.43, 0.071], [0.055, 0.023, 1.404, 0.088], [0.14, 0.035, 1.31, 0.11], [0.25, 0.064, 1.187, 0.145], [0.38, 0.114, 1.036, 0.21], [0.52, 0.19, 0.876, 0.274], [0.66, 0.276, 0.718, 0.3], [0.82, 0.355, 0.532, 0.276], [1, 0.366, 0.328, 0.232]] as const;
/** How much further aside her shoulder brings the outer edge when her arm hangs down, as it does on the sheet, than when it is held out at rest. */
const SPREAD = 0.012;
/** Where the seen cloth starts to run out to its point. */
const TAPER = 0.76;

/** The bones that the top of the cape goes along with. */
export const SHOULDERS = ['spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r'] as const;

/** Every Kestrel's cape is cut the same. */
let known: Cut | undefined;
function capeCut(body: Body): Cut {
  if (known) return known;
  const point = new THREE.Vector3(), edges = [OUTER, INNER].map((edge) => [0, 1, 2, 3].map((k) => edge.map((at): number => at[k]!)));
  // Places on her right tail, at even steps across it and at these rows. Near the top there are more, because there it lies over her shoulder.
  const steps = [0, 0.25, 0.5, 0.75, 1, 1.5, ...ROWS.slice(2)], net = TOP.map(([u, aside, high]) => {
    const bow = Math.sin(u * Math.PI) * 0.018, [y, z] = high ? [high, body.behind('bodice', aside, high)!] : body.ridge('bodice', aside), top = [aside, y + 0.001, z + 0.002];
    const below = (v: number) => [1, 2, 3].map((k) => lerp(through(edges[0]![0]!, edges[0]![k]!, v), through(edges[1]![0]!, edges[1]![k]!, v), u));
    const down = steps.map((row, k) => {
      if (!k) return top;
      const v = through(ROWS, DOWN, row), [x, y, z] = (row < 1 ? below(DOWN[1]!).map((at, axis) => lerp(top[axis]!, at, row)) : below(v)) as [number, number, number], ease = bow * smoothstep(row, 0, 3);
      // It bows out a little between its edges, and lies on whatever is under it.
      const back = row < 4 ? (body.behind('bodice', x, y) ?? -1) + lerp(0.003, 0.009, Math.min(1, row)) : -1;
      return [x + ease * 0.5 - SPREAD * (1 - u) * smoothstep(row, 0, 1), y, Math.max(row < 1 ? -1 : z + ease, back)];
    }).map((place, k) => {
      // Up on her shoulder that is not only behind it.
      const row = steps[k]!, point = new THREE.Vector3(...place);
      if (row > 2) return place;
      const { at, out } = body.near('bodice', point), off = point.dot(out) - at.dot(out);
      return point.addScaledVector(out, Math.max(0, lerp(0.001, 0.005, Math.min(1, row)) - off)).toArray();
    });
    return [0, 1, 2].map((axis) => down.map((place) => place[axis]!));
  });
  const places = TOP.map(([u]) => u);
  /** Which tail a column belongs to, and how far across it is, from the outer edge to the inner one. */
  const place = (column: number) => (column < HALF - 0.5 ? { side: 1, in: column / (HALF - 1) } : { side: -1, in: 1 - (column - HALF) / (HALF - 1) });
  const cut: Cut = {
    ...CAPE,
    closed: false,
    split: HALF - 1,
    yields: 0.08,
    air: 0.95,
    lift: 0.7,
    surface(column, row, out) {
      const { side, in: u } = place(column), [x, y, z] = [0, 1, 2].map((axis) => through(places, net.map((down) => through(steps, down[axis]!, row)), u)) as [number, number, number];
      out.set(side * x, y, z);
    },
    outwards(column, out) {
      const { side, in: u } = place(column);
      out.set(side * lerp(0.55, 0.12, u), 0, 1).normalize();
    },
    body(column, height) {
      if (height < 0.9) return 0;
      const { side, in: u } = place(column), out = new THREE.Vector3();
      cut.outwards(column, out);
      // The way out from the line up her middle to her back there, seen from the side that the cloth is on.
      const back = 0.01 + body.onTorso(Math.PI - side * lerp(1.1, 0.3, u), height, 0, point).setY(0).dot(out);
      // At rest it lies where it was cut to lie.
      let row = 0;
      while (row < CAPE.rows - 1 && (cut.surface(column, row, point), point.y > height)) row += 0.25;
      return Math.min(back, point.setY(0).dot(out) - 0.004);
    },
    sewn(column) {
      cut.surface(column, 0, point);
      return body.near('bodice', point).holds.map(([bone, share]): Hold => [Math.max(0, SHOULDERS.indexOf(bone as (typeof SHOULDERS)[number])), share]);
    },
  };
  return (known = cut);
}

/** The long folds at a place on a tail, from -1 in the creases to 1 on the ridges. They are uneven, and drift a little on the way down. */
const FOLDS = [[0.09, 0.028, 0.6], [0.23, 0.036, 1], [0.39, 0.048, 0.8], [0.55, 0.034, 0.9], [0.72, 0.042, 1], [0.88, 0.026, 0.6]] as const;
const fold = (u: number, v: number) => FOLDS.reduce((sum, [at, wide, deep], i) => sum - deep * Math.exp(-(((u - at - 0.05 * Math.sin(v * 5 + i * 2)) / (wide * (1 + v))) ** 2)), 0.25);

const tail = (side: number): Piece => ({
  around: 24,
  along: 42,
  place(across, t) {
    // Across from the outer edge to the inner one, turned round so that its right side faces out.
    const u = side > 0 ? 1 - across : across, row = t * (CAPE.rows - 1), v = through(ROWS, DOWN, row);
    const taper = v < TAPER ? 1 : 1 - ((v - TAPER) / (1 - TAPER)) ** 3, wide = 0.5 + (u - 0.5) * Math.max(taper, 0);
    const lift = 0.004 * smoothstep(v, 0, 0.03) + fold(u, v) * 0.0055 * smoothstep(v, 0.01, 0.16) * taper;
    return [side > 0 ? wide * (HALF - 1) : HALF + (1 - wide) * (HALF - 1), row, lift];
  },
  picture: (across, t) => [side > 0 ? 1 - across : across, 1 - stretch(through(ROWS, DOWN, t * (CAPE.rows - 1)))],
});
/** The picture gives the top of a tail more room, where there is more to see from close by. */
const stretch = (v: number) => Math.max(0, v) ** 0.75;

// ---- Its cloth ----

const W = 512, H = 1024;
/** Every cape has the same folds, and its picture is painted once for each colour. */
const pictures = new Map<number, THREE.Texture>();
let folds: THREE.Texture | undefined;

function cloth(dyes: Dyes): THREE.MeshStandardMaterial {
  let map = pictures.get(dyes.violet);
  if (!map) {
    const art = paint(dyes);
    pictures.set(dyes.violet, (map = keep(art.picture())));
    folds ??= keep(art.facing(3));
  }
  const made = surface(0xffffff, { map, facing: folds, doubleSided: true, outward: true, roughness: 0.68, rim: 0.3, inside: 0.85, glow: 0.24, weave: { repeat: [26, 90], strength: 0.2 } });
  // The night is so blue that violet turns black in it without a little light of its own.
  made.emissiveMap = map;
  return made;
}

function paint(dyes: Dyes): Needlework {
  const art = new Needlework(W, H), { colour: c, height: h } = art, random = scatter(31);
  const tone = (color: number, light: number, alpha = 1) => {
    const made = new THREE.Color(color).multiplyScalar(light);
    return `rgb(${[made.r, made.g, made.b].map((x) => Math.round(255 * Math.min(1, new THREE.Color(x, x, x).convertLinearToSRGB().r))).join(' ')} / ${alpha})`;
  };
  const { violet, bright } = dyes, crease = tone(new THREE.Color(violet).lerp(new THREE.Color(dyes.navy), 0.3).getHex(), 0.5), light = tone(bright, 1.05);
  const dot = ([u, v]: Point): Point => [u * W, stretch(v) * H];
  const line = (points: readonly Point[], closed = false) => {
    const path = new Path2D();
    for (const point of points) path.lineTo(...dot(point));
    if (closed) path.closePath();
    return path;
  };
  /** A line down the cape that goes along with its folds. */
  const down = (u: number, from: number, to: number, i = 0) => line(Array.from({ length: 13 }, (_, k): Point => {
    const v = lerp(from, to, k / 12);
    return [u + 0.05 * Math.sin(v * 5 + i * 2), v];
  }));
  /** A soft brush stroke, in the colour and in the height: several on top of each other, each narrower than the last. */
  const brush = (path: Path2D, color: string, alpha: number, width: number, level?: number, strong = 0) => {
    c.strokeStyle = color, h.strokeStyle = `rgb(${level} ${level} ${level})`;
    for (const share of [1, 0.72, 0.46, 0.24]) {
      c.globalAlpha = alpha / 4, c.lineWidth = width * share, c.stroke(path);
      if (level !== undefined) h.globalAlpha = strong / 4, h.lineWidth = width * share, h.stroke(path);
    }
    c.globalAlpha = h.globalAlpha = 1;
  };
  c.lineCap = h.lineCap = 'round';

  const fade = c.createLinearGradient(0, 0, 0, H);
  for (const [at, shade] of [[0, 0.62], [0.3, 0.72], [0.65, 0.78], [1, 0.7]] as const) fade.addColorStop(at, tone(violet, shade));
  c.fillStyle = fade;
  c.fillRect(0, 0, W, H);
  FOLDS.forEach(([at, wide, deep], i) => {
    brush(down(at, 0, 1, i), crease, 0.38 * deep, wide * 2.4 * W, 104, 0.4);
    brush(down(at + wide * 1.7, 0, 1, i), light, 0.12, wide * 1.8 * W, 152, 0.3);
  });
  // Finer creases between them, and light brushed along the threads.
  for (let i = 0; i < 24; i++) {
    const from = random() * 0.6, at = random();
    brush(down(at, from, from + 0.15 + random() * 0.4, i), i % 3 ? crease : light, i % 3 ? 0.2 : 0.1, 5 + random() * 12, i % 3 ? 114 : 142, 0.5);
  }
  for (let i = 0; i < 260; i++) {
    const from = random() * 1.05 - 0.1, dark = random() < 0.5;
    brush(down(random(), from, from + 0.06 + random() * 0.3, i), dark ? crease : light, dark ? 0.12 : 0.08, 1 + random() * 3, dark ? 122 : 134, 0.7);
  }
  // The rolled hem, with a seam beside it.
  c.lineCap = h.lineCap = 'butt';
  for (const side of [0, 1]) {
    const at = (off: number) => Math.abs(side - off / W);
    art.seam(line([[at(15), 0], [at(15), 1]]), 0.5, 1.6);
    art.piping(line([[at(3), 0], [at(3), 1]]), tone(bright, 0.8), 5);
  }
  // Over her shoulder it turns into the blue of her bodice.
  const over = c.createRadialGradient(0, 0, 0, 0, 0, 1), clear = new THREE.Color(deep(dyes));
  for (const [at, strong] of [[0, 1], [0.3, 1], [0.55, 0.6], [0.8, 0.15], [1, 0]] as const) over.addColorStop(at, tone(clear.getHex(), 0.9, strong));
  c.save(), c.scale(0.62 * W, stretch(0.055) * H);
  c.fillStyle = over, c.fillRect(0, 0, 1, 1), c.restore();
  // A pointed flap of her bodice's blue is sewn down over the top of it.
  const flap = [...curve([[0.3, -0.02], [0.35, 0.012], [0.42, 0.034], [0.49, 0.06]], 0.02), ...curve([[0.49, 0.06], [0.54, 0.036], [0.62, 0.012], [0.67, -0.02]], 0.02)];
  const blue = line(flap, true);
  c.fillStyle = css(deep(dyes));
  c.fill(blue);
  h.fillStyle = 'rgb(168 168 168)';
  h.fill(blue);
  art.seam(line(flap), 1, 4);
  return art;
}

/** Makes her cape. It hangs from `chest`, which moves with her upper spine. */
export function makeCape(body: Body, dyes: Dyes, chest: THREE.Group): Sheet {
  const cape = new Sheet(capeCut(body));
  chest.add(cape.sew([-1, 1].map(tail), cloth(dyes)));
  return cape;
}

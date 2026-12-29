import { scatter } from './scatter';

/*
 * Makes the pictures that describe a physically based surface, starting from its real shape: a height for every point.
 * Slopes, sheltered corners, wear and dirt all follow from that height, so they agree with each other.
 */

export type ReliefKind = 'ashlar' | 'flagstones' | 'planks';

export interface Relief {
  size: number;
  /** sRGB colour. */
  colour: Uint8Array;
  /** Which way the surface faces. */
  normal: Uint8Array;
  /** Red: how open to the sky. Green: roughness. Blue: metal. Alpha: height, so that water can find the low places. */
  detail: Uint8Array;
}

/** Metres covered by one picture. */
export const RELIEF_SPAN: Record<ReliefKind, number> = { ashlar: 4, flagstones: 4, planks: 2 };

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Soft random blotches from 0 to 1 that join up at the edges, with finer ones added over each other. */
export function blotches(size: number, across: number, up: number, octaves: number, seed: number): Float32Array {
  const random = scatter(seed);
  const out = new Float32Array(size * size);
  let strength = 0.5, total = 0;
  for (let octave = 0; octave < octaves && Math.max(across, up) <= size / 2; octave++, across *= 2, up *= 2, strength /= 2) {
    const grid = Float32Array.from({ length: across * up }, random);
    const left = new Int32Array(size), right = new Int32Array(size), part = new Float32Array(size);
    for (let x = 0; x < size; x++) {
      const at = (x * across) / size, cell = Math.floor(at), t = at - cell;
      left[x] = cell;
      right[x] = (cell + 1) % across;
      part[x] = t * t * (3 - 2 * t);
    }
    for (let y = 0; y < size; y++) {
      const at = (y * up) / size, cell = Math.floor(at), t = at - cell, rise = t * t * (3 - 2 * t);
      const low = cell * across, high = ((cell + 1) % up) * across;
      for (let x = 0; x < size; x++) {
        const a = left[x]!, b = right[x]!, p = part[x]!;
        const bottom = grid[low + a]! + (grid[low + b]! - grid[low + a]!) * p;
        const top = grid[high + a]! + (grid[high + b]! - grid[high + a]!) * p;
        out[y * size + x]! += (bottom + (top - bottom) * rise) * strength;
      }
    }
    total += strength;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total;
  return out;
}

/** What a surface is like at every point, before it becomes pictures. */
interface Surface {
  size: number;
  /** Metres. */
  height: Float32Array;
  red: Float32Array;
  green: Float32Array;
  blue: Float32Array;
  rough: Float32Array;
  metal: Float32Array;
}

function blank(size: number): Surface {
  const layer = () => new Float32Array(size * size);
  return { size, height: layer(), red: layer(), green: layer(), blue: layer(), rough: layer(), metal: layer() };
}

interface Masonry {
  /** How high each row of stones is, from the bottom of the picture up, and how wide the stones may be. */
  courses: number[];
  widths: [number, number];
  /** Half the gap between two stones, and how far their edges are rounded off. All in metres. */
  joint: number;
  bevel: number;
  /** How rough-hewn a face is, and how far a stone may lean or stand proud. */
  hewn: number;
  lean: number;
  /** How ragged the edges are. */
  ragged: number;
  rough: number;
  /** Roughness taken off by wear, on the high parts. */
  polish: number;
  moss: number;
  seed: number;
}

const STONE: Record<Exclude<ReliefKind, 'planks'>, Masonry> = {
  ashlar: {
    courses: [0.42, 0.55, 0.36, 0.6, 0.45, 0.5, 0.4, 0.72], widths: [0.5, 1.15],
    joint: 0.009, bevel: 0.03, hewn: 0.03, lean: 0.012, ragged: 0.035, rough: 0.86, polish: 0.12, moss: 0.35, seed: 11,
  },
  flagstones: {
    courses: [0.62, 0.86, 0.55, 0.74, 0.5, 0.73], widths: [0.6, 1.35],
    joint: 0.008, bevel: 0.022, hewn: 0.014, lean: 0.009, ragged: 0.03, rough: 0.74, polish: 0.28, moss: 0.9, seed: 5,
  },
};

/** A stone of a wall, in metres from the left and from the bottom of the picture, where it may run on over the right edge. */
export interface Stone {
  left: number;
  bottom: number;
  wide: number;
  high: number;
  cracked: boolean;
}

/** Every stone of a wall, row by row, each with a look of its own. */
function laidStones({ courses, widths, lean, seed }: Masonry, span: number) {
  const random = scatter(seed);
  let bottom = 0;
  return courses.flatMap((high) => {
    const row: number[] = [];
    for (let sum = 0; sum < span; sum += row.at(-1)!) row.push(mix(...widths, random()));
    const fit = span / row.reduce((a, b) => a + b);
    let left = random() * span;
    const stones = row.map((share) => {
      const stone = {
        left, bottom, wide: share * fit, high,
        tone: 0.4 + random() * 0.2, warm: (random() - 0.5) * 0.035, stand: random() * lean, worn: random(),
        leanX: (random() - 0.5) * lean * 2, leanY: (random() - 0.5) * lean * 2,
        cracked: random() < 0.16, run: random() * Math.PI, startX: 0.3 + random() * 0.4, startY: 0.3 + random() * 0.4, shift: random(),
      };
      left += stone.wide;
      return stone;
    });
    bottom += high;
    return stones;
  });
}

/** Where the stones of the walls lie on their picture. */
export const wallStones = (): Stone[] => laidStones(STONE.ashlar, RELIEF_SPAN.ashlar);

/** Courses of cut stone with mortar between them. */
function masonry(size: number, m: Masonry): Surface {
  const s = blank(size), span = 4, metre = size / span, wrap = size - 1;
  const broad = blotches(size, 6, 6, 5, m.seed + 1);
  const lumps = blotches(size, 26, 26, 3, m.seed + 3);
  const fine = blotches(size, 90, 90, 3, m.seed + 2);
  for (const { left, bottom, wide: width, high: course, tone, warm, stand, worn, leanX, leanY, cracked, run, ...own } of laidStones(m, span)) {
    const startX = width * own.startX, startY = course * own.startY, runX = Math.cos(run), runY = Math.sin(run), shift = Math.floor(own.shift * size);
    const y1 = Math.round((bottom + course) * metre), x0 = Math.round(left * metre), x1 = Math.round((left + width) * metre);
    for (let py = Math.round(bottom * metre); py < y1; py++) {
      const y = (py + 0.5) / metre - bottom, up = Math.min(y, course - y);
      for (let px = x0; px < x1; px++) {
        const x = (px + 0.5) / metre - left, side = Math.min(x, width - x);
        const i = py * size + (px & wrap);
        // Each stone looks at its own part of the blotches, so they never run on from one into the next.
        const part = broad[((py + shift) & wrap) * size + ((px + shift * 3) & wrap)]!;
        const grit = fine[i]!, lump = lumps[i]!;
        // The distance in from the edge, with the corners knocked off.
        const corner = 0.06;
        const a = Math.max(0, corner - side), b = Math.max(0, corner - up);
        let inside = a && b ? corner - Math.sqrt(a * a + b * b) : Math.min(side, up);
        inside -= m.joint + (broad[i]! - 0.35) * m.ragged + (lump - 0.5) * m.ragged * 0.9 + (grit - 0.5) * 0.008;
        const stone = smooth(-0.004, m.bevel, inside);
        const face = stand + leanX * (x / width - 0.5) + leanY * (y / course - 0.5) + (part - 0.5) * m.hewn + (lump - 0.5) * m.hewn * 0.55 + (grit - 0.5) * 0.004;
        // A crack runs from one edge of the stone and closes up a little past the middle.
        const crack = cracked
          ? stone * (1 - smooth(0.001, 0.007, Math.abs((x - startX) * runY - (y - startY) * runX + (broad[i]! - 0.5) * 0.3 + (lump - 0.5) * 0.05)))
            * smooth(0.12, -0.05, (x - startX) * runX + (y - startY) * runY)
          : 0;
        // Small pits, where the stone has flaked.
        const pit = smooth(0.6, 0.72, lump) * smooth(0.42, 0.55, part);
        s.height[i] = mix(-0.022 + (grit - 0.5) * 0.008, face - crack * 0.012 - pit * 0.006, stone);

        const light = mix(0.26 + (grit - 0.5) * 0.12, tone + (part - 0.5) * 0.26 + (lump - 0.5) * 0.12 + (grit - 0.5) * 0.1 - crack * 0.2 - pit * 0.05, stone);
        const moss = m.moss * (1 - stone * 0.93) * smooth(0.46, 0.62, broad[i]!);
        s.red[i] = mix(light * (1 + warm), light * 0.62, moss);
        s.green[i] = mix(light * 0.985, light * 0.86, moss);
        s.blue[i] = mix(light * (1.035 - warm), light * 0.6, moss);
        s.rough[i] = mix(0.97, m.rough - m.polish * smooth(0.35, 0.7, part) * (0.5 + worn * 0.5) + (grit - 0.5) * 0.2 + crack * 0.2, stone);
      }
    }
  }
  return s;
}

/** Heavy boards held by bands of forged iron. The picture repeats once for each metre of height, with a band at each end. */
function planks(size: number): Surface {
  const s = blank(size), metre = size / 2;
  const random = scatter(23);
  const grain = blotches(size, 96, 4, 3, 61);
  const rings = blotches(size, 14, 3, 3, 67);
  const fine = blotches(size, 90, 90, 3, 71);
  const broad = blotches(size, 8, 8, 4, 73);
  const boards = Array.from({ length: 8 }, () => ({ tone: 0.75 + random() * 0.4, red: random() * 0.08, stand: random() * 0.007, slope: (random() - 0.5) * 0.008, shift: Math.floor(random() * size) }));
  const width = 2 / boards.length;
  for (let py = 0; py < size; py++) {
    const y = (py + 0.5) / metre, low = y % 1;
    const band = 0.075 - Math.abs(Math.min(low, 1 - low) - 0.085);
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / metre, n = Math.floor(x / width), board = boards[n]!, across = x - n * width;
      const i = py * size + px, own = ((py + board.shift) & (size - 1)) * size + px;
      const line = grain[own]!, ring = Math.abs(((rings[own]! * 9) % 1) - 0.5) * 2, grit = fine[i]!, patch = broad[i]!;
      const edge = Math.min(across, width - across);
      const solid = smooth(0.003, 0.014, edge - (patch - 0.5) * 0.006);
      const split = smooth(0.66, 0.74, line);
      let height = mix(-0.02, board.stand + board.slope * (across / width) + (line - 0.5) * 0.006 + ring * 0.0012, solid) - split * 0.004;
      const light = board.tone * mix(0.35, 1, solid) * (0.72 + line * 0.35 + ring * 0.12) * (1 - split * 0.45) * (0.85 + patch * 0.3);
      let red = 0.4 * light + board.red * 0.3, green = 0.285 * light, blue = 0.21 * light;
      let rough = 0.82 + (0.5 - line) * 0.25 - ring * 0.08, metal = 0;
      const iron = smooth(-0.001, 0.004, band + (patch - 0.5) * 0.004);
      if (iron > 0) {
        // Hammered, with rust in patches and a rivet in the middle of each board.
        const rust = smooth(0.52, 0.64, patch * 0.75 + grit * 0.25);
        const far = Math.hypot(across - width / 2, Math.min(low, 1 - low) - 0.085);
        const rivet = Math.sqrt(Math.max(0, 1 - (far / 0.024) ** 2));
        height = mix(height, 0.014 + (patch - 0.5) * 0.006 + (grit - 0.5) * 0.0015 + rivet * 0.012, iron);
        const shade = 0.4 + (patch - 0.5) * 0.2 + rivet * 0.1;
        red = mix(red, mix(shade, 0.36, rust), iron);
        green = mix(green, mix(shade, 0.21, rust), iron);
        blue = mix(blue, mix(shade * 1.06, 0.14, rust), iron);
        rough = mix(rough, mix(0.42 + (grit - 0.5) * 0.3 - rivet * 0.12, 0.92, rust), iron);
        metal = iron * (1 - rust * 0.85);
      }
      s.height[i] = height;
      s.red[i] = red;
      s.green[i] = green;
      s.blue[i] = blue;
      s.rough[i] = rough;
      s.metal[i] = metal;
    }
  }
  return s;
}

/** The average over a square around each point, joining up at the edges. */
function averaged(from: Float32Array, size: number, reach: number): Float32Array {
  const wrap = size - 1, share = 1 / (reach * 2 + 1);
  let source = from;
  // Once along each row, turning the picture on its side as it goes, and then again.
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(size * size);
    for (let row = 0; row < size; row++) {
      const start = row * size;
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += source[start + (k & wrap)]!;
      for (let k = 0; k < size; k++) {
        out[k * size + row] = sum * share;
        sum += source[start + ((k + reach + 1) & wrap)]! - source[start + ((k - reach) & wrap)]!;
      }
    }
    source = out;
  }
  return source;
}

const byte = (x: number) => clamp(x) * 255 + 0.5;

function pictures(s: Surface, span: number): Relief {
  const { size, height } = s, wrap = size - 1, metre = size / span;
  const near = averaged(height, size, Math.round(0.025 * metre));
  const colour = new Uint8Array(size * size * 4), normal = new Uint8Array(size * size * 4), detail = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const above = ((y + 1) & wrap) * size, below = ((y - 1) & wrap) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x, at = i * 4;
      const h = height[i]!, proud = h - near[i]!;
      // Dirt gathers where a point lies lower than what is around it, and edges that stand proud are rubbed pale.
      const open = clamp(1 + Math.min(0, proud) * 62), rubbed = 1 + clamp(proud * 70) * 0.22;
      const shade = mix(0.62, 1, open) * rubbed;
      colour[at] = byte(s.red[i]! * shade);
      colour[at + 1] = byte(s.green[i]! * shade);
      colour[at + 2] = byte(s.blue[i]! * shade);
      colour[at + 3] = 255;
      const dx = (height[y * size + ((x - 1) & wrap)]! - height[y * size + ((x + 1) & wrap)]!) * metre * 0.5;
      const dy = (height[below + x]! - height[above + x]!) * metre * 0.5;
      const length = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      normal[at] = byte(dx * length * 0.5 + 0.5);
      normal[at + 1] = byte(dy * length * 0.5 + 0.5);
      normal[at + 2] = byte(length * 0.5 + 0.5);
      normal[at + 3] = 255;
      detail[at] = byte(open);
      detail[at + 1] = byte(Math.max(0.12, s.rough[i]! - clamp(proud * 60) * 0.1));
      detail[at + 2] = byte(s.metal[i]!);
      detail[at + 3] = byte((h + 0.025) / 0.05);
    }
  }
  return { size, colour, normal, detail };
}

/** `size` is a power of two: the pixels along each side. */
export function relief(kind: ReliefKind, size: number): Relief {
  const span = RELIEF_SPAN[kind];
  if (kind === 'planks') return pictures(planks(size), span);
  return pictures(masonry(size, STONE[kind]), span);
}

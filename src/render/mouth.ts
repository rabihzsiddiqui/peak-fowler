import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Body } from './body';
import { surface } from './palette';
import { grid } from './shape';

/*
 * Mouths that can open. The heads were sculpted with their lips closed, as one piece of skin, so the skin is cut along
 * the line between the lips when a face is first made. Both edges stay exactly where they were, and nothing can be seen
 * of the cut until a look moves them apart. Behind it lies the inside of the mouth, with teeth and a tongue.
 *
 * Units are those of the face: x towards their right, y up from the eyes and z forwards.
 */

const { lerp, smootherstep, smoothstep } = THREE.MathUtils;

/** How a face is measured: how long its unit is in metres, the height that y counts from, and how far back z starts. */
export interface Scale {
  unit: number;
  middle: number;
  behind: number;
}

/** A mouth, and how the face around it gives way when it opens. */
export interface Lips {
  /** How high the line between the lips is, some way from the middle. */
  line(away: number): number;
  /** How far from the middle the lips part, and how far the skin is cut, which is a little further. */
  half: number;
  cut: number;
  /** Skin further back than this is never cut. */
  front: number;
  /** How thick the upper and the lower lip are. They keep their shape. */
  thick: [upper: number, lower: number];
  /** How far beyond the lips the skin stretches: up the face, down to the chin, and out over the cheeks. */
  reach: [up: number, down: number, out: number];
  /** How far the corners go down with the jaw, as a share of its way. */
  corner: number;
  /** How much more gently the skin beyond the lips gives way, so that it doesn't crease beside the corners. */
  soft: number;
}

/** What `cut` leaves on a shape: which of its points are below the line, and the two edges from their left to their right. */
export interface Edges {
  low: Uint8Array;
  seam: [upper: number, lower: number][];
}

/** How far a place goes up or down as the jaw drops this far and the upper lip lifts. Along the cut, `low` says whose edge it is. */
export function part(lips: Lips, x: number, y: number, low: boolean, drop: number, lift: number): number {
  const a = Math.abs(x), { half, thick, reach } = lips, above = y - lips.line(a), away = Math.abs(above);
  // The corners are sharp, and the skin above and below them gives way more and more gently.
  const wide = half + 0.9 * away, lip = thick[low ? 1 : 0];
  const open = a < wide ? (1 - (a / wide) ** 2) ** (0.55 + 0.65 * smoothstep(away, 0, lip) + lips.soft * smoothstep(away, low ? 0 : lip, low ? lip : 2.5 * lip)) : 0;
  const hang = -lips.corner * drop * (1 - open) * (1 - smootherstep(a, half, half + reach[2]));
  if (!low) return (lift * open + hang) * (1 - smootherstep(above, thick[0], thick[0] + reach[0]));
  return lerp(hang - drop * open, -drop, smootherstep(-above, thick[1], thick[1] + reach[1]));
}

/** Cuts a head along the line between its lips. Every hunter of a kind shares the result. */
export function cut(head: THREE.BufferGeometry, { unit, middle, behind }: Scale, { line, cut: half, front }: Lips): Edges {
  if (head.userData.edges) return head.userData.edges as Edges;
  const at = head.getAttribute('position'), count = at.count, index = head.getIndex()!.array;
  const above = Float32Array.from({ length: count }, (_, i) => (at.getY(i) - middle) / unit - line(Math.abs(at.getX(i)) / unit) || 1e-4);

  /** Where edges of the skin cross the line, and which of these places lie next to each other. */
  const places: { a: number; b: number; t: number; x: number; beside: number[] }[] = [], known = new Map<number, number | undefined>();
  const crossing = (a: number, b: number): number | undefined => {
    if (above[a]! > 0 === above[b]! > 0) return undefined;
    if (a > b) [a, b] = [b, a];
    const key = a * count + b;
    if (known.has(key)) return known.get(key);
    known.set(key, undefined);
    const place = (t: number) => ({ x: lerp(at.getX(a), at.getX(b), t) / unit, y: (lerp(at.getY(a), at.getY(b), t) - middle) / unit, z: (behind - lerp(at.getZ(a), at.getZ(b), t)) / unit });
    let from = 0, to = 1;
    for (let i = 0; i < 20; i++) {
      const t = (from + to) / 2, { x, y } = place(t);
      if (y - line(Math.abs(x)) > 0 === above[a]! > 0) from = t;
      else to = t;
    }
    const { x, z } = place(from);
    if (Math.abs(x) >= half || z <= front) return undefined;
    known.set(key, places.length);
    return places.push({ a, b, t: from, x, beside: [] }) - 1;
  };
  const corners = Array.from({ length: index.length / 3 }, (_, i) => [index[i * 3]!, index[i * 3 + 1]!, index[i * 3 + 2]!]);
  const crossed = corners.map((face) => face.map((a, k) => crossing(a, face[(k + 1) % 3]!)));
  for (const [from, to] of crossed.map((all) => all.filter((x) => x !== undefined))) {
    if (from === undefined || to === undefined) continue;
    places[from]!.beside.push(to);
    places[to]!.beside.push(from);
  }

  // The edges of the lips are the shortest way from one corner of the mouth to the other. Hollows behind the lips are cut too.
  const ends = places.flatMap(({ beside }, i) => (beside.length === 1 ? [i] : [])).sort((a, b) => places[a]!.x - places[b]!.x);
  const start = ends[0]!, end = ends.at(-1)!, back = new Map([[end, end]]);
  for (const i of back.keys()) for (const next of places[i]!.beside) if (!back.has(next)) back.set(next, i);
  const way = [start];
  while (way.at(-1) !== end) way.push(back.get(way.at(-1)!)!);

  // Every place becomes a point for each lip, except that both share the corners.
  const made: { a: number; b: number; t: number; low: boolean }[] = [];
  const points = places.map(({ a, b, t, beside }): [upper: number, lower: number] => {
    const first = count + made.length;
    made.push({ a, b, t, low: false });
    if (beside.length === 1) return [first, first];
    made.push({ a, b, t, low: true });
    return [first, first + 1];
  });
  const faces = corners.flatMap((face, i) => {
    const cuts = crossed[i]!.map((place) => (place === undefined ? undefined : points[place])), parted = cuts.filter(Boolean).length;
    if (!parted) return face;
    // Start from the edge that isn't cut, or from the one that is if there is no other.
    const k = parted === 2 ? cuts.findIndex((pair) => !pair) : cuts.findIndex(Boolean);
    const [a, b, c] = [0, 1, 2].map((j) => face[(k + j) % 3]!) as [number, number, number], side = (corner: number) => (above[corner]! > 0 ? 0 : 1);
    if (parted === 1) return [a, cuts[k]![side(a)], c, cuts[k]![side(b)], b, c];
    const right = cuts[(k + 1) % 3]!, left = cuts[(k + 2) % 3]!;
    return [a, b, right[side(b)], a, right[side(b)], left[side(a)], left[side(c)], right[side(c)], c];
  });

  for (const name of Object.keys(head.attributes)) {
    const { array, itemSize, normalized } = head.getAttribute(name) as THREE.BufferAttribute;
    const longer = new (array.constructor as new (length: number) => THREE.TypedArray)((count + made.length) * itemSize);
    longer.set(array);
    made.forEach(({ a, b, t }, i) => {
      for (let k = 0; k < itemSize; k++) {
        const value = name === 'skinIndex' ? array[a * itemSize + k]! : lerp(array[a * itemSize + k]!, array[b * itemSize + k]!, t);
        longer[(count + i) * itemSize + k] = array instanceof Float32Array ? value : Math.round(value);
      }
    });
    head.setAttribute(name, new THREE.BufferAttribute(longer, itemSize, normalized));
  }
  head.setIndex(faces);

  const low = new Uint8Array(count + made.length);
  for (let i = 0; i < count; i++) low[i] = above[i]! > 0 ? 0 : 1;
  made.forEach((point, i) => (low[count + i] = point.low ? 1 : 0));
  return (head.userData.edges = { low, seam: way.map((i) => points[i]!) });
}

/** A row of teeth. They stand in an arch, whose ends lie further back. */
interface Row {
  low: boolean;
  /** How many teeth there are, or 0 for one smooth band, as in a drawing. */
  count: number;
  /** Half the width of the arch, how far its ends lie back, and how far forward its middle is. */
  half: number;
  arch: number;
  front: number;
  /** How high the teeth begin and end, how thick they are, and how pointed. */
  root: number;
  edge: number;
  /** How much further up the edge is at the ends of the arch. */
  curve: number;
  thick: number;
  point: number;
  /** How much shorter some are than others. */
  uneven: number;
}

/** What is inside a mouth. */
export interface Inside {
  /** How far it goes back, and how far up and down from the line between the lips. */
  deep: number;
  roof: number;
  floor: number;
  rows: Row[];
  tongue: { at: [x: number, y: number, z: number]; size: [x: number, y: number, z: number] };
  colors: { lip: number; flesh: number; throat: number; tooth: number; tongue: number };
}

/** What a point inside the mouth goes along with: an edge of the skin, the skull or the jaw. */
export type Along = 'upper' | 'lower' | 'skull' | 'jaw';

/** From the edge of a lip over its inner side and along the roof or the floor to the throat: how far back, how far up or down, and how dark. */
const WAY = [[0, 0, 0], [0.05, 0.06, 0.15], [0.11, 0.4, 0.5], [0.17, 0.9, 0.7], [0.36, 1, 0.8], [0.7, 0.85, 0.95], [1, 0, 1]] as const;

/** Makes what is inside a mouth, right behind the edges of the skin that was cut. `along` in its userData says what each point goes with. */
function inside(head: THREE.BufferGeometry, { unit, middle, behind }: Scale, { line }: Lips, { seam }: Edges, { deep, roof, floor, rows, tongue, colors }: Inside): THREE.BufferGeometry {
  const at = head.getAttribute('position'), bone = head.getAttribute('skinIndex').getX(seam[0]![0]), along: Along[] = [], tints: number[] = [];
  const [lip, flesh, throat] = [colors.lip, colors.flesh, colors.throat].map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];
  const color = new THREE.Color(), widest = Math.max(...seam.map(([i]) => Math.abs(at.getX(i)))) / unit;
  /** Colours a shape point by point, and notes what it goes along with. */
  const add = (shape: THREE.BufferGeometry, look: (u: number, v: number) => Along) => {
    const uv = shape.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      along.push(look(uv.getX(i), uv.getY(i)));
      tints.push(color.r, color.g, color.b);
    }
    return shape;
  };
  const metres = (out: THREE.Vector3) => out.set(out.x * unit, out.y * unit + middle, behind - out.z * unit);

  const across = seam.map(([i]) => at.getX(i)).sort((a, b) => a - b);
  // Where the lips meet, evened out, so that no roughness of the skin runs on into the mouth.
  const ends = [seam[0]![0], seam.at(-1)![0]].map((i) => at.getZ(i)), middleZ = at.getZ(seam[seam.length >> 1]![0]);
  const even = (x: number) => lerp(middleZ, (ends[0]! + ends[1]!) / 2, (x / unit / widest) ** 2);

  // The lining: from the upper lip to the throat and back to the lower lip.
  const last = WAY.length - 1;
  const lining = add(
    grid(seam.length - 1, last * 2, (u, v, out) => {
      const step = Math.round(v * last * 2), lower = step > last, [back, away] = WAY[lower ? last * 2 - step : step]!;
      const column = Math.round(u * (seam.length - 1)), smooth = smoothstep(back, 0, 0.1);
      out.fromBufferAttribute(at, seam[column]![lower ? 1 : 0]);
      if (!back) return;
      out.x = lerp(out.x, across[column]!, smooth);
      out.y = lerp(out.y, line(Math.abs(out.x) / unit) * unit + middle, smooth);
      // It is shallow towards the corners, and closed there.
      const room = u === 0 || u === 1 ? 0 : Math.sqrt(Math.max(0, 1 - (out.x / unit / widest) ** 2));
      out.z = lerp(out.z, even(out.x), smooth);
      out.y += away * (lower ? -floor : roof) * room * unit;
      out.z += back * deep * lerp(0.15, 1, room) * unit;
    }),
    (_, v) => {
      const step = Math.round(v * last * 2), dark = WAY[step > last ? last * 2 - step : step]![2];
      if (dark < 0.5) color.lerpColors(lip, flesh, dark * 2);
      else color.lerpColors(flesh, throat, dark * 2 - 1);
      return step > last ? 'lower' : 'upper';
    },
  );

  const TURN = 1.25;
  const teeth = rows.map(({ low, count, half, arch, front, root, edge, curve, thick, point, uneven }) => {
    /** 0 in the middle of a tooth and 1 where it meets the next. */
    const gap = (u: number) => (count ? Math.abs(((u * count) % 1) * 2 - 1) : 0);
    const short = (u: number) => (Math.min(count - 1, Math.floor(u * count)) * 0.618 + 0.3) % 1;
    // From the root down the front and around the edge. The back of a band can be seen from the side, so it goes up again.
    const downs = [0, 0.5, 0.88, 1, 0.9], backs = [0, 0, 0.12, 0.6, 1];
    if (!count) downs.push(0), backs.push(1);
    const steps = downs.length - 1;
    return add(
      grid(count * 6 || 32, steps, (u, v, out) => {
        const turn = (low ? 1 - u * 2 : u * 2 - 1) * TURN, down = downs[Math.round(v * steps)]!, back = backs[Math.round(v * steps)]!;
        const inwards = back * thick + 0.3 * thick * gap(u) ** 4;
        // Teeth stand in a round arch, and a band lies flat behind the lips, so that it fills the mouth from the side too.
        const [aside, behind] = count ? [Math.sin(turn) / Math.sin(TURN), (1 - Math.cos(turn)) / (1 - Math.cos(TURN))] : [turn / TURN, (turn / TURN) ** 2];
        out.set((half - inwards) * aside, lerp(root, edge + curve * (u * 2 - 1) ** 2, down * (1 - point * gap(u) ** 3 - uneven * short(u))), front - inwards - arch * behind);
        metres(out);
      }),
      (u, v) => {
        // A band stays bright and even, and only darkens where it goes back into the mouth.
        color.set(colors.tooth);
        if (count) color.multiplyScalar(lerp(1, 0.45, (u * 2 - 1) ** 2) * lerp(0.6, 1, smoothstep(v, 0, 0.5)) * (1 - 0.45 * gap(u) ** 6));
        else color.multiplyScalar(lerp(1.2, 0.75, (u * 2 - 1) ** 4) * lerp(1, 0.6, smoothstep(v, 0.7, 1)));
        return low ? 'jaw' : 'skull';
      },
    );
  });

  const lick = add(
    grid(16, 8, (u, v, out) => {
      // The upper half of an egg, with a furrow down the middle.
      const round = u * Math.PI * 2, up = v * Math.PI * 0.5, wide = Math.cos(up);
      out.set(Math.cos(round) * wide, Math.sin(up) - 0.22 * Math.exp(-((Math.cos(round) * wide * 5) ** 2)), Math.sin(round) * wide);
      out.set(tongue.at[0] + out.x * tongue.size[0], tongue.at[1] + out.y * tongue.size[1], tongue.at[2] + out.z * tongue.size[2]);
      metres(out);
    }),
    (u, v) => {
      // It darkens towards the throat.
      color.set(colors.tongue).lerp(throat, 0.85 * smoothstep(-Math.sin(u * Math.PI * 2) * Math.cos(v * Math.PI * 0.5), -0.5, 0.9));
      return 'jaw';
    },
  );

  const all = mergeGeometries([lining, ...teeth, lick])!, points = all.getAttribute('position').count, faces = all.getIndex()!;
  // Everything is seen from the front, and the lining from within.
  for (let i = 0; i < faces.count; i += 3) {
    const b = faces.getX(i + 1);
    faces.setX(i + 1, faces.getX(i + 2)).setX(i + 2, b);
  }
  all.computeVertexNormals();
  // The columns of the lining are too uneven for that, so it is shaded as a smooth hollow.
  const inwards = new THREE.Vector3(), spot = lining.getAttribute('position'), way = lining.getAttribute('uv');
  for (let i = 0; i < spot.count; i++) {
    const step = Math.round(way.getY(i) * last * 2), lower = step > last, [back, away] = WAY[lower ? last * 2 - step : step]!;
    inwards.set((-0.8 * spot.getX(i)) / unit / widest, lower ? away : -away, -1.2 * back).normalize();
    all.getAttribute('normal').setXYZ(i, inwards.x, inwards.y, inwards.z);
  }
  all.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
  all.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(points * 4).map((_, i) => (i % 4 ? 0 : bone)), 4));
  all.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(points * 4).map((_, i) => (i % 4 ? 0 : 255)), 4, true));
  all.userData.along = along;
  return all;
}

/** Cuts the head of a body open between its lips, and puts a mouth behind them. Do this before anything is made from the head. */
export function openMouth(body: Body, name: string, scale: Scale, lips: Lips, what: Inside): THREE.Mesh {
  const head = body.geometry(name), edges = cut(head, scale, lips);
  const mouth = body.wear((head.userData.inside ??= inside(head, scale, lips, edges, what)) as THREE.BufferGeometry, surface(0xffffff, { coloured: true, roughness: 0.65, rim: 0 }));
  mouth.visible = false;
  return mouth;
}

/** Whether a point of a face goes along with the lower lip. `line` is as in `Lips`. */
export const isLow = ({ userData }: THREE.BufferGeometry, line: Lips['line'], x: number, y: number, i: number): boolean =>
  userData.along ? userData.along[i] === 'lower' : userData.edges ? !!(userData.edges as Edges).low[i] : y < line(Math.abs(x));

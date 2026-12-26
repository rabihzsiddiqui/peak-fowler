import * as THREE from 'three';
import type { Body } from './body';
import { type Cut, hang, type Hold, Pattern, Sheet } from './fabric';
import { cut, curve, inset, Needlework, type Point, type Raised, ribbon, type Ribbon } from './needlework';
import { css, HERO, keep, surface, type Dyes } from './palette';
import { scatter } from './scatter';

/*
 * Her skirt, cut from the reference sheet. Panels lie in layers over one simulated sheet of cloth (see fabric.ts), and it
 * grows out of the bodice: its top lies flat on her hips, bends with them, and ends under the gold trim at her waist.
 *
 * The pattern's lines are the angle around her, from the front (0) towards her right, and the height from the ground in metres.
 */

const { smoothstep, lerp } = THREE.MathUtils;

// ---- The sheet ----

/** Where the cloth starts to swing. Above it, the skirt belongs to her hips. */
const WAIST = 1, SHEET = { columns: 24, rows: 8 };
/** How far down the sheet reaches, by the angle from the front. */
const LENGTH: readonly Point[] = [[0, 0.3], [0.5, 0.32], [0.9, 0.4], [1.3, 0.52], [1.7, 0.68], [2.1, 0.84], [2.6, 0.8], [Math.PI, 0.76]];
/** How far it stands out from her hips half a metre below the waist. */
const FLARE: readonly Point[] = [[0, 0.07], [0.45, 0.09], [0.95, 0.15], [1.57, 0.18], [2.1, 0.235], [2.6, 0.225], [Math.PI, 0.2]];
/** Below this height it no longer follows her body. */
const WIDEST = 0.93;

/** A value between points in a list, in order of the first number. */
function between(list: readonly Point[], x: number): number {
  const i = Math.max(1, list.findIndex(([to]) => to >= x)), [a, from] = list[i - 1]!, [b, to] = list[i]!;
  return lerp(from, to, smoothstep(x, a, b));
}
const fromFront = (angle: number) => Math.abs(THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI);
const lengthAt = (angle: number) => between(LENGTH, fromFront(angle));
/** It leaves the hips in a curve, and falls more steeply from there. */
const opening = (drop: number) => (drop <= 0 ? 0 : drop ** 1.8 / (drop + 0.02) / 0.552);

const angleOf = (column: number) => ((column / SHEET.columns) * 2 - 1) * Math.PI;
const outwards = (column: number, out: THREE.Vector3) => out.set(Math.sin(angleOf(column)), 0, -Math.cos(angleOf(column)));

function sheetCut(body: Body): Cut {
  return {
    ...SHEET,
    closed: true,
    air: 0.7,
    // It billows as she falls, but keeps her covered.
    lift: 0.3,
    surface(column, row, out) {
      const angle = angleOf(column), y = WAIST - (lengthAt(angle) * row) / (SHEET.rows - 1);
      body.onTorso(angle, Math.max(y, WIDEST), 0.0015 + between(FLARE, fromFront(angle)) * opening(WAIST - y), out).setY(y);
    },
    outwards,
    gives: [2.2, 1.5, 1.2],
    sewn: (column) => heldBy(body, angleOf(column), WAIST),
    body: (column, height) => (height < 0.87 ? 0 : 0.0015 + body.onTorso(angleOf(column), height, 0, new THREE.Vector3()).setY(0).dot(outwards(column, new THREE.Vector3()))),
  };
}

/** Folds that open out from the hips. They are the same in every layer, so that the layers nest. */
function folds(angle: number, y: number): number {
  const a = fromFront(angle), deep = smoothstep(0.95 - y, 0, 0.42) * smoothstep(a, 0.45, 0.95);
  return deep * (0.012 * (0.5 + 0.5 * Math.sin(a * 9.5 + 0.6)) + 0.005 * (0.5 + 0.5 * Math.sin(a * 21 + 1.4 * Math.sin(a * 4))));
}

// ---- The pattern ----

type Trim = 'gold' | 'silver' | 'deep';
/** One edge of a panel: a smooth line that carries on from where the last edge ended. */
interface Edge {
  through: Point[];
  trim?: Trim;
  /** Width of the trim, in metres. */
  width?: number;
}
type Dye = 'blue' | 'ivory';
interface Panel {
  layer: number;
  dye: Dye;
  /** What it fades to at the hem. */
  tip?: 'violet';
  edges: Edge[];
  /** There is one on each side of her. */
  paired?: boolean;
  tucked?: boolean;
  /** Seams along the middle of it. */
  seams?: Point[][];
  /** Anything else painted on it. */
  paint?(art: Needlework, path: (points: readonly Point[], closed?: boolean) => Path2D, dyes: Dyes): void;
}

const GOLD = 0.0085, PIPING = 0.0062;
const PANELS: Panel[] = [
  // Behind: two tails on each side of an opening, and the long one that sweeps back from her hip.
  { layer: 0, dye: 'blue', paired: true, seams: [[[2.9, 0.92], [2.86, 0.6], [2.8, 0.36]]], edges: [
    { through: [[2.52, 0.95], [Math.PI, 0.95]] },
    { through: [[Math.PI, 0.79]] },
    { through: [[3.09, 0.62], [2.96, 0.4], [2.79, 0.235]], trim: 'gold', width: 0.007 },
    { through: [[2.66, 0.42], [2.58, 0.68], [2.52, 0.95]], trim: 'gold', width: 0.005 },
  ] },
  { layer: 1, dye: 'blue', paired: true, seams: [[[2.42, 0.92], [2.44, 0.6], [2.45, 0.4]]], edges: [
    { through: [[2.1, 0.95], [2.78, 0.95]] },
    { through: [[2.74, 0.62], [2.62, 0.38], [2.46, 0.18]], trim: 'gold', width: 0.008 },
    { through: [[2.27, 0.37], [2.17, 0.64], [2.1, 0.95]], trim: 'gold', width: 0.006 },
  ], paint(art, path, dyes) {
    // Its end is ivory, cut off in a ragged line, with one blue diamond.
    const c = art.colour, end = path([[2.8, 0.42], [2.62, 0.4], [2.56, 0.355], [2.52, 0.4], [2.4, 0.33], [2.2, 0.36], [2.2, 0.14], [2.8, 0.14]], true);
    c.fillStyle = css(HERO.ivory);
    c.fill(end);
    c.fillStyle = css(dyes.blue);
    c.fill(path([[2.47, 0.3], [2.495, 0.273], [2.47, 0.24], [2.445, 0.273]], true));
  } },
  { layer: 0, dye: 'blue', tip: 'violet', paired: true, seams: [[[1.95, 0.9], [2.0, 0.6], [2.06, 0.36]], [[1.6, 0.9], [1.68, 0.66], [1.78, 0.5]]], edges: [
    { through: [[1.15, 0.95], [2.35, 0.95]] },
    { through: [[2.33, 0.6], [2.26, 0.36], [2.12, 0.15]], trim: 'gold', width: 0.005 },
    { through: [[1.96, 0.25], [1.76, 0.4]], trim: 'gold', width: 0.0065 },
    // From here on it is under the next panel, where gold would come through.
    { through: [[1.45, 0.54], [1.15, 0.64]] },
    { through: [[1.15, 0.95]] },
  ] },
  // Beside her legs: blue under ivory.
  { layer: 1, dye: 'blue', paired: true, seams: [[[1.3, 0.92], [1.36, 0.7], [1.44, 0.5]]], edges: [
    { through: [[0.62, 0.95], [1.98, 0.95]] },
    { through: [[1.97, 0.6], [1.88, 0.34]], trim: 'gold', width: 0.005 },
    { through: [[1.62, 0.455], [1.25, 0.555], [0.95, 0.605], [0.7, 0.645]], trim: 'gold', width: 0.0065 },
    { through: [[0.65, 0.8], [0.62, 0.95]], trim: 'silver' },
  ] },
  { layer: 3, dye: 'ivory', paired: true, seams: [[[0.62, 0.99], [0.78, 0.86], [0.96, 0.7]], [[0.84, 0.94], [1.08, 0.8], [1.42, 0.59]]], edges: [
    // Under the shield it reaches only as far as it has to, so that it can't come through.
    { through: [[0.52, 0.985], [0.76, 0.98], [1.02, 0.9], [1.4, 0.76], [1.74, 0.64]] },
    { through: [[1.74, 0.49]] },
    { through: [[1.4, 0.585], [1.05, 0.675], [0.67, 0.735]], trim: 'silver', width: 0.005 },
    { through: [[0.61, 0.82], [0.555, 0.91], [0.52, 0.985]], trim: 'silver' },
  ] },
  { layer: 2, dye: 'ivory', paired: true, seams: [[[3.0, 0.95], [2.86, 0.8], [2.78, 0.68]], [[2.7, 0.97], [2.6, 0.8], [2.5, 0.68]]], edges: [
    { through: [[2.35, 1.0], [2.75, 1.03], [Math.PI, 0.995]] },
    { through: [[Math.PI, 0.94]] },
    { through: [[3.02, 0.82], [2.88, 0.7]], trim: 'silver' },
    { through: [[2.75, 0.565]], trim: 'gold' },
    { through: [[2.56, 0.69]], trim: 'gold' },
    { through: [[2.3, 0.6]], trim: 'silver' },
    { through: [[2.25, 0.8], [2.35, 1.0]] },
  ] },
  // A blue shield over each hip, framed in gold all round.
  { layer: 4, dye: 'blue', paired: true, seams: [[[1.42, 1.08], [1.5, 0.85], [1.75, 0.6]], [[1.95, 1.08], [1.92, 0.85], [1.87, 0.6]]], edges: [
    { through: [[0.73, 1.018], [1.0, 1.062], [1.35, 1.088], [1.8, 1.09], [2.25, 1.068], [2.62, 1.015]], trim: 'gold', width: 0.0105 },
    { through: [[2.5, 0.88], [2.25, 0.68], [1.93, 0.45]], trim: 'gold', width: 0.0075 },
    { through: [[1.52, 0.605], [1.14, 0.775], [0.88, 0.915], [0.73, 1.018]], trim: 'gold', width: 0.0095 },
  ], paint(art, path, dyes) {
    // Darker in the middle, with a brighter strip along the gold.
    const dark = path(curve([[0.98, 1.05], [1.12, 0.9], [1.4, 0.74], [1.86, 0.53], [2.2, 0.72], [2.42, 0.95], [2.44, 1.06], [1.9, 1.12], [0.98, 1.12]], 0.02), true);
    art.colour.globalAlpha = 0.5;
    art.colour.fillStyle = css(dyes.navy);
    art.colour.fill(dark);
    art.colour.globalAlpha = 1;
    art.seam(dark, 0.7);
  } },
  // In front: a short blue panel over her right thigh and a shorter one over her left, and two points between them.
  { layer: 2, dye: 'blue', seams: [[[0.42, 0.94], [0.5, 0.83], [0.58, 0.73]]], edges: [
    { through: [[0.95, 0.96], [0.0, 0.96]] },
    { through: [[0.1, 0.83]] },
    { through: [[0.36, 0.78], [0.6, 0.71], [0.74, 0.658]], trim: 'deep', width: 0.009 },
    { through: [[0.8, 0.72], [0.95, 0.74]] },
    { through: [[0.95, 0.96]] },
  ] },
  { layer: 2, dye: 'blue', seams: [[[-0.5, 0.94], [-0.56, 0.86], [-0.6, 0.8]]], edges: [
    { through: [[0.0, 0.96], [-0.95, 0.96]] },
    { through: [[-0.95, 0.74]] },
    { through: [[-0.72, 0.765], [-0.45, 0.79]], trim: 'deep', width: 0.009 },
    { through: [[-0.1, 0.84]], trim: 'deep', width: 0.009 },
    { through: [[0.0, 0.96]] },
  ] },
  { layer: 4, dye: 'ivory', seams: [[[-0.2, 0.92], [-0.2, 0.84], [-0.16, 0.745]]], edges: [
    { through: [[-0.73, 1.0], [-0.46, 0.982], [0, 0.975], [0.46, 0.982], [0.73, 1.0]] },
    { through: [[0.53, 0.895], [0.34, 0.79], [0.2, 0.69]], trim: 'silver' },
    { through: [[-0.18, 0.742], [-0.64, 0.815]], trim: 'gold', width: 0.0095 },
    { through: [[-0.68, 0.89], [-0.73, 1.0]], trim: 'silver' },
  ] },
  { layer: 5, dye: 'blue', tucked: true, seams: [[[0, 1.03], [0, 0.88]], [[0.34, 1.02], [0.29, 0.93], [0.16, 0.835]], [[-0.34, 1.02], [-0.39, 0.92], [-0.38, 0.79]]], edges: [
    { through: [[-0.56, 1.03], [0.56, 1.03]] },
    { through: [[0.52, 0.975], [0.42, 0.925]] },
    { through: [[0.43, 0.895], [0.3, 0.845], [0.13, 0.805]] },
    { through: [[0.0, 0.868]] },
    { through: [[-0.14, 0.82], [-0.38, 0.768]] },
    { through: [[-0.62, 0.832]] },
    { through: [[-0.6, 0.93], [-0.56, 1.03]] },
  ] },
];

/** Gold laid on top: clasps, thorns along the trims, and small links. */
interface Ornament extends Omit<Ribbon, 'height'> {
  layer: number;
  points: Point[];
  height?: number;
  paired?: boolean;
}
const leaf = (layer: number, from: Point, to: Point, width: number, more: Partial<Ornament> = {}): Ornament => ({ layer, points: [from, to], width, shape: [0, 1, 0.62, 0], ...more });
const ORNAMENTS: Ornament[] = [
  // The clasp at the front of each hip, folded over the end of the trim, and thorns growing up from the trim behind it.
  { layer: 5, points: [[0.73, 1.047], [0.86, 1.02], [0.76, 0.985], [0.65, 1.012]], width: 0.0085, closed: true, height: 0.006, paired: true },
  leaf(5, [0.79, 0.93], [0.755, 1.03], 0.013, { paired: true }),
  leaf(4, [0.99, 0.845], [1.06, 0.95], 0.014, { paired: true }),
  leaf(4, [1.19, 0.745], [1.27, 0.835], 0.012, { paired: true }),
  leaf(4, [1.45, 0.625], [1.52, 0.715], 0.012, { paired: true }),
  leaf(4, [2.44, 0.835], [2.38, 0.95], 0.012, { paired: true }),
  leaf(4, [2.2, 0.64], [2.17, 0.73], 0.011, { paired: true }),
  // The open triangle at the corner of the ivory.
  { layer: 4, points: [[0.655, 0.765], [0.905, 0.708], [0.735, 0.625]], width: 0.011, closed: true, height: 0.006, paired: true },
  leaf(4, [0.88, 0.7], [0.965, 0.755], 0.013, { paired: true }),
  // A spearhead on her right thigh.
  leaf(3, [0.5, 0.745], [0.475, 0.85], 0.021, { height: 0.006, shape: [0, 0.75, 1, 0] }),
  // In the middle, a small diamond on a stem that runs down to the hem.
  { layer: 6, points: [[0, 0.915], [0.085, 0.885], [0, 0.848], [-0.085, 0.885]], width: 0.0065, closed: true, height: 0.005 },
  { layer: 6, points: [[-0.02, 0.85], [-0.2, 0.8], [-0.3, 0.76]], width: 0.0055, height: 0.0035, shape: [1, 0.8, 1.6] },
  leaf(6, [0.36, 0.865], [0.42, 0.925], 0.011),
  leaf(6, [-0.62, 0.845], [-0.6, 0.915], 0.009),
  // The ragged line on the back tail.
  { layer: 2, points: [[2.63, 0.4], [2.56, 0.355], [2.52, 0.4], [2.4, 0.33], [2.27, 0.355]], width: 0.006, height: 0.003, paired: true },
];

/** How far from the sheet each layer lies. They come closer together towards the waist. */
const raised = (layer: number, y: number) => 0.0006 + layer * (0.0004 + 0.0007 * smoothstep(1.01 - y, 0, 0.04) + 0.013 * Math.max(0, 0.99 - y));
/** The middle panel carries on from the bodice, so its top edge sinks into it. */
const tucked = (y: number) => -0.005 * smoothstep(y, 1.0, 1.03);

/** All of a panel's outline, and the lines that its trims follow. */
function outline(panel: Panel, span: (x: number, y: number) => number) {
  const all: Point[] = [], runs: { trim: Trim; width: number; line: Point[] }[] = [];
  let last = panel.edges.at(-1)!.through.at(-1)!;
  panel.edges.forEach(({ through, trim, width = trim === 'gold' ? GOLD : PIPING }, i) => {
    // The first edge gives its own start.
    const line = curve(i ? [last, ...through] : through, 0.018, span), before = runs.at(-1);
    all.push(...line.slice(1));
    last = through.at(-1)!;
    if (!trim) return;
    if (before?.trim === trim && before.width === width && before.line.at(-1) === line[0]) before.line.push(...line.slice(1));
    else runs.push({ trim, width, line });
  });
  return { all, runs };
}

const mirror = (points: readonly Point[]): Point[] => points.map(([a, y]) => [-a, y]);

// ---- The picture ----

/** Where each panel lies in the picture: its corner, and how many dots there are to a radian and to a metre. */
interface Place {
  x: number;
  y: number;
  left: number;
  top: number;
  wide: number;
  tall: number;
  across: number;
  down: number;
}
const SIZE = [2048, 1024] as const, MARGIN = 10;

/** Fits the panels into the picture in rows, as large as they can be. */
function pack(boxes: { left: number; right: number; bottom: number; top: number; round: number }[]): Place[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b]!.top - boxes[b]!.bottom - boxes[a]!.top + boxes[a]!.bottom);
  for (let down = 2000; ; down *= 0.98) {
    const places: Place[] = [];
    let x = MARGIN, y = MARGIN, row = 0;
    for (const i of order) {
      const { left, right, bottom, top, round } = boxes[i]!, across = round * down, wide = (right - left) * across, tall = (top - bottom) * down;
      if (x + wide + MARGIN > SIZE[0]) x = MARGIN, y += row + MARGIN, row = 0;
      places[i] = { x, y, left, top, wide, tall, across, down };
      x += wide + MARGIN;
      row = Math.max(row, tall);
    }
    if (y + row + MARGIN <= SIZE[1]) return places;
  }
}

function paint(sewn: Sewn, dyes: Dyes): Needlework {
  const art = new Needlework(...SIZE), { colour: c, height: h } = art, random = scatter(77);
  sewn.panels.forEach(({ panel, line, runs, box }, n) => {
    const { x, y, left, top, wide, tall, across, down } = sewn.places[n]!, { layer, dye, tip, seams = [] } = panel, pale = dye === 'ivory';
    const dot = ([a, up]: Point): [number, number] => [x + (a - left) * across, y + (top - up) * down];
    const path = (points: readonly Point[], closed = false) => {
      const made = new Path2D();
      points.forEach((point) => made.lineTo(...dot(point)));
      if (closed) made.closePath();
      return made;
    };
    for (const each of [c, h]) each.save(), each.beginPath(), each.rect(x - MARGIN / 2, y - MARGIN / 2, wide + MARGIN, tall + MARGIN), each.clip();
    const base = pale ? HERO.ivory : deep(dyes), fade = c.createLinearGradient(0, y, 0, y + tall);
    fade.addColorStop(0, css(base));
    fade.addColorStop(tip ? 0.45 : 1, css(base));
    if (tip) fade.addColorStop(0.95, css(dyes[tip]));
    c.fillStyle = fade;
    c.fillRect(x - MARGIN, y - MARGIN, wide + MARGIN * 2, tall + MARGIN * 2);

    // The threads: long faint streaks, as in heavy silk.
    for (let i = 0; i < wide / 5; i++) {
      const at = x + random() * wide, from = y + random() * tall * 0.7, long = tall * (0.2 + random() * 0.5), lean = (random() - 0.5) * 14;
      const streak = c.createLinearGradient(0, from, 0, from + long), tone = random() < 0.5 ? (pale ? '120 104 110' : '4 4 40') : pale ? '255 252 246' : '70 90 235', strong = (pale ? 0.1 : 0.13) * (0.4 + random());
      streak.addColorStop(0, `rgb(${tone} / 0)`), streak.addColorStop(0.5, `rgb(${tone} / ${strong})`), streak.addColorStop(1, `rgb(${tone} / 0)`);
      c.strokeStyle = streak, c.lineWidth = 1 + random() * 5;
      c.beginPath(), c.moveTo(at, from), c.lineTo(at + lean, from + long), c.stroke();
    }
    // Folds are darker where they sink in.
    for (let at = 0; at < wide; at += 3) {
      const angle = left + (at + 1.5) / across, shade = c.createLinearGradient(0, y, 0, y + tall);
      for (let k = 0; k <= 5; k++) {
        const up = top - (k / 5) * (box.top - box.bottom), deep = smoothstep(0.98 - up, 0, 0.3) * smoothstep(Math.abs(angle), 0.4, 0.9), rise = deep ? folds(angle, Math.min(up, 0.5)) / 0.017 : 0.5;
        const dark = (0.62 - rise) * deep;
        shade.addColorStop(k / 5, dark > 0 ? `rgb(${pale ? '78 64 92' : '4 4 34'} / ${dark * (pale ? 0.5 : 0.8)})` : `rgb(${pale ? '255 250 240' : '70 92 235'} / ${-dark * (pale ? 0.45 : 0.32)})`);
      }
      c.fillStyle = shade;
      c.fillRect(x + at, y, 3.5, tall);
    }
    panel.paint?.(art, path, dyes);

    // Cloth above it keeps the light off along its edge. Further in it would only be seen from inside, where it is not in shade.
    for (const other of sewn.panels) {
      if (other.panel.layer <= layer) continue;
      for (const lies of other.panel.paired ? [other.line, mirror(other.line)] : [other.line]) {
        for (const [blur, width, dark] of [[30, 26, 0.5], [10, 9, 0.5]] as const) {
          // Only the shadow is wanted, so what casts it is drawn far off to the side.
          c.save();
          c.shadowColor = `rgb(${pale ? '40 30 62' : '2 2 24'} / ${dark})`, c.shadowBlur = blur, c.shadowOffsetX = SIZE[0] * 2, c.shadowOffsetY = 3;
          c.translate(-SIZE[0] * 2, 0);
          c.lineWidth = width;
          c.stroke(path(lies, true));
          c.restore();
        }
      }
    }
    const lighter = new THREE.Color(dyes.blue).lerp(new THREE.Color(SILVER), 0.22).getHex();
    // A hem sewn down along every edge that shows, and seams.
    for (const run of runs) art.seam(path(inset(run.line, (run.width + (run.trim === 'gold' ? 0.006 : 0.009)) * inwards(line), sewn.span)), pale ? 0.42 : 0.6);
    for (const seam of seams) art.seam(path(curve(seam, 0.012, sewn.span)), pale ? 0.38 : 0.55, 1.5, [dot(seam[0]!), dot(seam.at(-1)!)]);
    for (const { trim, width, line: along } of runs) {
      if (trim !== 'gold') art.piping(path(along), css(trim === 'silver' ? SILVER : lighter), width * 2 * down);
      else {
        // Dark along the gold, which stands up from the cloth.
        c.strokeStyle = `rgb(${pale ? '60 40 40' : '2 2 20'} / 0.35)`;
        for (const more of [1.5, 2, 2.6]) c.lineWidth = width * down * more, c.stroke(path(along));
      }
    }
    for (const each of [c, h]) each.restore();
  });
  return art;
}
/** The blue of her dress, a little deeper than what she is dyed in elsewhere. */
export const deep = (dyes: Dyes) => new THREE.Color(dyes.blue).lerp(new THREE.Color(dyes.navy), 0.3).getHex();
/** The piping on her dress. */
export const SILVER = 0xb4bad6;

// ---- Sewing it together ----

interface Sewn {
  span(x: number, y: number): number;
  panels: { panel: Panel; line: Point[]; runs: ReturnType<typeof outline>['runs']; box: { left: number; right: number; bottom: number; top: number; round: number } }[];
  places: Place[];
  cloth: THREE.BufferGeometry;
  gold: THREE.BufferGeometry;
  facing: THREE.Texture;
}
/** Every Kestrel wears the same cut, so it is made once, and its picture once for each set of dyes. */
let made: Sewn | undefined;
const pictures = new Map<number, THREE.Texture>();

/** The bones of her body that the top of the skirt goes along with. */
export const HOLDERS = ['pelvis', 'spine_01', 'spine_02', 'thigh_l', 'thigh_r'] as const;
/** Which of them hold her at a place on the pattern. */
const heldBy = (body: Body, angle: number, y: number): Hold[] => body.near('bodice', body.onTorso(angle, y, 0, new THREE.Vector3())).holds.map(([bone, share]) => [Math.max(0, HOLDERS.indexOf(bone as (typeof HOLDERS)[number])), share]);
/** How fine the cloth is cut, across and up. */
const CELL: Point = [0.06, 0.03];

function sew(body: Body, sheet: Sheet): Omit<Sewn, 'facing'> {
  const { columns, rows } = SHEET, point = new THREE.Vector3(), skin = new THREE.Vector3();
  const column = (a: number) => (a / Math.PI + 1) * 0.5 * columns, row = (a: number, y: number) => ((WAIST - y) / lengthAt(a)) * (rows - 1);
  const span = (a: number, y: number) => {
    sheet.cut.surface(column(a), row(a, y), skin);
    return Math.hypot(skin.x, skin.z);
  };
  const lay = ([a, y, lift]: Raised) => sheet.lie(column(a), row(a, y), lift + folds(a, y), point);
  const holds = (a: number, y: number): Hold[] => {
    const loose = smoothstep(WAIST + 0.005 - y, 0, 0.05), list: Hold[] = [];
    if (loose) for (const [bone, share] of sheet.hold(column(a), row(a, y))) list.push([bone, share * loose]);
    if (loose < 1) for (const [part, share] of heldBy(body, a, y)) list.push([sheet.spare + part, share * (1 - loose)]);
    return list;
  };

  const panels = PANELS.map((panel) => {
    const { all: line, runs } = outline(panel, span), xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
    const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys);
    return { panel, line, runs, box: { left, right, bottom, top, round: span((left + right) / 2, lerp(bottom, top, 0.4)) } };
  });
  const smooth: [point: number, share: number, out: THREE.Vector3][] = [];
  const places = pack(panels.map(({ box }) => box)), cloth = new Pattern(), gold = new Pattern();

  const trim = (points: readonly Point[], look: Ribbon, layer: number) => {
    for (const { left, right } of ribbon(points, look, span)) {
      left.forEach((_, i) => {
        let last = 0;
        for (const [a, y, lift] of [left[i]!, right[i]!]) last = gold.add(lay([a, y, raised(layer, y) + lift]), holds(a, y), 0, 0);
        if (i) gold.join(last - 3, last - 2, last - 1, last - 1, last - 2, last);
      });
    }
  };
  panels.forEach(({ panel, line, runs }, n) => {
    const { x, y: down0, left, top, across, down } = places[n]!;
    for (const side of panel.paired ? [1, -1] : [1]) {
      const flip = (points: readonly Point[]) => (side > 0 ? points : mirror(points));
      const { points, triangles } = cut([...flip(line)], CELL);
      const ids = points.map(([a, y]) => cloth.add(lay([a, y, raised(panel.layer, y) + (panel.tucked ? tucked(y) : 0)]), holds(a, y), (x + (a * side - left) * across) / SIZE[0], 1 - (down0 + (top - y) * down) / SIZE[1]));
      cloth.join(...triangles.map((i) => ids[i]!));
      // Where it leaves the bodice it is lit like the bodice, so that the two read as one piece of cloth.
      if (panel.tucked) points.forEach(([a, y], i) => smooth.push([ids[i]!, smoothstep(y, 0.94, 0.99), body.near('bodice', body.onTorso(a, y, 0, skin)).out]));
      // Most of the trim lies on the cloth, and a little of it sticks out over the edge.
      for (const run of runs) if (run.trim === 'gold') trim(flip(run.line), { width: run.width, height: 0.0036, aside: -0.3 * side * inwards(line) }, panel.layer);
    }
  });
  for (const { layer, points, paired, height = 0.0055, ...look } of ORNAMENTS) {
    for (const side of paired ? [1, -1] : [1]) trim(look.closed ? points.map(([a, y]) => [a * side, y] as Point) : curve(points.map(([a, y]) => [a * side, y] as Point), 0.012, span), { ...look, height }, layer);
  }
  const sewn = cloth.geometry(), normal = sewn.getAttribute('normal');
  for (const [i, share, out] of smooth) point.fromBufferAttribute(normal, i).lerp(out, share).normalize(), normal.setXYZ(i, point.x, point.y, point.z);
  return { span, panels, places, cloth: sewn, gold: gold.geometry() };
}
/** 1 for an outline that has its inside to the right of where it is heading, and -1 for one that has it to the left. */
const inwards = (line: readonly Point[]) => -Math.sign(line.reduce((sum, [x, y], i) => sum + x * line[(i + 1) % line.length]![1] - line[(i + 1) % line.length]![0] * y, 0));

/** Draws the bodice in a little where the skirt covers it, so that it doesn't come through as her hips turn. */
function tuckIn(body: Body): void {
  const geometry = body.geometry('bodice'), position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), out = new THREE.Vector3(), at = new THREE.Vector3();
  if (geometry.userData.tucked) return;
  geometry.userData.tucked = true;
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i);
    // Under the top edge of the trim, which is higher at her sides than in front.
    const top = lerp(1.0, 1.065, smoothstep(Math.abs(Math.atan2(at.x, -at.z)), 0.6, 1.2)), deep = 0.013 * smoothstep(top - at.y, 0, 0.045) * smoothstep(at.y, 0.872, 0.9);
    at.addScaledVector(out.fromBufferAttribute(normal, i), -deep);
    position.setXYZ(i, at.x, at.y, at.z);
  }
}

/** Makes her skirt. It hangs from `hips`, which moves with her pelvis. */
export function makeSkirt(body: Body, dyes: Dyes, metal: THREE.Material, hips: THREE.Group): Sheet {
  const sheet = new Sheet(sheetCut(body), 0, HOLDERS.length);
  let picture = pictures.get(dyes.blue);
  if (!made || !picture) {
    const sewn = made ?? sew(body, sheet), art = paint(sewn as Sewn, dyes);
    pictures.set(dyes.blue, (picture = keep(art.picture())));
    made ??= { ...sewn, facing: keep(art.facing(3.2)) };
  }
  tuckIn(body);
  const cloth = surface(0xffffff, { map: picture, facing: made.facing, doubleSided: true, roughness: 0.5, rim: 0.35, inside: 0.42, outward: true, weave: { repeat: [100, 50], strength: 0.17 } });
  hips.add(hang(made.cloth, cloth, sheet.threads), hang(made.gold, metal, sheet.threads));
  return sheet;
}

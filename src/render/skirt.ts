import * as THREE from 'three';
import type { Body } from './body';
import { type Cut, hang, type Hold, Pattern, Sheet } from './fabric';
import { deep, sheetOn, SILVER, type Views } from './garb';
import { cut, curve, inset, Needlework, type Point, type Raised, ribbon, type Ribbon, through, within } from './needlework';
import { css, HERO, keep, surface, type Dyes } from './palette';
import { scatter } from './scatter';

/*
 * Her skirt, cut from the reference sheet. Panels lie in layers over one simulated sheet of cloth (see fabric.ts), and it
 * grows out of the bodice: its top lies flat on her hips, bends with them, and ends under the gold trim at her waist.
 *
 * The pattern's lines are the angle around her, from the front (0) towards her right, and the height from the ground in metres.
 * Most of it is traced on the views of her front, right side and back, in the sheet's own pixels (see garb.ts).
 */

const { smoothstep, lerp, clamp } = THREE.MathUtils;

// ---- The sheet ----

/** Where the cloth starts to swing. Above it, the skirt belongs to her hips. */
const WAIST = 1, SHEET = { columns: 24, rows: 8 };
/** How far down the sheet reaches, by the angle from the front. */
const LENGTH: readonly Point[] = [[0, 0.32], [0.6, 0.34], [1, 0.4], [1.35, 0.5], [1.7, 0.62], [2, 0.78], [2.25, 0.86], [2.55, 0.82], [2.85, 0.68], [Math.PI, 0.6]];
/** How far it stands out from her hips at each height, for every 30 degrees from her front to her back. */
const HEIGHTS = [1.13, 1.065, 1, 0.9, 0.75, 0.6, 0.45, 0.3, 0.15];
const STANDS = [
  [0, 0.003, 0.026, 0.048, 0.064, 0.073, 0.08, 0.08, 0.08],
  [0, 0.004, 0.028, 0.05, 0.06, 0.067, 0.082, 0.096, 0.11],
  [0.004, 0.008, 0.028, 0.05, 0.062, 0.076, 0.1, 0.12, 0.14],
  [0.006, 0.018, 0.031, 0.06, 0.088, 0.115, 0.15, 0.175, 0.19],
  [0.004, 0.012, 0.026, 0.06, 0.108, 0.145, 0.185, 0.21, 0.225],
  [0, 0.004, 0.02, 0.06, 0.112, 0.15, 0.185, 0.215, 0.24],
  [0, 0, 0.012, 0.055, 0.11, 0.138, 0.155, 0.165, 0.17],
];
/** The long tail on her right sweeps out this much further. */
const SWEEP = [0, 0, 0, 0, 0, 0.004, 0.036, 0.052, 0.04], SWEPT = 4;
/** Below this height it no longer follows her body. */
const WIDEST = 0.93;

/** A value between points in a list, in order of the first number. */
function between(list: readonly Point[], x: number): number {
  const i = Math.max(1, list.findIndex(([to]) => to >= x)), [a, from] = list[i - 1]!, [b, to] = list[i]!;
  return lerp(from, to, smoothstep(x, a, b));
}
const fromFront = (angle: number) => Math.abs(THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI);
const lengthAt = (angle: number) => between(LENGTH, fromFront(angle));
const EVERY = STANDS.map((_, i) => i);
/** How far it stands out at a place on the pattern. */
function standing(angle: number, y: number): number {
  const right = THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) > Math.PI, at = (fromFront(angle) / Math.PI) * (STANDS.length - 1);
  const column = STANDS.map((list, i) => through(HEIGHTS, list, y) + (right && i === SWEPT ? through(HEIGHTS, SWEEP, y) : 0));
  return Math.max(0, through(EVERY, column, clamp(at, 0, EVERY.length - 1)));
}
/** The tails on her left hang straighter than those on her right: towards their ends they lie this much further round to the middle of her back. */
const STRAIGHTER = 0.37;
function turned(angle: number, y: number): number {
  const a = Math.PI - fromFront(angle), left = THREE.MathUtils.euclideanModulo(angle, Math.PI * 2) > Math.PI;
  return left ? angle - STRAIGHTER * smoothstep(0.62 - y, 0, 0.42) * smoothstep(a, 0, 0.3) * smoothstep(1.85 - a, 0, 0.6) : angle;
}
/** Where a place on the pattern is when nothing moves. */
const atRest = (body: Body, angle: number, y: number, out: THREE.Vector3) => body.onTorso(turned(angle, y), Math.max(y, WIDEST), 0.0015 + standing(angle, y), out).setY(y);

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
      const angle = angleOf(column);
      atRest(body, angle, WAIST - (lengthAt(angle) * row) / (SHEET.rows - 1), out);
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
  /** The gold on it runs out to a point at its end. */
  ends?: boolean;
}
type Dye = 'blue' | 'ivory';
interface Panel {
  layer: number;
  dye: Dye;
  edges: Edge[];
  /** There is one on each side of her. */
  paired?: boolean;
  /** Its top edge sinks into the bodice, which it carries on from. */
  tucked?: boolean;
  /** Its top edge ends under other panels, and lies low enough not to come through them. */
  under?: boolean;
  /** Seams along the middle of it. */
  seams?: Point[][];
  /** Anything else painted on it. */
  paint?(art: Needlework, path: (points: readonly Point[], closed?: boolean) => Path2D, dyes: Dyes, dot: (point: Point) => [number, number]): void;
}

const GOLD = 0.0085, PIPING = 0.0055;
/** Traces lines on a view of the reference sheet. */
const tracing = (views: Views) => {
  const trace = (view: Views['front']) => (...points: Point[]) => points.map(([x, y]) => view(x, y));
  return { front: trace(views.front), side: trace(views.side), back: trace(views.back) };
};
type Tracing = ReturnType<typeof tracing>;

/** The ragged end of the blue on each back tail, where the ivory begins. */
const RAGGED: Point[] = [[983, 676], [986, 688], [997, 713], [990, 694], [1004, 702], [1018, 724], [1029, 742], [1025, 726], [1036, 739], [1045, 752]];

const panels = ({ front, side, back }: Tracing): Panel[] => [
  // Behind: the long tail that sweeps back from her right hip, blue on the inside of its curve and violet on the outside. These two also
  // line the ivory that lies on them, which would be seen from inside.
  { layer: 0, dye: 'blue', seams: [side([612, 480], [590, 600], [566, 700]), back([1062, 640], [1080, 690], [1092, 750])], edges: [
    { through: [[2.85, 0.95], [1, 0.95]] },
    { through: [[1, 0.8], ...front([163, 600])] },
    { through: [...side([645, 626], [625, 641], [600, 669], [576, 692]), [1.89, 0.435], [1.97, 0.37], [2.01, 0.303], [2.06, 0.238], [2.17, 0.171]], trim: 'gold', width: 0.0075, ends: true },
    { through: back([1096, 800], [1092, 772], [1072, 738], [1049, 709]), trim: 'deep', width: 0.005 },
    { through: [[2.62, 0.45], [2.8, 0.6], [2.85, 0.95]] },
  ], paint(art, path, dyes, dot) {
    // The violet keeps the folds that are painted under it.
    const c = art.colour, [x, y] = dot([1.95, 0.27]), violet = c.createRadialGradient(x, y, 0, x, y, dot([1.95, 0.02])[1] - y), dye = [16, 8, 0].map((k) => (dyes.violet >> k) & 255).join(' ');
    for (const [at, share] of [[0, 1], [0.5, 0.9], [1, 0]] as const) violet.addColorStop(at, `rgb(${dye} / ${share})`);
    c.globalCompositeOperation = 'color';
    c.fillStyle = violet;
    c.fill(path([[1.1, 0.95], [2.9, 0.95], [2.9, 0.1], [1.1, 0.1]], true));
    c.globalCompositeOperation = 'source-over';
  } },
  // Her left has a shorter one, all blue.
  { layer: 0, dye: 'blue', seams: [[[-1.5, 0.8], [-1.62, 0.65], [-1.8, 0.5]], back([850, 620], [848, 680], [858, 730])], edges: [
    { through: [[-2.85, 0.95], [-1, 0.95]] },
    { through: [[-0.95, 0.85], ...front([303, 560])] },
    { through: front([307, 580], [324, 607], [345, 637], [363, 668]), trim: 'deep', width: 0.007 },
    { through: [[-1.78, 0.478], [-1.95, 0.45], ...back([840, 726], [878, 768])], trim: 'deep', width: 0.005 },
    { through: [...back([900, 712]), [-2.7, 0.46], [-2.8, 0.6], [-2.85, 0.95]] },
  ] },
  // Ivory on both sides of the middle, under the blue.
  { layer: 1, dye: 'ivory', paired: true, seams: [back([1000, 490], [1022, 560], [1034, 650]), back([992, 500], [1008, 580], [1024, 660])], edges: [
    { through: [[2.05, 0.97], [2.75, 0.97]] },
    { through: [[2.78, 0.75], [2.7, 0.53], ...back([1036, 742])] },
    { through: back([1044, 747]) },
    { through: back([1049, 712], [1050, 670], [1049, 630], [1042, 575], [1032, 540]), trim: 'silver', width: 0.007 },
    { through: [[2.05, 0.97]] },
  ] },
  // A blue panel over her right thigh, and a shorter one over her left, which is hardly seen.
  { layer: 2, dye: 'blue', under: true, seams: [front([200, 470], [196, 510], [190, 556])], edges: [
    { through: [[1, 1.02], [0.1, 1.02]] },
    { through: front([232, 510]) },
    { through: front([222, 530], [205, 546], [187, 567], [171, 584]), trim: 'deep', width: 0.0095 },
    { through: [[1.02, 0.74], [1, 1.02]] },
  ] },
  { layer: 2, dye: 'blue', under: true, edges: [
    { through: [[-0.1, 1.02], [-1, 1.02]] },
    { through: [[-0.95, 0.8]] },
    { through: front([300, 524], [285, 512], [262, 506]), trim: 'deep', width: 0.006 },
    { through: [[-0.1, 1.02]] },
  ] },
  // The middle of her back carries on from the bodice and parts into two tails with ivory ends.
  { layer: 2, dye: 'blue', paired: true, tucked: true, seams: [[[Math.PI - 0.002, 1.03], [Math.PI - 0.002, 0.9], [Math.PI - 0.002, 0.77]], back([966, 470], [976, 560], [1000, 650])], edges: [
    { through: [...back([969, 418]), [Math.PI, 1.054]] },
    { through: [[Math.PI, 0.757]] },
    { through: back([955, 580], [963, 612], [972, 648], [983, 680], [996, 711], [1011, 740], [1029, 770], [1055, 803]), trim: 'gold' },
    { through: back([1051, 775], [1044, 745], [1035, 710], [1023, 665], [1010, 615], [998, 555]), trim: 'gold', ends: true },
    { through: back([993, 530], [985, 483], [979, 450], [969, 418]), trim: 'silver' },
  ], paint(art, path, dyes) {
    const c = art.colour;
    c.fillStyle = css(HERO.ivory);
    c.fill(path([...back(...RAGGED), [1.9, 0.33], [1.9, 0.12], [2.9, 0.12], [2.95, 0.5]], true));
    // One blue drop on it.
    c.fillStyle = css(dyes.blue);
    c.fill(path(back([1031, 755], [1036, 758], [1041, 770], [1035, 768]), true));
  } },
  // Beside her legs, ivory. In front it carries on from the bodice, and its lower corner is a different one on each side.
  { layer: 3, dye: 'ivory', tucked: true, seams: [front([200, 452], [186, 500], [168, 545]), side([638, 480], [625, 560], [600, 612]), side([628, 480], [604, 560], [566, 640])], edges: [
    { through: [...front([212, 421], [200, 418]), ...side([640, 456], [612, 503], [585, 545])] },
    { through: side([556, 585], [555, 620], [547, 682]), trim: 'silver', width: 0.004 },
    { through: side([561, 663], [580, 643], [605, 622], [628, 604], [645, 588]), trim: 'silver', width: 0.004 },
    { through: front([155, 566], [174, 545]) },
    { through: front([181, 517], [190, 487], [199, 462], [206, 446]), trim: 'silver' },
    { through: front([212, 421]) },
  ] },
  { layer: 3, dye: 'ivory', tucked: true, seams: [front([290, 452], [303, 500], [325, 548])], edges: [
    { through: [...front([274, 418], [287, 416]), ...side([640, 456], [612, 503], [585, 545]).map(([a, y]): Point => [-a, y])] },
    { through: side([556, 585], [550, 640]).map(([a, y]): Point => [-a, y]), trim: 'silver', width: 0.004 },
    { through: front([359, 630], [352, 605], [340, 582], [328, 559], [317, 547], [305, 535]), trim: 'gold', width: 0.006 },
    { through: front([302.5, 526]) },
    { through: front([302.5, 566]) },
    { through: front([297, 528], [290, 494], [283, 462], [277, 438], [274, 418]), trim: 'silver' },
  ] },
  // A blue shield over each hip, framed in gold all round.
  { layer: 4, dye: 'blue', paired: true, seams: [side([650, 400], [628, 418], [606, 430]), side([636, 440], [610, 490], [578, 570]), side([600, 430], [580, 500], [566, 580])], edges: [
    { through: [...front([204, 420], [199, 409], [193.5, 397.5]), ...side([628, 388], [613, 390], [604, 396]), ...back([995, 397], [989, 410], [983, 428], [978, 443])], trim: 'gold', width: 0.0098 },
    { through: back([992, 469], [1005, 497], [1018, 523], [1033, 555], [1047, 585], [1058, 612]), trim: 'gold', width: 0.0098 },
    { through: [...side([575, 591], [590, 567], [602, 547], [622, 515], [640, 488]), ...front([178, 455], [187, 442], [196, 431], [204, 420])], trim: 'gold', width: 0.0098 },
  ], paint(art, path, dyes) {
    // Darker in the middle, with a brighter strip along the gold.
    const dark = path(curve([...front([193, 414], [176, 446]), ...side([632, 485], [600, 530], [566, 588]), ...back([1034, 580], [1006, 515], [986, 455], [992, 418]), ...side([610, 402], [636, 400])], 0.02), true);
    art.colour.globalAlpha = 0.4;
    art.colour.fillStyle = css(dyes.navy);
    art.colour.fill(dark);
    art.colour.globalAlpha = 1;
    art.seam(dark, 0.6);
  } },
  // In front, blue over an ivory point. Both carry on from the bodice.
  { layer: 5, dye: 'ivory', tucked: true, seams: [front([212, 452], [222, 500], [236, 556])], edges: [
    { through: front([213, 424], [224, 441], [272, 441], [281, 441]) },
    { through: front([282, 446], [285, 474], [283, 496], [276, 515]), trim: 'silver', width: 0.004 },
    { through: front([255, 543], [233, 568]), trim: 'gold', width: 0.0098 },
    { through: front([220, 515], [212, 478], [206, 447], [213, 424]), trim: 'silver' },
  ] },
  { layer: 6, dye: 'blue', tucked: true, seams: [front([243.5, 414], [248, 460], [257, 500]), front([224, 425], [231, 462], [240, 492]), front([266, 420], [264, 462], [268, 500])], edges: [
    { through: front([213.5, 410], [273.5, 410]) },
    { through: front([276, 430], [281, 460], [278, 490], [274, 517]) },
    { through: front([255, 539]) },
    { through: front([254, 512], [247, 494]) },
    { through: front([238, 513]) },
    { through: front([231, 497], [225, 480], [222, 455], [218, 436], [213.5, 410]) },
  ] },
];

/** Gold laid on top: clasps, thorns along the trims, and small links. */
interface Ornament extends Omit<Ribbon, 'height'> {
  layer: number;
  points: Point[];
  height?: number;
  paired?: boolean;
}
const leaf = (layer: number, points: Point[], width: number, more: Partial<Ornament> = {}): Ornament => ({ layer, points, width, shape: [0, 1, 0.62, 0], ...more });
const ornaments = ({ front, side, back }: Tracing): Ornament[] => [
  // The clasp at the front of each hip, folded over the end of the trim, and thorns growing up from the trims behind it.
  { layer: 5, points: front([203, 420.5], [196, 429.5], [192, 420], [196, 410.5]), width: 0.0092, closed: true, height: 0.006, paired: true },
  leaf(5, front([190, 424], [189.5, 409]), 0.009, { paired: true }),
  leaf(4, front([169, 471], [174.5, 440]), 0.013, { paired: true }),
  leaf(4, side([626, 510], [629, 479]), 0.012, { paired: true }),
  leaf(4, side([589, 566], [595, 535]), 0.011, { paired: true }),
  leaf(4, side([563, 562], [574, 534]), 0.009, { paired: true }),
  leaf(4, back([992, 470], [988, 444]), 0.011, { paired: true }),
  leaf(4, back([1019, 528], [1014, 497]), 0.012, { paired: true }),
  // Where the trims meet at her back.
  leaf(5, back([976, 458], [979, 438]), 0.012, { paired: true }),
  // The open triangle at the lower corner of the ivory on her right, and a golden tip on her left.
  { layer: 4, points: front([171, 550], [156, 566], [161, 595]), width: 0.0115, closed: true, height: 0.006 },
  leaf(4, front([155, 574], [153, 556]), 0.011),
  leaf(4, front([296.5, 516], [299.5, 540], [302, 567]), 0.0092, { shape: [0.3, 1, 1.1, 0.7, 0.3] }),
  leaf(4, front([303, 531], [306.5, 512]), 0.007),
  // One on the band below it.
  leaf(1, side([564, 677], [571, 655], [584, 637]), 0.013),
  // A spearhead on her right thigh.
  leaf(3, front([198.5, 544], [206, 502]), 0.026, { height: 0.006, shape: [0, 0.7, 1, 0] }),
  // In front, a slim blade on a stem that runs down to the hem.
  leaf(7, front([243.5, 492], [242.5, 469]), 0.0125, { shape: [0.5, 1, 0] }),
  leaf(7, front([243, 490], [249, 482]), 0.005),
  { layer: 7, points: front([243.5, 488], [248, 503], [253, 518], [252.5, 545]), width: 0.008, height: 0.0038, shape: [0.8, 0.8, 1, 1.2] },
  leaf(7, front([224, 461], [220.5, 448]), 0.011),
  // The ragged line on the back tails.
  { layer: 3, points: back([1016.5, 713], [1029, 729], [1041, 738]), width: 0.0058, height: 0.003, shape: [0, 1, 1], paired: true },
];

/** How far from the sheet each layer lies. They come closer together towards the waist. */
const raised = (layer: number, y: number) => 0.0006 + layer * (0.0004 + 0.0007 * smoothstep(1.01 - y, 0, 0.04) + 0.013 * Math.max(0, 0.99 - y));
/** The layer as the graphics card is told it. At the waist they are sewn on, and don't cross. */
const layered = (layer: number, y: number) => layer * (1 - smoothstep(y, 0.94, 1));
/** How far the top of a panel that carries on from the bodice sinks into it. */
const tucked = (y: number) => -0.011 * smoothstep(y, 1.02, 1.06);
/** How far the top of a panel that ends under others sinks away from them. */
const under = (y: number) => -0.004 * smoothstep(y, 0.88, 0.95);

/** All of a panel's outline, and the lines that its trims follow. */
function outline(panel: Panel, span: (x: number, y: number) => number) {
  const all: Point[] = [], runs: { trim: Trim; width: number; line: Point[]; ends?: boolean }[] = [];
  let last = panel.edges.at(-1)!.through.at(-1)!;
  panel.edges.forEach(({ through, trim, width = trim === 'gold' ? GOLD : PIPING, ends }, i) => {
    // The first edge gives its own start.
    const line = curve(i ? [last, ...through] : through, 0.018, span), before = runs.at(-1);
    all.push(...line.slice(1));
    last = through.at(-1)!;
    if (!trim) return;
    if (before?.trim === trim && before.width === width && before.line.at(-1) === line[0]) before.line.push(...line.slice(1)), before.ends = ends;
    else runs.push({ trim, width, line, ends });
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
/** The picture is filled in columns this wide. */
const STEP = 8;

/** Fits the panels into the picture, as large as they can be: the tallest first, and each where it can go up furthest. */
function pack(boxes: { left: number; right: number; bottom: number; top: number; round: number }[]): Place[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b]!.top - boxes[b]!.bottom - boxes[a]!.top + boxes[a]!.bottom);
  for (let down = 2000; ; down *= 0.985) {
    const places: Place[] = [], filled = new Array<number>(SIZE[0] / STEP).fill(0);
    const fits = order.every((i) => {
      const { left, right, bottom, top, round } = boxes[i]!, across = round * down, wide = (right - left) * across, tall = (top - bottom) * down, cells = Math.ceil((wide + MARGIN * 2) / STEP);
      let x = 0, y = Infinity;
      for (let at = 0; at + cells <= filled.length; at++) {
        const level = Math.max(...filled.slice(at, at + cells));
        if (level < y) x = at, y = level;
      }
      filled.fill(y + tall + MARGIN, x, x + cells);
      places[i] = { x: x * STEP + MARGIN, y: y + MARGIN, left, top, wide, tall, across, down };
      return y + tall + MARGIN * 2 <= SIZE[1];
    });
    if (fits) return places;
  }
}

function paint(sewn: Sewn, dyes: Dyes): Needlework {
  const art = new Needlework(...SIZE), { colour: c, height: h } = art, random = scatter(77);
  sewn.panels.forEach(({ panel, line, runs, box }, n) => {
    const { x, y, left, top, wide, tall, across, down } = sewn.places[n]!, { layer, dye, seams = [] } = panel, pale = dye === 'ivory';
    const dot = ([a, up]: Point): [number, number] => [x + (a - left) * across, y + (top - up) * down];
    const path = (points: readonly Point[], closed = false) => {
      const made = new Path2D();
      points.forEach((point) => made.lineTo(...dot(point)));
      if (closed) made.closePath();
      return made;
    };
    for (const each of [c, h]) each.save(), each.beginPath(), each.rect(x - MARGIN / 2, y - MARGIN / 2, wide + MARGIN, tall + MARGIN), each.clip();
    c.fillStyle = css(pale ? HERO.ivory : deep(dyes));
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
      c.fillRect(x + at, y, 3, tall);
    }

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
    for (const run of runs) art.seam(path(inset(run.line, (run.width + (run.trim === 'gold' ? 0.006 : 0.009)) * inwards(line), sewn.span)), pale ? 0.26 : 0.5);
    for (const seam of seams) art.seam(path(curve(seam, 0.012, sewn.span)), pale ? 0.3 : 0.55, 1.5, [dot(seam[0]!), dot(seam.at(-1)!)]);
    for (const { trim, width, line: along, ends } of runs) {
      if (trim !== 'gold') art.piping(path(along), css(trim === 'silver' ? SILVER : lighter), width * 2 * down);
      else {
        // Dark along the gold, which stands up from the cloth.
        c.strokeStyle = `rgb(${pale ? '70 48 40 / 0.2' : '2 2 20 / 0.35'})`;
        for (const more of [1.5, 2, 2.6]) c.lineWidth = width * down * more, c.stroke(path(ends ? along.slice(0, -along.length / ENDS.length) : along));
      }
    }
    panel.paint?.(art, path, dyes, dot);
    for (const each of [c, h]) each.restore();
  });
  return art;
}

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
/** Her lap, above a height and so far round from the front. */
const LAP = { above: 0.779, round: 1.201 };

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

  const traced = tracing(sheetOn((angle, y, out) => atRest(body, angle, y, out), 1.95));
  const cutOut = panels(traced).map((panel) => {
    const { all: line, runs } = outline(panel, span), xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
    const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys);
    return { panel, line, runs, box: { left, right, bottom, top, round: span((left + right) / 2, lerp(bottom, top, 0.4)) } };
  });
  /**
   * Leaves out what always stays under an outer layer on her lap, where her thighs fold it, so that it can't come through there.
   * Near the edge of what covers it, it can be seen from aside. Elsewhere the inside of the skirt can be seen.
   */
  const seen = ({ points, triangles }: ReturnType<typeof cut>, layer: number): ReturnType<typeof cut> => {
    const over = cutOut.filter(({ panel }) => panel.layer > layer).flatMap(({ panel, line, box }) => {
      const covers = (outline: readonly Point[], left: number, right: number) => points.map(([a, y]) => y > LAP.above && Math.abs(a) < LAP.round && a > left && a < right && y > box.bottom && y < box.top && within(outline, [a, y], span(a, y)) > 0.014 + 2.5 * (raised(panel.layer, y) - raised(layer, y)));
      return panel.paired ? [covers(line, box.left, box.right), covers(mirror(line), -box.right, -box.left)] : [covers(line, box.left, box.right)];
    });
    const left: number[] = [], number = new Map<number, number>();
    for (let i = 0; i < triangles.length; i += 3) {
      const corners = triangles.slice(i, i + 3);
      if (over.some((covered) => corners.every((n) => covered[n]))) continue;
      for (const n of corners) {
        if (!number.has(n)) number.set(n, number.size);
        left.push(number.get(n)!);
      }
    }
    return { points: [...number.keys()].map((n) => points[n]!), triangles: left };
  };
  const smooth: [point: number, share: number, out: THREE.Vector3][] = [];
  const places = pack(cutOut.map(({ box }) => box)), cloth = new Pattern(), gold = new Pattern();

  const trim = (points: readonly Point[], look: Ribbon, layer: number) => {
    for (const { left, right } of ribbon(points, look, span)) {
      left.forEach((_, i) => {
        let last = 0;
        for (const [a, y, lift] of [left[i]!, right[i]!]) last = gold.add(lay([a, y, raised(layer, y) + lift]), holds(a, y), 0, 0, layered(layer, y));
        if (i) gold.join(last - 3, last - 2, last - 1, last - 1, last - 2, last);
      });
    }
  };
  cutOut.forEach(({ panel, line, runs }, n) => {
    const { x, y: down0, left, top, across, down } = places[n]!;
    for (const side of panel.paired ? [1, -1] : [1]) {
      const flip = (points: readonly Point[]) => (side > 0 ? points : mirror(points));
      const { points, triangles } = seen(cut([...flip(line)], CELL), panel.layer);
      const ids = points.map(([a, y]) => cloth.add(lay([a, y, raised(panel.layer, y) + (panel.tucked ? tucked(y) : panel.under ? under(y) : 0)]), holds(a, y), (x + (a * side - left) * across) / SIZE[0], 1 - (down0 + (top - y) * down) / SIZE[1], layered(panel.layer, y)));
      cloth.join(...triangles.map((i) => ids[i]!));
      // Where it leaves the bodice it is lit like the bodice, so that the two read as one piece of cloth.
      if (panel.tucked) points.forEach(([a, y], i) => smooth.push([ids[i]!, smoothstep(y, 0.93, 1.04), body.near('bodice', body.onTorso(a, y, 0, skin)).out]));
      // Most of the trim lies on the cloth, and a little of it sticks out over the edge.
      for (const run of runs) if (run.trim === 'gold') trim(flip(run.line), { width: run.width, height: 0.0036, aside: -0.3 * side * inwards(line), shape: run.ends ? ENDS : undefined }, panel.layer);
    }
  });
  for (const { layer, points, paired, height = 0.0055, ...look } of ornaments(traced)) {
    for (const side of paired ? [1, -1] : [1]) trim(look.closed ? points.map(([a, y]) => [a * side, y] as Point) : curve(points.map(([a, y]) => [a * side, y] as Point), 0.012, span), { ...look, height }, layer);
  }
  const sewn = cloth.geometry(), normal = sewn.getAttribute('normal');
  for (const [i, share, out] of smooth) point.fromBufferAttribute(normal, i).lerp(out, share).normalize(), normal.setXYZ(i, point.x, point.y, point.z);
  return { span, panels: cutOut, places, cloth: sewn, gold: gold.geometry() };
}
/** The width along a trim that runs out to a point at its end. */
const ENDS = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0];
/** 1 for an outline that has its inside to the right of where it is heading, and -1 for one that has it to the left. */
const inwards = (line: readonly Point[]) => -Math.sign(line.reduce((sum, [x, y], i) => sum + x * line[(i + 1) % line.length]![1] - line[(i + 1) % line.length]![0] * y, 0));

/** Draws the bodice in a little where the skirt covers it, so that it doesn't come through as her hips turn. */
function tuckIn(body: Body): void {
  const geometry = body.geometry('bodice'), position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), out = new THREE.Vector3(), at = new THREE.Vector3();
  if (geometry.userData.tucked) return;
  geometry.userData.tucked = true;
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i);
    // At rest her wrists are as high as her hips, and the ends of her sleeves stay as they are.
    if (Math.abs(at.x) > 0.25) continue;
    // Under the top edge of the trim, which is higher at her sides than in front and behind.
    const round = Math.abs(Math.atan2(at.x, -at.z)), top = lerp(0.985, 1.085, smoothstep(round, 0.85, 1.25) * smoothstep(2.4 - round, 0, 0.4)), deep = 0.013 * smoothstep(top - at.y, 0, 0.045) * smoothstep(at.y, 0.872, 0.9);
    at.addScaledVector(out.fromBufferAttribute(normal, i), -deep);
    position.setXYZ(i, at.x, at.y, at.z);
  }
}

/** Makes her skirt. It hangs from `hips`, which moves with her pelvis. */
export function makeSkirt(body: Body, dyes: Dyes, metal: THREE.Material, hips: THREE.Group): Sheet {
  const sheet = new Sheet(sheetCut(body), HOLDERS.length);
  let picture = pictures.get(dyes.blue);
  if (!made || !picture) {
    const sewn = made ?? sew(body, sheet), art = paint(sewn as Sewn, dyes);
    pictures.set(dyes.blue, (picture = keep(art.picture())));
    made ??= { ...sewn, facing: keep(art.facing(3.2)) };
  }
  tuckIn(body);
  const cloth = surface(0xffffff, { map: picture, facing: made.facing, doubleSided: true, roughness: 0.5, rim: 0.35, inside: 0.85, outward: true, lies: 'over', weave: { repeat: [100, 50], strength: 0.17 } });
  hips.add(hang(made.cloth, cloth, sheet.threads), hang(made.gold, metal, sheet.threads));
  return sheet;
}

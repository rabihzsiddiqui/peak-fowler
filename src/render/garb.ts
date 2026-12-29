import * as THREE from 'three';
import type { Body } from './body';
import { curve, divide, inset, Needlework, type Point, type Ribbon } from './needlework';
import { css, HERO, keep, surface, type Dyes, type Look } from './palette';
import { scatter } from './scatter';

/*
 * The picture of her bodice and sleeves, and the lines that their gold follows.
 *
 * Places on the bodice are read straight off the reference sheet, in its own pixels at 2000 across, from the view of her front,
 * her right side or her back. On the picture they are an angle around her, from the front (0) towards her right, and a height in
 * metres. Places on a sleeve are the way round the arm in degrees, from its outside (0) towards the front, and how far down it
 * they are: 0 at the shoulder, 1 at the elbow and 2 at the wrist. All of it is given for her right, and her left mirrors it.
 */

const { clamp, lerp, degToRad } = THREE.MathUtils;

/** How many metres one of the sheet's pixels is, and where the ground and the middle of each view are on it. */
const PIXEL = 0.0021615, GROUND = 905, FRONT = 243.5, SIDE = 612, BACK = 949;
/** How far it is from shoulder to elbow and from elbow to wrist, near enough for the size of things on a sleeve, and how thick the arm is. */
export const REACH = 0.23, ARM = 0.046;

/** The piping on her dress. */
export const SILVER = 0xb4bad6;
/** The blue of her dress, a little deeper than what she is dyed in elsewhere. */
export const deep = (dyes: Dyes) => new THREE.Color(dyes.blue).lerp(new THREE.Color(dyes.navy), 0.42).getHex();

export type View = (x: number, y: number) => Point;
export interface Views {
  front: View;
  side: View;
  back: View;
}
/** Turns places on the sheet into places on a surface around her, which says where an angle and a height are on it. */
export function sheetOn(surface: (angle: number, y: number, out: THREE.Vector3) => THREE.Vector3, round = Math.PI / 2): Views {
  const at = new THREE.Vector3(), up = (y: number) => (GROUND - y) * PIXEL;
  /** The angle in a range at which how far aside it is, or how far back, reaches a value. */
  const find = (low: number, high: number, axis: 'x' | 'z', goal: number, y: number) => {
    const reach = (angle: number) => surface(angle, y, at)[axis], rising = reach(high) > reach(low);
    for (let i = 0; i < 16; i++) {
      const middle = (low + high) / 2;
      if (reach(middle) < goal === rising) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };
  return {
    front: (x, y) => {
      const goal = (FRONT - x) * PIXEL, side = Math.sign(goal) || 1, most = Math.abs(surface((side * Math.PI) / 2, up(y), at).x);
      // What comes out further than her side is a little way round it.
      return [side * (Math.abs(goal) > most ? Math.PI / 2 + (Math.abs(goal) - most) * 9 : Math.abs(find(0, (side * Math.PI) / 2, 'x', goal, up(y)))), up(y)];
    },
    side: (x, y) => [find(0, Math.PI, 'z', (SIDE - x) * PIXEL, up(y)), up(y)],
    back: (x, y) => [find(Math.sign(x - BACK || 1) * round, Math.sign(x - BACK || 1) * Math.PI, 'x', (x - BACK) * PIXEL, up(y)), up(y)],
  };
}
/** The same for her torso, always as places on her right. */
function sheetOf(body: Body): Views {
  const { front, side, back } = sheetOn((angle, y, out) => body.onTorso(angle, y, 0, out)), right = (view: View): View => (x, y) => {
    const [angle, up] = view(x, y);
    return [Math.abs(angle), up];
  };
  return { front: right(front), side, back: right(back) };
}
/** Takes the small bumps out of a line. Its ends stay where they are. */
const even = (points: readonly Point[], rounds = 5): Point[] => {
  let line = [...points];
  for (; rounds > 0; rounds--) line = line.map((at, i) => {
    const a = line[i - 1], b = line[i + 1];
    return a && b ? [(a[0] + 2 * at[0] + b[0]) / 4, (a[1] + 2 * at[1] + b[1]) / 4] : at;
  });
  return line;
};
const line = (view: View, points: readonly Point[]) => even(divide(points, 1.5).map(([x, y]) => view(x, y)));
const bend = (view: View, points: readonly Point[]) => even(curve(points, 1.5).map(([x, y]) => view(x, y)));

/** A raised golden line. Its widths are in metres. */
export interface Trimming extends Ribbon {
  on: 'bodice' | 'sleeve';
  points: Point[];
}
/** The corners of the emblem on each upper arm. */
const EMBLEM: Point[] = [[-14, 0.105], [78, 0.325], [-12, 0.592], [-90, 0.32]];
/** The gold on her bodice and sleeves, but for what surrounds her gem. */
export function trimmings(body: Body): Trimming[] {
  const { front, back } = sheetOf(body), leaf = { shape: [0, 1, 0.62, 0], height: 0.0026 };
  return [
    // Down both sides of the opening at her throat, from under the collar's dark edge.
    { on: 'bodice', points: bend(front, [[226.5, 208.6], [231.7, 211.8], [235, 216.4], [238.3, 222.3], [240.9, 228.8], [242.7, 235.4]]), width: 0.0076, height: 0.0026, shape: [0.12, 0.45, 1, 0.8, 0.62, 0.5] },
    // Slivers on the blue of her front, and blades down the small of her back.
    { on: 'bodice', points: bend(front, [[219, 402], [221.4, 411], [222.2, 421]]), width: 0.0056, ...leaf },
    { on: 'bodice', points: bend(back, [[916.5, 349], [923.5, 361], [928, 375], [930.6, 390], [932, 406]]), width: 0.0078, height: 0.003, shape: [0.12, 0.45, 1, 0.75, 0.4, 0] },
    { on: 'bodice', points: bend(back, [[932, 411], [929.4, 422], [924, 437]]), width: 0.0052, ...leaf },
    // The emblem on each upper arm: a frame with a step inside it, and a smaller diamond with a stem.
    { on: 'sleeve', points: EMBLEM, width: 0.0086, height: 0.0044, closed: true },
    { on: 'sleeve', points: [[-13, 0.166], [60, 0.327], [-12, 0.536], [-76, 0.32]], width: 0.0036, height: 0.0026, closed: true },
    { on: 'sleeve', points: [[-14, 0.256], [20, 0.335], [-13, 0.415], [-47, 0.33]], width: 0.0062, height: 0.0036, closed: true },
    { on: 'sleeve', points: [[-13, 0.42], [-13, 0.512]], width: 0.0052, height: 0.0032, shape: [1, 0.8] },
    { on: 'sleeve', points: [[42, 0.35], [-4, 0.46]], width: 0.0042, height: 0.0028, shape: [1, 1, 0.5] },
  ];
}

const W = 2048, H = 1024;
/** Dots to a millimetre, near enough everywhere on the picture. */
const MM = 2;

/** A place on her bodice in the picture, from 0 to 1 across and up. */
export function onBodice(body: Body, angle: number, y: number): Point {
  const { bodice, low, high } = body.size.picture;
  return [(angle / (Math.PI * 2) + 0.5) * bodice, clamp((y - low) / (high - low), 0, 1)];
}
/** The same for a sleeve. */
export function onSleeve(body: Body, angle: number, down: number): Point {
  const { bodice, sleeve: { from, to, margin } } = body.size.picture;
  return [bodice + (1 - bodice) * lerp(margin, 1 - margin, angle / (Math.PI * 2) + 0.5), 1 - (down - from) / (to - from)];
}

/** How far down the sleeve its hem is, by the way round. It comes to a point on the back of her hand. The same line is in tools/sew-sleeves.mjs. */
export const cuffAt = (angle: number) => 2.05 + 0.15 * Math.max(0, 1 - Math.abs(angle) / 1.25) - 0.03 * THREE.MathUtils.smoothstep(Math.abs(angle), 1.2, Math.PI);

type Place = (point: Point) => Point;
/** What the painting of both parts needs: shapes on the picture, and soft shade. */
class Brush {
  readonly c: CanvasRenderingContext2D;

  constructor(readonly art: Needlework, private place: Place) {
    this.c = art.colour;
  }

  path(points: readonly Point[], closed = false): Path2D {
    const path = new Path2D();
    for (const point of points) path.lineTo(...this.place(point));
    if (closed) path.closePath();
    return path;
  }

  fill(points: readonly Point[] | Path2D, color: string): Path2D {
    const path = points instanceof Path2D ? points : this.path(points, true);
    this.c.fillStyle = color;
    this.c.fill(path);
    return path;
  }

  /** Soft shade inside a shape, spreading out from another one. */
  shade(within: Path2D | undefined, from: Path2D, color: string, blur: number, width = 0): void {
    const { c } = this;
    c.save();
    if (within) c.clip(within);
    // Only the shadow is wanted, so what casts it is drawn far off to the side.
    c.shadowColor = color, c.shadowBlur = blur, c.shadowOffsetX = W * 2;
    c.translate(-W * 2, 0);
    c.fillStyle = c.strokeStyle = '#000';
    if (width) c.lineWidth = width, c.stroke(from);
    else c.fill(from);
    c.restore();
  }

  /** Fills a shape with a colour that fades from one place to another. */
  wash(within: Path2D, from: Point, to: Point, color: number): void {
    const { c } = this, tone = c.createLinearGradient(...this.place(from), ...this.place(to)), rgb = [1, 3, 5].map((i) => parseInt(css(color).slice(i, i + 2), 16)).join(' ');
    tone.addColorStop(0, `rgb(${rgb} / 1)`), tone.addColorStop(1, `rgb(${rgb} / 0)`);
    c.fillStyle = tone, c.fill(within);
  }

  /** A seam that fades out at both ends. */
  fading(points: readonly Point[], strength: number, width?: number): void {
    this.art.seam(this.path(points), strength, width, [this.place(points[0]!), this.place(points.at(-1)!)]);
  }

  /** Dark along gold, which stands up from the cloth. */
  under(points: readonly Point[], width: number, closed?: boolean): void {
    const path = this.path(points, closed);
    this.c.strokeStyle = 'rgb(2 2 22 / 0.4)';
    for (const more of [1.35, 1.7, 2.2]) this.c.lineWidth = width * 1000 * MM * more, this.c.stroke(path);
  }

  /** Paints only inside a box of the picture. */
  within(x: number, width: number, paint: () => void): void {
    for (const each of [this.c, this.art.height]) each.save(), each.beginPath(), each.rect(x, 0, width, H), each.clip();
    paint();
    for (const each of [this.c, this.art.height]) each.restore();
  }
}

/** The threads of blue cloth: long faint streaks and soft creases. `place` gives a random place and the way it runs. */
function threads({ c }: Brush, count: number, random: () => number, streak: () => Path2D): void {
  for (let i = 0; i < count; i++) {
    c.strokeStyle = random() < 0.5 ? `rgb(4 4 40 / ${0.03 + random() * 0.08})` : `rgb(70 90 235 / ${0.04 + random() * 0.09})`;
    c.lineWidth = 1 + random() * 6;
    c.stroke(streak());
  }
}

const IVORY = css(HERO.ivory), EDGE = css(SILVER), GOLD = css(HERO.gold);
/** The shade that falls on ivory. */
const dusk = (strength: number) => `rgb(58 42 78 / ${strength})`;

/** The bodice, unrolled with its front in the middle. `frame` is the gold around her gem, as angles and heights. */
function paintBodice(art: Needlework, body: Body, dyes: Dyes, frame: Trimming[]): void {
  const { front, side, back } = sheetOf(body), { collar } = body.size;
  const brush = new Brush(art, ([a, y]) => { const [u, v] = onBodice(body, a, y); return [u * W, (1 - (v === 0 ? (y - body.size.picture.low) * 1.8 : v)) * H]; }), random = scatter(31);
  const mirror = (points: readonly Point[]): Point[] => points.map(([a, y]) => [-a, y]);
  /** Paints something on her right and then on her left. */
  const both = (draw: (path: (points: readonly Point[], closed?: boolean) => Path2D, flip: (points: readonly Point[]) => readonly Point[]) => void) => {
    for (const flip of [(points: readonly Point[]) => points, mirror]) draw((points, closed) => brush.path(flip(points), closed), flip);
  };
  const { c } = brush, navy = css(dyes.navy);

  brush.fill([[-4, 0.9], [4, 0.9], [4, 1.6], [-4, 1.6]], css(deep(dyes)));
  threads(brush, 420, random, () => {
    const at = (random() * 2 - 1) * Math.PI, y = 0.98 + random() * 0.46, long = 0.05 + random() * 0.14, lean = (random() - 0.5) * 0.12;
    return brush.path(curve([[at, y], [at + lean, y - long / 2], [at + lean * 0.6, y - long]], 0.02));
  });
  // Under the skirt it is as dark as the shade there.
  brush.fill([[-4, 0.9], [4, 0.9], [4, 1.0], [-4, 1.0]], navy);

  both((path, flip) => {
    // Her blue side is drawn into folds that run down to her waist, darker towards the back.
    const flank = path([...line(side, [[639.5, 294], [617, 346]]), ...bend(side, [[617, 346], [612, 362], [618, 372]]), ...bend(side, [[640, 358], [652, 367], [661, 383], [668, 405]]), ...bend(side, [[672, 392], [671, 362], [666, 335], [659, 318], [650, 306], [639.5, 294]])], true);
    brush.shade(flank, path(line(side, [[626, 330], [616, 352], [640, 356]])), 'rgb(4 4 34 / 0.75)', 60, 40);
    for (const fold of [[[646, 303], [652, 326], [663, 352], [669, 385]], [[640, 312], [640, 326], [655, 345], [664, 372]], [[628, 326], [631, 340], [648, 352], [660, 372]], [[652, 312], [660, 332], [667, 356], [671, 388]]] as Point[][]) {
      brush.shade(flank, path(bend(side, fold)), 'rgb(4 4 34 / 0.5)', 16, 7);
      brush.shade(flank, path(bend(side, fold.map(([x, y]) => [x + 4, y - 2]))), 'rgb(84 104 235 / 0.22)', 14, 8);
    }
    // A pale leaf lies in the folds, edged with gold.
    const over = bend(side, [[628, 321], [641, 327], [651, 337], [659, 353]]), below = bend(side, [[628, 321], [638, 332], [648, 344], [659, 353]]);
    const leaf = brush.fill(path([...over, ...[...below].reverse()], true), '#9d8f9f');
    brush.shade(leaf, path(over), 'rgb(40 24 60 / 0.55)', 14, 6);
    art.piping(path(over), GOLD, 3.4);
    art.seam(path(below), 0.6);
    brush.fading(flip(bend(front, [[205.5, 341], [212, 356], [214.5, 378], [215.6, 394], [219, 403]])), 0.9, 2.4);
    brush.fading(flip(bend(front, [[201.5, 334], [206.5, 350], [209, 366], [209.5, 384]])), 0.7, 2);

    // The top of the cape goes on over her shoulder as a band of folded cloth, which turns from violet into blue on its way to the front.
    const seam = curve([[2.6, 1.452], [2.43, 1.4565], [2.1, 1.4596], [1.9, 1.4602], [1.72, 1.4572], [1.55, 1.4518], [1.42, 1.4455], [1.28, 1.439], [1.15, 1.4325], [1.06, 1.4235], [1.022, 1.4145]], 0.01);
    const collar = curve([[2.6, 1.478], [2.27, 1.4818], [1.93, 1.4795], [1.65, 1.472], [1.35, 1.4632], [1.17, 1.462], [1.03, 1.4486], [0.972, 1.4325]], 0.01);
    const mantle = path([...collar, ...[...seam].reverse()], true);
    brush.wash(mantle, flip([[2.05, 1.46]])[0]!, flip([[1.36, 1.46]])[0]!, new THREE.Color(dyes.violet).multiplyScalar(0.6).getHex());
    for (const [share, strong] of [[0.24, 0.55], [0.5, 0.7], [0.76, 0.6]] as const) {
      const fold = collar.map((_, i): Point => { const t = i / (collar.length - 1), low = seam[Math.round(t * (seam.length - 1))]!, high = collar[i]!; return [lerp(high[0], low[0], share), lerp(high[1], low[1], share)]; });
      brush.shade(mantle, path(fold), `rgb(4 4 34 / ${strong})`, 7, 3.5);
      brush.shade(mantle, path(fold.map(([x, y]) => [x, y + 0.0036])), 'rgb(104 110 235 / 0.4)', 6, 3);
    }
    brush.shade(undefined, path(seam), 'rgb(4 4 34 / 0.6)', 12, 5);
    art.seam(path(seam), 1, 2.6);

    // Ivory under the arm: a sliver in front of the shoulder, which widens down her side and runs out to a point on her back.
    const rise = curve([[1.02, 1.4155], [1.014, 1.405], [1.032, 1.3923], [1.08, 1.3821], [1.119, 1.3719], [1.166, 1.3619], [1.203, 1.352]], 0.004), point: Point = [1.411, 1.32];
    const fall = [point, ...bend(side, [[634, 308], [628, 321], [621, 336], [616, 347]]), ...bend(back, [[914.5, 350], [920, 356.5], [926.5, 363]])], inner = bend(back, [[926.5, 363], [920.5, 351], [912.5, 333], [905.5, 316], [902, 300]]);
    const shoulder = curve([[1.95, 1.317], [1.7, 1.309], [1.48, 1.314], [1.37, 1.326], [1.315, 1.3407], [1.285, 1.3524], [1.241, 1.3632], [1.195, 1.3733], [1.153, 1.3832], [1.109, 1.3934], [1.07, 1.4001], [1.04, 1.4072], [1.02, 1.4155]], 0.004);
    const piece = brush.fill(path([...rise, point, ...fall, ...inner, ...shoulder], true), IVORY);
    brush.shade(piece, path(fall), dusk(0.45), 50, 30);
    brush.shade(piece, path(shoulder), dusk(0.5), 44, 26);
    brush.fading(flip(line(side, [[606, 309], [628, 321]])), 0.5);
    art.seam(path(bend(side, [[631, 281], [634, 290], [637, 297]])), 0.45);
    art.piping(path(inner), GOLD, 5);
    art.hem(piece, path(shoulder.filter(([, y]) => y < 1.372)), EDGE, 9);
    art.hem(piece, path(fall), EDGE, 5);
    art.piping(path(seam.filter(([a]) => a < 1.12)), GOLD, 1.6);
    art.piping(path(rise), GOLD, 2.6);

    // The wide ivory band, from the collar over the chest to a point at her waist.
    // Her shoulder turns forwards beside her neck, so a line that looks straight from the front bends on the pattern there.
    const outer = curve([[1.18, 1.466], [1.12, 1.4601], [1.056, 1.4544], [1.002, 1.4486], [1.006, 1.4428], [1.004, 1.437], [0.974, 1.4313], [0.93, 1.4259], [0.913, 1.4206], [0.915, 1.4152], [0.921, 1.4099], [0.932, 1.4045], [0.968, 1.3939], [1.009, 1.386], [1.052, 1.3789], [1.089, 1.3705], [1.129, 1.3605], [1.184, 1.349], [1.262, 1.338], [1.345, 1.329], point], 0.004);
    const under = [...curve([point, [1.343, 1.3073], [1.235, 1.2944], [1.12, 1.281], [0.965, 1.2675]], 0.004), ...bend(front, [[204, 320.5], [212, 328.5], [218, 341], [224.5, 357], [231.5, 377], [240, 404], [243.5, 413.5]])];
    const kite = [...line(front, [[243.5, 242], [213, 268.5]]), ...bend(front, [[213, 268.5], [218, 285], [226, 309], [235, 338], [243.5, 366]])];
    const band = brush.fill(path([[0, outer[0]![1]], ...outer, ...under, ...[...kite].reverse()], true), IVORY);
    // It falls into shade under her chest and towards her sides.
    brush.shade(band, path(bend(front, [[193, 303], [204, 316], [214, 325], [222, 330]])), dusk(0.5), 60, 34);
    brush.shade(band, path([...outer.slice(-20), ...under.slice(0, 26)]), dusk(0.36), 60, 36);
    brush.shade(band, path(line(front, [[243.5, 408], [238, 394]])), dusk(0.3), 50, 24);
    brush.shade(band, path(bend(front, [[222, 240], [208, 262]])), dusk(0.24), 40, 20);
    // Panels sewn together over the chest.
    brush.fading(flip(bend(front, [[228.5, 232], [221, 247], [209, 261.5], [202, 275], [200.5, 287], [207, 303], [216, 320], [226, 348], [240.5, 393]])), 0.5, 1.6);
    brush.fading(flip(bend(front, [[212, 271], [204, 279], [198, 292]])), 0.35, 1.4);
    brush.fading(flip(bend(front, [[236.5, 240], [226, 253], [209, 268.5], [213, 283], [222, 310], [231, 339], [243.5, 377]])), 0.45, 1.6);
    brush.shade(undefined, path(kite), 'rgb(4 4 30 / 0.5)', 24, 10);
    brush.shade(undefined, path(under), 'rgb(4 4 30 / 0.5)', 28, 10);
    /** A line that ends in the middle of her front, and goes on along her other side, so that its point is whole. */
    const across = (half: readonly Point[]) => [...half, ...mirror([...half].reverse()).slice(1)];
    art.hem(band, path(across(kite), true), EDGE, 14);
    art.hem(band, path(across([...outer, ...under])), EDGE, 12.5);

    // The ivory yoke on her hip. Its lower edge lies under the skirt's gold.
    const lap = even(bend(front, [[204.5, 360], [207.6, 368], [208.6, 380], [211.5, 396], [212.6, 408], [213, 425], [212, 446]]), 12), waist = even([...bend(back, [[920, 446], [925, 427], [926, 410], [923.5, 392], [919, 376], [912, 363.5]]), ...bend(side, [[618, 357], [625, 354.6], [632, 354.4], [640, 356.4]])], 12);
    const yoke = brush.fill(path([...lap, [lap.at(-1)![0], 0.98], [waist[0]![0], 0.98], ...waist], true), IVORY);
    brush.shade(yoke, path(line(side, [[600, 402], [612, 390], [627, 385], [642, 386], [654, 395], [664, 412]])), 'rgb(48 34 60 / 0.55)', 40, 24);
    brush.shade(yoke, path(waist), dusk(0.25), 40, 14);
    brush.shade(yoke, path(lap), dusk(0.25), 40, 14);
    art.seam(path(inset(waist, 0.0085)), 0.4);
    art.seam(path(inset(lap, 0.0085)), 0.4);
    brush.fading(flip(line(side, [[632, 358], [630, 388]])), 0.5);
    art.hem(yoke, path(waist), EDGE, 8);
    art.hem(yoke, path(lap), EDGE, 7.5);
    // Beside it her back is darker, under the golden blades.
    brush.shade(undefined, path(bend(back, [[921, 362], [926, 378], [929, 398], [928, 420]])), 'rgb(4 4 34 / 0.6)', 26, 12);
  });

  // Its short legs under her skirt take their colour from the lowest edge of the picture.
  brush.fill([[-4, 0.9], [4, 0.9], [4, 0.995], [-4, 0.995]], navy);

  // Seams down the middle of her front and her back.
  brush.fading(line(front, [[243.5, 322], [243.5, 366]]), 0.9, 2);
  brush.fading(line(front, [[243.5, 413], [243.5, 446]]), 0.7, 2);
  for (const s of [-1, 1]) art.seam(brush.path([[s * Math.PI, 1.46], [s * Math.PI, 0.98]]), 0.8, 3);

  // The gold sits in the cloth, which is darker along its edges.
  for (const { points, width, closed } of frame) brush.under(points, width, closed);
  for (const { on, points, width } of trimmings(body)) if (on === 'bodice') both((_, flip) => brush.under(flip(points), width * 0.8));

  // The collar is ivory, with a dark band along its top that narrows down both sides of the opening at her throat.
  both((path, flip) => {
    const foot = [...bend(back, [[949, 226], [940, 225], [930, 221.5]]), ...bend(front, [[224.4, 224], [228, 232], [236, 240], [243.5, 243]])];
    const stand = path([...foot, ...[...collar].reverse(), [Math.PI, 1.56]], true);
    brush.fill(path([...foot, [0, 1.56], [Math.PI, 1.56]], true), IVORY);
    brush.shade(stand, path(foot.filter(([a]) => a > 1)), dusk(0.45), 26, 9);
    brush.shade(stand, path(collar), dusk(0.35), 40, 34);
    art.seam(path(foot.filter(([a]) => a > 1.1)), 0.7, 2);
    art.seam(path(inset(foot.filter(([a]) => a > 1.2), 0.007)), 0.35, 1.4);
    const edge = collar.filter(([a]) => a < 2.93), end = edge.findIndex(([, y]) => y < 1.4745), rim = edge.slice(0, end), last = rim.length - 1;
    const lower = rim.map((_, i): Point => inset(rim, -0.0125 * Math.min(1, (last - i) / 9 + 0.05))[i]!);
    c.globalAlpha = 1;
    brush.fill(path([...rim, [rim[last]![0], 1.56], [rim[0]![0], 1.56]], true), navy);
    const dark = brush.fill(path([...rim, ...[...lower].reverse()], true), '#0c1030');
    brush.shade(dark, path(rim), 'rgb(110 120 170 / 0.55)', 8, 4);
    art.seam(path(lower), 0.9, 2);
    // It is closed at the back with a strip of its own.
    art.seam(path([[2.93, 1.56], [2.95, 1.468]]), 0.7, 1.8);
    brush.under(flip(trimmings(body)[0]!.points), 0.0045);
  });
}

/** A sleeve, with the outside of the arm in the middle. */
function paintSleeve(art: Needlework, body: Body, dyes: Dyes): void {
  const brush = new Brush(art, ([angle, down]) => { const [u, v] = onSleeve(body, degToRad(angle), down); return [u * W, (1 - v) * H]; }), random = scatter(53), { c } = brush;
  const bow = (points: readonly Point[]) => curve(points, 0.02, () => 1 / 400);
  brush.fill([[-190, -0.3], [190, -0.3], [190, 2.4], [-190, 2.4]], css(deep(dyes)));
  threads(brush, 260, random, () => {
    const at = random() * 360 - 180, from = random() * 2.2 - 0.2, long = 0.1 + random() * 0.4;
    return brush.path([[at, from], [at + (random() - 0.5) * 14, from + long]]);
  });
  // Creases across the bend of the elbow, and drawn across the shoulder.
  for (let i = 0; i < 34; i++) {
    const elbow = i < 20, at = elbow ? 90 + (random() - 0.5) * 150 : random() * 320 - 160, down = elbow ? 1 + (random() - 0.5) * 0.4 : 0.02 + random() * 0.45, wide = 25 + random() * 50, lean = (random() - 0.5) * 0.14 + (elbow ? 0 : 0.1);
    const crease = brush.path(bow([[at - wide, down - lean], [at, down + (random() - 0.5) * 0.05], [at + wide, down + lean]]));
    brush.shade(undefined, crease, 'rgb(3 3 32 / 0.3)', 10, 5);
    art.height.save();
    art.height.strokeStyle = 'rgb(96 96 96 / 0.25)', art.height.lineWidth = 9, art.height.lineCap = 'round', art.height.stroke(crease);
    art.height.restore();
  }
  // Round the picture's edge the same thing is painted once more on the other side.
  const all = (draw: (path: (points: readonly Point[], closed?: boolean) => Path2D) => void) => {
    for (const turn of [0, -360, 360]) draw((points, closed) => brush.path(points.map(([a, s]) => [a + turn, s]), closed));
  };
  all((path) => {
    // The ivory that points down from under the emblem, all the way round the arm.
    const hem = bow([[180, 0.7], [150, 0.62], [118, 0.56], [93, 0.68], [62, 0.785], [36, 0.875], [4, 0.905], [-24, 0.88], [-55, 0.76], [-88, 0.63], [-116, 0.56], [-150, 0.62], [-180, 0.7]]);
    const top: Point[] = [[-180, 0.3], [-140, 0.33], [-104, 0.43], [-88, 0.36], [-60, 0.3], [0, 0.5], [60, 0.3], [78, 0.37], [98, 0.435], [134, 0.33], [180, 0.3]];
    const cuff = brush.fill(path([...hem, ...top], true), IVORY);
    brush.shade(cuff, path(hem), dusk(0.34), 44, 26);
    brush.shade(cuff, path([[84, 0.34], [-12, 0.61], [-96, 0.34]]), dusk(0.55), 26, 14);
    art.hem(cuff, path(top.slice(0, 4)), EDGE, 6);
    art.hem(cuff, path(top.slice(6)), EDGE, 6);
    art.hem(cuff, path(hem), EDGE, 7);
    // Two silver lines along the point, and a turned-back edge in front.
    for (const [drop, width] of [[0, 8], [0.055, 4.5]] as const) {
      const chevron = [[92, 0.415 + drop], [-12, 0.685 + drop], [-104, 0.43 + drop]] as Point[];
      art.piping(path(chevron), EDGE, width);
      art.seam(path(chevron.map(([a, s]) => [a, s + 0.016 + width * 0.0008])), 0.9, 2.4);
    }
    art.piping(path([[98, 0.43], [112, 0.57]]), EDGE, 6);

    // The long ivory leaf down the forearm.
    const ahead = bow([[14, 0.87], [17, 0.98], [36, 1.11], [57, 1.24], [72, 1.345]]), after = bow([[72, 1.345], [52, 1.475], [24, 1.625], [-4, 1.76], [-20, 1.85]]), behind = bow([[-20, 1.85], [-36, 1.74], [-51, 1.6], [-58, 1.45], [-67, 1.3], [-80, 1.15], [-77, 1.02], [-68, 0.74]]);
    const leaf = brush.fill(path([...ahead, ...after, ...behind], true), IVORY);
    brush.shade(leaf, path([...ahead, ...after]), dusk(0.36), 34, 18);
    brush.shade(leaf, path(behind), dusk(0.36), 34, 18);
    brush.shade(undefined, path([...ahead, ...after, ...behind]), 'rgb(4 4 30 / 0.45)', 18, 6);
    art.hem(leaf, path([...ahead, ...after, ...behind]), EDGE, 7.5);
    // The seam under the arm, and one that comes round from the back.
    art.seam(path([[150, 0.72], [146, 1.2], [150, 2.1]]), 0.5, 2);
    art.seam(path(bow([[-50, 1.1], [-92, 1.02], [-128, 0.92]])), 0.45, 2);
    // The hem: a silver edge that comes to a point on the back of her hand.
    const wrist: Point[] = [];
    for (let a = -180; a <= 180; a += 6) wrist.push([a, cuffAt(degToRad(a)) - 0.02]);
    brush.shade(undefined, path(wrist), 'rgb(4 4 30 / 0.55)', 20, 16);
    c.strokeStyle = EDGE, c.lineWidth = 22, c.stroke(path(wrist.map(([a, s]) => [a, s + 0.014])));
    art.seam(path(wrist.map(([a, s]) => [a, s - 0.011])), 0.9, 2.2);
  });
  for (const { on, points, width, closed } of trimmings(body)) if (on === 'sleeve') brush.under(points, width, closed);
}

/** The same for every Kestrel, and one picture for each set of dyes. */
const pictures = new Map<number, THREE.Texture>();
let seams: THREE.Texture | undefined;
/** The cloth of her sleeves, and where a place on her arm is on its picture: the way round it, and how far down. */
export interface Cloth {
  material: THREE.Material;
  place(angle: number, down: number): Point;
}
/** The cloth of her bodice and sleeves. */
export function garbCloth(body: Body, dyes: Dyes, frame: Trimming[], more: Look = {}): THREE.MeshStandardMaterial {
  let map = pictures.get(dyes.blue);
  if (!map) {
    const art = new Needlework(W, H), split = body.size.picture.bodice * W, brush = new Brush(art, (point) => point);
    brush.within(0, split, () => paintBodice(art, body, dyes, frame));
    brush.within(split, W - split, () => paintSleeve(art, body, dyes));
    pictures.set(dyes.blue, (map = keep(art.picture())));
    seams ??= keep(art.facing(8));
  }
  return surface(0xffffff, { map, facing: seams, roughness: 0.58, rim: 0.28, outward: true, weave: { repeat: [70, 32], strength: 0.11 }, ...more });
}

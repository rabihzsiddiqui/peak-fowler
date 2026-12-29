import * as THREE from 'three';
import { Needlework, type Point } from './needlework';
import { css, keep } from './palette';

/*
 * What Tusk and his boar wear, painted once for both and for every player: beaten gold, dark leather wraps, and leather dyed
 * in their colour. Each picture is made from its heights. They shade the colours, and a second picture says which way every
 * spot faces, so that rims, rivets and overlapping straps catch the light. tools/tusk-parts.mjs says where each piece of their
 * models lies on these pictures.
 */

export interface Painted {
  map: THREE.Texture;
  facing: THREE.Texture;
}

const { lerp } = THREE.MathUtils;
const TALL = 512, TURN = Math.PI * 2;
const grey = (level: number, share = 1) => `rgb(${level} ${level} ${level} / ${share})`;
/** The same numbers every time. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const shape = (points: readonly Point[], closed = true) => {
  const path = new Path2D();
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  if (closed) path.closePath();
  return path;
};

/** A picture that is worked in relief. */
class Relief extends Needlework {
  private stamps: Record<string, HTMLCanvasElement> = {};

  constructor(width: number, private random: () => number) {
    super(width, TALL);
  }

  /** Soft spots all over, as from a hammer or from wear. A height or a colour comes from `inks`, each about equally often. */
  spots(c: CanvasRenderingContext2D, inks: string[], count: number, [least, most]: Point, share: number): void {
    const { random, width } = this;
    c.globalAlpha = share;
    for (let i = 0; i < count; i++) {
      const w = lerp(least, most, random()), h = lerp(least, most, random()), x = random() * width, y = random() * TALL;
      // Those that run off one side come back on the other.
      for (const dx of x + w > width ? [0, -width] : [0]) c.drawImage(this.spot(inks[i % inks.length]!), x + dx, y, w, h);
    }
    c.globalAlpha = 1;
  }

  private spot(ink: string): HTMLCanvasElement {
    if (this.stamps[ink]) return this.stamps[ink];
    const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!, fade = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    canvas.width = canvas.height = 32;
    fade.addColorStop(0, ink), fade.addColorStop(1, ink.replace(/\)$/, ' / 0)'));
    c.fillStyle = fade, c.fillRect(0, 0, 32, 32);
    return (this.stamps[ink] = canvas);
  }

  /** A rounded ridge along a line, or with the first height above the second a groove. */
  ridge(path: Path2D, width: number, top: number, foot: number): void {
    const c = this.height;
    c.lineJoin = 'miter', c.lineCap = 'butt';
    for (const [share, up] of [[1, 0], [0.86, 0.45], [0.66, 0.75], [0.4, 1]] as const) {
      c.strokeStyle = grey(Math.round(lerp(foot, top, up))), c.lineWidth = width * share;
      c.stroke(path);
    }
  }

  /** A raised piece with a rounded edge, `edge` wide. */
  piece(path: Path2D, edge: number, top: number, foot: number): void {
    const c = this.height;
    c.save(), c.clip(path);
    c.fillStyle = grey(top), c.fill(path);
    for (let k = 4; k > 0; k--) c.strokeStyle = grey(Math.round(lerp(top, foot, (1 - k / 5) ** 2))), c.lineWidth = edge * 2 * (k / 4), c.stroke(path);
    c.restore();
  }

  /** The upper half of a ball. With `under` it only raises what is lower than itself. */
  dome(x: number, y: number, rx: number, ry: number, top: number, foot: number, turn = 0, under = true): void {
    const c = this.height, fade = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const r of [0, 0.35, 0.55, 0.72, 0.86, 0.95, 1]) fade.addColorStop(r, grey(Math.round(lerp(foot, top, Math.sqrt(1 - r * r)))));
    c.save();
    c.translate(x, y), c.rotate(turn), c.scale(rx, ry);
    c.globalCompositeOperation = under ? 'lighten' : 'source-over';
    c.fillStyle = fade, c.beginPath(), c.arc(0, 0, 1, 0, TURN), c.fill();
    c.restore();
  }

  /** Lets the heights shade the colours: hollows go dark, and ridges are worn bright. */
  shade(share = 1): void {
    const c = this.colour;
    c.globalCompositeOperation = 'overlay', c.globalAlpha = share;
    c.drawImage(this.height.canvas, 0, 0);
    c.globalCompositeOperation = 'source-over', c.globalAlpha = 1;
  }

  /** Takes the jagged edges off the heights. */
  soften(): void {
    const c = this.height;
    for (const [share, dx, dy] of [[0.5, 1, 0], [0.5, 0, 1], [0.33, -1, -1]] as const) c.globalAlpha = share, c.drawImage(c.canvas, dx, dy);
    c.globalAlpha = 1;
  }

  finish(depth: number): Painted {
    return { map: keep(this.picture()), facing: keep(this.facing(depth)) };
  }
}

// ---- Gold ----

/** A boar's face for the buckle, in dots from the middle of a disc that is 126 dots across to each side. */
function boarFace(art: Relief, x: number, y: number): void {
  const both = (draw: (side: number) => void) => [-1, 1].forEach(draw);
  const on = (side: number, points: readonly Point[]) => points.map(([a, b]): Point => [x + a * side, y + b]);
  // Ears, open to the front.
  both((side) => {
    art.piece(shape(on(side, [[34, -32], [46, -46], [73, -73], [70, -52], [58, -28], [46, -18]])), 5, 188, 120);
    art.piece(shape(on(side, [[47, -36], [68, -64], [63, -46], [54, -28]])), 4, 112, 150);
  });
  art.dome(x, y - 42, 53, 50, 205, 120);
  art.dome(x, y + 14, 62, 50, 198, 120);
  both((side) => art.dome(x + 34 * side, y + 24, 30, 30, 214, 140));
  // A crest of bristles.
  for (const [dx, up] of [[0, 28], [-9, 22], [9, 22], [-18, 15], [18, 15]] as const) art.piece(shape([[x + dx - 6, y - 66], [x + dx * 1.25, y - 76 - up * 0.55], [x + dx + 6, y - 66], [x + dx * 0.9, y - 44]]), 3, 222, 178);
  // Eyes under heavy brows.
  both((side) => {
    art.dome(x + 37 * side, y - 9, 14, 8, 96, 170, 0.25 * side, false);
    art.dome(x + 36 * side, y - 9, 7, 5.5, 210, 130, 0, false);
    art.ridge(shape(on(side, [[56, -26], [36, -21], [15, -8]]), false), 13, 246, 190);
  });
  // The snout: a broad bridge with wrinkles, and the disc with its nostrils.
  art.piece(shape([[x - 11, y - 14], [x + 11, y - 14], [x + 27, y + 34], [x - 27, y + 34]]), 9, 232, 200);
  for (const [at, wide] of [[6, 15], [15, 18], [24, 21]] as const) art.ridge(shape([[x - wide, y + at + 4], [x, y + at - 2], [x + wide, y + at + 4]], false), 4, 168, 215);
  both((side) => art.ridge(shape(on(side, [[7, -30], [5, -16]]), false), 4, 150, 200));
  art.dome(x, y + 76, 34, 14, 190, 120);
  art.dome(x, y + 48, 34, 24, 255, 205, 0, false);
  art.dome(x, y + 47, 27, 18, 226, 240, 0, false);
  both((side) => art.dome(x + 14 * side, y + 50, 7, 10, 70, 200, 0.25 * side, false));
  // Tusks sweep up past his cheeks.
  both((side) => {
    const tusk = new Path2D(), at = (a: number, b: number): Point => [x + a * side, y + b];
    tusk.moveTo(...at(45, 74)), tusk.bezierCurveTo(...at(82, 66), ...at(94, 32), ...at(74, 0)), tusk.bezierCurveTo(...at(76, 28), ...at(66, 46), ...at(46, 54)), tusk.closePath();
    art.piece(tusk, 8, 246, 150);
    art.piece(shape(on(side, [[38, 64], [40, 40], [47, 24], [55, 42], [54, 62]])), 6, 240, 150);
    art.colour.fillStyle = 'rgb(222 190 150 / 0.65)', art.colour.fill(tusk);
  });
}

let gold: Painted | undefined;
/** Old beaten gold: the buckle, the plate round the ember, the belt and a plain part for everything else. */
export function goldwork(): Painted {
  if (gold) return gold;
  const random = dice(5), art = new Relief(TALL, random), { colour: c, height: h } = art;
  c.fillStyle = '#8f6a35', c.fillRect(0, 0, TALL, TALL);
  art.spots(c, ['rgb(62 40 16)', 'rgb(186 144 82)', 'rgb(84 58 26)'], 420, [12, 46], 0.28);
  art.spots(h, ['rgb(70 70 70)', 'rgb(190 190 190)'], 900, [7, 20], 0.26);

  // The belt, with a rim along both edges, rivets on it, and stitched seams where its plates meet.
  const from = 257, to = 383, across = (y: number) => shape([[0, y], [TALL, y]], false);
  for (const [y, side] of [[from + 7, 1], [to - 7, -1]] as const) {
    art.ridge(across(y), 13, 206, 150);
    art.ridge(across(y + 9.5 * side), 4, 62, 116);
    for (let x = 9; x < TALL; x += 26) art.dome(x, y, 2.4, 5, 250, 170);
  }
  for (const [x, lean] of [[96, -12], [205, 9], [318, -9], [432, 10]] as const) {
    const [a, b]: Point[] = [[x, from + 19], [x + lean, to - 19]];
    art.ridge(shape([a!, b!], false), 9, 172, 134);
    art.ridge(shape([a!, b!], false), 2.4, 48, 100);
    for (let k = 0.5; k < 8; k++) art.dome(lerp(a![0], b![0], k / 8), lerp(a![1], b![1], k / 8), 5.5, 2.6, 225, 150);
  }

  // The buckle: a rim that the hammer has nicked, and a boar's face on the field inside it.
  const ring = (x: number, y: number, r: number) => { const path = new Path2D(); path.arc(x, y, r, 0, TURN); return path; };
  h.fillStyle = grey(122, 0.55), h.fill(ring(128, 128, 126));
  art.ridge(ring(128, 128, 108), 5, 50, 110);
  art.ridge(ring(128, 128, 118), 13, 196, 140);
  for (let i = 0; i < 30; i++) {
    const a = (i + 0.4 * random()) * (TURN / 30), [s, k] = [Math.sin(a), Math.cos(a)];
    art.ridge(shape([[128 + s * 113, 128 + k * 113], [128 + s * 124, 128 + k * 124]], false), 1.8, 110, 160);
  }
  boarFace(art, 128, 122);

  // The plate round the ember: flames run round the hole, inside a riveted rim.
  h.fillStyle = grey(92, 0.7), h.fill(ring(384, 128, 126));
  art.ridge(ring(384, 128, 66), 16, 214, 120);
  for (let i = 0; i < 18; i++) {
    const a = i * (TURN / 18), at = (r: number, turn: number): Point => [384 + Math.sin(a + turn) * r, 128 + Math.cos(a + turn) * r], flame = new Path2D();
    flame.moveTo(...at(77, -0.14)), flame.quadraticCurveTo(...at(96, -0.17), ...at(i % 2 ? 105 : 98, 0.13)), flame.quadraticCurveTo(...at(88, 0.06), ...at(77, 0.12)), flame.closePath();
    art.piece(flame, 5, 222, 130);
  }
  art.ridge(ring(384, 128, 115), 17, 200, 110);
  for (let i = 0; i < 24; i++) art.dome(384 + Math.sin(i * (TURN / 24)) * 115, 128 + Math.cos(i * (TURN / 24)) * 115, 4, 4, 250, 190);

  art.shade();
  return (gold = art.finish(7));
}

// ---- Leather ----

let wraps: Painted | undefined;
/**
 * Leather straps wound round his arms and legs. The upper half is for a forearm, from the elbow down, and the lower half for a
 * shin and foot. It goes round a limb twice: every strap ends at the right where the one below it begins at the left.
 */
export function wrapwork(): Painted {
  if (wraps) return wraps;
  const WIDE = 256, random = dice(11), art = new Relief(WIDE, random), { colour: c, height: h } = art;
  c.fillStyle = '#2f2520', c.fillRect(0, 0, WIDE, TALL);
  h.fillStyle = grey(70), h.fillRect(0, 0, WIDE, TALL);
  const [strip, relief] = [0, 1].map(() => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDE, canvas.height = 72;
    return canvas.getContext('2d')!;
  }) as [CanvasRenderingContext2D, CanvasRenderingContext2D];
  /** A strap whose lower edge runs from one height to another. It lies over whatever is below it, and is never quite straight. */
  const strap = (left: number, right: number, wide: number, tone: string, start = 0, end = WIDE) => {
    const lap = 9;
    for (const k of [strip, relief]) k.clearRect(0, 0, WIDE, 72);
    const shadow = strip.createLinearGradient(0, wide, 0, wide + lap);
    shadow.addColorStop(0, 'rgb(8 5 4 / 0.8)'), shadow.addColorStop(1, 'rgb(8 5 4 / 0)');
    strip.fillStyle = shadow, strip.fillRect(0, wide, WIDE, lap);
    strip.fillStyle = tone, strip.fillRect(0, 0, WIDE, wide);
    strip.fillStyle = 'rgb(150 118 92 / 0.28)', strip.fillRect(0, wide - 3.5, WIDE, 2.5);
    const lie = relief.createLinearGradient(0, 0, 0, wide);
    for (const [at, level] of [[0, 92], [0.45, 146], [1 - 9 / wide, 156], [1 - 7 / wide, 126], [1 - 5 / wide, 196], [1 - 1.5 / wide, 206], [1, 120]] as const) lie.addColorStop(at, grey(level));
    relief.fillStyle = lie, relief.fillRect(0, 0, WIDE, wide);
    const foot = relief.createLinearGradient(0, wide, 0, wide + 5);
    foot.addColorStop(0, grey(56)), foot.addColorStop(1, grey(90, 0));
    relief.fillStyle = foot, relief.fillRect(0, wide, WIDE, 5);
    // Short creases, where it was pulled tight.
    for (let i = 0; i < 11; i++) {
      const y = wide * (0.1 + 0.62 * random()), x = random() * WIDE, long = 10 + random() * 26, fall = (random() - 0.4) * 9, line = new Path2D();
      for (const dx of [0, -WIDE]) line.moveTo(x + dx, y), line.quadraticCurveTo(x + dx + long * 0.6, y + fall * 0.2, x + dx + long, y + fall);
      relief.strokeStyle = grey(random() < 0.7 ? 106 : 178, 0.7), relief.lineWidth = 1 + random(), relief.stroke(line);
    }
    const [a, b, p, q] = [1 + 2 * random(), 0.6 + random(), random() * TURN, random() * TURN], STEP = 2;
    for (let x = start; x < end; x += STEP) {
      const t = (x + STEP / 2) / WIDE, y = lerp(left, right, t) - wide + a * Math.sin(t * TURN + p) + b * Math.sin(t * TURN * 3 + q);
      c.drawImage(strip.canvas, x, 0, STEP, 72, x, y, STEP, 72), h.drawImage(relief.canvas, x, 0, STEP, 72, x, y, STEP, 72);
    }
  };
  const TONES = ['#3e322b', '#352a25', '#463931', '#3a2f29'];
  const wound = (top: number, bottom: number, count: number) => {
    const pitch = (bottom - top) / count;
    for (let i = count; i >= 0; i--) strap(top + i * pitch, top + (i + 1) * pitch, pitch * 1.5, TONES[i % TONES.length]!);
  };
  // Straps lie the other way in between, held by a stud at their ends.
  const crossing = (left: number, right: number, wide: number, start: number, end: number) => {
    strap(left, right, wide, '#4c3e36', start, end);
    const at = (x: number) => lerp(left, right, x / WIDE) - wide / 2;
    for (const x of [start, end - 3]) h.fillStyle = grey(200), h.fillRect(x, at(x) - wide / 2, 3, wide);
    for (const x of [start + 8, end - 8]) art.dome(x, at(x), 3.6, 3.6, 255, 150), (c.fillStyle = '#a9783c'), c.beginPath(), c.arc(x, at(x), 3.2, 0, TURN), c.fill();
  };
  for (const k of [c, h]) k.save(), k.beginPath(), k.rect(0, 0, WIDE, 254), k.clip();
  wound(-14, 252, 6);
  crossing(200, 134, 34, 28, 216);
  crossing(70, 122, 28, 76, 248);
  for (const k of [c, h]) k.restore(), k.save(), k.beginPath(), k.rect(0, 256, WIDE, 256), k.clip();
  wound(238, 500, 7);
  crossing(404, 352, 34, 16, 192);
  // The lowest one goes over his instep, so it lies straight.
  strap(482, 482, 34, '#3e322b');
  for (const k of [c, h]) k.restore();

  art.spots(h, ['rgb(60 60 60)', 'rgb(200 200 200)'], 500, [4, 14], 0.22);
  art.spots(c, ['rgb(26 18 14)', 'rgb(112 88 70)'], 260, [8, 34], 0.22);
  // Where it is worn through to the light side of the hide.
  art.spots(c, ['rgb(168 122 84)'], 90, [2, 6], 0.55);
  art.soften();
  art.shade();
  wraps = art.finish(6);
  // Tightened round his arms, the picture runs across twice.
  for (const picture of Object.values(wraps) as THREE.Texture[]) picture.wrapS = THREE.RepeatWrapping, picture.repeat.set(2, 1);
  return wraps;
}

/** Where the skirt's narrow and broad strips are on the picture of dyed leather, across. They hang from its top, and end at the bottom. */
export const STRIPS = { narrow: [8, 104], broad: [120, 312] } as const satisfies Record<string, Point>;
/** How much of their length their pointed ends take. */
export const POINTED = { narrow: 0.135, broad: 0.18 };
/** The chest strap, which runs up and down the whole picture. */
const STRAP: Point = [409.6, 501.8];

const dyed = new Map<number, Painted>();
/** Leather in their own colour, with stitched edges: strips with gold points for the skirt, and the strap over his chest. */
export function dyedLeather(dye: number): Painted {
  const known = dyed.get(dye);
  if (known) return known;
  const random = dice(23), art = new Relief(TALL, random), { colour: c, height: h } = art, base = new THREE.Color(dye);
  const tint = (light: number) => css(base.clone().multiplyScalar(light).getHex());
  c.fillStyle = css(dye), c.fillRect(0, 0, TALL, TALL);
  art.spots(c, [`rgb(${new THREE.Color(dye).multiplyScalar(0.3).toArray().map((x) => Math.round(255 * x ** (1 / 2.2))).join(' ')})`, `rgb(${new THREE.Color(dye).multiplyScalar(2.2).toArray().map((x) => Math.round(255 * Math.min(1, x) ** (1 / 2.2))).join(' ')})`], 420, [12, 60], 0.2);
  // Fine creases all over.
  art.spots(h, ['rgb(78 78 78)', 'rgb(180 180 180)'], 900, [4, 16], 0.22);
  for (let i = 0; i < 420; i++) {
    const x = random() * TALL, y = random() * TALL, a = random() * 3;
    h.strokeStyle = grey(random() < 0.6 ? 96 : 158, 0.45), h.lineWidth = 1.2;
    h.beginPath(), h.moveTo(x, y), h.quadraticCurveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8, x + Math.cos(a + 1) * 14, y + Math.sin(a + 1) * 14), h.stroke();
  }
  const down = (x: number, end = TALL) => shape([[x, 0], [x, end]], false);
  /** Rolled edges, and a row of stitches along each. */
  const edges = ([left, right]: Point, roll: number, end = TALL) => {
    for (const [x, side] of [[left, 1], [right, -1]] as const) {
      art.ridge(down(x + side * roll * 0.5, end), roll, 190, 120);
      art.ridge(down(x + side * (roll + 1.5), end), 3, 60, 110);
      art.ridge(down(x + side * (roll + 6), end), 3.4, 84, 124);
      for (let y = 5; y < end - 6; y += 11) {
        const stitch = shape([[x + side * (roll + 6), y], [x + side * (roll + 6), y + 7]], false);
        art.ridge(stitch, 2.6, 196, 150);
        c.strokeStyle = 'rgb(122 86 62)', c.lineWidth = 2, c.stroke(stitch);
      }
    }
  };
  edges(STRIPS.narrow, 5), edges(STRIPS.broad, 6), edges(STRAP, 6);
  const metal = (path: Path2D, edge: number) => { c.fillStyle = '#a57a3b', c.fill(path), art.piece(path, edge, 214, 120); };
  const stud = (x: number, y: number, r: number, squash = 1) => { c.fillStyle = '#b98c48', c.beginPath(), c.ellipse(x, y, r, r * squash, 0, 0, TURN), c.fill(), art.dome(x, y, r, r * squash, 255, 110, 0, false); };
  /** A diamond: how far its corners are from its middle, across and up. With `thick` it is hollow. */
  const diamond = (x: number, y: number, across: number, up: number, thick = 0) => {
    const corners = (k: number): Point[] => [[x, y - up * k], [x + across * k, y], [x, y + up * k], [x - across * k, y]], path = shape(corners(1));
    if (thick) path.addPath(shape(corners(1 - thick).reverse()));
    return path;
  };
  const point = ([left, right]: Point, high: number, thick: number) => shape([[left, TALL - high - thick], [(left + right) / 2, TALL - thick], [right, TALL - high - thick], [right, TALL + 2], [left, TALL + 2]]);
  const middle = ([left, right]: Point) => (left + right) / 2;
  {
    // Narrow: a diamond with a stud in it, on a gold point, and another stud above.
    const at = STRIPS.narrow, x = middle(at), high = POINTED.narrow * TALL;
    metal(point(at, high, 17), 5);
    c.fillStyle = '#4a3216', c.fill(diamond(x, TALL - high + 4, 30, 42)), h.fillStyle = grey(70), h.fill(diamond(x, TALL - high + 4, 30, 42));
    metal(diamond(x, TALL - high + 2, 42, 56, 0.36), 5);
    stud(x, TALL - high + 2, 8), stud(x, TALL - high - 72, 8);
  }
  {
    // Broad: a large open diamond that stands on a small one at the very end.
    const at = STRIPS.broad, x = middle(at), high = POINTED.broad * TALL;
    metal(point(at, high, 24), 6);
    metal(diamond(x, TALL - 118, 68, 68, 0.27), 6);
    metal(diamond(x, TALL - 36, 40, 34), 6);
    c.fillStyle = '#4a3216', c.fill(diamond(x, TALL - 36, 21, 18)), h.fillStyle = grey(70), h.fill(diamond(x, TALL - 36, 21, 18));
    stud(x, TALL - 36, 8, 0.8);
  }
  art.spots(h, ['rgb(60 60 60)', 'rgb(200 200 200)'], 260, [4, 12], 0.16);
  art.shade(0.85);
  c.fillStyle = tint(1);
  const made = art.finish(5);
  dyed.set(dye, made);
  return made;
}

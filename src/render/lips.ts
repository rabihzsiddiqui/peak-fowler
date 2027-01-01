import * as THREE from 'three';

/*
 * The lines of Kestrel's mouth and the paint on her lips. Units are those of tools/sculpt-face.mjs, about a millimetre, from
 * the point between the eyes: x from the middle of her face outwards and y up. The lines are the same as there.
 */

const { lerp, smoothstep } = THREE.MathUtils;
type Line = [x: number, y: number][];

/** A smooth line through points that go from left to right. One that starts in the middle of her face is level there, as the other half mirrors it. */
export function line(points: Line): (x: number) => number {
  const slope = points.map((_, i) => {
    const a = points[Math.max(0, i - 1)]!, b = points[Math.min(points.length - 1, i + 1)]!;
    return i || points[0]![0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
  });
  return (x) => {
    const i = points.findIndex(([at]) => at >= x);
    if (i <= 0) return points.at(i ? -1 : 0)![1];
    const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!, long = x1 - x0, t = (x - x0) / long;
    return y0 * (1 + 2 * t) * (1 - t) ** 2 + slope[i - 1]! * long * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) + slope[i]! * long * t * t * (t - 1);
  };
}

/** Her mouth is this much wider than on her sheet, as Rabih likes it. The same number is in tools/sculpt-face.mjs. */
export const WIDE = 1.14;
const across = (points: Line) => line(points.map(([x, y]) => [x * WIDE, y]));

/** The line between her lips, the upper edge of the upper lip with its bow, and the lower edge of the lower one. */
export const parting = across([[0, -60.8], [1.5, -60.65], [3, -60.25], [4.5, -59.95], [6.5, -59.75], [9, -59.7], [12, -59.7], [14.5, -59.65], [16.5, -59.4], [18.2, -59]]);
const over = across([[0, -56.5], [1.5, -56.25], [3, -55.85], [4.5, -55.85], [6, -56.1], [8, -56.7], [10, -57.3], [12, -57.9], [14.5, -58.4], [18.2, -58.1]]);
const under = across([[0, -69.4], [3, -69.2], [4.5, -68.8], [6, -68.1], [8, -66.9], [10, -65.2], [12, -63.3], [14, -61.7], [16, -60.6], [18.2, -59.6]]);

type Color = [r: number, g: number, b: number];
const EDGE: Color = [230, 146, 140], UPPER: Color = [252, 112, 120], LOWER: Color = [244, 110, 119], ROOT: Color = [224, 84, 96], SOFT: Color = [240, 138, 134], SEAM: Color = [206, 70, 80], CORNER: Color = [138, 70, 62];
const mix = (a: Color, b: Color, t: number): Color => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/**
 * Paints her lips point by point, as their edges are soft and their colour changes across them. The middle of her face is at
 * `middle` on the picture, and `unit` is how many of its points make one unit.
 */
export function paintLips(c: CanvasRenderingContext2D, middle: number, unit: number): void {
  const wide = Math.round(21 * WIDE * unit), top = Math.round(middle + 53 * unit), tall = Math.round(20 * unit), picture = c.getImageData(middle - wide, top, wide * 2, tall), { data } = picture;
  for (let column = 0; column < wide * 2; column++) {
    const x = Math.abs(column + 0.5 - wide) / unit, a = x / WIDE, seam = parting(x), high = over(x), low = under(x);
    // The colour fades out before the corners do, and the lower lip is shorter than the upper one.
    const upper = 1 - smoothstep(a, 8, 18.5), lower = 1 - smoothstep(a, 9.5, 17), ends = 1 - smoothstep(a, 16, 19), side = smoothstep(a, 4, 14);
    for (let row = 0; row < tall; row++) {
      const y = (middle - top - row - 0.5) / unit, at = (row * wide * 2 + column) * 4;
      const paint = (color: Color, amount: number) => { for (let k = 0; k < 3; k++) data[at + k] = lerp(data[at + k]!, color[k]!, amount); };
      // The upper lip gets deeper towards the line between them, and the lower one starts deep and is palest at its soft lower edge.
      if (y > seam) paint(mix(EDGE, UPPER, smoothstep((high - y) / (high - seam), 0, 0.7)), upper * smoothstep(high - y, -0.8, 0.6));
      else {
        paint(SOFT, 0.16 * lower * smoothstep(y - low, -4, -1)); // The skin right under the lip is a little red too.
        paint(mix(mix(SOFT, LOWER, smoothstep((y - low) / (seam - low), 0.05, 0.4)), ROOT, 1 - smoothstep(seam - y, 0.6, 3)), lower * smoothstep(y - low, -1.3, 1.3));
      }
      // The line itself is soft. Out at the corners, past the colour of the lips, it turns brown.
      paint(mix(SEAM, CORNER, side), lerp(0.25, 0.72, side) * ends * Math.exp(-(((y - seam + 0.1) / lerp(0.7, 0.55, side)) ** 2)));
    }
  }
  c.putImageData(picture, middle - wide, top);
}

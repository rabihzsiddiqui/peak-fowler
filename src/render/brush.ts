import type { Needlework, Point } from './needlework';
import { css } from './palette';

/** The shade that falls on ivory. */
export const dusk = (strength: number) => `rgb(58 42 78 / ${strength})`;

/** What painting her clothes needs: shapes on a picture, and soft shade. */
export class Brush {
  readonly c: CanvasRenderingContext2D;

  /** `place` says where a point is on the picture, and `dots` how many of them go into a millimetre. */
  constructor(readonly art: Needlework, private place: (point: Point) => Point, private dots: number) {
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
    const { c } = this, off = this.art.width * 2;
    c.save();
    if (within) c.clip(within);
    // Only the shadow is wanted, so what casts it is drawn far off to the side.
    c.shadowColor = color, c.shadowBlur = blur, c.shadowOffsetX = off;
    c.translate(-off, 0);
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
    for (const more of [1.35, 1.7, 2.2]) this.c.lineWidth = width * 1000 * this.dots * more, this.c.stroke(path);
  }

  /** The threads of blue cloth: long faint streaks and soft creases. `streak` gives each its place and the way it runs. */
  threads(count: number, random: () => number, streak: () => Path2D): void {
    const { c } = this;
    for (let i = 0; i < count; i++) {
      c.strokeStyle = random() < 0.5 ? `rgb(4 4 40 / ${0.03 + random() * 0.08})` : `rgb(70 90 235 / ${0.04 + random() * 0.09})`;
      c.lineWidth = 1 + random() * 6;
      c.stroke(streak());
    }
  }

  /** Paints only inside a strip of the picture, from top to bottom. */
  within(x: number, width: number, paint: () => void): void {
    for (const each of [this.c, this.art.height]) each.save(), each.beginPath(), each.rect(x, 0, width, this.art.tall), each.clip();
    paint();
    for (const each of [this.c, this.art.height]) each.restore();
  }
}

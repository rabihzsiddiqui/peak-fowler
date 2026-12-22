import { EMBER, type SpellId } from './sim/arsenal';
import { TICK } from './sim/game';
import { SPELL_COLOURS } from './render/palette';

/** One of the three floating lines, placed around the middle of the screen. Sizes are in pixels. */
interface Line {
  /** Direction from the middle, in degrees. 90 is straight down. */
  angle: number;
  distance: number;
  length: number;
  width: number;
}

/** Every crosshair is the same set of parts, so one can morph into another. */
interface Shape {
  /** Size of the ring, and how far it has turned into a triangle, from 0 to 1. */
  ring: number;
  triangle: number;
  /** Gems set into the ring. */
  gems: number;
  dot: number;
  /** How solid the lines are. */
  lines: number;
  line: [Line, Line, Line];
}

/** How far away Ember lands at each of its lines, in metres, when aiming level. */
const EMBER_RANGES = [14, 17, 20] as const;
const CHARGE_RADIUS = 14.5;
const POINTS = 48; // a multiple of 12, so that the triangle's corners each get a point

/** How far below the aim Ember has fallen, as a slope. */
const drop = (range: number) => (EMBER.gravity * (range / EMBER.speed + TICK)) / (2 * EMBER.speed) - EMBER.lift / EMBER.speed;

/** The focal length turns slopes into pixels, so Ember's lines stay true at any window size. */
function shapeOf(spell: SpellId, focal: number): Shape {
  if (spell === 'bolt') {
    const line = (angle: number): Line => ({ angle, distance: 20, length: 14, width: 2.6 });
    return { ring: 10, triangle: 0, gems: 0, dot: 2, lines: 1, line: [line(90), line(-45), line(-135)] };
  }
  if (spell === 'ember') {
    const line = (angle: number, i: number): Line => ({ angle, distance: drop(EMBER_RANGES[i]!) * focal, length: 36 - i * 9, width: 3 });
    // The upper two lines swing down around either side of the ring.
    return { ring: Math.max(18, focal * 0.045), triangle: 0, gems: 4, dot: 2, lines: 1, line: [line(90, 2), line(90, 0), line(-270, 1)] };
  }
  // The three lines close in and become the triangle's sides.
  const line = (angle: number): Line => ({ angle, distance: 4.5, length: 15, width: 1 });
  return { ring: 9, triangle: 1, gems: 0, dot: 1.3, lines: 0, line: [line(90), line(-30), line(-150)] };
}

/** Moves every number in one shape part of the way to another. */
function approach<T extends object>(from: T, to: T, amount: number): void {
  for (const key of Object.keys(to) as (keyof T)[]) {
    const goal = to[key];
    if (typeof goal === 'number') (from[key] as number) += (goal - (from[key] as number)) * amount;
    else approach(from[key] as object, goal as object, amount);
  }
}

const n = (value: number) => value.toFixed(2);

function ringPath({ ring, triangle }: Shape): string {
  const points = Array.from({ length: POINTS }, (_, i) => {
    const angle = (i / POINTS) * Math.PI * 2 - Math.PI / 2;
    const fromSide = (((i / POINTS) * 3) % 1) * ((Math.PI * 2) / 3) - Math.PI / 3;
    const radius = ring * (1 - triangle + (triangle * 0.5) / Math.cos(fromSide));
    return `${n(Math.cos(angle) * radius)} ${n(Math.sin(angle) * radius)}`;
  });
  return `M${points.join('L')}Z`;
}

const gemsPath = ({ ring, gems: g }: Shape) =>
  [[0, -ring], [ring, 0], [0, ring], [-ring, 0]].map(([x, y]) => `M${n(x!)} ${n(y! - g)}l${n(g)} ${n(g)}l${n(-g)} ${n(g)}l${n(-g)} ${n(-g)}Z`).join('');

/** A slender blade, bowed slightly around the middle of the screen. */
function linePath({ length, width }: Line): string {
  const half = length / 2;
  const bow = length * 0.14;
  return `M${n(-half)} 0Q0 ${n(bow + width)} ${n(half)} 0Q0 ${n(bow - width)} ${n(-half)} 0Z`;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, className: string, parent: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  el.setAttribute('class', className);
  parent.append(el);
  return el;
}

export class Reticle {
  private shape?: Shape;
  private time = 0;
  private image: SVGSVGElement;
  private charge: SVGCircleElement;
  private lines: SVGPathElement[];
  private rings: SVGPathElement[];
  private gems: SVGPathElement;
  private dot: SVGCircleElement;
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private root: HTMLElement) {
    this.image = svg('svg', '', root);
    this.charge = svg('circle', 'charge', this.image);
    this.charge.setAttribute('r', String(CHARGE_RADIUS));
    this.charge.setAttribute('pathLength', '1');
    this.lines = [0, 1, 2].map(() => svg('path', 'line', this.image));
    this.rings = ['ring-edge', 'ring'].map((name) => svg('path', name, this.image));
    this.gems = svg('path', 'gems', this.image);
    this.dot = svg('circle', 'dot', this.image);
  }

  update(spell: SpellId, charge: number, hit: boolean, focal: number, dt: number): void {
    this.time += dt;
    const goal = shapeOf(spell, focal);
    const shape = (this.shape ??= goal);
    approach(shape, goal, 1 - Math.exp(-dt * 13));

    this.root.classList.toggle('hit', hit);
    this.root.style.setProperty('--spell', `#${SPELL_COLOURS[spell].toString(16).padStart(6, '0')}`);
    this.charge.style.strokeDasharray = `${charge} 1`;
    this.charge.style.opacity = charge > 0 ? '1' : '0';
    for (const ring of this.rings) ring.setAttribute('d', ringPath(shape));
    this.gems.setAttribute('d', gemsPath(shape));
    this.dot.setAttribute('r', n(shape.dot));
    this.lines.forEach((path, i) => {
      const line = shape.line[i]!;
      // Bolt's lines drift a little, and make room for the charge. Ember's stay put, since they mark distances.
      const drift = spell === 'bolt' ? charge * 3 + (this.still.matches ? 0 : Math.sin(this.time * 2.4 + i * 2.1) * 0.8) : 0;
      path.setAttribute('d', linePath(line));
      path.setAttribute('transform', `rotate(${n(line.angle - 90)}) translate(0 ${n(line.distance + drift)})`);
      path.style.opacity = n(shape.lines);
    });
  }
}

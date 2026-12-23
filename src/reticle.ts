import * as THREE from 'three';
import { gathered } from './render/figure';
import { atPeak, magicColour } from './render/palette';
import { EMBER, type HunterId } from './sim/arsenal';
import { TICK, type Player } from './sim/game';
import { n, svg } from './svg';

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
const POINTS = 48; // a multiple of 12, so that the triangle's corners each get a point

/** How far below the aim Ember has fallen, as a slope. */
const drop = (range: number) => (EMBER.gravity * (range / EMBER.speed + TICK)) / (2 * EMBER.speed) - EMBER.lift / EMBER.speed;

/** The focal length turns slopes into pixels, so Ember's lines stay true at any window size. */
function shapeOf(p: Player, focal: number): Shape {
  const { spell, charge, over } = p;
  if (spell === 'bolt') {
    // Charging opens the whole thing up: a larger ring, with longer lines further out. An overcharge opens it once more.
    const more = over >= 1 ? 1 : 0;
    const line = (angle: number): Line => ({ angle, distance: 20 + charge * 15 + more * 11, length: 14 + charge * 20 + more * 12, width: 2.6 + charge * 0.8 + more * 1.4 });
    return { ring: 10 + charge * 12 + more * 7, triangle: 0, gems: more * 4, dot: 2 + more, lines: 1, line: [line(90), line(-45), line(-135)] };
  }
  if (spell === 'ember') {
    const more = atPeak(p) ? 1 : 0;
    const line = (angle: number, i: number): Line => ({ angle, distance: drop(EMBER_RANGES[i]!) * focal, length: 36 - i * 9, width: 3 });
    // The upper two lines swing down around either side of the ring.
    return { ring: Math.max(18, focal * 0.045) * (1 + charge * 0.4 + more * 0.25), triangle: 0, gems: 4 + charge * 3 + more * 4, dot: 2 + more, lines: 1, line: [line(90, 2), line(90, 0), line(-270, 1)] };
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

/** Kestrel's ring is round. Tusk's is cut with eight flat sides. */
function ringPath({ ring, triangle }: Shape, cut: boolean): string {
  const points = Array.from({ length: POINTS }, (_, i) => {
    const angle = (i / POINTS) * Math.PI * 2 - Math.PI / 2;
    const fromSide = (((i / POINTS) * 3) % 1) * ((Math.PI * 2) / 3) - Math.PI / 3;
    const fromFlat = ((((i / POINTS) * 8 + 0.5) % 1) - 0.5) * (Math.PI / 4);
    const round = cut ? 0.95 / Math.cos(fromFlat) : 1;
    const radius = ring * (round * (1 - triangle) + (triangle * 0.5) / Math.cos(fromSide));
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

/** Tusk's lines are chips of stone: straight, blunt and thicker. */
function chipPath({ length, width }: Line): string {
  const half = length / 2, thick = width * 0.85;
  return `M${n(-half)} ${n(-thick)}L${n(half)} ${n(-thick)} ${n(half - thick * 1.6)} ${n(thick)} ${n(thick * 1.6 - half)} ${n(thick)}Z`;
}

/** The triangle jumps as Ray becomes ready. */
const READY: Keyframe[] = [{ transform: 'scale(1.9)', strokeWidth: 4 }, { transform: 'scale(1)', strokeWidth: 2 }];
const FADE: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }];
const SPRING: Keyframe[] = [
  { opacity: 0, transform: 'translateY(8px) scale(0.6)' },
  { opacity: 1, transform: 'translateY(30px) scale(1.25)', offset: 0.14 },
  { opacity: 1, transform: 'translateY(26px)', offset: 0.6 },
  { opacity: 0, transform: 'translateY(34px) scale(0.8)' },
];
/** Four blades that spring out from around the ring when you defeat someone. Tusk's are blunt, like his lines. */
const TAKEDOWN = [45, 135, 225, 315];

export class Reticle {
  private shape?: Shape;
  private time = 0;
  private ready = 1;
  private color = new THREE.Color();
  private image: SVGSVGElement;
  private lines: SVGPathElement[];
  private rings: SVGPathElement[];
  private gems: SVGPathElement;
  private dot: SVGCircleElement;
  private blades: SVGPathElement[];
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private root: HTMLElement) {
    this.image = svg('svg', '', root);
    this.lines = [0, 1, 2].map(() => svg('path', 'line', this.image));
    this.rings = ['ring-edge', 'ring'].map((name) => svg('path', name, this.image, { pathLength: 1 }));
    this.gems = svg('path', 'gems', this.image);
    this.dot = svg('circle', 'dot', this.image);
    this.blades = TAKEDOWN.map((angle) => svg('path', '', svg('g', 'takedown', this.image, { transform: `rotate(${angle})` })));
  }

  /** Marks that you have just defeated someone. */
  takedown(hunter: HunterId): void {
    for (const blade of this.blades) {
      blade.setAttribute('d', hunter === 'tusk' ? 'M-4 0L4 0 3 13-3 13Z' : 'M0 -3Q4.5 7 0 20Q-4.5 7 0 -3Z');
      for (const animation of blade.getAnimations()) animation.cancel();
      blade.animate(this.still.matches ? FADE : SPRING, { duration: 700, easing: 'ease-out' });
    }
  }

  update(p: Player, hit: boolean, focal: number, dt: number): void {
    this.time += dt;
    const heavy = p.hunter === 'tusk';
    const goal = shapeOf(p, focal);
    const shape = (this.shape ??= goal);
    approach(shape, goal, 1 - Math.exp(-dt * 13));

    this.root.classList.toggle('hit', hit);
    this.root.classList.toggle('over', atPeak(p));
    // After Ray is cast the triangle is drawn again side by side, and is whole and bright only when Ray is ready.
    const ready = gathered(p);
    this.root.classList.toggle('waiting', ready < 1);
    this.root.classList.toggle('lit', p.spell === 'ray' && ready === 1);
    this.rings[1]!.style.strokeDasharray = ready < 1 ? `${n(ready)} 1` : '';
    if (ready === 1 && this.ready < 1 && p.spell === 'ray' && !this.still.matches) this.rings[1]!.animate(READY, { duration: 260, easing: 'ease-out' });
    this.ready = ready;
    this.root.style.setProperty('--spell', magicColour(p, this.color).getStyle());
    for (const ring of this.rings) ring.setAttribute('d', ringPath(shape, heavy));
    this.gems.setAttribute('d', gemsPath(shape));
    this.dot.setAttribute('r', n(shape.dot));
    this.lines.forEach((path, i) => {
      const line = shape.line[i]!;
      // Bolt's lines drift a little. Ember's stay put, since they mark distances.
      const drift = p.spell === 'bolt' && !this.still.matches ? Math.sin(this.time * 2.4 + i * 2.1) * 0.8 : 0;
      path.setAttribute('d', heavy ? chipPath(line) : linePath(line));
      path.setAttribute('transform', `rotate(${n(line.angle - 90)}) translate(0 ${n(line.distance + drift)})`);
      path.style.opacity = n(shape.lines);
    });
  }
}

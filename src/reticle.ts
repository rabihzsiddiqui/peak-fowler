import * as THREE from 'three';
import { gathered } from './render/figure';
import { atPeak, magicColour, skinOf } from './render/palette';
import { EMBER, MINE, RAM, type HunterId } from './sim/arsenal';
import { jumpsLeft, TICK, type Mine, type Player } from './sim/game';
import { n, svg } from './svg';

/** One of the three floating lines, placed around the middle of the screen. Sizes are in pixels. */
interface Line {
  /** Direction from the middle, in degrees. 90 is straight down. */
  angle: number;
  distance: number;
  length: number;
  width: number;
  /** How far it has turned to point away from the middle, in degrees. */
  turn: number;
  /** How much it is bent, in pixels: Kestrel's lines around the middle, Tusk's into an arrowhead. */
  bend: number;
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
  /** How far it has turned into the one for the animal, from 0 to 1. The ring opens into wings or tusks. */
  beast: number;
}

/** How far away Ember lands at each of its lines, in metres, when aiming level. */
const EMBER_RANGES = [14, 17, 20] as const;
const HALF = 42; // points along each half of the ring. Three of these steps lead from one corner of the triangle to the next
const { lerp } = THREE.MathUtils;

/** How far below the aim Ember has fallen, as a slope. */
const drop = (range: number) => (EMBER.gravity * (range / EMBER.speed + TICK)) / (2 * EMBER.speed) - EMBER.lift / EMBER.speed;

/** The focal length turns slopes into pixels, so Ember's lines stay true at any window size. */
function shapeOf(p: Player, focal: number): Shape {
  const { spell, charge, over } = p, beast = 0, turn = 0;
  if (spell === 'bolt') {
    // Charging opens the whole thing up: a larger ring, with longer lines further out. An overcharge opens it once more.
    const more = over >= 1 ? 1 : 0;
    const line = (angle: number): Line => ({ angle, distance: 20 + charge * 15 + more * 11, length: 14 + charge * 20 + more * 12, width: 2.6 + charge * 0.8 + more * 1.4, turn, bend: p.hunter === 'tusk' ? 0 : 2 + charge * 2.8 + more * 1.7 });
    return { beast, ring: 10 + charge * 12 + more * 7, triangle: 0, gems: more * 4, dot: 2 + more, lines: 1, line: [line(90), line(-45), line(-135)] };
  }
  if (spell === 'ember') {
    const more = atPeak(p) ? 1 : 0;
    const line = (angle: number, i: number): Line => ({ angle, distance: drop(EMBER_RANGES[i]!) * focal, length: 36 - i * 9, width: 3, turn, bend: p.hunter === 'tusk' ? 0 : 5 - i * 1.26 });
    // The upper two lines swing down around either side of the ring.
    return { beast, ring: Math.max(18, focal * 0.045) * (1 + charge * 0.4 + more * 0.25), triangle: 0, gems: 4 + charge * 3 + more * 4, dot: 2 + more, lines: 1, line: [line(90, 2), line(90, 0), line(-270, 1)] };
  }
  // The three lines close in and become the triangle's sides.
  const line = (angle: number): Line => ({ angle, distance: 4.5, length: 15, width: 1, turn, bend: 0 });
  return { beast, ring: 9, triangle: 1, gems: 0, dot: 1.3, lines: 0, line: [line(90), line(-30), line(-150)] };
}

/**
 * In an animal there is nothing to aim, so the ring opens. For the bird it becomes two wings, with her three seeds below
 * them. For the boar it becomes his tusks, with arrows between them that show the way he will charge.
 */
function beastShape(p: Player): Shape {
  const shared = { triangle: 0, gems: 0, lines: 1, beast: 1 };
  if (p.hunter === 'kestrel') {
    const seed = (angle: number): Line => ({ angle, distance: 27, length: 17, width: 11, turn: 90, bend: 0 });
    return { ...shared, ring: 14, dot: 2.6, line: [seed(90), seed(45), seed(-225)] };
  }
  // The arrows run ahead of him as he charges.
  const rush = p.ramTime > 0 ? 1 : 0;
  const arrow = (i: number): Line => ({ angle: i === 2 ? -270 : 90, distance: 9 - i * (9 + rush * 5) - rush * 9, length: 19 - i * 3.5, width: 3.2 - i * 0.4, turn: 0, bend: 6.5 - i });
  return { ...shared, ring: 14, dot: 0, line: [arrow(0), arrow(1), arrow(2)] };
}

/** Moves every number in one shape part of the way to another. */
function approach<T extends object>(from: T, to: T, amount: number): void {
  for (const key of Object.keys(to) as (keyof T)[]) {
    const goal = to[key];
    if (typeof goal === 'number') (from[key] as number) += (goal - (from[key] as number)) * amount;
    else approach(from[key] as object, goal as object, amount);
  }
}

type Point = [x: number, y: number];

/** The right half of a shape that is the same on both sides. `edges` gives the points on either edge of it, from its root to its tip. */
const outline = (edges: (t: number) => [Point, Point]): Point[] =>
  Array.from({ length: HALF + 1 }, (_, i) => (i * 2 <= HALF ? edges((i * 2) / HALF)[0] : edges(2 - (i * 2) / HALF)[1]));

/** The bird's spread wing, seen from behind. Both wings meet below her head. */
const wingAt = (t: number): [Point, Point] => {
  const y = 5 - 17 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62) + 15 * t ** 2.4;
  return [[43 * t, y], [43 * t, y + 1 + 6.5 * Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.82))]];
};
const WING = outline(wingAt);
/** Each wing is filled by three groups of feathers, one for every jump that is left. The outermost goes first. */
const PLUMES = [[0.05, 0.36], [0.39, 0.68], [0.71, 1]] as const;
const plumePath = ([from, to]: readonly [number, number]): string => {
  const steps = Array.from({ length: 11 }, (_, i) => i / 10);
  const top = steps.map((s): Point => wingAt(lerp(from, to, s))[0]);
  // The lower edge hangs down as a rounded feather that points outwards.
  const bottom = steps.map((s): Point => {
    const [x, y] = wingAt(lerp(from, to, s))[1];
    return [x + 3 * Math.sin(Math.PI * s), y + 5.5 * Math.sin(Math.PI * s ** 1.4) ** 0.8];
  }).reverse();
  return [1, -1].map((side) => `M${join([...top, ...bottom].map(([x, y]) => [x * side, y]))}Z`).join('');
};
/** One of the boar's tusks. It sweeps out from under the middle and curls up. */
const TUSK = outline((t) => {
  const curve = new THREE.CubicBezierCurve(new THREE.Vector2(9, 22), new THREE.Vector2(33, 24), new THREE.Vector2(40, -3), new THREE.Vector2(23, -21));
  const at = curve.getPoint(t), along = curve.getTangent(t), thick = 4.8 * Math.min(1, t * 7) ** 0.5 * (1 - t ** 1.8);
  return [[at.x + along.y * thick, at.y - along.x * thick], [at.x - along.y * thick, at.y + along.x * thick]];
});

/** Kestrel's ring is round. Tusk's is cut with eight flat sides. Each half of it turns into a wing or a tusk. */
function ringPath({ ring, triangle, beast }: Shape, cut: boolean): string {
  const right = (cut ? TUSK : WING).map(([x, y], i): Point => {
    const part = i / HALF / 2, angle = part * Math.PI * 2 - Math.PI / 2;
    const fromSide = ((part * 3) % 1) * ((Math.PI * 2) / 3) - Math.PI / 3;
    const fromFlat = (((part * 8 + 0.5) % 1) - 0.5) * (Math.PI / 4);
    const round = cut ? 0.95 / Math.cos(fromFlat) : 1;
    const radius = ring * (round * (1 - triangle) + (triangle * 0.5) / Math.cos(fromSide));
    return [lerp(Math.cos(angle) * radius, x, beast), lerp(Math.sin(angle) * radius, y, beast)];
  });
  const left = right.map(([x, y]): Point => [-x, y]).reverse();
  return beast < 0.01 ? `M${join([...right, ...left.slice(1, -1)])}Z` : `M${join(right)}M${join(left)}`;
}
const join = (points: Point[]) => points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L');

/** Both tusks, filled from their roots to this far along them. */
function tusksPath(share: number): string {
  const last = (share * HALF) / 2, whole = Math.floor(last);
  /** A point between two others on the outline, counted from its beginning. */
  const at = (i: number): Point => {
    const [a, b] = [TUSK[Math.floor(i)]!, TUSK[Math.ceil(i)]!];
    return [lerp(a[0], b[0], i % 1), lerp(a[1], b[1], i % 1)];
  };
  const filled = [...TUSK.slice(0, whole + 1), at(last), at(HALF - last), ...TUSK.slice(HALF - whole)];
  return `M${join(filled)}ZM${join(filled.map(([x, y]) => [-x, y]))}Z`;
}

const gemsPath = ({ ring, gems: g }: Shape) =>
  [[0, -ring], [ring, 0], [0, ring], [-ring, 0]].map(([x, y]) => `M${n(x!)} ${n(y! - g)}l${n(g)} ${n(g)}l${n(-g)} ${n(g)}l${n(-g)} ${n(-g)}Z`).join('');

/** A slender blade, bowed slightly around the middle of the screen. */
function linePath({ length, width, bend }: Line): string {
  const half = length / 2;
  return `M${n(-half)} 0Q0 ${n(bend + width)} ${n(half)} 0Q0 ${n(bend - width)} ${n(-half)} 0Z`;
}

/** Tusk's lines are chips of stone: straight, blunt and thicker. */
function chipPath({ length, width, bend }: Line): string {
  const half = length / 2, thick = width * 0.85;
  return `M${n(-half)} ${n(-thick)}L0 ${n(-thick - bend)} ${n(half)} ${n(-thick)} ${n(half - thick * 1.6 * (1 - bend / 8))} ${n(thick)} 0 ${n(thick - bend)} ${n(thick * 1.6 * (1 - bend / 8) - half)} ${n(thick)}Z`;
}

/** The triangle jumps as Ray becomes ready. */
const READY: Keyframe[] = [{ transform: 'scale(1.9)', strokeWidth: 4 }, { transform: 'scale(1)', strokeWidth: 2 }];
/** A jump is used up: its feathers fall. */
const SHED: Keyframe[] = [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(16px)' }];
/** A seed, or the boar's charge, is ready again. */
const BACK: Keyframe[] = [{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }];
const FADE: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }];
const SPRING: Keyframe[] = [
  { opacity: 0, transform: 'translateY(8px) scale(0.6)' },
  { opacity: 1, transform: 'translateY(30px) scale(1.25)', offset: 0.14 },
  { opacity: 1, transform: 'translateY(26px)', offset: 0.6 },
  { opacity: 0, transform: 'translateY(34px) scale(0.8)' },
];
/** Four blades that spring out from around the ring when you defeat someone. Tusk's are blunt, like his lines. */
const TAKEDOWN = [45, 135, 225, 315];
/** The bird's seeds leave from left to right. These are the lines that they are made from. */
const SEEDS = [2, 0, 1] as const;

export class Reticle {
  private shape?: Shape;
  private time = 0;
  private ready = 1;
  /** The seed on the ground that each line stands for, and how far each has grown back. */
  private dropped: (number | undefined)[] = [undefined, undefined, undefined];
  private full = [1, 1, 1];
  private rested = 1;
  private color = new THREE.Color();
  private image: SVGSVGElement;
  private lines: SVGPathElement[];
  private cores: SVGPathElement[];
  private charge: SVGPathElement;
  private plumes: SVGPathElement[];
  private jumps = 0;
  private rings: SVGPathElement[];
  private gems: SVGPathElement;
  private dot: SVGCircleElement;
  private blades: SVGPathElement[];
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private root: HTMLElement) {
    this.image = svg('svg', '', root);
    this.lines = [0, 1, 2].map(() => svg('path', 'line', this.image));
    this.cores = this.lines.map(() => svg('path', 'core', svg('g', '', this.image)));
    this.rings = ['ring-edge', 'ring'].map((name) => svg('path', name, this.image, { pathLength: 1 }));
    this.charge = svg('path', 'charge', this.image);
    this.plumes = PLUMES.map((part) => svg('path', 'plume', this.image, { d: plumePath(part) }));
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

  /** `beast` is how far you have turned into your animal, from 0 to 1. */
  update(p: Player, mines: Mine[], hit: boolean, focal: number, beast: number, dt: number): void {
    this.time += dt;
    const heavy = p.hunter === 'tusk';
    const goal = shapeOf(p, focal);
    approach(goal, beastShape(p), beast);
    const shape = (this.shape ??= goal);
    approach(shape, goal, 1 - Math.exp(-dt * 13));

    this.root.classList.toggle('hit', hit);
    this.root.classList.toggle('over', atPeak(p) && beast < 0.5);
    this.root.classList.toggle('beast', beast > 0.5);
    // The bird flies in the middle of the screen, so her crosshair moves up to where it doesn't cover her.
    this.image.style.translate = heavy ? '' : `0 ${n(shape.beast * -8)}vh`;
    // After Ray is cast the triangle is drawn again side by side, and is whole and bright only when Ray is ready.
    const ready = beast < 0.5 ? gathered(p) : 1;
    this.root.classList.toggle('waiting', ready < 1);
    this.root.classList.toggle('lit', p.spell === 'ray' && ready === 1 && beast < 0.5);
    this.rings[1]!.style.strokeDasharray = ready < 1 ? `${n(ready)} 1` : '';
    if (ready === 1 && this.ready < 1 && p.spell === 'ray' && !this.still.matches) this.rings[1]!.animate(READY, { duration: 260, easing: 'ease-out' });
    this.ready = ready;
    this.root.style.setProperty('--spell', magicColour(p, this.color).lerp(skinOf(p).light, beast).getStyle());
    for (const ring of this.rings) ring.setAttribute('d', ringPath(shape, heavy));
    this.gems.setAttribute('d', gemsPath(shape));
    this.dot.setAttribute('r', n(shape.dot));
    this.lines.forEach((path, i) => {
      const line = shape.line[i]!;
      // Bolt's lines drift a little. Ember's stay put, since they mark distances.
      const drift = p.spell === 'bolt' && !this.still.matches ? Math.sin(this.time * 2.4 + i * 2.1) * 0.8 * (1 - beast) : 0;
      const outline = heavy ? chipPath(line) : linePath(line), place = `rotate(${n(line.angle - 90)}) translate(0 ${n(line.distance + drift)}) rotate(${n(line.turn)})`;
      path.setAttribute('d', outline);
      path.setAttribute('transform', place);
      path.style.opacity = n(shape.lines);
      if (heavy) return;
      const core = this.cores[i]!;
      core.setAttribute('d', outline);
      core.parentElement!.setAttribute('transform', `${place} translate(${n(line.length / -2)} 0) scale(${n(this.full[i]!)}) translate(${n(line.length / 2)} 0)`);
    });
    this.showJumps(heavy || beast < 0.9 ? 0 : jumpsLeft(p), beast < 0.9);
    if (heavy) this.showCharge(p, shape.beast);
    else {
      this.charge.removeAttribute('d');
      this.showSeeds(mines.filter((mine) => mine.owner === p.id), beast);
    }
  }

  /** The bird's wings lose their outer feathers with every jump, and have them all back when she lands. */
  private showJumps(left: number, hidden: boolean): void {
    if (left === this.jumps) return;
    this.plumes.forEach((plume, i) => {
      const has = i < left;
      if (has === i < this.jumps) return;
      plume.style.opacity = has ? '1' : '0';
      if (hidden || this.still.matches) return;
      if (has) plume.animate(BACK, { duration: 240, delay: i * 40, easing: 'ease-out' });
      else plume.animate(SHED, { duration: 300, easing: 'ease-in' });
    });
    this.jumps = left;
  }

  /** Every seed on the ground leaves an empty place, which fills again by the time it bursts. */
  private showSeeds(mines: Mine[], beast: number): void {
    for (const mine of mines) {
      if (this.dropped.includes(mine.id)) continue;
      const free = SEEDS.find((i) => this.dropped[i] === undefined);
      if (free !== undefined) this.dropped[free] = mine.id;
    }
    this.lines.forEach((line, i) => {
      const mine = mines.find(({ id }) => id === this.dropped[i]), core = this.cores[i]!, full = mine ? 1 - Math.max(0, mine.fuse) / MINE.fuse : 1;
      if (!mine) this.dropped[i] = undefined;
      line.classList.toggle('spent', full < 1 && beast > 0.5);
      core.style.opacity = n(beast);
      if (full === 1 && this.full[i]! < 1 && !this.still.matches) core.animate(BACK, { duration: 240, easing: 'ease-out' });
      this.full[i] = full;
    });
  }

  /** The boar's tusks fill up from their roots as he gets ready to charge again. The arrows light up once he is. */
  private showCharge(p: Player, beast: number): void {
    for (const core of this.cores) core.removeAttribute('d');
    const rested = 1 - p.ramCooldown / RAM.cooldown;
    this.charge.setAttribute('d', beast > 0.8 && rested > 0 ? tusksPath(Math.min(1, rested)) : '');
    this.charge.style.opacity = n(THREE.MathUtils.smoothstep(beast, 0.8, 1));
    for (const line of this.lines) line.classList.toggle('spent', beast > 0.5 && rested < 1 && p.ramTime <= 0);
    if (rested === 1 && this.rested < 1 && !this.still.matches) this.charge.animate(BACK.map(({ transform }, i) => ({ transform: i ? transform : 'scale(1.25)' })), { duration: 240, easing: 'ease-out' });
    this.rested = rested;
  }
}

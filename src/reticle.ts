import * as THREE from 'three';
import { gathered } from './render/figure';
import { atPeak, magicColour, skinOf } from './render/palette';
import { EMBER, HUNTERS, MINE, RAM, type HunterId } from './sim/arsenal';
import { aimsDown, jumpsLeft, TICK, type Mine, type Player } from './sim/game';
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
/** How far Bolt's lines move in once auto fire has someone in the crosshair, in pixels. */
const CLOSER = 5;
const HALF = 42; // points along each half of the ring. Three of these steps lead from one corner of the triangle to the next
const { lerp } = THREE.MathUtils;

/** The focal length, in pixels, from which crosshairs are full size: a window about 860 pixels tall. */
const FULL_VIEW = 640;
/** On smaller screens all of a crosshair shrinks with the view, its lines and outlines too, but never to less than this. */
const SMALLEST = 0.65;
const sizeOf = (focal: number) => Math.min(1, Math.max(SMALLEST, focal / FULL_VIEW));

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
    // The ring and its gems keep to a share of the view, as the lines do, so that they stay clear of the first line even at full charge.
    const ring = focal * 0.042 * (1 + charge * 0.15 + more * 0.08);
    return { beast, ring, triangle: 0, gems: ring * (0.15 + charge * 0.03 + more * 0.04), dot: 2 + more, lines: 1, line: [line(90, 2), line(90, 0), line(-270, 1)] };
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
  // They turn over to show that he will dive.
  const down = aimsDown(p) || p.dive !== null;
  const arrow = (i: number): Line => ({ angle: i === 2 ? -270 : 90, distance: 9 - i * (9 + rush * 5) - rush * 9, length: 19 - i * 3.5, width: 3.2 - i * 0.4, turn: down ? 180 : 0, bend: 6.5 - i });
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
const WING = outline((t) => {
  const y = 5 - 17 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62) + 15 * t ** 2.4;
  return [[43 * t, y], [43 * t, y + 1 + 8 * Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.82))]];
});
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

/** Both wings or tusks, filled from their roots to this far along them. */
function filledPath(half: Point[], share: number): string {
  const last = (share * HALF) / 2, whole = Math.floor(last);
  /** A point between two others on the outline, counted from its beginning. */
  const at = (i: number): Point => {
    const [a, b] = [half[Math.floor(i)]!, half[Math.ceil(i)]!];
    return [lerp(a[0], b[0], i % 1), lerp(a[1], b[1], i % 1)];
  };
  const filled = [...half.slice(0, whole + 1), at(last), at(HALF - last), ...half.slice(HALF - whole)];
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
/** A seed, or the boar's charge, is ready again. */
const BACK: Keyframe[] = [{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }];
/** A blade springs this far out from the middle, in pixels, and is drawn this much larger. */
const springTo = (out: number, size: number): Keyframe[] => [
  { opacity: 1, transform: `translateY(${out * 0.45}px) scale(${size * 0.7})` },
  { opacity: 1, transform: `translateY(${out * 1.15}px) scale(${size * 1.25})`, offset: 0.16 },
  { opacity: 1, transform: `translateY(${out}px) scale(${size})`, offset: 0.55 },
  { opacity: 0, transform: `translateY(${out * 1.25}px) scale(${size * 0.8})` },
];
/** The same mark for those who prefer less movement: it stays in place and fades. */
const fadeAt = (out: number, size: number): Keyframe[] => {
  const transform = `translateY(${out}px) scale(${size})`;
  return [{ opacity: 1, transform }, { opacity: 1, transform, offset: 0.5 }, { opacity: 0, transform }];
};
/** Four blades spring out from around the ring: small and quick for a hit, large, red and sharper for a kill. Tusk's are blunt, like his lines. Every other one is mirrored, so that the left side matches the right. */
const BLADES = ['rotate(45)', 'rotate(135)', 'rotate(225)', 'rotate(315)'].map((turn, i) => (i % 2 ? `${turn} scale(-1 1)` : turn));
const LASTS = { hit: 320, kill: 850 };
export type Mark = keyof typeof LASTS;
const CHIP = 'M-4 0L4 0 3 13-3 13Z';
/** One blade of each mark, with the middle of the ring up, how far out it goes and how large it is. Kestrel's kill is a talon: a scale of the toe, and the claw that hooks out of it. */
const SHARDS: Record<HunterId, Record<Mark, { blade: string; out: number; size: number }>> = {
  kestrel: {
    hit: { blade: 'M0 -3Q4.5 7 0 20Q-4.5 7 0 -3Z', out: 28, size: 1 },
    kill: { blade: 'M-4.6 2.2C-7.6 12-6.6 25 11 31C4.4 25 2.4 14 4.4 3.4C1.4.9-1.8.6-4.6 2.2ZM-5-1.4C-1.8-3 2-2.8 5-.6C5.4-4.4 3.6-8.4 0-11C-3.2-8.8-5-5-5-1.4Z', out: 34, size: 1.3 },
  },
  tusk: { hit: { blade: CHIP, out: 28, size: 1 }, kill: { blade: CHIP, out: 42, size: 2.1 } },
};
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
  /** What fills the wings or the tusks. */
  private charge: SVGPathElement;
  /** How full the wings are, from 0 to 1. */
  private lift = 1;
  private rings: SVGPathElement[];
  private gems: SVGPathElement;
  private dot: SVGCircleElement;
  private marks: Record<Mark, SVGPathElement[]>;
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private root: HTMLElement) {
    this.image = svg('svg', '', root);
    this.lines = [0, 1, 2].map(() => svg('path', 'line', this.image));
    this.cores = this.lines.map(() => svg('path', 'core', svg('g', '', this.image)));
    this.rings = ['ring-edge', 'ring'].map((name) => svg('path', name, this.image, { pathLength: 1 }));
    this.charge = svg('path', 'charge', this.image);
    this.gems = svg('path', 'gems', this.image);
    this.dot = svg('circle', 'dot', this.image);
    const blades = (kind: Mark) => BLADES.map((transform) => svg('path', '', svg('g', `mark ${kind}`, this.image, { transform })));
    this.marks = { hit: blades('hit'), kill: blades('kill') };
  }

  /** Marks that you have just hit or defeated someone. */
  mark(kind: Mark, hunter: HunterId): void {
    const { blade: shape, out, size } = SHARDS[hunter][kind];
    // A kill takes the place of the hits that led to it.
    if (kind === 'kill') for (const blade of this.marks.hit) for (const animation of blade.getAnimations()) animation.cancel();
    for (const blade of this.marks[kind]) {
      blade.setAttribute('d', shape);
      for (const animation of blade.getAnimations()) animation.cancel();
      blade.animate((this.still.matches ? fadeAt : springTo)(out, size), { duration: LASTS[kind], easing: 'ease-out' });
    }
  }

  /** `beast` is how far you have turned into your animal, from 0 to 1, and `onEnemy` whether auto fire has someone in its sight. */
  update(p: Player, mines: Mine[], focal: number, beast: number, onEnemy: boolean, dt: number): void {
    this.time += dt;
    const heavy = p.hunter === 'tusk';
    const size = sizeOf(focal);
    this.image.style.scale = n(size);
    const goal = shapeOf(p, focal / size);
    // Bolt's lines close in on them. Ember's stay put, since they mark distances.
    if (onEnemy && p.spell === 'bolt') for (const line of goal.line) line.distance -= CLOSER;
    approach(goal, beastShape(p), beast);
    const shape = (this.shape ??= goal);
    approach(shape, goal, 1 - Math.exp(-dt * 13));

    this.root.classList.toggle('on-enemy', onEnemy);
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
    if (heavy) this.showCharge(p, shape.beast);
    else {
      this.showJumps(p, shape.beast, dt);
      this.showSeeds(mines.filter((mine) => mine.owner === p.id), beast);
    }
  }

  /** The bird's wings are filled with the jumps she has left. They drain from the tips, and fill up again when she lands. */
  private showJumps(p: Player, beast: number, dt: number): void {
    const left = jumpsLeft(p) / HUNTERS[p.hunter].form.jumps;
    this.lift = beast < 0.8 ? left : lerp(left, this.lift, Math.exp(-dt * 16));
    this.charge.setAttribute('d', beast > 0.8 && this.lift > 0.01 ? filledPath(WING, this.lift) : '');
    this.charge.style.opacity = n(THREE.MathUtils.smoothstep(beast, 0.8, 1));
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
    this.charge.setAttribute('d', beast > 0.8 && rested > 0 ? filledPath(TUSK, Math.min(1, rested)) : '');
    this.charge.style.opacity = n(THREE.MathUtils.smoothstep(beast, 0.8, 1));
    for (const line of this.lines) line.classList.toggle('spent', beast > 0.5 && rested < 1 && p.ramTime <= 0);
    if (rested === 1 && this.rested < 1 && !this.still.matches) this.charge.animate(BACK.map(({ transform }, i) => ({ transform: i ? transform : 'scale(1.25)' })), { duration: 240, easing: 'ease-out' });
    this.rested = rested;
  }
}

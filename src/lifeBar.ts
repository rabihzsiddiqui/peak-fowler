import type { HunterId } from './sim/arsenal';
import { n, svg } from './svg';

const RADIUS = 760;
const REACH = 0.36; // how far the bar bends to either side of the middle, in radians
const THICK = 15;
const STEPS = 28; // points along each half
const GHOST_WAIT = 0.35; // seconds before lost health starts to fade from the bar
const GHOST_SPEED = 0.7; // of the whole bar in a second

/** Gives a point on the arch. `along` runs from -1 to 1, and `out` is the distance above its middle line. */
type Arch = (along: number, out: number) => string;

const degrees = (along: number) => (along * REACH * 180) / Math.PI;

/** Half the bar's thickness, which narrows to a point at both tips. */
const half = (along: number, extra = 0) => (THICK / 2) * Math.min(1, (1 - Math.abs(along)) * 5 + 0.12) + extra;

/** A shape around the middle line of the arch, through points given from one side to the other. */
const around = (alongs: number[], at: Arch, half: (along: number) => number) =>
  `M${[...alongs.map((a) => at(a, half(a))), ...[...alongs].reverse().map((a) => at(a, -half(a)))].join('L')}Z`;

/** Draws the parts of a bar. Whatever is given as a function is drawn again each time the arch bends. */
interface Pen {
  at: Arch;
  path(name: string, d: string | (() => string), parent?: Element): void;
  /** A group that stays on one place on the arch, turned with it and by `lean` degrees more. */
  place(along: number, out: number, lean?: number): SVGGElement;
  /** Something that grows out of the bar as you turn into your animal. The later ones, up to 1, follow a little behind. */
  grow(name: string, along: number, out: number, lean: number, d: string, late: number): void;
}

/** How a hunter's bar is made. The life in it is drawn between what lies under it and what lies over it. */
interface Make {
  /** The part of the bar from the middle out to `amount` on both sides. */
  band(at: Arch, amount: number, extra?: number): string;
  /** How far the arch rises at this distance from the middle once you are an animal. */
  bend(along: number): number;
  /** How far the shine is drawn in from the edge of the life. */
  shine: number;
  under(pen: Pen): void;
  over(pen: Pen): void;
}

// ---- Kestrel: a slender gilded arch with feathers and a cut gem, which spreads into the bird's wings ----

const slender = (at: Arch, amount: number, extra = 0) =>
  around(Array.from({ length: STEPS * 2 + 1 }, (_, i) => (i / STEPS - 1) * amount), at, (a) => half(a, extra));

/** Feathers that spread from the gem to one side, resting on the bar. */
function crest(at: Arch, side: number): string {
  return [[0.05, 0.27, 17], [0.045, 0.2, 25], [0.04, 0.13, 32]]
    .map(([from, to, up]) => `M${at(side * from!, 9)}Q${at(side * (from! + 0.02), up!)} ${at(side * to!, up! - 4)}Q${at(side * to! * 0.72, up! - 9)} ${at(side * (from! + 0.03), 9)}Z`)
    .join('');
}

/** A flight feather that hangs straight down, and curves to one side. */
const quill = (length: number, width: number) =>
  `M0-4C${n(-width)} ${n(length * 0.2)} ${n(-width * 1.05)} ${n(length * 0.78)} ${n(width * 0.35)} ${n(length)}C${n(width * 1.15)} ${n(length * 0.7)} ${n(width)} ${n(length * 0.2)} 0-4Z`;

const GILDED: Make = {
  band: slender,
  // Up to the wrist, then down to the tip.
  bend: (along) => 13 * Math.sin(Math.min(1, along * 1.1) * Math.PI) - 4 * along ** 3,
  shine: -5,
  under(pen) {
    // Long feathers that fan out towards the tips, under a row of short ones.
    for (const [name, count, short, long, width] of [['flight', 14, 20, 62, 8.5], ['covert', 12, 13, 25, 7]] as const) {
      for (const side of [-1, 1]) {
        for (let i = count - 1; i >= 0; i--) {
          const t = i / (count - 1), length = short + (long - short) * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) ** 1.6;
          pen.grow(name, side * (0.2 + t * 0.82), -2, side * -(2 + 52 * t ** 1.7), quill(length, side * width), t);
        }
      }
    }
    pen.path('crest', () => crest(pen.at, 1) + crest(pen.at, -1));
    pen.path('frame', () => slender(pen.at, 1.045, 4.5));
    pen.path('trough', () => slender(pen.at, 1.01, 1.4));
  },
  over(pen) {
    const { at } = pen;
    // Notches at every quarter of the way from the tips to the gem.
    for (const along of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) pen.path('notch', () => `M${at(along, THICK / 2 + 3)}L${at(along, -THICK / 2 - 3)}`);
    for (const side of [-1, 1]) pen.path('crest', () => `M${at(side * 1.0, 0)}L${at(side * 1.045, 9)} ${at(side * 1.11, -1)} ${at(side * 1.045, -9)}Z`);
    pen.path('setting', 'M0-27L18 0 0 27-18 0Z');
    pen.path('gem', 'M0-20L13 0 0 20-13 0Z');
    pen.path('facet', 'M0-20L13 0H-13Z');
    pen.path('facet', 'M0-20L5 0 0 20-5 0Z');
  },
};

// ---- Tusk: slabs of stone like his mantle, clamped with bronze, around the ember he wears on his chest. They bristle into the boar's back ----

const SLABS = 4; // on each side
const TROUGH = 8; // half the height of the groove the life lies in
/** How far each slab rises above the bar and hangs below it, from the middle outwards. No two are cut alike. */
const CUT = [[17, 15], [20, 14], [16, 16], [19, 13]] as const;

/** The same arch, but straight between one clamp and the next. */
const straightened = (at: Arch): Arch => (along, out) => {
  const place = Math.min(SLABS - 1, Math.floor(Math.abs(along) * SLABS)), t = Math.abs(along) * SLABS - place;
  const [x1, y1] = at(place / SLABS, out).split(' ').map(Number), [x2, y2] = at((place + 1) / SLABS, out).split(' ').map(Number);
  return `${n(Math.sign(along) * (x1! + (x2! - x1!) * t))} ${n(y1! + (y2! - y1!) * t)}`;
};

const hewn = (at: Arch, amount: number, extra = 0) => {
  const corners = Array.from({ length: SLABS * 2 + 1 }, (_, i) => i / SLABS - 1).filter((a) => Math.abs(a) < amount);
  return around([-amount, ...corners, amount], straightened(at), () => TROUGH + extra);
};

const HEWN: Make = {
  band: hewn,
  // Shoulders hunched, head low.
  bend: (along) => 11 * Math.sin(Math.min(1, along * 1.25) * Math.PI) - 5,
  shine: -4.5,
  under(pen) {
    // The boar's mane rises behind the slabs.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 30; i++) {
        const t = i / 29, long = (30 + ((i * 7) % 5) * 3.5) * (1 - t * 0.45);
        pen.grow(i % 3 ? 'bristle' : 'bristle pale', side * (0.09 + t * 0.88), 9, side * (4 + 38 * t + ((i * 5) % 4) * 4), `M-4 4Q${n(side * -2)} ${n(-long * 0.6)} ${n(side * 5)} ${n(-long)}Q${n(side * 3)} ${n(-long * 0.4)} 4 4Z`, t);
      }
    }
    for (const side of [-1, 1]) {
      CUT.forEach(([up, down], i) => {
        const [from, to] = [(i + 0.03) / SLABS, (i + 0.97) / SLABS], ridge = from + (to - from) * (i % 2 ? 0.35 : 0.6);
        const at = (along: number, out: number) => straightened(pen.at)(side * along, out);
        const next = CUT[i + 1] ?? [12, 9];
        pen.path('stone', () => `M${at(from, up - 3)}L${at(ridge, up + 2)} ${at(to, next[0] - 3)} ${at(to, -next[1] + 2)} ${at(ridge, -down - 1)} ${at(from, -down + 2)}Z`);
        // The upper faces catch the moon, each side of the ridge by a different amount.
        pen.path('lit', () => `M${at(from, up - 3)}L${at(ridge, up + 2)} ${at(ridge, 8)} ${at(from, 8)}Z`);
        pen.path('dim', () => `M${at(from, -8)}L${at(ridge, -8)} ${at(ridge, -down - 1)} ${at(from, -down + 2)}Z`);
      });
    }
    // His own tusks, one long and one broken off. They come from behind the groove, so they never hide what life is left.
    const tusks = pen.place(0, 0);
    tusks.classList.add('tusks');
    pen.path('tusk', 'M12 22C48 30 88 14 90-42C76-16 50-6 14-8Z', tusks);
    pen.path('tusk', 'M-12 22C-40 28-66 18-78-10L-70-13-69-20-60-17C-48-8-32-6-14-8Z', tusks);
    pen.path('grain', 'M26 21C56 21 80 6 87-26M-26 21C-46 21-62 12-71-6', tusks);
    pen.path('trough', () => hewn(pen.at, 1, 1.5));
  },
  over(pen) {
    for (const side of [-1, 1]) {
      for (let i = 1; i <= SLABS; i++) {
        const last = i === SLABS, clamp = svg('g', '', pen.place((side * i) / SLABS, 0), { transform: `scale(${side} 1)` });
        pen.path('bronze', last ? 'M-7-18L7-15 21-3 13 1 20 13 6 12-7 16Z' : 'M-5.5-18L4.5-19 5.5 17-4.5 18Z', clamp);
        for (const up of [-12, 11]) svg('circle', 'rivet', clamp, { cx: last ? 0 : 0.2, cy: last ? up * 0.8 : up, r: 2.1 });
      }
    }
    const corner = (i: number, r: number) => `${n(Math.sin(((i + 0.5) * Math.PI) / 4) * r)} ${n(-Math.cos(((i + 0.5) * Math.PI) / 4) * r)}`;
    const octagon = (r: number) => `M${Array.from({ length: 8 }, (_, i) => corner(i, r)).join('L')}Z`;
    const middle = pen.place(0, 0);
    svg('circle', 'bronze', middle, { r: 28 });
    svg('circle', 'groove', middle, { r: 22.5 });
    for (let i = 0; i < 8; i++) svg('circle', 'rivet', middle, { cx: n(Math.sin((i * Math.PI) / 4) * 25.2), cy: n(-Math.cos((i * Math.PI) / 4) * 25.2), r: 1.7 });
    pen.path('gem', octagon(19), middle);
    pen.path('facet', `M${[7, 0, 1].map((i) => corner(i, 19)).join('L')}L${[1, 0, 7].map((i) => corner(i, 10)).join('L')}Z`, middle);
    pen.path('facet', octagon(10), middle);
  },
};

const MAKES: Record<HunterId, Make> = { kestrel: GILDED, tusk: HEWN };

/**
 * The curved bar at the top of the screen, made for each hunter. It empties from both tips towards the middle, and takes
 * on the shape of their animal along with them.
 */
export class LifeBar {
  private shown = 1;
  private ghost = 1;
  private wait = 0;
  private fill: SVGPathElement;
  private shine: SVGPathElement;
  private lost: SVGPathElement;
  private drawn = '';
  private beast = 0;
  private make: Make;
  /** Draws everything that follows the arch again. */
  private bent: (() => void)[] = [];

  constructor(
    private root: HTMLElement,
    hunter: HunterId,
  ) {
    root.replaceChildren();
    this.make = MAKES[hunter];
    const image = svg('svg', '', root, { viewBox: '-290 -46 580 114' });
    const defs = svg('defs', '', image);
    const gradient = (id: string, stops: [number, string][]) => {
      const el = svg('linearGradient', '', defs, { id, x1: 0, y1: 0, x2: 0, y2: 1 });
      for (const [offset, colour] of stops) svg('stop', '', el, { offset, 'stop-color': colour });
    };
    gradient('gilding', [[0, '#f6e3b4'], [0.45, '#c08f4a'], [1, '#5d3d1c']]);
    gradient('bronze', [[0, '#f0c077'], [0.4, '#a8702f'], [1, '#4a2a12']]);
    gradient('ivory', [[0, '#fff6df'], [0.6, '#d9c39a'], [1, '#8a6d45']]);
    gradient('plume', [[0, '#1b2a96'], [0.45, '#3c4fe2'], [1, '#8a45e6']]);
    const pen = this.pen(image);
    this.make.under(pen);
    this.lost = svg('path', 'lost', image);
    this.fill = svg('path', 'fill', image);
    this.shine = svg('path', 'shine', image);
    this.make.over(pen);
    this.bend(0);
  }

  private at: Arch = (along, out) => {
    const angle = along * REACH, height = RADIUS + out + this.make.bend(Math.abs(along)) * this.beast;
    return `${n(Math.sin(angle) * height)} ${n(RADIUS - Math.cos(angle) * height)}`;
  };

  private pen(image: SVGSVGElement): Pen {
    const follow = (draw: () => void) => {
      this.bent.push(draw);
      draw();
    };
    const place = (along: number, out: number, lean = 0) => {
      const group = svg('g', '', image);
      follow(() => group.setAttribute('transform', `translate(${this.at(along, out)}) rotate(${n(degrees(along) + lean)})`));
      return group;
    };
    return {
      at: this.at,
      place,
      path: (name, d, parent = image) => {
        const path = svg('path', name, parent);
        if (typeof d === 'string') path.setAttribute('d', d);
        else follow(() => path.setAttribute('d', d()));
      },
      grow: (name, along, out, lean, d, late) => {
        svg('path', `wild ${name}`, place(along, out, lean), { d }).style.setProperty('--late', n(late * 0.5));
      },
    };
  }

  private bend(beast: number): void {
    this.beast = beast;
    for (const draw of this.bent) draw();
    this.root.style.setProperty('--beast', n(beast));
    this.root.classList.toggle('beast', beast > 0);
    this.drawn = '';
  }

  /** `beast` is how far you have turned into your animal, from 0 to 1. */
  update(health: number, beast: number, dt: number): void {
    if (beast !== this.beast) this.bend(beast);
    // Lost health goes at once and leaves a pale trace. Healing flows back in.
    if (health < this.shown) {
      this.wait = GHOST_WAIT;
      this.shown = health;
    } else {
      this.shown = Math.min(health, this.shown + dt * 1.6);
    }
    this.wait -= dt;
    if (this.wait <= 0) this.ghost -= dt * GHOST_SPEED;
    this.ghost = Math.max(this.ghost, this.shown);
    const now = `${n(this.shown)},${n(this.ghost)}`;
    if (now === this.drawn) return;
    this.drawn = now;
    const band = (amount: number, extra?: number) => this.make.band(this.at, amount, extra);
    this.fill.setAttribute('d', this.shown > 0 ? band(this.shown) : '');
    this.shine.setAttribute('d', this.shown > 0 ? band(this.shown * 0.97, this.make.shine) : '');
    this.lost.setAttribute('d', this.ghost > this.shown ? band(this.ghost) : '');
    this.root.classList.toggle('low', health <= 0.3);
  }

  /** Fills the bar at once, for a new game. */
  reset(): void {
    this.shown = this.ghost = 1;
  }
}

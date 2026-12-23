import type { HunterId } from './sim/arsenal';
import { n, svg } from './svg';

const RADIUS = 760;
const REACH = 0.36; // how far the bar bends to either side of the middle, in radians
const THICK = 15;
const STEPS = 28; // points along each half
const GHOST_WAIT = 0.35; // seconds before lost health starts to fade from the bar
const GHOST_SPEED = 0.7; // of the whole bar in a second

/** A point on the arch. `along` runs from -1 to 1, and `out` is the distance above its middle line. */
function onArch(along: number, out: number): string {
  const angle = along * REACH;
  return `${n(Math.sin(angle) * (RADIUS + out))} ${n(RADIUS - Math.cos(angle) * (RADIUS + out))}`;
}

/** Half the bar's thickness, which narrows to a point at both tips. */
const half = (along: number, extra = 0) => (THICK / 2) * Math.min(1, (1 - Math.abs(along)) * 5 + 0.12) + extra;

/** A shape around the middle line of the arch, through points given from one side to the other. */
const around = (alongs: number[], at: (along: number, out: number) => string, half: (along: number) => number) =>
  `M${[...alongs.map((a) => at(a, half(a))), ...[...alongs].reverse().map((a) => at(a, -half(a)))].join('L')}Z`;

/** How a hunter's bar is made. The life in it is drawn between what lies under it and what lies over it. */
interface Make {
  /** The part of the bar from the middle out to `amount` on both sides. */
  band(amount: number, extra?: number): string;
  /** How far the shine is drawn in from the edge of the life. */
  shine: number;
  under(image: SVGSVGElement): void;
  over(image: SVGSVGElement): void;
}

// ---- Kestrel: a slender gilded arch with feathers and a cut gem ----

const slender = (amount: number, extra = 0) =>
  around(Array.from({ length: STEPS * 2 + 1 }, (_, i) => (i / STEPS - 1) * amount), onArch, (a) => half(a, extra));

/** Feathers that spread from the gem to one side, resting on the bar. */
function crest(side: number): string {
  return [[0.05, 0.27, 17], [0.045, 0.2, 25], [0.04, 0.13, 32]]
    .map(([from, to, up]) => `M${onArch(side * from!, 9)}Q${onArch(side * (from! + 0.02), up!)} ${onArch(side * to!, up! - 4)}Q${onArch(side * to! * 0.72, up! - 9)} ${onArch(side * (from! + 0.03), 9)}Z`)
    .join('');
}

const GILDED: Make = {
  band: slender,
  shine: -5,
  under(image) {
    svg('path', 'crest', image, { d: crest(1) + crest(-1) });
    svg('path', 'frame', image, { d: slender(1.045, 4.5) });
    svg('path', 'trough', image, { d: slender(1.01, 1.4) });
  },
  over(image) {
    // Notches at every quarter of the way from the tips to the gem.
    for (const along of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) svg('path', 'notch', image, { d: `M${onArch(along, THICK / 2 + 3)}L${onArch(along, -THICK / 2 - 3)}` });
    for (const side of [-1, 1]) svg('path', 'crest', image, { d: `M${onArch(side * 1.0, 0)}L${onArch(side * 1.045, 9)} ${onArch(side * 1.11, -1)} ${onArch(side * 1.045, -9)}Z` });
    svg('path', 'setting', image, { d: 'M0-27L18 0 0 27-18 0Z' });
    svg('path', 'gem', image, { d: 'M0-20L13 0 0 20-13 0Z' });
    svg('path', 'facet', image, { d: 'M0-20L13 0H-13Z' });
    svg('path', 'facet', image, { d: 'M0-20L5 0 0 20-5 0Z' });
  },
};

// ---- Tusk: slabs of stone like his mantle, clamped with bronze, around the ember he wears on his chest ----

const SLABS = 4; // on each side
const TROUGH = 8; // half the height of the groove the life lies in
/** How far each slab rises above the bar and hangs below it, from the middle outwards. No two are cut alike. */
const CUT = [[17, 15], [20, 14], [16, 16], [19, 13]] as const;

/** Like onArch, but straight between one clamp and the next. */
function onSlabs(along: number, out: number): string {
  const place = Math.min(SLABS - 1, Math.floor(Math.abs(along) * SLABS)), t = Math.abs(along) * SLABS - place;
  const [x1, y1] = onArch(place / SLABS, out).split(' ').map(Number), [x2, y2] = onArch((place + 1) / SLABS, out).split(' ').map(Number);
  return `${n(Math.sign(along) * (x1! + (x2! - x1!) * t))} ${n(y1! + (y2! - y1!) * t)}`;
}

const hewn = (amount: number, extra = 0) => {
  const corners = Array.from({ length: SLABS * 2 + 1 }, (_, i) => i / SLABS - 1).filter((a) => Math.abs(a) < amount);
  return around([-amount, ...corners, amount], onSlabs, () => TROUGH + extra);
};

const HEWN: Make = {
  band: hewn,
  shine: -4.5,
  under(image) {
    for (const side of [-1, 1]) {
      CUT.forEach(([up, down], i) => {
        const [from, to] = [(i + 0.03) / SLABS, (i + 0.97) / SLABS], ridge = from + (to - from) * (i % 2 ? 0.35 : 0.6);
        const at = (along: number, out: number) => onSlabs(side * along, out);
        const next = CUT[i + 1] ?? [12, 9];
        svg('path', 'stone', image, { d: `M${at(from, up - 3)}L${at(ridge, up + 2)} ${at(to, next[0] - 3)} ${at(to, -next[1] + 2)} ${at(ridge, -down - 1)} ${at(from, -down + 2)}Z` });
        // The upper faces catch the moon, each side of the ridge by a different amount.
        svg('path', 'lit', image, { d: `M${at(from, up - 3)}L${at(ridge, up + 2)} ${at(ridge, 8)} ${at(from, 8)}Z` });
        svg('path', 'dim', image, { d: `M${at(from, -8)}L${at(ridge, -8)} ${at(ridge, -down - 1)} ${at(from, -down + 2)}Z` });
      });
    }
    // His own tusks, one long and one broken off. They come from behind the groove, so they never hide what life is left.
    svg('path', 'tusk', image, { d: 'M12 22C48 30 88 14 90-42C76-16 50-6 14-8Z' });
    svg('path', 'tusk', image, { d: 'M-12 22C-40 28-66 18-78-10L-70-13-69-20-60-17C-48-8-32-6-14-8Z' });
    svg('path', 'grain', image, { d: 'M26 21C56 21 80 6 87-26M-26 21C-46 21-62 12-71-6' });
    svg('path', 'trough', image, { d: hewn(1, 1.5) });
  },
  over(image) {
    for (const side of [-1, 1]) {
      for (let i = 1; i <= SLABS; i++) {
        const last = i === SLABS, along = (side * i) / SLABS, [x, y] = onArch(along, 0).split(' ').map(Number);
        const clamp = svg('g', '', image, { transform: `translate(${x} ${y}) rotate(${n((along * REACH * 180) / Math.PI)}) scale(${side} 1)` });
        svg('path', 'bronze', clamp, { d: last ? 'M-7-18L7-15 21-3 13 1 20 13 6 12-7 16Z' : 'M-5.5-18L4.5-19 5.5 17-4.5 18Z' });
        for (const up of [-12, 11]) svg('circle', 'rivet', clamp, { cx: last ? 0 : 0.2, cy: last ? up * 0.8 : up, r: 2.1 });
      }
    }
    const corner = (i: number, r: number) => `${n(Math.sin(((i + 0.5) * Math.PI) / 4) * r)} ${n(-Math.cos(((i + 0.5) * Math.PI) / 4) * r)}`;
    const octagon = (r: number) => `M${Array.from({ length: 8 }, (_, i) => corner(i, r)).join('L')}Z`;
    svg('circle', 'bronze', image, { r: 28 });
    svg('circle', 'groove', image, { r: 22.5 });
    for (let i = 0; i < 8; i++) svg('circle', 'rivet', image, { cx: n(Math.sin((i * Math.PI) / 4) * 25.2), cy: n(-Math.cos((i * Math.PI) / 4) * 25.2), r: 1.7 });
    svg('path', 'gem', image, { d: octagon(19) });
    svg('path', 'facet', image, { d: `M${[7, 0, 1].map((i) => corner(i, 19)).join('L')}L${[1, 0, 7].map((i) => corner(i, 10)).join('L')}Z` });
    svg('path', 'facet', image, { d: octagon(10) });
  },
};

const MAKES: Record<HunterId, Make> = { kestrel: GILDED, tusk: HEWN };

/** The curved bar at the top of the screen, made for each hunter. It empties from both tips towards the middle. */
export class LifeBar {
  private shown = 1;
  private ghost = 1;
  private wait = 0;
  private fill: SVGPathElement;
  private shine: SVGPathElement;
  private lost: SVGPathElement;
  private drawn = '';
  private make: Make;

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
    this.make.under(image);
    this.lost = svg('path', 'lost', image);
    this.fill = svg('path', 'fill', image);
    this.shine = svg('path', 'shine', image);
    this.make.over(image);
  }

  update(health: number, dt: number): void {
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
    this.fill.setAttribute('d', this.shown > 0 ? this.make.band(this.shown) : '');
    this.shine.setAttribute('d', this.shown > 0 ? this.make.band(this.shown * 0.97, this.make.shine) : '');
    this.lost.setAttribute('d', this.ghost > this.shown ? this.make.band(this.ghost) : '');
    this.root.classList.toggle('low', health <= 0.3);
  }

  /** Fills the bar at once, for a new game. */
  reset(): void {
    this.shown = this.ghost = 1;
  }
}

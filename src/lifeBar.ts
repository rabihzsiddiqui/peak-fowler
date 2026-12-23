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

/** The part of the arch from the middle out to `amount` on both sides. */
function band(amount: number, extra = 0): string {
  const alongs = Array.from({ length: STEPS * 2 + 1 }, (_, i) => (i / STEPS - 1) * amount);
  const upper = alongs.map((a) => onArch(a, half(a, extra)));
  const lower = alongs.reverse().map((a) => onArch(a, -half(a, extra)));
  return `M${[...upper, ...lower].join('L')}Z`;
}

/** Feathers that spread from the gem to one side, resting on the bar. */
function crest(side: number): string {
  return [[0.05, 0.27, 17], [0.045, 0.2, 25], [0.04, 0.13, 32]]
    .map(([from, to, up]) => `M${onArch(side * from!, 9)}Q${onArch(side * (from! + 0.02), up!)} ${onArch(side * to!, up! - 4)}Q${onArch(side * to! * 0.72, up! - 9)} ${onArch(side * (from! + 0.03), 9)}Z`)
    .join('');
}

/** The curved bar at the top of the screen. It empties from both tips towards the gem in the middle. */
export class LifeBar {
  private shown = 1;
  private ghost = 1;
  private wait = 0;
  private fill: SVGPathElement;
  private shine: SVGPathElement;
  private lost: SVGPathElement;
  private drawn = '';

  constructor(private root: HTMLElement) {
    const image = svg('svg', '', root, { viewBox: '-290 -46 580 114' });
    const defs = svg('defs', '', image);
    const gradient = (id: string, stops: [number, string][]) => {
      const el = svg('linearGradient', '', defs, { id, x1: 0, y1: 0, x2: 0, y2: 1 });
      for (const [offset, colour] of stops) svg('stop', '', el, { offset, 'stop-color': colour });
    };
    gradient('gilding', [[0, '#f6e3b4'], [0.45, '#c08f4a'], [1, '#5d3d1c']]);
    svg('path', 'crest', image, { d: crest(1) + crest(-1) });
    svg('path', 'frame', image, { d: band(1.045, 4.5) });
    svg('path', 'trough', image, { d: band(1.01, 1.4) });
    this.lost = svg('path', 'lost', image);
    this.fill = svg('path', 'fill', image);
    this.shine = svg('path', 'shine', image);
    // Notches at every quarter of the way from the tips to the gem.
    for (const along of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) svg('path', 'notch', image, { d: `M${onArch(along, THICK / 2 + 3)}L${onArch(along, -THICK / 2 - 3)}` });
    for (const side of [-1, 1]) svg('path', 'crest', image, { d: `M${onArch(side * 1.0, 0)}L${onArch(side * 1.045, 9)} ${onArch(side * 1.11, -1)} ${onArch(side * 1.045, -9)}Z` });
    svg('path', 'setting', image, { d: 'M0-27L18 0 0 27-18 0Z' });
    svg('path', 'gem', image, { d: 'M0-20L13 0 0 20-13 0Z' });
    svg('path', 'facet', image, { d: 'M0-20L13 0H-13Z' });
    svg('path', 'facet', image, { d: 'M0-20L5 0 0 20-5 0Z' });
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
    this.fill.setAttribute('d', this.shown > 0 ? band(this.shown) : '');
    this.shine.setAttribute('d', this.shown > 0 ? band(this.shown * 0.97, -5) : '');
    this.lost.setAttribute('d', this.ghost > this.shown ? band(this.ghost) : '');
    this.root.classList.toggle('low', health <= 0.3);
  }

  /** Fills the bar at once, for a new game. */
  reset(): void {
    this.shown = this.ghost = 1;
  }
}

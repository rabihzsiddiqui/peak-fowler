import { GLYPHS } from './glyphs';
import { gathered } from './render/figure';
import { atPeak, css, OVERCHARGED, SPELL_COLOURS } from './render/palette';
import { HUNTERS, MINE, RAM, type HunterId } from './sim/arsenal';
import { chargeable, spellAfter, type Player } from './sim/game';
import { n, svg } from './svg';

// What the phone controls look like. Every button has a shape of its own, so that it can be told apart without reading:
// Kestrel's are gilded, winged and enamelled, and Tusk's are cut from stone, bronze and ivory. They are drawn in a square
// from -50 to 50, and what each one does is in input/touch.ts.

type Art = [name: string, d: string][];

/** Mirrors a path that is given for the right side, so that both sides are drawn. */
const BOTH = ['', 'scale(-1 1)'];

const circle = (r: number) => `M0${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0${-r}Z`;
const polygon = (corners: number, r: number, from = 0) =>
  `M${Array.from({ length: corners }, (_, i) => {
    const angle = ((from + (i * 360) / corners) * Math.PI) / 180;
    return `${n(Math.cos(angle) * r)} ${n(Math.sin(angle) * r)}`;
  }).join('L')}Z`;
const diamond = (r: number) => `M0${-r}L${r} 0 0 ${r}-${r} 0Z`;

/** Two arrows that chase each other around the button that switches spells: slender blades, or blunt with six sides. */
function chase(blunt: boolean): string {
  const at = (degrees: number, out: number) => {
    const fromFlat = ((((degrees % 60) + 60) % 60) - 30) * (Math.PI / 180);
    const r = (blunt ? 40 / Math.cos(fromFlat) : 43) + out, angle = (degrees * Math.PI) / 180;
    return `${n(Math.cos(angle) * r)} ${n(Math.sin(angle) * r)}`;
  };
  const steps = Array.from({ length: 13 }, (_, i) => i / 12), half = (t: number) => (blunt ? 5 : 0.5 + t * 4.5);
  return [0, 180].map((turn) => {
    const from = turn + 8, to = turn + 128, along = (t: number) => from + (to - from) * t;
    const outer = steps.map((t) => at(along(t), half(t))), inner = steps.map((t) => at(along(t), -half(t))).reverse();
    return `M${[...outer, at(to, 13), at(to + 38, 0), at(to, -12), ...inner].join('L')}Z`;
  }).join('');
}

interface Look {
  /** Drawn on both sides, behind the rest. */
  sides: Art;
  body: Art;
  /** Drawn on both sides, on top. */
  studs?: Art;
}

interface Set {
  cast: Look;
  jump: Look;
  form: Look;
  next: Look;
  stick: Look;
  knob: Look;
  /** The outline that fills up around the button to cast with, starting at the top. */
  ring: string;
  arrow: string;
  /** What casting does as an animal. */
  attack: Art;
  /** The thickness of the hand's fingers, on the button that turns you back into a hunter. */
  fingers: number;
}

const KESTREL: Set = {
  // A large round gem in a gilded setting, held by two feathers.
  cast: {
    sides: [['gold', 'M17 47C35 43 48 29 52 8C55 24 50 39 38 47C31 51 23 51 17 47Z'], ['gold', 'M38-36C46-31 52-22 53-10C49-19 43-26 34-31Z']],
    body: [['gold', circle(45)], ['dark', circle(40.5)], ['enamel', circle(33)]],
  },
  // A small shield that points up, with wings.
  jump: {
    sides: [['plume', 'M24 6C38 8 50-2 55-22C46-13 36-14 26-12Z'], ['plume', 'M23 17C35 19 45 13 50 2C42 7 33 5 24 3Z'], ['plume', 'M19 27C29 30 38 26 43 17C35 20 28 18 21 14Z']],
    body: [['gold', 'M0-49L31-16C31 12 21 33 0 47C-21 33-31 12-31-16Z'], ['enamel', 'M0-41L25-13.500C25 10 16 28 0 39C-16 28-25 10-25-13.500Z']],
  },
  // A cut gem.
  form: {
    sides: [['gold', 'M43-8L54 0 43 8Z']],
    body: [['gold', diamond(49)], ['enamel', diamond(41)], ['facet', 'M0-41L41 0H-41Z']],
  },
  // The next spell, with two blades turning around it.
  next: { sides: [], body: [['dark', circle(34)], ['enamel', circle(29)], ['gold', chase(false)]] },
  stick: {
    sides: [['gold', 'M41-7L53 0 41 7 45 0Z']],
    body: [['rim', circle(47)], ['gold', 'M0-53L7-41 0-45-7-41ZM0 53L7 41 0 45-7 41Z']],
  },
  knob: { sides: [], body: [['gold', circle(48)], ['enamel', circle(39)], ['facet', 'M0-39A39 39 0 0 1 39 0H-39A39 39 0 0 1 0-39Z']] },
  ring: circle(36.8),
  arrow: 'M0-27C5-15 12-8 21-3C13-4 6-7 0-12C-6-7-13-4-21-3C-12-8-5-15 0-27ZM0-7C5 4 12 11 20 15C13 14 6 12 0 7C-6 12-13 14-20 15C-12 11-5 4 0-7Z',
  attack: [],
  fingers: 2.5,
};

const TUSK: Set = {
  // A heavy slab with eight sides, held by bronze clamps.
  cast: {
    sides: [],
    body: [['stone', polygon(8, 51, 22.5)], ['lit', 'M-19.500-47H19.500L16-40H-16ZM-47-19.500L-19.500-47-16-40-40-16Z'], ['dark', polygon(8, 42, 22.5)], ['enamel', polygon(8, 34, 22.5)]],
    studs: [['bronze', 'M25-49L49-25 42-18 18-42Z'], ['bronze', 'M25 49L49 25 42 18 18 42Z'], ['rivet', 'M33.500-36.500a3 3 0 1 1 0 6a3 3 0 1 1 0-6ZM33.500 30.500a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z']],
  },
  // A block with a blunt point, bound with his navy strap.
  jump: {
    sides: [],
    body: [['stone', 'M-13-49H13L45-17V43L38 49H-38L-45 43V-17Z'], ['lit', 'M-13-49H13L45-17 38-14 10-42H-10L-38-14-45-17Z'], ['enamel', 'M-10-41H10L37-14V41H-37V-14Z'], ['bronze', 'M-45 25H45V38H-45Z']],
    studs: [['rivet', 'M12 28.500a3 3 0 1 1 0 6a3 3 0 1 1 0-6ZM31 28.500a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z']],
  },
  // A bronze medallion between two tusks.
  form: {
    sides: [['tusk', 'M10 47C36 50 57 31 53-10C51-24 46-33 38-41C42-22 41 0 32 14C26 24 18 31 8 33Z']],
    body: [['bronze', circle(39)], ['enamel', circle(31)]],
  },
  // The next spell on a six-sided stone, with two bronze arrows around it.
  next: { sides: [], body: [['stone', polygon(6, 36)], ['enamel', polygon(6, 29)], ['bronze', chase(true)]] },
  stick: {
    sides: [],
    body: [['rim', polygon(8, 49, 22.5)]],
    studs: [['bronze', 'M39-9H50V9H39Z'], ['rivet', 'M44.500-3a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z']],
  },
  knob: { sides: [], body: [['stone', polygon(8, 50, 22.5)], ['bronze', polygon(8, 41, 22.5)], ['enamel', polygon(8, 29, 22.5)]] },
  ring: polygon(8, 38, -112.5),
  arrow: 'M-7-30H7L27-9V3H18L0-15-18 3H-27V-9ZM0-6L19 13V21H10L0 11-10 21H-19V13Z',
  attack: [
    ['ivory', 'M4 25C22 27 33 13 30-7C29-14 27-19 23-24C23-9 20 4 12 10C9 13 6 14 3 15Z'],
    ['ivory', 'M-4 25C-22 27-33 13-30-7C-29-14-27-19-23-24C-23-9-20 4-12 10C-9 13-6 14-3 15Z'],
    ['sign', 'M0-28L13-13V-5L0-18-13-5V-13ZM0-12L10 0V8L0-3-10 8V0Z'],
  ],
  fingers: 3.7,
};
const SETS: Record<HunterId, Set> = { kestrel: KESTREL, tusk: TUSK };

/** One of the bird's seeds, and where the three of them sit. */
const SEED = 'M0-14C7-6 9 0 9 4.500A9 9 0 0 1-9 4.500C-9 0-7-6 0-14Z';
const SEEDS = ['0-13', '-14 11', '14 11'];
/** An open hand: four fingers and a thumb. */
const HAND = 'M-3.200 2L-4.600-7M0 1.500L0-10M3.200 2L4.500-8.500M6 4.500L8.800-3.500M-4.200 6.500L-9.500 1';
const PALM = 'M-4.800 1.500H7L5.800 8.500 4 12H-2L-4.800 8Z';

export class TouchButtons {
  private cast: HTMLElement;
  private glyph: SVGPathElement;
  private ring: SVGPathElement;
  private next: HTMLElement;
  private nextGlyph: SVGPathElement;
  private seeds: SVGPathElement[] = [];
  private set: Set;
  private drawn = '';

  constructor(
    private root: HTMLElement,
    hunter: HunterId,
  ) {
    this.set = SETS[hunter];
    const { cast, jump, form, next, stick, knob, ring, arrow, attack, fingers } = this.set;
    this.cast = root.querySelector('#fire')!;
    const button = this.art('#fire', cast);
    svg('path', 'track', button, { d: ring });
    this.ring = svg('path', 'ring', button, { d: ring, pathLength: 1 });
    this.glyph = svg('path', 'sign as-hunter', button, { 'fill-rule': 'evenodd', transform: 'scale(1.85)' });
    const wild = svg('g', 'as-animal', button);
    for (const [name, d] of attack) svg('path', name, wild, { d });
    if (HUNTERS[hunter].form.attack === 'mine') this.seeds = SEEDS.map((place) => svg('path', 'seed', wild, { d: SEED, transform: `translate(${place})` }));

    svg('path', 'sign', this.art('#jump', jump), { d: arrow });

    const change = this.art('#form', form);
    svg('path', 'sign as-hunter', change, { d: GLYPHS[hunter], 'fill-rule': 'evenodd', transform: 'scale(1.7)' });
    const hand = svg('g', 'hand as-animal', change, { transform: 'translate(-1 -1) scale(1.7)', 'stroke-width': fingers });
    svg('path', '', hand, { d: HAND });
    svg('path', 'palm', hand, { d: PALM });

    this.next = root.querySelector('#next')!;
    this.nextGlyph = svg('path', 'sign', this.art('#next', next), { 'fill-rule': 'evenodd', transform: 'scale(1.55)' });

    this.art('#stick', stick);
    this.art('#knob', knob);
  }

  /** Draws a button's shape in place of the one it had. */
  private art(id: string, { sides, body, studs = [] }: Look): SVGSVGElement {
    const holder = this.root.querySelector(id)!;
    holder.querySelector(':scope > svg')?.remove();
    const image = svg('svg', '', holder, { viewBox: '-50 -50 100 100', 'aria-hidden': 'true' });
    holder.prepend(image);
    const both = (parts: Art) => {
      for (const transform of BOTH) {
        const side = svg('g', '', image, { transform });
        for (const [name, d] of parts) svg('path', name, side, { d });
      }
    };
    both(sides);
    for (const [name, d] of body) svg('path', name, image, { d });
    both(studs);
    return image;
  }

  /** `beast` says whether you look like your animal by now, and `seeds` how many of the bird's are on the ground. */
  update(p: Player, beast: boolean, seeds: number): void {
    const ram = HUNTERS[p.hunter].form.attack === 'ram';
    // How much of the ring is lit: the charge, or how close Ray or the boar is to being ready again.
    const waiting = beast ? (ram ? 1 - p.ramCooldown / RAM.cooldown : 1) : gathered(p);
    const full = beast ? (ram ? waiting : 0) : chargeable(p) ? p.charge : waiting;
    const peak = !beast && atPeak(p);
    const left = MINE.max - seeds;
    const next = spellAfter(p, 1);
    const now = `${next}${beast}${p.spell}${n(full)}${peak}${left}${waiting < 1}`;
    if (now === this.drawn) return;
    this.drawn = now;

    this.root.classList.toggle('in-form', beast);
    this.root.style.setProperty('--spell', css(SPELL_COLOURS[p.spell]));
    this.glyph.setAttribute('d', GLYPHS[p.spell]);
    this.root.style.setProperty('--next', css(SPELL_COLOURS[next]));
    this.nextGlyph.setAttribute('d', GLYPHS[next]);
    this.next.classList.toggle('idle', next === p.spell);
    this.ring.style.strokeDasharray = `${n(full)} 2`;
    // Some browsers draw a dot for an empty dash.
    this.ring.style.visibility = full > 0.01 ? '' : 'hidden';
    this.ring.style.stroke = peak ? css(OVERCHARGED) : '';
    this.cast.classList.toggle('waiting', waiting < 1 || (beast && !ram && left < 1));
    this.cast.classList.toggle('peak', peak);
    this.seeds.forEach((seed, i) => seed.classList.toggle('spent', i >= left));
  }
}

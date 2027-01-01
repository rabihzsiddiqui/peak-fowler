import { GLYPHS } from './glyphs';
import { css, SPELL_COLOURS } from './render/palette';
import { HUNTERS, SPELL_ORDER, SPELLS, type HunterId } from './sim/arsenal';
import { carries, type Player } from './sim/game';
import { n, svg } from './svg';

const REACH = 60; // from the middle to each corner
const SOCKET = 23;
const RING = 2 * Math.PI * SOCKET;

const at = (degrees: number, distance: number) =>
  `${n(Math.cos((degrees * Math.PI) / 180) * distance)} ${n(Math.sin((degrees * Math.PI) / 180) * distance)}`;

/** A tapered blade along one side of the triangle, bowed outwards a little. */
function edge(from: number): string {
  const middle = from + 60;
  return `M${at(from + 21, 51)}Q${at(middle, 44)} ${at(from + 99, 51)}Q${at(middle, 34)} ${at(from + 21, 51)}Z`;
}

/** A six-sided plate with a flat top. */
const plate = (r: number) => `M${[0, 60, 120, 180, 240, 300].map((a) => at(a, r)).join('L')}Z`;

/** A leather strap along one side of the triangle, and the studs along it. */
function strap(from: number): { band: string; studs: [string, string][] } {
  const [x1, y1] = at(from, REACH).split(' ').map(Number), [x2, y2] = at(from + 120, REACH).split(' ').map(Number);
  const length = Math.hypot(x2! - x1!, y2! - y1!), across = [((y2! - y1!) / length) * 6, (-(x2! - x1!) / length) * 6];
  const on = (t: number, side: number) => `${n(x1! + (x2! - x1!) * t + across[0]! * side)} ${n(y1! + (y2! - y1!) * t + across[1]! * side)}`;
  return { band: `M${on(0.2, 1)}L${on(0.8, 1)} ${on(0.8, -1)} ${on(0.2, -1)}Z`, studs: [0.4, 0.5, 0.6].map((t) => on(t, 0).split(' ') as [string, string]) };
}

/** A triangle with a spell on every corner. It turns to bring the one in use to the right, next to its name. */
export class SpellWheel {
  private wheel: SVGGElement;
  private sockets: { root: SVGGElement; upright: SVGGElement; ring: SVGElement; tab: SVGGElement }[];
  private name = document.createElement('strong');
  private ammo = document.createElement('span');
  private turn = 0;
  private corner = 0;
  private drawn = '';

  constructor(
    private root: HTMLElement,
    hunter: HunterId,
  ) {
    root.replaceChildren();
    const heavy = hunter === 'tusk';
    const image = svg('svg', '', root, { viewBox: '-100 -100 200 200' });
    this.wheel = svg('g', 'wheel', image);
    if (heavy) {
      for (const { band, studs } of [0, 120, 240].map(strap)) {
        svg('path', 'strap', this.wheel, { d: band });
        for (const [cx, cy] of studs) svg('circle', 'rivet', this.wheel, { cx, cy, r: 2 });
      }
    } else svg('path', 'edges', this.wheel, { d: [0, 120, 240].map(edge).join('') });
    this.sockets = SPELL_ORDER.map((id, i) => {
      const place = svg('g', '', this.wheel, { transform: `translate(${at(i * 120, REACH)})` });
      const upright = svg('g', 'upright', place);
      const socket = svg('g', 'socket', upright);
      socket.style.setProperty('--spell', css(SPELL_COLOURS[id]));
      let ring: SVGElement;
      if (heavy) {
        // A block of stone, lit from above, with the spell cut into it.
        svg('path', 'stone', socket, { d: plate(SOCKET + 9) });
        svg('path', 'lit', socket, { d: `M${at(180, SOCKET + 9)}L${at(240, SOCKET + 9)} ${at(300, SOCKET + 9)} ${at(0, SOCKET + 9)} ${at(300, SOCKET + 1)} ${at(240, SOCKET + 1)}Z` });
        svg('path', 'well', socket, { d: plate(SOCKET + 1) });
        ring = svg('path', 'ring', socket, { d: plate(SOCKET), pathLength: RING, 'stroke-dasharray': RING });
      } else {
        svg('circle', 'plate', socket, { r: SOCKET + 3.5 });
        svg('circle', 'well', socket, { r: SOCKET });
        ring = svg('circle', 'ring', socket, { r: SOCKET, 'stroke-dasharray': RING, transform: 'rotate(-90)' });
      }
      svg('path', 'glyph', socket, { d: GLYPHS[id], 'fill-rule': 'evenodd' });
      const tab = svg('g', 'tab', socket);
      svg('path', '', tab, { d: heavy ? 'M-9-38L9-38 7-22-7-22Z' : 'M-8.5-31L0-39.5 8.5-31 0-22.5Z' });
      svg('path', 'key', tab, { transform: `translate(0 ${heavy ? -30 : -31}) scale(0.72)` });
      svg('text', 'key', tab, { y: heavy ? -25.5 : -27 });
      return { root: socket, upright, ring, tab };
    });
    const middle = svg('g', 'beast', image);
    if (heavy) {
      svg('circle', 'bronze', middle, { r: 21 });
      svg('circle', 'plate', middle, { r: 16.5 });
    } else svg('path', 'plate', middle, { d: 'M0-21L21 0 0 21-21 0Z' });
    svg('path', 'glyph', middle, { d: GLYPHS[hunter], 'fill-rule': 'evenodd', transform: 'scale(0.8)' });
    // For Tusk, a tusk that curls in towards the spell.
    svg('path', 'pointer', image, { d: heavy ? 'M106-14C119-5 119 8 105 16C111 7 112-4 106-14Z' : 'M99 0L92-6 94 0 92 6Z' });
    const label = document.createElement('div');
    label.append(this.name, this.ammo);
    root.append(label);
  }

  /** Shows which key or button brings each spell, or nothing for those without one. */
  label(marks: { text?: string; shape?: string }[]): void {
    this.sockets.forEach(({ tab }, i) => {
      const { text = '', shape = '' } = marks[i] ?? {};
      tab.style.display = text || shape ? '' : 'none';
      tab.querySelector('text')!.textContent = text;
      tab.querySelector('text')!.style.fontSize = text.length > 1 ? '10px' : '';
      tab.querySelector('path.key')!.setAttribute('d', shape);
    });
  }

  /** `beast` says whether you look like your animal by now. */
  update(p: Player, beast: boolean): void {
    const { spell: own, form } = HUNTERS[p.hunter];
    const now = `${p.hunter}${beast}${p.spell}${SPELL_ORDER.map((id) => p.ammo[id] ?? 0)}`;
    if (now === this.drawn) return;
    this.drawn = now;

    // Always turn the short way round.
    const corner = SPELL_ORDER.indexOf(p.spell);
    const steps = ((corner - this.corner + 4) % 3) - 1;
    this.corner = corner;
    this.turn -= steps * 120;
    this.wheel.style.transform = `rotate(${this.turn}deg)`;

    SPELL_ORDER.forEach((id, i) => {
      const { root, upright, ring } = this.sockets[i]!;
      upright.style.transform = `rotate(${-this.turn}deg)`;
      root.classList.toggle('current', i === corner);
      root.classList.toggle('missing', !carries(p, id));
      const left = id === own ? 1 : (p.ammo[id] ?? 0) / SPELLS[id].ammo;
      ring.setAttribute('stroke-dashoffset', n(RING * (1 - left)));
    });
    this.root.classList.toggle('in-form', beast);
    this.root.style.setProperty('--spell', css(SPELL_COLOURS[p.spell]));
    this.name.textContent = beast ? form.name : SPELLS[p.spell].name;
    this.ammo.textContent = beast || p.spell === own ? '' : `${p.ammo[p.spell] ?? 0} left`;
  }
}

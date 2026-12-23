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

/** A triangle with a spell on every corner. It turns to bring the one in use to the right, next to its name. */
export class SpellWheel {
  private wheel: SVGGElement;
  private sockets: { root: SVGGElement; upright: SVGGElement; ring: SVGCircleElement }[];
  private beast: SVGPathElement;
  private name = document.createElement('strong');
  private ammo = document.createElement('span');
  private turn = 0;
  private corner = 0;
  private drawn = '';
  private hunter?: HunterId;

  constructor(private root: HTMLElement) {
    const image = svg('svg', '', root, { viewBox: '-100 -100 200 200' });
    this.wheel = svg('g', 'wheel', image);
    svg('path', 'edges', this.wheel, { d: [0, 120, 240].map(edge).join('') });
    this.sockets = SPELL_ORDER.map((id, i) => {
      const place = svg('g', '', this.wheel, { transform: `translate(${at(i * 120, REACH)})` });
      const upright = svg('g', 'upright', place);
      const socket = svg('g', 'socket', upright);
      socket.style.setProperty('--spell', css(SPELL_COLOURS[id]));
      svg('circle', 'plate', socket, { r: SOCKET + 3.5 });
      svg('circle', 'well', socket, { r: SOCKET });
      const ring = svg('circle', 'ring', socket, { r: SOCKET, 'stroke-dasharray': RING, transform: 'rotate(-90)' });
      svg('path', 'glyph', socket, { d: GLYPHS[id], 'fill-rule': 'evenodd' });
      svg('path', 'tab', socket, { d: 'M-8.5-31L0-39.5 8.5-31 0-22.5Z' });
      svg('text', 'key', socket, { y: -27 }).textContent = String(i + 1);
      return { root: socket, upright, ring };
    });
    const middle = svg('g', 'beast', image);
    svg('path', 'plate', middle, { d: 'M0-21L21 0 0 21-21 0Z' });
    this.beast = svg('path', 'glyph', middle, { 'fill-rule': 'evenodd', transform: 'scale(0.8)' });
    svg('path', 'pointer', image, { d: 'M99 0L92-6 94 0 92 6Z' });
    const label = document.createElement('div');
    label.append(this.name, this.ammo);
    root.append(label);
  }

  update(p: Player): void {
    const { spell: own, form } = HUNTERS[p.hunter];
    const now = `${p.hunter}${p.inForm}${p.spell}${SPELL_ORDER.map((id) => p.ammo[id] ?? 0)}`;
    if (now === this.drawn) return;
    this.drawn = now;
    if (this.hunter !== p.hunter) this.beast.setAttribute('d', GLYPHS[(this.hunter = p.hunter)]);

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
    this.root.classList.toggle('in-form', p.inForm);
    this.root.style.setProperty('--spell', css(SPELL_COLOURS[p.spell]));
    this.name.textContent = p.inForm ? form.name : SPELLS[p.spell].name;
    this.ammo.textContent = p.inForm || p.spell === own ? '' : `${p.ammo[p.spell] ?? 0} left`;
  }
}

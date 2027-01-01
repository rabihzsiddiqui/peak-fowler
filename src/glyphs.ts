import type { HunterId, SpellId } from './sim/arsenal';
import { svg } from './svg';

/** Icons drawn in a square from -12 to 12, in one colour. Holes are cut with the even-odd rule. */
export const GLYPHS: Record<SpellId | HunterId, string> = {
  // A ball of light and the wave it pushes ahead of it, both trailing off behind.
  bolt: 'M0-6.3C1.9-8.2 4.6-8.1 6.3-6.3C8.1-4.6 8.2-1.9 6.3 0C3.2 3.2-1.3 3.9-9.8 9.8C-3.9 1.3-3.2-3.2 0-6.3ZM-13 .9C-8.8-5-5.3-8.8-1.6-10.8C2.9-13.3 7.2-12.7 10-10C12.7-7.2 13.3-2.9 10.8 1.6C8.8 5.3 5 8.8-.9 13C3.5 7.8 6.2 4.2 7.9 1C10-2.7 9.9-6 7.9-7.9C6-9.9 2.7-10-1-7.9C-4.2-6.2-7.8-3.5-13 .9Z',
  // A flame around a smaller one.
  ember: 'M1.4-12C2.6-7 9-3.6 8.6 3.6C8.3 8.6 4.4 11.8 0 11.8C-4.6 11.8-8.4 8.6-8.6 3.8C-8.7.6-6.8-1.6-5.4-4.4C-4.6-2.8-3.6-2-2.6-1.6C-2.4-5.6-1.2-9.4 1.4-12ZM.8 0C.2 2.4-3.4 3.8-3.2 7C-3 9 -1.6 10 .2 10C2.2 10 3.8 8.8 3.8 6.6C3.8 4 1.6 2.8.8 0Z',
  // A lance of light with a spark on either side.
  ray: 'M11.6-11.6L2.6 2.2-11.6 11.6-2.2-2.6ZM-6.4-10.4L-5-6.8-1.4-5.4-5-4-6.4-.4-7.8-4-11.4-5.4-7.8-6.8ZM6.4 1.6L7.5 4.5 10.4 5.6 7.5 6.7 6.4 9.6 5.3 6.7 2.4 5.6 5.3 4.5Z',
  // A raised wing.
  kestrel: 'M11.4-11.2C4-11.6-4.6-9-8.4-1.6C-9.8 1.2-10.4 5-11.4 9.4C-8.8 8.2-6.8 6.6-5.4 4.6C-5.8 6.8-6.2 8.4-7 10.4C-3.4 9.2-1 6.8.2 3.8C.2 5.4 0 6.8-.6 8.6C2.8 6.8 4.6 4.2 5 .8C5.4 1.8 5.4 2.8 5.2 4C9.4-.2 11-5 11.4-11.2ZM8-8.4C6.6-4.4 3-1.6-2-1.2C-4.4-1-6-.2-7 1.2C-5.6-4.6.4-8 8-8.4Z',
  // A boar's head from the front.
  tusk: 'M-10.6-11.4C-7.4-11-5.2-9.6-3.8-7.6C-1.4-8.6 1.4-8.6 3.8-7.6C5.2-9.6 7.4-11 10.6-11.4C10.6-8 9.6-5.4 7.4-3.4C8 -1.6 7.8.4 6.8 2.2C8.2 1.6 9.2.2 9.6-1.8C11.4 2.4 9.8 6.6 5.6 7.6L4.4 5.6C4.2 8.8 2.6 11.4 0 11.4C-2.6 11.4-4.2 8.8-4.4 5.6L-5.6 7.6C-9.8 6.6-11.4 2.4-9.6-1.8C-9.2.2-8.2 1.6-6.8 2.2C-7.8.4-8-1.6-7.4-3.4C-9.6-5.4-10.6-8-10.6-11.4ZM-5.4-3.2L-4.4-1.2-1.8-.8C-2.4-2.4-3.6-3.2-5.4-3.2ZM5.4-3.2C3.6-3.2 2.4-2.4 1.8-.8L4.4-1.2ZM-2.4 6.6L-1.2 8.4-.7 6.8ZM2.4 6.6L.7 6.8 1.2 8.4Z',
};

/**
 * The hunters' heads from the side, drawn in the same square from back to front. Every part needs an outline in the colour
 * behind it, which is what sets it apart from the one before. The "gap" shows that colour as well.
 */
export const HEADS: Record<HunterId, [part: 'part' | 'gap', d: string][]> = {
  // Her bob, with its long pointed lock and the two flicks at the back.
  kestrel: [
    ['part', 'M-3 6.5H3.4V12H-4C-3.2 10.4-3 8.6-3 6.5Z'],
    ['part', 'M2-4H7.8C7.7-1.6 7.8-.2 8.3 .9L9.7 3.1 8.4 3.9 8.8 5 8.3 5.9C8.5 7.4 7.8 8.5 6.4 8.5L2 7.4Z'],
    ['part', 'M8.6-3C8.4-8.4 4.4-11.8-.6-11.8C-5-11.8-8-9-8.7-5C-9.4-3.4-10.6-2.4-12-1.8C-10.6-1-9.4-1-8.3-1.3C-8.7.6-9.7 2.2-11.2 3.4C-8.9 3.3-7.2 2.5-6 1.3C-5.7 3.4-4.9 5.5-3.5 7.3L-2.3 5-.5 8 .6 5.4C1.2 7.9 2.3 10 4.1 11.8C5 7.4 5.2 2.2 4.2-3.2C5.6-4.2 7.2-4 8.6-3Z'],
  ],
  // His mane, ear, beard and snout, and a tusk that curls up in front of it.
  tusk: [
    ['part', 'M4.8-6.5C4.6-8.8 3-11-.2-12C.4-11 .4-10.4.2-9.6C-1.8-11.4-4.6-12-7.4-11.2C-6.2-10.6-5.6-9.8-5.4-8.8C-7.8-9.4-10-8.8-11.8-7C-10.4-6.8-9.4-6.2-8.8-5.2C-10.8-4.6-12-3-12.4-.8C-11.2-1.4-10.2-1.4-9.2-1C-10.6.8-10.8 2.8-10 5C-9.4 4-8.6 3.4-7.6 3.2C-8.2 5.4-7.6 7.8-5.8 9.6L0 6Z'],
    ['part', 'M-3.2-6.8C-.6-8.6 2.6-8.6 4.2-6.8L5.2-4.6C7-4.6 8.6-4.2 10-3.6L10.9-4.6C12.7-3 13.2.2 12.2 2.8L10.5 2.9C9.6 4 8.4 4.4 7 4.5L7.3 6.4 5.9 7 6 9.8 3.9 8.9 2 12.2.2 9.2-2.4 11.2-3 7.6-5.2 6.4C-6.4 1.8-6.2-4-3.2-6.8Z'],
    ['part', 'M-3.6-1.6C-6.4-3.4-7.8-6.6-7.2-10.2C-3.8-9.2-1.2-6.6-1-2.8Z'],
    ['part', 'M3.2 6C7.8 7.4 10.6 2.6 8.7-7.2C8.3-2 6.6 2 3 2.6Z'],
    ['gap', 'M1.4-4.2L4.9-3.2 2.8-2Z'],
  ],
};

/** An icon as a picture of its own, for use beside text. */
export function glyphIcon(id: keyof typeof GLYPHS): SVGSVGElement {
  const holder = document.createElement('span');
  const image = svg('svg', 'glyph', holder, { viewBox: '-13 -13 26 26', 'aria-hidden': 'true' });
  svg('path', '', image, { d: GLYPHS[id], 'fill-rule': 'evenodd' });
  return image;
}

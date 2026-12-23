import type { HunterId, SpellId } from './sim/arsenal';
import { svg } from './svg';

/** Icons drawn in a square from -12 to 12, in one colour. Holes are cut with the even-odd rule. */
export const GLYPHS: Record<SpellId | HunterId, string> = {
  // A ball of light with three trails behind it.
  bolt: 'M9.6-9.6A6 6 0 1 1 1.2-1.2A6 6 0 1 1 9.6-9.6ZM7.2-7.2A2.6 2.6 0 1 0 3.6-3.6A2.6 2.6 0 1 0 7.2-7.2ZM-.4 1.6L-11 11 1.6 3.4ZM-1.8-4.4L-10.6 1.4-1.4-1.6ZM4.4 1.8L-1.4 10.8 7 1.2Z',
  // A flame around a smaller one.
  ember: 'M1.4-12C2.6-7 9-3.6 8.6 3.6C8.3 8.6 4.4 11.8 0 11.8C-4.6 11.8-8.4 8.6-8.6 3.8C-8.7.6-6.8-1.6-5.4-4.4C-4.6-2.8-3.6-2-2.6-1.6C-2.4-5.6-1.2-9.4 1.4-12ZM.8 0C.2 2.4-3.4 3.8-3.2 7C-3 9 -1.6 10 .2 10C2.2 10 3.8 8.8 3.8 6.6C3.8 4 1.6 2.8.8 0Z',
  // A lance of light with a spark on either side.
  ray: 'M11.6-11.6L2.6 2.2-11.6 11.6-2.2-2.6ZM-6.4-10.4L-5-6.8-1.4-5.4-5-4-6.4-.4-7.8-4-11.4-5.4-7.8-6.8ZM6.4 1.6L7.5 4.5 10.4 5.6 7.5 6.7 6.4 9.6 5.3 6.7 2.4 5.6 5.3 4.5Z',
  // A raised wing.
  kestrel: 'M11.4-11.2C4-11.6-4.6-9-8.4-1.6C-9.8 1.2-10.4 5-11.4 9.4C-8.8 8.2-6.8 6.6-5.4 4.6C-5.8 6.8-6.2 8.4-7 10.4C-3.4 9.2-1 6.8.2 3.8C.2 5.4 0 6.8-.6 8.6C2.8 6.8 4.6 4.2 5 .8C5.4 1.8 5.4 2.8 5.2 4C9.4-.2 11-5 11.4-11.2ZM8-8.4C6.6-4.4 3-1.6-2-1.2C-4.4-1-6-.2-7 1.2C-5.6-4.6.4-8 8-8.4Z',
  // A boar's head from the front.
  tusk: 'M-10.6-11.4C-7.4-11-5.2-9.6-3.8-7.6C-1.4-8.6 1.4-8.6 3.8-7.6C5.2-9.6 7.4-11 10.6-11.4C10.6-8 9.6-5.4 7.4-3.4C8 -1.6 7.8.4 6.8 2.2C8.2 1.6 9.2.2 9.6-1.8C11.4 2.4 9.8 6.6 5.6 7.6L4.4 5.6C4.2 8.8 2.6 11.4 0 11.4C-2.6 11.4-4.2 8.8-4.4 5.6L-5.6 7.6C-9.8 6.6-11.4 2.4-9.6-1.8C-9.2.2-8.2 1.6-6.8 2.2C-7.8.4-8-1.6-7.4-3.4C-9.6-5.4-10.6-8-10.6-11.4ZM-5.4-3.2L-4.4-1.2-1.8-.8C-2.4-2.4-3.6-3.2-5.4-3.2ZM5.4-3.2C3.6-3.2 2.4-2.4 1.8-.8L4.4-1.2ZM-2.4 6.6L-1.2 8.4-.7 6.8ZM2.4 6.6L.7 6.8 1.2 8.4Z',
};

/** An icon as a picture of its own, for use beside text. */
export function glyphIcon(id: keyof typeof GLYPHS): SVGSVGElement {
  const holder = document.createElement('span');
  const image = svg('svg', 'glyph', holder, { viewBox: '-13 -13 26 26', 'aria-hidden': 'true' });
  svg('path', '', image, { d: GLYPHS[id], 'fill-rule': 'evenodd' });
  return image;
}

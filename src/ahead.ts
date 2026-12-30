export type Way = 'up' | 'down' | 'left' | 'right';
export type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** The box to go to from another one, by its place in the list, or -1. It favours what lies straight ahead over what is nearest. */
export function ahead(from: Box, boxes: Box[], way: Way): number {
  // Turned so that every way is to the right.
  const turn = (b: Box) =>
    way === 'right' ? { near: b.left, far: b.right, low: b.top, high: b.bottom }
    : way === 'left' ? { near: -b.right, far: -b.left, low: b.top, high: b.bottom }
    : way === 'down' ? { near: b.top, far: b.bottom, low: b.left, high: b.right }
    : { near: -b.bottom, far: -b.top, low: b.left, high: b.right };
  const start = turn(from), middle = (start.low + start.high) / 2;
  let best = -1, least = Infinity;
  boxes.forEach((box, i) => {
    const to = turn(box);
    if ((to.near + to.far) / 2 <= (start.near + start.far) / 2 + 1 || to.near < start.far - 6) return;
    const beside = Math.max(0, to.low - start.high, start.low - to.high);
    // Sideways, only what is in the same line counts.
    if (beside && (way === 'left' || way === 'right')) return;
    const off = Math.max(0, to.low - middle, middle - to.high);
    const cost = to.near - start.far + beside * 2 + off * 0.3;
    if (cost < least) [best, least] = [i, cost];
  });
  return best;
}

import { clamp } from '../sim/vec';

// Where the touch controls are and how large, with what the player changed about it. Everything is in CSS pixels, inside the
// part of the screen that is clear of notches. The editor for it is in layoutEditor.ts.

/** The buttons for the right thumb, which can move together. */
export const CLUSTER = ['fire', 'jump', 'form', 'next'] as const;
/** The camera button of the debug views is only there when they are on. It goes along with the cluster. */
export const PIECES = [...CLUSTER, 'camera', 'stick'] as const;
export type Piece = (typeof PIECES)[number];

/** The middle of a control, counted from the lower right corner, or from the lower left for the stick. */
export interface Spot {
  x: number;
  y: number;
  size: number;
}

/** What the player changed. `x` and `y` move the cluster. Those of a piece move it alone, before `scale` spreads everything. */
export interface Layout {
  scale: number;
  x: number;
  y: number;
  pieces: Record<Piece, { x: number; y: number; scale: number }>;
}

/** A phone held sideways and upright each have their own. */
export type Way = 'landscape' | 'portrait';

export interface Area {
  width: number;
  height: number;
}

export const SCALE = { min: 0.6, max: 1.5 };
const SMALLEST = 40; // still easy to hit with a thumb

const LANDSCAPE: Record<Piece, Spot> = {
  fire: { x: 88, y: 92, size: 108 },
  jump: { x: 194, y: 66, size: 68 },
  form: { x: 78, y: 204, size: 64 },
  next: { x: 180, y: 150, size: 58 },
  camera: { x: 136, y: 210, size: 40 },
  stick: { x: 104, y: 92, size: 112 },
};
/** Upright, the buttons are closer together, as the left thumb's stick is next to them. */
const HOME: Record<Way, Record<Piece, Spot>> = {
  landscape: LANDSCAPE,
  portrait: { ...LANDSCAPE, jump: { x: 178, y: 152, size: 68 }, next: { x: 160, y: 234, size: 58 }, camera: { x: 108, y: 264, size: 40 } },
};

export function plainLayout(): Layout {
  return { scale: 1, x: 0, y: 0, pieces: Object.fromEntries(PIECES.map((piece) => [piece, { x: 0, y: 0, scale: 1 }])) as Layout['pieces'] };
}

/** Reads a saved layout, and leaves out whatever makes no sense. */
export function readLayout(saved: unknown): Layout {
  const layout = plainLayout();
  const take = (to: { scale: number; x: number; y: number }, from: Partial<Record<'scale' | 'x' | 'y', unknown>> | null | undefined) => {
    if (Number.isFinite(from?.scale)) to.scale = clamp(from!.scale as number, SCALE.min, SCALE.max);
    for (const key of ['x', 'y'] as const) if (Number.isFinite(from?.[key])) to[key] = from![key] as number;
  };
  const given = saved as Partial<Layout> | null | undefined;
  take(layout, given);
  for (const piece of PIECES) take(layout.pieces[piece], given?.pieces?.[piece]);
  return layout;
}

/** The stick stays in the left half, because that is where a thumb brings it up. */
const reach = (piece: Piece, area: Area) => (piece === 'stick' ? area.width / 2 : area.width);

/** How large a control is, no larger than there is room for. */
function sizeOf(layout: Layout, way: Way, area: Area, piece: Piece): number {
  const wanted = HOME[way][piece].size * layout.scale * layout.pieces[piece].scale;
  return clamp(wanted, SMALLEST, Math.max(SMALLEST, Math.min(reach(piece, area), area.height)));
}

/** Where everything goes on a screen of this size. Nothing ends up past its edges. */
export function placeControls(layout: Layout, way: Way, area: Area): Record<Piece, Spot> {
  const spots = {} as Record<Piece, Spot>;
  for (const piece of PIECES) {
    const home = HOME[way][piece], own = layout.pieces[piece], group = piece === 'stick' ? { x: 0, y: 0 } : layout;
    const size = sizeOf(layout, way, area, piece), half = size / 2;
    spots[piece] = {
      x: clamp((home.x + own.x) * layout.scale + group.x, half, Math.max(half, reach(piece, area) - half)),
      y: clamp((home.y + own.y) * layout.scale + group.y, half, Math.max(half, area.height - half)),
      size,
    };
  }
  return spots;
}

/** Moves the cluster as one, up to the edge of the screen, so that it keeps its shape. */
export function moveCluster(layout: Layout, way: Way, area: Area, dx: number, dy: number): Layout {
  const { scale, pieces } = layout;
  const shift = (axis: 'x' | 'y', length: number, by: number) => {
    let low = Infinity, high = -Infinity;
    for (const piece of CLUSTER) {
      const middle = (HOME[way][piece][axis] + pieces[piece][axis]) * scale, half = sizeOf(layout, way, area, piece) / 2;
      low = Math.min(low, middle - half);
      high = Math.max(high, middle + half);
    }
    return clamp(layout[axis] + by, -low, Math.max(-low, length - high));
  };
  return { ...layout, x: shift('x', area.width, dx), y: shift('y', area.height, dy) };
}

/** Moves one control, and leaves the rest where they are. */
export function movePiece(layout: Layout, way: Way, area: Area, piece: Piece, dx: number, dy: number): Layout {
  const spot = placeControls(layout, way, area)[piece], home = HOME[way][piece], group = piece === 'stick' ? { x: 0, y: 0 } : layout;
  const half = spot.size / 2;
  const x = clamp(spot.x + dx, half, Math.max(half, reach(piece, area) - half)), y = clamp(spot.y + dy, half, Math.max(half, area.height - half));
  const own = { ...layout.pieces[piece], x: (x - group.x) / layout.scale - home.x, y: (y - group.y) / layout.scale - home.y };
  return { ...layout, pieces: { ...layout.pieces, [piece]: own } };
}

/** Resizes everything, spacing included, or only one control. */
export function resize(layout: Layout, way: Way, area: Area, scale: number, piece?: Piece): Layout {
  if (piece) return { ...layout, pieces: { ...layout.pieces, [piece]: { ...layout.pieces[piece], scale } } };
  return moveCluster({ ...layout, scale }, way, area, 0, 0);
}

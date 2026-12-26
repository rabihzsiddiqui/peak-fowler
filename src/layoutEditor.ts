import { $ } from './dom';
import { CLUSTER, moveCluster, movePiece, PIECES, placeControls, plainLayout, resize, type Area, type Layout, type Piece, type Spot, type Way } from './input/layout';

const NAMES: Record<Piece, string> = { fire: 'Cast', jump: 'Jump', form: 'Animal form', next: 'Switch spell', camera: 'Camera', stick: 'Movement stick' };
const EASY = 14; // pixels around a control that still pick it up

/** Puts the touch controls where the player wants them, and lets the player change that: all together, or one by one. */
export class LayoutEditor {
  private open = false;
  /** The control being changed, or undefined for all of them. */
  private piece?: Piece;
  private single = false;
  /** The layout from before the current drag or pull on the slider, so that small steps never add up to an error. */
  private before: Layout;
  private undo?: Layout;
  private finger?: { id: number; x: number; y: number };
  private readonly upright = matchMedia('(orientation: portrait)');

  constructor(private readonly layouts: Record<Way, Layout>, private readonly closed: () => void) {
    this.before = this.layout;
    this.show();
    window.addEventListener('resize', () => {
      this.drop();
      this.undo = undefined;
      this.show();
    });

    const board = $('arrange');
    board.addEventListener('pointerdown', (e) => {
      if (this.finger || (e.target as HTMLElement).closest('#arrange-panel')) return;
      if (this.single) {
        const piece = this.at(e.clientX, e.clientY);
        if (!piece) return;
        this.piece = piece;
      }
      board.setPointerCapture(e.pointerId);
      this.finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.before = this.layout;
      this.show();
    });
    board.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.finger?.id) return;
      // Distances count from the lower right corner, or from the lower left for the stick.
      const dx = (e.clientX - this.finger.x) * (this.piece === 'stick' ? 1 : -1), dy = this.finger.y - e.clientY;
      this.change(this.piece ? movePiece(this.before, this.way, this.area, this.piece, dx, dy) : moveCluster(this.before, this.way, this.area, dx, dy));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      board.addEventListener(type, (e) => {
        if (e.pointerId === this.finger?.id) this.drop();
      });
    }
    board.addEventListener('touchstart', (e) => {
      if (!(e.target as HTMLElement).closest('#arrange-panel')) e.preventDefault();
    }, { passive: false });

    const size = $<HTMLInputElement>('arrange-size');
    size.addEventListener('input', () => this.change(resize(this.before, this.way, this.area, Number(size.value), this.piece)));
    size.addEventListener('change', () => this.drop());
    $('arrange-all').addEventListener('click', () => this.pick(false));
    $('arrange-one').addEventListener('click', () => this.pick(true));
    $('arrange-reset').addEventListener('click', () => {
      const old = this.undo ? undefined : this.layout;
      this.change(this.undo ?? plainLayout());
      this.undo = old;
      this.drop();
    });
    $('arrange-done').addEventListener('click', () => this.close());
  }

  get active(): boolean {
    return this.open;
  }

  start(): void {
    this.open = true;
    this.undo = undefined;
    document.body.classList.remove('paused');
    document.body.classList.add('arranging');
    $('arrange').hidden = false;
    $('arrange-panel').classList.remove('low');
    this.pick(false);
    $('arrange-done').focus({ preventScroll: true });
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.finger = undefined;
    $('arrange').hidden = true;
    document.body.classList.remove('arranging');
    document.body.classList.add('paused');
    this.closed();
  }

  private get way(): Way {
    return this.upright.matches ? 'portrait' : 'landscape';
  }

  private get layout(): Layout {
    return this.layouts[this.way];
  }

  /** The part of the screen that is clear of notches. */
  private get area(): Area {
    const { width, height } = $('safe-area').getBoundingClientRect();
    return { width, height };
  }

  private pick(single: boolean): void {
    this.single = single;
    this.piece = single ? 'fire' : undefined;
    this.drop();
  }

  private change(layout: Layout): void {
    this.layouts[this.way] = layout;
    this.undo = undefined;
    this.show();
  }

  /** Ends a drag or a pull on the slider. */
  private drop(): void {
    this.finger = undefined;
    this.before = this.layout;
    if (this.open) this.clearPanel();
    this.show();
  }

  private at(x: number, y: number): Piece | undefined {
    let best: Piece | undefined, nearest = EASY;
    for (const piece of PIECES) {
      if ($(piece).hidden) continue;
      const box = $(piece).getBoundingClientRect();
      const gap = Math.hypot(x - box.x - box.width / 2, y - box.y - box.height / 2) - box.width / 2;
      if (gap < nearest) [best, nearest] = [piece, gap];
    }
    return best;
  }

  /** Moves the panel to the other end of the screen if it covers more controls where it is, as those could not be picked up. */
  private clearPanel(): void {
    const panel = $('arrange-panel');
    const covered = () => {
      const a = panel.getBoundingClientRect();
      return PIECES.filter((piece) => {
        const b = $(piece).getBoundingClientRect();
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      }).length;
    };
    const here = covered();
    if (!here) return;
    panel.classList.toggle('low');
    if (covered() >= here) panel.classList.toggle('low');
  }

  private show(): void {
    const { area, layout, piece } = this;
    const spots = placeControls(layout, this.way, area);
    for (const id of PIECES) {
      const { x, y, size } = spots[id], style = $(id).style;
      style.setProperty('--x', `${x.toFixed(1)}px`);
      style.setProperty('--y', `${y.toFixed(1)}px`);
      style.setProperty('--size', `${size.toFixed(1)}px`);
    }
    if (!this.open) return;
    $('arrange').classList.toggle('dragging', !!this.finger);

    // A frame around whatever a drag would move.
    const framed: Spot[] = piece ? [spots[piece]] : CLUSTER.map((id) => spots[id]);
    const edge = (side: 1 | -1, axis: 'x' | 'y') => side * Math.max(...framed.map((spot) => side * spot[axis] + spot.size / 2));
    const left = piece === 'stick' ? edge(-1, 'x') : area.width - edge(1, 'x');
    const frame = $('arrange-frame');
    frame.classList.toggle('round', !!piece);
    Object.assign(frame.style, {
      left: `${left}px`, top: `${area.height - edge(1, 'y')}px`, width: `${edge(1, 'x') - edge(-1, 'x')}px`, height: `${edge(1, 'y') - edge(-1, 'y')}px`,
    });

    const scale = piece ? layout.pieces[piece].scale : layout.scale;
    $('arrange-all').setAttribute('aria-checked', String(!this.single));
    $('arrange-one').setAttribute('aria-checked', String(this.single));
    $('arrange-hint').textContent = !piece ? 'Drag anywhere to move the buttons.' : piece === 'stick' ? 'The stick still appears under your thumb.' : 'Drag any control to move it.';
    $('arrange-name').textContent = piece ? NAMES[piece] : 'All controls';
    $('arrange-value').textContent = `${Math.round(scale * 100)}%`;
    $<HTMLInputElement>('arrange-size').value = String(scale);
    $('arrange-reset').textContent = this.undo ? 'Undo reset' : 'Reset';
  }
}

import { ahead, type Way } from './ahead';
import { $ } from './dom';
import type { Stick } from './input/gamepads';
import type { Make } from './input/keycaps';
import { boxOf } from './screen';

const WAYS: Record<string, Way> = { Pad12: 'up', Pad13: 'down', Pad14: 'left', Pad15: 'right' };
/** How far a stick has to be pushed to move on, seconds until it moves on again, and then between each. */
const PUSH = 0.55, WAIT = 0.38, AGAIN = 0.11;
const SCROLL = 900; // pixels a second
/** Seconds after a menu opens in which no button does anything, as you may still be casting and jumping. */
const SETTLE = 0.35;

/** What the menus do for buttons that are not about the item in focus. */
interface Deeds {
  /** The back button. */
  back(): void;
  /** The shoulder buttons. */
  tab(step: 1 | -1): void;
  /** The menu button. */
  start(): void;
  /** Empties what is in focus. */
  clear(item: HTMLElement): void;
}

/** Finds the way around the menus with a controller: the stick or the cross moves on, and the lower button presses. */
export class PadMenu {
  private held?: Way;
  private pushed?: Way;
  private wait = 0;
  private settled = 0;

  constructor(private readonly deeds: Deeds) {}

  /** For when a menu opens under the player's thumbs. */
  open(): void {
    this.settled = SETTLE;
    this.held = this.pushed = undefined;
    this.first()?.focus({ preventScroll: true });
  }

  press(code: string, down: boolean, make: Make): void {
    const way = WAYS[code];
    if (way) {
      if (down) this.go((this.held = way), WAIT);
      else if (this.held === way) this.held = undefined;
      return;
    }
    if (!down || this.settled > 0) return;
    // On Nintendo's controllers, the button on the right says yes and the lower one goes back.
    const [yes, back] = make === 'nintendo' ? ['Pad1', 'Pad0'] : ['Pad0', 'Pad1'];
    if (code === yes) {
      const item = this.item;
      if (item) item.click();
      else this.first()?.click();
    } else if (code === back) this.deeds.back();
    else if (code === 'Pad2' && this.item) this.deeds.clear(this.item);
    else if (code === 'Pad4' || code === 'Pad5') this.deeds.tab(code === 'Pad4' ? -1 : 1);
    else if (code === 'Pad9') this.deeds.start();
  }

  update(dt: number, left: Stick, right: Stick): void {
    this.settled = Math.max(0, this.settled - dt);
    const far = Math.max(Math.abs(left.x), Math.abs(left.y));
    const way: Way | undefined = far < PUSH ? undefined : Math.abs(left.x) > Math.abs(left.y) ? (left.x > 0 ? 'right' : 'left') : left.y > 0 ? 'up' : 'down';
    if (way !== this.pushed) {
      this.pushed = way;
      if (way) this.go(way, WAIT);
    } else if (this.held ?? way) {
      this.wait -= dt;
      if (this.wait <= 0) this.go((this.held ?? way)!, AGAIN);
    }
    if (Math.abs(right.y) < PUSH) return;
    for (const part of this.layer.querySelectorAll<HTMLElement>('.scrolls')) part.scrollTop -= right.y * SCROLL * dt;
  }

  /** Whatever lies on top. */
  private get layer(): HTMLElement {
    const loading = document.getElementById('loading');
    if (loading && !loading.classList.contains('done')) return loading;
    return [$('arrange-panel'), $('remap')].find((part) => part.getClientRects().length) ?? document.querySelector<HTMLElement>('#menu .panel')!;
  }

  /** What is in focus, if it is on top. */
  private get item(): HTMLElement | undefined {
    const item = document.activeElement as HTMLElement | null;
    return item && item !== document.body && this.layer.contains(item) ? item : undefined;
  }

  private first(): HTMLElement | undefined {
    const { layer } = this;
    return layer.querySelector<HTMLElement>('#enter:not(:disabled), #play, #remap-list button:not(:disabled)') ?? this.items[0];
  }

  private get items(): HTMLElement[] {
    return [...this.layer.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter((item) => item.getClientRects().length && getComputedStyle(item).pointerEvents !== 'none');
  }

  private go(way: Way, wait: number): void {
    this.wait = wait;
    const { item } = this;
    if (!item) return this.first()?.focus();
    if (item instanceof HTMLInputElement && item.type === 'range' && (way === 'left' || way === 'right')) {
      if (way === 'right') item.stepUp();
      else item.stepDown();
      for (const type of ['input', 'change']) item.dispatchEvent(new Event(type, { bubbles: true }));
      return;
    }
    const others = this.items.filter((other) => other !== item);
    others[ahead(boxOf(item), others.map(boxOf), way)]?.focus();
  }
}

import { $, element } from './dom';
import { ACTIONS, actionsOf, bind, FIXED, keyCode, plainBinds, refusal, wheelCode, type Action, type Binds, type Bindings, type Kit } from './input/bindings';
import { keycap, learnKey, MAKES, nameOf, type Make } from './input/keycaps';

const PAGES = ['keys', 'pad', 'aim'] as const;
type Page = (typeof PAGES)[number];

/** The screen where players choose what every key and button does, and how a controller aims. */
export class Remap {
  private page: Page = 'keys';
  /** The place that waits for its new key or button. */
  private waiting?: { action: Action; slot: 0 | 1 };
  /** What Reset has just thrown away. */
  private undo: Partial<Record<Kit, Binds>> = {};
  private make: Make = 'xbox';
  private connected = false;

  /** `changed` hears each change, and `closed` that the player is done. */
  constructor(private readonly bindings: Bindings, private readonly changed: () => void, private readonly closed: () => void) {
    for (const page of PAGES) $(`remap-${page}-tab`).addEventListener('click', () => this.show(page));
    $('remap-done').addEventListener('click', () => this.close());
    $('remap-reset').addEventListener('click', () => {
      if (this.page === 'aim') return;
      const kit = this.page, old = this.undo[kit];
      this.undo[kit] = old ? undefined : this.bindings[kit];
      this.bindings[kit] = old ?? plainBinds(kit);
      this.changed();
      this.draw(old ? 'Your own choices are back.' : 'Everything is back to how it was at first.');
    });

    // These come before everything else on the page, as any key or button may be the new one.
    const listen = (type: string, hear: (e: never) => void) => window.addEventListener(type, hear as (e: Event) => void, { capture: true, passive: false });
    listen('keydown', (e: KeyboardEvent) => {
      if (!this.active) return;
      if (!this.waiting) {
        if (e.code === 'Escape') this.swallow(e, () => this.close());
        if (e.code === 'Delete' || e.code === 'Backspace') this.clear(document.activeElement);
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (step && (e.target as Element).matches('#remap-tabs button')) this.turn(step);
        return;
      }
      this.swallow(e);
      if (e.repeat) return;
      learnKey(e.code, e.key);
      if (e.code === 'Escape') return this.cancel();
      if (e.code === 'Delete') return this.take('');
      if (this.page === 'keys') this.take(keyCode(e.code));
    });
    // Letting go of the space bar would press the button that is in focus.
    listen('keyup', (e: KeyboardEvent) => {
      if (this.active && this.swallowed.delete(e.code)) e.preventDefault();
    });
    listen('pointerdown', (e: PointerEvent) => {
      // A finger is no mouse button, and neither is a click on a tab or on Done.
      if (this.waiting && (e.pointerType !== 'mouse' || this.page !== 'keys' || (e.target as Element).closest('#remap-tabs, #remap-foot'))) this.cancel();
    });
    listen('mousedown', (e: MouseEvent) => {
      if (!this.waiting) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.take(`Mouse${e.button}`);
      // The same press must not go on to click on whatever is under the mouse.
      const kinds = ['mouseup', 'click', 'auxclick', 'contextmenu'];
      const stop = (after: Event) => {
        after.preventDefault();
        after.stopImmediatePropagation();
        // The click comes right after the button is let go.
        if (after.type === 'mouseup') setTimeout(() => kinds.forEach((kind) => window.removeEventListener(kind, stop, true)), 50);
      };
      for (const kind of kinds) window.addEventListener(kind, stop, true);
    });
    listen('wheel', (e: WheelEvent) => {
      if (!this.waiting || this.page !== 'keys' || !e.deltaY) return;
      e.preventDefault();
      this.take(wheelCode(e.deltaY));
    });
  }

  private swallowed = new Set<string>();

  private swallow(e: KeyboardEvent, then?: () => void): void {
    e.preventDefault();
    e.stopImmediatePropagation();
    this.swallowed.add(e.code);
    then?.();
  }

  get active(): boolean {
    return !$('remap').hidden;
  }

  /** Opens it, with the page for whatever the player has in their hands. */
  open(kit: Kit): void {
    this.undo = {};
    $('remap').hidden = false;
    document.querySelector<HTMLElement>('#menu .panel')!.inert = true;
    this.show(kit);
    $(`remap-${kit}-tab`).focus({ preventScroll: true });
  }

  close(): void {
    if (!this.active) return;
    this.waiting = undefined;
    $('remap').hidden = true;
    document.querySelector<HTMLElement>('#menu .panel')!.inert = false;
    this.closed();
  }

  /** The next page, or the one before. */
  turn(step: 1 | -1): void {
    this.show(PAGES[(PAGES.indexOf(this.page) + step + PAGES.length) % PAGES.length]!);
    $(`remap-${this.page}-tab`).focus({ preventScroll: true });
  }

  /** Tells which controller is there, as that decides what its buttons are called. */
  controller(make: Make, connected: boolean): void {
    if (make === this.make && connected === this.connected) return;
    this.make = make;
    this.connected = connected;
    if (this.active && !this.waiting) this.draw();
  }

  /** Offers a button of the controller, and answers whether it was wanted here. */
  button(code: string): boolean {
    if (!this.waiting) return false;
    if (code === FIXED.pad || this.page !== 'pad') this.cancel();
    else this.take(code);
    return true;
  }

  /** Empties a place, if that is what is given. */
  clear(item: Element | null): void {
    const { action, slot } = (item as HTMLElement | null)?.dataset ?? {};
    if (!action || this.waiting) return;
    this.waiting = { action: action as Action, slot: Number(slot) as 0 | 1 };
    this.take('');
  }

  private show(page: Page): void {
    this.page = page;
    this.waiting = undefined;
    for (const id of PAGES) {
      $(`remap-${id}-tab`).setAttribute('aria-selected', String(id === page));
      $(`remap-${id}-tab`).tabIndex = id === page ? 0 : -1;
    }
    $('remap-list').hidden = page === 'aim';
    $('remap-aim').hidden = page !== 'aim';
    $('invert-mouse-label').hidden = page !== 'keys';
    $('remap-list').scrollTop = 0;
    this.draw();
  }

  private cancel(): void {
    this.waiting = undefined;
    this.draw();
  }

  private take(code: string): void {
    const kit = this.page as Kit, { action, slot } = this.waiting!;
    const problem = code && refusal(kit, action, code);
    if (problem) return this.say(problem, true);
    const { binds, lost, got } = bind(this.bindings[kit], action, slot, code);
    this.bindings[kit] = binds;
    this.undo[kit] = undefined;
    this.waiting = undefined;
    this.changed();
    const name = (what: string) => nameOf(what, this.make), { name: deed } = ACTIONS[action];
    this.draw(
      !code ? (binds[action].some(Boolean) ? 'Cleared.' : `“${deed}” has nothing on it now.`)
      : !lost ? `${name(code)} is now “${deed}”.`
      : got ? `${name(code)} is now “${deed}”, and “${ACTIONS[lost].name}” went to ${name(got)}.`
      : binds[lost].some(Boolean) ? `${name(code)} is now “${deed}”, no longer “${ACTIONS[lost].name}”.`
      : `${name(code)} is now “${deed}”. “${ACTIONS[lost].name}” has nothing on it now.`,
      !!lost && !binds[lost].some(Boolean),
    );
  }

  private say(text: string, important = false): void {
    $('remap-note').textContent = text;
    $('remap-note').classList.toggle('important', important);
  }

  /** What to do next, unless there is something to tell. */
  private hint(): string {
    if (this.page !== 'keys' && !this.connected) return 'No controller yet. Connect one and press any button on it.';
    if (this.page === 'aim') return `${MAKES[this.make]} connected.`;
    if (this.waiting) {
      const { name } = ACTIONS[this.waiting.action];
      return this.page === 'keys' ? `Press a key or mouse button for “${name}”. Esc cancels, Delete clears it.` : `Press a button on your controller for “${name}”. ${nameOf(FIXED.pad, this.make)} cancels.`;
    }
    return this.page === 'keys' ? 'Select a slot, then press the new key or mouse button.' : `Select a slot, then press the new button. ${nameOf('Pad2', this.make)} clears it.`;
  }

  private draw(told?: string, important = false): void {
    const { page, waiting } = this;
    this.say(told ?? this.hint(), important);
    $('remap-reset').hidden = page === 'aim';
    if (page === 'aim') return;
    $('remap-reset').textContent = this.undo[page] ? 'Undo reset' : 'Reset';

    const list = $('remap-list'), focused = (document.activeElement as HTMLElement | null)?.dataset;
    const place = (action: Action, slot: 0 | 1) => {
      const code = this.bindings[page][action][slot], button = element('button') as HTMLButtonElement;
      button.type = 'button';
      button.dataset.action = action;
      button.dataset.slot = String(slot);
      const wanted = waiting?.action === action && waiting.slot === slot;
      if (wanted) button.append(element('span', '...'));
      else if (code) button.append(keycap(code, this.make));
      button.setAttribute('aria-label', `${ACTIONS[action].name}, ${slot ? 'second' : 'first'}: ${wanted ? 'waiting' : code ? nameOf(code, this.make) : 'empty'}`);
      button.classList.toggle('waiting', wanted);
      button.disabled = code === FIXED[page];
      button.addEventListener('click', () => {
        this.waiting = { action, slot };
        this.draw();
      });
      return button;
    };
    const rows = actionsOf(page).map((action) => {
      const row = element('div', '', 'bind');
      row.append(element('span', ACTIONS[action].name), place(action, 0), place(action, 1));
      row.classList.toggle('bare', !this.bindings[page][action].some(Boolean));
      return row;
    });
    const [first, second] = [element('div'), element('div')], half = Math.floor(rows.length / 2);
    first.append(...rows.slice(0, half));
    second.append(...rows.slice(half));
    list.replaceChildren(first, second);
    // The buttons are new ones, so the focus goes to the one in the same place.
    if (focused?.action) list.querySelector<HTMLElement>(`[data-action='${focused.action}'][data-slot='${focused.slot}']`)?.focus();
  }
}

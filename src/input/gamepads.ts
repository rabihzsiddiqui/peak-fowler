import { makeOf, type Make } from './keycaps';

/** How far a trigger has to be pulled to count as pressed, and how far it may come back before it counts as let go. */
const PRESSED = 0.35, RELEASED = 0.22;
/** An axis counts from the moment it has been near its middle. On odd controllers, some never are. */
const MIDDLE = 0.3;

/** What the browser says about a controller, as far as it matters here. */
export type Reading = Pick<Gamepad, 'index' | 'id' | 'mapping' | 'axes'> & { buttons: readonly Pick<GamepadButton, 'pressed' | 'value'>[] };

export interface Stick {
  x: number;
  /** Up is positive. */
  y: number;
}

/** Takes the dead zone out of a stick, so that it starts from nothing right at its edge and is full at the rim. */
export function readStick(x: number, y: number, deadZone: number): Stick {
  const far = Math.hypot(x, y);
  if (far <= deadZone) return { x: 0, y: 0 };
  // The last bit before the rim counts as full, as worn sticks no longer reach it.
  const full = Math.min(1, (far - deadZone) / (0.96 - deadZone));
  return { x: (x / far) * full, y: (-y / far) * full };
}

/** Follows every controller there is, and reports what the one in use does. */
export class Gamepads {
  readonly left: Stick = { x: 0, y: 0 };
  readonly right: Stick = { x: 0, y: 0 };
  make: Make = 'xbox';
  /** The one that was used last, by its number. */
  private current?: number;
  private down = new Map<number, Set<number>>();
  private awake = new Map<number, boolean[]>();

  /** `pressed` hears every button as it goes down and comes up, and `gone` when the controller in use is unplugged. */
  constructor(private readonly pressed: (code: string, down: boolean) => void, private readonly gone: () => void) {}

  get connected(): boolean {
    return this.current !== undefined;
  }

  /** Takes in one look at all controllers. */
  read(all: readonly (Reading | null)[], deadZone: number): void {
    const here = all.filter((pad): pad is Reading => !!pad && pad.buttons.length >= 4);
    for (const index of [...this.down.keys()]) if (!here.some((pad) => pad.index === index)) this.forget(index);
    for (const pad of here) {
      if (this.current === undefined) this.use(pad);
      this.buttons(pad);
    }
    const pad = here.find(({ index }) => index === this.current);
    if (!pad) return;
    const awake = this.awake.get(pad.index) ?? [];
    this.awake.set(pad.index, awake);
    const axis = (i: number) => {
      const value = pad.axes[i] ?? 0;
      awake[i] ||= Math.abs(value) < MIDDLE;
      return awake[i] ? value : 0;
    };
    Object.assign(this.left, readStick(axis(0), axis(1), deadZone));
    Object.assign(this.right, readStick(axis(2), axis(3), deadZone));
  }

  private buttons(pad: Reading): void {
    const down = this.down.get(pad.index) ?? new Set<number>();
    this.down.set(pad.index, down);
    pad.buttons.forEach((button, i) => {
      // Buttons without a trigger's travel may only say that they are pressed.
      const pull = button.value || Number(button.pressed);
      if (down.has(i) ? pull > RELEASED : pull < PRESSED) return;
      if (down.delete(i)) {
        if (pad.index === this.current) this.pressed(`Pad${i}`, false);
        return;
      }
      down.add(i);
      if (pad.index !== this.current) {
        this.letGo();
        this.use(pad);
      }
      this.pressed(`Pad${i}`, true);
    });
  }

  private use(pad: Reading): void {
    this.current = pad.index;
    this.make = makeOf(pad.id, pad.mapping === 'standard');
  }

  /** Lets go of everything on the controller in use, as another one takes over or it is gone. */
  private letGo(): void {
    for (const i of this.down.get(this.current!) ?? []) this.pressed(`Pad${i}`, false);
    this.left.x = this.left.y = this.right.x = this.right.y = 0;
  }

  private forget(index: number): void {
    if (index === this.current) {
      this.letGo();
      this.current = undefined;
      this.gone();
    }
    this.down.delete(index);
    this.awake.delete(index);
  }
}

/** Every controller, or none where the page may not see them. */
export function readings(): readonly (Gamepad | null)[] {
  try {
    return navigator.getGamepads?.() ?? [];
  } catch {
    return [];
  }
}

/** Calls `look` before every picture, with the seconds since the last one, for as long as there is a controller. */
export function followGamepads(look: (all: readonly (Gamepad | null)[], dt: number) => void): void {
  let last = 0, running = false;
  const run = (now: number) => {
    const all = readings(), dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    look(all, dt);
    running = all.some(Boolean);
    if (running) requestAnimationFrame(run);
  };
  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(run);
  };
  // Browsers only tell of a controller once one of its buttons has been pressed.
  window.addEventListener('gamepadconnected', start);
  if (readings().some(Boolean)) start();
}

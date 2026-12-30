import { SPELL_ORDER, SPELLS, type SpellId } from '../sim/arsenal';

// Which key, mouse button or controller button does what. Everything here is plain data, so tests need no browser.
//
// Keys go by their place on the keyboard (`KeyW`), so the defaults work on every layout. Mouse buttons are `Mouse0` to
// `Mouse15`, the wheel is `WheelUp` and `WheelDown`, and controller buttons are `Pad0` to `Pad31`, in the order of the
// browser's standard layout: https://w3c.github.io/gamepad/#remapping

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'jump' | 'fire' | 'form' | 'next' | 'previous' | SpellId | 'view' | 'turn' | 'menu';

/** What can be bound: the keyboard with the mouse, or a controller. */
export type Kit = 'keys' | 'pad';

/** Up to two for each action. An empty one has nothing in it. */
export type Pair = [string, string];
export type Binds = Record<Action, Pair>;
export type Bindings = Record<Kit, Binds>;

interface Entry {
  name: string;
  keys: Pair;
  /** Left out for what the sticks do. */
  pad?: Pair;
  /** Only makes sense while held, which the wheel can't be. */
  held?: boolean;
}

const spell = (id: SpellId, keys: string, pad: string): Entry => ({ name: SPELLS[id].name, keys: [keys, ''], pad: [pad, ''] });

/** Every action in the order of the list, with what it starts with. */
export const ACTIONS: Record<Action, Entry> = {
  forward: { name: 'Move forward', keys: ['KeyW', 'ArrowUp'], held: true },
  back: { name: 'Move back', keys: ['KeyS', 'ArrowDown'], held: true },
  left: { name: 'Move left', keys: ['KeyA', 'ArrowLeft'], held: true },
  right: { name: 'Move right', keys: ['KeyD', 'ArrowRight'], held: true },
  fire: { name: 'Cast', keys: ['Mouse0', ''], pad: ['Pad7', ''] },
  // The second ones let you jump and change without taking your thumb off the stick you aim with.
  jump: { name: 'Jump', keys: ['Space', ''], pad: ['Pad0', 'Pad4'] },
  form: { name: 'Animal form', keys: ['Shift', 'KeyF'], pad: ['Pad1', 'Pad6'] },
  next: { name: 'Next spell', keys: ['WheelDown', ''], pad: ['Pad5', 'Pad3'] },
  previous: { name: 'Previous spell', keys: ['WheelUp', ''], pad: ['Pad2', ''] },
  bolt: spell('bolt', 'Digit1', 'Pad14'),
  ember: spell('ember', 'Digit2', 'Pad12'),
  ray: spell('ray', 'Digit3', 'Pad15'),
  view: { name: 'See yourself', keys: ['KeyV', ''], pad: ['Pad8', ''] },
  turn: { name: 'Look around', keys: ['KeyC', ''], pad: ['Pad11', ''], held: true },
  menu: { name: 'Menu', keys: ['Escape', ''], pad: ['Pad9', ''] },
};

/** The way back to the menu, which always stays where it is, so that nobody gets stuck. It also cancels a change. */
export const FIXED: Record<Kit, string> = { keys: 'Escape', pad: 'Pad9' };

const EVERY = Object.keys(ACTIONS) as Action[];
export const actionsOf = (kit: Kit): Action[] => EVERY.filter((action) => ACTIONS[action][kit]);

export const plainBinds = (kit: Kit): Binds => Object.fromEntries(EVERY.map((action) => [action, [...(ACTIONS[action][kit] ?? ['', ''])]])) as Binds;
export const plainBindings = (): Bindings => ({ keys: plainBinds('keys'), pad: plainBinds('pad') });

/** What a key or button does. */
export const actionOf = (binds: Binds, code: string): Action | undefined => (code ? EVERY.find((action) => binds[action].includes(code)) : undefined);

/** Both Shift keys are one. */
export const keyCode = (code: string): string => code.replace(/^Shift(Left|Right)$/, 'Shift');
/** What the wheel is called when it turns by `deltaY`. */
export const wheelCode = (deltaY: number): string => (deltaY > 0 ? 'WheelDown' : 'WheelUp');

/** Browsers act on these themselves. Ctrl+W, for one, closes the page in the middle of a match, and no page can stop that. */
const TAKEN = /^(Control|Alt|Meta|OS)(Left|Right)?$|^(ContextMenu|F5|F11|F12|Unidentified|)$/;
const KNOWN: Record<Kit, RegExp> = { keys: /^(?!Pad\d)[A-Z][A-Za-z]{0,20}\d{0,2}$/, pad: /^Pad([0-9]|[12]\d|3[01])$/ };

/** Why a key or button can't be used for something, in words for the player. */
export function refusal(kit: Kit, action: Action, code: string): string | undefined {
  if (TAKEN.test(code)) return 'The browser needs that key for itself. Pick another one.';
  if (!KNOWN[kit].test(code)) return 'That one can’t be used. Pick another one.';
  if (ACTIONS[action].held && code.startsWith('Wheel')) return `The wheel can’t be held down, which “${ACTIONS[action].name}” needs. Pick another one.`;
  return undefined;
}

/**
 * Puts a key or button in one of an action's two places. If it did something else before, the two trade places, so nothing
 * is left without one by accident. `lost` is that other action, and `got` what it has there now.
 */
export function bind(binds: Binds, action: Action, slot: 0 | 1, code: string): { binds: Binds; lost?: Action; got?: string } {
  const next = Object.fromEntries(EVERY.map((a) => [a, [...binds[a]]])) as Binds;
  const lost = code ? actionOf(binds, code) : undefined, old = binds[action][slot];
  next[action][slot] = code;
  if (!lost) return { binds: next };
  const from = binds[lost].indexOf(code), got = lost !== action && ACTIONS[lost].held && old.startsWith('Wheel') ? '' : old;
  if (lost !== action || from !== slot) next[lost][from] = got;
  return lost === action ? { binds: next } : { binds: next, lost, got };
}

/** Bindings from a save, whatever is in it. What it doesn't mention gets its default, unless that is in use already. */
export function readBinds(kit: Kit, saved: unknown): Binds {
  const plain = plainBinds(kit), given = (saved ?? {}) as Partial<Record<Action, unknown>>;
  const used = new Set<string>(), read = {} as Binds;
  const claim = (action: Action, code: unknown) => {
    if (typeof code !== 'string' || !code || used.has(code) || refusal(kit, action, code)) return '';
    used.add(code);
    return code;
  };
  used.add(FIXED[kit]);
  const mentioned = actionsOf(kit).filter((action) => Array.isArray(given[action]));
  for (const action of mentioned) read[action] = (given[action] as unknown[]).slice(0, 2).map((code) => claim(action, code)) as Pair;
  for (const action of EVERY) {
    read[action] ??= plain[action].map((code) => claim(action, code)) as Pair;
    while (read[action].length < 2) read[action].push('');
  }
  read.menu[0] = FIXED[kit];
  return read;
}

/** The spell keys in the order of the spells. */
export const spellKeys = (binds: Binds): string[] => SPELL_ORDER.map((id) => binds[id].find(Boolean) ?? '');

import { svg } from '../svg';

// What keys and buttons are called, and how they look next to text. Controllers differ in what is printed on them, so a
// button's name depends on the make.

export type Make = 'xbox' | 'playstation' | 'nintendo' | 'other';

/** Tells the make from what the browser says about a controller, by its maker's USB number or its name. */
export function makeOf(id: string, standard: boolean): Make {
  if (/054c|dualshock|dualsense|playstation|^wireless controller/i.test(id)) return 'playstation';
  if (/057e|nintendo|joy-con|switch/i.test(id)) return 'nintendo';
  return standard ? 'xbox' : 'other';
}

export const MAKES: Record<Make, string> = { xbox: 'Xbox style controller', playstation: 'PlayStation controller', nintendo: 'Nintendo controller', other: 'Controller' };

const PRINTED: Record<Exclude<Make, 'other'>, string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS'],
  playstation: ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3'],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'LS', 'RS'],
};
const CROSS = ['D-pad up', 'D-pad down', 'D-pad left', 'D-pad right'];
const COLOURS: Record<Exclude<Make, 'other'>, string[]> = {
  xbox: ['#8fd16a', '#f0716c', '#6ea8ff', '#f3cf55'],
  playstation: ['#9db8ff', '#ff8d8d', '#f0a3d6', '#7fe0c0'],
  nintendo: ['#ece6da', '#ece6da', '#ece6da', '#ece6da'],
};
/** The shapes on PlayStation's buttons. */
const SHAPES = ['M-5-5L5 5M5-5L-5 5', 'M0-5.5A5.5 5.5 0 1 1 0 5.5A5.5 5.5 0 1 1 0-5.5Z', 'M-5-5H5V5H-5Z', 'M0-6L5.8 4.4H-5.8Z'];
/** An arrow that points up, down, left or right. */
const ARROWS = ['M0-5L5 3.5H-5Z', 'M0 5L5-3.5H-5Z', 'M-5 0L3.5-5V5Z', 'M5 0L-3.5-5V5Z'];

const NAMES: Record<string, string> = {
  Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', WheelUp: 'Wheel up', WheelDown: 'Wheel down', Escape: 'Esc',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', CapsLock: 'Caps lock', PageUp: 'Page up', PageDown: 'Page down',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '<', Semicolon: ';', Quote: '\'', Backquote: '`', Comma: ',', Period: '.', Slash: '/',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter', NumpadEqual: 'Num =',
};
/** What is printed on this player's own keys, by their place. */
const printed = new Map<string, string>();

/** Learns what a key is called on this keyboard. `KeyW` is a Z on a French one. */
export function learnKey(code: string, key: string): void {
  if (/^(Key|Intl|Bracket|Semicolon|Quote|Backquote|Comma|Period|Slash|Backslash|Minus|Equal)/.test(code) && key.length === 1 && key.trim()) printed.set(code, key.toUpperCase());
}

/** Asks the browser for the whole keyboard. Only some of them answer. */
export async function learnKeyboard(): Promise<void> {
  try {
    const keyboard = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    (await keyboard?.getLayoutMap())?.forEach((key, code) => learnKey(code, key));
  } catch {}
}

const padIndex = (code: string) => Number(/^Pad(\d+)$/.exec(code)?.[1] ?? NaN);

/** The name of a key or button, in words. */
export function nameOf(code: string, make: Make = 'xbox'): string {
  const button = padIndex(code);
  if (!Number.isNaN(button)) {
    if (make === 'other') return `Button ${button + 1}`;
    return PRINTED[make][button] ?? CROSS[button - 12] ?? (button === 17 && make === 'playstation' ? 'Touchpad' : `Button ${button + 1}`);
  }
  const known = printed.get(code) ?? NAMES[code];
  if (known) return known;
  const [, group, rest] = /^(Key|Digit|Mouse|Numpad)(.+)$/.exec(code) ?? [];
  if (group === 'Mouse') return `Mouse ${Number(rest) + 1}`;
  if (group === 'Numpad') return `Num ${rest}`;
  return rest ?? code;
}

/** A small mark for a key or button on the HUD: a letter or two, or a shape. */
export function markOf(code: string, make: Make): { text?: string; shape?: string } {
  const button = padIndex(code);
  if (make !== 'other' && ARROWS[button - 12]) return { shape: ARROWS[button - 12] };
  if (make === 'playstation' && SHAPES[button]) return { text: ['×', 'O', '□', '△'][button] };
  if (/^Arrow/.test(code)) return { shape: ARROWS[['Up', 'Down', 'Left', 'Right'].indexOf(code.slice(5))] };
  if (/^Mouse/.test(code)) return { text: `M${Number(code.slice(5)) + 1}` };
  if (/^Wheel/.test(code)) return { shape: ARROWS[code === 'WheelUp' ? 0 : 1] };
  const name = nameOf(code, make).replace(/^(Num|Button) /, '');
  return code ? { text: name.length > 2 ? name.slice(0, 2) : name } : {};
}

/** A key or button as it looks, for use in text. */
export function keycap(code: string, make: Make = 'xbox'): HTMLElement {
  const cap = document.createElement('kbd'), button = padIndex(code), name = nameOf(code, make);
  if (Number.isNaN(button)) {
    cap.textContent = name;
    return cap;
  }
  cap.className = 'pad-button';
  const round = make !== 'other' && button < 4, arrow = make !== 'other' ? ARROWS[button - 12] : undefined;
  if (!round && !arrow) {
    cap.textContent = name;
    return cap;
  }
  cap.classList.add('drawn');
  cap.setAttribute('role', 'img');
  cap.setAttribute('aria-label', name);
  const image = svg('svg', '', cap, { viewBox: '-13 -13 26 26', 'aria-hidden': 'true' });
  if (arrow) {
    svg('path', 'cross', image, { d: 'M-4-12H4V-4H12V4H4V12H-4V4H-12V-4H-4Z' });
    const [x, y] = [[0, -7.4], [0, 7.4], [-7.4, 0], [7.4, 0]][button - 12]!;
    svg('path', 'point', image, { d: arrow, transform: `translate(${x} ${y}) scale(0.8)` });
    return cap;
  }
  cap.style.setProperty('--button', COLOURS[make as 'xbox'][button]!);
  svg('circle', 'face', image, { r: 11.8 });
  if (make === 'playstation') svg('path', 'shape', image, { d: SHAPES[button]! });
  else svg('text', '', image, { y: 5.2 }).textContent = name;
  return cap;
}

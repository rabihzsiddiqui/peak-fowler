import { WEAPON_ORDER } from '../sim/arsenal';
import type { Action, Controls } from './controls';

const LOOK_SPEED = 0.0022; // radians per mouse count at aim speed 1

const MAX_JUMP = 400; // browsers sometimes report one huge movement as the pointer locks

const KEYS: Record<string, Action> = { Space: 'jump', ShiftLeft: 'form', ShiftRight: 'form', KeyF: 'form' };
const BUTTONS: Record<number, Action> = { 0: 'fire', 2: 'charge' };

/** WASD or arrows to move, mouse to aim, fire and charge, Shift or F for the movement form, 1 to 3 or the wheel for weapons. */
export function setupDesktop(canvas: HTMLCanvasElement, controls: Controls, isPlaying: () => boolean) {
  const keys = new Set<string>();
  let lastWheel = 0;
  const axis = (minus: string[], plus: string[]) =>
    Number(plus.some((k) => keys.has(k))) - Number(minus.some((k) => keys.has(k)));

  function updateMove(): void {
    controls.moveX = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    controls.moveY = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
  }

  window.addEventListener('keydown', (e) => {
    if (!isPlaying() || e.repeat || e.ctrlKey || e.metaKey) return;
    keys.add(e.code);
    const action = KEYS[e.code];
    if (action) {
      e.preventDefault();
      controls.press(action, e.code);
    }
    const slot = /^Digit([1-3])$/.exec(e.code);
    if (slot) controls.select = WEAPON_ORDER[Number(slot[1]) - 1]!;
    updateMove();
  });
  window.addEventListener('keyup', (e) => {
    if (!keys.delete(e.code)) return;
    const action = KEYS[e.code];
    if (action) controls.release(action, e.code);
    updateMove();
  });

  // Some embedded pages refuse to lock the pointer. Aiming then still works until the mouse leaves the page.
  const lock = async () => {
    try {
      await canvas.requestPointerLock();
    } catch {}
  };
  canvas.addEventListener('mousedown', (e) => {
    const action = BUTTONS[e.button];
    if (!isPlaying() || !action) return;
    if (document.pointerLockElement !== canvas) void lock();
    controls.press(action, 'mouse');
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    // A trackpad sends many small steps, so wait between switches.
    if (!isPlaying() || e.timeStamp - lastWheel < 120 || !e.deltaY) return;
    lastWheel = e.timeStamp;
    controls.cycle = Math.sign(e.deltaY);
  }, { passive: false });
  window.addEventListener('mouseup', (e) => {
    const action = BUTTONS[e.button];
    if (action) controls.release(action, 'mouse');
  });
  window.addEventListener('mousemove', (e) => {
    if (Math.hypot(e.movementX, e.movementY) > MAX_JUMP) return;
    if (isPlaying()) controls.look(e.movementX, e.movementY, LOOK_SPEED);
  });

  return { lock, reset: () => keys.clear() };
}

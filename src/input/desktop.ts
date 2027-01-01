import type { DebugCamera } from '../render/debugCamera';
import { actionOf, FIXED, keyCode, wheelCode } from './bindings';
import type { Controls } from './controls';
import { learnKey } from './keycaps';

const LOOK_SPEED = 0.0022; // radians per mouse count at aim speed 1

const MAX_JUMP = 400; // browsers sometimes report one huge movement as the pointer locks

/** The mouse to aim, and whatever the player has put on the keys, the mouse buttons and the wheel (bindings.ts). */
export function setupDesktop(canvas: HTMLCanvasElement, controls: Controls, camera: DebugCamera, isPlaying: () => boolean) {
  let lastWheel = 0;
  const { settings } = controls;
  const find = (code: string) => (code === FIXED.keys ? undefined : actionOf(settings.bindings.keys, code));
  const turning = () => camera.on && controls.holds('turn');

  window.addEventListener('keydown', (e) => {
    if (!e.shiftKey) learnKey(e.code, e.key);
    if (!isPlaying() || e.ctrlKey || e.metaKey) return;
    const code = keyCode(e.code), action = find(code);
    if (!action) return;
    // Tab, for one, would leave the game. A key that is held down says so again and again.
    e.preventDefault();
    if (!e.repeat) controls.press(action, code);
  });
  window.addEventListener('keyup', (e) => {
    const code = keyCode(e.code), action = find(code);
    if (action) controls.release(action, code);
  });

  // Some embedded pages refuse to lock the pointer. Aiming then still works until the mouse leaves the page.
  const lock = async () => {
    try {
      await canvas.requestPointerLock();
    } catch {}
  };
  canvas.addEventListener('mousedown', (e) => {
    if (!isPlaying()) return;
    if (document.pointerLockElement !== canvas) void lock();
    // The other buttons scroll the page or go back to the one before.
    if (e.button) e.preventDefault();
    const code = `Mouse${e.button}`, action = find(code);
    if (action) controls.press(action, code);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!isPlaying() || !e.deltaY) return;
    if (turning()) return camera.zoom(e.deltaY);
    // A trackpad sends many small steps, so wait between switches.
    if (e.timeStamp - lastWheel < 120) return;
    lastWheel = e.timeStamp;
    const code = wheelCode(e.deltaY), action = find(code);
    if (!action) return;
    controls.press(action, code);
    controls.release(action, code);
  }, { passive: false });
  window.addEventListener('mouseup', (e) => {
    if (e.button && isPlaying()) e.preventDefault();
    const code = `Mouse${e.button}`, action = find(code);
    if (action) controls.release(action, code);
  });
  window.addEventListener('mousemove', (e) => {
    if (Math.hypot(e.movementX, e.movementY) > MAX_JUMP) return;
    if (!isPlaying()) return;
    if (turning()) camera.swing(e.movementX, e.movementY);
    else controls.look(e.movementX, settings.invertMouse ? -e.movementY : e.movementY, LOOK_SPEED);
  });

  return { lock };
}

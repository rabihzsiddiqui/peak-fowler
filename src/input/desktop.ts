import type { Controls } from './controls';

const LOOK_SPEED = 0.0022; // radians per mouse count at aim speed 1

const MAX_JUMP = 400; // browsers sometimes report one huge movement as the pointer locks

/** WASD or arrows to move, mouse to aim and fire, space to jump. */
export function setupDesktop(canvas: HTMLCanvasElement, controls: Controls, isPlaying: () => boolean) {
  const keys = new Set<string>();
  const axis = (minus: string[], plus: string[]) =>
    Number(plus.some((k) => keys.has(k))) - Number(minus.some((k) => keys.has(k)));

  function updateMove(): void {
    controls.moveX = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    controls.moveY = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
  }

  window.addEventListener('keydown', (e) => {
    if (!isPlaying() || e.repeat || e.ctrlKey || e.metaKey) return;
    keys.add(e.code);
    if (e.code === 'Space') {
      e.preventDefault();
      controls.press('jump', 'key');
    }
    updateMove();
  });
  window.addEventListener('keyup', (e) => {
    if (!keys.delete(e.code)) return;
    if (e.code === 'Space') controls.release('jump', 'key');
    updateMove();
  });

  // Some embedded pages refuse to lock the pointer. Aiming then still works until the mouse leaves the page.
  const lock = async () => {
    try {
      await canvas.requestPointerLock();
    } catch {}
  };
  canvas.addEventListener('mousedown', (e) => {
    if (!isPlaying() || e.button !== 0) return;
    if (document.pointerLockElement !== canvas) void lock();
    controls.press('fire', 'mouse');
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) controls.release('fire', 'mouse');
  });
  window.addEventListener('mousemove', (e) => {
    if (Math.hypot(e.movementX, e.movementY) > MAX_JUMP) return;
    if (isPlaying()) controls.look(e.movementX, e.movementY, LOOK_SPEED);
  });

  return { lock, reset: () => keys.clear() };
}

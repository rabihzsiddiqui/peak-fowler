import type { Action, Controls } from './controls';

const STICK_RADIUS = 52;
const DEAD_ZONE = 6;
const LOOK_SPEED = 0.0055; // radians per CSS pixel at aim speed 1

interface Finger {
  role: 'move' | 'look';
  action?: Action;
  button?: HTMLElement;
  x: number;
  y: number;
}

/** Left half: a stick that appears under the thumb. Right half: drag to aim, including from a button. */
export function setupTouch(layer: HTMLElement, controls: Controls): { reset(): void } {
  const stick = layer.querySelector<HTMLElement>('#stick')!;
  const knob = layer.querySelector<HTMLElement>('#knob')!;
  const fingers = new Map<number, Finger>();

  function moveStick(finger: Finger, x: number, y: number): void {
    let dx = x - finger.x, dy = y - finger.y;
    const distance = Math.hypot(dx, dy);
    if (distance > STICK_RADIUS) {
      // Drag the stick along, so changing direction never needs a long way back.
      const extra = 1 - STICK_RADIUS / distance;
      finger.x += dx * extra;
      finger.y += dy * extra;
      dx = x - finger.x;
      dy = y - finger.y;
    }
    const strength = Math.max(0, Math.min(distance, STICK_RADIUS) - DEAD_ZONE) / (STICK_RADIUS - DEAD_ZONE);
    const length = Math.hypot(dx, dy) || 1;
    controls.moveX = (dx / length) * strength;
    controls.moveY = (-dy / length) * strength;
    stick.style.left = `${finger.x}px`;
    stick.style.top = `${finger.y}px`;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function restStick(): void {
    controls.moveX = controls.moveY = 0;
    stick.classList.remove('active');
    stick.removeAttribute('style');
    knob.removeAttribute('style');
  }

  function lift(id: number): void {
    const finger = fingers.get(id);
    if (!finger) return;
    fingers.delete(id);
    if (finger.role === 'move') restStick();
    if (finger.action) controls.release(finger.action, `touch${id}`);
    finger.button?.classList.remove('down');
  }

  layer.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    layer.setPointerCapture(e.pointerId);
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action]') ?? undefined;
    const wanted = button?.dataset.action;
    if (wanted === 'cycle') controls.cycle = 1;
    const action = wanted === 'cycle' ? undefined : (wanted as Action | undefined);
    const moving = [...fingers.values()].some((f) => f.role === 'move');
    const role = !button && !moving && e.clientX < layer.clientWidth / 2 ? 'move' : 'look';
    const finger: Finger = { role, action, button, x: e.clientX, y: e.clientY };
    fingers.set(e.pointerId, finger);
    if (action) controls.press(action, `touch${e.pointerId}`);
    button?.classList.add('down');
    if (role === 'move') {
      stick.classList.add('active');
      moveStick(finger, e.clientX, e.clientY);
    }
  });

  layer.addEventListener('pointermove', (e) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    if (finger.role === 'move') {
      moveStick(finger, e.clientX, e.clientY);
      return;
    }
    controls.look(e.clientX - finger.x, e.clientY - finger.y, LOOK_SPEED * controls.touchSlowdown);
    finger.x = e.clientX;
    finger.y = e.clientY;
  });

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    layer.addEventListener(type, (e) => lift(e.pointerId));
  }
  // Stops iOS from zooming, selecting or showing the magnifier.
  layer.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  return {
    reset() {
      for (const id of [...fingers.keys()]) lift(id);
      restStick();
    },
  };
}

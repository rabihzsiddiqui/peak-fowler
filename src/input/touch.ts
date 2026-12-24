import type { Action, Controls } from './controls';

const STICK_RADIUS = 52;
const DEAD_ZONE = 6;
const LOOK_SPEED = 0.0055; // radians per CSS pixel at aim speed 1

interface Finger {
  /** `tap` does nothing more once it has landed. */
  role: 'move' | 'look' | 'tap';
  action?: Action;
  button?: HTMLElement;
  x: number;
  y: number;
}

/**
 * Left half: a stick that appears under the thumb and stays there until the thumb lands somewhere else. Right half: drag to
 * aim, also from a button while holding it. Spells switch with a button next to the right thumb, or on the triangle on the left.
 */
export function setupTouch(layer: HTMLElement, controls: Controls): { reset(): void } {
  const stick = layer.querySelector<HTMLElement>('#stick')!;
  const knob = layer.querySelector<HTMLElement>('#knob')!;
  const fingers = new Map<number, Finger>();

  function moveStick(finger: Finger, x: number, y: number): void {
    const dx = x - finger.x, dy = y - finger.y;
    const distance = Math.hypot(dx, dy) || 1;
    // Past the edge, the knob waits at the rim in the thumb's direction.
    const reach = Math.min(distance, STICK_RADIUS);
    const strength = Math.max(0, reach - DEAD_ZONE) / (STICK_RADIUS - DEAD_ZONE);
    controls.moveX = (dx / distance) * strength;
    controls.moveY = (-dy / distance) * strength;
    stick.style.left = `${finger.x}px`;
    stick.style.top = `${finger.y}px`;
    knob.style.transform = `translate(${(dx / distance) * reach}px, ${(dy / distance) * reach}px)`;
  }

  /** The triangle turns either way, so its upper half brings the upper spell and its lower half the lower one. */
  function switchSpell(triangle: HTMLElement, y: number): void {
    const { top, height } = triangle.getBoundingClientRect();
    controls.cycle = y < top + height / 2 ? -1 : 1;
  }

  function restStick(): void {
    controls.moveX = controls.moveY = 0;
    stick.classList.remove('active');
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
    const wanted = button?.dataset.action, switching = wanted === 'switch';
    if (switching) switchSpell(button!, e.clientY);
    if (wanted === 'next') controls.cycle = 1;
    const action = switching || wanted === 'next' ? undefined : (wanted as Action | undefined);
    const moving = [...fingers.values()].some((f) => f.role === 'move');
    const role = switching ? 'tap' : !button && !moving && e.clientX < layer.clientWidth / 2 ? 'move' : 'look';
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
    if (finger.role === 'tap') return;
    controls.look(e.clientX - finger.x, e.clientY - finger.y, LOOK_SPEED * controls.touchSlowdown);
    controls.aimedByTouch();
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
      // Back to the corner, as the screen may have been turned.
      stick.removeAttribute('style');
    },
  };
}

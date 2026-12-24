import type { Action, Controls } from './controls';

const STICK_RADIUS = 52;
const DEAD_ZONE = 6;
const LOOK_SPEED = 0.0055; // radians per CSS pixel at aim speed 1

interface Finger {
  /** `steer` aims with a button that has turned into a joystick. */
  role: 'move' | 'look' | 'steer';
  action?: Action;
  button?: HTMLElement;
  x: number;
  y: number;
}

/** How far a stick is pushed from where the thumb landed, at most 1, and where that puts its knob in pixels. */
function push(finger: Finger, x: number, y: number) {
  const dx = x - finger.x, dy = y - finger.y;
  const distance = Math.hypot(dx, dy) || 1;
  // Past the edge, the knob waits at the rim in the thumb's direction.
  const reach = Math.min(distance, STICK_RADIUS);
  const strength = Math.max(0, reach - DEAD_ZONE) / (STICK_RADIUS - DEAD_ZONE);
  return { right: (dx / distance) * strength, down: (dy / distance) * strength, knob: `translate(${(dx / distance) * reach}px, ${(dy / distance) * reach}px)` };
}

/**
 * Left half: a stick that appears under the thumb and stays there until the thumb lands somewhere else. Right half: drag to
 * aim, including from a button. With auto fire, two of the buttons turn into sticks to aim with instead.
 */
export function setupTouch(layer: HTMLElement, controls: Controls): { reset(): void } {
  const stick = layer.querySelector<HTMLElement>('#stick')!;
  const knob = layer.querySelector<HTMLElement>('#knob')!;
  const fingers = new Map<number, Finger>();

  function moveStick(finger: Finger, x: number, y: number): void {
    const { right, down, knob: place } = push(finger, x, y);
    controls.moveX = right;
    controls.moveY = -down;
    stick.style.left = `${finger.x}px`;
    stick.style.top = `${finger.y}px`;
    knob.style.transform = place;
  }

  function steer(finger: Finger, x: number, y: number): void {
    const { right, down, knob: place } = push(finger, x, y);
    controls.pushX = right;
    controls.pushY = down;
    finger.button!.querySelector('i')!.style.transform = place;
  }

  /** Turns a button into a joystick, right where the thumb is. */
  function unfold(finger: Finger, joystick: 'aim' | 'charge'): void {
    // Only one at a time: with two thumbs on them, the last one aims.
    for (const [id, other] of fingers) if (other.role === 'steer') lift(id);
    const { left, top, width, height } = finger.button!.getBoundingClientRect();
    finger.button!.style.translate = `calc(50% + ${finger.x - left - width / 2}px) calc(50% + ${finger.y - top - height / 2}px)`;
    controls.joystick = joystick;
    steer(finger, finger.x, finger.y);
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
    if (finger.role === 'steer') {
      controls.pushX = controls.pushY = 0;
      controls.joystick = null;
      finger.button!.style.translate = '';
      finger.button!.querySelector('i')!.style.transform = '';
    }
    if (finger.action) controls.release(finger.action, `touch${id}`);
    finger.button?.classList.remove('down');
  }

  layer.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    layer.setPointerCapture(e.pointerId);
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action]') ?? undefined;
    const wanted = button?.dataset.action;
    if (wanted === 'cycle') controls.cycle = 1;
    const joystick = wanted === 'aim' || wanted === 'charge' ? wanted : undefined;
    const action = joystick || wanted === 'cycle' ? undefined : (wanted as Action | undefined);
    const moving = [...fingers.values()].some((f) => f.role === 'move');
    const role = joystick ? 'steer' : !button && !moving && e.clientX < layer.clientWidth / 2 ? 'move' : 'look';
    const finger: Finger = { role, action, button, x: e.clientX, y: e.clientY };
    if (joystick) unfold(finger, joystick);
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
    if (finger.role === 'steer') {
      steer(finger, e.clientX, e.clientY);
      return;
    }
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

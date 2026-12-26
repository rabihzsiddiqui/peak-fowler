import type { DebugCamera } from '../render/debugCamera';
import type { Action, Controls } from './controls';

const STICK_RADIUS = 52 / 112; // of the stick's own size, which players can change
const DEAD_ZONE = 6;
const TAP = 8; // pixels a thumb may slip and still tap the camera button
const HOLD = 0.2; // seconds until holding the camera button turns it into a stick
const CAMERA_REACH = 32;
const CAMERA_TURN = 480; // how far the stick turns the camera in a second, as pixels of dragging
const PINCH_SPEED = 4;
const LOOK_SPEED = 0.0055; // radians per CSS pixel at aim speed 1

interface Finger {
  /** `tap` does nothing more once it has landed. `view` is on the camera button of the debug views. */
  role: 'move' | 'look' | 'tap' | 'view';
  action?: Action;
  button?: HTMLElement;
  x: number;
  y: number;
  /** How long the camera button has been held. */
  held?: number;
}

/**
 * Left half: a stick that appears under the thumb and stays there until the thumb lands somewhere else. Right half: drag to
 * aim, also from a button while holding it. Spells switch with a button next to the right thumb, or on the triangle on the left.
 */
export function setupTouch(layer: HTMLElement, controls: Controls, camera: DebugCamera): { reset(): void; turnCamera(dt: number): void } {
  const stick = layer.querySelector<HTMLElement>('#stick')!;
  const knob = layer.querySelector<HTMLElement>('#knob')!;
  const fingers = new Map<number, Finger>();
  let radius = 0;

  const lens = layer.querySelector<HTMLElement>('#camera')!;
  const grip = layer.querySelector<HTMLElement>('#camera-grip')!;
  /** Where the camera's stick is pushed, from -1 to 1. */
  const push = { x: 0, y: 0 };

  function moveStick(finger: Finger, x: number, y: number): void {
    const dx = x - finger.x, dy = y - finger.y;
    const distance = Math.hypot(dx, dy) || 1;
    // Past the edge, the knob waits at the rim in the thumb's direction.
    const reach = Math.min(distance, radius);
    const strength = Math.max(0, reach - DEAD_ZONE) / (radius - DEAD_ZONE);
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

  /** With someone in view from outside, two fingers on the right half zoom instead of aiming. */
  function pinch(finger: Finger, x: number, y: number): boolean {
    if (!camera.on || finger.action) return false;
    const other = [...fingers.values()].find((f) => f !== finger && f.role === 'look' && !f.action);
    if (!other) return false;
    camera.zoom((Math.hypot(finger.x - other.x, finger.y - other.y) - Math.hypot(x - other.x, y - other.y)) * PINCH_SPEED);
    return true;
  }

  /** From here on, the camera button is a stick. With no view from outside yet, it starts one. */
  function holdCamera(finger: Finger): void {
    finger.held = HOLD;
    lens.classList.add('held');
    if (!camera.on) camera.next();
  }

  function pushCamera(dx: number, dy: number): void {
    const distance = Math.hypot(dx, dy) || 1, reach = Math.min(distance, CAMERA_REACH);
    const strength = Math.max(0, reach - DEAD_ZONE) / (CAMERA_REACH - DEAD_ZONE);
    push.x = (dx / distance) * strength;
    push.y = (dy / distance) * strength;
    grip.style.transform = `translate(${(dx / distance) * reach}px, ${(dy / distance) * reach}px)`;
  }

  function restCamera(): void {
    push.x = push.y = 0;
    lens.classList.remove('held');
    grip.removeAttribute('style');
  }

  function lift(id: number): void {
    const finger = fingers.get(id);
    if (!finger) return;
    fingers.delete(id);
    if (finger.role === 'move') restStick();
    if (finger.role === 'view') restCamera();
    if (finger.action) controls.release(finger.action, `touch${id}`);
    finger.button?.classList.remove('down');
  }

  layer.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    layer.setPointerCapture(e.pointerId);
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action]') ?? undefined;
    const wanted = button?.dataset.action, switching = wanted === 'switch', viewing = wanted === 'view';
    // A second finger on the camera's stick changes nothing.
    if (viewing && [...fingers.values()].some((f) => f.role === 'view')) return;
    if (switching) switchSpell(button!, e.clientY);
    if (wanted === 'next') controls.cycle = 1;
    const action = switching || viewing || wanted === 'next' ? undefined : (wanted as Action | undefined);
    const moving = [...fingers.values()].some((f) => f.role === 'move');
    const role = switching ? 'tap' : viewing ? 'view' : !button && !moving && e.clientX < layer.clientWidth / 2 ? 'move' : 'look';
    const finger: Finger = { role, action, button, x: e.clientX, y: e.clientY, held: 0 };
    fingers.set(e.pointerId, finger);
    if (action) controls.press(action, `touch${e.pointerId}`);
    button?.classList.add('down');
    if (role === 'move') {
      stick.classList.add('active');
      radius = stick.offsetWidth * STICK_RADIUS;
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
    const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
    if (finger.role === 'view') {
      if (finger.held! < HOLD && Math.hypot(dx, dy) < TAP) return;
      if (finger.held! < HOLD) holdCamera(finger);
      pushCamera(dx, dy);
      return;
    }
    if (!pinch(finger, e.clientX, e.clientY)) {
      controls.look(dx, dy, LOOK_SPEED * controls.touchSlowdown);
      controls.aimedByTouch();
    }
    finger.x = e.clientX;
    finger.y = e.clientY;
  });

  layer.addEventListener('pointerup', (e) => {
    const finger = fingers.get(e.pointerId);
    if (finger?.role === 'view' && finger.held! < HOLD) camera.next();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    layer.addEventListener(type, (e) => lift(e.pointerId));
  }
  // Stops iOS from zooming, selecting or showing the magnifier.
  layer.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  return {
    /** Keeps the camera turning for as long as its stick is pushed. */
    turnCamera(dt) {
      for (const finger of fingers.values()) {
        if (finger.role !== 'view') continue;
        if (finger.held! < HOLD && (finger.held! += dt) >= HOLD) holdCamera(finger);
        camera.swing(push.x * CAMERA_TURN * dt, push.y * CAMERA_TURN * dt);
      }
    },
    reset() {
      for (const id of [...fingers.keys()]) lift(id);
      restStick();
      // Back to the corner, as the screen may have been turned.
      stick.style.removeProperty('left');
      stick.style.removeProperty('top');
    },
  };
}

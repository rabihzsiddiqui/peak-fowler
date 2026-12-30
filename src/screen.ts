// The game is played sideways. Browsers rarely let a page turn the screen (iPhones never do, and Android only in fullscreen),
// so on a phone held upright src/style.css turns the page itself: its top is along the right edge of the phone. The styles
// inside measure the page and not the phone, with container queries. What the browser says about fingers and boxes still
// counts from the phone's own corner, so read it through the functions below.

import { clamp } from './sim/vec';

const UPRIGHT = 9 / 10; // Foldables can be nearly square. Those stay as they are, and get the wide layout.

/** A touchscreen that is held upright. */
export const phone = matchMedia('(max-aspect-ratio: 9/10) and (pointer: coarse)');

/** Whether the page lies on its side. Players can turn that off. */
export const turned = (): boolean => phone.matches && !document.documentElement.classList.contains('upright');

/** How large the page is, in CSS pixels. */
export function screenSize(): { width: number; height: number } {
  const { innerWidth, innerHeight } = window;
  return turned() ? { width: innerHeight, height: innerWidth } : { width: innerWidth, height: innerHeight };
}

/** Whether the page is higher than wide, which has a layout of its own. */
export function upright(): boolean {
  const { width, height } = screenSize();
  return width / height <= UPRIGHT;
}

/** Where on the page a finger or the mouse is. */
export function spotOf({ clientX, clientY }: MouseEvent): { x: number; y: number } {
  return turned() ? { x: clientY, y: window.innerWidth - clientX } : { x: clientX, y: clientY };
}

/** Where on the page something is, and how large. */
export function boxOf(thing: Element): DOMRect {
  const box = thing.getBoundingClientRect();
  return turned() ? new DOMRect(box.top, window.innerWidth - box.right, box.height, box.width) : box;
}

const GEM = 24; // of a slider, which stops with its edge at either end

/**
 * Browsers slide and scroll along the phone's own sides. So while the page lies on its side, this moves its sliders and
 * scrolls whichever of `parts` is too long.
 */
export function followFingers(...parts: HTMLElement[]): void {
  let finger: { id: number; move(spot: { x: number; y: number }): void; lift?(): void } | undefined;
  const sliderAt = (e: Event) => (turned() ? (e.target as Element).closest<HTMLInputElement>('input[type=range]') : null);

  window.addEventListener('pointerdown', (e) => {
    if (finger || !turned() || e.pointerType === 'mouse') return;
    const slider = sliderAt(e), long = parts.find((part) => part.contains(e.target as Element) && part.scrollHeight > part.clientHeight);
    if (slider) {
      const first = slider.value, min = Number(slider.min), max = Number(slider.max);
      const move = ({ x }: { x: number }) => {
        const { left, width } = boxOf(slider), before = slider.value;
        slider.value = String(min + clamp((x - left - GEM / 2) / (width - GEM), 0, 1) * (max - min));
        if (slider.value !== before) slider.dispatchEvent(new Event('input', { bubbles: true }));
      };
      finger = { id: e.pointerId, move, lift: () => slider.value !== first && slider.dispatchEvent(new Event('change', { bubbles: true })) };
      move(spotOf(e));
    } else if (long) {
      const { scrollTop } = long, { y } = spotOf(e);
      finger = { id: e.pointerId, move: (spot) => (long.scrollTop = scrollTop + y - spot.y) };
    }
  });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId === finger?.id) finger.move(spotOf(e));
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    window.addEventListener(type, (e) => {
      if (e.pointerId !== finger?.id) return;
      finger.lift?.();
      finger = undefined;
    });
  }
  // Keeps the browser from moving the slider as well.
  window.addEventListener('touchstart', (e) => {
    if (sliderAt(e)) e.preventDefault();
  }, { passive: false });
}

import { afterEach, describe, expect, it, vi } from 'vitest';

/** A phone of 390 x 664, held upright or not. */
async function phone(held: 'upright' | 'sideways', off = false, size = held === 'upright' ? [390, 664] : [664, 390]) {
  const [innerWidth, innerHeight] = size;
  vi.resetModules();
  vi.stubGlobal('window', { innerWidth, innerHeight });
  vi.stubGlobal('matchMedia', () => ({ matches: held === 'upright' }));
  vi.stubGlobal('document', { documentElement: { classList: { contains: () => off } } });
  vi.stubGlobal('DOMRect', class { constructor(public x: number, public y: number, public width: number, public height: number) {} });
  return import('../src/screen');
}
const at = (clientX: number, clientY: number) => ({ clientX, clientY }) as MouseEvent;

describe('a page on its side', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('starts in the upper right corner of a phone held upright', async () => {
    const { screenSize, spotOf, boxOf } = await phone('upright');
    expect(screenSize()).toEqual({ width: 664, height: 390 });
    expect(spotOf(at(390, 0))).toEqual({ x: 0, y: 0 });
    expect(spotOf(at(0, 664))).toEqual({ x: 664, y: 390 });
    const box = { left: 10, right: 60, top: 500, bottom: 640, width: 50, height: 140 };
    expect(boxOf({ getBoundingClientRect: () => box } as Element)).toMatchObject({ x: 500, y: 330, width: 140, height: 50 });
  });

  it('is only upright on a phone that is held so and may be, and not on a square foldable', async () => {
    expect((await phone('upright')).upright()).toBe(false);
    expect((await phone('upright', true)).upright()).toBe(true);
    expect((await phone('sideways')).upright()).toBe(false);
    expect((await phone('sideways', false, [750, 752])).upright()).toBe(false);
  });

  it('is left alone on a phone held sideways, or if the player wants it upright', async () => {
    for (const { screenSize, spotOf } of [await phone('sideways'), await phone('upright', true)]) {
      expect(screenSize()).toEqual({ width: window.innerWidth, height: window.innerHeight });
      expect(spotOf(at(30, 40))).toEqual({ x: 30, y: 40 });
    }
  });
});

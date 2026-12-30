import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLUSTER, moveCluster, movePiece, PIECES, placeControls, plainLayout, readLayout, resize, SCALE, type Layout, type Way } from '../src/input/layout';
import { loadSettings } from '../src/settings';

const SCREENS: [Way, number, number][] = [['landscape', 568, 320], ['landscape', 844, 390], ['landscape', 1366, 1024], ['portrait', 360, 640], ['portrait', 390, 844]];

function expectInside(layout: Layout, way: Way, width: number, height: number): void {
  const spots = placeControls(layout, way, { width, height });
  for (const piece of PIECES) {
    const { x, y, size } = spots[piece];
    expect(Math.min(x, y) - size / 2).toBeGreaterThanOrEqual(-0.001);
    expect(x + size / 2).toBeLessThanOrEqual((piece === 'stick' ? width / 2 : width) + 0.001);
    expect(y + size / 2).toBeLessThanOrEqual(height + 0.001);
  }
}

describe('layout of the touch controls', () => {
  it.each(SCREENS)('stays on a %s screen of %i by %i, however it is moved and resized', (way, width, height) => {
    const area = { width, height };
    for (const scale of [SCALE.min, 1, SCALE.max]) {
      for (const far of [-5000, 0, 5000]) {
        let layout = moveCluster(resize(plainLayout(), way, area, scale), way, area, far, far);
        expectInside(layout, way, width, height);
        for (const piece of PIECES) layout = movePiece(resize(layout, way, area, SCALE.max, piece), way, area, piece, far, -far);
        expectInside(layout, way, width, height);
      }
    }
  });

  it('keeps the shape of the cluster when it is pushed against an edge, and leaves the stick alone', () => {
    const area = { width: 844, height: 390 }, plain = plainLayout();
    const before = placeControls(plain, 'landscape', area), after = placeControls(moveCluster(plain, 'landscape', area, 5000, 5000), 'landscape', area);
    for (const piece of CLUSTER) {
      expect(after[piece].x - after.fire.x).toBeCloseTo(before[piece].x - before.fire.x);
      expect(after[piece].y - after.fire.y).toBeCloseTo(before[piece].y - before.fire.y);
    }
    expect(after.fire.x).toBeGreaterThan(before.fire.x + 100);
    expect(after.stick).toEqual(before.stick);
  });

  it('moves one control by as much as the thumb did, also when everything is resized and moved', () => {
    const area = { width: 844, height: 390 };
    const layout = moveCluster(resize(plainLayout(), 'landscape', area, 0.8), 'landscape', area, 60, 20);
    const before = placeControls(layout, 'landscape', area), after = placeControls(movePiece(layout, 'landscape', area, 'jump', 50, 30), 'landscape', area);
    expect(after.jump.x - before.jump.x).toBeCloseTo(50);
    expect(after.jump.y - before.jump.y).toBeCloseTo(30);
    for (const piece of PIECES) if (piece !== 'jump') expect(after[piece]).toEqual(before[piece]);
  });
});

describe('saved layouts', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('come back as they were, each way of holding the phone on its own', () => {
    const upright = movePiece(plainLayout(), 'portrait', { width: 390, height: 844 }, 'form', 40, 60);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ layouts: { portrait: upright }, debugViews: true }) });
    expect(loadSettings(true)).toMatchObject({ debugViews: true, layouts: { landscape: plainLayout(), portrait: upright } });
  });

  it('ignore what makes no sense', () => {
    expect(readLayout({ scale: 90, x: 'far', pieces: { fire: { x: null, scale: 0 }, tail: {} } })).toEqual({
      ...plainLayout(), scale: SCALE.max, pieces: { ...plainLayout().pieces, fire: { x: 0, y: 0, scale: SCALE.min } },
    });
    expect(readLayout(null)).toEqual(plainLayout());
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type Cut, type Rod, Sheet } from '../src/render/fabric';

/** A skirt-like ring that hangs from a waist, and a cape-like sheet that hangs behind it. */
const RING: Cut = {
  columns: 20, rows: 8, closed: true, air: 0.7, lift: 0.3,
  surface(column, row, out) {
    const angle = ((column / 20) * 2 - 1) * Math.PI, wide = 0.14 + 0.03 * row;
    out.set(Math.sin(angle) * wide, 1 - 0.1 * row, -Math.cos(angle) * wide);
  },
  outwards: (column, out) => out.set(Math.sin(((column / 20) * 2 - 1) * Math.PI), 0, -Math.cos(((column / 20) * 2 - 1) * Math.PI)),
  body: () => 0,
};
const BACK: Cut = {
  columns: 9, rows: 9, closed: false, air: 0.95, lift: 0.7,
  surface: (column, row, out) => out.set(0.25 - column / 16, 1.3 - 0.12 * row, 0.12 + 0.03 * row),
  outwards: (_, out) => out.set(0, 0, 1),
  body: () => 0,
};

const STILL = new THREE.Vector3(), FORWARDS = new THREE.Vector3(0, 0, -8.5);
/** A leg from the hip to the knee, swung forwards by an angle. */
const thigh = (swing: number): Rod => ({ from: new THREE.Vector3(0.09, 0.9, 0), to: new THREE.Vector3(0.09, 0.9 - 0.4 * Math.cos(swing), -0.4 * Math.sin(swing)), radius: [0.09, 0.06] });
const run = (sheet: Sheet, frames: number, drift: THREE.Vector3, limbs: (frame: number) => Rod[] = () => [], dt = 1 / 60, under?: Sheet) => {
  for (let i = 0; i < frames; i++) sheet.move({ dt, drift, anchor: new THREE.Matrix4(), limbs: limbs(i) }, under);
};

/** Where the sheet's points are drawn, worked out from the bones as the graphics card does. */
function points(sheet: Sheet): THREE.Vector3[] {
  const { columns, rows, surface } = sheet.cut, bones = sheet.threads.boneMatrices!;
  return Array.from({ length: columns * rows }, (_, i) => {
    const point = new THREE.Vector3();
    surface(i % columns, Math.floor(i / columns), point);
    return point.applyMatrix4(new THREE.Matrix4().fromArray(bones, i * 16));
  });
}
/** The most that any thread is stretched, as a multiple of its length at rest. */
function longest(sheet: Sheet): number {
  const { columns, surface } = sheet.cut, now = points(sheet), a = new THREE.Vector3(), b = new THREE.Vector3();
  return Math.max(...now.slice(columns).map((point, i) => {
    surface(i % columns, Math.floor(i / columns), a), surface(i % columns, Math.floor(i / columns) + 1, b);
    return point.distanceTo(now[i]!) / a.distanceTo(b);
  }));
}
const furthest = (a: THREE.Vector3[], b: THREE.Vector3[]) => Math.max(...a.map((point, i) => point.distanceTo(b[i]!)));

describe('cloth', () => {
  it('hangs still when its wearer does', () => {
    const sheet = new Sheet(RING);
    run(sheet, 300, STILL);
    const before = points(sheet);
    run(sheet, 1, STILL);
    expect(furthest(before, points(sheet))).toBeLessThan(0.003);
  });

  it('trails behind someone who runs, and falls back when they stop', () => {
    const sheet = new Sheet(BACK), hem = () => points(sheet).at(-5)!.z;
    run(sheet, 200, STILL);
    const rest = hem();
    run(sheet, 200, FORWARDS);
    expect(hem()).toBeGreaterThan(rest + 0.2);
    run(sheet, 200, STILL);
    expect(hem()).toBeCloseTo(rest, 1);
  });

  it('never gets longer, however quickly the legs move', () => {
    const sheet = new Sheet(RING), swing = (i: number) => [thigh(Math.sin(i * 0.35) * 1.4)];
    for (let i = 0; i < 40; i++) {
      run(sheet, 3, FORWARDS, (k) => swing(i * 3 + k));
      expect(longest(sheet)).toBeLessThan(1.15);
    }
  });

  it('lies on top of a raised leg, and falls again after it', () => {
    const sheet = new Sheet(RING);
    run(sheet, 120, STILL, () => [thigh(0)]);
    const hanging = points(sheet);
    run(sheet, 120, STILL, (i) => [thigh(Math.min(1.5, i * 0.1))]);
    const leg = thigh(1.5), way = leg.to.clone().sub(leg.from), over = points(sheet);
    for (const point of over.slice(RING.columns)) {
      const t = THREE.MathUtils.clamp(point.clone().sub(leg.from).dot(way) / way.lengthSq(), 0, 1);
      expect(point.distanceTo(leg.from.clone().addScaledVector(way, t))).toBeGreaterThan(0.09 - 0.03 * t - 0.015);
    }
    // The front of it is held up at the height of the knee.
    expect(over[RING.columns * 4 + 11]!.y).toBeGreaterThan(hanging[RING.columns * 4 + 11]!.y + 0.15);
    run(sheet, 200, STILL, () => [thigh(0)]);
    expect(furthest(hanging, points(sheet))).toBeLessThan(0.05);
  });

  it('goes along with the parts of the body that its top edge is sewn to', () => {
    const sheet = new Sheet({ ...RING, sewn: (column) => [[column < 10 ? 0 : 1, 1]] }), lifted = new THREE.Matrix4().makeTranslation(0, 0.05, 0);
    sheet.move({ dt: 1 / 60, drift: STILL, anchor: new THREE.Matrix4(), limbs: [], parts: [new THREE.Matrix4(), lifted] });
    const [left, right] = [points(sheet)[4]!, points(sheet)[14]!];
    expect(left.y).toBeCloseTo(1, 3);
    expect(right.y).toBeCloseTo(1.05, 3);
  });

  it('gives where a raised leg pushes it, and only there', () => {
    const tight = new Sheet(RING), giving = new Sheet({ ...RING, gives: [2.2, 1.5, 1.2] });
    const lifted = (i: number) => [thigh(Math.min(1.6, i * 0.2))];
    for (const sheet of [tight, giving]) run(sheet, 60, STILL), run(sheet, 30, FORWARDS, lifted);
    const leg = thigh(1.6), way = leg.to.clone().sub(leg.from), inside = (sheet: Sheet) => Math.max(...points(sheet).slice(RING.columns).map((point) => {
      const t = THREE.MathUtils.clamp(point.clone().sub(leg.from).dot(way) / way.lengthSq(), 0, 1);
      return 0.09 - 0.03 * t - point.distanceTo(leg.from.clone().addScaledVector(way, t));
    }));
    expect(inside(giving)).toBeLessThanOrEqual(inside(tight) + 1e-6);
    expect(inside(giving)).toBeLessThan(0.02);
    expect(longest(giving)).toBeLessThan(2.3);
    run(giving, 200, STILL);
    expect(longest(giving)).toBeLessThan(1.15);
  });

  it('can give way over a few frames, where something comes up under it at once', () => {
    const arm: Rod = { from: new THREE.Vector3(-0.3, 0.8, 0.3), to: new THREE.Vector3(0.3, 0.8, 0.3), radius: [0.1, 0.1] };
    const steps = (sheet: Sheet) => {
      run(sheet, 60, STILL);
      return Array.from({ length: 12 }, () => {
        const before = points(sheet);
        run(sheet, 1, STILL, () => [arm]);
        return furthest(before, points(sheet));
      });
    };
    const stiff = new Sheet(BACK), soft = new Sheet({ ...BACK, yields: 0.05 });
    expect(Math.max(...steps(stiff))).toBeGreaterThan(0.12);
    expect(Math.max(...steps(soft))).toBeLessThan(0.08);
    // In the end it lies just as clear of it.
    for (const point of points(soft)) expect(Math.hypot(point.y - 0.8, point.z - 0.3)).toBeGreaterThan(0.095);
  });

  it('billows in a long fall without turning over', () => {
    const sheet = new Sheet(RING), fall = new THREE.Vector3(0, -6, -8.5);
    run(sheet, 60, STILL);
    for (let i = 0; i < 50; i++) fall.y -= 20 / 60, run(sheet, 1, fall);
    const hem = points(sheet).slice(-RING.columns);
    expect(Math.max(...hem.map(({ y }) => y))).toBeLessThan(1);
    expect(Math.max(...hem.map(({ y }) => y))).toBeGreaterThan(0.4);
  });

  it('stays behind the cloth that it lies on', () => {
    const skirt = new Sheet(RING), cape = new Sheet(BACK), against = new THREE.Vector3(0, 0, 8);
    for (let i = 0; i < 150; i++) run(skirt, 1, against), run(cape, 1, against, undefined, 1 / 60, skirt);
    const under = points(skirt);
    for (const point of points(cape).slice(BACK.columns * 3)) {
      const nearest = under.filter((p) => p.z > 0).reduce((a, b) => (Math.hypot(a.x - point.x, a.y - point.y) < Math.hypot(b.x - point.x, b.y - point.y) ? a : b));
      if (Math.hypot(nearest.x - point.x, nearest.y - point.y) < 0.05) expect(point.z).toBeGreaterThan(nearest.z + 0.03);
    }
  });

  it('copes with frames that come together, late or at another rate', () => {
    const sheet = new Sheet(RING);
    for (const dt of [0, 0, 1 / 60, 0, 0.05, 1 / 144, 0.05, 0]) run(sheet, 4, FORWARDS, () => [thigh(1)], dt);
    expect(points(sheet).every(({ x, y, z }) => Number.isFinite(x + y + z))).toBe(true);
    expect(longest(sheet)).toBeLessThan(1.15);
    const slow = new Sheet(RING), quick = new Sheet(RING);
    run(slow, 120, FORWARDS), run(quick, 288, FORWARDS, undefined, 1 / 144);
    expect(furthest(points(slow), points(quick))).toBeLessThan(0.12);
  });

  it('is gone from sight once it is drawn up', () => {
    const sheet = new Sheet(BACK);
    sheet.gathered = 1;
    run(sheet, 1, STILL);
    const now = points(sheet);
    now.forEach((point, i) => expect(point.distanceTo(now[i % BACK.columns]!)).toBeLessThan(1e-4));
  });
});

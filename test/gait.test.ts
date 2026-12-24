import { describe, expect, it } from 'vitest';
import { type Footing, type Gait, Steps } from '../src/render/gait';

const LEG = { hip: 0.77, thigh: 0.385, shin: 0.45 };
const RUN: Gait = { cycle: 4.1, ahead: 0.27, behind: 0.56, push: 0.15, swing: [[0.14, -0.38, 1], [0.34, 0.12, 2.05], [0.54, 0.86, 1.95], [0.7, 1.12, 1.4], [0.87, 0.86, 0.66]] };
const SIDE: Gait = { cycle: 5, ahead: 0.46, behind: 0.6, low: 0.1, push: 0.13, swing: [[0.16, -0.42, 1.15], [0.38, 0.12, 1.75], [0.6, 0.84, 1.75], [0.82, 1.16, 1.3]] };
const BACK: Gait = { cycle: 4.6, ahead: 0.5, behind: 0.36, low: 0.07, push: 0.13, swing: [[0.14, 1.09, 0.98], [0.3, 1.3, 1.53], [0.5, 1.04, 1.87], [0.7, 0.23, 1.47], [0.87, -0.41, 0.7]] };

const at = (steps: Steps, phase: number) => {
  const foot: Footing = { along: 0, up: 0, tilt: 0 };
  steps.add(phase, 1, foot);
  return foot;
};
/** How far the knee is bent and how far ahead of the hip it is. */
const knee = ({ along, up }: Footing) => {
  const down = LEG.hip - up, far = Math.min(Math.hypot(along, down), LEG.thigh + LEG.shin);
  const angle = (a: number, b: number, c: number) => Math.acos((a * a + b * b - c * c) / (2 * a * b));
  return { bend: Math.PI - angle(LEG.thigh, LEG.shin, far), ahead: LEG.thigh * Math.sin(Math.atan2(along, down) + angle(LEG.thigh, far, LEG.shin)) };
};

describe('steps', () => {
  const run = new Steps(RUN, LEG), side = new Steps(SIDE, LEG), back = new Steps(BACK, LEG, true);

  it('keep a foot that is down in place while the body passes over it', () => {
    for (const [steps, way] of [[run, 1], [side, 1], [back, -1]] as const) {
      const a = at(steps, 0.02).along, b = at(steps, steps.contact * 0.8).along;
      expect((a - b) * way).toBeCloseTo((steps.contact * 0.8 - 0.02) * steps.gait.cycle, 2);
    }
  });

  it('land under a bent knee when running, instead of kicking the leg out', () => {
    const land = at(run, 0), { bend, ahead } = knee(land);
    expect(bend).toBeGreaterThan(0.35);
    // The shin is close to upright, so the foot is hardly further ahead than the knee.
    expect(land.along - ahead).toBeLessThan(0.08);
  });

  it('fold the leg to bring it forwards, and lift the knee before the shin swings out', () => {
    const phases = Array.from({ length: 200 }, (_, i) => i / 200), air = phases.filter((p) => p > run.contact);
    const best = (value: (p: number) => number) => air.reduce((a, b) => (value(b) > value(a) ? b : a));
    const folded = best((p) => knee(at(run, p)).bend), lifted = best((p) => knee(at(run, p)).ahead);
    expect(knee(at(run, folded)).bend).toBeGreaterThan(1.9);
    expect(folded).toBeLessThan(lifted);
    expect(knee(at(run, lifted)).bend).toBeGreaterThan(1);
    expect(lifted).toBeLessThan(0.85);
  });

  it('lift a foot clear of the ground on its way through a long, low stride', () => {
    for (const steps of [side, back]) {
      const air = (t: number) => at(steps, steps.contact + (1 - steps.contact) * t);
      for (let t = 0.2; t < 0.8; t += 0.05) expect(air(t).up).toBeGreaterThan(0.06);
    }
  });

  it('reach back low, without flinging the heel up and stamping it down', () => {
    const highest = Math.max(...Array.from({ length: 200 }, (_, i) => at(back, i / 200).up));
    expect(highest).toBeLessThan(0.24);
    // It comes down slowly onto the toes, over the last tenth of the way.
    expect(at(back, 1 - (1 - back.contact) * 0.1).up - at(back, 0).up).toBeLessThan(0.05);
  });

  it('never jump or go through the ground', () => {
    for (const steps of [run, side, back]) {
      for (let i = 0; i < 400; i++) {
        const a = at(steps, i / 400), b = at(steps, (i + 1) / 400);
        expect(a.up).toBeGreaterThan(-0.001);
        expect(Math.hypot(b.along - a.along, b.up - a.up)).toBeLessThan(0.035);
        expect(Math.abs(b.tilt - a.tilt)).toBeLessThan(0.12);
      }
    }
  });
});

/*
 * How a leg moves through one full step. A foot that is down stays put on the ground while the body passes over it.
 * A foot in the air is led by the joints, as in a real run: the heel comes up behind, the knee drives through, and
 * the shin only swings out below it on the way down, so the foot lands close under the body on a bent knee.
 */

const { sin, cos, acos, atan2, hypot, min, max, PI } = Math;

export interface Gait {
  /** Metres that the body travels in two steps. */
  cycle: number;
  /** Where a foot lands ahead of the hips and leaves the ground behind them, in metres. */
  ahead: number;
  behind: number;
  /** How much lower the hips are than on the run, which lets the legs reach further. */
  low?: number;
  /** How far the ankle has risen as the toes push off. */
  push: number;
  /** The leg in the air: share of the way through, thigh ahead of straight down and bend of the knee, in radians. */
  swing: readonly (readonly [number, number, number])[];
}

/** A leg's measurements, in metres: how high the hip is above the resting ankle, and the length of both parts. */
export interface Leg {
  hip: number;
  thigh: number;
  shin: number;
}

/** Where an ankle is: ahead of the hips, above its height on the ground, and how far the foot is tipped toes up. */
export interface Footing {
  along: number;
  up: number;
  tilt: number;
}

const SAMPLES = 64;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number, from = 0, to = 1) => {
  const s = min(1, max(0, (t - from) / (to - from)));
  return s * s * (3 - 2 * s);
};

/** The angles of thigh and knee that bring the ankle to a place. */
function bend(leg: Leg, along: number, up: number): [number, number] {
  const down = leg.hip - up, far = min(hypot(along, down), leg.thigh + leg.shin - 0.004);
  const inside = (a: number, b: number, c: number) => acos(min(1, max(-1, (a * a + b * b - c * c) / (2 * a * b))));
  return [atan2(along, down) + inside(leg.thigh, far, leg.shin), PI - inside(leg.thigh, leg.shin, far)];
}

/** One way of moving, worked out once for a pair of legs and then only looked up. */
export class Steps {
  /** The share of a full step that each foot is on the ground. */
  readonly contact: number;
  private table: Footing[];

  constructor(readonly gait: Gait, { hip, ...parts }: Leg, backwards = false) {
    const { ahead, behind, cycle, push, low = 0 } = gait, leg = { hip: hip - low, ...parts };
    const contact = (this.contact = (ahead + behind) / cycle);
    // Going backwards is much like a run in reverse: the toes land first, behind the hips, and the foot leaves in front.
    const down = (t: number): Footing => {
      const heel = smooth(backwards ? 1 - t : t, 0.35, 1.25);
      return { along: mix(ahead, -behind, t) * (backwards ? -1 : 1), up: push * heel * 1.12, tilt: -0.75 * heel };
    };
    // The angles carry on from the ground at both ends without a jerk.
    const at = (t: number) => bend(leg, down(t).along, down(t).up);
    const nudge = 0.02, scale = ((1 - contact) / contact) * nudge;
    const [off, before] = [at(1), at(1 - nudge)], [land, after] = [at(0), at(nudge)];
    const keys = [[0, ...off], ...gait.swing, [1, ...land]] as [number, number, number][];
    const slopes = keys.map((_, i) => [1, 2].map((k) => {
      if (i === 0) return ((off[k - 1]! - before[k - 1]!) / scale) * 0.6;
      if (i === keys.length - 1) return ((after[k - 1]! - land[k - 1]!) / scale) * 0.6;
      const [a, b] = [keys[i - 1]!, keys[i + 1]!];
      return (b[k]! - a[k]!) / (b[0] - a[0]);
    }));
    const inAir = (u: number): Footing => {
      const i = max(1, keys.findIndex((key) => key[0] >= u)) - 1, a = keys[i]!, b = keys[i + 1]!, span = b[0] - a[0], s = (u - a[0]) / span;
      const [thigh, knee] = [1, 2].map((k) => {
        const m = slopes[i]![k - 1]! * span, n = slopes[i + 1]![k - 1]! * span, from = a[k]!, to = b[k]!;
        return from + s * (m + s * (3 * (to - from) - 2 * m - n + s * (2 * (from - to) + m + n)));
      }) as [number, number];
      // The foot hangs off the shin, and comes level again to land. Going backwards it stays flatter, with the toes reaching back.
      const shin = thigh - knee, hang = backwards ? shin * 0.35 - 0.1 : shin * 0.85 - 0.15;
      const tilt = mix(mix(down(1).tilt, hang, smooth(u, 0, 0.25)), down(0).tilt, smooth(u, 0.6, 1));
      return { along: leg.thigh * sin(thigh) + leg.shin * sin(shin), up: max(0.02 * smooth(u, 0, 0.1) * smooth(1 - u, 0, 0.1), leg.hip - leg.thigh * cos(thigh) - leg.shin * cos(shin)), tilt };
    };
    this.table = Array.from({ length: SAMPLES }, (_, i) => {
      const p = i / SAMPLES;
      return p < contact ? down(p / contact) : inAir((p - contact) / (1 - contact));
    });
  }

  /** Adds a share of this way of moving to where a foot should be. Phase 0 is the moment it lands. */
  add(phase: number, share: number, to: Footing): void {
    const at = (((phase % 1) + 1) % 1) * SAMPLES, i = Math.floor(at) % SAMPLES, t = at - Math.floor(at);
    const a = this.table[i]!, b = this.table[(i + 1) % SAMPLES]!;
    to.along += mix(a.along, b.along, t) * share;
    to.up += mix(a.up, b.up, t) * share;
    to.tilt += mix(a.tilt, b.tilt, t) * share;
  }
}

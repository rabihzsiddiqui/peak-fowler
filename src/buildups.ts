import { BOLT, EMBER } from './sim/arsenal';
import { chargeable, type Player } from './sim/game';

// What is heard while a spell charges, and felt in a controller.

/** A held spell is heard and felt from this much charge, so that quick taps stay clean. */
const GATHERING = 0.15;

export interface Buildup {
  name: string;
  rise: number;
  hold: number;
  ease: number;
}

/**
 * The build-up of each spell that charges, and the hum of a gold Bolt that is held. It rises for `rise` seconds, which is how long the
 * spell takes to fill, and its last `hold` seconds repeat while it is held. `ease` is how gradually it comes in.
 */
export const BUILDUPS = {
  bolt: { name: 'bolt-charge', rise: BOLT.chargeTime, hold: 1, ease: 0.04 },
  gold: { name: 'gold-charge', rise: 0, hold: 3, ease: 0.1 },
  ember: { name: 'ember-charge', rise: EMBER.chargeTime, hold: 2, ease: 0.04 },
} satisfies Record<string, Buildup>;

/** Which of them a player's charge has reached, if it has reached any. */
export function buildupOf(p: Player): Buildup | undefined {
  if (!chargeable(p) || p.charge <= GATHERING || p.health <= 0) return undefined;
  return BUILDUPS[p.spell !== 'bolt' ? 'ember' : p.over >= 1 ? 'gold' : 'bolt'];
}

/** Below this many hertz, a sound is for a controller's heavy motor, and above it for the light one. */
const SPLIT = 220;
/** Seconds between two readings, and how many of them are averaged. Motors can't follow anything quicker. */
const READING = 0.02;
const AVERAGED = 3;

/** How loud a recording is from moment to moment, as shares of its loudest: its low and its high part. */
export class Pulse {
  private low: number[] = [];
  private high: number[] = [];

  constructor(samples: Float32Array, rate: number, private duration = samples.length / rate) {
    const size = Math.round(rate * READING), keep = Math.exp((-2 * Math.PI * SPLIT) / rate);
    let deep = 0;
    for (let i = 0; i + size <= samples.length; i += size) {
      let low = 0, high = 0;
      for (let j = i; j < i + size; j++) {
        deep = samples[j]! + (deep - samples[j]!) * keep;
        low += deep ** 2;
        high += (samples[j]! - deep) ** 2;
      }
      this.low.push(Math.sqrt(low / size));
      this.high.push(Math.sqrt(high / size));
    }
    this.low = even(this.low);
    this.high = even(this.high);
  }

  /** At a time in seconds since the start of the recording, whose last `hold` seconds repeat. */
  at(time: number, hold: number): { low: number; high: number } {
    const start = this.duration - hold, i = Math.floor((time < this.duration ? time : start + ((time - start) % hold)) / READING);
    const last = this.low.length - 1;
    return { low: this.low[Math.min(i, last)] ?? 0, high: this.high[Math.min(i, last)] ?? 0 };
  }
}

function even(values: number[]): number[] {
  const smooth = values.map((_, i) => {
    const near = values.slice(Math.max(0, i - (AVERAGED >> 1)), i + (AVERAGED >> 1) + 1);
    return near.reduce((a, b) => a + b, 0) / near.length;
  });
  const most = Math.max(...smooth) || 1;
  return smooth.map((v) => v / most);
}

import { chargeable, fullyCharged, TICK, type Game, type GameEvent, type Player } from '../sim/game';
import { readings } from './gamepads';

/** A shake of the controller. `strong` is the slow, heavy motor and `weak` the quick, light one, both from 0 to 1. */
export interface Shake {
  strong: number;
  weak: number;
  /** In seconds. */
  time: number;
}

/** What you feel of something that happened to you or that you did. */
function feel(e: GameEvent): Shake | undefined {
  if (e.type === 'destroyed' && e.victim === 0) return { strong: 1, weak: 0.7, time: 0.45 };
  if (e.type === 'hit' && e.victim === 0) return { strong: Math.min(1, 0.25 + e.damage / 60), weak: 0.3, time: 0.16 };
  if (e.by !== 0) return undefined;
  if (e.type === 'fire') {
    if (e.spell === 'ray') return { strong: 0.6, weak: 0.8, time: 0.18 };
    if (e.spell === 'ember') return { strong: 0.3 + 0.4 * e.charge, weak: 0.3, time: 0.14 };
    // Quick Bolts come so fast that each one is only a tick.
    return e.charge ? { strong: 0.3 + 0.4 * e.charge, weak: 0.5, time: e.over ? 0.24 : 0.16 } : { strong: 0, weak: 0.22, time: 0.04 };
  }
  if (e.type === 'charged') return { strong: 0.5, weak: 0.9, time: 0.12 };
  if (e.type === 'slam') return { strong: 0.9, weak: 0.5, time: 0.2 };
  if (e.type === 'shock') return { strong: 0.4 + 0.6 * e.force, weak: 0.4, time: 0.28 };
  if (e.type === 'pad') return { strong: 0.3, weak: 0.3, time: 0.12 };
  return undefined;
}

/** The strongest shake among everything that happened in the latest tick. */
export function shakeOf(game: Game): Shake | undefined {
  let most: Shake | undefined;
  for (const shake of game.events.map(feel)) if (shake && shake.strong * 2 + shake.weak > (most ? most.strong * 2 + most.weak : 0)) most = shake;
  return most;
}

/** A charge is felt from this much on, so that quick taps stay clean. */
const GATHERING = 0.15;
/** Seconds between two changes of a charge's shaking, and how long each would last by itself, so that they run together. */
const STEP = 0.05;
const LASTS = 0.15;

/**
 * What a charge in your hand feels like. It grows as the spell fills, in beats that come faster and faster, and once
 * nothing more can be added it calms down to a slow throb. Bolt is a fine tingle that gets weight as it turns to gold,
 * and Ember is heavy from the start.
 */
export class ChargeFeel {
  private beat = 0;

  /** Call it once a tick. Gives nothing while no spell is being charged. */
  feel(p: Player): Pick<Shake, 'strong' | 'weak'> | undefined {
    if (!chargeable(p) || p.charge <= GATHERING || p.health <= 0) {
      this.beat = 0;
      return undefined;
    }
    const full = fullyCharged(p), grown = (p.charge - GATHERING) / (1 - GATHERING);
    this.beat += TICK * (full ? 1.6 : 2.5 + 3 * grown + 1.5 * p.over);
    const wave = 0.5 - 0.5 * Math.cos(this.beat * Math.PI * 2);
    if (full) return p.spell === 'ember' ? { strong: 0.12 + 0.2 * wave, weak: 0.1 } : { strong: 0.14 * wave, weak: 0.12 + 0.14 * wave };
    const swell = 0.6 + 0.4 * wave;
    if (p.spell === 'ember') return { strong: (0.16 + 0.42 * grown ** 1.5) * swell, weak: (0.05 + 0.2 * grown) * swell };
    return { strong: (0.12 * grown ** 2 + 0.3 * p.over) * swell, weak: (0.14 + 0.33 * grown ** 1.5 + 0.15 * p.over) * swell };
  }
}

/** Shakes the controllers that can, unless something stronger still does. */
export class Rumble {
  private until = 0;
  private power = 0;
  /** When a charge's shaking changes next, or 0 while there is none. */
  private next = 0;

  play({ strong, weak, time }: Shake): void {
    const now = performance.now(), power = strong * 2 + weak;
    if (now < this.until && power < this.power) return;
    this.until = now + time * 1000;
    this.power = power;
    this.shake({ strong, weak, time });
    // A charge goes on right after it.
    if (this.next) this.next = this.until;
  }

  /** Keeps the controllers shaking along with a charge, below everything else that happens. Call it once a tick. */
  hold(charge: Pick<Shake, 'strong' | 'weak'> | undefined): void {
    const now = performance.now();
    if (!charge) {
      if (this.next && now >= this.until) this.stop();
      this.next = 0;
    } else if (now >= this.next && now >= this.until) {
      this.next = now + STEP * 1000;
      this.shake({ ...charge, time: LASTS });
    }
  }

  private shake({ strong, weak, time }: Shake): void {
    for (const pad of readings()) {
      // Browsers without it, and controllers that can't, stay still.
      try {
        void pad?.vibrationActuator?.playEffect('dual-rumble', { duration: time * 1000, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => {});
      } catch {}
    }
  }

  stop(): void {
    this.until = this.next = 0;
    for (const pad of readings()) void pad?.vibrationActuator?.reset?.().catch(() => {});
  }
}

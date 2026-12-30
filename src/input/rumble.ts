import type { Game, GameEvent } from '../sim/game';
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
  if (e.type === 'charged') return { strong: 0, weak: 0.45, time: 0.07 };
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

/** Shakes the controllers that can, unless something stronger still does. */
export class Rumble {
  private until = 0;
  private power = 0;

  play({ strong, weak, time }: Shake): void {
    const now = performance.now(), power = strong * 2 + weak;
    if (now < this.until && power < this.power) return;
    this.until = now + time * 1000;
    this.power = power;
    for (const pad of readings()) {
      // Browsers without it, and controllers that can't, stay still.
      try {
        void pad?.vibrationActuator?.playEffect('dual-rumble', { duration: time * 1000, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => {});
      } catch {}
    }
  }

  stop(): void {
    this.until = 0;
    for (const pad of readings()) void pad?.vibrationActuator?.reset?.().catch(() => {});
  }
}

import { buildupOf, type Pulse } from '../buildups';
import { TICK, type Game, type GameEvent, type Player } from '../sim/game';
import { readings } from './gamepads';

/** A shake of the controller. `strong` is the slow, heavy motor and `weak` the quick, light one, both from 0 to 1. */
export interface Shake {
  strong: number;
  weak: number;
  /** In seconds. */
  time: number;
  /** How many weaker knocks follow it, as a burst dies away. */
  knocks?: number;
  /** Seconds of stillness after it, so that it stands apart from what goes on. */
  rest?: number;
}

/** What you feel of something that happened to you or that you did. */
function feel(e: GameEvent): Shake | undefined {
  if (e.type === 'destroyed' && e.victim === 0) return { strong: 1, weak: 0.7, time: 0.45 };
  if (e.type === 'hit' && e.victim === 0) return { strong: Math.min(1, 0.25 + e.damage / 60), weak: 0.3, time: 0.16 };
  if (e.by !== 0) return undefined;
  if (e.type === 'fire') {
    if (e.spell === 'ray') return { strong: 0.6, weak: 0.8, time: 0.18 };
    // Letting go of a charge is a burst, and always a harder blow than anything felt while it was held.
    if (e.over) return { strong: 1, weak: 1, time: 0.24, knocks: 2 };
    if (e.charge) return { strong: 0.55 + 0.4 * e.charge, weak: 0.45 + 0.35 * e.charge, time: 0.12 + 0.06 * e.charge, knocks: e.charge >= 0.5 ? 1 : 0 };
    // Quick Bolts come so fast that each one is only a tick.
    return e.spell === 'ember' ? { strong: 0.3, weak: 0.3, time: 0.14 } : { strong: 0, weak: 0.22, time: 0.04 };
  }
  if (e.type === 'charged') return e.spell === 'bolt' ? { strong: 1, weak: 0.8, time: 0.18, rest: 0.12 } : { strong: 0.4, weak: 0.4, time: 0.1 };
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

/** Seconds between two changes of a charge's shaking, and how long each would last by itself, so that they run together. */
const STEP = 0.045;
const LASTS = 0.15;
/** How hard the motors shake at the loudest moment of each build-up. An ordinary Bolt stays light, so that gold is felt as a step up. */
const PEAKS: Record<string, { strong: number; weak: number }> = {
  'bolt-charge': { strong: 0, weak: 0.17 },
  'gold-charge': { strong: 0.75, weak: 0.25 },
  'ember-charge': { strong: 0.48, weak: 0.2 },
};
/**
 * How far into turning gold a Bolt goes still, from 0 to 1, until the kick that says it is ready. Motors take about a
 * tenth of a second to get going and to stop, so a kick in the middle of other shaking would go unnoticed.
 */
const HUSH = 0.65;
/** Deepens the dips between the beats of a sound, as hands notice less of a difference than ears. */
const DEPTH = 1.8;
/** Beats a second while the sound can't be read. The held sounds heave at the same pace. */
const HEAVE = 2;

/** Where the feel of a charge comes from, which is the sound of it. */
export interface Hum {
  /** How long the player's build-up has been playing, if it can be heard. */
  playedFor(player: number, name: string): number | undefined;
  pulseOf(name: string): Pulse | undefined;
}

/**
 * What a charge in your hand feels like: the sound of it. The heavy motor follows its low part and the light one its
 * high part, moment by moment, so every beat that is heard is also felt. It works with the sound turned off too.
 */
export class ChargeFeel {
  private name = '';
  private time = 0;

  constructor(private hum: Hum) {}

  /** Call it once a tick, after the sounds. Gives nothing while no spell is being charged. */
  feel(p: Player): Pick<Shake, 'strong' | 'weak'> | undefined {
    const buildup = buildupOf(p);
    if (!buildup) {
      this.name = '';
      return undefined;
    }
    const { name, rise, hold } = buildup;
    this.time = this.hum.playedFor(p.id, name) ?? (this.name === name ? this.time + TICK : p.charge * rise);
    this.name = name;
    const wave = p.charge * (0.7 + 0.3 * Math.sin(this.time * HEAVE * Math.PI * 2));
    const { low, high } = this.hum.pulseOf(name)?.at(this.time, hold) ?? { low: wave, high: wave };
    if (p.over >= HUSH && p.over < 1) return { strong: 0, weak: 0 };
    // On its way to gold, a Bolt already gathers some of the strength of it.
    const from = PEAKS[name]!, to = p.spell === 'bolt' ? PEAKS['gold-charge']! : from, turned = p.over < 1 ? p.over * 0.8 : 1;
    const strong = from.strong + (to.strong - from.strong) * turned, weak = from.weak + (to.weak - from.weak) * turned;
    return { strong: strong * low ** DEPTH, weak: weak * high ** DEPTH };
  }
}

/** The knocks of a dying burst: seconds of stillness before each, how long it lasts, and its share of the one before. */
const PAUSE = 0.09;
const KNOCK = 0.1;
const DYING = 0.65;

/** Shakes the controllers that can, unless something stronger still does. */
export class Rumble {
  private until = 0;
  private power = 0;
  /** When a charge's shaking changes next, or 0 while there is none. */
  private next = 0;
  /** What is left of a burst: its next knock, when that comes, and how many are to come. */
  private burst?: { strong: number; weak: number; at: number; left: number };

  play({ strong, weak, time, knocks = 0, rest = 0 }: Shake): void {
    const now = performance.now(), power = strong * 2 + weak;
    if (now < this.until && power < this.power) return;
    this.until = now + (time + knocks * (PAUSE + KNOCK) + rest) * 1000;
    this.burst = knocks ? { strong: strong * DYING, weak: weak * DYING, at: now + (time + PAUSE) * 1000, left: knocks } : undefined;
    this.power = power;
    this.shake({ strong, weak, time });
    // A charge goes on right after it.
    if (this.next) this.next = this.until;
  }

  /** Lets a burst die away, and keeps the controllers shaking along with a charge, below everything else that happens. Call it once a tick. */
  hold(charge: Pick<Shake, 'strong' | 'weak'> | undefined): void {
    const now = performance.now(), { burst } = this;
    if (burst?.left && now >= burst.at) {
      this.shake({ strong: burst.strong, weak: burst.weak, time: KNOCK });
      // Whatever hits harder than what is left of it is felt.
      this.power = burst.strong * 2 + burst.weak;
      burst.at += (PAUSE + KNOCK) * 1000;
      burst.left--;
      burst.strong *= DYING;
      burst.weak *= DYING;
    }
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
    this.burst = undefined;
    this.until = this.next = 0;
    for (const pad of readings()) void pad?.vibrationActuator?.reset?.().catch(() => {});
  }
}

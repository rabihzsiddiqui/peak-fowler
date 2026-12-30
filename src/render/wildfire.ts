import * as THREE from 'three';
import { Spring } from './spring';

/*
 * What makes Tusk's fire wild, where Kestrel's burns evenly. It is never the same height for long, every tongue goes its own
 * way, and gusts out of nowhere bend it over. When his magic bucks, whips of fire lash out of it, tear off and burn out.
 *
 * This only decides what happens and when. flame.ts draws it.
 */

/** Whips of fire that can be out at once. */
export const LASHES = 6;
/** Seconds that one lasts. */
const LASTS = 0.46;
/** How far a gust bends it at rest and at the most, as in flame.ts. */
const GUSTS = 0.52, WORST = 1;
/** The least and the most of its usual height. */
const LOW = 0.55, HIGH = 1.75;

/** Whether someone asked for less motion, and how much of all this is left for them. */
const LESS = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'), CALM = 0.35;

const { max, min, exp, PI } = Math, random = () => Math.random();
const either = () => random() * 2 - 1;

export class Wildfire {
  /** How far up its three heads reach. */
  readonly leaps = new THREE.Vector3(0.9, 0.9, 0.9);
  /** Each whip: which way it goes around the fire, how far against how high the fire burns, how much of its time is over, and a number of its own. */
  readonly lashes = Array.from({ length: LASHES }, () => new THREE.Vector4(0, 0, 1, 0));
  /** Which way the gust in it blows right now, and how hard. */
  readonly gust = new THREE.Vector3();
  /** Which way, on the level, is away from what the fire should spare. At a length of 1 it never lashes out the other way, and below that not as far. */
  readonly away = new THREE.Vector3();
  /** How high it burns, against its usual height. */
  surge = 1;
  private height = new Spring(17, 0.32);
  private goals = { leaps: this.leaps.clone(), gust: new THREE.Vector3(), surge: 0 };
  private waits = { leaps: 0, gust: 0, surge: 0, lick: 1 };
  private next = 0;
  private flare = 0;
  /** Seconds since the last fit. */
  private calm = 1;

  /** `flare` is how hard his magic lashes out right now and `fed` how much of it there is, both from 0 to 1. */
  update(flare: number, fed: number, dt: number): void {
    const { waits, goals, leaps, gust, lashes } = this, wild = LESS?.matches ? CALM : 1, hard = flare > this.flare + 0.02 && this.calm > 0.1 ? flare : 0;
    this.flare = flare;
    this.calm = hard ? 0 : this.calm + dt;
    for (const lash of lashes) lash.z = min(1, lash.z + dt / LASTS);
    for (const what of ['leaps', 'gust', 'surge', 'lick'] as const) waits[what] -= dt * wild * (1 + fed * 0.6 + flare);

    if (hard) {
      // One whip for a weak fit, and up to four for the worst.
      const count = 1 + Math.floor((hard * 2.4 + random() * 0.7) * wild), first = random() * PI * 2;
      for (let i = 0; i < count; i++) this.lash(first + ((i + either() * 0.3) / count) * PI * 2, 0.55 + 0.65 * hard * (0.7 + 0.3 * random()));
      this.height.push((6 + 9 * hard) * wild);
      waits.leaps = waits.gust = 0;
    }
    if (waits.lick <= 0) {
      waits.lick = 0.12 + 0.7 * random() ** 2;
      this.lash(random() * PI * 2, 0.45 + 0.4 * random());
    }
    if (waits.leaps <= 0) {
      waits.leaps = 0.07 + 0.22 * random();
      goals.leaps.set(0.5 + 0.5 * random(), 0.5 + 0.5 * random(), 0.4 + 0.6 * random());
    }
    if (waits.gust <= 0) {
      // Mostly back the other way, so that it whips instead of leaning over.
      waits.gust = 0.08 + 0.3 * random();
      const way = Math.atan2(-goals.gust.z, -goals.gust.x) + either() * 1.3, strong = (GUSTS + (WORST - GUSTS) * max(hard, fed * 0.3)) * (0.35 + 0.65 * random()) * wild;
      goals.gust.set(Math.cos(way) * strong, 0, Math.sin(way) * strong);
      goals.gust.addScaledVector(this.away, max(0, -goals.gust.dot(this.away)) * 1.4);
    }
    if (waits.surge <= 0) {
      waits.surge = 0.1 + 0.35 * random();
      // The more there is of it, the less it sinks.
      goals.surge = (-0.34 + 0.72 * random() + min(1, fed) * 0.26) * wild;
    }
    leaps.lerp(goals.leaps, 1 - exp(-dt * 16));
    gust.lerp(goals.gust, 1 - exp(-dt * 15));
    this.surge = min(HIGH, max(LOW, 1 + this.height.follow(goals.surge, dt)));
  }

  /** Has the next whip lash out. */
  private lash(way: number, reach: number): void {
    const towards = max(0, -Math.cos(way) * this.away.x - Math.sin(way) * this.away.z);
    if (towards && this.away.lengthSq() > 0.99) way += PI;
    else reach *= 1 - towards;
    this.lashes[this.next]!.set(way, reach, 0, random());
    this.next = (this.next + 1) % LASHES;
  }
}

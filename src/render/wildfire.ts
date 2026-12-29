import * as THREE from 'three';
import { Spring } from './spring';

/*
 * What makes Tusk's fire wild, where Kestrel's burns evenly. It is never the same height for long, every tongue goes its own
 * way, and gusts out of nowhere bend it over. When his magic bucks, whips of fire lash out of it, tear off and burn out.
 *
 * This only decides what happens and when. flame.ts draws it.
 */

/** Whips of fire that can be out at once. */
export const LASHES = 4;
/** Seconds that one lasts. */
const LASTS = 0.42;
/** How far a gust bends it at rest and at the most, as in flame.ts. */
const GUSTS = 0.38, WORST = 1.05;
/** The least and the most of its usual height. */
const LOW = 0.6, HIGH = 1.7;

const { max, min, exp, PI } = Math, random = () => Math.random();
const either = () => random() * 2 - 1;

export class Wildfire {
  /** How far up its three heads reach. */
  readonly leaps = new THREE.Vector3(0.9, 0.9, 0.9);
  /** Each whip: which way it goes around the fire, how far against how high the fire burns, how much of its time is over, and a number of its own. */
  readonly lashes = Array.from({ length: LASHES }, () => new THREE.Vector4(0, 0, 1, 0));
  /** Which way the gust in it blows right now, and how hard. */
  readonly gust = new THREE.Vector3();
  /** Which way is away from the one who holds it, level and one metre long, if fire must not get at them. */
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
    const { waits, goals, leaps, gust, lashes } = this, hard = flare > this.flare + 0.02 && this.calm > 0.1 ? flare : 0;
    this.flare = flare;
    this.calm = hard ? 0 : this.calm + dt;
    for (const lash of lashes) lash.z = min(1, lash.z + dt / LASTS);
    for (const what of ['leaps', 'gust', 'surge', 'lick'] as const) waits[what] -= dt * (1 + fed * 0.6 + flare);

    if (hard) {
      // One whip for a weak fit, and up to three for the worst.
      const count = 1 + Math.floor(hard * 1.7 + random() * 0.8), first = random() * PI * 2;
      for (let i = 0; i < count; i++) this.lash(first + ((i + either() * 0.3) / count) * PI * 2, 0.55 + 0.65 * hard * (0.7 + 0.3 * random()));
      this.height.push(6 + 9 * hard);
      waits.leaps = waits.gust = 0;
    }
    if (waits.lick <= 0) {
      waits.lick = 0.25 + 1.1 * random() ** 2;
      this.lash(random() * PI * 2, 0.35 + 0.25 * random());
    }
    if (waits.leaps <= 0) {
      waits.leaps = 0.07 + 0.22 * random();
      goals.leaps.set(0.5 + 0.5 * random(), 0.5 + 0.5 * random(), 0.45 + 0.55 * random());
    }
    if (waits.gust <= 0) {
      // Mostly back the other way, so that it whips instead of leaning over.
      waits.gust = 0.08 + 0.3 * random();
      const way = Math.atan2(-goals.gust.z, -goals.gust.x) + either() * 1.3, strong = (GUSTS + (WORST - GUSTS) * max(hard, fed * 0.3)) * (0.35 + 0.65 * random());
      goals.gust.set(Math.cos(way) * strong, 0, Math.sin(way) * strong);
      goals.gust.addScaledVector(this.away, max(0, -goals.gust.dot(this.away)) * 1.4);
    }
    if (waits.surge <= 0) {
      waits.surge = 0.1 + 0.35 * random();
      goals.surge = -0.24 + 0.5 * random();
    }
    leaps.lerp(goals.leaps, 1 - exp(-dt * 16));
    gust.lerp(goals.gust, 1 - exp(-dt * 15));
    this.surge = min(HIGH, max(LOW, 1 + this.height.follow(goals.surge, dt)));
  }

  /** Has the next whip lash out. */
  private lash(way: number, reach: number): void {
    // One that would go towards its holder goes the other way.
    if (Math.cos(way) * this.away.x + Math.sin(way) * this.away.z < 0) way += PI;
    this.lashes[this.next]!.set(way, reach, 0, random());
    this.next = (this.next + 1) % LASHES;
  }
}

import type { Stick } from './gamepads';

/** How fast a stick at its rim turns the view, in radians a second at aim speed 1: sideways, and up and down. */
const FASTEST = { yaw: 3.3, pitch: 2.3 };
/** The higher, the finer the aim close to the middle of the stick. */
const CURVE = 1.8;
/** Holding the stick at the rim turns up to this much faster, to look behind you. */
const RUSH = { from: 0.94, wait: 0.12, rise: 0.3, most: 1.6 };

/** Turns the view with a stick. A small push aims finely, and a full one turns around quickly. */
export class StickAim {
  /** Seconds that the stick has been at its rim. */
  private rim = 0;

  /** How far to turn in `dt` seconds. `slowdown` is below 1 on a target. */
  turn({ x, y }: Stick, dt: number, speed: number, slowdown: number): { yaw: number; pitch: number } {
    const far = Math.min(1, Math.hypot(x, y));
    // On a target, nobody wants to be thrown past it.
    this.rim = far >= RUSH.from && slowdown === 1 ? this.rim + dt : 0;
    if (!far) return { yaw: 0, pitch: 0 };
    const rush = 1 + (RUSH.most - 1) * Math.min(1, Math.max(0, this.rim - RUSH.wait) / RUSH.rise);
    const rate = (far ** CURVE / far) * speed * slowdown * dt;
    return { yaw: -x * rate * FASTEST.yaw * rush, pitch: y * rate * FASTEST.pitch };
  }

  reset(): void {
    this.rim = 0;
  }
}

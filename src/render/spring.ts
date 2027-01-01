/** A weight on a spring, which follows whatever it hangs from. */
export class Spring {
  at = 0;
  private speed = 0;

  /** How quickly it catches up, and how soon it comes to rest: below 1 it swings past its place first. */
  constructor(private quick: number, private settle: number) {}

  /** In small steps, so that it moves the same at any frame rate. */
  follow(goal: number, dt: number): number {
    const steps = Math.max(1, Math.ceil(dt * 240)), step = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.speed += ((goal - this.at) * this.quick ** 2 - this.speed * 2 * this.settle * this.quick) * step;
      this.at += this.speed * step;
    }
    return this.at;
  }

  push(speed: number): void {
    this.speed += speed;
  }
}

/** Nearest way round from one direction to another, in radians. */
export const between = (from: number, to: number) => {
  const round = 2 * Math.PI;
  return ((((to - from + Math.PI) % round) + round) % round) - Math.PI;
};

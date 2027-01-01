import { expect, it } from 'vitest';
import { Sparks } from '../src/render/sparks';

it('keeps a flash with the hand that it comes from, also on the run, for as long as it is bright', () => {
  const sparks = new Sparks(), speed = 8, dt = 1 / 60;
  sparks.spray(1, { x: 0, y: 1.4, z: 0 }, { color: 0xff7a35, spread: 0, speed: 0, life: 0.3, size: 1.6, weight: 0, along: { x: speed, y: 0, z: 0 } });
  for (let i = 1; i <= 9; i++) {
    sparks.update(dt, 500);
    expect(Math.abs(sparks.points.geometry.getAttribute('position').getX(0) - speed * i * dt)).toBeLessThan(0.25);
  }
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import bodyData from '../src/assets/body/body.bin?inline';
import { Body } from '../src/render/body';
import { Expression, LOOK_IDS, type LookId } from '../src/render/expression';
import { UNIT } from '../src/render/face';

const body = new Body(new THREE.Group(), bodyData), level = body.size.head.eyes;

function start() {
  const face = new THREE.Mesh(body.geometry('head')), lashes = new THREE.Mesh(body.geometry('lashes'));
  const expression = new Expression({ face, lashes }, level);
  const seconds = (time: number, now: { charge?: number; over?: number; health?: number } = {}) => {
    for (let t = 0; t < time; t += 1 / 60) expression.update({ charge: 0, over: 0, health: 100, ...now }, 1 / 60);
  };
  const shown = (id: LookId) => face.morphTargetInfluences![LOOK_IDS.indexOf(id)]!;
  return { expression, face, lashes, seconds, shown };
}

/** Where a point is while a look is shown this strongly: her right, up and forwards. */
function place(geometry: THREE.BufferGeometry, i: number, look = 0, share = 0): [number, number, number] {
  const at = geometry.getAttribute('position'), by = geometry.morphAttributes.position![look]!;
  return [(at.getX(i) + share * by.getX(i)) / UNIT, (at.getY(i) + share * by.getY(i) - level) / UNIT, -(at.getZ(i) + share * by.getZ(i)) / UNIT];
}

describe('what her face shows', () => {
  it('is nothing until something happens, and nothing again afterwards', () => {
    const { expression, seconds, shown } = start();
    seconds(1);
    expect(LOOK_IDS.map(shown)).toEqual([0, 0, 0]);
    expression.fire(true);
    seconds(0.3, { health: 60 });
    seconds(0.5, { charge: 1, health: 60 });
    seconds(4, { health: 60 });
    expect(LOOK_IDS.map(shown)).toEqual([0, 0, 0]);
  });

  it('smirks after quick shots, and not after charged ones', () => {
    const { expression, seconds, shown } = start();
    seconds(0.1);
    expression.fire(true);
    seconds(0.15);
    expect(shown('smirk')).toBeGreaterThan(0.9);
    seconds(3);
    expression.fire(false);
    seconds(0.15);
    expect(shown('smirk')).toBe(0);
  });

  it('stares harder the longer a charge builds, and hardest at gold', () => {
    const { seconds, shown } = start();
    seconds(0.6, { charge: 0.4 });
    const some = shown('stare');
    seconds(0.6, { charge: 1 });
    const full = shown('stare');
    seconds(0.8, { charge: 1, over: 1 });
    expect(some).toBeGreaterThan(0.05);
    expect(full).toBeGreaterThan(some + 0.2);
    expect(shown('stare')).toBeGreaterThan(full + 0.3);
  });

  it('winces when she is hurt, whatever else she does, and not when she is healed', () => {
    const { expression, seconds, shown } = start();
    seconds(1, { charge: 1, health: 50 });
    expression.fire(true);
    seconds(0.15, { charge: 1, health: 10 });
    expect(shown('wince')).toBeGreaterThan(0.9);
    expect(shown('stare') + shown('smirk')).toBeLessThan(0.1);
    seconds(3, { health: 10 });
    seconds(0.1, { health: 100 });
    expect(shown('wince')).toBe(0);
  });

  it('winces more at a hard hit than at a light one', () => {
    const light = start(), hard = start();
    for (const { seconds } of [light, hard]) seconds(0.1);
    light.seconds(0.12, { health: 97 });
    hard.seconds(0.12, { health: 50 });
    expect(hard.shown('wince')).toBeGreaterThan(light.shown('wince') + 0.2);
  });
});

describe('the shapes of the looks', () => {
  const { face, lashes } = start(), eyes = body.geometry('eyes').getAttribute('position');
  /** How far forward the eye is at a place, taken from its nearest point. */
  const eyeAt = (x: number, y: number) => {
    let best = Infinity, forward = 0;
    for (let i = 0; i < eyes.count; i++) {
      const d = (eyes.getX(i) / UNIT - x) ** 2 + ((eyes.getY(i) - level) / UNIT - y) ** 2;
      if (d < best) [best, forward] = [d, -eyes.getZ(i) / UNIT];
    }
    return best < 2 ? forward : -Infinity;
  };

  it('leave the back of her head and her neck alone', () => {
    const { geometry } = face;
    for (const by of geometry.morphAttributes.position!) for (let i = 0; i < by.count; i++) {
      const [, y, z] = place(geometry, i);
      if (z < 50 || y > 62) expect(by.getX(i) ** 2 + by.getY(i) ** 2 + by.getZ(i) ** 2).toBe(0);
    }
  });

  it('keep the lids in front of the eyes, also halfway', () => {
    const { geometry } = face, count = geometry.getAttribute('position').count;
    // Points of the lids, without the rim that runs back behind their edge.
    const lids = Array.from({ length: count }, (_, i) => i).filter((i) => {
      const [x, y, z] = place(geometry, i);
      return Math.abs(x) > 19 && Math.abs(x) < 55 && Math.abs(y) < 12 && z > eyeAt(x, y);
    });
    expect(lids.length).toBeGreaterThan(200);
    let least = Infinity;
    LOOK_IDS.forEach((_, look) => {
      for (const share of [0.5, 1]) for (const i of lids) {
        const [x, y, z] = place(geometry, i, look, share);
        least = Math.min(least, z - eyeAt(x, y));
      }
    });
    expect(least).toBeGreaterThan(0);
  });

  it('move the line on the lid along with the edge of the lid', () => {
    const wince = LOOK_IDS.indexOf('wince'), { geometry } = face;
    // The middle of the upper edge, on the lid and in the line painted along it.
    const middle = (shape: THREE.BufferGeometry) => {
      let best = Infinity, found = 0;
      for (let i = 0; i < shape.getAttribute('position').count; i++) {
        const [x, y, z] = place(shape, i), d = Math.hypot(x - 40, y - 4.6);
        if (z > 118 && d < best) [best, found] = [d, i];
      }
      return found;
    };
    const lid = middle(geometry), line = middle(lashes.geometry);
    const down = place(geometry, lid)[1] - place(geometry, lid, wince, 1)[1];
    expect(down).toBeGreaterThan(4);
    expect(place(lashes.geometry, line)[1] - place(lashes.geometry, line, wince, 1)[1]).toBeCloseTo(down, 0);
  });
});

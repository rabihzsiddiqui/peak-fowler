import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Bolts, type Flying, type Style } from '../src/render/bolts';
import { CRACKLING } from '../src/render/crackleBolts';

const DT = 1 / 60, SPEED = 70, JOINS = 9;
const START = new THREE.Vector3(0, 1.6, 0), HAND = new THREE.Vector3(0.3, 1.3, -0.5), AHEAD = new THREE.Vector3(0, 0, -1);
const KINDS = { quick: { size: 0.6, charge: 0, over: false }, full: { size: 2.7, charge: 1, over: false }, gold: { size: 4.8, charge: 1, over: true } };

/** A Bolt that has come so many metres. */
const flying = (far: number, kind: keyof typeof KINDS = 'quick'): Flying => ({ place: START.clone().addScaledVector(AHEAD, far), start: START, hand: HAND, velocity: AHEAD.clone().multiplyScalar(SPEED), yours: true, ...KINDS[kind] });

/** Seconds that a Bolt's trail can still be seen after it struck something 25 metres away. */
function lingers(kind: keyof typeof KINDS, style?: Style): number {
  const bolts = new Bolts(JOINS, style);
  let far = 0;
  for (; far < 25; far += SPEED * DT) {
    bolts.show(1, flying(far, kind));
    bolts.update(DT);
  }
  bolts.land(START.clone().addScaledVector(AHEAD, 25));
  let time = 0;
  for (; time < 3 && bolts.mesh.visible; time += DT) bolts.update(DT);
  return time;
}

describe('Bolts in the air', () => {
  it('leave from the hand and drift onto their true path', () => {
    const bolts = new Bolts(JOINS);
    expect(bolts.show(1, flying(0)).distanceTo(HAND)).toBeCloseTo(0);
    const half = bolts.show(1, flying(JOINS / 2));
    expect(half.x).toBeCloseTo(HAND.x / 2);
    const { place } = flying(JOINS + 1);
    expect(bolts.show(1, { ...flying(JOINS + 1), place }).distanceTo(place)).toBeCloseTo(0);
  });

  it('are one thing to draw, however many there are, and nothing without any', () => {
    const bolts = new Bolts(JOINS);
    bolts.update(DT);
    expect(bolts.mesh.visible).toBe(false);
    for (let i = 0; i < 12; i++) bolts.show(i, flying(i * 2));
    bolts.update(DT);
    expect(bolts.mesh.visible).toBe(true);
    expect(bolts.mesh.geometry.instanceCount).toBe(12);
    // More than there is room for do no harm.
    for (let i = 0; i < 90; i++) bolts.show(i, flying(i * 0.5));
    bolts.update(DT);
    expect(bolts.mesh.geometry.instanceCount).toBe(48);
  });

  it('leave a swirl that is soon gone behind a quick one, and lasts longer behind a charged one', () => {
    const [quick, full, gold] = [lingers('quick'), lingers('full'), lingers('gold')];
    expect(quick).toBeGreaterThan(0.02);
    expect(quick).toBeLessThan(0.12);
    expect(full).toBeGreaterThan(quick * 2);
    expect(gold).toBeGreaterThan(full);
    expect(gold).toBeLessThan(0.4);
  });

  it("leave Tusk's crack in the air for just as long as Kestrel's swirl, and are one thing to draw too", () => {
    for (const kind of ['quick', 'full'] as const) expect(lingers(kind, CRACKLING)).toBeCloseTo(lingers(kind));
    const bolts = new Bolts(JOINS, CRACKLING);
    for (let i = 0; i < 12; i++) bolts.show(i, flying(i * 2));
    bolts.update(DT);
    expect(bolts.mesh.children).toHaveLength(0);
    expect(bolts.mesh.geometry.instanceCount).toBe(12);
  });

  it('open their swirl on the way only behind your own hand', () => {
    const bolts = new Bolts(JOINS), own = bolts.mesh.geometry.getAttribute('own');
    bolts.show(1, flying(5, 'full'));
    bolts.show(2, { ...flying(5, 'full'), yours: false });
    bolts.update(DT);
    expect([own.getW(0), own.getW(1)]).toEqual([1, 0]);
  });

  it('are gone with the last game', () => {
    const bolts = new Bolts(JOINS);
    bolts.show(1, flying(5));
    bolts.update(DT);
    bolts.clear();
    expect(bolts.mesh.visible).toBe(false);
    bolts.update(DT);
    expect(bolts.mesh.visible).toBe(false);
  });
});

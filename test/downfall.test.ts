import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CRUMBLE, Fall, SHAFT_AT } from '../src/render/downfall';

const at = (age: number, push = new THREE.Vector3(0, 0, -1)) => Object.assign(new Fall(new THREE.Vector3(), push), { age });

describe('a defeat', () => {
  it('leaves the body nearly whole at the blow and nothing of it at the end', () => {
    expect(at(0).gone).toBeLessThan(0.05);
    expect(at(CRUMBLE).gone).toBeCloseTo(1);
    expect(at(CRUMBLE).over).toBe(true);
    expect(SHAFT_AT).toBeLessThan(CRUMBLE);
  });

  it('throws the body away from the blow, with the head going furthest', () => {
    const body = new THREE.Object3D();
    at(CRUMBLE).carry(body);
    const head = new THREE.Vector3(0, 1.7, 0).applyQuaternion(body.quaternion).add(body.position);
    expect(body.position.z).toBeLessThan(-0.3);
    expect(head.z).toBeLessThan(body.position.z - 0.3);
  });

  it('only lifts someone who defeated themselves', () => {
    const body = new THREE.Object3D();
    at(CRUMBLE, new THREE.Vector3()).carry(body);
    expect(body.position.x).toBe(0);
    expect(body.position.y).toBeGreaterThan(0);
    expect(body.quaternion.w).toBe(1);
  });
});

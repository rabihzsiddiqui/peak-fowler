import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { World } from '../src/render/world';

describe('what is in an arena', () => {
  it('is worked out while it shows, and catches up when it shows again', () => {
    const world = new World(), scene = new THREE.Scene().add(world), hunter = new THREE.Group(), hand = new THREE.Object3D();
    hand.position.set(0, 1, 0);
    world.add(hunter.add(hand));
    const place = () => new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld).toArray();
    hunter.position.x = 2;
    scene.updateMatrixWorld();
    expect(place()).toEqual([2, 1, 0]);
    hunter.visible = false;
    hunter.position.x = 5;
    scene.updateMatrixWorld();
    expect(place()).toEqual([2, 1, 0]);
    // Asking for a place always gives the right one, hidden or not.
    expect(hand.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([5, 1, 0]);
    hunter.position.x = 7;
    hunter.visible = true;
    scene.updateMatrixWorld();
    expect(place()).toEqual([7, 1, 0]);
  });
});

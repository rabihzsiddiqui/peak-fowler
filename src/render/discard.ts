import * as THREE from 'three';
import { isNight } from './night';
import { isShared } from './palette';
import { isKept } from './stonework';

/** Frees what an object holds on the graphics card, except for pictures that others still use. */
export function discard(part: THREE.Object3D): void {
  part.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
    object.geometry.dispose();
    const { map } = object.material;
    if (!isShared(map) && !isKept(map) && !isNight(map)) map?.dispose();
    object.material.dispose();
  });
}

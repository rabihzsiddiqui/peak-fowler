import * as THREE from 'three';
import { isSky } from './sky';
import { isShared } from './palette';
import { isKept } from './stonework';

/** Frees what an object holds on the graphics card, except for pictures that others still use. */
export function discard(part: THREE.Object3D): void {
  part.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
    // A mark that has been folded over stairs has two shapes (drape.ts).
    for (const shape of new Set<THREE.BufferGeometry | undefined>([object.geometry, object.userData.flat, object.userData.folded])) shape?.dispose();
    const { map } = object.material;
    if (!isShared(map) && !isKept(map) && !isSky(map)) map?.dispose();
    object.material.dispose();
  });
}

import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';

export const INK = 0x33203a;
export const GOLD = 0xe8b04a;
export const LEATHER = 0x7a4a34;
export const CREAM = 0xf6e7c5;
export const LEAF = 0x5f9e4f;

export const SPELL_COLOURS: Record<SpellId, number> = { bolt: 0x8fe9ff, ember: 0xff8a3c, ray: 0xffe27a };
/** You, then each opponent. */
export const PLAYER_COLOURS = [0x3f7fc0, 0xb8443f, 0x7d4fa8, 0x3f8f5f];
export const SKIN: Record<HunterId, number> = { kestrel: 0xc98e63, tusk: 0x8d5a3b };

/** A flat-shaded mesh with inked edges, the look every object in the game shares. */
export function inked(geometry: THREE.BufferGeometry, color: number, ink = INK): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), new THREE.LineBasicMaterial({ color: ink })));
  return mesh;
}

/** A tapered tube along z. `front` is the radius at the end facing forward (-z). */
export const tube = (back: number, front: number, length: number, z = 0, sides = 8) =>
  new THREE.CylinderGeometry(front, back, length, sides).rotateX(-Math.PI / 2).translate(0, 0, z);

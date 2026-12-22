import * as THREE from 'three';
import type { HunterId, WeaponId } from '../sim/arsenal';

export const INK = 0x0c2a2f;
export const HOT = 0xff7043;
const TEAL = 0x2f7f86;
const CREAM = 0xf4e9c9;

export const WEAPON_COLOURS: Record<WeaponId, number> = { pulse: 0xfff3b0, lob: 0xe9b949, beam: 0xb79cff };
export const HUNTER_COLOURS: Record<HunterId, number> = { kestrel: 0x3f9fc4, tusk: 0xb0553a };

/** A flat-shaded mesh with inked edges, the look every object in the game shares. */
export function inked(geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: INK })));
  return mesh;
}

/** A tube along z. `front` is the radius at the end facing forward (-z). */
const tube = (back: number, front: number, length: number, z: number) =>
  new THREE.CylinderGeometry(front, back, length, 8).rotateX(-Math.PI / 2).translate(0, 0, z);

/** The arm cannon, with a different barrel for each weapon type. */
export function buildCannon(): { group: THREE.Group; barrels: Record<WeaponId, THREE.Object3D>; arms: Record<HunterId, THREE.Object3D> } {
  const group = new THREE.Group();
  const arms = {
    kestrel: inked(tube(0.13, 0.12, 0.5, -0.15), HUNTER_COLOURS.kestrel),
    tusk: inked(tube(0.16, 0.14, 0.5, -0.15), HUNTER_COLOURS.tusk),
  };
  group.add(arms.kestrel, arms.tusk, inked(tube(0.15, 0.15, 0.08, -0.42), CREAM));

  const barrel = (...parts: THREE.Mesh[]) => {
    const object = new THREE.Group();
    object.add(...parts);
    group.add(object);
    return object;
  };
  const barrels = {
    pulse: barrel(inked(tube(0.11, 0.07, 0.24, -0.58), WEAPON_COLOURS.pulse)),
    lob: barrel(inked(tube(0.1, 0.17, 0.22, -0.57), WEAPON_COLOURS.lob)),
    beam: barrel(
      inked(tube(0.04, 0.03, 0.5, -0.7), WEAPON_COLOURS.beam),
      inked(tube(0.09, 0.09, 0.05, -0.56), TEAL),
      inked(tube(0.07, 0.07, 0.05, -0.7), TEAL),
    ),
  };
  return { group, barrels, arms };
}

/** What each hunter looks like in their movement form, standing on y = 0 and facing -z. */
export function buildForms(): Record<HunterId, THREE.Group> {
  const skimmer = new THREE.Group();
  const wing = new THREE.ConeGeometry(0.62, 1.3, 4).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.18, 1);
  const body = inked(wing, HUNTER_COLOURS.kestrel);
  body.position.y = 0.34;
  const cockpit = inked(new THREE.IcosahedronGeometry(0.2, 0), HOT);
  cockpit.position.set(0, 0.42, 0.15);
  const fins = [-1, 1].map((side) => {
    const fin = inked(new THREE.BoxGeometry(0.05, 0.3, 0.35), CREAM);
    fin.position.set(side * 0.34, 0.48, 0.5);
    fin.rotation.z = -side * 0.4;
    return fin;
  });
  skimmer.add(body, cockpit, ...fins);

  const rammer = new THREE.Group();
  const shell = inked(new THREE.DodecahedronGeometry(0.5, 0).scale(1, 0.9, 1.15), HUNTER_COLOURS.tusk);
  shell.position.y = 0.52;
  const plate = inked(new THREE.BoxGeometry(0.8, 0.6, 0.16), CREAM);
  plate.position.set(0, 0.45, -0.6);
  plate.rotation.x = -0.25;
  const horns = [-1, 1].map((side) => {
    const horn = inked(new THREE.ConeGeometry(0.1, 0.45, 6).rotateX(-Math.PI / 2), HOT);
    horn.position.set(side * 0.28, 0.6, -0.85);
    return horn;
  });
  rammer.add(shell, plate, ...horns);

  return { kestrel: skimmer, tusk: rammer };
}

export function buildPickup(weapon: WeaponId): THREE.Group {
  const group = new THREE.Group();
  const gem = inked(new THREE.OctahedronGeometry(0.28, 0), WEAPON_COLOURS[weapon]);
  gem.position.y = 0.6;
  const base = inked(new THREE.CylinderGeometry(0.5, 0.6, 0.1, 8), TEAL);
  base.position.y = 0.05;
  group.add(gem, base);
  return group;
}

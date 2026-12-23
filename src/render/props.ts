import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import type { Pickup } from '../sim/game';
import { carved, glowSprite, GOLD, LEATHER, SPELL_COLOURS, STONE } from './palette';

function place<T extends THREE.Object3D>(mesh: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T {
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
}

/** A pickup on a stone plinth. The first child spins and disappears when taken. */
export function buildPickup(kind: Pickup['kind']): THREE.Group {
  const group = new THREE.Group();
  const item = new THREE.Group();
  if (kind === 'health') {
    item.add(
      carved(new THREE.IcosahedronGeometry(0.24, 1).scale(1, 0.92, 1), 0xb3222e, { glow: 0.35 }),
      place(carved(new THREE.CylinderGeometry(0.02, 0.03, 0.16, 5), LEATHER), 0, 0.26, 0, 0, 0, 0.2),
      place(carved(new THREE.OctahedronGeometry(0.11, 0).scale(1.2, 0.2, 0.6), 0x3d5a3c), 0.12, 0.3, 0, 0, 0, 0.3),
    );
  } else {
    item.add(carved(new THREE.OctahedronGeometry(0.24, 0).scale(0.8, 1.35, 0.8), SPELL_COLOURS[kind as SpellId], { glow: 0.7, roughness: 0.2 }));
  }
  item.add(glowSprite(kind === 'health' ? 0xff4a55 : SPELL_COLOURS[kind as SpellId], 1.3, 0.45));
  item.position.y = 0.62;
  group.add(
    item,
    place(carved(new THREE.CylinderGeometry(0.42, 0.55, 0.12, 8), STONE), 0, 0.06, 0),
    place(carved(new THREE.CylinderGeometry(0.44, 0.44, 0.03, 8), GOLD), 0, 0.13, 0),
  );
  return group;
}

/** A ring of stones with a spiral of wind that throws people into the air. */
export function buildPad(): THREE.Group {
  const group = new THREE.Group();
  group.add(place(carved(new THREE.CylinderGeometry(0.95, 1.1, 0.08, 10), STONE), 0, 0.04, 0));
  const wind = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.75 - i * 0.17, 0.035, 5, 18, Math.PI * 1.5).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x8f9dff, transparent: true, opacity: 0.8 }),
    );
    ring.position.y = 0.16 + i * 0.28;
    ring.rotation.y = i * 2;
    wind.add(ring);
  }
  group.add(wind, place(glowSprite(0x6f7dff, 2.6, 0.35), 0, 0.4, 0));
  return group;
}

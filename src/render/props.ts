import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';
import type { Pickup } from '../sim/game';
import { CREAM, GOLD, inked, LEAF, LEATHER, SKIN, SPELL_COLOURS, tube } from './palette';

const STONE = 0xb9ab98;

function place(mesh: THREE.Mesh, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
}

/** The animals hunters turn into, standing on y = 0 and facing -z. `cloth` marks whose it is. */
export function buildForm(hunter: HunterId, cloth: number): THREE.Group {
  const group = new THREE.Group();
  if (hunter === 'kestrel') {
    const body = inked(new THREE.IcosahedronGeometry(0.24, 1).scale(0.8, 0.7, 1.7), 0xa8663c);
    const head = inked(new THREE.IcosahedronGeometry(0.15, 1), CREAM);
    const beak = inked(new THREE.ConeGeometry(0.05, 0.16, 5).rotateX(-Math.PI / 2), GOLD);
    const tail = inked(new THREE.ConeGeometry(0.2, 0.5, 4).rotateX(-Math.PI / 2).scale(1, 0.15, 1), 0x7a4a2c);
    const scarf = inked(tube(0.17, 0.15, 0.1), cloth);
    group.add(
      place(body, 0, 0.38, 0), place(head, 0, 0.5, -0.42), place(beak, 0, 0.47, -0.6),
      place(tail, 0, 0.38, 0.55), place(scarf, 0, 0.46, -0.28),
    );
    for (const side of [-1, 1]) {
      const wing = new THREE.Group();
      wing.name = side < 0 ? 'left-wing' : 'right-wing';
      wing.position.set(side * 0.12, 0.44, -0.02);
      const feathers = new THREE.ConeGeometry(0.28, 0.95, 4).scale(1, 1, 0.14).rotateX(-Math.PI / 2);
      wing.add(place(inked(feathers, 0x8f5530), side * 0.48, 0, 0.05, 0, -side * Math.PI / 2, 0));
      group.add(wing);
    }
    return group;
  }

  const fur = 0x6d4634;
  group.add(
    place(inked(new THREE.IcosahedronGeometry(0.46, 1).scale(0.85, 0.85, 1.25), fur), 0, 0.6, 0.08),
    place(inked(new THREE.IcosahedronGeometry(0.28, 1), fur), 0, 0.58, -0.55),
    place(inked(tube(0.16, 0.13, 0.24), 0xc08a74), 0, 0.5, -0.84),
    place(inked(new THREE.BoxGeometry(0.1, 0.16, 0.8), 0x3d2620), 0, 1, 0),
    place(inked(new THREE.CylinderGeometry(0.42, 0.42, 0.26, 8).rotateX(Math.PI / 2).scale(1, 0.96, 1), cloth), 0, 0.62, 0.12),
  );
  for (const side of [-1, 1]) {
    group.add(
      place(inked(new THREE.ConeGeometry(0.045, 0.3, 5), CREAM), side * 0.17, 0.56, -0.86, -0.5, 0, -side * 0.35),
      place(inked(new THREE.ConeGeometry(0.08, 0.18, 4), fur), side * 0.18, 0.86, -0.5, 0, 0, -side * 0.4),
      place(inked(new THREE.CylinderGeometry(0.08, 0.06, 0.34, 6), 0x3d2620), side * 0.24, 0.17, -0.3),
      place(inked(new THREE.CylinderGeometry(0.08, 0.06, 0.34, 6), 0x3d2620), side * 0.24, 0.17, 0.42),
    );
  }
  return group;
}

/** A hooded hunter, 1.8 m tall. The part named "arm" tilts with their aim, and "magic" shows their spell. */
export function buildHunter(hunter: HunterId, cloth: number): THREE.Group {
  const group = new THREE.Group();
  const broad = hunter === 'tusk' ? 1.25 : 1;
  const skin = SKIN[hunter];
  const wide = (g: THREE.BufferGeometry) => g.scale(broad, 1, broad);
  group.add(
    place(inked(wide(new THREE.CylinderGeometry(0.17, 0.36, 0.95, 8)), cloth), 0, 0.5, 0),
    place(inked(wide(new THREE.CylinderGeometry(0.18, 0.18, 0.09, 8)), GOLD), 0, 0.96, 0),
    place(inked(wide(new THREE.CylinderGeometry(0.25, 0.17, 0.42, 8)), cloth), 0, 1.2, 0),
    place(inked(new THREE.IcosahedronGeometry(0.16, 1), skin), 0, 1.58, -0.03),
  );
  if (hunter === 'kestrel') {
    group.add(
      place(inked(new THREE.ConeGeometry(0.23, 0.46, 7), cloth), 0, 1.73, 0.05, 0.25),
      place(inked(new THREE.ConeGeometry(0.04, 0.4, 4).scale(1, 1, 0.3), CREAM), 0.17, 1.86, 0.08, 0.5, 0, -0.35),
    );
  } else {
    group.add(
      place(inked(new THREE.IcosahedronGeometry(0.34, 0).scale(1.25, 0.45, 1), LEATHER), 0, 1.4, 0.02),
      place(inked(new THREE.CylinderGeometry(0.12, 0.2, 0.16, 7), LEATHER), 0, 1.72, 0),
    );
    for (const side of [-1, 1]) {
      group.add(place(inked(new THREE.ConeGeometry(0.045, 0.3, 5), CREAM), side * 0.23, 1.78, -0.02, 0, 0, -side * 0.7));
    }
  }

  const arm = new THREE.Group();
  arm.name = 'arm';
  arm.position.set(0.26 * broad, 1.32, -0.02);
  arm.add(inked(tube(0.1, 0.08, 0.36, -0.18), cloth), inked(tube(0.045, 0.06, 0.16, -0.43), skin));
  const magic = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), new THREE.MeshBasicMaterial());
  magic.name = 'magic';
  magic.position.z = -0.62;
  arm.add(magic);
  const other = place(inked(new THREE.CylinderGeometry(0.08, 0.06, 0.5, 6), cloth), -0.28 * broad, 1.12, 0, 0, 0, -0.25);
  group.add(arm, other);
  return group;
}

/** A pickup on a stone plinth. The first child spins and disappears when taken. */
export function buildPickup(kind: Pickup['kind']): THREE.Group {
  const group = new THREE.Group();
  const item = new THREE.Group();
  if (kind === 'health') {
    item.add(
      inked(new THREE.IcosahedronGeometry(0.24, 1).scale(1, 0.92, 1), 0xd8383f),
      place(inked(new THREE.CylinderGeometry(0.02, 0.03, 0.16, 5), LEATHER), 0, 0.26, 0, 0, 0, 0.2),
      place(inked(new THREE.OctahedronGeometry(0.11, 0).scale(1.2, 0.2, 0.6), LEAF), 0.12, 0.3, 0, 0, 0, 0.3),
    );
  } else {
    item.add(inked(new THREE.OctahedronGeometry(0.24, 0).scale(0.8, 1.35, 0.8), SPELL_COLOURS[kind as SpellId]));
  }
  item.position.y = 0.62;
  group.add(
    item,
    place(inked(new THREE.CylinderGeometry(0.42, 0.55, 0.12, 8), STONE), 0, 0.06, 0),
    place(inked(new THREE.CylinderGeometry(0.44, 0.44, 0.03, 8), GOLD), 0, 0.13, 0),
  );
  return group;
}

/** A ring of stones with a spiral of wind that throws people into the air. */
export function buildPad(): THREE.Group {
  const group = new THREE.Group();
  group.add(place(inked(new THREE.CylinderGeometry(0.95, 1.1, 0.08, 10), STONE), 0, 0.04, 0));
  const wind = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.75 - i * 0.17, 0.035, 5, 18, Math.PI * 1.5).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xd8fbff }),
    );
    ring.position.y = 0.16 + i * 0.28;
    ring.rotation.y = i * 2;
    wind.add(ring);
  }
  group.add(wind);
  return group;
}

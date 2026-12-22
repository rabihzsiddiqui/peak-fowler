import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import type { Pickup, Player } from '../sim/game';
import { carryAnimal, carryHunter, ease, pathOf, Shine, swell } from './change';
import type { Figure, Motion } from './figure';
import { BONE, carved, glowSprite, GOLD, LEATHER, SKIN, SPELL_COLOURS, STONE, tube } from './palette';

function place<T extends THREE.Object3D>(mesh: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T {
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
}

/** A wing that lies flat and points out to one side. */
function buildWing(side: number): THREE.Group {
  const wing = new THREE.Group();
  wing.name = side < 0 ? 'left-wing' : 'right-wing';
  const feathers = new THREE.ConeGeometry(0.28, 0.95, 4).scale(1, 1, 0.14).rotateX(-Math.PI / 2);
  wing.add(place(carved(feathers, 0x8f5530), side * 0.48, 0, 0.05, 0, -side * Math.PI / 2, 0));
  return wing;
}

/** The stand-in bird, standing on y = 0 and facing -z. `cloth` marks whose it is. */
function buildForm(cloth: number): THREE.Group {
  const group = new THREE.Group();
  const body = carved(new THREE.IcosahedronGeometry(0.24, 1).scale(0.8, 0.7, 1.7), 0xa8663c);
  const head = carved(new THREE.IcosahedronGeometry(0.15, 1), BONE);
  const beak = carved(new THREE.ConeGeometry(0.05, 0.16, 5).rotateX(-Math.PI / 2), GOLD);
  const tail = carved(new THREE.ConeGeometry(0.2, 0.5, 4).rotateX(-Math.PI / 2).scale(1, 0.15, 1), 0x7a4a2c);
  const scarf = carved(tube(0.17, 0.15, 0.1), cloth);
  group.add(
    place(body, 0, 0.38, 0), place(head, 0, 0.5, -0.42), place(beak, 0, 0.47, -0.6),
    place(tail, 0, 0.38, 0.55), place(scarf, 0, 0.46, -0.28),
  );
  for (const side of [-1, 1]) group.add(place(buildWing(side), side * 0.12, 0.44, -0.02));
  return group;
}

/** A hooded stand-in hunter, 1.8 m tall. The part named "arm" tilts with their aim, and "magic" shows their spell. */
function buildHunter(cloth: number): THREE.Group {
  const group = new THREE.Group();
  const skin = SKIN.kestrel;
  group.add(
    place(carved(new THREE.CylinderGeometry(0.17, 0.36, 0.95, 8).translate(0, -0.475, 0), cloth), 0, 0.975, 0),
    place(carved(new THREE.CylinderGeometry(0.18, 0.18, 0.09, 8), GOLD), 0, 0.96, 0),
    place(carved(new THREE.CylinderGeometry(0.25, 0.17, 0.42, 8), cloth), 0, 1.2, 0),
    place(carved(new THREE.IcosahedronGeometry(0.16, 1), skin), 0, 1.58, -0.03),
    place(carved(new THREE.ConeGeometry(0.23, 0.46, 7), cloth), 0, 1.73, 0.05, 0.25),
    place(carved(new THREE.ConeGeometry(0.04, 0.4, 4).scale(1, 1, 0.3), BONE), 0.17, 1.86, 0.08, 0.5, 0, -0.35),
  );

  const arm = new THREE.Group();
  arm.name = 'arm';
  arm.position.set(0.26, 1.32, -0.02);
  arm.add(carved(tube(0.1, 0.08, 0.36, -0.18), cloth), carved(tube(0.045, 0.06, 0.16, -0.43), skin));
  const magic = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), new THREE.MeshBasicMaterial());
  magic.name = 'magic';
  magic.position.z = -0.62;
  arm.add(magic);
  // The other arm hangs from the shoulder.
  const other = place(new THREE.Group(), -0.24, 1.36, 0, 0, 0, -0.25);
  other.name = 'other';
  other.add(place(carved(new THREE.CylinderGeometry(0.08, 0.06, 0.5, 6), cloth), 0, -0.25, 0));
  group.add(arm, other);
  return group;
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

/** Opposing Kestrels, for now: a simple hooded figure and bird. */
export class Rival implements Figure {
  readonly group = new THREE.Group();
  readonly focus: THREE.Object3D;
  private figure: THREE.Group;
  private arm: THREE.Object3D;
  private other: THREE.Object3D;
  private wings: THREE.Group[];
  private shine: Shine;

  constructor(cloth: number) {
    this.figure = buildHunter(cloth);
    this.group.add(this.figure);
    this.arm = this.figure.getObjectByName('arm')!;
    this.other = this.figure.getObjectByName('other')!;
    this.focus = this.figure.getObjectByName('magic')!;
    // Wings folded away in the cloak until the change. They are built lying flat, so stand them up.
    this.wings = [-1, 1].map((side) => place(buildWing(side), side * 0.16, 1.34, 0.08, Math.PI / 2));
    this.figure.add(...this.wings);
    this.shine = new Shine(this.figure, 0x3f6dff);
  }

  update(p: Player, { time, stride, drift, pitch, change }: Motion): void {
    const { amount } = change;
    const walk = 1 - ease(amount, 0, 0.2);
    const bob = Math.abs(Math.sin(stride * 1.6)) * 0.07 * Math.min(1, Math.hypot(drift.x, drift.z) / 4);
    const path = pathOf('kestrel', change);
    carryHunter(this.figure, 'kestrel', path, 0, bob * walk);
    this.shine.set(path.shine);

    // Both arms sweep out to the sides and the wings open along them.
    const spread = ease(amount, 0.1, 0.38);
    this.arm.rotation.set(pitch * walk, -1.5 * spread, 0);
    this.other.rotation.set(0, 0, -0.25 - 1.3 * spread);
    const stroke = 0.5 * swell(amount, 0.34, 0.6) - 0.45 * swell(amount, 0.12, 0.42);
    this.wings.forEach((wing, i) => {
      wing.visible = spread > 0;
      wing.scale.setScalar(Math.max(0.01, spread * 1.25));
      wing.rotation.y = (i ? 1 : -1) * stroke;
    });
    const magic = this.focus as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    magic.material.color.set(SPELL_COLOURS[p.spell]);
    magic.scale.setScalar((0.6 + p.charge * 1.2 + Math.sin(time * 20) * 0.08) * Math.max(0.01, walk));
  }
}

export class RivalForm implements Figure {
  readonly group = new THREE.Group();
  private animal: THREE.Group;
  private shine: Shine;

  constructor(cloth: number) {
    this.animal = buildForm(cloth);
    this.group.add(this.animal);
    this.shine = new Shine(this.animal, 0x3f6dff);
  }

  update(p: Player, { time, change }: Motion): void {
    const path = pathOf('kestrel', change);
    const settled = ease(change.amount, 0.62, 1);
    this.shine.set(path.shine);
    const own = Math.sin(time * (p.grounded ? 9 : 22)) * (p.grounded ? 0.12 : 0.6);
    const flap = THREE.MathUtils.lerp(-Math.cos((change.amount - 0.5) * Math.PI * 5) * 0.7, own, settled);
    this.animal.getObjectByName('left-wing')!.rotation.z = -flap;
    this.animal.getObjectByName('right-wing')!.rotation.z = flap;
    carryAnimal(this.animal, path, 0.42);
  }
}

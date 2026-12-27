import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Room, Solid, SolidStyle, Theme } from '../sim/room';
import { banners } from './banners';
import { Beyond } from './beyond';
import { type Fire, wallFires } from './fires';
import { Fixtures } from './fixtures';
import { mewsOrnaments } from './mews';
import type { Graphics } from '../settings';
import { discard } from './discard';
import { outerEdges } from './ledges';
import { scatter } from './scatter';
import { shelter } from './shelter';
import { skyline, sliceOf } from './skyline';
import { SKIES, skyOver } from './sky';
import { carveStone, crated, weathered, wrapped } from './stonework';
import { glowSprite, LEATHER, shaded } from './palette';

const MOTES = 260;

interface Style {
  material: () => THREE.MeshStandardMaterial;
  shape: (s: Solid) => THREE.BufferGeometry;
}
type Styles = Record<SolidStyle, Style>;

/** Stone, wood and iron with real relief, each with its own shine and damp. */
const CASTLE: Styles = {
  floor: { material: () => weathered('flagstones', 0xa9a8b6, { damp: 1 }), shape: (s) => wrapped(solidGeometry(s), 'flagstones') },
  wall: { material: () => weathered('ashlar', 0x9a99a9, { damp: 0.7 }), shape: (s) => wrapped(solidGeometry(s), 'ashlar') },
  platform: { material: () => weathered('ashlar', 0xc6c4d2, { damp: 0.6 }), shape: (s) => wrapped(solidGeometry(s), 'ashlar') },
  crate: { material: () => weathered('planks', 0xffffff), shape: (s) => crated(solidGeometry(s), s) },
};
/** The same stone, baked to rust and ochre, and dry but for a little seepage. */
const MEWS: Styles = {
  floor: { material: () => weathered('flagstones', 0xc2a27c), shape: (s) => wrapped(solidGeometry(s), 'flagstones') },
  wall: { material: () => weathered('ashlar', 0xb18a62, { damp: 0.25 }), shape: (s) => wrapped(solidGeometry(s), 'ashlar') },
  platform: { material: () => weathered('ashlar', 0xd0a67a), shape: (s) => wrapped(solidGeometry(s), 'ashlar') },
  crate: { material: () => weathered('planks', 0xffe2c0), shape: (s) => crated(solidGeometry(s), s) },
};
const LOOKS: Record<Theme, { styles: Styles; edges: number; motes: [number, number]; mist: [number, number] }> = {
  castle: { styles: CASTLE, edges: 0x8ea2ff, motes: [0x6f9bff, 0xa06bff], mist: [0x4a5bb8, 0x6a48b0] },
  mews: { styles: MEWS, edges: 0xffc98a, motes: [0xffb05e, 0xffd9a0], mist: [0xa0713f, 0x7d4a30] },
};

/** Box geometry for a solid, with its top corners lowered to form the slope of a ramp. */
function solidGeometry(s: Solid): THREE.BufferGeometry {
  const size = new THREE.Vector3(s.max.x - s.min.x, s.max.y - s.min.y, s.max.z - s.min.z);
  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
  geometry.translate(s.min.x + size.x / 2, s.min.y + size.y / 2, s.min.z + size.z / 2);
  const pos = geometry.getAttribute('position');
  if (s.rise) {
    const axis = s.rise[1] as 'x' | 'z';
    const lowSide = s.rise[0] === '+' ? s.min[axis] : s.max[axis];
    for (let i = 0; i < pos.count; i++) {
      const along = axis === 'x' ? pos.getX(i) : pos.getZ(i);
      if (Math.abs(along - lowSide) < 1e-4) pos.setY(i, s.min.y);
    }
    geometry.computeVertexNormals();
  }
  return geometry;
}

export interface Scenery {
  group: THREE.Group;
  /** Follows the player's graphics settings. */
  adjust(graphics: Graphics): void;
  /** Stirs the flames, the mist and the drifting lights. */
  update(time: number, eye: THREE.Vector3): void;
}

/** Everything in a room that players cannot change. */
export function buildScenery(room: Room): Scenery {
  const group = new THREE.Group();
  const look = LOOKS[room.theme];
  shelter(room);
  for (const style of Object.keys(look.styles) as SolidStyle[]) {
    const { material, shape } = look.styles[style];
    const parts = room.solids.filter((s) => s.style === style).map(shape);
    if (!parts.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(parts), material());
    mesh.receiveShadow = true;
    mesh.castShadow = style !== 'floor';
    group.add(mesh);
  }
  // Edges catch a little moonlight, so ledges and ramps stay easy to read in the dark.
  const raised = room.solids.filter((s) => s.style === 'platform' || s.style === 'crate');
  const ledges = new THREE.BufferGeometry();
  ledges.setAttribute('position', new THREE.BufferAttribute(outerEdges(raised.map(solidGeometry), room.solids), 3));
  group.add(new THREE.LineSegments(ledges, new THREE.LineBasicMaterial({ color: look.edges, transparent: true, opacity: 0.32 })));

  const floor = room.solids.find((s) => s.style === 'floor')!;
  const top = Math.max(...room.solids.filter((s) => s.style === 'wall').map((s) => s.max.y));
  const ornaments = room.theme === 'mews' ? mewsOrnaments(top) : castleOrnaments(floor, top);
  const mist = lowMist(floor, look.mist);
  const motes = driftingLights(floor, look.motes);
  const edge = Math.max(floor.max.x, floor.max.z);
  const castle = new THREE.Group();
  const beyond = new Beyond(room.theme);
  let built: Graphics['castle'] = 'off';
  group.add(battlements(floor, top, room.theme), ornaments.group, deadWood(edge), castle, skyOver(room.theme), mist.group, motes.points);
  return {
    group,
    adjust(graphics) {
      carveStone(graphics.surfaces === 'deep', SKIES[room.theme].from);
      mist.thicken(graphics.mist);
      ornaments.adjust(graphics);
      if (built === graphics.castle) return;
      built = graphics.castle;
      discard(castle);
      castle.clear();
      if (built === 'off') return;
      castle.add(...skyline(edge, room.theme, built === 'full'), ...beyond.objects(edge));
    },
    update(time, eye) {
      ornaments.update(time, eye);
      beyond.update(time);
      mist.update(time, eye);
      motes.update(time);
    },
  };
}

function castleOrnaments(floor: Solid, top: number) {
  const fixtures = new Fixtures();
  const fires = wallFires(castleFires(floor, top), 'castle', fixtures);
  const cloths = banners(wallFaces(floor, 1.03).flatMap(({ x, z, turn }) => {
    const sideways = turn === 0 || turn === Math.PI;
    return [-7, 7].map((along) => ({ x: x + (sideways ? along : 0), y: top - 0.7, z: z + (sideways ? 0 : along), turn }));
  }), fixtures);
  const group = new THREE.Group().add(fixtures.build(), cloths.mesh, fires.group);
  return {
    group,
    adjust() {},
    update(time: number) {
      fires.update(time);
      cloths.update(time);
    },
  };
}

/** Broken, pointed stonework along the top of the walls. */
function battlements(floor: Solid, top: number, theme: Theme): THREE.Mesh {
  const random = scatter(91);
  const parts: THREE.BufferGeometry[] = [];
  const add = (x: number, z: number) => {
    const height = 0.7 + random() * 0.7;
    parts.push(new THREE.BoxGeometry(1, height, 1).translate(x, top + height / 2, z));
    if (random() < 0.55) parts.push(new THREE.ConeGeometry(0.62, 1.5, 4).rotateY(Math.PI / 4).translate(x, top + height + 0.75, z));
  };
  for (let x = floor.min.x + 0.5; x < floor.max.x; x += 2) {
    add(x, floor.min.z + 0.5);
    add(x, floor.max.z - 0.5);
  }
  for (let z = floor.min.z + 2.5; z < floor.max.z - 1; z += 2) {
    add(floor.min.x + 0.5, z);
    add(floor.max.x - 0.5, z);
  }
  const merged = mergeGeometries(parts);
  const facets = merged.toNonIndexed();
  facets.computeVertexNormals();
  return shaded(new THREE.Mesh(wrapped(facets, 'ashlar'), weathered('ashlar', theme === 'mews' ? 0xa47f5a : 0x8b8a9c)));
}

/** The inside face of each wall: its middle, and the turn that faces the arena. */
function wallFaces(floor: Solid, inset: number) {
  return [
    { x: floor.min.x + inset, z: 0, turn: Math.PI / 2 },
    { x: floor.max.x - inset, z: 0, turn: -Math.PI / 2 },
    { x: 0, z: floor.min.z + inset, turn: 0 },
    { x: 0, z: floor.max.z - inset, turn: Math.PI },
  ];
}

/** Eight fires, two on each wall. Real lights are costly, so only one of each pair has one, on alternating ends. */
function castleFires(floor: Solid, top: number): Fire[] {
  const height = Math.min(top - 2, 5.4);
  const reach = floor.max.x > 16 ? 13.5 : 3.5;
  return wallFaces(floor, 1.45).flatMap(({ x, z, turn }, side) =>
    [-reach, reach].map((along) => {
      const sideways = turn === 0 || turn === Math.PI;
      const lit = (along > 0) === (side % 2 > 0) === side < 2;
      return { pos: new THREE.Vector3(x + (sideways ? along : 0), height, z + (sideways ? 0 : along)), turn, lit };
    }),
  );
}

/** Slow banks of mist lying on the ground. Mist that can be stirred goes without them, because they would lie still in it. */
function lowMist(floor: Solid, colours: [number, number]) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const random = scatter(63);
  for (let i = 0; i < 46; i++) {
    const angle = random() * 7, far = random() * 36;
    const x = 64 + Math.cos(angle) * far, y = 64 + Math.sin(angle) * far, r = 10 + random() * 16;
    const puff = c.createRadialGradient(x, y, 0, x, y, r);
    puff.addColorStop(0, 'rgb(255 255 255 / 0.16)');
    puff.addColorStop(1, 'rgb(255 255 255 / 0)');
    c.fillStyle = puff;
    c.fillRect(0, 0, 128, 128);
  }
  const map = new THREE.CanvasTexture(canvas);
  const group = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const edge = floor.max.x - 1;
  const banks = Array.from({ length: 22 }, (_, i) => {
    const material = new THREE.MeshBasicMaterial({ map, color: colours[i % 3 ? 0 : 1], transparent: true, depthWrite: false, opacity: 0.3 });
    const bank = new THREE.Mesh(geometry, material);
    bank.scale.setScalar(9 + random() * 9);
    bank.rotation.y = random() * 7;
    group.add(bank);
    return { bank, material, x: (random() * 2 - 1) * edge, z: (random() * 2 - 1) * edge, y: 0.12 + (i % 6) * 0.09, phase: random() * 7 };
  });
  return {
    group,
    thicken(amount: Graphics['mist']) {
      banks.forEach(({ bank }, i) => (bank.visible = amount === 'full' || (amount === 'light' && i % 2 === 0)));
    },
    update(time: number, eye: THREE.Vector3) {
      for (const { bank, material, x, z, y, phase } of banks) {
        bank.position.set(x + Math.sin(time * 0.07 + phase) * 3, y, z + Math.cos(time * 0.05 + phase) * 3);
        // A flat sheet seen from its own height would show as a line, so thin it out there.
        material.opacity = 0.3 * Math.min(1, Math.abs(eye.y - y) * 0.9);
      }
    },
  };
}

/** Small lights rising through the air, blue and violet. */
function driftingLights(floor: Solid, colours: [number, number]) {
  const random = scatter(29);
  const edge = floor.max.x - 1;
  const base = Array.from({ length: MOTES }, () => ({
    x: (random() * 2 - 1) * edge, y: random() * 8, z: (random() * 2 - 1) * edge, speed: 0.12 + random() * 0.3, phase: random() * 7,
  }));
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.Float32BufferAttribute(new Float32Array(MOTES * 3), 3);
  const colors: number[] = [];
  for (let i = 0; i < MOTES; i++) colors.push(...new THREE.Color(colours[i % 3 ? 0 : 1]).toArray());
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const dot = glowSprite(0xffffff, 1).material.map;
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    map: dot, size: 0.09, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  return {
    points,
    update(time: number) {
      base.forEach((m, i) => {
        position.setXYZ(i, m.x + Math.sin(time * 0.4 + m.phase) * 0.7, (m.y + time * m.speed) % 8, m.z + Math.cos(time * 0.3 + m.phase) * 0.7);
      });
      position.needsUpdate = true;
    },
  };
}

/** Bare trees beyond the walls. */
function deadWood(edge: number): THREE.Group {
  const random = scatter(77);
  // Trees that stand together become one mesh, so that those out of view can be left out.
  const groves: THREE.BufferGeometry[][] = Array.from({ length: 6 }, () => []);
  let wood = groves[0]!;
  const up = new THREE.Vector3(0, 1, 0);

  const branch = (from: THREE.Vector3, dir: THREE.Vector3, length: number, width: number, depth: number) => {
    const turn = new THREE.Quaternion().setFromUnitVectors(up, dir);
    wood.push(new THREE.CylinderGeometry(width * 0.6, width, length, 5).translate(0, length / 2, 0).applyQuaternion(turn).translate(from.x, from.y, from.z));
    if (!depth) return;
    const end = from.clone().addScaledVector(dir, length * 0.96);
    for (let i = 0; i < 3; i++) {
      const bend = new THREE.Vector3(random() - 0.5, random() * 0.35, random() - 0.5).multiplyScalar(1.9);
      branch(end, dir.clone().add(bend).normalize(), length * (0.55 + random() * 0.25), width * 0.58, depth - 1);
    }
  };
  for (let i = 0; i < 22; i++) {
    const angle = (i / 22) * Math.PI * 2 + random() * 0.2;
    const far = edge * 1.42 + 3 + random() * 7;
    wood = groves[sliceOf(Math.cos(angle), Math.sin(angle), groves.length)]!;
    branch(new THREE.Vector3(Math.cos(angle) * far, 0, Math.sin(angle) * far), new THREE.Vector3((random() - 0.5) * 0.3, 1, (random() - 0.5) * 0.3).normalize(), 6 + random() * 3.5, 0.55, 3);
  }
  // They are beyond the reach of the shadows and mostly a silhouette.
  const material = new THREE.MeshLambertMaterial({ color: LEATHER, flatShading: true });
  return new THREE.Group().add(...groves.map((grove) => new THREE.Mesh(mergeGeometries(grove), material)));
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Room, Solid, SolidStyle, Theme } from '../sim/room';
import { BLUE_FIRE, braziers, type Fire } from './fires';
import { mewsOrnaments } from './mews';
import { scatter } from './scatter';
import { crated, laid, weathered, wrapped } from './stonework';
import { carved, glowSprite, GOLD, HERO, LEATHER, shaded, STONE, surface } from './palette';

const TILE = 2; // metres covered by one texture, unless its style says otherwise
const SIZE = 512;
const MOTES = 260;

/** Night colours. The air fades to `mist`, and the sky meets the ground in the same colour. */
export const NIGHT = { mist: 0x12142b, high: 0x04050c, moon: 0xccd6f5 };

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
/** Sun-baked stone under old plaster, warmer than the castle. */
const MEWS: Styles = {
  floor: painted(0x7d6753, drawFlagstones, 0.75),
  wall: painted(0xa08c70, drawPlaster, 0.95, 6),
  platform: painted(0xa3876a, drawBricks, 0.85),
  crate: painted(0x6d4630, drawPlanks, 0.85),
};
const LOOKS: Record<Theme, { styles: Styles; edges: number; motes: [number, number]; mist: [number, number] }> = {
  castle: { styles: CASTLE, edges: 0x8ea2ff, motes: [0x6f9bff, 0xa06bff], mist: [0x4a5bb8, 0x6a48b0] },
  mews: { styles: MEWS, edges: 0xffc98a, motes: [0xffb05e, 0x6f9bff], mist: [0x6d5a6e, 0x4a4f8c] },
};

/** A surface drawn as one picture, which also stands in for its relief. */
function painted(color: number, draw: (c: CanvasRenderingContext2D) => void, roughness: number, tile = TILE): Style {
  return {
    material() {
      const map = texture(draw);
      return new THREE.MeshStandardMaterial({ color, map, bumpMap: map, bumpScale: 2.2, roughness });
    },
    shape: (s) => laid(solidGeometry(s), tile),
  };
}

const grey = (light: number, alpha = 1) => `hsl(232 6% ${light}% / ${alpha})`;

/** Stains, chips and scratches over a finished texture. */
function weather(c: CanvasRenderingContext2D, seed: number): void {
  const random = scatter(seed);
  for (let i = 0; i < 34; i++) {
    const x = random() * SIZE, y = random() * SIZE, r = 20 + random() * 80;
    const stain = c.createRadialGradient(x, y, 0, x, y, r);
    stain.addColorStop(0, random() < 0.7 ? grey(8, 0.24) : grey(90, 0.1));
    stain.addColorStop(1, grey(8, 0));
    c.fillStyle = stain;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = random() < 0.6 ? grey(5, 0.22) : grey(95, 0.14);
    c.fillRect(random() * SIZE, random() * SIZE, 1 + random() * 3, 1 + random() * 3);
  }
  c.strokeStyle = grey(6, 0.6);
  for (let i = 0; i < 7; i++) {
    let x = random() * SIZE, y = random() * SIZE;
    c.beginPath();
    c.moveTo(x, y);
    for (let j = 0; j < 5; j++) c.lineTo((x += (random() - 0.5) * 50), (y += random() * 30));
    c.stroke();
  }
}

/** A block with a lit top edge and a shaded bottom one. */
function block(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, light: number): void {
  c.fillStyle = grey(light);
  c.beginPath();
  c.roundRect(x, y, w, h, 9);
  c.fill();
  c.fillStyle = grey(light + 16, 0.7);
  c.fillRect(x + 7, y + 1, w - 14, 3);
  c.fillStyle = grey(light - 26, 0.7);
  c.fillRect(x + 7, y + h - 5, w - 14, 4);
}

function drawBricks(c: CanvasRenderingContext2D): void {
  const random = scatter(11);
  c.fillStyle = grey(20);
  c.fillRect(0, 0, SIZE, SIZE);
  for (let row = 0; row < 6; row++) {
    const height = SIZE / 6;
    for (let i = -1; i < 3; i++) {
      block(c, i * 171 + (row % 2) * 85 + 4, row * height + 4, 163, height - 8, 58 + random() * 24);
    }
  }
  weather(c, 31);
}

/** Smooth plaster that has fallen away in patches, showing the bricks behind it. */
function drawPlaster(c: CanvasRenderingContext2D): void {
  const bricks = document.createElement('canvas');
  bricks.width = bricks.height = SIZE;
  drawBricks(bricks.getContext('2d')!);
  for (let i = 0; i < 9; i++) c.drawImage(bricks, ((i % 3) * SIZE) / 3, (Math.floor(i / 3) * SIZE) / 3, SIZE / 3 + 1, SIZE / 3 + 1);
  const random = scatter(37);
  const plaster = document.createElement('canvas');
  plaster.width = plaster.height = SIZE;
  const p = plaster.getContext('2d')!;
  p.fillStyle = grey(66);
  p.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 900; i++) {
    p.fillStyle = random() < 0.5 ? grey(54, 0.12) : grey(78, 0.12);
    p.fillRect(random() * SIZE, random() * SIZE, 20 + random() * 70, 2 + random() * 5);
  }
  p.globalCompositeOperation = 'destination-out';
  for (const [x, y, size] of [[120, 150, 62], [390, 330, 84], [300, 80, 34], [90, 400, 40]] as const) {
    p.beginPath();
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2, far = size * (0.65 + random() * 0.5);
      p.lineTo(x + Math.cos(angle) * far * 1.3, y + Math.sin(angle) * far * 0.8);
    }
    p.fill();
  }
  c.shadowColor = grey(5, 0.9);
  c.shadowBlur = 9;
  c.drawImage(plaster, 0, 0);
  c.shadowBlur = 0;
  // Long streaks where rain has run down.
  for (let i = 0; i < 26; i++) {
    const x = random() * SIZE, length = 120 + random() * 300;
    const streak = c.createLinearGradient(0, 0, 0, length);
    streak.addColorStop(0, grey(14, 0));
    streak.addColorStop(0.25, grey(14, 0.22));
    streak.addColorStop(1, grey(14, 0));
    c.fillStyle = streak;
    c.fillRect(x, 0, 4 + random() * 22, length);
  }
}

function drawFlagstones(c: CanvasRenderingContext2D): void {
  const random = scatter(5);
  c.fillStyle = grey(16);
  c.fillRect(0, 0, SIZE, SIZE);
  for (const [x, y, w, h] of [[0, 0, 300, 200], [300, 0, 212, 300], [0, 200, 150, 312], [150, 200, 150, 160], [150, 360, 200, 152], [300, 300, 212, 60], [350, 360, 162, 152]] as const) {
    block(c, x + 4, y + 4, w - 8, h - 8, 50 + random() * 22);
  }
  // Moss in the cracks.
  for (let i = 0; i < 170; i++) {
    c.fillStyle = `hsl(${165 + random() * 30} 32% ${18 + random() * 14}% / 0.4)`;
    c.beginPath();
    c.arc([300, 150, 350][i % 3]! + (random() - 0.5) * 26, random() * SIZE, 2 + random() * 8, 0, 7);
    c.fill();
  }
  weather(c, 47);
}

function drawPlanks(c: CanvasRenderingContext2D): void {
  const random = scatter(23);
  for (let i = 0; i < 6; i++) {
    const x = (i * SIZE) / 6, w = SIZE / 6;
    c.fillStyle = grey(56 + random() * 22);
    c.fillRect(x, 0, w, SIZE);
    for (let j = 0; j < 16; j++) {
      c.fillStyle = grey(32, 0.4);
      c.fillRect(x + random() * w, random() * SIZE, 2, 60 + random() * 160);
    }
    c.fillStyle = grey(10);
    c.fillRect(x, 0, 6, SIZE);
  }
  for (const y of [28, 440]) {
    c.fillStyle = grey(30);
    c.fillRect(0, y, SIZE, 44);
    c.fillStyle = grey(56);
    c.fillRect(0, y, SIZE, 4);
    for (let x = 24; x < SIZE; x += 85) {
      c.beginPath();
      c.arc(x, y + 22, 7, 0, 7);
      c.fill();
    }
  }
  weather(c, 59);
}

function texture(draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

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
  /** Stirs the flames, the mist and the drifting lights. */
  update(time: number, eye: THREE.Vector3): void;
}

/** Everything in a room that players cannot change. */
export function buildScenery(room: Room): Scenery {
  const group = new THREE.Group();
  const look = LOOKS[room.theme];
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
  const lines = raised.map((s) => new THREE.EdgesGeometry(solidGeometry(s)));
  group.add(new THREE.LineSegments(mergeGeometries(lines), new THREE.LineBasicMaterial({ color: look.edges, transparent: true, opacity: 0.32 })));

  const floor = room.solids.find((s) => s.style === 'floor')!;
  const top = Math.max(...room.solids.filter((s) => s.style === 'wall').map((s) => s.max.y));
  const ornaments = room.theme === 'mews' ? mewsOrnaments(top) : castleOrnaments(floor, top);
  const mist = lowMist(floor, look.mist);
  const motes = driftingLights(floor, look.motes);
  group.add(battlements(floor, top, room.theme), ornaments.group, ...landscape(floor), sky(), mist.group, motes.points);
  return {
    group,
    update(time, eye) {
      ornaments.update(time);
      mist.update(time, eye);
      motes.update(time);
    },
  };
}

function castleOrnaments(floor: Solid, top: number) {
  const fires = braziers(castleFires(floor, top), BLUE_FIRE);
  const group = new THREE.Group().add(banners(floor, top), fires.group);
  return { group, update: fires.update };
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
  if (theme === 'mews') return carved(merged, 0x34374a);
  const facets = merged.toNonIndexed();
  facets.computeVertexNormals();
  return shaded(new THREE.Mesh(wrapped(facets, 'ashlar'), weathered('ashlar', 0x8b8a9c)));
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

/** Long, torn banners on the inside of each wall. */
function banners(floor: Solid, top: number): THREE.Group {
  const group = new THREE.Group();
  const random = scatter(17);
  wallFaces(floor, 1.03).forEach(({ x, z, turn }, i) => {
    for (const along of [-7, 7]) {
      const points = [new THREE.Vector2(-0.8, 0), new THREE.Vector2(0.8, 0)];
      for (let j = 0; j <= 7; j++) points.push(new THREE.Vector2(0.8 - (j / 7) * 1.6, -3.1 - (j % 2 ? 0.75 : 0) - random() * 0.7));
      const cloth = new THREE.Mesh(
        new THREE.ShapeGeometry(new THREE.Shape(points)),
        surface(i % 2 ? 0x33186a : 0x17247e, { doubleSided: true, roughness: 0.9, rim: 0.2 }),
      );
      cloth.receiveShadow = true;
      const pole = carved(new THREE.BoxGeometry(2, 0.1, 0.1), GOLD, { metalness: 0.6 });
      const diamond = carved(new THREE.OctahedronGeometry(0.34, 0).scale(0.8, 1.35, 0.12), GOLD, { metalness: 0.6 });
      const gem = carved(new THREE.OctahedronGeometry(0.17, 0).scale(0.8, 1.35, 0.4), HERO.gem, { glow: 0.5 });
      diamond.position.set(0, -1.5, 0.04);
      gem.position.set(0, -1.5, 0.06);
      const banner = new THREE.Group();
      banner.add(cloth, pole, diamond, gem);
      const sideways = turn === 0 || turn === Math.PI;
      banner.position.set(x + (sideways ? along : 0), top - 0.7, z + (sideways ? 0 : along));
      banner.rotation.y = turn;
      group.add(banner);
    }
  });
  return group;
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

/** Slow banks of mist lying on the ground. */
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

/** Bare trees, ruined spires and mountains beyond the walls. */
function landscape(floor: Solid): THREE.Mesh[] {
  const random = scatter(77);
  const edge = Math.max(floor.max.x, floor.max.z);
  const wood: THREE.BufferGeometry[] = [], spires: THREE.BufferGeometry[] = [], peaks: THREE.BufferGeometry[] = [];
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
    branch(new THREE.Vector3(Math.cos(angle) * far, 0, Math.sin(angle) * far), new THREE.Vector3((random() - 0.5) * 0.3, 1, (random() - 0.5) * 0.3).normalize(), 6 + random() * 3.5, 0.55, 3);
  }
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2 + random() * 0.4;
    const far = edge + 34 + random() * 22;
    const x = Math.cos(angle) * far, z = Math.sin(angle) * far, height = 22 + random() * 22, width = 3 + random() * 2;
    spires.push(
      new THREE.CylinderGeometry(width * 0.8, width, height, 8).translate(x, height / 2, z),
      new THREE.ConeGeometry(width * 1.05, height * 0.6, 8).translate(x, height * 1.3, z),
      new THREE.CylinderGeometry(width * 0.35, width * 0.4, height * 0.75, 6).translate(x + width * 1.2, height * 0.375, z),
      new THREE.ConeGeometry(width * 0.5, height * 0.35, 6).translate(x + width * 1.2, height * 0.92, z),
    );
  }
  for (let i = 0; i < 15; i++) {
    const angle = (i / 15) * Math.PI * 2 + random() * 0.3;
    const height = 34 + random() * 40;
    peaks.push(new THREE.ConeGeometry(height * 0.6, height, 5).rotateY(random() * 3).translate(Math.cos(angle) * 125, height / 2 - 3, Math.sin(angle) * 125));
  }
  // These are far beyond the reach of the shadows and mostly a silhouette.
  const far = (parts: THREE.BufferGeometry[], color: number) => new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color, flatShading: true }));
  return [far(wood, LEATHER), far(spires, STONE), far(peaks, 0x3a3f66)];
}

/** Night sky: violet at the horizon, almost black above, with a large moon. */
function sky(): THREE.Group {
  const group = new THREE.Group();
  const geometry = new THREE.SphereGeometry(180, 32, 24);
  const pos = geometry.getAttribute('position');
  const colors: number[] = [];
  const low = new THREE.Color(NIGHT.mist), middle = new THREE.Color(0x19163c), high = new THREE.Color(NIGHT.high);
  for (let i = 0; i < pos.count; i++) {
    const height = Math.max(0, pos.getY(i) / 180);
    const color = height < 0.2 ? low.clone().lerp(middle, height * 5) : middle.clone().lerp(high, Math.min(1, (height - 0.2) * 1.8));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })));

  const random = scatter(101);
  const stars: number[] = [];
  for (let i = 0; i < 500; i++) {
    const angle = random() * Math.PI * 2, height = 0.16 + random() * 0.84, flat = Math.sqrt(1 - height * height);
    stars.push(Math.cos(angle) * flat * 172, height * 172, Math.sin(angle) * flat * 172);
  }
  const dots = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  group.add(new THREE.Points(dots, new THREE.PointsMaterial({ color: 0xaebcff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, fog: false })));

  const moon = new THREE.Mesh(new THREE.CircleGeometry(9.5, 48), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false }));
  moon.position.copy(MOON).setLength(165);
  moon.lookAt(0, 0, 0);
  const halo = glowSprite(0x4a5cd0, 62, 0.5);
  halo.position.copy(MOON).setLength(112);
  group.add(moon, halo);
  return group;
}

/** The direction of the moon, which is also where the main light comes from. */
export const MOON = new THREE.Vector3(9, 11, -13);

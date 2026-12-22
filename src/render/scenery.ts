import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Room, Solid, SolidStyle } from '../sim/room';
import { GOLD, INK, inked, LEATHER, PLAYER_COLOURS } from './palette';

const TILE = 2; // metres covered by one texture
const SIZE = 256;

const STYLES: Record<SolidStyle, { color: number; draw: (c: CanvasRenderingContext2D) => void }> = {
  floor: { color: 0x8fbf6a, draw: drawGrass },
  wall: { color: 0xa99bb0, draw: drawBricks },
  platform: { color: 0xe2cfae, draw: drawBricks },
  crate: { color: 0xc68a55, draw: drawPlanks },
};

/** A fixed sequence of random-looking numbers, so the world looks the same every time. */
function scatter(seed: number): () => number {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

const grey = (light: number) => `hsl(0 0% ${light}%)`;

function drawBricks(c: CanvasRenderingContext2D): void {
  const random = scatter(11);
  c.fillStyle = grey(62);
  c.fillRect(0, 0, SIZE, SIZE);
  for (let row = 0; row < 4; row++) {
    for (let i = -1; i < 2; i++) {
      c.fillStyle = grey(88 + random() * 11);
      c.beginPath();
      c.roundRect(i * 128 + (row % 2) * 64 + 3, row * 64 + 3, 122, 58, 9);
      c.fill();
    }
  }
}

function drawGrass(c: CanvasRenderingContext2D): void {
  const random = scatter(5);
  c.fillStyle = grey(94);
  c.fillRect(0, 0, SIZE, SIZE);
  c.lineWidth = 3;
  for (let i = 0; i < 46; i++) {
    const x = 12 + random() * 232, y = 18 + random() * 226;
    c.strokeStyle = grey(random() < 0.5 ? 78 : 100);
    c.beginPath();
    c.moveTo(x - 6, y - 10);
    c.lineTo(x, y);
    c.lineTo(x + 5, y - 13);
    c.stroke();
  }
}

function drawPlanks(c: CanvasRenderingContext2D): void {
  const random = scatter(23);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = grey(84 + random() * 14);
    c.fillRect(i * 64, 0, 64, SIZE);
    c.fillStyle = grey(52);
    c.fillRect(i * 64, 0, 4, SIZE);
    c.fillStyle = grey(74);
    for (let j = 0; j < 4; j++) c.fillRect(i * 64 + 12 + random() * 40, random() * 200, 3, 30 + random() * 50);
  }
}

function texture(draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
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
  // Textures follow world positions, so bricks are the same size everywhere.
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const flat = Math.abs(normal.getY(i)) > 0.5;
    const u = !flat && Math.abs(normal.getX(i)) > 0.5 ? pos.getZ(i) : pos.getX(i);
    uv.setXY(i, u / TILE, (flat ? pos.getZ(i) : pos.getY(i)) / TILE);
  }
  return geometry;
}

/** Everything in a room that never moves. */
export function buildScenery(room: Room): THREE.Group {
  const group = new THREE.Group();
  for (const style of Object.keys(STYLES) as SolidStyle[]) {
    const parts = room.solids.filter((s) => s.style === style).map(solidGeometry);
    if (!parts.length) continue;
    const material = new THREE.MeshLambertMaterial({
      color: STYLES[style].color,
      map: texture(STYLES[style].draw),
      polygonOffset: true, // keeps outlines crisp in front of the faces they sit on
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    group.add(new THREE.Mesh(mergeGeometries(parts), material));
  }
  const lines = room.solids.map((s) => new THREE.EdgesGeometry(solidGeometry(s)));
  group.add(new THREE.LineSegments(mergeGeometries(lines), new THREE.LineBasicMaterial({ color: INK })));

  const floor = room.solids.find((s) => s.style === 'floor')!;
  const top = Math.max(...room.solids.filter((s) => s.style === 'wall').map((s) => s.max.y));
  group.add(battlements(floor, top), banners(floor, top), ...landscape(floor), sky());
  return group;
}

function battlements(floor: Solid, top: number): THREE.Mesh {
  const blocks: THREE.BufferGeometry[] = [];
  const add = (x: number, z: number) => blocks.push(new THREE.BoxGeometry(1, 1, 1).translate(x, top + 0.5, z));
  for (let x = floor.min.x + 0.5; x < floor.max.x; x += 2) {
    add(x, floor.min.z + 0.5);
    add(x, floor.max.z - 0.5);
  }
  for (let z = floor.min.z + 2.5; z < floor.max.z - 1; z += 2) {
    add(floor.min.x + 0.5, z);
    add(floor.max.x - 0.5, z);
  }
  return inked(mergeGeometries(blocks), STYLES.wall.color);
}

/** Long cloth banners on the inside of each wall. */
function banners(floor: Solid, top: number): THREE.Group {
  const group = new THREE.Group();
  const cloth = new THREE.Shape([
    new THREE.Vector2(-0.8, 0), new THREE.Vector2(0.8, 0), new THREE.Vector2(0.8, -3),
    new THREE.Vector2(0, -3.7), new THREE.Vector2(-0.8, -3),
  ]);
  const geometry = new THREE.ExtrudeGeometry(cloth, { depth: 0.05, bevelEnabled: false });
  const inset = 1.02;
  const sides = [
    { x: floor.min.x + inset, z: 0, turn: Math.PI / 2 },
    { x: floor.max.x - inset, z: 0, turn: -Math.PI / 2 },
    { x: 0, z: floor.min.z + inset, turn: 0 },
    { x: 0, z: floor.max.z - inset, turn: Math.PI },
  ];
  sides.forEach(({ x, z, turn }, i) => {
    for (const along of [-7, 7]) {
      const banner = inked(geometry, PLAYER_COLOURS[i]!);
      const pole = inked(new THREE.BoxGeometry(2, 0.12, 0.12), GOLD);
      const diamond = inked(new THREE.OctahedronGeometry(0.4, 0).scale(1, 1.4, 0.1), GOLD);
      diamond.position.set(0, -1.6, 0.06);
      banner.add(pole, diamond);
      const sideways = turn === 0 || turn === Math.PI;
      banner.position.set(x + (sideways ? along : 0), top - 0.7, z + (sideways ? 0 : along));
      banner.rotation.y = turn;
      group.add(banner);
    }
  });
  return group;
}

/** Pines and mountains beyond the walls. */
function landscape(floor: Solid): THREE.Mesh[] {
  const random = scatter(77);
  const edge = Math.max(floor.max.x, floor.max.z);
  const pines: THREE.BufferGeometry[] = [], trunks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 34; i++) {
    const angle = (i / 34) * Math.PI * 2 + random() * 0.1;
    const far = edge * 1.45 + 4 + random() * 9;
    const x = Math.cos(angle) * far, z = Math.sin(angle) * far, height = 11 + random() * 8;
    trunks.push(new THREE.CylinderGeometry(0.4, 0.5, height * 0.5, 5).translate(x, height * 0.25, z));
    for (let tier = 0; tier < 3; tier++) {
      const cone = new THREE.ConeGeometry(3 - tier * 0.7, height * 0.42, 7);
      pines.push(cone.translate(x, height * (0.45 + tier * 0.2), z));
    }
  }
  const peaks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 13; i++) {
    const angle = (i / 13) * Math.PI * 2 + random() * 0.3;
    const height = 26 + random() * 30;
    peaks.push(
      new THREE.ConeGeometry(height * 0.75, height, 5).rotateY(random() * 3).translate(Math.cos(angle) * 115, height / 2 - 3, Math.sin(angle) * 115),
    );
  }
  return [inked(mergeGeometries(pines), 0x3f7a5a), inked(mergeGeometries(trunks), LEATHER), inked(mergeGeometries(peaks), 0x9a83b5, 0x7a659a)];
}

/** Late afternoon: gold at the horizon, blue above. */
function sky(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(180, 24, 16);
  const pos = geometry.getAttribute('position');
  const colors: number[] = [];
  const low = new THREE.Color(0xffd79a), middle = new THREE.Color(0xf3b7a6), high = new THREE.Color(0x6f9fd8);
  for (let i = 0; i < pos.count; i++) {
    const up = Math.max(0, pos.getY(i) / 180);
    const color = up < 0.25 ? low.clone().lerp(middle, up * 4) : middle.clone().lerp(high, Math.min(1, (up - 0.25) * 2.2));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
}

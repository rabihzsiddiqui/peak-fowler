import * as THREE from 'three';
import { topAt } from '../sim/collision';
import type { Room } from '../sim/room';

// Corners, tunnels and the ground beside a wall get less light from the sky than open places do. How much stone is near
// each place in a room is worked out once and kept in a small block of numbers, which surfaces look up as they are drawn.

/** Metres between the numbers. */
const CELL = 0.4;
/** Metres in front of a surface where it looks around itself. */
const AHEAD = 0.42;

export interface Shelter {
  size: [number, number, number];
  /** The corner with the lowest numbers, in metres. */
  from: [number, number, number];
  /** How much of the space around each place is stone, from 0 to 255. Goes along x first, then y, then z. */
  stone: Uint8Array;
}

export function shelterOf({ solids }: Pick<Room, 'solids'>): Shelter {
  const floor = solids.find((s) => s.style === 'floor')!, top = Math.max(...solids.map((s) => s.max.y));
  const from: Shelter['from'] = [floor.min.x - 1, -1.2, floor.min.z - 1];
  const size = [floor.max.x + 1, top + 1.6, floor.max.z + 1].map((end, i) => Math.ceil((end - from[i]!) / CELL)) as Shelter['size'];
  const [w, h, d] = size;
  let field = new Float32Array(w * h * d);
  // How much of each cell is inside a solid. Edges fall anywhere in a cell, so the share counts and not just yes or no.
  const share = (min: number, max: number, axis: number, i: number) => {
    const low = from[axis]! + i * CELL;
    return Math.max(0, Math.min(max, low + CELL) - Math.max(min, low)) / CELL;
  };
  const cells = (min: number, max: number, axis: number) => [Math.max(0, Math.floor((min - from[axis]!) / CELL)), Math.min(size[axis]!, Math.ceil((max - from[axis]!) / CELL))] as const;
  for (const s of solids) {
    const [x0, x1] = cells(s.min.x, s.max.x, 0), [y0, y1] = cells(s.min.y, s.max.y, 1), [z0, z1] = cells(s.min.z, s.max.z, 2);
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const flat = share(s.min.x, s.max.x, 0, x) * share(s.min.z, s.max.z, 2, z);
        const high = s.rise ? topAt(s, from[0] + (x + 0.5) * CELL, from[2] + (z + 0.5) * CELL) : s.max.y;
        for (let y = y0; y < y1; y++) {
          const at = (z * h + y) * w + x;
          field[at] = Math.min(1, field[at]! + flat * share(s.min.y, high, 1, y));
        }
      }
    }
  }
  // Blurred twice along each axis, which looks around about a metre.
  for (let round = 0; round < 2; round++) {
    for (const step of [1, w, w * h]) {
      const next = new Float32Array(field.length), last = field.length - 1;
      for (let i = 0; i <= last; i++) {
        let sum = 0;
        for (let k = -1; k <= 1; k++) sum += field[Math.min(last, Math.max(0, i + k * step))]!;
        next[i] = sum / 3;
      }
      field = next;
    }
  }
  return { size, from, stone: Uint8Array.from(field, (x) => x * 255) };
}

const kept = new WeakMap<Room, THREE.Data3DTexture>();
/** What the surfaces look things up in. Only one room is shown at a time. */
export const SHELTER = { stone: { value: null as THREE.Data3DTexture | null }, from: { value: new THREE.Vector3() }, span: { value: new THREE.Vector3() } };

/** Gets the corners of a room ready, before it is shown. */
export function shelter(room: Room): void {
  let texture = kept.get(room);
  if (!texture) {
    const { size, from, stone } = shelterOf(room);
    texture = new THREE.Data3DTexture(stone, ...size);
    texture.format = THREE.RedFormat;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    texture.userData = { from: new THREE.Vector3(...from), span: new THREE.Vector3(...size).multiplyScalar(CELL) };
    kept.set(room, texture);
  }
  SHELTER.stone.value = texture;
  SHELTER.from.value.copy(texture.userData.from);
  SHELTER.span.value.copy(texture.userData.span);
}

/** GLSL: how open a place on a surface is, from 0 to 1. A flat wall or floor on its own counts as fully open. */
export const SHELTER_LOOKUP = /* glsl */ `
uniform highp sampler3D shelterStone;
uniform vec3 shelterFrom, shelterSpan;
float openness(vec3 place, vec3 way) {
  float stone = texture(shelterStone, (place + way * ${AHEAD.toFixed(2)} - shelterFrom) / shelterSpan).r;
  return 1.0 - 0.78 * smoothstep(0.2, 0.72, stone);
}`;

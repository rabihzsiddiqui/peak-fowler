import * as THREE from 'three';
import { treadAt } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { LAYERS } from './sight';
import { bareStairs } from './stairs';

/** Metres from the surface of the stone to its core. */
const SKIN = 0.15;
const AXES = ['x', 'y', 'z'] as const;
/** Two triangles for each side of a box, as seen from outside. Corners count up along x, then y, then z. */
const SIDES = [0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6];

const cornersOf = (min: Vec3, max: Vec3) => Array.from({ length: 8 }, (_, i) => ({ x: i & 1 ? max.x : min.x, y: i & 2 ? max.y : min.y, z: i & 4 ? max.z : min.z }));

/**
 * The inside of a solid, just below its surface. Where it stands against others it runs on into them, so that the cores of a
 * room hold together.
 */
export function coreOf(s: Solid, solids: Solid[]): Vec3[] {
  const others = solids.filter((other) => other !== s);
  const inside = ({ x, y, z }: Vec3) => others.some((o) => x > o.min.x && x < o.max.x && z > o.min.z && z < o.max.z && y > o.min.y && y < treadAt(o, x, z));
  const min = { ...s.min }, max = { ...s.max };
  for (const axis of AXES) {
    // A thin one keeps some of its thickness.
    const deep = Math.min(SKIN, (s.max[axis] - s.min[axis]) * 0.3);
    for (const [end, out] of [[min, -1], [max, 1]] as const) {
      // The four corners of this side and its middle, a little way out of it.
      const near = (low: number, high: number, share: number) => low + (high - low) * share;
      const covered = [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98], [0.5, 0.5]].every(([a, b]) => {
        const shares = [a!, b!], at = { x: 0, y: 0, z: 0 };
        for (const k of AXES) at[k] = k === axis ? s[out < 0 ? 'min' : 'max'][k] + out * 0.01 : near(s.min[k], s.max[k], shares.pop()!);
        return inside(at);
      });
      end[axis] += out * (covered ? deep : -deep);
    }
  }
  const corners = cornersOf(min, max);
  if (!s.rise) return corners;
  // Under stairs it is a wedge that stays below every step.
  const axis = s.rise[1] as 'x' | 'z', low = s.rise[0] === '+' ? min[axis] : max[axis];
  for (const corner of corners) corner.y -= corner.y === min.y ? 0 : corner[axis] === low ? corner.y - min.y : SKIN;
  return corners;
}

/**
 * Throws the shadows of everything built of stone and wood, in one go. Only the light sees it. Far sides are what throws a
 * shadow, so that a lit side never shades itself, but light would then creep in under the foot of a wall. The cores stop it.
 */
export function stoneShades(solids: Solid[]): THREE.Mesh {
  const at: number[] = [], index: number[] = [];
  const add = (corners: Iterable<number>, triangles: ArrayLike<number>) => {
    const first = at.length / 3;
    for (const x of corners) at.push(x);
    for (let i = 0; i < triangles.length; i++) index.push(first + triangles[i]!);
  };
  const flat = (corners: Vec3[]) => corners.flatMap(({ x, y, z }) => [x, y, z]);
  for (const s of solids) {
    if (s.style === 'floor') continue;
    if (s.rise) {
      const flight = bareStairs(s);
      add(flight.getAttribute('position').array, flight.index!.array);
    } else add(flat(cornersOf(s.min, s.max)), SIDES);
    add(flat(coreOf(s, solids)), SIDES);
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ fog: false, colorWrite: false, depthWrite: false }));
  mesh.castShadow = true;
  mesh.layers.set(LAYERS.shade);
  return mesh;
}

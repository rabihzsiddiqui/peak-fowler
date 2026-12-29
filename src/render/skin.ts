import * as THREE from 'three';
import type { Body } from './body';
import { HERO, surface } from './palette';

/*
 * Her skin below the neck. It is a little warmer where blood runs close under it, at the knees, elbows, knuckles and
 * shoulders, and lies in shade under her skirt, in the bends of her arms and below her chin.
 */

const { smoothstep } = THREE.MathUtils;
const WARM = new THREE.Color(1.02, 0.84, 0.79), SHADE = new THREE.Color(0.6, 0.47, 0.47);
/** How much light is left on her neck, under her chin. */
export const NECK = new THREE.Color(1, 1, 1).lerp(SHADE, 0.35);
const near = (at: THREE.Vector3, place: THREE.Vector3, reach: number) => Math.exp(-(at.distanceToSquared(place) / reach ** 2));

/** Colours for every point of her skin. All Kestrels share the shape, so this is worked out once. */
function tint(body: Body, geometry: THREE.BufferGeometry): void {
  if (geometry.hasAttribute('color')) return;
  const position = geometry.getAttribute('position'), colors = new Float32Array(position.count * 3), at = new THREE.Vector3(), color = new THREE.Color();
  const rest = (name: string) => body.rest.get(name)!;
  const spots = ['l', 'r'].flatMap((s): [THREE.Vector3, number, number][] => {
    const front = (place: THREE.Vector3, z: number) => place.clone().setZ(place.z + z);
    return [
      [front(rest(`calf_${s}`).start, -0.05), 0.042, 0.55],
      [front(rest(`lowerarm_${s}`).start, 0.03), 0.034, 0.6],
      [front(rest(`upperarm_${s}`).start, 0), 0.06, 0.3],
      ...['index', 'middle', 'ring', 'pinky'].flatMap((name): [THREE.Vector3, number, number][] => [[rest(`${name}_01_${s}`).start, 0.013, 0.5], [rest(`${name}_02_${s}`).start, 0.009, 0.5], [rest(`${name}_03_${s}`).end, 0.011, 0.6]]),
    ];
  });
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i);
    let warm = 0;
    for (const [place, reach, strong] of spots) warm = Math.max(warm, strong * near(at, place, reach));
    const between = 1 - smoothstep(Math.abs(at.x), 0.012, 0.045);
    const shade = Math.abs(at.x) < 0.2 && at.y > 0.3 && at.y < 1 ? Math.max(0.85 * smoothstep(at.y, 0.66, 0.84), 0.45 * between * smoothstep(at.y, 0.45, 0.7)) : 0;
    color.setRGB(1, 1, 1).lerp(WARM, warm).lerp(SHADE, shade);
    if (Math.abs(at.x) < 0.07) color.lerp(NECK, smoothstep(at.y, 1.41, 1.45));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

export function skinOn(body: Body): THREE.SkinnedMesh {
  const geometry = body.geometry('skin');
  tint(body, geometry);
  // Fine pores that only show from close by.
  return body.wear(geometry, surface(HERO.skin, { roughness: 0.5, rim: 0.4, coloured: true, grain: { strength: 0.1, scale: [420, 420, 420] } }));
}

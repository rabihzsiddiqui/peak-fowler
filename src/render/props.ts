import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pickup } from '../sim/game';
import { Fixtures, GILT, rod } from './fixtures';
import { carved, glowSprite, GOLD, LEATHER, shaded, SPELL_COLOURS, surface } from './palette';

/** Ray's yellow, deep enough to stay yellow under the moon. */
const SUN = 0xffc400;

function place<T extends THREE.Object3D>(mesh: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T {
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
}

/** The flask's outline from the middle of its foot to its lip, as distances from the axis and heights. */
const FLASK = [[0, -0.27], [0.1, -0.27], [0.165, -0.235], [0.212, -0.165], [0.226, -0.08], [0.21, 0.005], [0.162, 0.078], [0.1, 0.122], [0.072, 0.155], [0.066, 0.2], [0.066, 0.255], [0.086, 0.27], [0.088, 0.29], [0.07, 0.3]] as const;
/** How high the potion stands in it. */
const FILLED = 0.035;

/** A round flask of red potion with a cork, and a gold collar around its neck. */
function potion(): THREE.Object3D[] {
  const outline = (points: readonly (readonly [number, number])[], thinner = 0) =>
    new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(Math.max(0, x - thinner), y + (x ? 0 : thinner)))).getPoints(48), 32);
  const glass = surface(0xdfe8ff, { roughness: 0.06 });
  Object.assign(glass, { transparent: true, depthWrite: false, envMapIntensity: 2.5 });
  // Clear when seen straight through, and bright around the outline, where there is more glass to look through.
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rim = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
      outgoingLight += vec3(0.5, 0.6, 0.9) * rim * rim * rim * 0.7;
      diffuseColor.a = saturate(0.1 + 0.65 * rim * rim + dot(outgoingLight, vec3(0.2)) * 0.35);
      #include <opaque_fragment>`,
    );
  };
  const inside = FLASK.filter(([, y]) => y < 0);
  const brim = 0.187;
  const potion = surface(0xc20a1c, { glow: 0.42, roughness: 0.25, rim: 0 });
  const top = surface(0xe8202f, { glow: 0.5, roughness: 0.3, rim: 0 });
  const bubbles = [[0.08, 0.05, 0.016], [-0.06, 0.09, 0.012], [-0.02, -0.1, 0.02], [0.11, -0.05, 0.011]].map(([x, z, size]) =>
    place(new THREE.Mesh(new THREE.SphereGeometry(size, 10, 6), top), x!, FILLED + 0.004, z!));
  return [
    shaded(new THREE.Mesh(outline([...inside, [brim, FILLED]], 0.012), potion)),
    place(new THREE.Mesh(new THREE.CircleGeometry(brim - 0.012, 32), top), 0, FILLED, 0, -Math.PI / 2),
    ...bubbles,
    place(carved(new THREE.CylinderGeometry(0.068, 0.054, 0.13, 9), 0xb98450, { glow: 0.12 }), 0, 0.315, 0),
    place(carved(new THREE.TorusGeometry(0.076, 0.017, 6, 20).rotateX(Math.PI / 2), GOLD, { metalness: 0.5, roughness: 0.35, glow: 0.25 }), 0, 0.17, 0),
    place(carved(new THREE.TorusGeometry(0.07, 0.009, 5, 16).rotateX(Math.PI / 2), LEATHER), 0, 0.198, 0),
    new THREE.Mesh(outline(FLASK), glass),
  ];
}

/** What floats over a stand until someone takes it. */
export function buildPickup(kind: Pickup['kind']): THREE.Group {
  const item = new THREE.Group();
  item.add(...(kind === 'health' ? potion() : [{ ray: sun, bolt: crystal, ember: flame }[kind]()]));
  item.add(glowSprite(pickupColour(kind), 1.3, 0.45));
  return item;
}

export const pickupColour = (kind: Pickup['kind']) => (kind === 'health' ? 0xff4a55 : SPELL_COLOURS[kind]);

/** A little sun, so that its outline is nothing like Bolt's crystal. */
function sun(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [new THREE.IcosahedronGeometry(0.14, 1)];
  // Its rays point out through the corners of a twenty-sided solid, so it looks the same from every side.
  const corners = new THREE.IcosahedronGeometry(1, 0).attributes.position!, up = new THREE.Vector3(0, 1, 0);
  const ways: THREE.Vector3[] = [];
  for (let i = 0; i < corners.count; i++) {
    const way = new THREE.Vector3().fromBufferAttribute(corners, i);
    if (ways.some((other) => other.distanceTo(way) < 0.01)) continue;
    ways.push(way);
    parts.push(new THREE.ConeGeometry(0.035, 0.2, 5).translate(0, 0.24, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, way)).toNonIndexed());
  }
  return carved(mergeGeometries(parts), SUN, { glow: 0.65, roughness: 0.4 });
}

/** A six-sided crystal, with splinters of it hanging in the air around it. */
function crystal(): THREE.Mesh {
  const cut = (radius: number, half: number, point: number) =>
    new THREE.LatheGeometry([[0, -half - point], [radius * 0.8, -half], [radius, half * 0.7], [radius * 0.62, half + point * 0.45], [0, half + point]].map(([x, y]) => new THREE.Vector2(x, y)), 6);
  const parts = [cut(0.12, 0.13, 0.17)];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2, size = 0.75 + (i % 3) * 0.25;
    parts.push(cut(0.03 * size, 0.045 * size, 0.055 * size).rotateX(0.35).rotateY(-angle + Math.PI / 2).translate(Math.cos(angle) * 0.225, (i % 2 ? 0.09 : -0.08) + i * 0.012, Math.sin(angle) * 0.225));
  }
  const set = new Fixtures();
  // The heart is deeper than its splinters, so it stays blue under any light.
  parts.forEach((part, i) => set.add(part, { color: i ? 0x6fb4ff : 0x2f80ff, rough: 0.12, metal: 0.1, glow: i ? 0.7 : 0.65 }, { crease: 0.1 }));
  return set.build();
}

/** A fire that never goes out: tongues of flame that wind up around each other from a few black coals. */
function flame(): THREE.Mesh {
  const set = new Fixtures();
  /** Tongues in a ring that lean out, wind round and close again at the tip. */
  const ring = (count: number, start: number, wide: number, tall: number, thick: number, color: number, glow: number) => {
    for (let i = 0; i < count; i++) {
      const angle = start + (i / count) * Math.PI * 2, high = tall * (i % 2 ? 0.78 : 1);
      const at = (turn: number, out: number, up: number) => [Math.sin(angle + turn) * out, -0.2 + up * high, Math.cos(angle + turn) * out] as const;
      const tongue = rod([at(0, wide * 0.5, 0), at(0.35, wide, 0.25), at(0.9, wide * 0.8, 0.6), at(1.7, wide * 0.55, 1)], thick, 0.002, 4, 7);
      set.add(tongue, { color, rough: 0.6, metal: 0, glow }, { crease: 0.4 });
    }
  };
  ring(6, 0, 0.15, 0.42, 0.075, 0xff4a0e, 0.8);
  ring(4, 0.5, 0.075, 0.56, 0.08, 0xff9a24, 1);
  for (let i = 0; i < 5; i++) {
    const angle = i * 1.257 + 0.3;
    set.add(new THREE.IcosahedronGeometry(0.07, 0).scale(1, 0.75, 1).rotateX(i).translate(Math.sin(angle) * 0.12, -0.21, Math.cos(angle) * 0.12), { color: 0x2c1c1a, rough: 0.8, metal: 0 }, { crease: 0.1 });
  }
  return set.build();
}

/** A ward to practise on: a wine-red stone in a globe of gold rings, as big as what a spell can hit. */
export function buildTarget(radius: number): THREE.Mesh {
  const set = new Fixtures();
  set.add(new THREE.IcosahedronGeometry(radius * 0.74, 1), { color: 0x8a1a38, rough: 0.25, metal: 0.1, glow: 0.5 }, { crease: 0.1 });
  for (const [x, z] of [[Math.PI / 2, 0], [0.5, 0.6], [-0.5, -0.9]] as const) {
    set.add(new THREE.TorusGeometry(radius * 0.95, radius * 0.055, 5, 28).rotateX(x).rotateZ(z), GILT);
  }
  for (const y of [1, -1]) set.add(new THREE.OctahedronGeometry(radius * 0.16, 0).scale(0.7, 1.5, 0.7).translate(0, y * radius, 0), GILT);
  return set.build();
}

import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import type { Pickup } from '../sim/game';
import { carved, glowSprite, GOLD, LEATHER, shaded, SPELL_COLOURS, STONE, surface } from './palette';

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

/** A pickup on a stone plinth. The first child spins and disappears when taken. */
export function buildPickup(kind: Pickup['kind']): THREE.Group {
  const group = new THREE.Group();
  const item = new THREE.Group();
  if (kind === 'health') {
    item.add(...potion());
  } else if (kind === 'ray') {
    // A little sun, so that its outline is nothing like Bolt's crystal.
    item.add(carved(new THREE.IcosahedronGeometry(0.14, 1), SUN, { glow: 0.75, roughness: 0.4 }));
    // Its rays point out through the corners of a twenty-sided solid, so it looks the same from every side.
    const corners = new THREE.IcosahedronGeometry(1, 0).attributes.position!, up = new THREE.Vector3(0, 1, 0);
    const ways: THREE.Vector3[] = [];
    for (let i = 0; i < corners.count; i++) {
      const way = new THREE.Vector3().fromBufferAttribute(corners, i);
      if (!ways.some((other) => other.distanceTo(way) < 0.01)) ways.push(way);
    }
    for (const way of ways) {
      const ray = carved(new THREE.ConeGeometry(0.035, 0.2, 5).translate(0, 0.24, 0), SUN, { glow: 0.6, roughness: 0.4 });
      ray.quaternion.setFromUnitVectors(up, way);
      item.add(ray);
    }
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

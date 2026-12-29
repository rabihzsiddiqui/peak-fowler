import * as THREE from 'three';
import type { Pickup } from '../sim/game';
import { Fixtures, GILT } from './fixtures';
import { glowSprite, GOLD, LEATHER, SPELL_COLOURS, surface } from './palette';

/** Ray's yellow, deep enough to stay yellow under the moon. */
const SUN = 0xffc400;

/** The flask's outline from the middle of its foot to its lip, as distances from the axis and heights. */
const FLASK = [[0, -0.27], [0.1, -0.27], [0.165, -0.235], [0.212, -0.165], [0.226, -0.08], [0.21, 0.005], [0.162, 0.078], [0.1, 0.122], [0.072, 0.155], [0.066, 0.2], [0.066, 0.255], [0.086, 0.27], [0.088, 0.29], [0.07, 0.3]] as const;
/** How high the potion stands in it. */
const FILLED = 0.035;

/** A round flask of red potion with a cork, and a gold collar around its neck. */
function potion(): THREE.Object3D[] {
  const outline = (points: readonly (readonly [number, number])[], thinner = 0) =>
    new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(Math.max(0, x - thinner), y + (x ? 0 : thinner)))).getPoints(32), 32);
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
  const inside = FLASK.filter(([, y]) => y < 0), brim = 0.187;
  const top = { color: 0xe8202f, rough: 0.3, metal: 0, glow: 0.5 };
  const set = new Fixtures()
    .add(outline([...inside, [brim, FILLED]], 0.012), { color: 0xc20a1c, rough: 0.25, metal: 0, glow: 0.42 })
    .add(new THREE.CircleGeometry(brim - 0.012, 32).rotateX(-Math.PI / 2).translate(0, FILLED, 0), top)
    .add(new THREE.CylinderGeometry(0.068, 0.054, 0.13, 9).translate(0, 0.315, 0), { color: 0xb98450, rough: 0.7, metal: 0, glow: 0.12 }, { crease: 0.1 })
    .add(new THREE.TorusGeometry(0.076, 0.017, 6, 20).rotateX(Math.PI / 2).translate(0, 0.17, 0), { color: GOLD, rough: 0.35, metal: 0.5, glow: 0.25 }, { crease: 0.1 })
    .add(new THREE.TorusGeometry(0.07, 0.009, 5, 16).rotateX(Math.PI / 2).translate(0, 0.198, 0), { color: LEATHER, rough: 0.7, metal: 0 }, { crease: 0.1 });
  for (const [x, z, size] of [[0.08, 0.05, 0.016], [-0.06, 0.09, 0.012], [-0.02, -0.1, 0.02], [0.11, -0.05, 0.011]] as const) {
    set.add(new THREE.SphereGeometry(size, 10, 6).translate(x, FILLED + 0.004, z), top);
  }
  return [set.build(), new THREE.Mesh(outline(FLASK), glass)];
}

/** What floats over a stand until someone takes it. */
export function buildPickup(kind: Pickup['kind']): THREE.Group {
  const item = new THREE.Group();
  item.add(...(kind === 'health' ? potion() : [{ ray: sun, bolt: crystal, ember: flame }[kind]()]));
  item.add(glowSprite(pickupColour(kind), 1.3, 0.45));
  return item;
}

export const pickupColour = (kind: Pickup['kind']) => (kind === 'health' ? 0xff4a55 : SPELL_COLOURS[kind]);

/** A little sun, so that its outline is nothing like Bolt's crystal: a cut stone with rays that deepen to amber at their tips. */
function sun(): THREE.Mesh {
  const set = new Fixtures(), amber = new THREE.Color(0xff6a00);
  set.add(new THREE.IcosahedronGeometry(0.14, 1), { color: SUN, rough: 0.16, metal: 0, glow: 0.6 }, { crease: 0.1 });
  // Its rays point out through the corners of a twenty-sided solid, so it looks the same from every side.
  const corners = new THREE.IcosahedronGeometry(1, 0).attributes.position!, up = new THREE.Vector3(0, 1, 0);
  const ways: THREE.Vector3[] = [];
  for (let i = 0; i < corners.count; i++) {
    const way = new THREE.Vector3().fromBufferAttribute(corners, i);
    if (ways.some((other) => other.distanceTo(way) < 0.01)) continue;
    ways.push(way);
    const ray = new THREE.CylinderGeometry(0, 0.035, 0.2, 5, 3).translate(0, 0.24, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, way));
    set.add(ray, { color: SUN, rough: 0.4, metal: 0, glow: 0.6 }, { crease: 0.1, tint: (color, at) => color.lerp(amber, THREE.MathUtils.smoothstep((at.length() - 0.14) / 0.2, 0.1, 1)) });
  }
  return set.build();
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
  const set = new Fixtures(), ROUND = 7, STEPS = 9;
  /** Tongues in a ring that lean out, wind round and close again at the tip. They go from one colour at their root to another there. */
  const ring = (count: number, start: number, wide: number, tall: number, thick: number, root: number, tip: number, glow: number) => {
    const end = new THREE.Color(tip);
    for (let i = 0; i < count; i++) {
      const angle = start + (i / count) * Math.PI * 2, high = tall * (i % 2 ? 0.78 : 1);
      const at = (turn: number, out: number, up: number) => new THREE.Vector3(Math.sin(angle + turn) * out, -0.2 + up * high, Math.cos(angle + turn) * out);
      const curve = new THREE.CatmullRomCurve3([at(0, wide * 0.5, 0), at(0.35, wide, 0.25), at(0.9, wide * 0.8, 0.6), at(1.7, wide * 0.55, 1)]);
      const tongue = new THREE.TubeGeometry(curve, STEPS, 1, ROUND), pos = tongue.getAttribute('position'), here = new THREE.Vector3(), middle = new THREE.Vector3();
      for (let k = 0; k < pos.count; k++) {
        const along = Math.floor(k / (ROUND + 1)) / STEPS;
        curve.getPointAt(along, middle);
        // Full just above the coals, and drawn out to a point.
        here.fromBufferAttribute(pos, k).sub(middle).multiplyScalar(thick * (0.72 + 0.28 * Math.sin(Math.min(1, along / 0.5) * Math.PI)) * (1 - along ** 1.7) + 0.0015).add(middle);
        pos.setXYZ(k, here.x, here.y, here.z);
      }
      set.add(tongue, { color: root, rough: 0.6, metal: 0, glow }, { crease: 1.2, tint: (color, { y }) => color.lerp(end, THREE.MathUtils.smoothstep((y + 0.2) / high, 0.1, 0.95)) });
    }
  };
  ring(6, 0, 0.15, 0.42, 0.075, 0xff7a14, 0xe02404, 0.8);
  ring(4, 0.5, 0.075, 0.56, 0.08, 0xffd257, 0xff7a10, 1);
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

import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { shaded, surface } from './palette';

// Everything that is fixed in place, such as stands, brackets and arches, goes into one shape with one material, so the
// graphics card draws it all at once. What sets stone apart from iron or gold is stored in the shape itself.

/** What a part is made of. `glow` is how much of its colour it gives off by itself. */
export interface Finish {
  color: number;
  rough: number;
  metal: number;
  glow?: number;
}

export const IRON: Finish = { color: 0x34323e, rough: 0.55, metal: 0.65 };
export const GILT: Finish = { color: 0xd6a04c, rough: 0.34, metal: 0.55 };
export const BRONZE: Finish = { color: 0xb87640, rough: 0.4, metal: 0.55 };
export const MOONSTONE: Finish = { color: 0x74748a, rough: 0.82, metal: 0 };
export const SANDSTONE: Finish = { color: 0xa67c54, rough: 0.88, metal: 0 };
export const TIMBER: Finish = { color: 0x5a3a26, rough: 0.8, metal: 0 };

interface Placing {
  at?: THREE.Matrix4;
  /** Edges sharper than this stay hard, in radians. */
  crease?: number;
  /** Darkens a part from place to place, as where it meets the ground. It gets the height before the part is moved. */
  shade?: (height: number) => number;
  /** Colours a part from place to place, starting from the colour of its finish. It also gets the place before the part is moved. */
  tint?: (color: THREE.Color, at: THREE.Vector3) => void;
}

/** Whether light gets into a box of the room. */
export type Reached = (box: THREE.Box3) => boolean;

/** Darkest where a thing stands on the floor. */
export const grounded = (height: number) => 0.5 + 0.5 * THREE.MathUtils.smoothstep(height, 0, 0.14);

export class Fixtures {
  private parts: THREE.BufferGeometry[] = [];

  add(shape: THREE.BufferGeometry, { color, rough, metal, glow = 0 }: Finish, { at, crease = 0.6, shade, tint }: Placing = {}): this {
    const part = toCreasedNormals(shape, crease);
    for (const name of Object.keys(part.attributes)) if (name !== 'position' && name !== 'normal') part.deleteAttribute(name);
    const pos = part.getAttribute('position'), own = new THREE.Color(color), here = new THREE.Color(), place = new THREE.Vector3();
    const colors = new Float32Array(pos.count * 3), finish = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      tint?.(here.copy(own), place.fromBufferAttribute(pos, i));
      (tint ? here : here.copy(own)).multiplyScalar(shade ? shade(pos.getY(i)) : 1).toArray(colors, i * 3);
      finish.set([rough, metal, glow], i * 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    part.setAttribute('finish', new THREE.BufferAttribute(finish, 3));
    if (at) part.applyMatrix4(at);
    this.parts.push(part);
    return this;
  }

  /** Adds all the parts of another set, moved to a place. */
  put(set: Fixtures, at: THREE.Matrix4): this {
    for (const part of set.parts) this.parts.push(part.clone().applyMatrix4(at));
    return this;
  }

  /** Parts that light has not `reached` throw no shadow. They stand in the shade of stone, which darkens all behind them already. */
  build(reached: Reached = () => true): THREE.Mesh {
    const material = surface(0xffffff, { coloured: true, rim: 0.6, grain: { strength: 0.3, scale: [12, 12, 12], flat: 0.65 } });
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 finish;\nvarying vec3 vFinish;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFinish;')
        // Metal is smooth, and so is anything polished.
        .replace('vec4 coarse = ', 'clear *= (1.0 - vFinish.y * 1.3) * smoothstep(0.3, 0.55, vFinish.x);\nvec4 coarse = ')
        // What shines by itself needs no edge of light to stand out.
        .replace('totalEmissiveRadiance += rimColor', 'totalEmissiveRadiance += (1.0 - smoothstep(0.0, 0.4, vFinish.z)) * rimColor')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vFinish.x + grain * 0.35, 0.05, 1.0);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vFinish.z;');
    };
    material.customProgramCacheKey = () => 'fixtures';
    const lit: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [];
    for (const part of this.parts) {
      part.computeBoundingBox();
      (reached(part.boundingBox!) ? lit : dark).push(part);
    }
    // The lit parts come first, so that the shadow can stop after them.
    const mesh = shaded(new THREE.Mesh(mergeGeometries([...lit, ...dark]), material)), { geometry } = mesh;
    if (dark.length) {
      const count = lit.reduce((sum, part) => sum + part.getAttribute('position').count, 0);
      mesh.onBeforeShadow = () => geometry.setDrawRange(0, count);
      mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity);
    }
    return mesh;
  }
}

/** Where something stands and which way it is turned. */
export const placed = (x: number, y: number, z: number, turn = 0) => new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);

/** A shape turned on a wheel, from distances to the axis and heights. Few `sides` make it a column with flat faces. */
export function turned(outline: readonly (readonly [number, number])[], sides: number): THREE.BufferGeometry {
  // Half a side round, so that a flat face looks along each axis and not a corner.
  return new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), sides, Math.PI / sides);
}

type Point = readonly [number, number, number];

/** A bent rod that goes from one thickness to another, such as a claw, a twig or a bracket. */
export function rod(points: readonly Point[], from: number, to = from, sides = 5, steps = points.length * 2): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const tube = new THREE.TubeGeometry(curve, steps, 1, sides);
  const pos = tube.getAttribute('position'), at = new THREE.Vector3(), middle = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const along = Math.floor(i / (sides + 1)) / steps;
    curve.getPointAt(along, middle);
    at.fromBufferAttribute(pos, i).sub(middle).multiplyScalar(from + (to - from) * along).add(middle);
    pos.setXYZ(i, at.x, at.y, at.z);
  }
  return tube;
}

/** A flat outline with some thickness, standing up and facing +z. */
export function plate(points: readonly (readonly [number, number])[], depth: number, bevel = 0.012): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), {
    depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
  });
}

/** A feather lying flat with its quill at the middle and its tip towards +z. It is raised along the shaft and droops a little. */
export function feather(length: number, width: number, droop = 0): THREE.BufferGeometry {
  const at: number[] = [], faces: number[] = [];
  const STEPS = 6;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS, half = (width / 2) * Math.sqrt(Math.min(1, t * 2.2 + 0.06)) * Math.sqrt(Math.max(0, 1 - t ** 3.2));
    const y = -droop * t * t, z = t * length;
    at.push(-half, y, z - half * 0.25, 0, y + width * 0.13 * (1 - t * 0.7), z, half, y, z - half * 0.25);
    if (i === STEPS) break;
    const a = i * 3;
    faces.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5, a, a + 2, a + 3, a + 2, a + 5, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(faces);
  return geometry;
}

/** A chain of iron links hanging down from a point, `length` metres long. */
export function chain(length: number, size = 0.11): THREE.BufferGeometry {
  const step = size * 1.8;
  return mergeGeometries(
    Array.from({ length: Math.ceil(length / step) }, (_, i) =>
      new THREE.TorusGeometry(size * 0.62, size * 0.17, 3, 6).scale(0.7, 1.3, 1).rotateY(i % 2 ? Math.PI / 2 : 0).translate(0, -(i + 0.5) * step, 0)),
  );
}

import * as THREE from 'three';
import { RADIANCE } from './radiance';

/*
 * The line that an idle finger draws in the air with Ray's light: one smooth ribbon, bright at the finger, which gets thinner
 * and fades from its other end. It stays where it was drawn, whatever the hand does next.
 */

/** Points along the line, and how long each lasts in seconds. */
const POINTS = 48, LASTS = 0.8;

const VERTEX = /* glsl */ `
attribute vec2 own; // which side of the line it is on, and how much light is left there
varying vec2 at;
void main() {
  at = own;
  gl_Position = projectionMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform vec3 color;
varying vec2 at;
${RADIANCE}
void main() {
  float side = at.x * at.x, edge = 1.0 - side;
  gl_FragColor = vec4(film(color, (3.5 * exp(-side * 14.0) + 0.4) * (0.3 + 0.7 * at.y)), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * edge * edge * at.y + grain());
  gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * 0.6;
}`;

const ALONG = new THREE.Vector3(), ACROSS = new THREE.Vector3();

export class Streak {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** From the newest to the oldest. */
  private points = Array.from({ length: POINTS }, () => ({ at: new THREE.Vector3(), age: Infinity, bright: 0 }));
  private position = new THREE.Float32BufferAttribute(new Float32Array(POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage);
  private own = new THREE.Float32BufferAttribute(new Float32Array(POINTS * 4), 2).setUsage(THREE.DynamicDrawUsage);

  constructor() {
    const shape = new THREE.BufferGeometry(), index: number[] = [];
    for (let i = 2; i < POINTS * 2; i += 2) index.push(i - 2, i - 1, i, i, i - 1, i + 1);
    shape.setAttribute('position', this.position);
    shape.setAttribute('own', this.own);
    shape.setIndex(index);
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color() } }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      premultipliedAlpha: true, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = this.mesh.visible = false;
  }

  /** `at` is where the light is now, as seen from the eye, `bright` how much of a line it leaves, from 0 to 1, and `wide` half the width of that in metres. */
  update(at: THREE.Vector3, bright: number, color: THREE.Color, wide: number, dt: number): void {
    const { points, position, own } = this, drawing = bright > 0.01;
    for (const point of points) point.age += dt;
    // The oldest point moves up to the light whenever the newest one has been left behind.
    if (drawing && points[1]!.age > LASTS / (POINTS - 2)) {
      points.unshift(points.pop()!);
      points[1]!.age = Math.min(points[1]!.age, dt);
    }
    if (drawing) Object.assign(points[0]!, { age: 0, bright }).at.copy(at);
    this.mesh.visible = points.some(({ age }) => age < LASTS);
    if (!this.mesh.visible) return;
    this.mesh.material.uniforms.color!.value.copy(color);
    points.forEach((point, i) => {
      const left = point.age < LASTS ? 1 - point.age / LASTS : 0, before = points[Math.max(0, i - 1)]!, after = points[i + 1];
      // A line that has gone out, or was never drawn, has no width, and does not reach over to the next one.
      const joined = left > 0 && before.age < LASTS;
      ALONG.copy(before.at).sub(after && after.age < LASTS ? after.at : point.at);
      ACROSS.crossVectors(ALONG, point.at).normalize().multiplyScalar(joined ? wide * (0.35 + 0.65 * left) : 0);
      for (const side of [0, 1]) {
        const { x, y, z } = point.at, to = side * 2 - 1;
        position.setXYZ(i * 2 + side, x + ACROSS.x * to, y + ACROSS.y * to, z + ACROSS.z * to);
        own.setXY(i * 2 + side, to, joined ? point.bright * left : 0);
      }
    });
    position.needsUpdate = own.needsUpdate = true;
  }
}

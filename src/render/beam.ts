import * as THREE from 'three';
import { SPELL_COLOURS } from './palette';

/** Seconds a beam takes to fade. */
const LIFE = 0.32;

/** Ray's beam of light: a white-hot line in a wide yellow glow, always facing the camera along its length. */
export class Beam {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private age = Infinity;
  /** Who cast it. */
  by = 0;

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: { from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3() }, age: { value: 0 }, color: { value: new THREE.Color(SPELL_COLOURS.ray) } },
      vertexShader: `
        uniform vec3 from, to;
        varying vec2 at;
        varying float vLong;
        void main() {
          at = vec2(position.x * 2.0, position.y + 0.5);
          vLong = distance(from, to);
          vec4 start = viewMatrix * vec4(from, 1.0), end = viewMatrix * vec4(to, 1.0);
          vec4 seen = mix(start, end, at.y);
          vec3 across = normalize(cross(end.xyz - start.xyz, seen.xyz) + 1e-6);
          // Slim where it leaves the finger, so it never covers your view, and never thinner than a few pixels far away.
          float wide = max(mix(0.035, 0.26, smoothstep(0.0, 5.0, at.y * vLong)), -seen.z * 0.009);
          seen.xyz += across * at.x * wide;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform float age;
        uniform vec3 color;
        varying vec2 at;
        varying float vLong;
        void main() {
          float side = abs(at.x), left = 1.0 - age;
          // The heart thins to nothing while the glow lingers.
          float heart = smoothstep(0.24 * left + 0.02, 0.02, side) * left, glow = pow(1.0 - side, 2.4) * left * left;
          // Brighter bands run along it, away from the hand.
          float along = at.y * vLong, run = 0.82 + 0.18 * sin(along * 2.6 - age * 26.0);
          float ends = smoothstep(0.0, 0.25, along);
          gl_FragColor = vec4((color * glow * 1.15 * run + mix(color, vec3(1.0), 0.72) * heart * 1.3) * ends, 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 16), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  get idle(): number {
    return this.age;
  }

  show(by: number, from: THREE.Vector3, to: THREE.Vector3): void {
    this.age = 0;
    this.by = by;
    this.mesh.material.uniforms.from!.value.copy(from);
    this.mesh.material.uniforms.to!.value.copy(to);
  }

  /** It stays with the hand that cast it, and moves along as that is thrown back. */
  update(dt: number, hand: (by: number) => THREE.Vector3): void {
    this.age += dt;
    this.mesh.visible = this.age < LIFE;
    if (this.mesh.visible) this.mesh.material.uniforms.from!.value.copy(hand(this.by));
    this.mesh.material.uniforms.age!.value = Math.min(1, this.age / LIFE);
  }
}

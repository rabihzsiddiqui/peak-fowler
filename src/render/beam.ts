import * as THREE from 'three';
import { SPELL_COLOURS } from './palette';

/** Seconds a beam lasts. */
const LIFE = 0.22;
/** Seconds until its near end lets go of the finger. */
const HELD = 0.012;

/**
 * How far the near end of a beam has flown towards the far one, in metres. It gets faster and faster, so that to whoever
 * cast it, it leaves their finger for the crosshair at an even pace, and it always arrives as the beam ends.
 */
export function flown(age: number, long: number): number {
  const t = Math.max(0, age - HELD) / (LIFE - HELD);
  return t < 1 ? Math.min(long, (1.1 * t) / (1 - t)) : long;
}

/**
 * Ray's beam of light: a white-hot line in a wide yellow glow, always facing the camera along its length. It reaches its
 * mark at once, then leaves the finger and runs out towards what it struck.
 */
export class Beam {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private age = Infinity;

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: { from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3() }, age: { value: 0 }, gone: { value: 0 }, color: { value: new THREE.Color(SPELL_COLOURS.ray) } },
      vertexShader: `
        uniform vec3 from, to;
        uniform float gone;
        varying float vAcross, vWide, vAlong;
        void main() {
          float far = distance(from, to);
          vAlong = mix(gone, far, position.y + 0.5);
          vec4 start = viewMatrix * vec4(from, 1.0), end = viewMatrix * vec4(to, 1.0);
          vec4 seen = mix(start, end, vAlong / far);
          vec3 across = normalize(cross(end.xyz - start.xyz, seen.xyz) + 1e-6);
          // Slim where it leaves the finger, so it never covers your view, and never thinner than a few pixels far away.
          float wide = max(mix(0.035, 0.26, smoothstep(0.0, 5.0, vAlong)), -seen.z * 0.009);
          // The width changes along the beam. Dividing by it for every pixel, not every corner, keeps the line straight.
          vWide = wide;
          vAcross = position.x * 2.0 * wide;
          seen.xyz += across * vAcross;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform float age, gone;
        uniform vec3 color;
        varying float vAcross, vWide, vAlong;
        void main() {
          float side = abs(vAcross / vWide), left = 1.0 - age * age;
          // The heart thins to nothing while the glow lingers.
          float heart = smoothstep(0.24 * left + 0.02, 0.02, side) * left, glow = pow(1.0 - side, 2.4) * left * left;
          // Brighter bands run along it, away from the hand.
          float run = 0.82 + 0.18 * sin(vAlong * 2.6 - age * 26.0);
          // The end that has left the finger trails off, longer the further it has flown.
          float ends = smoothstep(gone, gone * 1.8 + 0.1, vAlong);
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

  show(from: THREE.Vector3, to: THREE.Vector3): void {
    this.age = 0;
    this.mesh.material.uniforms.from!.value.copy(from);
    this.mesh.material.uniforms.to!.value.copy(to);
  }

  update(dt: number): void {
    const { from, to, gone, age } = this.mesh.material.uniforms;
    this.age += dt;
    this.mesh.visible = this.age < LIFE;
    gone!.value = flown(this.age, from!.value.distanceTo(to!.value));
    age!.value = Math.min(1, this.age / LIFE);
  }
}

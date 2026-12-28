import * as THREE from 'three';
import { firstSolidHit } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { OPEN } from './bloom';
import { faceNear, NOISE, roomOn, type Face } from './eruption';

/*
 * The shockwave of the boar's charge. A low wall of dust runs out over the ground exactly as far as it hurts, and the
 * stone is cracked for a while where he struck. From a wall, the wave runs out over the ground at its foot.
 */

const POOL = 4;
/** Seconds that the wave takes, and that the cracks stay. */
const WAVE = 0.45, CRACKS = 4;
/** How much of the wave's reach the cracks take up. */
const BROKEN = 0.42;

const VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const WAVE_FRAGMENT = `
  uniform float age, turn;
  uniform vec2 side; // the way a wall faces, for a wave that starts at its foot
  varying vec2 at;
  ${NOISE}
  ${OPEN}
  void main() {
    float r = length(at);
    if (r > 1.0 || dot(at, side) < 0.0) discard;
    float around = atan(at.y, at.x) + turn;
    vec2 lean = vec2(cos(around), sin(around));
    float rays = cloud(lean * 9.0 + 3.0) * 0.6 + cloud(lean * 23.0) * 0.4, left = pow(1.0 - age, 1.3);
    // Its front is ragged and frays, as earth does and light doesn't.
    float front = 0.98 * open(age * 1.1) - 0.07 * cloud(lean * 14.0 + 9.0), behind = front - r;
    float grit = smoothstep(0.25, 0.7, cloud(at * 26.0 + turn * 5.0) * 0.6 + rays * 0.5);
    float line = exp(-pow(behind * 17.0, 2.0)) * grit, wake = step(0.0, behind) * exp(-behind * 5.5) * rays;
    gl_FragColor = vec4(mix(vec3(0.42, 0.36, 0.31), vec3(0.86, 0.7, 0.52), line), 1.0);
    #include <colorspace_fragment>
    float alpha = min(1.0, line * 0.9 + wake * 0.8) * left;
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
  }`;
const CRACK_FRAGMENT = `
  uniform float age, turn;
  varying vec2 at;
  ${NOISE}
  void main() {
    float r = length(at), around = atan(at.y, at.x) + turn;
    // Jagged lines run out from the middle, and a few run across them.
    float jag = (cloud(at * 5.0 + turn * 7.0) - 0.5) * 0.85 + (cloud(at * 13.0) - 0.5) * 0.3;
    float spoke = (around + jag) * 9.0 / 6.2832, which = floor(spoke), off = abs(fract(spoke) - 0.5) * 6.2832 / 9.0 * r;
    float far = 0.5 + 0.5 * grain(vec2(mod(which, 9.0), 3.0)), thin = 0.03 * (1.0 - r / far);
    float crack = smoothstep(thin, thin * 0.35, off) * step(r, far);
    float ring = abs(r - 0.36 - jag * 0.2) , across = smoothstep(0.014, 0.005, ring) * step(0.45, cloud(vec2(around * 3.0, 2.0)));
    float crushed = smoothstep(0.3, 0.0, r + (cloud(at * 9.0) - 0.5) * 0.22);
    float alpha = clamp(max(max(crack, across), crushed * 0.7), 0.0, 1.0) * 0.8 * smoothstep(1.0, 0.65, age);
    gl_FragColor = vec4(vec3(0.02, 0.017, 0.016) * alpha, alpha);
  }`;

interface Wave {
  wave: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  cracks: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  age: number;
}

const OUT = new THREE.Vector3(0, 0, 1);

/** The ground that a shockwave runs over: right under a dive, or at the foot of a wall. */
export function groundOf(pos: Vec3, normal: Vec3, solids: Solid[]): Face | undefined {
  if (normal.y > 0.5) return faceNear({ ...pos, y: pos.y + 0.05 }, solids);
  const from = { x: pos.x + normal.x * 0.1, y: pos.y, z: pos.z + normal.z * 0.1 }, to = { ...from, y: from.y - 2 };
  const t = firstSolidHit(from, to, solids);
  return t ? { at: new THREE.Vector3(pos.x, from.y - 2 * t, pos.z), normal: new THREE.Vector3(0, 1, 0) } : undefined;
}

export class Shockwaves {
  readonly group = new THREE.Group();
  private waves: Wave[];

  constructor(private solids: Solid[]) {
    const square = new THREE.PlaneGeometry(2, 2);
    this.waves = Array.from({ length: POOL }, () => {
      const lay = (fragmentShader: string, order: number) => {
        const uniforms = { age: { value: 0 }, turn: { value: 0 }, side: { value: new THREE.Vector2() } };
        const mesh = new THREE.Mesh(square, new THREE.ShaderMaterial({
          uniforms, vertexShader: VERTEX, fragmentShader, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide,
        }));
        mesh.renderOrder = order;
        mesh.visible = false;
        this.group.add(mesh);
        return mesh;
      };
      return { cracks: lay(CRACK_FRAGMENT, 1), wave: lay(WAVE_FRAGMENT, 2), age: Infinity };
    });
  }

  /** `radius` is how far it hurts, and `normal` the way the struck surface faces. */
  burst(pos: Vec3, normal: Vec3, radius: number): void {
    const next = this.waves.reduce((a, b) => (b.age > a.age ? b : a)), { wave, cracks } = next;
    next.age = 0;
    const lay = (mesh: Wave['wave'], { at, normal: up }: Face, size: number, height: number) => {
      mesh.userData.on = size > 0;
      mesh.quaternion.setFromUnitVectors(OUT, up);
      mesh.position.copy(at).addScaledVector(up, height);
      mesh.scale.setScalar(size || 1);
      mesh.material.uniforms.turn!.value = Math.random() * Math.PI * 2;
    };
    const ground = groundOf(pos, normal, this.solids), upright = normal.y < 0.5;
    wave.userData.on = cracks.userData.on = false;
    if (ground) lay(wave, ground, Math.sqrt(Math.max(0, radius ** 2 - (pos.y - ground.at.y) ** 2)), 0.05);
    const from = new THREE.Vector3().copy(normal).applyQuaternion(wave.quaternion.clone().invert());
    (wave.material.uniforms.side!.value as THREE.Vector2).set(upright ? from.x : 0, upright ? from.y : 0);
    const struck = upright ? { at: new THREE.Vector3().copy(pos), normal: new THREE.Vector3().copy(normal) } : ground;
    if (struck) lay(cracks, struck, roomOn(struck, new THREE.Quaternion().setFromUnitVectors(OUT, struck.normal), radius * BROKEN, this.solids), 0.02);
  }

  update(dt: number): void {
    for (const next of this.waves) {
      next.age += dt;
      const { wave, cracks, age } = next;
      wave.visible = wave.userData.on === true && age < WAVE;
      cracks.visible = cracks.userData.on === true && age < CRACKS;
      wave.material.uniforms.age!.value = Math.min(1, age / WAVE);
      cracks.material.uniforms.age!.value = Math.min(1, age / CRACKS);
    }
  }
}

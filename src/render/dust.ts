import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';
import { NOISE } from './eruption';

/*
 * The dust that the boar's blow knocks up: a ring that bursts open around the place where he hits, pushed on the way he was
 * going, and a low cloud that rolls out over the ground and settles. His shockwaves drive such a cloud before them.
 */

const COUNT = 160, RING = 20, GROUND = 12;
/** How quickly the air stops it. */
const DRAG = 6.5;
const COLOUR = new THREE.Color(0xa3958a);

interface Puff {
  place: THREE.Vector3;
  speed: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  seed: number;
}

const VERTEX = `
  attribute vec4 puff; // size in metres, share of its life gone, luck, and how thick it is
  uniform float focal;
  varying vec3 vPuff;
  void main() {
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    // Drawn a little nearer, so that the floor doesn't cut it in half, and thin up close, so that it never fills the view.
    gl_Position = projectionMatrix * (seen + vec4(0.0, 0.0, min(puff.x * 0.4, -seen.z * 0.4), 0.0));
    gl_Position.xy = (projectionMatrix * seen).xy / max(0.1, -seen.z) * gl_Position.w;
    gl_PointSize = puff.x * focal / max(0.1, -seen.z);
    vPuff = vec3(puff.y, puff.z, puff.w * smoothstep(0.5, 2.0, -seen.z));
  }`;
const FRAGMENT = `
  uniform vec3 color;
  varying vec3 vPuff;
  ${NOISE}
  void main() {
    vec2 at = gl_PointCoord * 2.0 - 1.0;
    float r = length(at);
    if (r > 1.0) discard;
    float rough = cloud(at * 1.7 + vPuff.y * 40.0) * 0.65 + cloud(at * 4.1 - vPuff.y * 23.0) * 0.35;
    // It frays from the outside in as it gets old.
    float body = smoothstep(0.0, 0.45, (1.0 - r) * 1.1 + (rough - 0.55) - 0.35 * vPuff.x);
    // Lit from above.
    gl_FragColor = vec4(color * (0.55 + 0.5 * rough - 0.22 * at.y), body * vPuff.z);
    #include <colorspace_fragment>
  }`;

export class Dust {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private puffs: Puff[] = Array.from({ length: COUNT }, () => ({ place: new THREE.Vector3(), speed: new THREE.Vector3(), age: 1, life: 1, size: 0, seed: 0 }));
  private next = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['puff', 4]] as const) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(COUNT * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: { focal: { value: 500 }, color: { value: COLOUR } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** `ground` is the height of the floor there, and `dir` the way the blow goes, which is level. */
  burst(pos: Vec3, dir: Vec3, ground: number): void {
    const side = new THREE.Vector3(-dir.z, 0, dir.x), out = new THREE.Vector3();
    const add = (low: boolean, turn: number) => {
      const puff = this.puffs[this.next]!, luck = Math.random();
      this.next = (this.next + 1) % COUNT;
      if (low) out.set(Math.cos(turn), 0.12 + luck * 0.15, Math.sin(turn));
      else out.copy(side).multiplyScalar(Math.cos(turn)).setY(Math.sin(turn) * 0.8);
      puff.place.copy(pos).addScaledVector(out, 0.35);
      if (low) puff.place.y = ground + 0.25;
      puff.speed.copy(out).multiplyScalar((low ? 4.5 : 7) * (0.75 + 0.5 * luck)).addScaledVector(new THREE.Vector3().copy(dir), low ? 2 : 4);
      puff.age = 0;
      puff.life = (low ? 0.75 : 0.42) * (0.75 + 0.5 * Math.random());
      puff.size = (low ? 0.85 : 0.6) * (0.75 + 0.5 * Math.random());
      puff.seed = Math.random();
    };
    for (let i = 0; i < RING; i++) add(false, ((i + Math.random() * 0.6) / RING) * Math.PI * 2);
    for (let i = 0; i < GROUND; i++) add(true, ((i + Math.random() * 0.6) / GROUND) * Math.PI * 2);
  }

  /** A shockwave drives it out low over the ground, all around or away from a wall, as far as `radius`. */
  roll(pos: Vec3, normal: Vec3, ground: number, radius: number): void {
    const amount = Math.round(16 + radius * 6), upright = normal.y < 0.5, facing = Math.atan2(normal.z, normal.x);
    for (let i = 0; i < amount; i++) {
      const puff = this.puffs[this.next]!, share = (i + Math.random() * 0.8) / amount;
      this.next = (this.next + 1) % COUNT;
      const turn = upright ? facing + (share - 0.5) * Math.PI * 0.95 : share * Math.PI * 2;
      const out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));
      puff.place.set(pos.x, ground + 0.2, pos.z).addScaledVector(out, 0.4);
      // The air stops it just short of the edge.
      puff.speed.copy(out).multiplyScalar(DRAG * (radius - 0.6) * (0.6 + 0.4 * Math.random())).setY(0.5 + Math.random() * 1.6);
      puff.age = 0;
      puff.life = 0.55 + 0.4 * Math.random();
      puff.size = (0.45 + radius * 0.11) * (0.75 + 0.5 * Math.random());
      puff.seed = Math.random();
    }
  }

  /** `focal` turns metres into pixels on the screen. */
  update(dt: number, focal: number): void {
    const { position, puff: about } = this.points.geometry.attributes as Record<string, THREE.BufferAttribute>;
    this.points.material.uniforms.focal!.value = focal;
    let any = false;
    this.puffs.forEach((puff, i) => {
      puff.age += dt;
      const gone = Math.min(1, puff.age / puff.life);
      if (gone < 1) {
        any = true;
        // The air stops it almost at once.
        puff.speed.multiplyScalar(Math.exp(-dt * DRAG));
        puff.place.addScaledVector(puff.speed, dt);
      }
      position!.setXYZ(i, puff.place.x, puff.place.y, puff.place.z);
      about!.setXYZW(i, gone < 1 ? puff.size * (0.6 + 1.3 * Math.sqrt(gone)) : 0, gone, puff.seed, 0.62 * (1 - gone) ** 1.3);
    });
    // Nothing to send or draw most of the time.
    if (!any && !this.points.visible) return;
    this.points.visible = any;
    position!.needsUpdate = about!.needsUpdate = true;
  }
}

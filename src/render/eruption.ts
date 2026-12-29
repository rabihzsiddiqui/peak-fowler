import * as THREE from 'three';
import { firstSolidHit } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { light, OPEN } from './bloom';
import type { Shimmer } from './shimmer';

/*
 * Ember's blast. Fire billows out of the point of impact and turns to smoke, a wave of heat runs along the ground exactly
 * as far as the blast hurts, burning pieces fly off, everything nearby is lit up, and a scorch mark stays behind for a while.
 * The fire covers what is behind it instead of only adding light to it, or it would vanish against sunlit stone.
 */

const POOL = 6;
/** Seconds that the fire takes, that the wave takes, and that the scorch mark stays. A charged blast burns for longer. */
const FIRE = { plain: 0.88, charged: 1.25 }, WAVE = 0.5, SCORCH = 5;
const BILLOWS = 18, SHARDS = 30;
/** Seconds that a blast bends the light around it: the wave that runs out from it, and the hot air that it leaves behind. */
const RIPPLE = 0.38, HOT_AIR = 1.5;

export const NOISE = /* glsl */ `
float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
}`;

/** The colour of something this hot: soot, then red, orange, yellow and almost white. */
const GLOW = /* glsl */ `
vec3 hot(float t) {
  vec3 c = mix(vec3(0.03, 0.022, 0.022), vec3(0.6, 0.035, 0.004), smoothstep(0.02, 0.24, t));
  c = mix(c, vec3(1.0, 0.2, 0.012), smoothstep(0.2, 0.46, t));
  c = mix(c, vec3(1.0, 0.58, 0.09), smoothstep(0.44, 0.74, t));
  return mix(c, vec3(1.0, 0.93, 0.62), smoothstep(0.74, 1.05, t));
}`;

/** Sends anything that would go into the surface back out of it. */
export const AWAY = 'vec3 away(vec3 way) { return normalize(way - 2.0 * min(0.0, dot(way, normal2)) * normal2 + normal2 * 0.3); }';

const BILLOW_VERTEX = `
  uniform float age, radius;
  uniform vec3 normal2;
  attribute vec3 way, luck;
  varying vec2 at;
  varying float vAge, vSeed, vNear;
  ${OPEN}
  ${AWAY}
  void main() {
    at = position.xy * 2.0;
    vSeed = luck.z;
    vAge = clamp((age - luck.y * 0.1) / (1.0 - luck.y * 0.1), 0.0, 1.0);
    float grown = open(vAge * 1.7);
    vec3 place = away(way) * radius * grown * mix(0.24, 0.66, luck.x) + vec3(0.0, radius * 0.42 * vAge * vAge, 0.0);
    float size = radius * mix(0.35, 0.92, grown) * mix(1.15, 0.72, luck.x) * step(0.0001, vAge);
    float turn = luck.z * 6.2832 + (luck.z - 0.5) * 1.6 * vAge;
    vec4 seen = modelViewMatrix * vec4(place, 1.0);
    seen.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
    // Up close it thins out, so that it never fills the view.
    vNear = smoothstep(0.5, 2.2, -seen.z);
    gl_Position = projectionMatrix * seen;
    // Drawn a little nearer, so that the ground doesn't cut it off in a straight line.
    vec4 nearer = projectionMatrix * (seen + vec4(0.0, 0.0, min(size * 0.45, -seen.z * 0.4), 0.0));
    gl_Position.z = nearer.z / nearer.w * gl_Position.w;
  }`;
const BILLOW_FRAGMENT = `
  varying vec2 at;
  varying float vAge, vSeed, vNear;
  ${NOISE}
  ${GLOW}
  void main() {
    float r = length(at);
    if (r > 1.0) discard;
    vec2 p = at * 1.7 + vSeed * 40.0;
    float rough = cloud(p - vec2(0.0, vAge * 1.6)) * 0.55 + cloud(p * 2.3 + vec2(3.0, -vAge * 3.4)) * 0.3 + cloud(p * 5.1 - vec2(0.0, vAge * 5.0)) * 0.15;
    // Holes open in it as it burns out.
    float cut = 0.12 + pow(vAge, 1.9) * 0.84, body = (1.0 - r * r) * 0.72 + (rough - 0.5) * 1.15;
    float cover = smoothstep(cut, cut + 0.24, body);
    float heat = 1.32 - vAge * 2.5 - r * 0.42 + (rough - 0.5) * 1.3;
    float burning = smoothstep(0.02, 0.3, heat);
    gl_FragColor = vec4(hot(heat), 1.0);
    #include <colorspace_fragment>
    // Smoke is thinner than fire, so that whoever stands in it can soon be seen again.
    float alpha = cover * vNear * mix(0.62 * (1.0 - vAge * 0.8), 0.95, burning);
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * mix(1.0, 0.8, burning));
  }`;

const SHARD_VERTEX = `
  uniform float age, radius, seconds;
  uniform vec3 normal2;
  attribute vec3 way, luck;
  varying vec2 at;
  varying float vLeft;
  ${AWAY}
  vec3 path(float t) { return away(way) * radius * mix(1.6, 3.4, luck.x) * (1.0 - exp(-t * 2.4)) / 2.4 * 1.5 + vec3(0.0, 2.2 * t - 5.5 * t * t, 0.0); }
  void main() {
    at = position.xy * vec2(2.0, 1.0);
    float t = age * seconds, life = mix(0.45, 0.95, luck.y);
    vLeft = clamp(1.0 - t / life, 0.0, 1.0);
    vec4 seen = modelViewMatrix * vec4(path(t), 1.0);
    vec3 before = (modelViewMatrix * vec4(path(max(0.0, t - 0.045)), 1.0)).xyz;
    vec3 along = seen.xyz - before, across = normalize(cross(along, seen.xyz) + 1e-5);
    seen.xyz += across * position.x * mix(0.025, 0.06, luck.z) * vLeft - along * (0.5 - position.y);
    gl_Position = projectionMatrix * seen;
  }`;
const SHARD_FRAGMENT = `
  varying vec2 at;
  varying float vLeft;
  ${GLOW}
  void main() {
    float side = 1.0 - abs(at.x);
    gl_FragColor = vec4(hot(0.35 + vLeft * 0.8) * side * smoothstep(-0.5, 0.4, at.y) * smoothstep(0.0, 0.25, vLeft) * 1.3, 1.0);
    #include <colorspace_fragment>
  }`;

const FLAT_VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const WAVE_FRAGMENT = `
  uniform float age, turn;
  varying vec2 at;
  ${NOISE}
  ${GLOW}
  ${OPEN}
  void main() {
    float r = length(at), front = 0.96 * open(age * 1.15), behind = front - r;
    if (r > 1.0) discard;
    float around = atan(at.y, at.x) + turn;
    vec2 lean = vec2(cos(around), sin(around));
    float rays = cloud(lean * 7.0 + 3.0) * 0.6 + cloud(lean * 17.0) * 0.4;
    float line = exp(-pow(behind * 20.0, 2.0)), wake = step(0.0, behind) * exp(-behind * 5.0) * rays * rays;
    float pool = exp(-r * r * 3.2) * 0.8, left = pow(1.0 - age, 1.5);
    gl_FragColor = vec4((vec3(1.0, 0.72, 0.36) * line * (0.6 + rays * 0.8) + vec3(1.0, 0.24, 0.03) * (wake * 2.2 + pool)) * left, 1.0);
    #include <colorspace_fragment>
  }`;
const SCORCH_FRAGMENT = `
  uniform float age, turn;
  varying vec2 at;
  ${NOISE}
  ${GLOW}
  void main() {
    float r = length(at), around = atan(at.y, at.x) + turn;
    vec2 lean = vec2(cos(around), sin(around)), p = at * 3.4 + turn * 9.0;
    float tongues = cloud(lean * 4.0 + 5.0) * 0.6 + cloud(lean * 11.0) * 0.4, rough = cloud(p) * 0.6 + cloud(p * 2.7) * 0.4;
    float soot = smoothstep(1.0, 0.25, r / (0.55 + tongues * 0.45)) * (0.62 + rough * 0.38);
    // Embers go on glowing in it for a moment.
    float embers = smoothstep(0.5, 0.85, cloud(p * 3.6 + 7.0) * 0.6 + cloud(p * 8.0) * 0.4), warm = pow(max(0.0, 1.0 - age * 2.6), 1.6);
    gl_FragColor = vec4(hot(warm * 0.8) * embers * warm * 1.6 * smoothstep(0.75, 0.1, r), 1.0);
    #include <colorspace_fragment>
    float fade = smoothstep(1.0, 0.6, age);
    gl_FragColor = vec4(gl_FragColor.rgb * soot, soot * 0.82) * fade;
  }`;

type Uniforms = Record<string, THREE.IUniform>;
/** Like `light`, but it can also darken what is behind it. */
const cover = (uniforms: Uniforms, vertexShader: string, fragmentShader: string) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true });

/** Copies of one square, each with its own direction, evenly spread, and three random numbers from 0 to 1. */
export function scattered(count: number): THREE.InstancedBufferGeometry {
  const square = new THREE.PlaneGeometry(1, 1), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', square.getAttribute('position'));
  geometry.setIndex(square.getIndex());
  const way: number[] = [], luck: number[] = [];
  for (let i = 0; i < count; i++) {
    const up = 1 - ((i + 0.5) / count) * 2, flat = Math.sqrt(1 - up * up), angle = i * 2.39996;
    way.push(Math.cos(angle) * flat, up, Math.sin(angle) * flat);
    luck.push(((i * 7) % count) / count, ((i * 11 + 3) % count) / count, ((i * 13 + 5) % count) / count);
  }
  geometry.setAttribute('way', new THREE.InstancedBufferAttribute(new Float32Array(way), 3));
  geometry.setAttribute('luck', new THREE.InstancedBufferAttribute(new Float32Array(luck), 3));
  geometry.instanceCount = count;
  return geometry;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A surface near a point: the point on it, and the way it faces. */
export interface Face {
  at: THREE.Vector3;
  normal: THREE.Vector3;
}

/** The surface that a blast happened on, or the ground not far below one in the air. */
export function faceNear(pos: Vec3, solids: Solid[]): Face | undefined {
  const middle = new THREE.Vector3().copy(pos), from = new THREE.Vector3(), to = new THREE.Vector3();
  let best: Face | undefined, nearest = Infinity;
  for (const [x, y, z, reach] of [[0, -1, 0, 1.5], [1, 0, 0, 0.3], [-1, 0, 0, 0.3], [0, 0, 1, 0.3], [0, 0, -1, 0.3], [0, 1, 0, 0.3]] as const) {
    const way = new THREE.Vector3(x, y, z);
    from.copy(middle).addScaledVector(way, -0.2);
    to.copy(middle).addScaledVector(way, reach);
    const t = firstSolidHit(from, to, solids);
    // At the very start, that end is inside something.
    if (!t) continue;
    const gap = Math.abs(t * (reach + 0.2) - 0.2);
    if (gap >= nearest - 0.02) continue;
    nearest = gap;
    best = { at: from.clone().lerp(to, t), normal: way.negate() };
  }
  if (best && best.normal.y === 0) {
    // Something that goes off at the foot of a wall belongs to the ground.
    from.copy(middle).addScaledVector(best.normal, 0.12).add(UP);
    to.copy(from).setY(middle.y - 0.6);
    const t = firstSolidHit(from, to, solids);
    if (t) best = { at: from.clone().lerp(to, t), normal: UP.clone() };
  }
  if (!best || best.normal.y < 1) return best;
  // The ground may slope, so feel for its height on both sides.
  const height = (dx: number, dz: number) => {
    from.copy(best!.at).add(new THREE.Vector3(dx, 0.4, dz));
    to.copy(from).setY(from.y - 0.8);
    const t = firstSolidHit(from, to, solids);
    return t ? 0.4 - t * 0.8 : undefined;
  };
  const tilt = (a?: number, b?: number) => (a === undefined || b === undefined || Math.abs(a - b) > 0.35 ? 0 : (a - b) / 0.4);
  best.normal.set(tilt(height(-0.2, 0), height(0.2, 0)), 1, tilt(height(0, -0.2), height(0, 0.2))).normalize();
  return best;
}

/** How far a mark can spread on a surface, up to `most`, before it would hang over an edge. */
export function roomOn({ at, normal }: Face, turn: THREE.Quaternion, most: number, solids: Solid[]): number {
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  for (const share of [1, 0.75, 0.5, 0.3]) {
    let whole = true;
    for (let i = 0; i < 8 && whole; i++) {
      const angle = (i / 8) * Math.PI * 2;
      from.set(Math.cos(angle), Math.sin(angle), 0).multiplyScalar(most * share * 0.8).applyQuaternion(turn).add(at);
      to.copy(from).addScaledVector(normal, -0.1);
      whole = firstSolidHit(from.addScaledVector(normal, 0.1), to, solids) !== null;
    }
    if (whole) return most * share;
  }
  return 0;
}

const HERE = new THREE.Vector3();

interface Blast {
  group: THREE.Group;
  wave: THREE.Mesh;
  scorch: THREE.Mesh;
  fire: Uniforms;
  rush: Uniforms;
  mark: Uniforms;
  age: number;
}

/** Draws every Ember that has just gone off. */
export class Eruptions {
  readonly group = new THREE.Group();
  /** Lights up the place around the latest blast. It is always there, as adding a light would mean new shaders. */
  private glow = new THREE.PointLight(0xff7a2c, 0, 1, 1.4);
  private flare = { age: Infinity, strength: 0 };
  private blasts: Blast[];

  constructor(private solids: Solid[]) {
    const square = new THREE.PlaneGeometry(2, 2), billows = scattered(BILLOWS), shards = scattered(SHARDS);
    this.group.add(this.glow);
    this.blasts = Array.from({ length: POOL }, () => {
      const group = new THREE.Group(), turn = { value: 0 };
      const fire: Uniforms = { age: { value: 0 }, radius: { value: 1 }, seconds: { value: 1 }, normal2: { value: new THREE.Vector3(0, 1, 0) } };
      const rush: Uniforms = { age: { value: 0 }, turn }, mark: Uniforms = { age: { value: 0 }, turn };
      const place = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        group.add(mesh);
        return mesh;
      };
      const scorch = place(square, cover(mark, FLAT_VERTEX, SCORCH_FRAGMENT), 1);
      const wave = place(square, light(rush, FLAT_VERTEX, WAVE_FRAGMENT, THREE.DoubleSide), 2);
      place(billows, cover(fire, BILLOW_VERTEX, BILLOW_FRAGMENT), 3);
      place(shards, light(fire, SHARD_VERTEX, SHARD_FRAGMENT, THREE.DoubleSide), 4);
      group.visible = false;
      this.group.add(group);
      return { group, wave, scorch, fire, rush, mark, age: Infinity };
    });
  }

  /** Sets off a blast. `radius` is how far it hurts. */
  burst(pos: Vec3, radius: number, charged: boolean): void {
    const blast = this.blasts.reduce((a, b) => (b.age > a.age ? b : a)), { group, wave, scorch, fire } = blast;
    const face = faceNear(pos, this.solids);
    blast.age = 0;
    group.position.copy(pos);
    fire.radius!.value = radius;
    fire.seconds!.value = charged ? FIRE.charged : FIRE.plain;
    (fire.normal2!.value as THREE.Vector3).copy(face?.normal ?? new THREE.Vector3(0, 0.001, 0));
    blast.rush.turn!.value = Math.random() * Math.PI * 2;
    wave.userData.on = scorch.userData.on = false;
    if (face) {
      const away = face.at.distanceTo(group.position), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), face.normal);
      const lay = (mesh: THREE.Mesh, size: number, height: number) => {
        mesh.userData.on = size > 0;
        mesh.quaternion.copy(turn);
        mesh.position.copy(face.at).addScaledVector(face.normal, height).sub(group.position);
        mesh.scale.setScalar(size);
      };
      // Along the ground the wave shows how far the blast hurts. On anything upright it stays on what it hit.
      const reach = Math.sqrt(Math.max(0, radius ** 2 - away ** 2));
      lay(wave, face.normal.y > 0.5 ? reach : roomOn(face, turn, reach, this.solids), 0.05);
      lay(scorch, away < 0.6 ? roomOn(face, turn, radius * 0.6, this.solids) : 0, 0.02);
    }
    this.glow.position.copy(pos);
    if (face) this.glow.position.addScaledVector(face.normal, 0.7);
    this.glow.distance = radius * 5;
    this.flare = { age: 0, strength: charged ? 150 : 90 };
  }

  update(dt: number): void {
    this.flare.age += dt;
    this.glow.intensity = this.flare.strength * Math.exp(-this.flare.age * 5.5) * (this.flare.age < 1.2 ? 1 : 0);
    for (const blast of this.blasts) {
      blast.age += dt;
      const { group, wave, scorch, fire, rush, mark, age } = blast, burnt = age / (fire.seconds!.value as number);
      group.visible = age < SCORCH;
      if (!group.visible) continue;
      group.children[2]!.visible = group.children[3]!.visible = burnt < 1;
      fire.age!.value = Math.min(1, burnt);
      wave.visible = wave.userData.on && age < WAVE;
      rush.age!.value = Math.min(1, age / WAVE);
      scorch.visible = scorch.userData.on;
      mark.age!.value = Math.min(1, age / SCORCH);
    }
  }

  /** Has the wave of each blast, and the hot air above it, bend what is behind them. */
  waver(shimmer: Shimmer, camera: THREE.PerspectiveCamera): void {
    for (const { group, fire, age } of this.blasts) {
      if (age >= HOT_AIR) continue;
      const radius = fire.radius!.value as number, t = age / HOT_AIR, out = 1 - (1 - Math.min(1, age / RIPPLE)) ** 2.5;
      const place = HERE.copy(group.position).setY(group.position.y + radius * 0.4 * t);
      shimmer.add(camera, place, place, radius * (0.35 + 0.95 * out), radius * 0.09 * (1 - t) ** 1.5, { ring: [0.8, radius * 0.16 * (1 - out)], own: group.position.x % 1 });
    }
  }
}

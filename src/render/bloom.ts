import * as THREE from 'three';
import type { Mine } from '../sim/game';
import { PLAYER_COLOURS } from './palette';

/*
 * The seeds of magic that the bird drops. Each is a knot of light that winds itself tighter as its time runs out, and then
 * bursts open: a thin shell of light, a ring across the ground and feathers of light that curl outwards.
 */

const SEEDS = 12, BURSTS = 12;
/** Seconds a burst takes to fade. */
const LIFE = 0.8;
const BLADES = 18, STEPS = 12;
/** How far above its real place a seed hangs, so that the floor doesn't cut it in half. */
const LIFT = 0.36;

/** The deeper and the lighter colour of each player's magic. Yours are the bird's violet and blue. */
const TINTS = PLAYER_COLOURS.map((cloth, id) => {
  if (id === 0) return { deep: new THREE.Color(0x7a2cff), light: new THREE.Color(0x62b8ff) };
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(cloth).getHSL(hsl);
  return { deep: new THREE.Color().setHSL(hsl.h, 0.95, 0.5), light: new THREE.Color().setHSL(hsl.h + 0.05, 1, 0.74) };
});
export const seedTint = (player: number) => TINTS[player]!;

const NOISE = /* glsl */ `
float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
}`;

type Uniforms = Record<string, THREE.IUniform>;
/** A material that only adds light. */
export const light = (uniforms: Uniforms, vertexShader: string, fragmentShader: string, side: THREE.Side = THREE.FrontSide) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });

const SEED_VERTEX = `
  uniform float size;
  varying vec2 at;
  void main() {
    at = position.xy * 2.0;
    vec4 seen = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    seen.xy += position.xy * size;
    gl_Position = projectionMatrix * seen;
    // Drawn a little nearer, so that the floor doesn't cut off its lower half.
    vec4 nearer = projectionMatrix * (seen + vec4(0.0, 0.0, min(0.4, -seen.z * 0.4), 0.0));
    gl_Position.z = nearer.z / nearer.w * gl_Position.w;
  }`;
const SEED_FRAGMENT = `
  uniform float time, wound;
  uniform vec3 deep, light;
  varying vec2 at;
  void main() {
    float r = length(at), a = atan(at.y, at.x), edge = smoothstep(1.0, 0.7, r);
    // Threads of light wind in towards the heart, faster as it fills.
    float thread = pow(0.5 + 0.5 * sin(a * 3.0 + r * 10.0 + time), 5.0) * smoothstep(0.95, 0.3, r) * smoothstep(0.06, 0.22, r);
    float thin = pow(0.5 + 0.5 * sin(a * 2.0 - r * 15.0 - time * 0.6), 9.0) * smoothstep(0.7, 0.3, r) * smoothstep(0.08, 0.2, r);
    // A halo closes in on it, which shows how long is left.
    float halo = exp(-pow((r - mix(0.86, 0.2, wound)) * 22.0, 2.0)) * (0.55 + wound * 0.6);
    float heart = exp(-r * r * mix(46.0, 20.0, wound)) * 1.7, haze = exp(-r * r * 6.0) * mix(0.3, 0.55, wound);
    float motes = 0.0;
    for (int i = 0; i < 3; i++) {
      float turn = time * 0.55 + float(i) * 2.0944, tilt = float(i) * 1.05;
      vec2 ring = vec2(cos(turn), sin(turn) * 0.34) * mix(0.66, 0.3, wound);
      ring = vec2(ring.x * cos(tilt) - ring.y * sin(tilt), ring.x * sin(tilt) + ring.y * cos(tilt));
      motes += exp(-dot(at - ring, at - ring) * 420.0);
    }
    vec3 color = deep * (thread * 0.95 + haze + halo * 0.5) + light * (thin * 0.7 + halo * 0.6 + motes * 1.3) + vec3(1.0) * (heart + motes * 0.7);
    gl_FragColor = vec4(color * edge, 1.0);
    #include <colorspace_fragment>
  }`;

/** How far a burst has opened, from 0 to 1: nearly all of it at once, and the rest slowly. */
export const OPEN = 'float open(float t) { return 1.0 - pow(1.0 - clamp(t, 0.0, 1.0), 3.5); }';

const SHELL_VERTEX = `
  uniform float age, radius;
  varying vec3 vNormal2, vSeen, vPlace;
  ${OPEN}
  void main() {
    vPlace = position;
    vec4 seen = modelViewMatrix * vec4(position * radius * (0.12 + 0.88 * open(age * 1.5)), 1.0);
    vNormal2 = normalMatrix * position;
    vSeen = -seen.xyz;
    gl_Position = projectionMatrix * seen;
  }`;
const SHELL_FRAGMENT = `
  uniform float age, turn;
  uniform vec3 deep, light;
  varying vec3 vNormal2, vSeen, vPlace;
  ${NOISE}
  void main() {
    float rim = 1.0 - abs(dot(normalize(vNormal2), normalize(vSeen)));
    float around = atan(vPlace.z, vPlace.x) + turn;
    // Swirls that lean over, like something flung round as it opened. Doubled so that they meet where the angle starts over.
    vec2 lean = vec2(cos(around + vPlace.y * 2.6 + age * 3.0), sin(around + vPlace.y * 2.6 + age * 3.0));
    float swirl = cloud(lean * 2.6 + vPlace.y * 1.7) * 0.65 + cloud(lean * 6.0 + vPlace.y * 4.0 + 9.0) * 0.35;
    float left = 1.0 - age * 1.35;
    // It tears into wisps as it fades.
    float wisps = smoothstep(0.0, 0.3, swirl - (1.0 - left) * 0.75);
    float glow = pow(rim, 3.0) * 1.25 + pow(swirl, 3.0) * 0.4;
    gl_FragColor = vec4((mix(deep, light, pow(rim, 4.0)) * glow + vec3(1.0) * pow(rim, 9.0) * 0.6) * wisps * max(0.0, left), 1.0);
    #include <colorspace_fragment>
  }`;

const RING_VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const RING_FRAGMENT = `
  uniform float age, turn;
  uniform vec3 deep, light;
  varying vec2 at;
  ${NOISE}
  ${OPEN}
  void main() {
    float r = length(at), front = 0.94 * open(age * 1.3), behind = front - r;
    if (r > 1.0) discard;
    float around = atan(at.y, at.x) + turn - r * 2.2 - age * 1.5;
    vec2 lean = vec2(cos(around), sin(around));
    float rays = pow(cloud(lean * 5.0 + r * 0.8), 2.0);
    float line = exp(-pow(behind * 26.0, 2.0)), wake = step(0.0, behind) * exp(-behind * 4.5) * rays;
    float left = pow(1.0 - age, 1.6);
    gl_FragColor = vec4((light * line * 0.9 + vec3(1.0) * line * 0.25 + deep * wake * 1.5) * left, 1.0);
    #include <colorspace_fragment>
  }`;

const BLADE_VERTEX = `
  uniform float age, radius, turn;
  attribute vec3 way;
  attribute vec2 part;
  attribute float luck;
  varying vec2 at;
  varying float vLuck;
  ${OPEN}
  /** Where a feather is at a moment: out from the middle, curling round, and sinking a little at the end. */
  vec3 path(float t) {
    float s = open(t), a = turn + s * (1.1 + luck * 0.7);
    vec3 out1 = way * radius * s * (0.72 + luck * 0.4);
    return vec3(out1.x * cos(a) - out1.z * sin(a), out1.y + 0.35 * s - 0.5 * t * t, out1.x * sin(a) + out1.z * cos(a));
  }
  void main() {
    at = part;
    vLuck = luck;
    float t = age * 1.05 - part.x * (0.2 + 0.06 * luck);
    vec4 seen = modelViewMatrix * vec4(path(max(0.0, t)), 1.0);
    vec3 ahead = (modelViewMatrix * vec4(path(max(0.0, t) + 0.02), 1.0)).xyz - seen.xyz;
    vec3 across = normalize(cross(ahead, seen.xyz) + 1e-5);
    // The outline of a feather: a point in front, widest behind it, and a thin quill.
    float wide = pow(sin(3.1416 * pow(part.x, 0.62)), 0.8) * 0.12 * (0.7 + luck * 0.5) * (1.0 - age * 0.5);
    seen.xyz += across * part.y * wide;
    gl_Position = projectionMatrix * seen;
  }`;
const BLADE_FRAGMENT = `
  uniform float age;
  uniform vec3 deep, light;
  varying vec2 at;
  varying float vLuck;
  void main() {
    float side = abs(at.y), quill = exp(-side * side * 40.0);
    // Barbs slant back from the quill.
    float barbs = 0.8 + 0.2 * sin((at.x * 3.0 + side * 0.55) * 24.0);
    float left = 1.0 - smoothstep(0.45 + vLuck * 0.2, 1.0, age);
    gl_FragColor = vec4((mix(light, deep, sqrt(side)) * (1.0 - side * side) * barbs * 0.62 + light * quill * 0.35) * left * smoothstep(0.02, 0.12, age), 1.0);
    #include <colorspace_fragment>
  }`;

/** Every feather of a burst in one shape. The shader works out where each one is. */
function blades(): THREE.BufferGeometry {
  const way: number[] = [], part: number[] = [], luck: number[] = [], index: number[] = [];
  for (let i = 0; i < BLADES; i++) {
    // Spread evenly around, at three heights, so no side is ever bare.
    const angle = (i / BLADES) * Math.PI * 2 * 5, up = [0.08, 0.42, 0.78][i % 3]!, flat = Math.sqrt(1 - up * up), own = ((i * 7) % BLADES) / BLADES;
    for (let k = 0; k <= STEPS; k++) {
      for (const side of [-1, 1]) {
        way.push(Math.cos(angle) * flat, up, Math.sin(angle) * flat);
        part.push(k / STEPS, side);
        luck.push(own);
      }
      const v = (i * (STEPS + 1) + k) * 2;
      if (k < STEPS) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(way, 3));
  geometry.setAttribute('way', new THREE.Float32BufferAttribute(way, 3));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(part, 2));
  geometry.setAttribute('luck', new THREE.Float32BufferAttribute(luck, 1));
  return geometry.setIndex(index);
}

/** Draws every seed that lies waiting, and every one that has just burst. */
export class Blooms {
  readonly group = new THREE.Group();
  private seeds: { mesh: THREE.Mesh; uniforms: Uniforms }[];
  private bursts: { group: THREE.Group; ring: THREE.Mesh; uniforms: Uniforms; age: number }[];

  constructor() {
    const square = new THREE.PlaneGeometry(1, 1), ball = new THREE.IcosahedronGeometry(1, 12), floor = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), feathers = blades();
    const place = (parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      parent.add(mesh);
      return mesh;
    };
    const tint = () => ({ deep: { value: new THREE.Color() }, light: { value: new THREE.Color() } });
    this.seeds = Array.from({ length: SEEDS }, () => {
      const uniforms: Uniforms = { ...tint(), size: { value: 1 }, time: { value: 0 }, wound: { value: 0 } };
      const mesh = place(this.group, square, light(uniforms, SEED_VERTEX, SEED_FRAGMENT));
      mesh.visible = false;
      return { mesh, uniforms };
    });
    this.bursts = Array.from({ length: BURSTS }, () => {
      const uniforms: Uniforms = { ...tint(), age: { value: 0 }, radius: { value: 1 }, turn: { value: 0 } };
      const group = new THREE.Group();
      place(group, ball, light(uniforms, SHELL_VERTEX, SHELL_FRAGMENT));
      place(group, feathers, light(uniforms, BLADE_VERTEX, BLADE_FRAGMENT, THREE.DoubleSide));
      const ring = place(group, floor, light(uniforms, RING_VERTEX, RING_FRAGMENT, THREE.DoubleSide));
      group.visible = false;
      this.group.add(group);
      return { group, ring, uniforms, age: Infinity };
    });
  }

  /** Bursts a seed. `radius` is how far it hurts, and the shell and ring open exactly that far. */
  burst(pos: { x: number; y: number; z: number }, radius: number, player: number): void {
    const oldest = this.bursts.reduce((a, b) => (b.age > a.age ? b : a)), { uniforms, group, ring } = oldest;
    oldest.age = 0;
    group.position.copy(pos);
    ring.position.y = -0.05;
    ring.scale.setScalar(radius);
    uniforms.radius!.value = radius;
    uniforms.turn!.value = Math.random() * Math.PI * 2;
    uniforms.deep!.value.copy(TINTS[player]!.deep);
    uniforms.light!.value.copy(TINTS[player]!.light);
  }

  /** `fuse` is how long a seed lasts in all. */
  update(dt: number, mines: Mine[], fuse: number): void {
    this.seeds.forEach(({ mesh, uniforms }, i) => {
      const seed = mines[i];
      mesh.visible = !!seed;
      if (!seed) return;
      const age = fuse - seed.fuse, wound = Math.min(1, age / fuse);
      mesh.position.copy(seed.pos);
      mesh.position.y += LIFT * Math.min(1, age / 0.15) + Math.sin(age * 5) * 0.03;
      // It springs open, breathes, and draws itself in just before it bursts.
      const sprung = 1 + 0.35 * Math.sin(Math.min(1, age / 0.22) * Math.PI);
      uniforms.size!.value = 1.3 * Math.min(1, age / 0.1) * sprung * (1 - 0.35 * THREE.MathUtils.smoothstep(wound, 0.8, 1));
      uniforms.wound!.value = wound;
      // Turns faster and faster. This is the sum of its speed so far, so that it never skips.
      uniforms.time!.value = seed.id * 1.7 + age * 5 + age * age * 8;
      uniforms.deep!.value.copy(TINTS[seed.owner]!.deep);
      uniforms.light!.value.copy(TINTS[seed.owner]!.light);
    });
    for (const burst of this.bursts) {
      burst.age += dt;
      burst.group.visible = burst.age < LIFE;
      burst.uniforms.age!.value = Math.min(1, burst.age / LIFE);
    }
  }
}

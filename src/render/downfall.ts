import * as THREE from 'three';
import { light, OPEN } from './bloom';
import { ease } from './change';
import { GOLD } from './palette';

/*
 * What is seen when someone is defeated. Splinters of light fly from the final blow, the body is lifted off its feet and
 * crumbles into light from there outwards, and as the last of it goes a shaft of light shoots up from a ring on the ground.
 */

/** Seconds until nothing is left of the body, and the moment within that when the shaft of light goes up. */
export const CRUMBLE = 0.95, SHAFT_AT = 0.62;
/** Seconds until all of the light is gone. */
const LIFE = 1.7;
const POOL = 4, SPLINTERS = 16, HEIGHT = 9, RING = 2.4;
/** How far the blow throws the body back and lifts it, in metres, and tips it over, in radians. */
const THROW = 0.45, LIFTED = 0.32, TIPPED = 0.42;

/** One player's defeat, from the final blow until they come back. */
export class Fall {
  age = 0;
  /** `wound` is where the final blow landed, and `push` the level direction it came in, or nothing. */
  constructor(readonly wound: THREE.Vector3, readonly push: THREE.Vector3) {}

  get over(): boolean {
    return this.age >= CRUMBLE;
  }
  /** How much of the body has crumbled away, 0 to 1. */
  get gone(): number {
    return ease(this.age, -0.1, CRUMBLE) ** 1.3;
  }
  /** Bright as the blow lands, then again as the last pieces go. */
  get shine(): number {
    return Math.max(0.9 * Math.exp(-this.age * 9), 0.45 * this.gone);
  }

  /** Throws a figure standing at its usual place back from the blow. */
  carry(figure: THREE.Object3D): void {
    const t = 1 - (1 - Math.min(1, this.age / CRUMBLE)) ** 3;
    figure.position.addScaledVector(this.push, THROW * t);
    figure.position.y += LIFTED * t;
    if (this.push.lengthSq()) figure.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(this.push.z, 0, -this.push.x), TIPPED * t));
  }
}

const SPLINTER_VERTEX = `
  uniform float age;
  attribute vec3 way;
  attribute vec2 part;
  attribute float luck;
  varying vec2 at;
  void main() {
    at = part;
    // The tip leaves first and the tail catches up with it.
    float t = age / (0.3 + 0.16 * luck);
    float reach = mix(1.0 - pow(1.0 - clamp(t, 0.0, 1.0), 2.0), 1.0 - pow(1.0 - clamp(t * 1.7, 0.0, 1.0), 4.0), part.x);
    vec4 seen = modelViewMatrix * vec4(way * (0.12 + reach * (0.9 + luck * 0.9)), 1.0);
    vec3 along = normalize((modelViewMatrix * vec4(way, 0.0)).xyz);
    seen.xyz += normalize(cross(along, seen.xyz) + 1e-5) * part.y * 0.035 * sin(3.1416 * part.x) * (1.0 - clamp(t, 0.0, 1.0));
    gl_Position = projectionMatrix * seen;
  }`;
const SPLINTER_FRAGMENT = `
  uniform vec3 tint;
  varying vec2 at;
  void main() {
    float side = 1.0 - abs(at.y);
    gl_FragColor = vec4(tint * side * 1.4 + vec3(1.0) * side * side * 0.8, 1.0);
    #include <colorspace_fragment>
  }`;

const SHAFT_VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xy;
    // Stands upright and always turns its flat side to the camera.
    vec3 foot = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, gap = cameraPosition - foot;
    vec2 across = normalize(vec2(gap.z, -gap.x) + 1e-5);
    vec3 place = foot + vec3(across.x * at.x * 0.9, at.y * ${HEIGHT.toFixed(1)}, across.y * at.x * 0.9);
    gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
  }`;
const SHAFT_FRAGMENT = `
  uniform float age;
  uniform vec3 tint;
  varying vec2 at;
  ${OPEN}
  void main() {
    float t = age - ${SHAFT_AT.toFixed(2)};
    if (t < 0.0) discard;
    float top = open(t * 3.2), left = 1.0 - smoothstep(0.12, 0.8, t);
    // A wide glow and a bright thread, which narrows until it is gone.
    float x = abs(at.x), glow = exp(-x * x * 14.0) * smoothstep(1.0, 0.6, x), thread = exp(-pow(x / (0.015 + 0.1 * left), 2.0));
    float body = smoothstep(top, top - 0.35, at.y) * pow(1.0 - at.y, 1.4) * smoothstep(0.0, 0.03, at.y);
    float streaks = 0.75 + 0.25 * sin(at.x * 34.0 + sin(at.y * 9.0 - t * 16.0) * 1.6);
    gl_FragColor = vec4((tint * glow * streaks * 0.8 + mix(tint, vec3(1.0), 0.65) * thread) * body * left, 1.0);
    #include <colorspace_fragment>
  }`;

const RING_VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position * ${RING.toFixed(1)}, 1.0);
  }`;
const RING_FRAGMENT = `
  uniform float age;
  uniform vec3 tint;
  varying vec2 at;
  ${OPEN}
  void main() {
    float t = age - ${SHAFT_AT.toFixed(2)}, r = length(at);
    if (t < 0.0 || r > 1.0) discard;
    float left = pow(1.0 - clamp(t / 0.85, 0.0, 1.0), 1.5);
    // One ripple of light, with a soft glow that trails behind it.
    float behind = 0.93 * open(t * 1.7) - r;
    float line = exp(-pow(behind * 34.0, 2.0)), wake = step(0.0, behind) * exp(-behind * 7.0) * 0.5, heart = exp(-r * r * 26.0) * 0.8;
    gl_FragColor = vec4((tint * (line + wake + heart) + vec3(1.0) * line * 0.25) * left, 1.0);
    #include <colorspace_fragment>
  }`;

/** Every splinter in one shape. The shader works out where each one is. */
function splinters(): THREE.BufferGeometry {
  const way: number[] = [], part: number[] = [], luck: number[] = [], index: number[] = [];
  const STEPS = 6;
  for (let i = 0; i < SPLINTERS; i++) {
    // Spread evenly over a ball.
    const up = 1 - (2 * (i + 0.5)) / SPLINTERS, flat = Math.sqrt(1 - up * up), angle = i * 2.39996;
    for (let k = 0; k <= STEPS; k++) {
      for (const side of [-1, 1]) {
        way.push(Math.cos(angle) * flat, up, Math.sin(angle) * flat);
        part.push(k / STEPS, side);
        luck.push(((i * 7) % SPLINTERS) / SPLINTERS);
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

/** Draws the light around every defeat. The view draws the body itself. */
export class Downfalls {
  readonly group = new THREE.Group();
  private pool: { group: THREE.Group; blow: THREE.Mesh; age: THREE.IUniform<number>; tint: THREE.IUniform<THREE.Color> }[];

  constructor() {
    const shards = splinters(), shaft = new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0), floor = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.pool = Array.from({ length: POOL }, () => {
      const age = { value: Infinity }, tint = { value: new THREE.Color() }, group = new THREE.Group();
      const add = (geometry: THREE.BufferGeometry, vertex: string, fragment: string) => {
        const mesh = new THREE.Mesh(geometry, light({ age, tint }, vertex, fragment, THREE.DoubleSide));
        mesh.frustumCulled = false;
        group.add(mesh);
        return mesh;
      };
      add(shaft, SHAFT_VERTEX, SHAFT_FRAGMENT);
      add(floor, RING_VERTEX, RING_FRAGMENT).position.y = 0.05;
      const blow = add(shards, SPLINTER_VERTEX, SPLINTER_FRAGMENT);
      group.visible = false;
      this.group.add(group);
      return { group, blow, age, tint };
    });
  }

  /** `feet` is where the light rises from. Your own takedowns are gold, and others take the colour of whoever fell. */
  show(feet: THREE.Vector3, wound: THREE.Vector3, yours: boolean, color: number): void {
    const oldest = this.pool.reduce((a, b) => (b.age.value > a.age.value ? b : a));
    oldest.age.value = 0;
    oldest.group.position.copy(feet);
    oldest.blow.position.copy(wound).sub(feet);
    oldest.tint.value.set(yours ? GOLD_LIGHT : color);
  }

  update(dt: number): void {
    for (const { group, age } of this.pool) {
      age.value += dt;
      group.visible = age.value < LIFE;
    }
  }
}

/** The gold of the menus, bright enough to be light. */
export const GOLD_LIGHT = new THREE.Color(GOLD).offsetHSL(-0.012, 0.35, 0.06).getHex();

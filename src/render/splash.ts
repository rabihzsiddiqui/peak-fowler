import * as THREE from 'three';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { light, OPEN } from './bloom';
import { AWAY, faceNear, NOISE, roomOn, scattered } from './eruption';

/*
 * Where a Bolt lands. The light it was made of breaks: a star flashes and is gone, splinters fly back off whatever was
 * struck, and what is left runs out over the surface in forked threads. On a hunter, or in the air, a ring opens instead
 * of the threads. It only shows how strong the shot was. Bolt hurts nobody but the one it hits.
 *
 * Tusk's light doesn't break in one go. It crackles: rays and threads leap from one shape to the next as they spread.
 */

/** How many can be seen at once, and the splinters of each. Quick ones land so often that they have their own, and are over sooner. */
const FULL = { pool: 8, splinters: 26, pace: 1 }, QUICK = { pool: 16, splinters: 11, pace: 1.9 };
/** Seconds until the last of it has faded. */
const LIFE = 0.75;
/** For how much of that Tusk's leaps about, and the seconds between two leaps. */
const WILD = { until: 0.4, every: 0.045 };

const STAR_VERTEX = `
  uniform float radius;
  varying vec2 at;
  void main() {
    at = position.xy * 2.0;
    vec4 seen = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // Up close it stays small enough to see past.
    float size = min(radius * 2.7, -seen.z * 0.9);
    seen.xy += position.xy * size;
    gl_Position = projectionMatrix * seen;
    // Drawn a little nearer, so that the surface doesn't cut it in half.
    vec4 nearer = projectionMatrix * (seen + vec4(0.0, 0.0, min(size * 0.9, -seen.z * 0.45), 0.0));
    gl_Position.z = nearer.z / nearer.w * gl_Position.w;
  }`;
const STAR_FRAGMENT = `
  uniform float age, turn, ringed, slight;
  uniform vec3 deep, pale;
  varying vec2 at;
  ${NOISE}
  ${OPEN}
  void main() {
    float r = length(at), a = atan(at.y, at.x) + turn;
    if (r > 1.0) discard;
    vec2 lean = vec2(cos(a), sin(a));
    // Long thin rays, no two alike, which shoot out and are gone first.
    float grown = open(age * 4.5), gone = 1.0 - smoothstep(0.1, 0.42, age);
    float reach = (0.3 + 0.7 * cloud(lean * 3.1 + turn * 5.0)) * grown;
    float ray = pow(abs(sin(a * 4.0 + 2.0 * cloud(lean * 1.7 + turn))), 16.0) * smoothstep(reach, reach * 0.15, r);
    float heart = exp(-r * r * mix(22.0, 70.0, age)) * 1.7, haze = exp(-r * r * 8.0) * 0.6;
    // A ring that opens, tears and is gone before it stands still.
    float front = 0.8 * open(age * 1.5), width = mix(12.0, 34.0, age), rough = cloud(lean * 5.0 + age * 3.0) * 0.6 + cloud(lean * 13.0 - age * 2.0) * 0.4;
    float ring = exp(-pow((r - front) * width, 2.0)) * ringed * smoothstep(age * 1.5 - 0.5, age * 1.5 - 0.1, rough) * (0.4 + rough) * pow(1.0 - age, 1.7);
    float wake = step(r, front) * exp((r - front) * 6.0) * rough * rough * ringed * pow(1.0 - age, 2.5);
    vec3 color = (deep * (haze + ray * 0.9) + pale * ray * 0.8 + vec3(1.0) * heart * (1.0 - 0.45 * slight)) * gone + (mix(deep, pale, 0.6) * ring * 1.4 + deep * wake) * (1.0 - 0.5 * slight);
    gl_FragColor = vec4(color * smoothstep(1.0, 0.85, r), 1.0);
    #include <colorspace_fragment>
  }`;

const SPLINTER_VERTEX = `
  uniform float age, radius;
  uniform vec3 normal2;
  attribute vec3 way, luck;
  varying vec2 at;
  varying float vLeft;
  ${AWAY}
  vec3 path(float t) { return away(way) * radius * mix(0.7, 1.75, luck.x) * (1.0 - exp(-t * 6.0)) - vec3(0.0, 1.1 * t * t, 0.0); }
  void main() {
    at = position.xy * vec2(2.0, 1.0);
    float t = age * ${LIFE.toFixed(2)}, life = mix(0.26, 0.7, luck.y);
    vLeft = clamp(1.0 - t / life, 0.0, 1.0);
    vec4 seen = modelViewMatrix * vec4(path(t), 1.0);
    vec3 before = (modelViewMatrix * vec4(path(max(0.0, t - 0.05)), 1.0)).xyz;
    vec3 along = seen.xyz - before, across = normalize(cross(along, seen.xyz) + 1e-5);
    // They slow down into short slivers that hang for a moment.
    along += normalize(along + 1e-5) * 0.05 * radius;
    seen.xyz += across * position.x * mix(0.03, 0.075, luck.z) * radius * sqrt(vLeft) - along * (0.5 - position.y);
    gl_Position = projectionMatrix * seen;
  }`;
const SPLINTER_FRAGMENT = `
  uniform vec3 deep, pale;
  varying vec2 at;
  varying float vLeft;
  void main() {
    // Pointed at both ends, like a splinter of crystal.
    float side = 1.0 - abs(at.x) / max(0.05, 1.0 - abs(at.y * 2.0));
    if (side < 0.0) discard;
    gl_FragColor = vec4((mix(deep, pale, side) * 1.1 + vec3(1.0) * pow(side, 3.0) * 0.6) * smoothstep(0.0, 0.35, vLeft), 1.0);
    #include <colorspace_fragment>
  }`;

const THREAD_VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const THREAD_FRAGMENT = `
  uniform float age, turn, slight;
  uniform vec3 deep, pale;
  varying vec2 at;
  ${NOISE}
  ${OPEN}
  void main() {
    float r = length(at);
    if (r > 1.0) discard;
    // A small one has fewer and simpler threads, or they would crowd into a disc.
    vec2 p = at * (2.6 - 1.2 * slight) + turn * 7.0;
    // The lines where two layers of noise cross their middle wander and fork like lightning.
    vec2 bent = p + (vec2(cloud(p * 1.9), cloud(p * 1.9 + 31.0)) - 0.5) * 1.1;
    float a = atan(at.y, at.x) + turn, spoke = abs(sin(a * (3.5 - slight) + (cloud(bent * 1.4) - 0.5) * 5.0 * r));
    float fork = abs(cloud(bent * 2.3 + 11.0) - 0.5) * 2.0;
    float thread = exp(-spoke * r * 26.0) + exp(-fork * 20.0) * 0.55 * (1.0 - 0.5 * slight) * smoothstep(0.1, 0.4, r);
    float front = open(age * 2.2), lit = smoothstep(front, front - 0.12, r), edge = exp(-pow((r - front) * 9.0, 2.0));
    // It goes out from the middle, so that the ends of the threads are the last to fade.
    float left = 1.0 - smoothstep(r * 0.35 + 0.15, r * 0.35 + 0.65, age);
    float pool = exp(-r * r * 7.0) * pow(1.0 - age, 3.0);
    vec3 color = (mix(deep, pale, thread) * thread * 1.5 + pale * thread * edge * 1.2) * lit * left + deep * (pool * 1.3 + edge * 0.22 * (1.0 - age)) * (1.0 - 0.7 * slight);
    gl_FragColor = vec4(color * smoothstep(1.0, 0.72 - 0.4 * slight, r), 1.0);
    #include <colorspace_fragment>
  }`;

interface One {
  group: THREE.Group;
  threads: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  age: number;
  /** Seconds until it leaps into another shape. */
  leaps: number;
}

/** Whether a shot had no charge, whether its light runs out over what it struck, and whether it is Tusk's. */
interface Landing {
  quick?: boolean;
  spills?: boolean;
  wild?: boolean;
}

/** Draws every Bolt that has just landed. */
export class Splashes {
  readonly group = new THREE.Group();
  private full: One[];
  private quick: One[];

  constructor(private solids: Solid[]) {
    this.full = this.make(FULL);
    this.quick = this.make(QUICK, 1);
  }

  private make({ pool, splinters: count }: typeof FULL, slight = 0): One[] {
    const star = new THREE.PlaneGeometry(1, 1), flat = new THREE.PlaneGeometry(2, 2), splinters = scattered(count);
    return Array.from({ length: pool }, () => {
      const uniforms = {
        age: { value: 0 }, radius: { value: 1 }, turn: { value: 0 }, ringed: { value: 0 }, slight: { value: slight }, normal2: { value: new THREE.Vector3(0, 1, 0) },
        deep: { value: new THREE.Color() }, pale: { value: new THREE.Color() },
      };
      const group = new THREE.Group();
      const place = (geometry: THREE.BufferGeometry, vertex: string, fragment: string) => {
        const mesh = new THREE.Mesh(geometry, light(uniforms, vertex, fragment, THREE.DoubleSide));
        // Quick ones stay close enough to their middle to be left out when that is out of view.
        mesh.frustumCulled = slight > 0;
        group.add(mesh);
        return mesh;
      };
      const threads = place(flat, THREAD_VERTEX, THREAD_FRAGMENT);
      place(splinters, SPLINTER_VERTEX, SPLINTER_FRAGMENT);
      place(star, STAR_VERTEX, STAR_FRAGMENT);
      group.visible = false;
      this.group.add(group);
      return { group, threads, uniforms, age: Infinity, leaps: Infinity };
    });
  }

  /**
   * `from` is where the shot came from, `body` whether it struck someone, and `size` how far the light flies in metres.
   * With `spills` off nothing is left of the light but its flash and its splinters.
   */
  burst(pos: Vec3, from: Vec3, size: number, color: THREE.ColorRepresentation, body: boolean, { quick = false, spills = true, wild = false }: Landing = {}): void {
    const one = (quick ? this.quick : this.full).reduce((a, b) => (b.age > a.age ? b : a)), { group, threads, uniforms } = one;
    const { radius, turn, ringed, normal2, deep, pale } = uniforms;
    group.position.copy(pos);
    // Rapid ones on the same spot make way for each other, or they would pile up into a glare.
    if (quick) for (const other of this.quick) if (other.group.position.distanceTo(group.position) < size) other.age = Math.max(other.age, LIFE * 0.42);
    one.age = 0;
    one.leaps = wild ? WILD.every : Infinity;
    radius!.value = size;
    turn!.value = Math.random() * Math.PI * 2;
    (deep!.value as THREE.Color).set(color);
    (pale!.value as THREE.Color).set(color).lerp(WHITE, 0.6);
    const face = body ? undefined : faceNear(pos, this.solids), near = face && face.at.distanceTo(group.position) < 0.35 ? face : undefined;
    // Without a surface the splinters fly back the way the shot came.
    const back = normal2!.value as THREE.Vector3;
    if (near) back.copy(near.normal);
    else back.copy(from).sub(group.position).normalize();
    let room = 0;
    if (near && spills) {
      TURN.setFromUnitVectors(AHEAD, near.normal);
      room = roomOn(near, TURN, size * 1.15, this.solids);
      threads.quaternion.copy(TURN);
      threads.position.copy(near.at).addScaledVector(near.normal, 0.03).sub(group.position);
      threads.scale.setScalar(Math.max(0.01, room));
    }
    threads.visible = room > 0;
    ringed!.value = room > 0 || !spills ? 0 : 1;
  }

  update(dt: number): void {
    for (const [all, { pace }] of [[this.full, FULL], [this.quick, QUICK]] as const) for (const one of all) {
      one.age += dt * pace;
      if ((one.leaps -= dt) < 0 && one.age < WILD.until * LIFE) {
        one.leaps = WILD.every;
        one.uniforms.turn!.value = Math.random() * Math.PI * 2;
      }
      one.group.visible = one.age < LIFE;
      one.uniforms.age!.value = Math.min(1, one.age / LIFE);
    }
  }
}

const WHITE = new THREE.Color(0xffffff), AHEAD = new THREE.Vector3(0, 0, 1), TURN = new THREE.Quaternion();

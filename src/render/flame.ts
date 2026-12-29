import * as THREE from 'three';
import { HOT, noise, TONGUES } from './fire';
import type { Shimmer } from './shimmer';
import { LASHES, Wildfire } from './wildfire';

/*
 * The fire in a hand. It burns upwards along a line that the air bends: hot gas leaves the hand and goes its own way, so
 * the flame streams back when you run, trails behind a turn, is pressed down as you jump, stretches as you fall and leaps
 * up as you land. What happens at the hand reaches the tip a moment later, and that is what makes it whip.
 *
 * All of one flame is a single thing to draw: its glow, its tongues and the embers that rise from it. Tusk's burns wild, see
 * wildfire.ts, and has whips of fire as well.
 */

/** Points along the flame, from its foot to its tip. */
const NODES = 10;
const EMBERS = 7;
/** The wild one spits more of them. Its whips have so many steps each. */
const SPAT = 24, STEPS = 16;
/** How far a metre a second bends the flame, against how fast it rises. */
const BEND = 0.14;
/** The furthest it bends, and the least and the most that it still rises, all against how it burns in still air. */
const MOST = 1.35, LEAST = 0.3, TALLEST = 1.65;
/** The air around the hand gets carried along: how much of the way, and how soon it follows. */
const CARRIED = 0.4, FOLLOWS = 6;
/** How soon each point does what the one below it did. */
const WHIP = 62;

const VERTEX = /* glsl */ `
#define NODES ${NODES}
uniform vec3 spine[NODES];
uniform vec2 size;
uniform float clock, nearer;
attribute vec4 part; // what it belongs to, and three things about it
#ifdef WILD
uniform vec3 leaps;
uniform vec4 lashes[LASHES]; // see Wildfire
/** Where a whip of fire is so far along it, from the middle of the flame. It goes out to its side, is carried up, and snakes. */
vec3 whip(float s, vec4 lash, vec3 up) {
  vec3 way = vec3(cos(lash.x), 0.0, sin(lash.x) * 0.7), beside = vec3(-way.z, 0.0, way.x);
  float turn = s * 5.0 - clock * 11.0 + lash.w * 6.2832;
  return (way * s * (1.0 - 0.3 * s) + up * (s * (0.3 + 0.5 * lash.w) + 0.35 * s * s + 0.24 * s * sin(turn)) + (way + beside) * 0.16 * s * cos(turn)) * lash.y * size.y;
}
#endif
varying vec2 at;
flat varying float kind;
varying float fade;
varying vec3 leap;
void main() {
  kind = part.x;
  at = position.xy;
  fade = 1.0;
#ifdef WILD
  leap = leaps;
#else
  leap = vec3(0.9 + 0.1 * sin(clock * 6.1), 0.9 + 0.1 * sin(clock * 7.3 + 2.0), 0.88 + 0.12 * sin(clock * 8.1 + 4.0));
#endif
  vec4 foot = viewMatrix * vec4(modelMatrix[3].xyz, 1.0), seen = foot;
  if (kind < 0.5) {
    seen.xyz += mat3(viewMatrix) * spine[3];
    seen.xy += position.xy * (size.x * 0.75 + size.y * 0.22);
    // Drawn nearer, so that the hand doesn't cut it off.
    seen.xyz *= 1.0 - 0.1 / max(0.2, -seen.z);
  } else if (kind < 1.5) {
    int i = int(part.y + 0.5);
    vec3 along = mat3(viewMatrix) * (spine[min(i + 1, NODES - 1)] - spine[max(i - 1, 0)]);
    seen.xyz += mat3(viewMatrix) * spine[i];
    seen.xyz += normalize(cross(seen.xyz, along) + vec3(1e-5, 0.0, 0.0)) * position.x * size.x * 0.5;
#ifdef WILD
  } else if (kind > 2.5) {
    // A whip shoots out, tears off the fire and burns out where it ends.
    vec4 lash = lashes[int(part.y + 0.5)];
    vec3 up = normalize(spine[NODES - 1]);
    float left = 1.0 - lash.z, head = 1.0 - left * left * left, tail = lash.z * lash.z * 0.92, s = mix(tail, head, at.y);
    mat3 turned = mat3(viewMatrix);
    vec3 along = turned * (whip(s + 0.06, lash, up) - whip(s - 0.06, lash, up));
    seen.xyz += turned * (spine[2] + whip(s, lash, up));
    float wide = sin(3.1416 * pow(at.y, 0.7)) * (1.0 - 0.6 * lash.z) * step(lash.z, 0.999);
    seen.xyz += normalize(cross(seen.xyz, along) + vec3(1e-5, 0.0, 0.0)) * position.x * wide * lash.y * size.y * 0.09;
    // How far across it a point is only comes out even where it gets thinner if its width is passed on as well.
    at.x *= wide;
    leap = vec3(lash.w, lash.z, wide);
    fade = 1.0 - lash.z * lash.z;
  } else {
    // Embers are spat out of the fire. They fly up in arcs, any way at all, and fall.
    float pace = 0.8 + 1.1 * part.z, turns = clock * pace + part.y, age = fract(turns), old = age / pace;
    vec3 luck = fract(sin(vec3(1.0, 2.0, 3.0) * (floor(turns) * 7.13 + part.y * 91.7)) * 4375.85) * 2.0 - 1.0, up = spine[NODES - 1];
    float hard = size.y * (0.5 + 0.5 * luck.z * luck.z);
    vec3 speed = vec3(luck.x * 2.6, 0.0, luck.z * 1.8) * hard + up * (2.4 + 1.5 * luck.y), fall = vec3(0.0, -3.4 * size.y, 0.0);
    mat3 turned = mat3(viewMatrix);
    seen.xyz += turned * (spine[2] + speed * old + fall * old * old);
    fade = smoothstep(0.0, 0.08, age) * (1.0 - age * age * age);
    vec2 way = normalize((turned * (speed + fall * 2.0 * old)).xy + vec2(0.0, 1e-4));
    seen.xy += (vec2(way.y, -way.x) * position.x + way * position.y * 3.2) * (0.0014 + size.x * 0.0065) * (0.5 + part.z) * (1.0 - 0.5 * age);
  }
#else
  } else {
    // Embers go up along the flame and on past its tip.
    float age = fract(clock * (0.55 + 0.3 * part.z) + part.y), high = 1.5 * age * (NODES_F - 1.0), i = min(floor(high), NODES_F - 2.0);
    vec3 low = spine[int(i)], along = mat3(viewMatrix) * (spine[int(i) + 1] - low);
    float wave = sin(clock * 3.1 + part.z * 40.0 + age * 7.0);
    seen.xyz += mat3(viewMatrix) * low + along * (high - i);
    seen.x += (part.w * 0.3 + wave * 0.16) * size.x * (0.6 + age);
    fade = smoothstep(0.0, 0.15, age) * (1.0 - age * age);
    vec2 way = normalize(along.xy + vec2(0.0, 1e-4));
    seen.xy += (vec2(way.y, -way.x) * position.x + way * position.y * 2.6) * (0.001 + size.x * 0.004) * (0.6 + part.z) * (1.0 - 0.5 * age);
  }
#endif
  if (kind > 0.5) seen.xyz *= 1.0 - nearer / max(0.5, -seen.z);
  gl_Position = projectionMatrix * seen;
}`.replaceAll('NODES_F', `${NODES}.0`);

/** How strongly a whip burns here, from 0 to 1, with threads that run along it. It tears more towards its end, and as it burns out. */
const LASH = /* glsl */ `
float lash() {
  float across = at.x / max(0.001, leap.z);
  vec3 grain = textureLod(stir, vec2(across * 0.16 + leap.x * 3.7, at.y * 0.5 - clock * 0.7), 0.0).rgb;
  float inside = 1.0 - abs(across + (grain.g - 0.5) * 0.7) - grain.b * (0.15 + 0.4 * at.y + 0.6 * leap.y), thread = 1.0 - abs(2.0 * grain.r - 1.0);
  return max(0.0, inside) * (0.45 + 0.55 * thread * thread);
}`;

const FRAGMENT = /* glsl */ `
uniform float clock, heat, torn, lit;
varying vec2 at;
flat varying float kind;
varying float fade;
varying vec3 leap;
${HOT}
${TONGUES}
#ifdef WILD
${LASH}
#endif
void main() {
  if (kind < 0.5) {
    // It takes a little of the blue away from what is behind it, or stone at night would look pink.
    float near = max(0.0, 1.0 - dot(at, at)), much = near * near * lit;
    gl_FragColor = vec4(vec3(0.36, 0.12, 0.022) * much, 0.2 * much);
    return;
  }
  if (kind == 2.0) {
    gl_FragColor = vec4(hot(0.38 + 0.4 * fade) * max(0.0, 1.0 - dot(at, at)) * fade * 1.4, 1.0);
    #include <colorspace_fragment>
    gl_FragColor.a = 0.0;
    return;
  }
#ifdef WILD
  if (kind > 2.5) {
    float inside = lash(), whole = smoothstep(0.0, 0.08, inside) * lit;
    gl_FragColor = vec4(hot(inside * 1.1 + 0.4 - leap.y * 0.3), 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * whole, whole);
    return;
  }
#endif
  float back, front;
  tongues(at, clock, leap, torn, 1.0, back, front);
  float behind = smoothstep(0.0, 0.09, back), before = smoothstep(0.0, 0.1, front);
  vec3 color = mix(hot(back * 0.75 + 0.14 + heat * 0.08 - at.y * at.y * 0.28), hot(front * 0.62 + 0.46 + heat * 0.16 - at.y * 0.55), before);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  // It covers what is behind it, or every joint in the stone would show through.
  float cover = max(behind, before) * (0.96 - 0.2 * at.y) * lit;
  gl_FragColor = vec4(gl_FragColor.rgb * cover, cover);
}`;

/**
 * The same fire right before your eyes, where it needs depth. Each tongue is a thin sheet of light that you can see through,
 * with threads that run up inside it, so it gets brighter where more of them lie behind each other. It has no colours of its own:
 * they come from how strongly it burns, as on film.
 */
const CLOSE = /* glsl */ `
uniform float clock, heat, torn, lit;
uniform vec2 size;
varying vec2 at;
flat varying float kind;
varying float fade;
varying vec3 leap;
${TONGUES}
/** What a fire this strong leaves on film: red where it is faint, then orange, yellow and almost white. */
vec3 film(float much) { return 1.0 - exp(-vec3(2.5 * much, 0.5 * much * sqrt(much), 0.05 * much * much)); }
/** How strongly one of the tongues burns here. 'rough' is how much is torn off its edge. */
float sheet(vec2 p, float mid, float wide, float tall, float t, float own, float rough) {
  if (p.y < 0.0 || p.y > tall) return 0.0;
  vec2 way = course(p.y, mid, wide, tall, t, own);
  float up = p.y / tall, across = (p.x - way.x) / max(0.004, way.y), loose = 0.1 + 0.5 * up;
  // How far inside it this is. The seams in the noise only ever take some away.
  float inside = 1.0 - abs(across) - max(0.0, 0.05 - way.y) * 28.0 - rough * (0.3 + 0.6 * up) + 0.45 * loose;
  if (inside <= 0.0) return 0.0;
  // The threads draw together towards its tip. A larger fire has more of them.
  float many = sqrt(size.y * 8.0);
  vec3 grain = textureLod(stir, vec2(across * (0.1 + 0.16 * way.y / wide) * many + own * 3.7, p.y * 0.34 * many - t * 0.95), 0.0).rgb;
  inside -= grain.b * loose;
  if (inside <= 0.0) return 0.0;
  float thread = 1.0 - abs(2.0 * grain.r - 1.0), hair = 1.0 - abs(2.0 * grain.g - 1.0);
  // It thins out towards its edge, squared, as a screen shows faint light so bright that it would still end in a hard line.
  float thick = smoothstep(0.0, 0.8, inside);
  return thick * thick * (0.7 + 0.5 * inside) * (0.08 + 0.7 * grain.r * grain.r + 1.4 * thread * thread * thread + 0.9 * hair * hair * hair) * (1.1 - 0.7 * up * up);
}
#ifdef WILD
${LASH}
#endif
void main() {
  float far = dot(at, at);
  if (kind < 0.5) {
    // Its glow takes some of the blue away from what is behind it, or stone at night would look pink.
    float near = max(0.0, 1.0 - far), much = near * near * lit;
    gl_FragColor = vec4(vec3(0.34, 0.125, 0.02) * much, 0.45 * much);
    return;
  }
  if (kind == 2.0) {
    gl_FragColor = vec4(film((exp(-far * 16.0) * 5.0 + exp(-far * 4.0) * max(0.0, 1.0 - far) * 0.35) * fade), 1.0);
    #include <colorspace_fragment>
    gl_FragColor.a = 0.0;
    return;
  }
#ifdef WILD
  if (kind > 2.5) {
    float inside = lash(), burns = inside * inside * 7.0 * fade * (1.2 - 0.6 * at.y);
    gl_FragColor = vec4(film(burns), 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb, 0.95 - 0.95 * exp(-burns * 4.5)) * lit;
    return;
  }
#endif
  // The five tongues of fire.ts, each on its own.
  float t = clock;
  vec2 p = vec2(at.x, at.y * 1.04 - 0.02);
  vec3 slow = texture2D(stir, vec2(p.x * 0.12 + 0.2, p.y * 0.3 - t * 0.5)).rgb;
  vec3 lick = texture2D(stir, vec2(p.x * 0.3 + slow.g * 0.2, p.y * 0.36 - t * 0.95)).rgb;
#ifdef WILD
  // They get in each other's way.
  p.x += ((slow.r - 0.5) * 1.5 + (lick.r - 0.5) * 0.7) * p.y;
#else
  p.x += (slow.r - 0.5) * 0.7 * p.y;
#endif
  float rough = max(-0.12, lick.b * 0.75 + lick.g * 0.4 - 0.4) * (1.0 + torn);
  float back = sheet(p, -0.2, 0.56, leap.y, t * 0.9, 0.35, rough) + sheet(p, 0.26, 0.5, 0.84 * leap.z, t * 0.95, 0.8, rough);
  float front = sheet(p, 0.04, 0.48, 0.74 * leap.x, t, 0.0, rough) + sheet(p, -0.32, 0.32, 0.5 * leap.z, t * 1.1, 0.55, rough) + sheet(p, 0.36, 0.3, 0.46 * leap.y, t * 1.15, 0.2, rough);
  // It is hottest low down in the middle, and its foot melts into the palm.
  float heart = exp(-p.x * p.x * 5.0 - (p.y - 0.16) * (p.y - 0.16) * 9.0);
  float much = back * (0.3 + 0.5 * heart) * (1.0 - 0.5 * min(1.0, front)) + front * (0.4 + 0.9 * heart);
  much *= smoothstep(0.0, 0.16, p.y) * (0.95 + 0.35 * heat);
  gl_FragColor = vec4(film(much), 1.0);
  #include <colorspace_fragment>
  // It covers more of what is behind it the stronger it burns.
  gl_FragColor = vec4(gl_FragColor.rgb, 0.95 - 0.95 * exp(-much * 4.5)) * lit;
}`;

/** The shapes that all flames share, the even ones and the wild ones. */
const shapes: THREE.BufferGeometry[] = [];
function flameShape(wild: boolean): THREE.BufferGeometry {
  if (shapes[+wild]) return shapes[+wild]!;
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const square = (kind: number, a = 0, b = 0, c = 0) => {
    const from = position.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) position.push(x!, y!, 0), part.push(kind, a, b, c);
    index.push(from, from + 1, from + 2, from, from + 2, from + 3);
  };
  /** A band of fire with so many points along it. */
  const band = (kind: number, points: number, about: (i: number) => number) => {
    const first = position.length / 3;
    for (let i = 0; i < points; i++) {
      for (const side of [-1, 1]) position.push(side, i / (points - 1), 0), part.push(kind, about(i), 0, 0);
      const at = first + i * 2;
      if (i) index.push(at - 2, at - 1, at + 1, at - 2, at + 1, at);
    }
  };
  square(0);
  if (wild) for (let i = 0; i < LASHES; i++) band(3, STEPS, () => i);
  band(1, NODES, (i) => i);
  for (let i = 0; i < (wild ? SPAT : EMBERS); i++) square(2, (i * 0.618) % 1, (i * 0.383 + 0.2) % 1, ((i * 0.755) % 1) * 2 - 1);
  const shape = (shapes[+wild] = new THREE.BufferGeometry());
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  shape.setIndex(index);
  return shape;
}

const UP = new THREE.Vector3(0, 1, 0), NONE = new THREE.Vector3();
const HERE = new THREE.Vector3(), FLOW = new THREE.Vector3(), GUST = new THREE.Vector3();

/** A living flame that stands on its own position. */
export class Flame {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private spine = Array.from({ length: NODES }, () => new THREE.Vector3());
  /** Which way the gas goes at each point, and how fast, against how it rises in still air. */
  private flows = Array.from({ length: NODES }, () => UP.clone());
  private last?: THREE.Vector3;
  /** How fast the air around the hand has been carried along. */
  private air = new THREE.Vector3();
  private clock = Math.random() * 50;
  private torn = 0;
  readonly wild?: Wildfire;
  /** How hard the magic in a wild one lashes out right now, from 0 to 1. */
  flare = 0;

  /** `close` is for one that you hold yourself, and see from close by. `wild` is for Tusk's. */
  constructor(close = false, wild = false) {
    if (wild) this.wild = new Wildfire();
    const material = new THREE.ShaderMaterial({
      uniforms: {
        stir: { value: noise() }, spine: { value: this.spine }, size: { value: new THREE.Vector2() },
        clock: { value: 0 }, heat: { value: 0 }, torn: { value: 0 }, lit: { value: 1 },
        // How many metres it is drawn nearer to the eye than it is, so that nothing beside it cuts into it.
        nearer: { value: 0 },
        ...(this.wild && { leaps: { value: this.wild.leaps }, lashes: { value: this.wild.lashes } }),
      },
      defines: this.wild ? { WILD: '', LASHES } : {},
      vertexShader: VERTEX, fragmentShader: close ? CLOSE : FRAGMENT, premultipliedAlpha: true, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(flameShape(wild), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * Sizes are in metres. `heat` runs from 0 to 1 and brings out the yellow and the white. `moves` is how fast the place it is
   * drawn in moves by itself, as your view does, and `up` is which way is up there. `swings` is how much its movements
   * within that place count.
   */
  update(dt: number, width: number, height: number, heat: number, moves: THREE.Vector3 = NONE, up: THREE.Vector3 = UP, swings = 1): void {
    const { uniforms } = this.mesh.material, { flows, spine, wild } = this;
    this.mesh.visible = height > 0.001;
    if (!this.mesh.visible) {
      this.last = undefined;
      return;
    }
    this.mesh.getWorldPosition(HERE);
    if (dt > 0) {
      const speed = GUST.copy(moves);
      if (this.last) speed.addScaledVector(HERE, swings / dt).addScaledVector(this.last, -swings / dt);
      this.air.lerp(FLOW.copy(speed).multiplyScalar(CARRIED), 1 - Math.exp(-dt * FOLLOWS));
      // The gas keeps going with the air, while the hand moves away from under it.
      speed.sub(this.air).multiplyScalar(-BEND);
      const hard = speed.length();
      speed.multiplyScalar(MOST / (MOST + hard));
      this.torn += (Math.min(1, hard) - this.torn) * (1 - Math.exp(-dt * 12));
      const rise = 1 + speed.dot(up);
      FLOW.copy(up).multiplyScalar(THREE.MathUtils.clamp(rise, LEAST, TALLEST) - rise).add(up).add(speed);
      if (wild) {
        wild.update(this.flare, Math.max(0, heat), dt);
        FLOW.add(wild.gust);
      }
      const steps = Math.max(1, Math.ceil(dt * 120)), soon = 1 - Math.exp((-dt / steps) * WHIP);
      for (let step = 0; step < steps; step++) flows.forEach((flow, i) => flow.lerp(i ? flows[i - 1]! : FLOW, soon));
      this.clock += dt * (1 + this.torn * 0.7 + (wild ? 0.25 + this.flare * 0.8 : 0));
    }
    (this.last ??= new THREE.Vector3()).copy(HERE);
    // The foot hangs a little below the place that the flame stands on.
    spine[0]!.copy(wild ? up : flows[0]!).multiplyScalar(-0.16 * height);
    if (wild) height *= wild.surge;
    const long = height / (NODES - 1);
    for (let i = 1; i < NODES; i++) spine[i]!.copy(spine[i - 1]!).addScaledVector(flows[i]!, long);
    uniforms.clock!.value = this.clock;
    uniforms.heat!.value = heat;
    uniforms.torn!.value = this.torn + (wild ? 0.4 + this.flare * 0.8 : 0);
    (uniforms.size!.value as THREE.Vector2).set(width, height);
  }

  /** Where most of its light comes from, in the world. */
  middle(out: THREE.Vector3): THREE.Vector3 {
    return this.mesh.getWorldPosition(out).add(this.spine[3]!);
  }

  /** Has the hot air around it, and well past its tip, bend what is behind it. `over` is for a flame drawn over the arena. */
  waver(shimmer: Shimmer, camera: THREE.PerspectiveCamera, over = false): void {
    if (!this.mesh.visible) return;
    const { x, y } = this.mesh.material.uniforms.size!.value as THREE.Vector2;
    const foot = this.mesh.getWorldPosition(HERE), wide = x * 0.62 + y * 0.12;
    // A little of it while the fire is small, and more as it is fed.
    const strong = 0.08 + 0.05 * (this.mesh.material.uniforms.heat!.value as number);
    shimmer.add(camera, FLOW.copy(foot).add(this.spine[2]!), GUST.copy(foot).addScaledVector(this.spine[NODES - 1]!, 1.55), wide, wide * strong, { over });
  }
}

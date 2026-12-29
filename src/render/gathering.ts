import * as THREE from 'three';
import { CROOKED } from './crackle';
import { OVERCHARGED, SPELL_COLOURS } from './palette';

/*
 * The light that a hunter gathers for a charged Bolt, seen from outside. Threads of it stream in from all around and wind
 * themselves up into a ball between the hands, and that ball lights up whoever holds it. What Tusk tears out of the ground
 * doesn't stream. It leaps along crooked ways, and his ball crackles from one shape to the next.
 *
 * The graphics card moves the threads by itself, so they cost one draw call and next to no time on the processor.
 */

const THREADS = 30, STEPS = 12;
/** Metres from the ball to where the threads begin. */
const REACH = 1.15;
/** How large the ball is with its glow, with a little light, with all of it, and once it is gold. */
const BALL = { least: 0.08, most: 0.26, gold: 0.34 };
const BLUE = new THREE.Color(SPELL_COLOURS.bolt), GOLD = new THREE.Color(OVERCHARGED);

const LIGHT = /* glsl */ `
  gl_FragColor = vec4(shine, 1.0);
  #include <colorspace_fragment>`;

const glowing = (uniforms: Record<string, THREE.IUniform>, vertexShader: string, fragmentShader: string) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });

/** Where the light comes from: out of the air all around, or up out of the ground. */
export type Source = 'air' | 'ground';

export class Gathering {
  readonly group = new THREE.Group();
  readonly color = { value: new THREE.Color() };
  /** How bright it shines on whoever gathers it. */
  light = 0;
  private clock = { value: 0 };
  /** Where the ball is, in the space of whoever holds it, and how large it is. */
  private middle = { value: new THREE.Vector4() };
  private flow = { value: 0 };
  private drag = { value: new THREE.Vector3() };
  /** It swells for a moment as it gets full, and again as it turns to gold. */
  private pulse = 0;
  private stage = 0;

  constructor(source: Source) {
    this.group.add(this.threads(source), this.ball(source));
    for (const mesh of this.group.children) mesh.frustumCulled = false;
    this.group.visible = false;
  }

  /** Thin ribbons. Each knows how far along it a point is and on which edge, and has its own way in. */
  private threads(source: Source): THREE.Mesh {
    const along: number[] = [], seeds: number[] = [], index: number[] = [];
    let state = 7;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < THREADS; i++) {
      // Evenly all around, at different heights and times.
      const seed = [(i + random() * 0.7) * 2.399963, random(), (i * 0.618034) % 1, random()];
      for (let s = 0; s <= STEPS; s++) {
        for (const edge of [-1, 1]) along.push(s / STEPS, edge, 0), seeds.push(...seed);
        const at = (i * (STEPS + 1) + s) * 2;
        if (s < STEPS) index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(along, 3));
    geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 4));
    geometry.setIndex(index);
    return new THREE.Mesh(geometry, glowing({ color: this.color, clock: this.clock, middle: this.middle, flow: this.flow, drag: this.drag }, `
      attribute vec4 seed;
      uniform float clock, flow;
      uniform vec4 middle;
      uniform vec3 drag;
      varying float bright, edge;
      ${CROOKED}
      // From 0, where a thread begins, to 1, inside the ball. It sets off slowly and is drawn in faster and faster.
      vec3 way(float u) {
        float near = u * u * (1.6 - 0.6 * u), far = ${REACH.toFixed(2)} * (0.65 + 0.5 * fract(seed.w * 7.3)) * (1.0 - near);
        float turn = seed.x + near * (2.2 + seed.w * 1.6);
        ${source === 'ground'
          ? 'float rise = mix(0.02 - middle.y, 0.0, 1.0 - pow(1.0 - near, 1.6)) + sin(u * 3.14159) * 0.12 * (seed.y - 0.5);'
          : 'float rise = max(0.03 - middle.y, (seed.y * 2.1 - 1.15) * 0.95) * (1.0 - near);'}
        vec3 place = middle.xyz + vec3(cos(turn) * far, rise, sin(turn) * far) + drag * (1.0 - near) * 0.09;
        ${source === 'ground' ? /* glsl */ `// Each of Tusk's leaps onto another crooked way a few times a second.
        float then = (floor(clock * 8.0 + seed.z * 9.0) + seed.x) * 7.0;
        place += vec3(crooked(u * 9.0, then), crooked(u * 9.0, then + 57.0), crooked(u * 9.0, then + 113.0)) * 0.42 * (1.0 - near) * smoothstep(0.0, 0.2, u);` : ''}
        return place;
      }
      void main() {
        float tail = 0.3, head = fract(seed.z + clock * (0.75 + 0.5 * seed.w)) * (1.0 + tail), u = clamp(head - tail * (1.0 - position.x), 0.0, 1.0);
        vec4 seen = modelViewMatrix * vec4(way(u), 1.0), next = modelViewMatrix * vec4(way(u + 0.01), 1.0);
        vec3 aside = normalize(cross(next.xyz - seen.xyz, seen.xyz) + vec3(0.0, 1e-6, 0.0));
        // Pointed at both ends. Far away they stay as wide as a pixel or so, and get fainter instead.
        float wide = 0.011 * sin(position.x * 3.14159) * (0.6 + 0.6 * u), least = -seen.z * 0.0011;
        bright = flow * smoothstep(0.0, 0.35, u) * (0.25 + 0.75 * position.x) * min(1.0, wide / least + 0.15) * (0.7 + 0.6 * seed.y);
        edge = position.y;
        seen.xyz += aside * position.y * max(wide, least);
        gl_Position = projectionMatrix * seen;
      }`, `
      uniform vec3 color;
      varying float bright, edge;
      void main() {
        float middle = 1.0 - edge * edge;
        vec3 shine = (color + vec3(0.5) * middle * middle) * middle * bright;
        ${LIGHT}
      }`));
  }

  private ball(source: Source): THREE.Mesh {
    return new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowing({ color: this.color, clock: this.clock, middle: this.middle }, `
      uniform vec4 middle;
      varying vec2 at;
      void main() {
        at = position.xy;
        gl_Position = projectionMatrix * (modelViewMatrix * vec4(middle.xyz, 1.0) + vec4(position.xy * middle.w, 0.0, 0.0));
      }`, `
      uniform vec3 color;
      uniform float clock;
      varying vec2 at;
      float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cloud(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
      }
      // Bright lines that wind around the middle, and faster there than at the edge.
      float strands(float far, float speed, float size) {
        float turn = ${source === 'ground' ? 'floor(clock * 12.0) * 1.9 * speed' : 'clock * speed + 3.4 * (1.0 - far)'};
        vec2 p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * at;
        return pow(1.0 - abs(2.0 * cloud(p * size + speed * 7.0) - 1.0), 7.0);
      }
      void main() {
        float far = length(at);
        if (far > 1.0) discard;
        float inside = smoothstep(0.52, 0.42, far);
        float lines = strands(far, 5.2, 5.0) + strands(far, -3.7, 7.5) * 0.7;
        float skin = exp(-pow((far - 0.47) / 0.06, 2.0));
        vec3 shine = color * (lines * inside * 1.1 + skin * (0.35 + 0.5 * cloud(at * 5.0 + clock * 2.0)) + 0.5 * exp(-far * far * 7.0) * smoothstep(1.0, 0.6, far))
          + vec3(1.0) * (exp(-far * far * 60.0) * 1.3 + lines * inside * 0.22);
        ${LIGHT}
      }`));
  }

  /**
   * `charge` and `over` are how much light there is, `held` how far it is in their hands instead of on its way out of them, and
   * `from` the thing that marks its place.
   */
  update({ charge, over, held, from, drift, dt }: { charge: number; over: number; held: number; from: THREE.Object3D; drift: THREE.Vector3; dt: number }): void {
    const strength = THREE.MathUtils.smoothstep(charge, 0.08, 0.45) * held;
    this.group.visible = strength > 0.001;
    const stage = charge < 1 ? 0 : over < 1 ? 1 : 2;
    if (stage > this.stage) this.pulse = 1;
    this.stage = stage;
    this.pulse *= Math.exp(-dt * 7);
    this.light = 0;
    if (!this.group.visible) return;
    const { pulse } = this, gold = THREE.MathUtils.smoothstep(over, 0.75, 1);
    // The more there is, the faster it comes. Once it is all there, only a little keeps coming.
    this.clock.value = (this.clock.value + dt * (0.7 + charge * 0.7 + over * 0.5)) % 1000;
    this.color.value.copy(BLUE).lerp(GOLD, gold);
    this.flow.value = strength * (0.55 + 0.45 * charge) * (1 + pulse);
    this.drag.value.copy(drift).negate();
    const across = THREE.MathUtils.lerp(THREE.MathUtils.lerp(BALL.least, BALL.most, charge), BALL.gold, gold);
    const { x, y, z } = this.group.worldToLocal(from.getWorldPosition(PLACE));
    this.middle.value.set(x, y, z, across * strength * (1 + pulse * 0.45 + Math.sin(this.clock.value * 23) * 0.03 * charge));
    this.light = strength * (0.25 + 0.75 * charge + 0.4 * gold + pulse * 0.8);
  }
}

const PLACE = new THREE.Vector3();

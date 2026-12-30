import * as THREE from 'three';
import { HOT, noise, SHEETS, TONGUES } from './fire';
import type { Shimmer } from './shimmer';

/*
 * Ember in the air: a ball of molten light in a crown of flames, with a tail of the same fire that hangs along the way it
 * really came, so it bends with the arc of the throw. Embers drift where it passed, and stay for a moment after it bursts.
 *
 * The graphics card works out all of it from where each one is and how fast it goes. However many are in the air, they are
 * one thing to draw, and with none in the air there is nothing to draw.
 *
 * Tusk's are wild. They fly as straight as any other, but they are made of the ragged fire that he holds in his hand: it flares up
 * here and there, tears into scraps that stay behind, and spits falling embers.
 */

/** The most at once. Four hunters who throw as fast as they can stay well below it. */
const MOST = 24;
/** Points along the tail, and embers for each ball. */
const NODES = 14, EMBERS = 14;
/** Those that only a wild one has besides. */
const SPAT = 12;
/** Seconds that an ember glows, and that the tail takes to burn out after the ball has burst. */
const GLOWS = 0.6, BURNS_OUT = 0.16;
/** Seconds that the air it came through stays hot. */
const HOT_AIR = 0.13;

const VERTEX = /* glsl */ `
attribute vec4 part;                       // what it belongs to, and three things about it
attribute vec4 here, speed, start, aside;  // see Fireballs.show
attribute vec3 own;                        // a number of its own, its heat, and 1 if it is wild
uniform float clock, fall, joins;
varying vec2 at, back;
flat varying float kind;
flat varying float wild;
varying float fade, heat, beat;
/** Where it was so many seconds ago. It leaves the hand and drifts onto its true path. */
vec3 path(float ago) {
  vec3 place = here.xyz - speed.xyz * ago - vec3(0.0, 0.5 * fall * ago * ago, 0.0);
  place += aside.xyz * (1.0 - min(1.0, distance(place, start.xyz) / joins));
  return place;
}
void main() {
  wild = own.z;
  kind = part.x;
  at = position.xy;
  heat = own.y;
  fade = 1.0;
  beat = clock * (3.0 + 1.8 * wild) + own.x * 50.0;
  float age = here.w, gone = max(0.0, start.w), wide = speed.w, fast = max(0.01, length(speed.xyz));
  vec4 seen = viewMatrix * vec4(path(0.0), 1.0);
  vec3 behind = mat3(viewMatrix) * speed.xyz / -fast, gaze = normalize(seen.xyz);
  back = (behind - gaze * dot(behind, gaze)).xy;
  float nearer = 0.0;
  if (kind < 0.5) {
    seen.xy += position.xy * wide * 4.4;
    fade = max(0.0, 1.0 - gone * 9.0);
    nearer = wide * 2.0;
  } else if (kind < 1.5) {
    // The tail. It can't be longer than the way that the ball has come.
    float trail = min(wide * (13.0 + heat * 3.0 + 5.0 * wild), fast * age * 0.9 + wide) + wide, shown = gone / ${BURNS_OUT.toFixed(2)};
    at.y = mix(min(1.0, shown), 1.0, part.y);
    vec3 spot = path((at.y * trail - wide * 1.1) / fast), next = path((at.y * trail - wide * 1.1) / fast + 0.004);
    float lift = at.y * at.y * trail;
    spot.y += lift * 0.07;
    next.y += lift * 0.07;
    seen = viewMatrix * vec4(spot, 1.0);
    vec3 along = mat3(viewMatrix) * (next - spot);
    vec3 across = cross(normalize(seen.xyz), normalize(along));
    seen.xyz += normalize(across + vec3(1e-5, 0.0, 0.0)) * position.x * wide * (2.1 + 0.7 * wild);
    // Seen from behind or ahead, a flat tail would look like wings. The flames around the ball take over there.
    fade = smoothstep(0.18, 0.5, length(across)) * smoothstep(0.4, 1.8, -seen.z);
    nearer = wide;
  } else if (kind < 2.5) {
    // An ember falls out of the fire somewhere along the way, and floats there until it has gone out.
    // Most of them are soon gone, so there are more of them near the ball.
    float life = ${GLOWS.toFixed(1)} * mix(0.2, 1.0, part.z * part.z), turns = clock / life + part.y + own.x, cycle = floor(turns), old = fract(turns) * life, ago = old - gone;
    vec3 luck = fract(sin(vec3(1.0, 2.0, 3.0) * (cycle * 7.13 + part.y * 91.7 + own.x * 17.0)) * 4375.85) * 2.0 - 1.0;
    seen = viewMatrix * vec4(path(max(0.0, ago)) + luck * (wide * 0.7 + old * 0.9) + vec3(0.0, (0.5 - old) * old * 1.2, 0.0), 1.0);
    // Those of a wild one are flung out to all sides, and fall.
    seen.xyz += mat3(viewMatrix) * (luck * vec3(1.6, 0.8, 1.6) * old * (1.0 - old) - vec3(0.0, 3.0 * old * old, 0.0)) * wild;
    fade = (1.0 - old / life) * step(0.0, ago) * step(ago, age) * max(wild, 1.0 - part.w);
    float size = (0.007 + 0.012 * luck.x * luck.x + wide * 0.025) * sqrt(fade) * (1.0 + 0.15 * wild);
    // Far away an ember stays about a pixel wide, and gets fainter instead.
    float least = -seen.z * 0.0012;
    fade *= min(1.0, size / least);
    seen.xy += position.xy * max(size, least) * step(0.001, fade);
  } else {
    at *= 1.0 + 0.4 * wild;
    seen.xy += at * wide * 3.0 * step(gone, 0.0);
    nearer = wide;
  }
  // Up close it thins out, so that it never fills the view.
  fade *= smoothstep(0.25, 1.1, -seen.z);
  gl_Position = projectionMatrix * seen;
  // Drawn a little nearer, so that walls and floors don't cut it off.
  vec4 closer = projectionMatrix * (seen + vec4(0.0, 0.0, min(nearer, -seen.z * 0.4), 0.0));
  gl_Position.z = closer.z / closer.w * gl_Position.w;
}`;

const FRAGMENT = /* glsl */ `
varying vec2 at, back;
flat varying float kind;
flat varying float wild;
varying float fade, heat, beat;
${HOT}
${TONGUES}
${SHEETS}
/** How strongly the tail of a wild one burns here. It comes apart into scraps, which stay behind and burn out. */
float ragged(vec2 at, float t) {
  vec3 rip = texture2D(stir, vec2(at.x * 0.4 + at.y * 0.25, at.y * 0.8 - t * 0.2)).rgb;
  float torn = smoothstep(0.1, 0.7, at.y) * (smoothstep(0.7, 0.36, rip.r) * 1.2 + rip.b * 0.5), much = sheets(vec2(at.x, at.y * 0.9 + 0.12), t, vec3(1.0), 0.5, 2.3, vec2(1.3, 0.6));
  // It is round where it begins, just ahead of the ball.
  return max(0.0, much * (1.5 - 0.8 * at.y) - torn * 0.4) * smoothstep(0.02, 0.12, at.y - at.x * at.x * 0.07);
}
/**
 * And how strongly its ball does. It is a flame like the one in his hand that burns around a molten heart: up, and back along the
 * way it came. Nothing in it ever goes around the ball, or it would seem to spin.
 */
float blaze(vec2 p, float t) {
  vec2 axis = normalize(back + vec2(0.0, 0.5)), sway = textureLod(stir, p * 0.32 - axis * t * 0.2, 0.0).rg - 0.5;
  float up = dot(p, axis), r = length(p + sway * 0.2), large = 1.0 + 0.28 * (1.0 - length(back)); // larger where the tail is hidden behind it
  float flames = sheets(vec2((p.x * axis.y - p.y * axis.x) / (0.56 * large), (up + 0.42) / (1.62 * large)), t, 0.84 + 0.16 * sin(t * vec3(1.9, 2.3, 2.9)), 0.5, 1.6, vec2(1.4, 0.7));
  // Short licks all around it, longer ones behind.
  float turn = atan(p.y, p.x) * 0.15915494 + 0.5, far = r / (0.36 + 0.2 * textureLod(stir, vec2(turn * 3.0, t * 0.17), 0.0).g + 0.12 * up);
  float grain = textureLod(stir, vec2(turn * 4.0, r * 0.6 - t * 0.35), 0.0).b, lick = smoothstep(0.0, 0.7, 1.2 - far - grain * 0.6 * far);
  // The heart runs out into the flames.
  vec2 h = p - axis * 0.06 + sway * 0.14;
  float melt = textureLod(stir, p * 1.1 - axis * t * 0.3 + vec2(0.3, 0.0), 0.0).r;
  return flames * 1.25 + lick * lick * 0.7 + exp(-dot(h, h) * 25.0) * (1.2 + 4.4 * melt);
}
/** Flames all around the ball. 'turn' goes from 0 to 1 around it, and 'bent' is how far the air has pushed them to one side. */
float crown(float far, float turn, float bent, float count, float tall, float t) {
  float up = max(0.0, far - 0.3) / tall, x = turn * count + bent * up, one = mod(floor(x), count);
  // Each has its own height, and beats at its own pace.
  float own = fract(one * 0.618 + count * 0.21), beats = fract(t * (0.5 + 0.35 * own) + own * 7.0);
  float s = up / ((0.5 + 0.5 * own) * (0.55 + 0.45 * sin(beats * 3.1416)));
  // They end in a point, but not in a hair.
  return s > 1.0 ? -1.0 : 1.0 - abs(fract(x) - 0.5) * 2.0 / max(0.01, 1.0 - s * sqrt(s)) - s * s * s * 1.15;
}
void main() {
  vec3 color;
  float cover;
  if (kind < 0.5) {
    // It takes a little of the blue away from what is behind it, or stone at night would look pink.
    float near = max(0.0, 1.0 - dot(at, at)), much = near * near * fade;
    gl_FragColor = vec4(vec3(0.55, 0.18, 0.03) * much, 0.27 * much);
    return;
  }
  if (kind == 2.0) {
    float far = dot(at, at);
    // Tusk's have a small, sharp core, as in his hand.
    gl_FragColor = vec4(wild > 0.5 ? film((exp(-far * 16.0) * 5.0 + exp(-far * 4.0) * max(0.0, 1.0 - far) * 0.35) * fade) : hot(0.36 + 0.4 * fade) * max(0.0, 1.0 - far) * 1.5 * fade, 1.0);
    #include <colorspace_fragment>
    gl_FragColor.a = 0.0;
    return;
  }
  if (wild > 0.5) {
    // The same light as in his hand, see 'SHEETS'.
    float much = (kind < 1.5 ? ragged(at, beat) : blaze(at, beat) * smoothstep(1.4, 1.1, length(at))) * (0.95 + 0.35 * heat);
    gl_FragColor = vec4(film(much), 1.0);
    #include <colorspace_fragment>
    // The ball lets the tail behind it shine through, or its red rim would cut the two apart.
    gl_FragColor = vec4(gl_FragColor.rgb, 0.95 - 0.95 * exp(-much * (kind < 1.5 ? 4.5 : 1.8))) * fade;
    return;
  }
  if (kind < 1.5) {
    float back2, front;
    tongues(at, beat, vec3(0.95), 0.35, 2.2, back2, front);
    // Where it should fade the tongues shrink, as see-through ones would look like cloth.
    back2 -= 1.0 - fade;
    front -= 1.0 - fade;
    float behind = smoothstep(0.0, 0.09, back2), before = smoothstep(0.0, 0.1, front);
    color = mix(hot(back2 * 0.75 + 0.14 + heat * 0.08 - at.y * at.y * 0.28), hot(front * 0.62 + 0.5 + heat * 0.16 - at.y * 0.7), before);
    cover = max(behind, before) * (0.96 - 0.16 * at.y) / max(fade, 0.01);
  } else {
    vec2 p = at;
    float r = length(p);
    // What is further out has been blown further back. Seen along its way, the flames reach further around it.
    vec2 q = p - (back * 0.65 + vec2(0.0, 0.24)) * max(0.0, r - 0.15);
    float far = length(q), turn = atan(q.y, q.x) * 0.15915494 + 0.5, along = 1.0 - 0.45 * length(back);
    vec3 rough = texture2D(stir, q * 0.24 - back * beat * 0.2 + vec2(0.0, beat * 0.05)).rgb;
    float around = turn + (rough.r - 0.5) * 0.36, bent = (rough.g - 0.5) * 2.6;
    float red = join(crown(far, around, bent, 7.0, 0.7 * along, beat), 1.0 - far * 2.3) - rough.b * 0.18;
    float gold = join(crown(far, around + 0.05, bent, 6.0, 0.42 * along, beat * 1.2 + 3.0), 1.0 - far * 2.1) - rough.b * 0.12;
    // The ball: its skin is a sphere that flows back over itself, white hot in the middle.
    float ball = r * 3.05, deep = sqrt(max(0.0, 1.0 - ball * ball));
    vec3 melt = texture2D(stir, p * 1.1 / (1.0 + deep) - back * beat * 0.24 + vec2(0.3, beat * 0.05)).rgb;
    float dim = smoothstep(0.3, 0.75, melt.r * 0.65 + melt.g * 0.35) * smoothstep(0.1, 0.8, ball), inside = smoothstep(1.0, 0.8, ball);
    float behind = smoothstep(0.0, 0.09, red), before = smoothstep(0.0, 0.1, gold);
    color = mix(hot(red * 0.6 + 0.16 + heat * 0.08), hot(gold * 0.36 + 0.52 + heat * 0.1), before);
    color = mix(color, hot(1.1 - dim * 0.32 - ball * ball * 0.28 + heat * 0.15), inside);
    cover = max(max(behind, before), inside) * 0.97 * smoothstep(1.0, 0.85, r);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  cover *= fade;
  gl_FragColor = vec4(gl_FragColor.rgb * cover, cover);
}`;

/** One ball with everything around it, from back to front. */
function ballShape(): THREE.InstancedBufferGeometry {
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const square = (kind: number, a = 0, b = 0, c = 0) => {
    const from = position.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) position.push(x!, y!, 0), part.push(kind, a, b, c);
    index.push(from, from + 1, from + 2, from, from + 2, from + 3);
  };
  square(0);
  const first = position.length / 3;
  for (let i = 0; i < NODES; i++) {
    for (const side of [-1, 1]) position.push(side, 0, 0), part.push(1, i / (NODES - 1), 0, 0);
    const at = first + i * 2;
    if (i) index.push(at - 2, at - 1, at + 1, at - 2, at + 1, at);
  }
  for (let i = 0; i < EMBERS + SPAT; i++) square(2, (i * 0.618) % 1, (i * 0.383 + 0.2) % 1, i < EMBERS ? 0 : 1);
  square(3);
  const shape = new THREE.InstancedBufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  shape.setIndex(index);
  return shape;
}

/** What one Ember in the air looks like right now. */
export interface Ball {
  /** Where the rules have it, and how fast it goes. */
  place: THREE.Vector3;
  speed: THREE.Vector3;
  /** Where its true path began, and how far from there the hand let go of it. */
  start: THREE.Vector3;
  aside: THREE.Vector3;
  /** Seconds since the hand let go. */
  age: number;
  /** Half its width in metres, without the flames. */
  radius: number;
  /** From 0 for a quick one to 1 for a full charge. */
  heat: number;
  /** Whether it is one of Tusk's. */
  wild?: boolean;
}

const NOW = new THREE.Vector3(), TO = new THREE.Vector3();
/** The number that makes each one differ from the others, from 0 to 1. */
const ownOf = (id: number) => (id * 0.618) % 1;

/** Draws every Ember in the air. */
export class Fireballs {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private balls = new Map<number, Ball & { gone: number; seen: boolean }>();
  private rows: Record<'here' | 'speed' | 'start' | 'aside' | 'own', THREE.InstancedBufferAttribute>;
  private clock = 0;

  /** `fall` is how fast it speeds up on the way down, and `joins` how many metres it takes to drift onto its true path. */
  constructor(private fall: number, private joins: number) {
    const shape = ballShape();
    const row = (name: string, size: number) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(THREE.DynamicDrawUsage);
      shape.setAttribute(name, attribute);
      return attribute;
    };
    this.rows = { here: row('here', 4), speed: row('speed', 4), start: row('start', 4), aside: row('aside', 4), own: row('own', 3) };
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      uniforms: { stir: { value: noise() }, clock: { value: 0 }, fall: { value: fall }, joins: { value: joins } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, premultipliedAlpha: true, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Over the marks on the ground, and behind the fire of a blast.
    this.mesh.renderOrder = 2.5;
    shape.instanceCount = 1;
  }

  /** Call for each one in every frame that it is in the air. Gives back where it is drawn. */
  show(id: number, ball: Ball): THREE.Vector3 {
    this.balls.set(id, { ...ball, gone: 0, seen: true });
    return this.path(ball, 0, new THREE.Vector3());
  }

  /** Where one was drawn so many seconds ago, just as the graphics card works it out. */
  private path({ place, speed, start, aside }: Ball, ago: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(place).addScaledVector(speed, -ago);
    out.y -= 0.5 * this.fall * ago * ago;
    out.addScaledVector(aside, 1 - Math.min(1, out.distanceTo(start) / this.joins));
    return out;
  }

  /** Has the hot air around them, and in their wake, bend what is behind it. */
  waver(shimmer: Shimmer, camera: THREE.PerspectiveCamera): void {
    for (const [id, ball] of this.balls) {
      const left = 1 - ball.gone / HOT_AIR, wide = ball.radius * 3;
      if (left > 0) shimmer.add(camera, this.path(ball, 0, NOW), this.path(ball, Math.min(ball.age, HOT_AIR), TO), wide, wide * 0.12 * left, { own: (id * 0.37) % 1 });
    }
  }

  /** Those that were not shown again since the last time have burst. */
  update(dt: number): void {
    this.clock += dt;
    let count = 0;
    const { here, speed, start, aside, own } = this.rows;
    for (const [id, ball] of this.balls) {
      if (!ball.seen) ball.gone += dt;
      ball.seen = false;
      if (ball.gone > GLOWS) this.balls.delete(id);
      else if (count < MOST) {
        here.setXYZW(count, ball.place.x, ball.place.y, ball.place.z, ball.age);
        speed.setXYZW(count, ball.speed.x, ball.speed.y, ball.speed.z, ball.radius);
        start.setXYZW(count, ball.start.x, ball.start.y, ball.start.z, ball.gone);
        aside.setXYZW(count, ball.aside.x, ball.aside.y, ball.aside.z, 0);
        own.setXYZ(count++, ownOf(id), ball.heat, ball.wild ? 1 : 0);
      }
    }
    const { geometry, material } = this.mesh;
    this.mesh.visible = count > 0;
    if (!count) return;
    geometry.instanceCount = count;
    for (const attribute of Object.values(this.rows)) attribute.needsUpdate = true;
    material.uniforms.clock!.value = this.clock;
  }

  /** Forgets everything from the last game. */
  clear(): void {
    this.balls.clear();
    this.mesh.visible = false;
  }
}

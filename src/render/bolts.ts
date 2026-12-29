import * as THREE from 'three';
import { noise } from './fire';
import { SPELL_COLOURS } from './palette';
import { GOLDEN, RADIANCE } from './radiance';

/*
 * Every Bolt in the air: a streak of light with strands that swirl around the way it came. The strands stay where they are
 * and widen as they fade, so the light seems to bore its way through the air. Behind a quick one that is over at once. A
 * charged one pulls a longer and wider swirl behind it, and a golden one the longest of all.
 *
 * The graphics card works out all of it from where each one left the hand, which way it goes and how far it has come. However
 * many are in the air, they are one thing to draw, and with none in the air there is nothing to draw.
 */

/** The most at once. */
const MOST = 48;
/** Strands around each, and the pieces that they and the wake in their middle are made of. */
const STRANDS = 3, PIECES = 96;

/** What a hunter's Bolts look like. */
export interface Style {
  /** One of them with everything around it, and how the graphics card draws that. */
  shape: () => THREE.InstancedBufferGeometry;
  vertex: string;
  fragment: string;
  /** How long the trail is in metres, how many metres it takes to go around once or from corner to corner, and how wide it gets, for a quick one, a full charge and gold. */
  trail: Record<'long' | 'pitch' | 'wide', [number, number, number]>;
}

const VERTEX = /* glsl */ `
attribute vec4 part;                  // what it belongs to, which strand, and how far back along the way
attribute vec4 from, way, hand, own;  // see Bolts.update
attribute vec3 trail;
uniform float joins;
varying vec2 at;
flat varying float kind;
varying float bright, gold, run, spot;
/** Where it was after so many metres. It leaves the hand and drifts onto its true path. */
vec3 path(float far) { return mix(hand.xyz, from.xyz + way.xyz * far, min(1.0, far / joins)); }
/** Close to the eye it would look huge, so it grows to its full size on the way. */
float grown(float far) { return 0.17 + 0.83 * min(1.0, far / joins); }
/** How far around a strand has got. From behind the hand that lets go of it a Bolt seems slow at first, so there it only counts the metres that can be seen. */
float around(float far) { return mix(far, min(far, far * far / joins), own.w) * 6.2832 / trail.y; }
void main() {
  kind = part.x;
  at = position.xy;
  gold = own.y;
  run = 1.0;
  spot = 0.0;
  float size = hand.w;
  vec4 seen;
  if (kind < 0.5) {
    // The light itself: round from behind, and drawn out along its way from the side.
    float far = min(from.w, way.w);
    vec4 head = viewMatrix * vec4(path(far), 1.0), tail = viewMatrix * vec4(path(max(0.0, far - 0.25 - size * 0.12)), 1.0);
    if (tail.z > -0.1) tail = head;
    vec2 along = head.xy / -head.z - tail.xy / -tail.z;
    along = dot(along, along) > 1e-9 ? normalize(along) : vec2(0.0, 1.0);
    run = part.y;
    seen = mix(tail, head, run);
    seen.xy += (along * at.y + vec2(along.y, -along.x) * at.x) * size * 0.35 * grown(far);
    bright = from.w > way.w ? 0.0 : 1.0;
  } else {
    float back = part.z, far = from.w - back * trail.x;
    spot = clamp(far, 0.0, way.w);
    float large = mix(min(1.0, 0.25 + spot * 0.4), grown(spot), own.w);
    // Behind your own hand they leave the palm as one and open on the way. Already spread there, they would bend sharply.
    float open = mix(large, smoothstep(0.0, 0.5, spot / joins) * (0.3 + 0.7 * min(1.0, spot / joins)), own.w);
    // It is nowhere before it left the hand, or beyond where it struck.
    bright = step(0.0, far) * step(far, way.w);
    vec3 side = normalize(cross(way.xyz, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0)), up = cross(side, way.xyz);
    // No two strands are alike, or they would look like a braid.
    float wide = trail.z * open * (0.3 + 0.7 * smoothstep(0.0, 0.3, back)) * (0.8 + 0.7 * back) * (1.0 + 0.3 * sin(spot * 1.7 + part.y * 2.4 + own.x * 3.0)) * step(1.5, kind);
    float strand = own.x + part.y * 2.0944 + back * 1.5, turn = strand + around(spot), next = spot + 0.04 * trail.y;
    vec3 place = path(spot) + (side * cos(turn) + up * sin(turn)) * wide;
    turn = strand + around(next);
    vec3 ahead = path(next) + (side * cos(turn) + up * sin(turn)) * wide;
    seen = viewMatrix * vec4(place, 1.0);
    vec3 along = mat3(viewMatrix) * (ahead - place);
    vec3 across = normalize(cross(seen.xyz, along) + vec3(1e-6, 0.0, 0.0));
    float left = 1.0 - back, thick;
    if (kind < 1.5) {
      // The wake that it leaves in the middle.
      thick = 0.09 * size * large * left * left;
      bright *= left * left * 0.7;
    } else {
      thick = (0.018 + 0.013 * size) * large * (0.4 + 0.6 * left);
      // Quick ones have two strands, and the third one comes with a charge.
      bright *= left * (0.8 + 0.2 * own.z) * (part.y > 1.5 ? smoothstep(0.2, 0.6, own.z) : 1.0) * smoothstep(0.0, 0.04, back);
    }
    // Far away it stays about a pixel wide, and gets fainter instead.
    float least = -seen.z * 0.0016;
    bright *= min(1.0, 0.35 + 0.65 * thick / least);
    seen.xyz += across * at.x * max(thick, least);
  }
  // Up close it thins out, so that it never fills the view.
  bright *= smoothstep(0.12, 0.5, -seen.z);
  gl_Position = projectionMatrix * seen;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D stir;
uniform vec3 blue, golden;
varying vec2 at;
flat varying float kind;
varying float bright, gold, run, spot;
${RADIANCE}
void main() {
  float side = at.x * at.x, much, fade = bright;
  if (bright < 0.004) discard;
  if (kind < 0.5) {
    float far = min(1.0, dot(at, at)), edge = 1.0 - far;
    much = (5.0 * exp(-far * 60.0) + 0.5 / (0.2 + far * 14.0)) * (0.3 + 0.7 * run);
    fade *= edge * edge;
  } else if (kind < 1.5) {
    much = 0.9;
    fade *= (1.0 - side) * (1.0 - side);
  } else {
    // Light runs unevenly along a strand.
    much = 0.3 + 3.0 * exp(-side * 12.0) * bright * (0.35 + 1.1 * texture2D(stir, vec2(spot * 0.13, kind + gold)).g);
    fade *= (1.0 - side) * (1.0 - side);
  }
  gl_FragColor = vec4(film(mix(blue, golden, gold), much), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * fade + grain());
  gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * 0.6;
}`;

/** One Bolt with everything around it. */
function boltShape(): THREE.InstancedBufferGeometry {
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const row = (y: number, kind: number, a: number, b: number, joined: boolean) => {
    const at = position.length / 3;
    for (const x of [-1, 1]) position.push(x, y, 0), part.push(kind, a, b, 0);
    if (joined) index.push(at - 2, at - 1, at, at, at - 1, at + 1);
  };
  for (let i = -1; i < STRANDS; i++) for (let s = 0; s <= PIECES; s++) row(0, i < 0 ? 1 : 2, Math.max(0, i), s / PIECES, s > 0);
  // Its light: half a circle at each end, and what is between them.
  [[-1, 0], [0, 0], [0, 1], [1, 1]].forEach(([y, run], i) => row(y!, 0, run!, 0, i > 0));
  const shape = new THREE.InstancedBufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  shape.setIndex(index);
  return shape;
}

/** The light of someone who has mastered it: strands that swirl. */
const SWIRLING: Style = { shape: boltShape, vertex: VERTEX, fragment: FRAGMENT, trail: { long: [4, 11, 14], pitch: [1.7, 3.2, 4], wide: [0.11, 0.26, 0.4] } };

/** What one Bolt in the air looks like right now. */
export interface Flying {
  /** Where the rules have it, where its true path began, and where the hand was that let go of it. */
  place: THREE.Vector3;
  start: THREE.Vector3;
  hand: THREE.Vector3;
  /** Which way it goes, and how fast, in metres a second. */
  velocity: THREE.Vector3;
  /** How large its light is, as a share of a metre or so. */
  size: number;
  /** How far it was charged, from 0 to 1, and whether it is golden. */
  charge: number;
  over: boolean;
  /** Whether it left the hand right before your eyes. */
  yours: boolean;
}

interface Flight {
  hand: THREE.Vector3;
  start: THREE.Vector3;
  way: THREE.Vector3;
  speed: number;
  /** How far it has come, and how far it got before it struck something. */
  far: number;
  end: number;
  size: number;
  charge: number;
  over: boolean;
  yours: boolean;
  seen: boolean;
}

/** Draws every Bolt in the air. */
export class Bolts {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private flights = new Map<number, Flight>();
  private rows: Record<'from' | 'way' | 'hand' | 'own' | 'trail', THREE.InstancedBufferAttribute>;

  /** `joins` is how many metres they take to drift from the hand onto their true path. */
  constructor(private joins: number, private style = SWIRLING) {
    const shape = style.shape();
    const row = (name: string, size: number) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(THREE.DynamicDrawUsage);
      shape.setAttribute(name, attribute);
      return attribute;
    };
    this.rows = { from: row('from', 4), way: row('way', 4), hand: row('hand', 4), own: row('own', 4), trail: row('trail', 3) };
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      uniforms: { stir: { value: noise() }, joins: { value: joins }, blue: { value: new THREE.Color(SPELL_COLOURS.bolt) }, golden: { value: GOLDEN } },
      vertexShader: style.vertex, fragmentShader: style.fragment, premultipliedAlpha: true, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.renderOrder = 1; // over the lines along the edges of far walls
    shape.instanceCount = 1;
  }

  /** Call for each one in every frame that it is in the air. Gives back where it is drawn. */
  show(id: number, { place, start, hand, velocity, size, charge, over, yours }: Flying): THREE.Vector3 {
    const far = place.distanceTo(start), speed = velocity.length();
    const way = far > 0.5 ? place.clone().sub(start).divideScalar(far) : velocity.clone().divideScalar(speed);
    this.flights.set(id, { hand, start, way, speed, far, end: Infinity, size, charge, over, yours, seen: true });
    return new THREE.Vector3().lerpVectors(hand, place, Math.min(1, far / this.joins));
  }

  /** One of them struck something here. Its swirl goes on to there, and no further. */
  land(pos: { x: number; y: number; z: number }): void {
    for (const flight of this.flights.values()) {
      const { start, way, far } = flight, to = AWAY.copy(pos).sub(start), along = to.dot(way);
      if (flight.end === Infinity && along > far - 1 && along < far + 4 && to.addScaledVector(way, -along).length() < 1) flight.end = along;
    }
  }

  update(dt: number): void {
    let count = 0;
    const { from, way, hand, own, trail } = this.rows, { long, pitch, wide } = this.style.trail;
    for (const [id, flight] of this.flights) {
      const kind = flight.over ? 2 : flight.charge, of = ([quick, full, gold]: number[]) => (kind > 1 ? gold! : quick! + (full! - quick!) * kind);
      // One that struck something leaves its swirl behind, which runs out into the same place.
      if (!flight.seen) {
        flight.end = Math.min(flight.end, flight.far + 1);
        flight.far += flight.speed * dt;
      }
      flight.seen = false;
      if (flight.far - of(long) > flight.end) this.flights.delete(id);
      else if (count < MOST) {
        from.setXYZW(count, flight.start.x, flight.start.y, flight.start.z, flight.far);
        way.setXYZW(count, flight.way.x, flight.way.y, flight.way.z, Math.min(flight.end, 1e6));
        hand.setXYZW(count, flight.hand.x, flight.hand.y, flight.hand.z, flight.size);
        own.setXYZW(count, (id * 2.4) % 6.2832, flight.over ? 1 : 0, Math.min(1, kind), flight.yours ? 1 : 0);
        trail.setXYZ(count++, of(long), of(pitch), of(wide));
      }
    }
    const { geometry } = this.mesh;
    this.mesh.visible = count > 0;
    if (!count) return;
    geometry.instanceCount = count;
    for (const attribute of Object.values(this.rows)) attribute.needsUpdate = true;
  }

  /** Forgets everything from the last game. */
  clear(): void {
    this.flights.clear();
    this.mesh.visible = false;
  }
}

const AWAY = new THREE.Vector3();

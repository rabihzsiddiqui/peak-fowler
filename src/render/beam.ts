import * as THREE from 'three';
import { noise } from './fire';
import { SPELL_COLOURS } from './palette';
import { RADIANCE } from './radiance';

/** Seconds a beam lasts. */
const LIFE = 0.24;
/** Seconds until its near end lets go of the finger. */
const HELD = 0.012;
/** Strands that wind around it, and the pieces that they and the beam itself are made of. */
const STRANDS = 2, PIECES = { strand: 110, beam: 20 };

/**
 * How far the near end of a beam has flown towards the far one, in metres. It gets faster and faster, so that to whoever
 * cast it, it leaves their finger for the crosshair at an even pace, and it always arrives as the beam ends.
 */
export function flown(age: number, long: number): number {
  const t = Math.max(0, age - HELD) / (LIFE - HELD);
  return t < 1 ? Math.min(long, (1.1 * t) / (1 - t)) : long;
}

const VERTEX = /* glsl */ `
attribute vec2 part; // 0 for the beam itself, then its strands, and how far along it is
uniform vec3 from, to;
uniform float age, gone, own;
varying float across, wide, along, turns, bright;
flat varying float strand;
void main() {
  strand = part.x;
  vec3 way = to - from;
  float far = length(way);
  way /= far;
  // Pieces get longer with the distance, as whoever casts it sees them get smaller.
  float near = log(1.0 + gone / 1.2), end = log(1.0 + far / 1.2);
  turns = mix(near, end, part.y);
  along = (exp(turns) - 1.0) * 1.2;
  vec3 place = from + way * along, ahead = way;
  bright = 1.0;
  if (strand > 0.5) {
    vec3 side = normalize(cross(way, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0)), up = cross(side, way);
    // They wind around it like a thread around a drill, widen as they fade, and meet at the mark.
    float turn = turns * 9.0 - age * 8.0 + strand * 3.1416 + own, reach = mix(0.01, 0.16, smoothstep(0.0, 6.0, along)) * (0.5 + 1.6 * age) * (0.8 + 0.35 * sin(turns * 3.0 + strand * 2.0 + own));
    reach *= 1.0 - part.y * part.y * part.y;
    place += (side * cos(turn) + up * sin(turn)) * reach;
    ahead = way + (up * cos(turn) - side * sin(turn)) * reach * 9.0 / (1.2 + along);
    bright = (1.0 - age) * (1.0 - 0.6 * part.y);
  }
  vec4 seen = viewMatrix * vec4(place, 1.0);
  // Slim where it leaves the finger, so it never covers your view, and never thinner than a pixel or a few far away.
  wide = strand > 0.5 ? max(mix(0.004, 0.022, smoothstep(0.0, 5.0, along)), -seen.z * 0.0018) : max(mix(0.04, 0.3, smoothstep(0.0, 5.0, along)), -seen.z * 0.011);
  // The width changes along the beam. Dividing by it for every pixel, not every corner, keeps the line straight.
  across = position.x * wide;
  seen.xyz += normalize(cross(mat3(viewMatrix) * ahead, seen.xyz) + 1e-6) * across;
  gl_Position = projectionMatrix * seen;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D stir;
uniform vec3 color;
uniform float age, gone, own;
varying float across, wide, along, turns, bright;
flat varying float strand;
${RADIANCE}
void main() {
  float side = across / wide, edge = 1.0 - side * side, left = 1.0 - age * age, much;
  // The end that has left the finger trails off, longer the further it has flown.
  float fade = edge * edge * smoothstep(gone, gone * 1.8 + 0.1, along);
  if (strand > 0.5) {
    much = (0.5 + 3.0 * exp(-side * side * 10.0)) * bright;
    fade *= bright;
  } else {
    // Streaks of light rush along it, away from the hand.
    vec3 rush = texture2D(stir, vec2(turns * 0.55 - age * 1.7, side * 0.16 + own)).rgb;
    float thin = (0.09 + 0.07 * rush.g) * (0.25 + 0.75 * left);
    // The heart thins to nothing while the glow lingers.
    much = left * left * (7.0 * exp(-side * side / (thin * thin)) + (0.12 + 2.2 * rush.r * rush.r * rush.r) * exp(-side * side * 9.0)) + 0.12;
    fade *= left;
  }
  gl_FragColor = vec4(film(color, much), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * fade + grain());
  gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * 0.45;
}`;

/** What a hunter's beam looks like: the shape that all of them share, and how the graphics card draws it. */
export interface Style {
  shape: () => THREE.BufferGeometry;
  vertex: string;
  fragment: string;
}

/** The beam and its strands as flat ribbons, which the graphics card turns towards the eye. */
let shape: THREE.BufferGeometry | undefined;
function beamShape(): THREE.BufferGeometry {
  if (shape) return shape;
  const position: number[] = [], part: number[] = [], index: number[] = [];
  for (let i = 0; i <= STRANDS; i++) {
    const pieces = i ? PIECES.strand : PIECES.beam;
    for (let s = 0; s <= pieces; s++) {
      const at = position.length / 3;
      for (const side of [-1, 1]) position.push(side, 0, 0), part.push(i, s / pieces);
      if (s) index.push(at - 2, at - 1, at, at, at - 1, at + 1);
    }
  }
  shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 2));
  shape.setIndex(index);
  return shape;
}

const STRAIGHT: Style = { shape: beamShape, vertex: VERTEX, fragment: FRAGMENT };

/**
 * Ray's beam of light: a white-hot line in a golden glow that rushes along it, with two strands wound around it. It reaches
 * its mark at once, then leaves the finger and runs out towards what it struck.
 */
export class Beam {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private age = Infinity;

  constructor({ shape, vertex, fragment }: Style = STRAIGHT) {
    this.mesh = new THREE.Mesh(shape(), new THREE.ShaderMaterial({
      uniforms: {
        stir: { value: noise() }, from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3(0, 0, 1) }, age: { value: 0 }, gone: { value: 0 }, own: { value: 0 }, yours: { value: 0 },
        color: { value: new THREE.Color(SPELL_COLOURS.ray) },
      },
      vertexShader: vertex, fragmentShader: fragment, premultipliedAlpha: true, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // over the lines along the edges of far walls
    this.mesh.visible = false;
  }

  get idle(): number {
    return this.age;
  }

  /** `yours` is whether it leaves the hand right before your eyes. */
  show(from: THREE.Vector3, to: THREE.Vector3, yours = false): void {
    const { uniforms } = this.mesh.material;
    this.age = 0;
    uniforms.from!.value.copy(from);
    uniforms.to!.value.copy(to);
    uniforms.own!.value = Math.random() * 6;
    uniforms.yours!.value = yours ? 1 : 0;
  }

  update(dt: number): void {
    const { from, to, gone, age } = this.mesh.material.uniforms;
    this.age += dt;
    this.mesh.visible = this.age < LIFE;
    gone!.value = flown(this.age, from!.value.distanceTo(to!.value));
    age!.value = Math.min(1, this.age / LIFE);
  }
}

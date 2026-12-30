import * as THREE from 'three';
import type { Style } from './beam';
import { CROOKED } from './crackle';
import { RADIANCE } from './radiance';

/*
 * Tusk's Ray. Kestrel's is a straight line with strands wound around it, and his a flash of lightning: it finds its own
 * crooked way from the claw, strikes the mark exactly, and leaps from one way to another for as long as it lasts. Forks
 * shoot off it on the way, and where it strikes, more of them run out over whatever is there.
 */

/** Ways it takes at once and their pieces, how many of those lie between two corners, forks on the way and at the mark, their pieces, and those of the glow. */
const CRACKS = 2, STEPS = 144, CORNER = 4, FORKS = 7, RUNS = 5, TINES = 6, GLOW = 20;

const VERTEX = /* glsl */ `
attribute vec4 part; // what it belongs to, which one of those, and how far along it is
uniform vec3 from, to;
uniform float age, gone, own, yours;
varying float across, wide, along, turns, bright;
flat varying float kind;
${CROOKED}
vec3 way, side, up;
float far;
/** Where a corner is thrown. It is thrown somewhere else again and again, each corner in its own time. */
vec2 thrown(float corner, float seed) {
  float then = floor(age * 5.5 + 4.0 * dice(corner * 1.31 + seed));
  return dice4(corner + seed * 3.7 + then * 61.7).xy - 0.5;
}
vec2 crook(float at, float seed) {
  vec2 sum = vec2(0.0);
  float much = 1.0;
  for (int i = 0; i < 3; i++) {
    float corner = floor(at);
    sum += much * mix(thrown(corner, seed), thrown(corner + 1.0, seed), at - corner);
    at *= 2.0, much *= 0.5, seed += 17.3;
  }
  return sum;
}
// From corner to corner it gets further with the distance, but not as fast as whoever casts it sees that shrink.
float metres(float turn) { return (pow(1.0 + 0.35 * turn, 2.857) - 1.0) * 1.2; }
float turned(float metre) { return (pow(1.0 + metre / 1.2, 0.35) - 1.0) / 0.35; }
vec3 course(float metre, float seed) {
  vec2 off = crook(turned(metre) / 0.17, seed);
  // Whoever casts it looks along it, and corners that lie further out would hide the mark.
  float reach = min(mix(0.54, 0.11, yours), mix(0.1, 0.075, yours) * metre) * min(1.0, (far - metre) / (0.12 * far + 0.2)) * (0.75 + 0.8 * age);
  return from + way * metre + (side * off.x + up * off.y) * reach;
}
void main() {
  kind = part.x;
  way = to - from;
  far = length(way);
  way /= far;
  side = normalize(cross(way, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
  up = cross(side, way);
  float end = turned(far), seed = own * 31.0 + part.y * 43.0;
  vec3 place, before, after;
  bright = 1.0;
  if (kind < 0.5) {
    turns = mix(turned(gone), end, part.z);
    along = metres(turns);
    place = from + way * along;
    before = place - way;
    after = place + way;
    wide = mix(0.05, 0.34, smoothstep(0.0, 5.0, along));
  } else if (kind < 1.5) {
    // Its points stay where they are, or the corners would slide along as its near end leaves the claw.
    float cell = max(0.17 / ${CORNER.toFixed(1)}, end / ${STEPS.toFixed(1)});
    turns = min(end, part.z * cell);
    along = metres(turns);
    place = course(along, seed);
    before = course(metres(max(0.0, turns - cell)), seed);
    after = course(min(far, metres(turns + cell)), seed);
    wide = mix(0.011, 0.075, smoothstep(0.0, 6.0, along)) * (part.y > 0.5 ? 0.55 : 1.0) * (1.0 - 0.45 * age);
    // The second way is tried for a moment here and there.
    if (part.y > 0.5) bright = step(0.35, dice(floor(turns / 0.17) * 0.5 + seed + 9.0 * floor(age * 5.5))) * 0.75;
    bright *= part.z * cell > end + cell * 0.5 ? 0.0 : 1.0;
  } else {
    // Forks on the way, and those that run out from the mark.
    float u = part.z, then = floor(age * 4.0 + part.y * 0.37), corner = floor(2.0 + part.y * 3.4);
    bool runs = part.y > ${(FORKS - 0.5).toFixed(1)};
    vec4 d = dice4(own * 57.0 + part.y * 13.7 + then * 29.0);
    turns = min(end, corner * 0.17);
    along = runs ? far : metres(turns);
    float turn = d.x * 6.2832, long1 = runs ? (0.25 + 0.5 * d.z) * (0.6 + 0.03 * far) : min(1.6, 0.2 + 0.24 * along) * (0.6 + 0.9 * d.z) * mix(1.3, 1.0, yours);
    vec3 root = runs ? to : course(along, own * 31.0), dir = normalize(way * (runs ? -0.25 : 1.0) + (side * cos(turn) + up * sin(turn)) * (runs ? 1.0 : 0.45 + 0.6 * d.y)) * long1;
    #define TINE(u) root + dir * (u) + (side * crooked((u) * 3.0, seed + then * 7.0) + up * crooked((u) * 3.0, seed + then * 7.0 + 57.0)) * long1 * 0.5 * (u)
    place = TINE(u);
    before = TINE(u - 0.1667);
    after = TINE(u + 0.1667);
    wide = mix(0.008, 0.04, smoothstep(0.0, 6.0, along)) * (1.0 - 0.7 * u);
    bright = step(d.w, 0.75) * (runs || corner * 0.17 < end - 0.1 ? 1.0 : 0.0) * (1.0 - u * u) * smoothstep(runs ? 0.8 : 0.6, 0.1, age);
  }
  vec4 seen = viewMatrix * vec4(place, 1.0);
  vec3 ahead = mat3(viewMatrix) * (normalize(place - before + way * 1e-5) + normalize(after - place + way * 1e-5));
  // Never thinner than a pixel or a few far away.
  wide = max(wide, -seen.z * (kind < 0.5 ? 0.011 : kind < 1.5 && part.y < 0.5 ? 0.0032 : 0.0018));
  // The width changes along the beam. Dividing by it for every pixel, not every corner, keeps the line straight.
  across = position.x * wide;
  seen.xyz += normalize(cross(ahead, seen.xyz) + 1e-6) * across * step(0.003, bright);
  gl_Position = projectionMatrix * seen;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D stir;
uniform vec3 color;
uniform float age, gone, own;
varying float across, wide, along, turns, bright;
flat varying float kind;
${RADIANCE}
void main() {
  float side = across / wide, line = side * side, edge = 1.0 - line, left = 1.0 - age * age, much;
  // The end that has left the claw trails off, longer the further it has flown.
  float fade = edge * edge * smoothstep(gone, gone * 1.8 + 0.1, along);
  if (kind < 0.5) {
    vec3 rush = texture2D(stir, vec2(turns * 0.8 - age * 1.7, side * 0.16 + own)).rgb;
    much = left * left * (0.14 + 1.5 * rush.r * rush.r * rush.r) * exp(-line * 8.0) + 0.08;
    fade *= left;
  } else {
    // It flares up again and again before it dies, and its heart goes first.
    float flash = bright * left * (0.62 + 0.38 * step(0.5, fract(age * 3.3 + 0.55)));
    much = (9.0 * exp(-line * mix(10.0, 30.0, age)) * flash + 0.9 * exp(-line * 4.0)) * flash + 0.1;
    fade *= min(1.0, flash * 1.5);
  }
  gl_FragColor = vec4(film(color, much), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * fade + grain());
  gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * 0.45;
}`;

/** The glow, the forks and the beam itself as flat ribbons, which the graphics card turns towards the eye. */
let shape: THREE.BufferGeometry | undefined;
function beamShape(): THREE.BufferGeometry {
  if (shape) return shape;
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const ribbon = (kind: number, own: number, pieces: number, to: number) => {
    for (let s = 0; s <= pieces; s++) {
      const at = position.length / 3;
      for (const side of [-1, 1]) position.push(side, 0, 0), part.push(kind, own, (s / pieces) * to, 0);
      if (s) index.push(at - 2, at - 1, at, at, at - 1, at + 1);
    }
  };
  ribbon(0, 0, GLOW, 1);
  for (let i = 0; i < FORKS + RUNS; i++) ribbon(2, i, TINES, 1);
  for (let i = CRACKS - 1; i >= 0; i--) ribbon(1, i, STEPS, STEPS);
  shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  shape.setIndex(index);
  return shape;
}

/** What Tusk's Ray looks like. */
export const CREEPING: Style = { shape: beamShape, vertex: VERTEX, fragment: FRAGMENT };

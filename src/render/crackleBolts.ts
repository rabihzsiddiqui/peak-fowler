import * as THREE from 'three';
import type { Style } from './bolts';
import { CROOKED } from './crackle';
import { RADIANCE } from './radiance';

/*
 * Tusk's Bolts in the air. Kestrel's bore their way through it and leave a swirl, and his tear it open: behind them hangs a
 * crooked crack of lightning that jumps from one shape to the next, forks, and breaks into pieces as it dies. A charged one
 * leaves a longer and wilder one.
 *
 * It works like hers, see bolts.ts: one thing to draw, and the graphics card finds the way of every flash by itself.
 */

/** Cracks behind each, the steps back along the way that they are made of, how many of those lie between two corners, forks, and their pieces. */
const CRACKS = 2, STEPS = 64, CORNER = 4, FORKS = 7, TINES = 6, WAKE = 20;

const VERTEX = /* glsl */ `
attribute vec4 part;                  // what it belongs to, which one of those, and how far along it is
attribute vec4 from, way, hand, own;  // see Bolts.update
attribute vec3 trail;                 // how long the crack is, how far apart its corners are, and how far out they lie
uniform float joins;
varying vec2 at;
flat varying float kind, beat;
varying float bright, run;
${CROOKED}
/** Where it was after so many metres. It leaves the hand and drifts onto its true path. */
vec3 path(float far) { return mix(hand.xyz, from.xyz + way.xyz * far, min(1.0, far / joins)); }
/** Close to the eye it would look huge, so it grows to its full size on the way. */
float grown(float far) { return 0.17 + 0.83 * min(1.0, far / joins); }
float large(float far) { return mix(min(1.0, 0.25 + far * 0.4), grown(far), own.w); }
vec3 side, up;
/** Where a corner is thrown. It is thrown somewhere else again and again, each corner in its own time. */
vec2 thrown(float corner, float seed) {
  float then = floor(from.w * 0.36 + 5.0 * dice(corner * 1.31 + seed));
  return dice4(corner + seed * 3.7 + then * 61.7).xy - 0.5;
}
vec2 crook(float along, float seed) {
  vec2 sum = vec2(0.0);
  float much = 1.0;
  for (int i = 0; i < 3; i++) {
    float corner = floor(along);
    sum += much * mix(thrown(corner, seed), thrown(corner + 1.0, seed), along - corner);
    along *= 2.0, much *= 0.5, seed += 17.3;
  }
  return sum;
}
/** Where a crack is, so many metres from where it began. */
vec3 course(float far, float seed) {
  float back = clamp((from.w - far) / trail.x, 0.0, 1.0);
  // It leaves the palm as one with the light, and opens on the way.
  float open = mix(min(1.0, 0.12 + far * 0.22), smoothstep(0.0, 0.3, far / joins) * (0.5 + 0.5 * min(1.0, far / joins)), own.w);
  // It runs wild for all who see it from the side. From behind you look along it and see all of its corners at once.
  float wild = mix(1.45 + 2.25 * smoothstep(0.0, 0.3, back) + 1.1 * back, 0.33 + smoothstep(0.0, 0.35, back) + 0.65 * back, own.w);
  vec2 off = crook(far / trail.y, seed) * trail.z * open * wild;
  return path(far) + side * off.x + up * off.y;
}
void main() {
  kind = part.x;
  at = position.xy;
  run = 1.0;
  beat = floor(from.w * 0.4 + own.x);
  float size = hand.w;
  vec4 seen;
  if (kind < 0.5) {
    // The light itself: a ragged ball, hardly drawn out along its way.
    float far = min(from.w, way.w);
    vec4 head = viewMatrix * vec4(path(far), 1.0), tail = viewMatrix * vec4(path(max(0.0, far - 0.15 - size * 0.06)), 1.0);
    if (tail.z > -0.1) tail = head;
    vec2 along = head.xy / -head.z - tail.xy / -tail.z;
    along = dot(along, along) > 1e-9 ? normalize(along) : vec2(0.0, 1.0);
    run = part.y;
    seen = mix(tail, head, run);
    seen.xy += (along * at.y + vec2(along.y, -along.x) * at.x) * size * 0.38 * grown(far);
    bright = from.w > way.w ? 0.0 : 1.0;
  } else {
    side = normalize(cross(way.xyz, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
    up = cross(side, way.xyz);
    float cell = trail.y / ${CORNER.toFixed(1)}, seed = own.x * 9.0 + part.y * 41.0, far, thick, back;
    vec3 place, before, after;
    if (kind < 1.5) {
      far = from.w - part.z * trail.x;
      back = part.z;
      float spot = clamp(far, 0.0, way.w);
      place = path(spot);
      before = path(spot - 0.1);
      after = path(spot + 0.1);
      thick = 0.12 * size * large(spot) * (1.0 - back);
      bright = (1.0 - back) * (1.0 - back) * 0.6 * step(far, way.w);
    } else if (kind < 2.5) {
      // Its points stay where they are in the air, or the corners would slide along with the light.
      far = part.z < 0.5 ? from.w : (floor(from.w / cell) + 1.0 - part.z) * cell;
      back = (from.w - far) / trail.x;
      float spot = clamp(far, 0.0, way.w), corner = floor(spot / trail.y);
      place = course(spot, seed);
      before = course(max(0.0, spot - cell), seed);
      after = course(spot + cell, seed);
      thick = (0.02 + 0.015 * size) * large(spot) * (part.y > 0.5 ? 0.6 : 1.0) * (1.0 - 0.25 * own.w);
      // Pieces of it go out before the rest, more and more of them towards its end.
      float left = 1.0 - back;
      bright = step(far, way.w) * step(back, 1.0) * left * (part.y > 0.5 ? 0.65 : 1.0) * step(back * 0.9 - 0.12, dice(corner * 2.3 + seed + 7.0 * floor(from.w * 0.36 + corner * 0.37)));
    } else {
      // A fork leaves the crack at one of its corners, and shoots ahead and aside.
      float corner = floor(from.w / trail.y) - 1.0 - 2.0 * part.y, u = part.z;
      far = corner * trail.y;
      back = (from.w - far) / trail.x;
      seed = own.x * 9.0;
      vec4 d = dice4(corner * 7.7 + seed * 5.3 + 23.0 * floor(from.w * 0.3 + corner * 0.41));
      float turn = d.x * 6.2832, long1 = trail.y * (0.7 + 1.4 * d.z) * (0.75 + 0.6 * own.z) * large(max(0.0, far)) * mix(1.4, 0.7, own.w);
      vec3 dir = normalize(way.xyz * 0.9 + (side * cos(turn) + up * sin(turn)) * (0.6 + 0.8 * d.y)) * long1, root = course(max(0.0, far), seed);
      #define TINE(u) root + dir * (u) + (side * crooked((u) * 3.0, seed + corner * 13.0) + up * crooked((u) * 3.0, seed + corner * 13.0 + 57.0)) * long1 * 0.5 * (u)
      place = TINE(u);
      before = TINE(u - 0.1667);
      after = TINE(u + 0.1667);
      thick = (0.014 + 0.01 * size) * large(max(0.0, far)) * (1.0 - 0.7 * u);
      bright = step(0.0, far) * step(far, way.w) * step(back, 1.0) * step(d.w, 0.45 + 0.5 * own.z) * (1.0 - back) * (1.0 - u * u) * 0.8;
    }
    // It is nowhere before it left the hand.
    bright *= step(0.0, far);
    seen = viewMatrix * vec4(place, 1.0);
    vec3 along = mat3(viewMatrix) * (normalize(place - before + way.xyz * 1e-5) + normalize(after - place + way.xyz * 1e-5));
    // Far away it stays about a pixel wide, and gets fainter instead.
    float least = -seen.z * 0.0016;
    bright *= min(1.0, 0.35 + 0.65 * thick / least);
    seen.xyz += normalize(cross(seen.xyz, along) + vec3(1e-6, 0.0, 0.0)) * at.x * max(thick, least) * step(0.004, bright);
  }
  // Up close it thins out, so that it never fills the view.
  bright *= smoothstep(0.12, 0.5, -seen.z);
  gl_Position = projectionMatrix * seen;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D stir;
uniform vec3 blue;
varying vec2 at;
flat varying float kind, beat;
varying float bright, run;
${RADIANCE}
void main() {
  float side = at.x * at.x, much, fade = bright;
  if (bright < 0.004) discard;
  if (kind < 0.5) {
    // Ragged, and never the same for long.
    float far = min(1.0, dot(at, at)), edge = 1.0 - far, turn = atan(at.y, at.x) * 0.15915494;
    float spike = textureLod(stir, vec2(turn * 3.0 + beat * 0.37, beat * 0.61), 0.0).g * textureLod(stir, vec2(turn * 2.0 - beat * 0.23, beat * 0.41), 0.0).r;
    much = (5.0 * exp(-far * 70.0) + 0.4 / (0.2 + far * 18.0) + 6.0 * spike * spike * spike / (0.1 + far * 7.0)) * (0.3 + 0.7 * run);
    fade *= edge * edge;
  } else if (kind < 1.5) {
    much = 0.9;
    fade *= (1.0 - side) * (1.0 - side);
  } else {
    // As it dies its heart goes first, and leaves a line of its own colour.
    much = (7.0 * exp(-side * 26.0) * bright + 0.8 * exp(-side * 5.0)) * bright + 0.1;
    fade = min(1.0, bright * 1.5) * (1.0 - side) * (1.0 - side);
  }
  gl_FragColor = vec4(film(blue, much), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * fade + grain());
  gl_FragColor.a = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * 0.6;
}`;

/** One of them with everything around it. */
function shape(): THREE.InstancedBufferGeometry {
  const position: number[] = [], part: number[] = [], index: number[] = [];
  const row = (y: number, kind: number, a: number, b: number, joined: boolean) => {
    const at = position.length / 3;
    for (const x of [-1, 1]) position.push(x, y, 0), part.push(kind, a, b, 0);
    if (joined) index.push(at - 2, at - 1, at, at, at - 1, at + 1);
  };
  for (let s = 0; s <= WAKE; s++) row(0, 1, 0, s / WAKE, s > 0);
  for (let i = 0; i < FORKS; i++) for (let s = 0; s <= TINES; s++) row(0, 3, i, s / TINES, s > 0);
  for (let i = CRACKS - 1; i >= 0; i--) for (let s = 0; s <= STEPS; s++) row(0, 2, i, s, s > 0);
  // The light: half a circle at each end, and what is between them.
  [[-1, 0], [0, 0], [0, 1], [1, 1]].forEach(([y, run], i) => row(y!, 0, run!, 0, i > 0));
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  geometry.setIndex(index);
  return geometry;
}

/** What Tusk's Bolts look like. He has no golden one. */
export const CRACKLING: Style = { shape, vertex: VERTEX, fragment: FRAGMENT, trail: { long: [4, 11, 11], pitch: [0.4, 0.72, 0.72], wide: [0.12, 0.26, 0.26] } };

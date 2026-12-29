import * as THREE from 'three';
import { RADIANCE } from './radiance';

/*
 * Tusk's magic. Kestrel shapes her light until it flows, and he only grabs his by the scruff. It is the same light, raw:
 * a knot that never holds its shape, crooked flashes that leap from it to his claws or snap at the air, and sparks that it
 * spits out. All of it strikes, stands for a tenth of a second, and is somewhere else.
 *
 * In his hand it is one thing to draw for each spell, like hers, and the graphics card thinks up every flash by itself.
 */

/** Pieces that a flash is made of. Its corners lie a fifth, a tenth and a twentieth of its length apart. */
const STEPS = 20;
/** What flashes do: some hug the knot, one leaps to each claw, others from claw to claw, and the rest lash out and fork. */
const FLASHES = { hug: 4, claw: 5, across: 4, lash: 4, forks: 2 };
const SPARKS = 9;

/** Chance, and lines that are as crooked as a flash of lightning. */
export const CROOKED = /* glsl */ `
/** Anything from 0 to 1, but always the same for the same number. */
float dice(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
vec4 dice4(float n) { vec4 p = fract(vec4(n) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p += dot(p, p.wzxy + 33.33); return fract((p.xxyz + p.yzzw) * p.zywx); }
/** How far a crooked line is from a straight one, between -1 and 1 or so. Every finer row of corners does half as much. */
float crooked(float along, float seed) {
  float sum = 0.0, much = 1.0;
  for (int i = 0; i < 3; i++) {
    float corner = floor(along), next = along - corner;
    sum += much * mix(dice(seed + corner) - 0.5, dice(seed + corner + 1.0) - 0.5, next);
    along *= 2.0, much *= 0.55, seed += 131.7;
  }
  return sum;
}`;

export const CRACKLE_VERTEX = /* glsl */ `
attribute vec4 part; // what it belongs to, which one of those, which of its forks, and what that flash does
uniform float ball, reach, behind, clock, wind, up, burst, lash;
uniform vec3 ends[5];
varying vec2 at;
flat varying float kind;
flat varying vec4 jump;
varying float bright;
${CROOKED}
// Ray's creep along the finger, and Bolt's leap across the hand.
#ifdef SUN
#define BENT 0.2
#define BOWED 0.18
#else
#define BENT 0.3
#define BOWED 0.35
#endif
vec4 seen;
vec4 d, e;
vec3 start, end;
vec2 aside;
float size, seed, does, life, long1;
/** Where a flash is, so far along it. */
vec3 course(float u) {
  float off = crooked(u * 5.0, seed);
  if (does < 0.5) {
    // Around the knot, but never at one distance from it.
    float turn = d.x * 6.2832 + (0.9 + 1.8 * d.y) * (d.z < 0.5 ? -u : u), out1 = ball * size * (0.75 + 0.5 * e.x + 2.0 * e.y * u * (1.0 - u) + 0.9 * off);
    return start + vec3(cos(turn), sin(turn), 0.0) * out1;
  }
  // It bulges more and more until it breaks.
  float hold = does < 2.5 ? 4.0 * u * (1.0 - u) : min(1.0, u * 3.0);
  vec3 place = mix(start, end, u + 0.09 * hold * crooked(u * 5.0, seed + 500.0));
  place.xy += aside * (off * BENT + (e.z - 0.5) * BOWED) * hold * long1 * (0.8 + 0.45 * life);
  return place;
}
void spanned(vec3 from, vec3 to) {
  start = from;
  end = to;
  vec2 way = end.xy - start.xy;
  long1 = length(end - start);
  aside = normalize(vec2(way.y, -way.x) + 1e-6);
}
void main() {
  kind = part.x;
  at = position.xy;
  bright = 1.0;
  seen = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  size = length(modelViewMatrix[0].xyz);
  // Glow and knot hold a shape for a moment, and snap into another. Chance is the same for every pixel, so it is thrown here.
  float beat = clock * 11.0, shape = floor(beat);
  jump = kind < 0.5 ? vec4(mix(dice(shape), dice(shape + 1.0), smoothstep(0.0, 0.45, beat - shape))) : dice4(shape);
  if (kind < 0.5) {
    // The glow lies behind the hand, so that it never cuts through it, and is as much larger as it is further away.
    float further = 1.0 + behind / length(seen.xyz);
    seen.xyz *= further;
    seen.xy += position.xy * reach * size * further;
  } else if (kind < 1.5) {
    seen.xy += position.xy * ball * 1.7 * size;
  } else if (kind < 3.5) {
    // Each flash has a rhythm of its own, and even that isn't steady.
    float own = part.y, t = clock * (6.5 + 5.0 * dice(own)) + 0.9 * sin(clock * (1.7 + 2.9 * dice(own + 9.0)) + own * 2.1), strike = floor(t);
    life = t - strike;
    seed = own * 256.0 + mod(strike, 256.0);
    d = dice4(seed);
    e = dice4(seed + 4096.5);
    seed = dice(seed) * 977.0;
    does = part.w;
#ifdef SUN
    float power = 0.5, wide = 0.0021 * size, reaches = 1.0;
#else
    // At rest it is small, and has to reach further to be seen beside the hand at all.
    float power = wind, wide = (0.0026 + 0.001 * wind) * size, reaches = 1.6 - 0.6 * wind;
#endif
    vec3 heart = seen.xyz;
    float chance;
    if (does < 0.5) {
      start = heart;
      chance = 0.75 + 0.25 * power;
    } else if (does < 1.5) {
      spanned(heart, (modelViewMatrix * vec4(ends[int(own) - ${FLASHES.hug}], 1.0)).xyz);
      chance = 0.2 + 0.3 * power + 0.6 * lash;
    } else if (does < 2.5) {
      int claw = int(own) - ${FLASHES.hug + FLASHES.claw};
      spanned((modelViewMatrix * vec4(ends[claw], 1.0)).xyz, (modelViewMatrix * vec4(ends[claw + 1], 1.0)).xyz);
      chance = 0.06 + 0.22 * power + 0.6 * lash;
    } else {
      // Away from the back of the hand, which would hide it.
      float turn = 3.1416 + (d.x - 0.5) * 3.0, far = reach * size * reaches * (0.4 + 0.5 * d.y) * (0.9 + 0.7 * lash + 0.6 * burst);
      spanned(heart, heart + vec3(cos(turn), sin(turn), -0.5 * d.z) * far);
      chance = 0.35 + 0.2 * power + 0.6 * lash + burst;
    }
    bright = step(d.w, chance);
    // It strikes, fades, and strikes the same way again before it is gone.
    bright *= mix(1.0, 0.2, smoothstep(0.05, 0.5, life)) + 0.7 * step(0.55, life) * smoothstep(1.0, 0.6, life);
    // Most of them are dark at any moment, and need no way at all.
    if (bright * up < 0.004) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      return;
    }
    float u = position.y;
    if (part.z > 0.5) {
      // A fork leaves it at one of its corners, and gets thinner and thinner.
      vec4 f = dice4(seed + part.z * 71.3);
      float root = (4.0 + floor(f.x * 9.0)) / ${STEPS.toFixed(1)}, turn = (f.y < 0.5 ? -1.0 : 1.0) * (0.35 + 0.6 * f.z);
      vec3 from = course(root), way = course(root + 0.2) - from;
      way.xy = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * way.xy;
      float far = long1 * (0.25 + 0.4 * f.w);
      seed += part.z * 37.7;
      spanned(from, from + normalize(way) * far);
      wide *= 0.6;
      bright *= 0.7;
    }
    vec3 place = course(u), before = course(max(0.0, u - ${(1 / STEPS).toFixed(5)})), after = course(min(1.0, u + ${(1 / STEPS).toFixed(5)}));
    if (does > 2.5) {
      wide *= 1.0 - 0.75 * u;
      bright *= 1.0 - u * u * u;
    }
    seen.xyz = place;
    vec2 back = place.xy - before.xy - place.xy * (place.z - before.z) / place.z, on = after.xy - place.xy - place.xy * (after.z - place.z) / place.z;
    vec2 along = normalize(back + 1e-7) * step(1e-6, dot(back, back)) + normalize(on + 1e-7) * step(1e-6, dot(on, on));
    // Never thinner than a pixel or so.
    seen.xy += normalize(vec2(along.y, -along.x) + 1e-7) * position.x * max(wide, -seen.z * 0.0014) * step(0.003, bright * up);
    bright *= up;
  } else {
    // Sparks that it spits out. They fly a little way and fall.
    float own = part.y, t = clock * (1.3 + 1.1 * dice(own + 70.0)) + own * 0.618, strike = floor(t);
    life = (t - strike) / (1.3 + 1.1 * dice(own + 70.0));
    d = dice4(own * 256.0 + mod(strike, 256.0) + 9001.0);
    float turn = 3.1416 + (d.x - 0.5) * 3.6, then = max(0.0, life - 0.022 * (1.0 - position.y));
    vec3 way = vec3(cos(turn), sin(turn) + 0.35, (d.z - 0.7) * 0.6) * (0.16 + 0.34 * d.y) * (1.0 + 0.7 * wind) * size;
    vec3 place = way * then * (1.0 - 0.5 * then) - vec3(0.0, 0.9 * then * then, 0.0) * size;
    bright = step(d.w, 0.35 + 0.65 * max(wind, lash)) * smoothstep(0.55, 0.15, life) * up;
    seen.xyz += place;
    vec2 along = way.xy * (1.0 - then) - vec2(0.0, 1.8 * then) * size;
    seen.xy += normalize(vec2(along.y, -along.x) + 1e-7) * position.x * max(0.0011 * size, -seen.z * 0.0013) * step(0.003, bright);
  }
  gl_Position = projectionMatrix * seen;
}`;

export const CRACKLE_FRAGMENT = /* glsl */ `
uniform sampler2D stir;
uniform vec3 color;
uniform float ball, reach, wind, up, burst, surge;
varying vec2 at;
flat varying float kind;
flat varying vec4 jump;
varying float bright;
${RADIANCE}
// How far the knot reaches with all of its spikes. Ray has no more than that to show, so its heart is larger.
#ifdef SUN
#define WIDE 1.15
#else
#define WIDE 1.7
#endif
/** Ragged tongues all around, others for every row of the noise. */
float ragged(float turn, float row) {
  vec2 rough = textureLod(stir, vec2(turn * 2.0, row), 0.0).rg;
  return rough.r * rough.g * 3.2;
}
void main() {
  float much, fade = 1.0, cover = 0.75, far = length(at);
  if (kind > 1.5) {
    float side = at.x * at.x;
    // As it dies its heart goes first, and leaves a line of its own colour.
    much = (8.0 * exp(-side * 40.0) * bright + 0.9 * exp(-side * 6.0)) * bright + 0.1;
    fade = min(1.0, bright * 1.6) * (1.0 - side) * (1.0 - side);
    if (kind > 3.5) fade *= at.y;
  } else {
    if (far > 1.0) discard;
    if (kind > 0.5) {
      // The knot, with its heart off its middle.
      vec2 off = at * WIDE - (jump.xy - 0.5) * 0.45;
      float r = length(off), around = atan(off.y, off.x) * 0.15915494;
      // Spikes of every length shoot out of it.
      float spike = textureLod(stir, vec2(around * 4.0 + jump.z, jump.w), 0.0).g * textureLod(stir, vec2(around * 3.0 - jump.w, jump.z), 0.0).r;
      float reach1 = 0.35 + 2.0 * spike * spike;
      much = 0.25 + 6.0 * exp(-r * r * 7.0) + 3.0 * smoothstep(reach1, reach1 * 0.2, r) * exp(-r * 1.6);
      fade = smoothstep(1.0, 0.55, far) * smoothstep(reach1 + 0.35, reach1 * 0.4, r) * up;
      cover = 1.0;
    } else {
      float edge = 1.0 - far * far, from = far * reach / ball, turn = atan(at.y, at.x) * 0.15915494;
      much = (1.0 / (0.35 + from * from) + 0.07 * wind) * (0.55 + 0.65 * ragged(turn, jump.x)) * surge;
      if (burst > 0.0) {
        float rays = ragged(turn * 2.0, jump.x + 0.37);
        much += burst * 1.4 * rays * rays / (0.4 + from * 0.4);
      }
      fade = edge * sqrt(edge) * up;
    }
  }
  gl_FragColor = vec4(film(color, much), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * fade + grain());
  gl_FragColor.a = min(1.0, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * cover);
}`;

/** The glow, then the knot, its flashes and its sparks, in the order they are drawn. */
let shape: THREE.BufferGeometry | undefined;
export function crackleShape(): THREE.BufferGeometry {
  if (shape) return shape;
  const position: number[] = [], part: number[] = [], index: number[] = [];
  /** Eight corners around a circle. Next to a square that leaves out pixels with nothing in them. */
  const round = (kind: number) => {
    const from = position.length / 3;
    for (let i = 0; i < 8; i++) {
      const angle = ((i + 0.5) / 4) * Math.PI;
      position.push(Math.cos(angle) * 1.0824, Math.sin(angle) * 1.0824, 0), part.push(kind, 0, 0, 0);
      if (i > 1) index.push(from, from + i - 1, from + i);
    }
  };
  const ribbon = (steps: number, ...of: [number, number, number, number]) => {
    for (let s = 0; s <= steps; s++) {
      const at = position.length / 3;
      for (const side of [-1, 1]) position.push(side, s / steps, 0), part.push(...of);
      if (s) index.push(at - 2, at - 1, at, at, at - 1, at + 1);
    }
  };
  round(0);
  round(1);
  let own = 0;
  for (const [does, count] of [FLASHES.hug, FLASHES.claw, FLASHES.across, FLASHES.lash].entries()) {
    for (let i = 0; i < count; i++, own++) for (let fork = 0; fork <= (does > 2 ? FLASHES.forks : 0); fork++) ribbon(STEPS, 2, own, fork, does);
  }
  for (let i = 0; i < SPARKS; i++) ribbon(1, 4, i, 0, 0);
  shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  shape.setIndex(index);
  return shape;
}

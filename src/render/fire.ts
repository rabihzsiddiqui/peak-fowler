import * as THREE from 'three';

/*
 * What Ember's fire is made of, both in the hand and in the air. It is drawn like the fire in an animated film: tongues
 * that wave, grow together at the foot and have a clear edge, with a hot sheet of them in front of a red one.
 *
 * Working out noise for every pixel is what makes a flame costly. This one reads its unevenness from one small picture
 * instead, twice for each pixel, and the tongues are plain sums.
 */

const SIZE = 64;
let picture: THREE.DataTexture | undefined;

/** Noise that repeats in both directions. Red and green are soft blotches, large and small, and blue is rounded cells with seams between them. */
export function noise(): THREE.DataTexture {
  if (picture) return picture;
  const data = new Uint8Array(SIZE * SIZE * 4);
  let state = 9;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  /** Smooth hills, so many to each side of the picture. */
  const hills = (count: number) => {
    const heights = Float32Array.from({ length: count * count }, random);
    return (x: number, y: number) => {
      const i = Math.floor(x * count), j = Math.floor(y * count), u = ease(x * count - i), v = ease(y * count - j);
      const at = (a: number, b: number) => heights[(b % count) * count + (a % count)]!;
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
    };
  };
  const cells = 6, middles = Float32Array.from({ length: cells * cells * 2 }, random);
  /** How far it is to the middle of the nearest cell. */
  const cell = (x: number, y: number) => {
    const i = Math.floor(x * cells), j = Math.floor(y * cells);
    let nearest = 9;
    for (let b = j - 1; b <= j + 1; b++) {
      for (let a = i - 1; a <= i + 1; a++) {
        const own = (((b + cells) % cells) * cells + ((a + cells) % cells)) * 2;
        nearest = Math.min(nearest, (a + middles[own]! - x * cells) ** 2 + (b + middles[own + 1]! - y * cells) ** 2);
      }
    }
    return Math.sqrt(nearest);
  };
  const broad = hills(5), rough = hills(11), small = hills(9), fine = hills(20);
  const level = (v: number, least: number, most: number) => Math.min(255, Math.max(0, ((v - least) / (most - least)) * 255));
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = (i % SIZE) / SIZE, y = Math.floor(i / SIZE) / SIZE;
    data[i * 4] = level(broad(x, y) * 0.68 + rough(x, y) * 0.32, 0.12, 0.88);
    data[i * 4 + 1] = level(small(x, y) * 0.65 + fine(x, y) * 0.35, 0.12, 0.88);
    data[i * 4 + 2] = level(cell(x, y), 0, 0.95);
    data[i * 4 + 3] = 255;
  }
  picture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.needsUpdate = true;
  return picture;
}
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** The colour of something this hot: deep red, orange, yellow and almost white. */
export const HOT = /* glsl */ `
vec3 hot(float t) {
  vec3 c = mix(vec3(0.16, 0.006, 0.003), vec3(0.7, 0.03, 0.004), smoothstep(0.0, 0.18, t));
  c = mix(c, vec3(1.0, 0.15, 0.01), smoothstep(0.12, 0.4, t));
  c = mix(c, vec3(1.0, 0.46, 0.05), smoothstep(0.4, 0.7, t));
  return mix(c, vec3(1.0, 0.88, 0.5), smoothstep(0.72, 1.0, t));
}`;

/**
 * Two sheets of tongues that stand on a round foot and end in tips that pinch off, for 'at' from -1 to 1 across and 0 to 1
 * up. 'back' and 'front' come out above 0 inside them. 'leap' is how high they reach, 'torn' how much the wind tears them, and
 * 'dense' how fine their unevenness is along the way up.
 */
export const TONGUES = /* glsl */ `
uniform sampler2D stir;
/** Where the middle of a tongue is at this height, and how wide it is there. They all start from the same round foot and part on the way up. */
vec2 course(float y, float mid, float wide, float tall, float t, float own) {
  float up = y / tall, foot = max(0.0, 1.0 - y * 5.0), body = max(0.0, up - 0.25) * 1.3333;
  float bend = mid * min(1.2, 0.3 + 2.2 * y) + (0.04 + 0.24 * up) * up * sin(up * 5.0 - t * 6.4 + own * 6.2832);
  float width = sqrt(1.0 - foot * foot) * (1.0 - body * sqrt(body));
  // A waist runs up along it and pinches off its tip.
  float waist = abs(fract(up * 0.9 - t * 1.25 + own) - 0.5);
  width *= 1.0 - smoothstep(0.35, 0.9, up) * (1.0 - smoothstep(0.0, 0.16, waist));
  return vec2(bend, width * wide);
}
/** One tongue: more than 0 inside it, and 1 along its middle. */
float tongue(vec2 p, float mid, float wide, float tall, float t, float own) {
  if (p.y < 0.0 || p.y > tall) return -1.0;
  vec2 way = course(p.y, mid, wide, tall, t, own);
  // Where it gets as thin as a hair it is gone, as that would only leave a dotted line.
  return 1.0 - abs(p.x - way.x) / max(0.004, way.y) - max(0.0, 0.035 - way.y) * 28.0;
}
/** The larger of the two, grown together where they meet. */
float join(float a, float b) { float near = max(0.5 - abs(a - b), 0.0); return max(a, b) + near * near * 0.5; }
void tongues(vec2 at, float t, vec3 leap, float torn, float dense, out float back, out float front) {
  vec2 p = vec2(at.x, at.y * 1.04 - 0.02);
  vec3 slow = texture2D(stir, vec2(p.x * 0.12 + 0.2, p.y * 0.3 * dense - t * 0.5)).rgb;
  vec3 lick = texture2D(stir, vec2(p.x * 0.3 + slow.g * 0.2, p.y * 0.36 * dense - t * 0.95)).rgb;
  p.x += (slow.r - 0.5) * 0.7 * p.y;
  back = join(tongue(p, -0.2, 0.56, leap.y, t * 0.9, 0.35), tongue(p, 0.26, 0.5, 0.84 * leap.z, t * 0.95, 0.8));
  front = join(join(tongue(p, 0.04, 0.48, 0.74 * leap.x, t, 0.0), tongue(p, -0.32, 0.32, 0.5 * leap.z, t * 1.1, 0.55)), tongue(p, 0.36, 0.3, 0.46 * leap.y, t * 1.15, 0.2));
  float rough = lick.b * 0.75 + lick.g * 0.4 - 0.4;
  back = min(back, 0.7) - rough * (0.35 + p.y * (0.6 + torn));
  front -= rough * (0.25 + p.y * (0.7 + torn));
}`;

// Turns one daytime HDRI into the two skies of the game: a moonlit night for the castle and a sunset for the Mews.
//   node tools/bake-sky.mjs path/to/sky.exr [width]
// The source is hdri/sky.exr.js in the npm package @pmndrs/assets, which packs HDRIs from Poly Haven at 512x256 (CC0).
// That is far too small to fill a screen, so it only decides where the clouds are and how they catch the light. Their
// edges and finer billows are drawn here, eight times as sharp.
// Film makers shoot night scenes by day in the same way: darker, bluer, and with the sun standing in for the moon.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

// Where the light comes from in each, the same as in src/render/sky.ts.
const MOON = [9, 11, -13], SUN = [6, 8, -14];
const WIDE = Number(process.argv[3] ?? 4096);
// The pictures leave out everything further below the horizon than this share of the whole height. The same as in sky.ts.
const BELOW = 0.46;

const file = readFileSync(process.argv[2]);
// Rows run from the ground up.
const { data, width, height } = new EXRLoader().setDataType(THREE.FloatType).parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
// The sun is too bright for the file, which leaves nonsense in its place.
for (let i = 0; i < data.length; i++) if (!(data[i] >= 0 && data[i] < 1e4)) data[i] = 1e4;
const lum = (i) => data[i * 4] * 0.21 + data[i * 4 + 1] * 0.72 + data[i * 4 + 2] * 0.07;
let sun = 0;
for (let i = 0; i < width * height; i++) if (lum(i) > lum(sun)) sun = i;

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => ((x = clamp((x - a) / (b - a))), x * x * (3 - 2 * x));
const mix = (a, b, t) => a.map((x, c) => x + (b[c] - x) * t);

/** The photo between its points, on a smooth curve through what is around them. Its fine speckle comes from compression, so that is softened away. */
const channels = [0, 1, 2, 3].map((c) => {
  const from = Float32Array.from({ length: width * height }, (_, i) => Math.min(1.9, c < 3 ? data[i * 4 + c] : lum(i)));
  return from.map((_, i) => {
    let sum = 0;
    for (let y = -1; y <= 1; y++) {
      const row = Math.min(height - 1, Math.max(0, Math.floor(i / width) + y)) * width;
      for (let x = -1; x <= 1; x++) sum += from[row + ((i + x + width) % width)] * (2 - Math.abs(x)) * (2 - Math.abs(y));
    }
    return sum / 16;
  });
});
const curve = (t) => [((1 - t) ** 3) / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6];
function photo(x, y, out) {
  const left = Math.floor(x), low = Math.floor(y), across = curve(x - left), up = curve(y - low);
  out.fill(0);
  for (let j = 0; j < 4; j++) {
    const row = Math.min(height - 1, Math.max(0, low + j - 1)) * width;
    for (let i = 0; i < 4; i++) {
      const at = row + ((left + i - 1 + width * 2) % width), share = across[i] * up[j];
      for (let c = 0; c < 4; c++) out[c] += channels[c][at] * share;
    }
  }
}

const random = Float32Array.from({ length: 65536 }, ((seed) => () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1)(77));
/** Soft random hills from -1 to 1. */
function hills(x, y) {
  const left = Math.floor(x), low = Math.floor(y), u = x - left, v = y - low;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const at = (i, j) => random[(((low + j) & 255) << 8) | ((left + i) & 255)];
  const bottom = at(0, 0) + (at(1, 0) - at(0, 0)) * a, top = at(0, 1) + (at(1, 1) - at(0, 1)) * a;
  return bottom + (top - bottom) * b;
}
function billows(x, y, octaves) {
  let sum = 0;
  // Each layer is turned a little, so that no grid shows.
  for (let k = 0, strength = 0.5; k < octaves; k++, strength *= 0.55) {
    sum += hills(x, y) * strength;
    [x, y] = [x * 1.62 - y * 1.18 + 17.3, x * 1.18 + y * 1.62 + 5.1];
  }
  return sum;
}

/** `color` gets the sky's own light and color at a point, how far up it is and how close to the light, and gives its new color. */
function bake(name, light, ground, color) {
  const length = Math.hypot(...light), top = height / 2, tall = Math.round((WIDE / 2) * (1 - BELOW)), scale = WIDE / width;
  const shift = (sun % width) - Math.round((Math.atan2(light[2], light[0]) / (Math.PI * 2) + 0.5) * width);
  // Both lights hang lower than this sun did, so the sky is squeezed below them and stretched above.
  const up = (Math.asin(light[1] / length) / Math.PI) * height, was = Math.floor(sun / width) + 0.5 - top;
  const source = (y) => (y < 0 ? y : y < up ? (y * was) / up : was + ((y - up) * (top - was)) / (top - up));
  const out = Buffer.alloc(WIDE * tall * 3), seen = new Float32Array(4), own = [0, 0, 0];
  for (let row = 0; row < tall; row++) {
    const lift = (0.5 - (row + 0.5) / (WIDE / 2)) * Math.PI, high = Math.sin(lift), flat = Math.cos(lift);
    const line = source(top - (row + 0.5) / scale) + top - 0.5;
    for (let x = 0; x < WIDE; x++) {
      const turn = ((x + 0.5) / WIDE - 0.5) * Math.PI * 2, dx = flat * Math.cos(turn), dz = flat * Math.sin(turn);
      // Clouds lie in a layer overhead, so their billows get smaller towards the horizon.
      const far = 9 / (Math.max(0, high) + 0.3), px = dx * far, pz = dz * far;
      const bend = billows(px, pz, 6), sway = billows(px + 90, pz - 40, 6);
      photo((x + 0.5) / scale - 0.5 + shift + width + bend * 3.2, line + sway * 2.4, seen);
      const fine = billows(px * 2.1 + 31, pz * 2.1 + 77, 6);
      // Clear air stays clear. Most of the detail belongs where a cloud thins out.
      const cloud = smooth(0.45, 0.95, seen[0] / Math.max(1e-4, seen[2])), detail = 1 + fine * 0.55 * cloud * (1.25 - 0.7 * cloud);
      for (let c = 0; c < 3; c++) own[c] = seen[c] * detail;
      const facing = (dx * light[0] + dz * light[2] + high * light[1]) / length;
      const sky = color({ own, bright: seen[3] * detail, up: Math.max(0, high), near: Math.acos(Math.min(1, facing)) });
      const value = mix(ground, sky, smooth(-0.02, 0.1, high));
      // Kept as a square root, so that 8 bits are enough. The game multiplies it by 4. A little noise hides the steps that are left.
      for (let c = 0; c < 3; c++) out[(row * WIDE + x) * 3 + c] = Math.min(255, Math.max(0, Math.round(clamp(value[c] / 4) ** (1 / 2.2) * 255 + random[(row * 251 + x * 7 + c * 31) & 65535] * 0.4)));
    }
  }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${WIDE}x${tall}`, '-i', '-', '-quality', '97', '-compression_level', '6', `src/assets/sky/${name}.webp`], { input: out });
}

const TINT = [0.42, 0.56, 1];
// Clouds stand out more at night.
bake('night', MOON, [0.016, 0.017, 0.026], ({ own, bright }) => own.map((x, c) => bright ** 1.7 * TINT[c] * (0.5 + 0.5 * Math.min(1.6, x / Math.max(1e-4, bright))) * 0.5));

bake('dusk', SUN, [0.07, 0.035, 0.018], ({ own, bright, up, near }) => {
  let air = up < 0.35 ? mix([1.25, 0.56, 0.13], [0.52, 0.25, 0.085], up / 0.35) : mix([0.52, 0.25, 0.085], [0.17, 0.095, 0.07], clamp((up - 0.35) / 0.65));
  const glow = Math.exp(-near * 2.6);
  air = air.map((x, c) => x * (0.62 + 0.38 * Math.exp(-near)) + [2, 1.05, 0.3][c] * glow);
  // Clouds are the parts that are not blue. They burn on the side of the sun and are dark elsewhere.
  const cloud = smooth(0.5, 0.92, own[0] / Math.max(1e-4, own[2]));
  const lit = 1.15 * (1 - Math.exp(-Math.max(0, bright - 0.25) * (0.35 + 1.3 * Math.exp(-near * 1.1)) * 1.15));
  return mix(air, mix([0.2, 0.105, 0.075], [2.3, 0.95, 0.3], clamp(lit)), cloud * 0.75);
});

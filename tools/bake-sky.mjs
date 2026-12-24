// Turns one daytime HDRI into the two skies of the game: a moonlit night for the castle and a sunset for the Mews.
//   node tools/bake-sky.mjs path/to/sky.exr
// The source is hdri/sky.exr.js in the npm package @pmndrs/assets, which packs HDRIs from Poly Haven at 512x256 (CC0).
// Film makers shoot night scenes by day in the same way: darker, bluer, and with the sun standing in for the moon.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

// Where the light comes from in each, the same as in src/render/sky.ts.
const MOON = [9, 11, -13], SUN = [6, 8, -14];

const file = readFileSync(process.argv[2]);
// Rows run from the ground up.
const { data, width, height } = new EXRLoader().setDataType(THREE.FloatType).parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
for (let i = 0; i < data.length; i++) if (!(data[i] < 1e4)) data[i] = 1e4;
const lum = (i) => data[i * 4] * 0.21 + data[i * 4 + 1] * 0.72 + data[i * 4 + 2] * 0.07;
let sun = 0;
for (let i = 0; i < width * height; i++) if (lum(i) > lum(sun)) sun = i;

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => ((x = clamp((x - a) / (b - a))), x * x * (3 - 2 * x));
const mix = (a, b, t) => a.map((x, c) => x + (b[c] - x) * t);

/** `color` gets the sky's own light and color at a point, how far up it is and how close to the light, and gives its new color. */
function bake(name, light, ground, color) {
  const length = Math.hypot(...light), top = height / 2;
  const shift = (sun % width) - Math.round((Math.atan2(light[2], light[0]) / (Math.PI * 2) + 0.5) * width);
  // Both lights hang lower than this sun did, so the sky is squeezed below them and stretched above.
  const up = (Math.asin(light[1] / length) / Math.PI) * height, was = Math.floor(sun / width) + 0.5 - top;
  const source = (y) => (y < 0 ? y : y < up ? (y * was) / up : was + ((y - up) * (top - was)) / (top - up));
  const out = Buffer.alloc(width * height * 3);
  for (let row = 0; row < height; row++) {
    const lift = ((height - 0.5 - row) / height - 0.5) * Math.PI;
    const line = Math.max(0, Math.min(height - 1.001, source(top - 0.5 - row) + top - 0.5)), low = Math.floor(line), part = line - low;
    for (let x = 0; x < width; x++) {
      const column = (x + shift + width) % width, turn = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const at = (of) => of(low * width + column) * (1 - part) + of((low + 1) * width + column) * part;
      const own = [0, 1, 2].map((c) => at((i) => Math.min(1.9, data[i * 4 + c])));
      const facing = (Math.cos(lift) * (Math.cos(turn) * light[0] + Math.sin(turn) * light[2]) + Math.sin(lift) * light[1]) / length;
      const sky = color({ own, bright: at((i) => Math.min(1.9, lum(i))), up: Math.max(0, Math.sin(lift)), near: Math.acos(Math.min(1, facing)) });
      const value = mix(ground, sky, smooth(-0.02, 0.1, Math.sin(lift)));
      // Kept as a square root, so that a small picture with 8 bits is enough. The game multiplies it by 4.
      for (let c = 0; c < 3; c++) out[(row * width + x) * 3 + c] = clamp(value[c] / 4) ** (1 / 2.2) * 255;
    }
  }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', '-', '-quality', '90', `src/assets/sky/${name}.webp`], { input: out });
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
  const lit = clamp(bright - 0.25) * (0.35 + 1.3 * Math.exp(-near * 1.1));
  return mix(air, mix([0.2, 0.105, 0.075], [2.3, 0.95, 0.3], clamp(lit)), cloud * 0.75);
});

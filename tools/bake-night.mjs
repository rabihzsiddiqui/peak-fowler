// Turns a daytime HDRI into the moonlit sky that the game's metal, gems and wet stone reflect.
//   node tools/bake-night.mjs path/to/sky.exr
// The source is "Kloofendal 48d Partly Cloudy" from Poly Haven (CC0), as packed at 512x256 in @pmndrs/assets (hdri/sky).
// Film makers shoot night scenes by day in the same way: darker, bluer, and with the sun standing in for the moon.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const MOON = [9, 11, -13]; // the same as in src/render/scenery.ts
const GROUND = [0.016, 0.017, 0.026];
const TINT = [0.42, 0.56, 1];

const file = readFileSync(process.argv[2]);
// Rows run from the ground up.
const { data, width, height } = new EXRLoader().setDataType(THREE.FloatType).parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
for (let i = 0; i < data.length; i++) if (!(data[i] < 1e4)) data[i] = 1e4;
const lum = (i) => data[i * 4] * 0.21 + data[i * 4 + 1] * 0.72 + data[i * 4 + 2] * 0.07;
let sun = 0;
for (let i = 0; i < width * height; i++) if (lum(i) > lum(sun)) sun = i;
const shift = (sun % width) - Math.round((Math.atan2(MOON[2], MOON[0]) / (Math.PI * 2) + 0.5) * width);
// The moon hangs lower than this sun did, so the sky is squeezed below it and stretched above.
const moonUp = (Math.asin(MOON[1] / Math.hypot(...MOON)) / Math.PI) * height, sunUp = Math.floor(sun / width) + 0.5 - height / 2, top = height / 2;
const source = (up) => (up < 0 ? up : up < moonUp ? (up * sunUp) / moonUp : sunUp + ((up - moonUp) * (top - sunUp)) / (top - moonUp));

const out = Buffer.alloc(width * height * 3);
const smooth = (a, b, x) => ((x = Math.min(1, Math.max(0, (x - a) / (b - a)))), x * x * (3 - 2 * x));
for (let row = 0; row < height; row++) {
  const sky = smooth(-0.02, 0.1, Math.sin(((height - 0.5 - row) / height - 0.5) * Math.PI));
  for (let x = 0; x < width; x++) {
    const column = (x + shift + width) % width, line = Math.max(0, Math.min(height - 1.001, source(top - 0.5 - row) + top - 0.5));
    const low = Math.floor(line), part = line - low;
    const at = (of) => of(low * width + column) * (1 - part) + of((low + 1) * width + column) * part;
    // Clouds stand out more at night, and the sun is far too bright to be a moon.
    const bright = at((i) => Math.min(1.9, lum(i))), light = bright ** 1.7;
    for (let c = 0; c < 3; c++) {
      const own = at((i) => Math.min(1.9, data[i * 4 + c])) / Math.max(1e-4, bright);
      const value = GROUND[c] + (light * TINT[c] * (0.5 + 0.5 * Math.min(1.6, own)) * 0.5 - GROUND[c]) * sky;
      // Kept as a square root, so that a small picture with 8 bits is enough. The game multiplies it by 4.
      out[(row * width + x) * 3 + c] = Math.min(255, Math.max(0, value / 4) ** (1 / 2.2) * 255);
    }
  }
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', '-', '-quality', '88', 'src/assets/night/sky.webp'], { input: out });

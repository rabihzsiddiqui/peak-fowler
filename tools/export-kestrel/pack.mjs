// Makes kestrel_joined.glb light enough for a web page. Three.js loads the result with its plain GLTFLoader.
//   npm install --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 sharp
//   node tools/export-kestrel/pack.mjs kestrel_joined.glb kestrel.glb
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('Pass the file to read and the file to write');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), file = await io.read(from);

await file.transform(
  resample({ tolerance: 1e-3 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^(?!normalTexture)/, quality: 90, effort: 6 }),
  // Slopes show every flaw, so they are kept finer.
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /normalTexture/, quality: 94, effort: 6 }),
  dedup(),
  prune({ keepLeaves: true }),
  // Her size as a whole sets the steps, so that she keeps one skeleton and seams stay shut.
  quantize({ quantizationVolume: 'scene', quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }),
);
await io.write(to, file);
console.log(`${(statSync(from).size / 1e6).toFixed(1)} MB became ${(statSync(to).size / 1e6).toFixed(1)} MB`);

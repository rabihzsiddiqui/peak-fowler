import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { buildModel } from './model';
import { recordMoves } from './moves';

// Saves Kestrel as kestrel_export.glb, for Blender and Unreal. Run `npm run dev` and open /tools/export-kestrel/.
// It is not part of the game, and `npm run build` leaves it out.

interface Json {
  nodes: { name?: string; skin?: number; mesh?: number }[];
  skins: unknown[];
  meshes: { name?: string; primitives: { targets?: unknown }[] }[];
  materials: { name: string; normalTexture?: { index: number }; pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
  textures: { source: number }[];
  images: { name?: string }[];
}

/**
 * Three.js writes a skin for every mesh. They are all the same one, and sharing it gives other programs a single skeleton.
 * It also leaves meshes and pictures without names.
 */
const tidy = (writer: unknown) => ({
  afterParse() {
    const { json } = writer as { json: Json };
    for (const node of json.nodes) {
      if (node.skin !== undefined) node.skin = 0;
      if (node.mesh === undefined) continue;
      const mesh = json.meshes[node.mesh]!;
      mesh.name = node.name;
      // Blender makes an extra empty object for a mesh whose face shapes are animated. This leaves the plain name to the mesh.
      if (mesh.primitives[0]!.targets) node.name += '_Shapes';
    }
    json.skins.length = 1;
    for (const { name, normalTexture, pbrMetallicRoughness } of json.materials) {
      const call = (texture: { index: number } | undefined, kind: string) => { if (texture) json.images[json.textures[texture.index]!.source]!.name = `${name.replace('M_', 'T_')}_${kind}`; };
      call(pbrMetallicRoughness?.baseColorTexture, 'BaseColor');
      call(normalTexture, 'Normal');
    }
  },
});

async function build(): Promise<{ file: ArrayBuffer; report: string }> {
  const { model, meshes, bones } = buildModel();
  const animations = recordMoves(meshes);
  const file = (await new GLTFExporter().register(tidy as never).parseAsync(model, { binary: true, animations, onlyVisible: false })) as ArrayBuffer;

  const box = new THREE.Box3();
  for (const { geometry } of meshes) box.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute));
  const count = (geometry: THREE.BufferGeometry) => (geometry.getIndex()?.count ?? geometry.getAttribute('position').count) / 3;
  const report = [
    `${(file.byteLength / 1e6).toFixed(1)} MB, ${(box.max.y - box.min.y).toFixed(3)} m tall, ${bones.length} bones, ${meshes.reduce((sum, { geometry }) => sum + count(geometry), 0)} triangles`,
    '', 'Meshes:',
    ...meshes.map(({ name, geometry, material, morphTargetDictionary }) => `  ${name}: ${count(geometry)} triangles, ${(material as THREE.Material).name}${morphTargetDictionary ? `, face shapes ${Object.keys(morphTargetDictionary).join(' ')}` : ''}`),
    '', 'Animations:',
    ...animations.map(({ name, duration }) => `  ${name}: ${duration.toFixed(2)} s`),
  ].join('\n');
  return { file, report };
}

const button = document.querySelector<HTMLButtonElement>('#save')!, text = document.querySelector('#report')!;
try {
  const { file, report } = await build();
  text.textContent = report;
  button.disabled = false;
  button.onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([file], { type: 'model/gltf-binary' }));
    link.download = 'kestrel_export.glb';
    link.click();
    URL.revokeObjectURL(link.href);
  };
} catch (error) {
  text.textContent = `It didn't work: ${error}`;
  throw error;
}

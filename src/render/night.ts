import * as THREE from 'three';
import picture from '../assets/night/sky.webp?inline';

// A photographed sky, turned into a moonlit night by tools/bake-night.mjs. Its brightness is stored as a share of
// `BRIGHTEST`, which lets a picture of a few kilobytes do the work of an HDRI.
const BRIGHTEST = 4;

let photo: THREE.Texture | undefined;

export async function loadNight(): Promise<void> {
  photo = await new THREE.TextureLoader().loadAsync(picture);
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.wrapS = THREE.RepeatWrapping;
}

/** The night outlives every game. */
export const isNight = (texture: THREE.Texture | null | undefined) => !!texture && texture === photo;

/** A sphere with the photographed sky on its inside, lined up with the moon. */
export function nightDome(radius: number, brightness = 1): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
  if (!photo) throw new Error('Call loadNight first');
  const geometry = new THREE.SphereGeometry(radius, 48, 24);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  const material = new THREE.MeshBasicMaterial({ map: photo, side: THREE.BackSide, fog: false });
  material.color.setScalar(BRIGHTEST * brightness);
  return new THREE.Mesh(geometry, material);
}

/** What gold, gems and wet stone reflect: the night sky, with the moon in it and the glow of a fire opposite. */
export function nightReflections(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  scene.add(nightDome(50));
  const patch = (color: number, strength: number, x: number, y: number, z: number, size: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  patch(0xd6e0ff, 9, 5, 6, -7, 1.7);
  patch(0xffc58a, 4, -6, 2, 6, 1.7);
  patch(0x7a55ff, 2.5, 7, 0, 5, 1.6);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(scene, 0.01).texture;
  generator.dispose();
  discardAll(scene);
  return texture;
}

function discardAll(scene: THREE.Scene): void {
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    object.material.dispose();
  });
}

import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';

export const GOLD = 0xb98a45;
export const LEATHER = 0x4a3230;
export const BONE = 0xd8cfc0;
export const STONE = 0x6d6f80;

export const SPELL_COLOURS: Record<SpellId, number> = { bolt: 0x5fa8ff, ember: 0xff7a35, ray: 0xc9b6ff };
/** You, then each opponent. */
export const PLAYER_COLOURS = [0x2a3fc4, 0x8f2f33, 0x4d6b3a, 0x8a6a2f];

/** The main character's colours. Her bird form shares them. */
export const HERO = {
  skin: 0xecd0c4,
  hair: 0x2c5fd6,
  hairLight: 0x5b93f5,
  blue: 0x2032b4,
  navy: 0x10174f,
  white: 0xdcd9e6,
  silver: 0x98a4d2,
  violet: 0x55249f,
  gold: 0xc79a55,
  gem: 0x2f6bff,
};
export const SKIN: Record<HunterId, number> = { kestrel: HERO.skin, tusk: 0x8d5a3b };

interface Look {
  map?: THREE.Texture;
  /** Hard facets instead of smooth shading. */
  flat?: boolean;
  roughness?: number;
  metalness?: number;
  glow?: number;
  doubleSided?: boolean;
  rim?: number;
}

/** The surface everything shares: lit by the moon, with a cold edge of light that lifts shapes off the dark. */
export function surface(color: number, look: Look = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color,
    map: look.map ?? null,
    flatShading: look.flat ?? false,
    roughness: look.roughness ?? 0.7,
    metalness: look.metalness ?? 0,
    emissive: look.glow === undefined ? 0 : color,
    emissiveIntensity: look.glow ?? 0,
    side: look.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  const rim = (look.rim ?? 0.5).toFixed(2);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
      totalEmissiveRadiance += vec3(0.16, 0.26, 0.7) * edge * edge * edge * ${rim};`,
    );
  };
  material.customProgramCacheKey = () => `rim${rim}`;
  return material;
}

/** A faceted, shadow-casting mesh, for props and creatures. */
export function carved(geometry: THREE.BufferGeometry, color: number, look: Look = {}): THREE.Mesh {
  return shaded(new THREE.Mesh(geometry, surface(color, { flat: true, rim: 1.1, ...look })));
}

export function shaded<T extends THREE.Mesh>(mesh: T): T {
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

let halo: THREE.Texture | undefined;

/** A soft light that always faces the camera. It stands in for the glow a real light has in dark air. */
export function glowSprite(color: number, size: number, strength = 1): THREE.Sprite {
  if (!halo) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const fade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgb(255 255 255 / 1)');
    fade.addColorStop(0.25, 'rgb(255 255 255 / 0.45)');
    fade.addColorStop(1, 'rgb(255 255 255 / 0)');
    c.fillStyle = fade;
    c.fillRect(0, 0, 64, 64);
    halo = new THREE.CanvasTexture(canvas);
  }
  const material = new THREE.SpriteMaterial({
    map: halo, color, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(size);
  return sprite;
}

/** The halo is shared between games, so it must outlive any one of them. */
export const isShared = (texture: THREE.Texture | null | undefined) => texture === halo;

/** A tapered tube along z. `front` is the radius at the end facing forward (-z). */
export const tube = (back: number, front: number, length: number, z = 0, sides = 8) =>
  new THREE.CylinderGeometry(front, back, length, sides).rotateX(-Math.PI / 2).translate(0, 0, z);

export const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** A picture painted in code. */
export function painted(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

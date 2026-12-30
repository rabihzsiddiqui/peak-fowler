import * as THREE from 'three';
import duskPicture from '../assets/sky/dusk.webp?inline';
import nightPicture from '../assets/sky/night.webp?inline';
import type { Theme } from '../sim/room';
import { glowSprite } from './palette';
import { scatter } from './scatter';

// The time of day in each arena: a photographed sky, recoloured by tools/bake-sky.mjs, and the light that goes with it.

/** The pictures hold brightness as a share of this, which lets a few kilobytes do the work of an HDRI. */
const BRIGHTEST = 4;
/** The pictures begin this share of the way up from straight down, just below the horizon. The rest is never seen. */
const BELOW = 0.46;

export interface Sky {
  picture: string;
  /** Where the main light comes from. The pictures are lined up with it. */
  from: THREE.Vector3;
  light: { color: number; strength: number };
  /** Soft light from above and below, with reflections and without them. */
  glow: { above: number; below: number; strength: number; alone: number };
  /** What the lit ground throws back up, on the undersides of bridges and ledges. */
  bounce: number;
  /** Faint light from the side away from the sun or moon, so that shapes never go flat. */
  fill: { color: number; strength: number };
  /** The edge of light around hunters and props, as red, green and blue. */
  rim: [number, number, number];
  /** A touch of colour in the reflections, from the side. */
  glint: number;
  /** Everything fades to this colour with distance. */
  haze: { color: number; thickness: number };
  /** The banks of fog beyond the walls: their colour, and where the sun or moon shines into them. */
  bank: { low: number; lit: number };
  /** How strong the light of a spell in someone's hand has to be to show under it. */
  spells: number;
}

export const SKIES: Record<Theme, Sky> = {
  castle: {
    picture: nightPicture,
    from: new THREE.Vector3(9, 11, -13),
    light: { color: 0xccd6f5, strength: 2.6 },
    glow: { above: 0x9aa3cc, below: 0x3a2f3d, strength: 1.05, alone: 1.7 },
    bounce: 0x5c6288,
    fill: { color: 0xffc9a3, strength: 0.8 },
    rim: [0.16, 0.26, 0.7],
    glint: 0x7a55ff,
    haze: { color: 0x12142b, thickness: 0.016 },
    bank: { low: 0x3b478c, lit: 0x9fb0f4 },
    spells: 1.5,
  },
  mews: {
    picture: duskPicture,
    from: new THREE.Vector3(6, 8, -14),
    light: { color: 0xffac58, strength: 9 },
    glow: { above: 0xc08a5c, below: 0x3b2016, strength: 0.85, alone: 1.5 },
    bounce: 0x7a4a2c,
    fill: { color: 0xc58a78, strength: 0.5 },
    rim: [0.55, 0.3, 0.13],
    glint: 0xc4604a,
    haze: { color: 0x5a3c1c, thickness: 0.017 },
    bank: { low: 0xa87443, lit: 0xffd088 },
    spells: 1,
  },
};

/** A colour for shaders that mix it in at the very end, when colours are already as the screen shows them. */
export const shownAs = (color: number) => new THREE.Color(color).convertLinearToSRGB();

const photos = new Map<string, THREE.Texture>();

export async function loadSkies(): Promise<void> {
  const loader = new THREE.TextureLoader();
  for (const [picture, photo] of await Promise.all(Object.values(SKIES).map(async ({ picture }) => [picture, await loader.loadAsync(picture)] as const))) {
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.wrapS = THREE.RepeatWrapping;
    photos.set(picture, photo);
  }
}

/** The skies outlive every game. */
export const isSky = (texture: THREE.Texture | null | undefined) => !!texture && [...photos.values()].includes(texture);

/** A sphere with a photographed sky on its inside. */
function dome({ picture }: Sky, radius: number, brightness = 1): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
  const map = photos.get(picture);
  if (!map) throw new Error('Call loadSkies first');
  const geometry = new THREE.SphereGeometry(radius, 48, 24);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), (uv.getY(i) - BELOW) / (1 - BELOW));
  const material = new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, dithering: true });
  material.color.setScalar(BRIGHTEST * brightness);
  return new THREE.Mesh(geometry, material);
}

/** What gold, gems and wet stone reflect: the sky, the sun or moon in it, and the glow of a fire opposite. */
export function reflections(renderer: THREE.WebGLRenderer, theme: Theme): THREE.Texture {
  const look = SKIES[theme], scene = new THREE.Scene();
  scene.add(dome(look, 50));
  const patch = (color: number, strength: number, at: THREE.Vector3, size: number) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) }));
    mesh.position.copy(at).setLength(10);
    scene.add(mesh);
  };
  patch(look.light.color, 9, look.from, 1.6);
  patch(0xffc58a, 4, new THREE.Vector3(-6, 2, 6), 1.9);
  patch(look.glint, 2.5, new THREE.Vector3(7, 0, 5), 1.8);
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(scene, 0.01);
  generator.dispose();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    object.material.dispose();
  });
  return texture;
}

/** The sky as seen from the arena. */
export const skyOver = (theme: Theme): THREE.Group => (theme === 'mews' ? sunset(SKIES.mews) : moonlight(SKIES.castle));

/** Violet at the horizon and almost black above, with stars, clouds and a large moon. */
function moonlight(look: Sky): THREE.Group {
  const group = new THREE.Group();
  const geometry = new THREE.SphereGeometry(180, 32, 24);
  const pos = geometry.getAttribute('position');
  const colors: number[] = [];
  const low = new THREE.Color(look.haze.color), middle = new THREE.Color(0x19163c), high = new THREE.Color(0x04050c);
  for (let i = 0; i < pos.count; i++) {
    const height = Math.max(0, pos.getY(i) / 180);
    const color = height < 0.2 ? low.clone().lerp(middle, height * 5) : middle.clone().lerp(high, Math.min(1, (height - 0.2) * 1.8));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, dithering: true })));
  const clouds = dome(look, 176, 0.22);
  Object.assign(clouds.material, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  group.add(clouds);

  const random = scatter(101);
  const stars: number[] = [];
  for (let i = 0; i < 500; i++) {
    const angle = random() * Math.PI * 2, height = 0.16 + random() * 0.84, flat = Math.sqrt(1 - height * height);
    stars.push(Math.cos(angle) * flat * 172, height * 172, Math.sin(angle) * flat * 172);
  }
  const dots = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  group.add(new THREE.Points(dots, new THREE.PointsMaterial({ color: 0xaebcff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7, fog: false })));
  group.add(disc(look, 9.5, 0xdfe6ff), halo(look, 0x4a5cd0, 62, 0.5));
  return group;
}

/** Amber haze with the sun low in it, and clouds that burn on one side. */
function sunset(look: Sky): THREE.Group {
  return new THREE.Group().add(dome(look, 180, 0.5), disc(look, 7.5, 0xfff0c8), halo(look, 0xff9a3c, 50, 0.75), halo(look, 0xb85a1c, 120, 0.5));
}

function disc(look: Sky, size: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(size, 48), new THREE.MeshBasicMaterial({ color, fog: false }));
  mesh.position.copy(look.from).setLength(165);
  mesh.lookAt(0, 0, 0);
  return mesh;
}

function halo(look: Sky, color: number, size: number, strength: number): THREE.Sprite {
  const glow = glowSprite(color, size, strength);
  glow.position.copy(look.from).setLength(112);
  return glow;
}

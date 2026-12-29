import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';

export const GOLD = 0xb98a45;
export const LEATHER = 0x4a3230;

export const SPELL_COLOURS: Record<SpellId, number> = { bolt: 0x5fa8ff, ember: 0xff7a35, ray: 0xffe552 };
/** What Kestrel's Bolt turns to when it overcharges. Deeper than Ray, so the two are easy to tell apart. */
export const OVERCHARGED = 0xffb01c;
const yellow = new THREE.Color(OVERCHARGED);
/** Whether a hunter holds their own spell at its very strongest: Kestrel's overcharged Bolt, or Tusk's full Ember. */
export const atPeak = (p: Player) => p.over >= 1 || (p.hunter === 'tusk' && p.spell === 'ember' && p.charge >= 1);
/** The colour of the magic in a player's hand. It warms as an overcharge nears, then turns all at once. */
export const magicColour = (p: Player, out: THREE.Color) => out.set(SPELL_COLOURS[p.spell]).lerp(yellow, p.spell === 'ember' ? (atPeak(p) ? 0.5 : 0) : p.over < 1 ? p.over * 0.4 : 1);

/** What sets one player's looks apart from another's of the same hunter. */
export interface Skin {
  /** Kestrel's blues are turned into this colour, and Tusk's straps and skirt are dyed in it. Without one, hers stay blue. */
  dye?: number;
  /** Whether Tusk's hide and mane are pale. */
  pale?: boolean;
  /** The deeper and the lighter colour of their magic: the bird's seeds, and the light that a defeated body turns into. */
  deep: THREE.Color;
  light: THREE.Color;
}
const magic = (deep: number, light: number) => ({ deep: new THREE.Color(deep), light: new THREE.Color(light) });
/** Each hunter as designed, then in their other colours: Hawk's russet, and Ivory. */
const SKINS: Record<HunterId, [Skin, Skin]> = {
  kestrel: [magic(0x7a2cff, 0x62b8ff), { dye: 0xa3441a, ...magic(0xff4a12, 0xffb070) }],
  tusk: [{ dye: 0x1f2f7c, ...magic(0xff5a10, 0xff8422) }, { dye: 0x17604c, pale: true, ...magic(0x5fd8a8, 0xffeccb) }],
};
export const skinOf = (p: Player): Skin => SKINS[p.hunter][p.alternate ? 1 : 0];

/** The main character's colours. Her bird form shares them. */
export const HERO = {
  skin: 0xeebfac,
  hair: 0x2c5fd6,
  hairLight: 0x5b93f5,
  hairEnds: 0x3fb2ee,
  blue: 0x2032b4,
  navy: 0x10174f,
  white: 0xdcd9e6,
  /** The pale cloth of her dress, warmer than her white. */
  ivory: 0xe4dbd2,
  silver: 0x98a4d2,
  violet: 0x4d289a,
  gold: 0xc79a55,
  gem: 0x2f6bff,
};
export interface Dyes {
  blue: number;
  navy: number;
  violet: number;
  /** Where the cape's tails lighten. */
  bright: number;
}

/** The dyes in Kestrel's clothes: her own blues, or the same range of shades around her alternate colour. */
export function dyes(cloth?: number): Dyes {
  if (cloth === undefined) return { blue: HERO.blue, navy: HERO.navy, violet: HERO.violet, bright: 0x6d3fca };
  const shade = (hue: number, saturation: number, lightness: number) => new THREE.Color(cloth).offsetHSL(hue, saturation, lightness).getHex();
  return { blue: shade(0, 0.12, 0), navy: shade(0, 0.05, -0.17), violet: shade(-0.03, 0.1, -0.08), bright: shade(0.02, 0.1, 0.06) };
}

const from = { h: 0, s: 0, l: 0 }, to = { h: 0, s: 0, l: 0 };
/** Turns Kestrel's blues into the same shades of her alternate colour. Warm colours, such as skin and gold, stay. */
export function rehue(color: THREE.Color, cloth?: number): THREE.Color {
  if (cloth === undefined) return color;
  color.getHSL(from, THREE.SRGBColorSpace);
  if (from.h < 0.5 || from.h > 0.8) return color;
  tint.set(cloth).getHSL(to, THREE.SRGBColorSpace);
  // Blue looks darker than other hues of the same lightness, and green the brightest, so they come down to match.
  const lightness = 0.9 - 0.2 * Math.max(0, 1 - Math.abs(to.h - 0.3) / 0.2);
  return color.setHSL((to.h + (from.h - BLUE_HUE) * 0.4 + 1) % 1, from.s * Math.min(1, 0.4 + to.s), from.l * lightness, THREE.SRGBColorSpace);
}
const BLUE_HUE = 0.62;
const tint = new THREE.Color();

/** A copy of a shape with every colour stored in it changed. */
export function recoloured(shape: THREE.BufferGeometry, change: (color: THREE.Color) => void): THREE.BufferGeometry {
  const copy = shape.clone(), colors = copy.getAttribute('color'), color = new THREE.Color();
  for (let i = 0; i < colors.count; i++) {
    change(color.fromBufferAttribute(colors, i));
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  return copy;
}

/** Tusk's colours that are not stored in his model. */
export const BRUTE = { skin: 0x88624a, gold: 0xc08a3a, ember: 0xff7a2a };
export const SKIN: Record<HunterId, number> = { kestrel: HERO.skin, tusk: BRUTE.skin };

export interface Look {
  map?: THREE.Texture;
  /** Which way the surface faces, for seams and other detail too fine to build. */
  facing?: THREE.Texture;
  /** Hard facets instead of smooth shading. */
  flat?: boolean;
  roughness?: number;
  metalness?: number;
  glow?: number;
  doubleSided?: boolean;
  rim?: number;
  /** For a shape that wraps round its own middle: how much light is left on its inside. */
  inside?: number;
  /** For cloth whose triangles all face outwards: tells its inside from its outside more cleanly, and keeps sharp folds from going black or glowing. */
  outward?: boolean;
  /** Uses the colours stored in the shape, dyed with the surface's own. */
  coloured?: boolean;
  /** Fine threads, for surfaces that have `facing`: how many times the weave repeats over the picture in each direction, and how much it shows. */
  weave?: { repeat: [number, number]; strength: number };
  /**
   * Fine grain for hide, fur and stone: how strong it is, how many specks there are to a metre in each direction, and how far they
   * sink for every metre towards the back, as fur does. `flat` leaves more of it to the colour and less to the shape, from 0 to 1.
   */
  grain?: { strength: number; scale: [number, number, number]; lean?: number; flat?: number };
  /** For the layers of her skirt, and for what is under it: see `ORDER`. */
  lies?: keyof typeof ORDER;
}

/**
 * Layers of cloth cross where they fold sharply, and a quick leg can come through them. The graphics card is told a slightly
 * different depth, in metres, so that they still cover each other in the right order. Nothing else about them changes.
 */
const ORDER = {
  /**
   * An outer layer is nearer when it is seen from outside, and further from inside. Every point of the shape has its `layer`, and
   * outside is away from the middle of her at rest. What isn't cloth has no layers, which counts as zero.
   */
  over: `#ifdef USE_SKINNING
        nearer = layer * 0.004 * clamp(-4.0 * dot(normalize(normalMatrix * (skinMatrix * vec4(position.x, 0.0, position.z, 0.0)).xyz), normalize(mvPosition.xyz)), -1.0, 1.0);
        #endif`,
  /** Her thighs, from under the waist almost to the knees, by where they are at rest. */
  under: 'nearer = -0.04 * smoothstep(0.64, 0.76, position.y) * (1.0 - smoothstep(0.93, 1.0, position.y)) * step(abs(position.x), 0.25);',
};

const GRAIN = `
varying vec3 vRest;
float speck(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
/** Soft blotches from 0 to 1 in x, and which way they rise in yzw. */
vec4 blotch(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), rise = 6.0 * f * (1.0 - f);
  float a = speck(i), b = speck(i + vec3(1, 0, 0)), c = speck(i + vec3(0, 1, 0)), d = speck(i + vec3(1, 1, 0));
  float e = speck(i + vec3(0, 0, 1)), g = speck(i + vec3(1, 0, 1)), h = speck(i + vec3(0, 1, 1)), k = speck(i + vec3(1, 1, 1));
  float x = b - a, y = c - a, z = e - a, xy = a - b - c + d, yz = a - c - e + h, zx = a - b - e + g, all = b + c - a - d + e - g - h + k;
  return vec4(a + x * u.x + y * u.y + z * u.z + xy * u.x * u.y + yz * u.y * u.z + zx * u.z * u.x + all * u.x * u.y * u.z,
    rise * vec3(x + xy * u.y + zx * u.z + all * u.y * u.z, y + yz * u.z + xy * u.x + all * u.z * u.x, z + zx * u.x + yz * u.y + all * u.x * u.y));
}`;

/** The thin edge of light around everything, in the colour of the sky. One for all surfaces, set by the view. */
export const RIM = { value: new THREE.Color() };

/** Where cloth folds over sharply, its smooth normals can point away from the eye and go black. This turns them back. */
const TOWARDS = `float away = dot(normal, normalize(vViewPosition));
      normal = normalize(normal + normalize(vViewPosition) * max(0.0, 0.15 - away));`;

/** The surface everything shares, with an edge of light that lifts shapes off the dark. */
export function surface(color: number, look: Look = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color,
    map: look.map ?? null,
    normalMap: look.facing ?? null,
    flatShading: look.flat ?? false,
    roughness: look.roughness ?? 0.7,
    metalness: look.metalness ?? 0,
    emissive: look.glow === undefined ? 0 : color,
    emissiveMap: look.glow === undefined ? null : (look.map ?? null),
    emissiveIntensity: look.glow ?? 0,
    side: look.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: look.coloured ?? false,
  });
  const rim = (look.rim ?? 0.5).toFixed(2), { grain, inside, weave } = look;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = RIM;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rimColor;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      ${look.outward ? TOWARDS : ''}
      float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
      totalEmissiveRadiance += rimColor * edge * edge * edge * ${rim}${look.outward ? ' * smoothstep(-0.3, 0.0, away)' : ''};`,
    );
    if (look.lies) {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${look.lies === 'over' ? '\nattribute float layer;' : ''}`).replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float nearer = 0.0;
        ${ORDER[look.lies]}
        nearer /= max(0.4, -mvPosition.z);
        gl_Position.z += projectionMatrix[3].z * nearer / (1.0 - nearer);`,
      );
    }
    if (inside !== undefined) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOutward;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOutward = normalMatrix * vec3(position.x, 0.0, position.z);');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOutward;').replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${look.outward ? 'float within = gl_FrontFacing ? 0.0 : 1.0;' : `vec3 across = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float within = -dot(across * sign(dot(across, vViewPosition)), normalize(vOutward));`}
        diffuseColor.rgb *= mix(1.0, ${inside.toFixed(2)}, smoothstep(0.05, 0.4, within));`,
      ).replace('totalEmissiveRadiance += rimColor *', `totalEmissiveRadiance += (1.0 - 0.8 * smoothstep(0.05, 0.4, within)) * rimColor *`);
    }
    if (weave) {
      shader.uniforms.weave = { value: (threads ??= keep(drawWeave())) };
      const count = weave.repeat.map((x) => x.toFixed(1)).join(', ');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D weave;')
        // Red and green: which way the threads face. Blue: how rough they are.
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nvec3 woven = texture2D(weave, vNormalMapUv * vec2(${count})).xyz;\nroughnessFactor += (woven.z - 0.5) * ${(weave.strength * 0.9).toFixed(2)};`)
        .replace('#include <normal_fragment_maps>', `vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;\nmapN.xy += (woven.xy * 2.0 - 1.0) * ${weave.strength.toFixed(2)};\nnormal = normalize(tbn * mapN);`);
    }
    if (!grain) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GRAIN}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 spot = ${grain.lean ? `(vRest + vec3(0.0, vRest.z * ${grain.lean.toFixed(2)}, 0.0))` : 'vRest'} * vec3(${grain.scale.map((x) => x.toFixed(1)).join(', ')});
        // It fades out in the distance, where it would only flicker, and past that it costs nothing.
        float clear = 1.0 - smoothstep(0.25, 1.1, length(fwidth(spot)));
        vec4 coarse = vec4(0.5, vec3(0.0)), fine = coarse;
        if (clear > 0.0) {
          coarse = blotch(spot);
          fine = blotch(spot * 2.3);
        }
        float grain = (coarse.x * 0.6 + fine.x * 0.4 - 0.5) * clear;
        diffuseColor.rgb *= 1.0 + grain * ${(grain.strength * 1.6).toFixed(2)};`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 acrossX = -dFdx(vViewPosition), acrossY = -dFdy(vViewPosition);
        vec3 r1 = cross(acrossY, normal), r2 = cross(normal, acrossX);
        vec3 rises = (coarse.yzw * 0.6 + fine.yzw * 0.92) * clear * ${((grain.strength * 0.8 * (1 - (grain.flat ?? 0))) / Math.max(...grain.scale)).toFixed(6)};
        float facing = dot(acrossX, r1);
        normal = normalize(abs(facing) * normal - sign(facing) * (dot(rises, dFdx(spot)) * r1 + dot(rises, dFdy(spot)) * r2));`,
      );
  };
  material.customProgramCacheKey = () => `rim${rim}${inside === undefined ? '' : `inside${inside}`}${look.outward ? 'outward' : ''}${look.lies ?? ''}${grain ? `grain${grain.strength},${grain.scale},${grain.lean ?? 0},${grain.flat ?? 0}` : ''}${weave ? `weave${weave.strength},${weave.repeat}` : ''}`;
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

let halo: THREE.Texture | undefined, flare: THREE.Texture | undefined;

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
  return lightSprite(halo, color, size, strength);
}

/** Thin rays of light, uneven in length, that also always face the camera. */
export function flareSprite(color: number, size: number, strength = 1): THREE.Sprite {
  flare ??= painted(128, 128, (c) => {
    c.translate(64, 64);
    for (let i = 0; i < 12; i++) {
      const length = [62, 34, 48, 28][i % 4]!;
      const fade = c.createLinearGradient(0, 0, length, 0);
      fade.addColorStop(0, 'rgb(255 255 255 / 0.9)');
      fade.addColorStop(1, 'rgb(255 255 255 / 0)');
      c.fillStyle = fade;
      c.beginPath();
      c.moveTo(0, -3.2);
      c.lineTo(length, 0);
      c.lineTo(0, 3.2);
      c.fill();
      c.rotate((Math.PI * 2) / 12);
    }
  });
  return lightSprite(flare, color, size, strength);
}

function lightSprite(map: THREE.Texture, color: number, size: number, strength: number): THREE.Sprite {
  const material = new THREE.SpriteMaterial({
    map, color, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(size);
  return sprite;
}

/**
 * For a light that is set in something and faces -z. Seen from the front it is drawn so many metres closer to the camera, so that
 * what bulges out around it doesn't cut it off. It looks just as large.
 */
export function outward(light: THREE.Sprite, metres: number): THREE.Sprite {
  light.material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('gl_Position =', `float front = max(0.0, dot(normalize(modelViewMatrix[2].xyz), normalize(modelViewMatrix[3].xyz)));
      mvPosition.xyz *= 1.0 - front * ${metres.toFixed(3)} / max(${(metres * 2).toFixed(3)}, -mvPosition.z);
      gl_Position =`);
  };
  light.material.customProgramCacheKey = () => `outward${metres}`;
  return light;
}

let threads: THREE.Texture | undefined;
/** Threads that cross over and under each other in slanting rows, as in heavy silk. It repeats in both directions. */
function drawWeave(): THREE.Texture {
  const size = 128, cells = 16, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!, dots = c.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const column = Math.floor((x / size) * cells), row = Math.floor((y / size) * cells), i = (y * size + x) * 4;
      const u = ((x / size) * cells) % 1, v = ((y / size) * cells) % 1;
      // Threads that run up lie on top in three cells out of four. Each cell is a small rounded piece of one thread.
      const upright = (column + row) % 4 !== 0, uneven = 0.85 + 0.3 * ((column * 7 + row * 13) % 5) / 4;
      const across = Math.cos(u * Math.PI) * (upright ? 1 : 0.35) * uneven, along = Math.cos(v * Math.PI) * (upright ? 0.35 : 1) * uneven;
      dots.data.set([127.5 - across * 110, 127.5 + along * 110, upright ? 96 : 184, 255], i);
    }
  }
  c.putImageData(dots, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

const lasting = new Set<THREE.Texture>();
/** Keeps a picture for good, for everyone who uses it. */
export function keep(texture: THREE.Texture): THREE.Texture {
  lasting.add(texture);
  return texture;
}

/** These are shared between games, so they must outlive any one of them. */
export const isShared = (texture: THREE.Texture | null | undefined) => texture === halo || texture === flare || lasting.has(texture!);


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

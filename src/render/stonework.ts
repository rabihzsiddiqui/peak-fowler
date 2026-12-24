import * as THREE from 'three';
import type { Solid } from '../sim/room';
import { blotches, relief, RELIEF_SPAN, type Relief, type ReliefKind } from './relief';
import ReliefWorker from './relief.worker?worker&inline';

/** Phones get smaller pictures: a quarter of the memory, and their screens would not show the difference. */
const SIZE = matchMedia('(pointer: coarse)').matches ? 512 : 1024;

interface Maps {
  colour: THREE.Texture;
  normal: THREE.Texture;
  detail: THREE.Texture;
}

function picture(pixels: Uint8Array, size: number, sharpness = 8, format: THREE.PixelFormat = THREE.RGBAFormat): THREE.Texture {
  const texture = new THREE.DataTexture(pixels, size, size, format);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = sharpness; // at shallow angles
  texture.needsUpdate = true;
  return texture;
}

// They take a moment to make, so each is made once and kept from one match to the next.
const made = new Map<ReliefKind, Maps>();
let weather: THREE.Texture | undefined;

/** Makes every surface's pictures at the same time, away from the page. Without this they are made when first needed. */
export async function loadStone(): Promise<void> {
  await Promise.all((Object.keys(RELIEF_SPAN) as ReliefKind[]).map(async (kind) => {
    let worker: Worker | undefined;
    try {
      const done = await new Promise<Relief>((resolve, reject) => {
        worker = new ReliefWorker();
        worker.onmessage = ({ data }: MessageEvent<Relief>) => resolve(data);
        worker.onerror = (e) => {
          e.preventDefault();
          reject(new Error(e.message));
        };
        worker.postMessage([kind, SIZE]);
      });
      if (!made.has(kind)) made.set(kind, upload(done));
    } catch {
      // Some browsers may refuse this. The page then makes them itself.
    }
    worker?.terminate();
  }));
}

function upload({ size, colour, normal, detail }: Relief): Maps {
  const maps = { colour: picture(colour, size), normal: picture(normal, size), detail: picture(detail, size, 4) };
  maps.colour.colorSpace = THREE.SRGBColorSpace;
  return maps;
}

function maps(kind: ReliefKind): Maps {
  let found = made.get(kind);
  if (!found) made.set(kind, (found = upload(relief(kind, SIZE))));
  return found;
}

function weatherMap(): THREE.Texture {
  return (weather ??= picture(Uint8Array.from(blotches(256, 4, 4, 4, 83), (x) => x * 255), 256, 1, THREE.RedFormat));
}

// Shine, metal and shelter come from one picture, which is read once instead of once for each.
const SHELTER = THREE.ShaderChunk.aomap_fragment.replace('#ifdef USE_AOMAP', '#if 1').replace('texture2D( aoMap, vAoMapUv ).r', 'texel.r').replace('* aoMapIntensity', '');

/** Stone or wood with real relief. Its colour, shine and shape vary from point to point, and stone is damp in places. */
export function weathered(kind: ReliefKind, tint: number, { damp = 0 } = {}): THREE.MeshStandardMaterial {
  const { colour, normal, detail } = maps(kind);
  const material = new THREE.MeshStandardMaterial({
    color: tint, map: colour, normalMap: normal, roughnessMap: detail, roughness: 1, metalness: 1,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.weather = { value: weatherMap() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;\nvarying float vLevel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;\nvLevel = normal.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D weather;\nvarying vec3 vPlace;\nvarying float vLevel;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Broad stains that take no notice of the stones, so the pattern never looks repeated.
        vec2 ground = vLevel > 0.5 ? vPlace.xz : vec2(vPlace.x + vPlace.z, vPlace.y);
        float stain = texture2D(weather, ground / 19.0).r, streak = texture2D(weather, ground / vec2(3.1, 11.0) + 0.37).r;
        diffuseColor.rgb *= 0.72 + stain * 0.56;
        vec4 texel = texture2D(roughnessMap, vRoughnessMapUv);
        float level = smoothstep(0.9, 0.995, vLevel);
        // Water lies in the hollows, and climbs a little way up the foot of a wall.
        float wet = smoothstep(0.42, 0.62, stain * 0.7 + streak * 0.3) * smoothstep(0.7, 0.9, vLevel);
        // Its shore is at least two pixels wide, or it would break up into dashes along the joints.
        float depth = stain * 0.8 + streak * 0.2 - 0.395 - texel.a * 0.377, shore = max(0.05, fwidth(depth) * 2.0);
        float pool = level * smoothstep(0.025 - shore * 0.5, 0.025 + shore * 0.5, depth);
        wet = max(wet, (1.0 - vLevel) * smoothstep(1.5, 0.0, vPlace.y + (streak - 0.5) * 3.0)) * ${damp.toFixed(2)};
        pool *= ${damp.toFixed(2)};
        diffuseColor.rgb *= 1.0 - max(0.38 * wet, 0.62 * pool);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = texel.g;
        roughnessFactor = mix(mix(roughnessFactor, roughnessFactor * 0.55, wet), 0.07, pool);
        // Small shapes blend together with distance, so their shine has to spread out or it would flicker.
        roughnessFactor = min(1.0, roughnessFactor + 0.22 * smoothstep(0.002, 0.03, length(fwidth(vRoughnessMapUv))));`,
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = texel.b;')
      .replace('#include <aomap_fragment>', SHELTER)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Still water shows the night sky, most of all when seen from low down.
        float glance = 1.0 - saturate(dot(nonPerturbedNormal, normalize(vViewPosition)));
        totalEmissiveRadiance += vec3(0.05, 0.075, 0.24) * pool * (0.04 + glance * glance * glance);`,
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, pool * 0.94));');
  };
  material.customProgramCacheKey = () => `weathered${damp}`;
  return material;
}

/** Whether a picture is kept for the next match, and so must not be thrown away with this one. */
export const isKept = (texture: THREE.Texture | null | undefined) => [...made.values()].some((m) => m.colour === texture);

/** Lays a picture over a shape by its place in the world, from whichever side each face looks, so it is the same size everywhere. */
export function laid(geometry: THREE.BufferGeometry, tile: number): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const flat = Math.abs(normal.getY(i)) > 0.5;
    const u = !flat && Math.abs(normal.getX(i)) > 0.5 ? pos.getZ(i) : pos.getX(i);
    uv.setXY(i, u / tile, (flat ? pos.getZ(i) : pos.getY(i)) / tile);
  }
  return geometry;
}

export const wrapped = (geometry: THREE.BufferGeometry, kind: ReliefKind) => laid(geometry, RELIEF_SPAN[kind]);

/** Lays boards over a crate so that whole ones fit each side, with iron along its edges. */
export function crated(geometry: THREE.BufferGeometry, { min, max }: Solid): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
  const span = RELIEF_SPAN.planks;
  // Whole metres along each edge, starting from a different board on each crate.
  const along = (axis: 'x' | 'y' | 'z', i: number) => {
    const size = max[axis] - min[axis], at = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }[axis];
    return (((at - min[axis]) / size) * Math.max(1, Math.round(size))) / span;
  };
  const start = Math.round(min.x * 3 + min.z * 5) / 8;
  for (let i = 0; i < pos.count; i++) {
    const flat = Math.abs(normal.getY(i)) > 0.5;
    uv.setXY(i, start + along(!flat && Math.abs(normal.getX(i)) > 0.5 ? 'z' : 'x', i), along(flat ? 'z' : 'y', i));
  }
  return geometry;
}

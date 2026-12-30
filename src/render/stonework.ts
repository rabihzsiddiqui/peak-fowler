import * as THREE from 'three';
import type { Solid } from '../sim/room';
import { blotches, relief, RELIEF_SPAN, type Relief, type ReliefKind } from './relief';
import { SHELTER as ROOM, SHELTER_LOOKUP } from './shelter';
import { SILHOUETTE_LOOKUP, SILHOUETTES } from './silhouette';
import type { Sky } from './sky';
import { HOLDS, MOST } from './spellLight';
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
// Corners of the room are added to it, and a little of that shade falls on direct light too, or torches would wash it out.
const SHELTER = `${THREE.ShaderChunk.aomap_fragment.replace('#ifdef USE_AOMAP', '#if 1').replace('texture2D( aoMap, vAoMapUv ).r', 'min(texel.r, 1.0) * open').replace('* aoMapIntensity', '')}
float direct = mix(1.0, open, 0.35) * sunlit;
reflectedLight.directDiffuse *= direct;
reflectedLight.directSpecular *= direct;`;

/** How much steeper everything in the relief is than its real shape, so that it also shows in flat light. */
const STEEP = 1.45;
/** Metres from the highest to the lowest place in the relief, as the eye sees it. */
const DEEP = 0.085;
/** How many steps are taken into the stone to find what the eye sees, and towards the light to find what shades it. */
const STEPS = { eye: 8, light: 4 };

const depth = { value: 0 }, sun = { value: new THREE.Vector3(0, 1, 0) }, ground = { value: new THREE.Color() };
/** Whether joints and cracks have real depth, or are only shaded as if they did, and the sky that lights the stone. */
export function carveStone(deep: boolean, { from, bounce }: Pick<Sky, 'from' | 'bounce'>): void {
  depth.value = deep ? DEEP : 0;
  sun.value.copy(from).normalize();
  ground.value.set(bounce);
}

// A light behind a face only reaches the edges of its stones, where it would show as bright flecks. It is left out, along
// with the work of finding its shadow.
const AHEAD_ONLY = /* glsl */ `
vec3 flatFacing;
const float BEHIND = -0.08;
/** What is left of a fire's light, as those have no shadows. Only asked in narrow places, where stone can be in the way. */
float passes(vec3 way, float far) {
  if (open > 0.8) return 1.0;
  vec3 near = vPlace + vWay * 0.3 + way * mat3(viewMatrix) * min(1.5, far * 0.8);
  return 1.0 - smoothstep(0.8, 0.55, open) * smoothstep(0.4, 0.8, textureLod(shelterStone, (near - shelterFrom) / shelterSpan, 0.0).g);
}
void RE_Direct_Ahead(const in IncidentLight light, const in vec3 at, const in vec3 facing, const in vec3 eye, const in vec3 coat, const in PhysicalMaterial stuff, inout ReflectedLight result) {
  float ahead = dot(flatFacing, light.direction);
  if (ahead <= BEHIND) return;
  IncidentLight left = light;
  left.color *= smoothstep(BEHIND, 0.04, ahead);
  RE_Direct_Physical(left, at, facing, eye, coat, stuff, result);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Ahead`;

// Walks from the eye into the relief until it meets the stone, so that joints and cracks shift against the faces around
// them as you move. Pictures lie along the axes of the world, so a step in metres is easily turned into a step on them.
const CARVED = /* glsl */ `
vec2 onPicture(vec3 way) {
  // The treads of stairs that run along x have theirs turned, which they show by a shorter way out (stairs.ts).
  return (abs(vWay.y) > 0.5 ? abs(vWay.y) < 0.65 ? way.zx : way.xz : abs(vWay.x) > 0.5 ? way.zy : way.xy) / SPAN;
}
vec2 laidAt;
// The place found in the stone jumps at the edges of joints, so the size of picture to use comes from the smooth surface.
vec4 picked(sampler2D from) {
  return carvedDepth > 0.0 ? textureGrad(from, laidAt, dFdx(vMapUv), dFdy(vMapUv)) : texture2D(from, vMapUv);
}
float sunlit = 1.0;
void carve() {
  laidAt = vMapUv;
  vec3 eye = cameraPosition - vPlace;
  float far = length(eye), much = carvedDepth * (1.0 - smoothstep(7.0, 15.0, far));
  eye /= far;
  vec3 way = normalize(vWay);
  // Seen almost along the surface, joints are narrower than a pixel and would break up into steps.
  much *= smoothstep(0.06, 0.32, dot(eye, way));
  if (much <= 0.0) return;
  // One size of the picture does for the whole walk, and a slightly smaller one than usual, which is quicker to read.
  vec2 spread = max(abs(dFdx(vMapUv)), abs(dFdy(vMapUv)));
  float lod = log2(max(0.0001, min(spread.x, spread.y) * float(textureSize(roughnessMap, 0).x))) + 0.5;
  // At a very shallow angle the steps would be too far apart to follow the stones.
  vec2 whole = -onPicture(eye / max(0.24, dot(eye, way))) * much, go = whole / ${STEPS.eye}.0;
  float level = 0.0, before = 0.0, last = 0.0;
  for (int i = 0; i < ${STEPS.eye}; i++) {
    float low = max(0.0, 0.86 - textureLod(roughnessMap, laidAt, lod).a);
    if (low <= level) {
      // It went in somewhere between the last two steps.
      float over = level - low, under = last - before;
      laidAt -= go * (over / max(0.0001, over + under));
      level -= over / max(0.0001, over + under) / ${STEPS.eye}.0;
      break;
    }
    before = level;
    last = low;
    level += 1.0 / ${STEPS.eye}.0;
    laidAt += go;
  }
  float facing = dot(sunFrom, way);
  // The faces of the stones are never in the shade of their own joints.
  if (facing <= 0.05 || level < 0.3) return;
  vec2 rise = onPicture(sunFrom / max(0.3, facing)) * much * level / ${STEPS.light}.0;
  float blocked = 0.0;
  for (int i = 1; i <= ${STEPS.light}; i++) {
    float low = max(0.0, 0.86 - textureLod(roughnessMap, laidAt + rise * float(i), lod).a);
    blocked = max(blocked, level * (1.0 - float(i) / ${STEPS.light}.0) - low);
  }
  sunlit = 1.0 - 0.8 * smoothstep(0.02, 0.22, blocked) * much / ${DEEP};
}`;

/** How much of a spell's light gets to a place. It looks for walls last, as that takes longest. */
const SHED = /* glsl */ `
uniform vec4 spellHeld[${MOST}];
float shed(vec3 place, vec3 facing, vec3 way, vec4 held, int near, float free) {
  float left = passed(place, facing, way, held, near);
  return left < 0.02 ? 0.0 : left * reached(place, facing, way, free);
}`;

/** Stone or wood with real relief. Its colour, shine and shape vary from point to point, and stone is damp in places. */
export function weathered(kind: ReliefKind, tint: number, { damp = 0 } = {}): THREE.MeshStandardMaterial {
  const { colour, normal, detail } = maps(kind);
  const material = new THREE.MeshStandardMaterial({
    color: tint, map: colour, normalMap: normal, roughnessMap: detail, roughness: 1, metalness: 1,
    normalScale: new THREE.Vector2(STEEP, STEEP), envMapIntensity: 1.35,
  });
  // Walls keep the light of spells from what is behind them, and so do bodies.
  material.defines!['SPELL_SHADE(way, i)'] = 'shed(vPlace, normalize(vWay), way * mat3(viewMatrix), spellHeld[i], spellNear[i], spellSpan[i].w)';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      weather: { value: weatherMap() }, carvedDepth: depth, sunFrom: sun, fromGround: ground,
      shelterStone: ROOM.stone, shelterFrom: ROOM.from, shelterSpan: ROOM.span, ...SILHOUETTES, ...HOLDS,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace, vWay;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;\nvWay = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
        #include <roughnessmap_pars_fragment>
        uniform sampler2D weather;
        uniform float carvedDepth;
        uniform vec3 sunFrom, fromGround;
        varying vec3 vPlace, vWay;
        float open;
        ${SHELTER_LOOKUP}
        ${SILHOUETTE_LOOKUP}
        ${SHED}
        ${CARVED.replace('SPAN', RELIEF_SPAN[kind].toFixed(1))}`)
      .replace('#include <roughnessmap_pars_fragment>\n#include <metalness', '#include <metalness')
      .replace(
        '#include <map_fragment>',
        `carve();
        open = openness(vPlace, vWay);
        ${THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'picked(map)')}
        float vLevel = vWay.y;
        // Broad stains that take no notice of the stones, so the pattern never looks repeated.
        vec2 ground = vLevel > 0.5 ? vPlace.xz : vec2(vPlace.x + vPlace.z, vPlace.y);
        float stain = texture2D(weather, ground / 19.0).r, streak = texture2D(weather, ground / vec2(3.1, 11.0) + 0.37).r;
        diffuseColor.rgb *= 0.72 + stain * 0.56;
        vec4 texel = picked(roughnessMap);
        float level = smoothstep(0.9, 0.995, vLevel);
        // Water lies in the hollows, and climbs a little way up the foot of a wall.
        float wet = smoothstep(0.42, 0.62, stain * 0.7 + streak * 0.3) * smoothstep(0.7, 0.9, vLevel);
        // Its shore is at least two pixels wide, or it would break up into dashes along the joints.
        // It follows the surface, which is smooth, and not the depth of the joints, which jumps.
        float brim = carvedDepth > 0.0 ? texture2D(roughnessMap, vMapUv).a : texel.a;
        float depth = stain * 0.8 + streak * 0.2 - 0.395 - brim * 0.377, shore = max(0.05, fwidth(depth) * 2.0);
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
        // Still water shows the night sky, most of all when seen from low down. In a tunnel there is little sky to show.
        float glance = 1.0 - saturate(dot(nonPerturbedNormal, normalize(vViewPosition)));
        totalEmissiveRadiance += vec3(0.05, 0.075, 0.24) * pool * open * (0.04 + glance * glance * glance);`,
      )
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv )', 'picked(normalMap)')}\nnormal = normalize(mix(normal, nonPerturbedNormal, pool * 0.94));\nflatFacing = nonPerturbedNormal;`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${AHEAD_ONLY}`)
      .replace(
        '#include <lights_fragment_begin>',
        `${THREE.ShaderChunk.lights_fragment_begin
          .replace('getDirectionalLightInfo( directionalLight, directLight );', '$&\ndirectLight.visible = dot(flatFacing, directLight.direction) > BEHIND;')
          .replace('getPointLightInfo( pointLight, geometryPosition, directLight );', '$&\ndirectLight.color *= passes(directLight.direction, distance(pointLight.position, geometryPosition));')}
        // The lit ground throws a little light back up, under bridges and into tunnels. Walls catch some of it too.
        irradiance += fromGround * max(0.0, 0.25 - dot(normal, viewMatrix[1].xyz));`,
      );
  };
  material.customProgramCacheKey = () => `weathered${damp}${kind}`;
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

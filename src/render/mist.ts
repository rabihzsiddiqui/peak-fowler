import * as THREE from 'three';
import { blotches } from './relief';

// The night air has two parts: a haze that hides whatever is far off, and a mist that lies along the ground.
// Three.js already works out its fog for every surface, so the mist is added there. It costs a few sums for each pixel,
// and since both strengths are plain numbers, the mist can be changed or turned off without preparing anything again.
//
// On its highest setting the mist is also stirred by whoever moves through it. `mistGrid.ts` works out how, and what it
// finds arrives here as a small picture of the ground that every surface looks up along the line of sight.

/** Metres for the mist to thin to about a third. */
const DEPTH = 0.8;
/** Mist that can be stirred lies lower and thicker, so that what parts it shows. */
const DEPTH_STIRRED = 0.5;
/** However thick it gets, it covers no more than this much of what stands in it, so nobody can hide. */
const CLEAR = 0.5;
/** The same for mist that can be stirred, which parts around everyone who moves. */
const CLEAR_STIRRED = 0.62;

/** How many places along the line of sight are looked up in the stirred mist: the fewest, the most, and how many more for each metre of mist it crosses. */
const LOOKS = { least: 3, most: 8, more: 0.7 };
/** Beyond this many metres nobody can tell whether the mist is stirred. */
const STIRRED = 60;
/** Metres for the pattern of wisps to repeat. */
const WISPS = 7;

// Three.js gives every material its own copy of these. A copy that is the thing itself keeps them all in step.
const shared = <T extends THREE.Texture | THREE.Vector4>(value: T): T => Object.assign(value, { clone: () => value });
/** What the grid holds: how thick the mist is in each cell, and how far its wisps were carried along x and z. */
export const STIRRED_MIST = shared(new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType));
STIRRED_MIST.minFilter = STIRRED_MIST.magFilter = THREE.LinearFilter;
/** Where the grid is: its lowest corner along x and z, and one divided by its size. All 0 while the mist lies still. */
export const STIRRED_AREA = shared(new THREE.Vector4());
const wisps = shared(new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat));
Object.assign(wisps, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
for (const { uniforms } of Object.values(THREE.ShaderLib)) {
  if (uniforms.fogColor) Object.assign(uniforms, { stirredMist: { value: STIRRED_MIST }, stirredArea: { value: STIRRED_AREA }, mistWisps: { value: wisps } });
}

/** Draws the wisps, the first time that they are needed. */
export function prepareWisps(): void {
  const size = 256;
  if (wisps.image.width === size) return;
  wisps.dispose();
  wisps.image = { data: Uint8Array.from(blotches(size, 5, 5, 5, 407), (x) => x * 255), width: size, height: size };
  wisps.needsUpdate = true;
}

/** Fog as three.js knows it, with `near` and `far` put to a different use. */
export class NightAir extends THREE.Fog {
  constructor() {
    super(0x000000, 0, 0);
  }

  set haze(strength: number) {
    this.far = strength;
  }

  /** How thick the mist on the ground is, for each metre. 0 turns it off. */
  set mist(strength: number) {
    this.near = strength;
  }
}

/** Names for what the shaders receive. */
export const HAZE = 'fogFar';
const MIST = 'fogNear';

THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vSight;
#endif`;
// From the eye to this point, in the directions of the world.
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vSight = mvPosition.xyz * mat3(viewMatrix);
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear, fogFar;
  varying vec3 vSight;
  uniform highp sampler2D stirredMist;
  uniform sampler2D mistWisps;
  uniform highp vec4 stirredArea;

  /** How thick the stirred mist is on the way to a surface, next to mist that lies still. */
  float stirred(float climb, float far) {
    // Neighbouring pixels look in slightly different places, which hides the steps between them.
    float shift = 0.2 + 0.6 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float thin = 1.0 - exp(-climb), sum = 0.0;
    // Looking down into it, everything along the way is nearly the same place.
    float across = length(vSight.xz) * min(1.0, 2.0 / max(0.01, abs(climb)));
    float looks = floor(clamp(${LOOKS.least}.0 + across * ${LOOKS.more}, ${LOOKS.least}.0, ${LOOKS.most}.0));
    for (float i = 0.0; i < looks; i++) {
      // More of the places are low down, exactly as more of the mist is.
      float u = (i + shift) / looks;
      float t = abs(climb) < 0.01 ? u : -log(1.0 - u * thin) / climb;
      vec2 place = cameraPosition.xz + vSight.xz * t;
      vec3 air = textureLod(stirredMist, (place - stirredArea.xy) * stirredArea.zw, 0.0).rgb;
      float wisp = textureLod(mistWisps, (place - air.gb) / ${WISPS.toFixed(1)}, log2(1.0 + far * t * 0.12)).r;
      sum += air.r * (0.1 + 2.7 * smoothstep(0.34, 0.72, wisp));
    }
    return sum / looks;
  }
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  float sight = length(vSight);
  if (${MIST} > 0.0) {
    // The mist thins out with height, so add up how much of it lies along the line of sight.
    bool moves = stirredArea.z > 0.0 && sight < ${STIRRED.toFixed(1)};
    float deep = moves ? ${DEPTH_STIRRED.toFixed(2)} : ${DEPTH.toFixed(2)};
    float climb = vSight.y / deep;
    float lying = exp(-max(0.0, cameraPosition.y) / deep) * sight * (abs(climb) < 0.01 ? 1.0 : (1.0 - exp(-climb)) / climb);
    vec2 place = cameraPosition.xz + vSight.xz;
    float patches = 1.0 + 0.55 * sin(place.x * 0.31 + 1.7 * sin(place.y * 0.23)) * sin(place.y * 0.37 + 1.3 * sin(place.x * 0.19));
    vec3 mistColor = sqrt(fogColor) * 1.2 + vec3(0.0, 0.02, 0.07);
    float hides = ${CLEAR.toFixed(2)};
    if (moves && lying * ${MIST} > 0.015) {
      float still = smoothstep(${(STIRRED * 0.6).toFixed(1)}, ${STIRRED.toFixed(1)}, sight);
      patches = mix(stirred(climb, sight), patches, still);
      // Thick wisps catch the light, so that the gaps between them stand out.
      mistColor *= mix(1.0 + 0.45 * smoothstep(0.4, 1.8, patches), 1.0, still);
      hides = mix(${CLEAR_STIRRED.toFixed(2)}, hides, still);
    }
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mistColor, (1.0 - exp(-lying * patches * ${MIST})) * hides);
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-${HAZE} * ${HAZE} * sight * sight));
#endif`;

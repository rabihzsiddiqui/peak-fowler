import * as THREE from 'three';

// The night air has two parts: a haze that hides whatever is far off, and a mist that lies along the ground.
// Three.js already works out its fog for every surface, so the mist is added there. It costs a few sums for each pixel,
// and since both strengths are plain numbers, the mist can be changed or turned off without preparing anything again.

/** Metres for the mist to thin to about a third. */
const DEPTH = 0.8;
/** However thick it gets, this much of what stands in it still shows, so nobody can hide. */
const CLEAR = 0.5;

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
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  float sight = length(vSight);
  if (${MIST} > 0.0) {
    // The mist thins out with height, so add up how much of it lies along the line of sight.
    float climb = vSight.y / ${DEPTH.toFixed(2)};
    float lying = exp(-max(0.0, cameraPosition.y) / ${DEPTH.toFixed(2)}) * sight * (abs(climb) < 0.01 ? 1.0 : (1.0 - exp(-climb)) / climb);
    vec2 place = cameraPosition.xz + vSight.xz;
    float patches = 1.0 + 0.55 * sin(place.x * 0.31 + 1.7 * sin(place.y * 0.23)) * sin(place.y * 0.37 + 1.3 * sin(place.x * 0.19));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, sqrt(fogColor) * 1.2 + vec3(0.0, 0.02, 0.07), (1.0 - exp(-lying * patches * ${MIST})) * ${CLEAR.toFixed(2)});
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-${HAZE} * ${HAZE} * sight * sight));
#endif`;

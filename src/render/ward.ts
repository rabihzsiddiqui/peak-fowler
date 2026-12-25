import * as THREE from 'three';
import { SPAWN_SHIELD } from '../sim/game';

/*
 * How it shows that someone who has just come back can't be hurt yet: they are still made of light. In the last moments
 * it burns away from the feet up, so what is left of it tells how long they are safe. Attacking throws all of it off at once.
 */

/** Pale gold for everyone, whatever their own colours, so that it always means the same thing. */
export const WARD_LIGHT = 0xffcf70;
const DEEP = 0xd99322;
/** Seconds until the light is at its strongest, and until it starts to burn away. */
const RISE = 0.1, HOLD = 0.75;

/** How bright the light is, from 0 to 1, and how far up the body it has burned away, for the seconds of safety left. */
export function wardOf(left: number): { light: number; front: number } {
  if (left <= 0) return { light: 0, front: 1 };
  const age = SPAWN_SHIELD - left;
  return { light: THREE.MathUtils.clamp(age / RISE, 0, 1), front: THREE.MathUtils.clamp((age - HOLD) / (SPAWN_SHIELD - HOLD), 0, 1) };
}

/** What the surfaces of one body need to know to turn into light. */
export const wardUniforms = () => ({
  uWardLight: { value: 0 },
  /** The way the light burns, as seen from the camera, with an offset that makes it 0 where it starts and 1 where it ends. */
  uWardWay: { value: new THREE.Vector4() },
  uWardFront: { value: 0 },
  uWardTime: { value: 0 },
  uWardColor: { value: new THREE.Color(WARD_LIGHT) },
  uWardDeep: { value: new THREE.Color(DEEP) },
});

export const WARD_PARS = /* glsl */ `
uniform float uWardLight, uWardFront, uWardTime;
uniform vec4 uWardWay;
uniform vec3 uWardColor, uWardDeep;`;

/** Goes after the emissive part of a surface. Uses the noise and the places that crumbling needs too. */
export const WARD = /* glsl */ `
if (uWardLight > 0.0) {
  float along = dot(vMeltSeen, uWardWay.xyz) + uWardWay.w;
  // Threads of light climb the body, and the burning edge is ragged like a flame.
  float drift = along * 1.6 - uWardTime * 1.5;
  float threads = 1.0 - abs(2.0 * meltNoise(vec3(vMelt.xz * 20.0, drift)) - 1.0);
  float ragged = meltNoise(vec3(vMelt.xz * 30.0, drift * 3.0));
  float over = along + (ragged - 0.5) * 0.16 - mix(-0.15, 1.12, uWardFront);
  float lit = smoothstep(-0.015, 0.015, over) * uWardLight;
  float around = 1.0 - saturate(abs(dot(normal, normalize(vViewPosition))));
  float ember = exp(-pow(over * 22.0, 2.0)) * step(0.001, uWardFront) * uWardLight;
  // Dim inside and bright around the outline, like glass with light in it. Brighter inside it would look like a gilded statue, and
  // redder like someone on fire.
  diffuseColor.rgb *= mix(1.0, 0.12, lit);
  totalEmissiveRadiance *= 1.0 - 0.7 * lit;
  totalEmissiveRadiance += lit * (uWardDeep * 0.13 + uWardColor * (2.0 * pow(around, 2.2) + 0.4 * pow(threads, 8.0)));
  totalEmissiveRadiance += mix(uWardColor, vec3(1.0), 0.4) * ember * 2.0;
}`;

import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';

/*
 * The light of a spell on the hand that holds it. The lights of an arena make the hand so bright that a flame in it would
 * hardly show. While it burns they step back, as they do for an eye that looks into a fire, and this one takes over: close,
 * warm and soft. It fades towards the wrist, reaches around the fingers, and is reddest where it only just gets to, as light
 * is that goes through skin.
 *
 * Bolt and Ray only cast a little of their light, and leave more of the others. Bolt's is mostly seen from behind, so it also
 * shines through along the edges of the fingers.
 *
 * It costs a few sums for each pixel of the hand, and next to nothing without a spell.
 */

interface Cast {
  /** Its colour, and how far each part of that gets around things. */
  color: [number, number, number];
  soft: [number, number, number];
  /** How bright it is at a few centimetres, and how much of the other lights is left beside it. */
  strength: number;
  left: number;
  /** How much of it shines through where the hand is thin, seen against it. */
  through: number;
}
const CASTS: Record<SpellId, Cast> = {
  // More golden than the flame itself, or fair skin would look tanned. Red gets further around than the rest.
  ember: { color: [1, 0.36, 0.09], soft: [0.45, 0.22, 0.12], strength: 4.5, left: 0.16, through: 0 },
  bolt: { color: [0.1, 0.36, 1], soft: [0.2, 0.3, 0.5], strength: 1.3, left: 0.78, through: 0.9 },
  ray: { color: [1, 0.66, 0.1], soft: [0.4, 0.3, 0.12], strength: 1.5, left: 0.78, through: 0.6 },
};
/** The colour of an overcharged Bolt. */
const GOLD = new THREE.Vector3(1, 0.5, 0.07);
/** How soon it follows a light that grows, and one that is gone, per second. A light that another one takes over from is gone sooner. */
const RISES = 30, FADES = 7, YIELDS = 26;

const LIT = /* glsl */ `
if (fire.w > 0.0) {
  reflectedLight.directDiffuse *= others;
  reflectedLight.indirectDiffuse *= others;
  reflectedLight.directSpecular *= others;
  reflectedLight.indirectSpecular *= others;
  vec3 way = fire.xyz + vViewPosition;
  float far = dot(way, way);
  way /= sqrt(far);
  float near = fireSize * 0.026 / (fireSize * 0.005 + far);
  vec3 light = fireColor * fire.w * near * near;
  float turned = dot(normal, way);
  vec3 lit = max(vec3(0.0), (turned + fireSoft) / (1.0 + fireSoft));
  reflectedLight.directDiffuse += material.diffuseContribution * light * lit * lit;
  if (turned > 0.0) reflectedLight.directSpecular += PI * light * turned * BRDF_GGX(way, geometryViewDir, normal, material);
  float thin = (1.0 - saturate(dot(normal, geometryViewDir))) * min(near, 1.4);
#ifdef THICK
  thin *= 1.0 - THICK;
#endif
  reflectedLight.directDiffuse += fireColor * fire.w * (fireThrough * thin * thin * saturate(0.4 - dot(way, geometryViewDir)));
}`;

/** Lets the spell in a hand shine on everything in a group. */
export class Firelight {
  /** Where the light is, as seen from the eye, and how bright. */
  private fire = { value: new THREE.Vector4(0, 0, 0, 0) };
  private size = { value: 0 };
  /** How much is left of the other lights. */
  private others = { value: 1 };
  private color = { value: new THREE.Vector3() };
  private soft = { value: new THREE.Vector3() };
  private through = { value: 0 };
  /** Whose light it is, and how much of it there is, from 0 to 1. */
  private cast = CASTS.ember;
  glow = 0;

  constructor(group: THREE.Object3D) {
    const seen = new Set<THREE.Material>();
    group.traverse((object) => {
      const material = (object as THREE.Mesh).material;
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) return;
      seen.add(material);
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, { fire: this.fire, fireSize: this.size, others: this.others, fireColor: this.color, fireSoft: this.soft, fireThrough: this.through });
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec4 fire;\nuniform vec3 fireColor, fireSoft;\nuniform float fireSize, others, fireThrough;')
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${LIT}`);
      };
      material.customProgramCacheKey = () => `${key} fire`;
    });
  }

  /**
   * `burning` is how much of a light there is, `from` its middle as seen from the eye, `tall` its height in metres, and `bright` how it
   * flickers and blazes, around 1. `gilt` is how much of Bolt has turned to gold.
   */
  update(dt: number, spell: SpellId, burning: number, from: THREE.Vector3, tall: number, bright: number, gilt = 0): void {
    // Another spell's light has to go out where it is, before this one comes up in its own place.
    const cast = CASTS[spell], yields = cast !== this.cast && this.glow > 0.04;
    if (yields) burning = 0;
    else this.cast = cast;
    this.glow += (burning - this.glow) * (1 - Math.exp(-dt * (yields ? YIELDS : burning > this.glow ? RISES : FADES)));
    if (!burning && this.glow < 0.005) this.glow = 0;
    // The last of its light comes from where it was.
    const { x, y, z } = burning ? from : this.fire.value, { color, soft, strength, left, through } = this.cast;
    this.fire.value.set(x, y, z, this.glow * bright * strength);
    if (burning) this.size.value = tall;
    this.color.value.fromArray(color).lerp(GOLD, gilt);
    this.soft.value.fromArray(soft);
    this.through.value = through;
    // In equal steps for the eye.
    this.others.value = left ** Math.min(1, this.glow);
  }
}

import * as THREE from 'three';

/*
 * The light of a fire on the hand that holds it. The lights of an arena make the hand so bright that a flame in it would
 * hardly show. While it burns they step back, as they do for an eye that looks into a fire, and this one takes over: close,
 * warm and soft. It fades towards the wrist, reaches around the fingers, and is reddest where it only just gets to, as light
 * is that goes through skin.
 *
 * It costs a few sums for each pixel of the hand, and next to nothing without a fire.
 */

/** How bright it is at a few centimetres, and how much of the other lights is left beside it. */
const STRENGTH = 4.5, LEFT = 0.16;
/** How soon it follows a fire that grows, and one that is gone, per second. */
const RISES = 30, FADES = 7;

const LIT = /* glsl */ `
if (fire.w > 0.0) {
  reflectedLight.directDiffuse *= others;
  reflectedLight.indirectDiffuse *= others;
  reflectedLight.directSpecular *= others;
  reflectedLight.indirectSpecular *= others;
  vec3 way = fire.xyz + vViewPosition;
  float far = dot(way, way);
  way /= sqrt(far);
  // More golden than the flame itself, or fair skin would look tanned.
  vec3 light = vec3(1.0, 0.36, 0.09) * fire.w * pow2(fireSize * 0.026 / (fireSize * 0.005 + far));
  float turned = dot(normal, way);
  // Red gets further around than the rest.
  vec3 soft = vec3(0.45, 0.22, 0.12), lit = max(vec3(0.0), (turned + soft) / (1.0 + soft));
  reflectedLight.directDiffuse += material.diffuseContribution * light * lit * lit;
  if (turned > 0.0) reflectedLight.directSpecular += PI * light * turned * BRDF_GGX(way, geometryViewDir, normal, material);
}`;

/** Lets a fire shine on everything in a group. */
export class Firelight {
  /** Where the fire is, as seen from the eye, and how bright. */
  private fire = { value: new THREE.Vector4(0, 0, 0, 0) };
  private size = { value: 0 };
  /** How much is left of the other lights. */
  private others = { value: 1 };
  private glow = 0;

  constructor(group: THREE.Object3D) {
    const seen = new Set<THREE.Material>();
    group.traverse((object) => {
      const material = (object as THREE.Mesh).material;
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) return;
      seen.add(material);
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, { fire: this.fire, fireSize: this.size, others: this.others });
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec4 fire;\nuniform float fireSize, others;')
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${LIT}`);
      };
      material.customProgramCacheKey = () => `${key} fire`;
    });
  }

  /** `burning` is how much of a fire there is, `from` its middle as seen from the eye, `tall` its height in metres, and `bright` how it flickers and blazes, around 1. */
  update(dt: number, burning: number, from: THREE.Vector3, tall: number, bright: number): void {
    this.glow += (burning - this.glow) * (1 - Math.exp(-dt * (burning > this.glow ? RISES : FADES)));
    if (!burning && this.glow < 0.005) this.glow = 0;
    // The last of its light comes from where it was.
    const { x, y, z } = burning ? from : this.fire.value;
    this.fire.value.set(x, y, z, this.glow * bright * STRENGTH);
    if (burning) this.size.value = tall;
    // In equal steps for the eye.
    this.others.value = LEFT ** Math.min(1, this.glow);
  }
}

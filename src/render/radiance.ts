import * as THREE from 'three';

/*
 * How the light of Bolt and Ray is worked out, wherever it is drawn: in the hand, in the air and in a beam. A light that is
 * simply its own colour looks like paint, and one that gets white all at once like a hole. This one does what light does on
 * film: it is deep and full of colour where it only just gets to, and burns out to white where it is strongest.
 */
/** The gold of an overcharged Bolt in this light. The plain one gets as orange as Ember where it is faint, and a yellower one looks like Ray. */
export const GOLDEN = new THREE.Color(1, 0.49, 0.015);

export const RADIANCE = /* glsl */ `
vec3 film(vec3 tint, float much) { return 1.0 - exp(-much * (tint * (0.5 + 0.5 * tint) + (0.12 + tint * tint) * much * 0.5)); }
/** A little unevenness that nobody sees, but without which a wide and faint glow shows steps. */
float grain() { return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; }
/** Thin bright lines where the noise is halfway between its hills and valleys. */
float vein(float rough, float fine) { float line = max(0.0, 1.0 - abs(rough - 0.5) * fine); return line * line; }`;

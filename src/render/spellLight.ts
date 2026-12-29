import * as THREE from 'three';
import type { Player } from '../sim/game';
import type { Vec3 } from '../sim/vec';

// Spells light up what is around them: walls, floors, hunters and your own hand. Three.js needs new shaders whenever the
// number of its lights changes, and works out every light for every pixel. These lights are a short list of numbers that
// each surface goes through instead, leaving out what is too far away. With an empty list they cost next to nothing, so
// the setting can change at any time.

/** The most lights at once. Beyond that, those that matter least to the view are left out. */
export const MOST = 10;
/** Metres from the view where lights have faded out, as nobody could make out what they do. */
const FARTHEST = 60;

/** How bright a light is, and how many metres it reaches. Ember's blast, which has a light of its own in `eruption.ts`, has 90 and 14, or 150 and 19 when charged. */
export interface Shine {
  strength: number;
  reach: number;
}
/** A light that is gone after some seconds. */
export type Flash = Shine & { seconds: number };

const mix = (a: Shine, b: Shine, t: number): Shine => ({ strength: THREE.MathUtils.lerp(a.strength, b.strength, t), reach: THREE.MathUtils.lerp(a.reach, b.reach, t) });

/** Spells in flight, from the weakest to the strongest. */
const FLYING = {
  quick: { strength: 10, reach: 6 }, full: { strength: 24, reach: 9 }, gold: { strength: 42, reach: 12 },
  ember: { strength: 16, reach: 7.5 }, charged: { strength: 32, reach: 10.5 },
};
/** Where a Bolt lands, and on a hunter, whom it would otherwise bleach. */
const LANDED = { quick: { strength: 17, reach: 7 }, full: { strength: 42, reach: 11 }, gold: { strength: 80, reach: 15 }, body: 0.5 };
/** One of the bird's seeds as it lies waiting, from the start to the moment it bursts, and the burst for each metre that it hurts. */
const SEED = { fresh: { strength: 5, reach: 4 }, ripe: { strength: 15, reach: 6 }, burst: { strength: 27, reach: 5.2, seconds: 0.6 } };
/** The light of a charge in the hand, from its first glimmer to a full one, on the way to gold, and once it is gold. It stays about as bright as the spell is in flight. */
const HELD = {
  bolt: { start: { strength: 3, reach: 3.5 }, full: { strength: 21, reach: 8.5 }, brimming: { strength: 25, reach: 9 }, gold: { strength: 37, reach: 11 } },
  ember: { start: { strength: 4, reach: 4 }, full: { strength: 23, reach: 8.5 }, peak: { strength: 30, reach: 10 } },
};
/** Below this much charge there is no light yet, so that quick shots don't make the hand flicker. */
const GLIMMER = 0.08;
/** Ray lights up everything along its beam, most of all where it strikes. */
export const RAY_LIGHT: { beam: Flash; mark: Flash } = { beam: { strength: 26, reach: 8, seconds: 0.32 }, mark: { strength: 42, reach: 10, seconds: 0.4 } };

export const flightLight = ({ kind, charge, over, burn }: { kind: 'bolt' | 'ember'; charge: number; over: boolean; burn: number }): Shine =>
  kind === 'ember' ? mix(FLYING.ember, FLYING.charged, burn ? charge : 0) : over ? FLYING.gold : mix(FLYING.quick, FLYING.full, charge);

/** What a hand gives off while it charges a spell, if it does. */
export function chargeLight({ spell, charge, over }: Pick<Player, 'spell' | 'charge' | 'over'>): Shine | undefined {
  if (spell === 'ray' || charge < GLIMMER) return undefined;
  const { start, full } = HELD[spell], grown = (charge - GLIMMER) / (1 - GLIMMER);
  if (charge < 1) return mix(start, full, grown);
  if (spell === 'ember') return HELD.ember.peak;
  return over < 1 ? mix(full, HELD.bolt.brimming, over) : HELD.bolt.gold;
}

export function landingLight({ charge, over, body }: { charge: number; over: boolean; body: boolean }): Flash {
  const { strength, reach } = over ? LANDED.gold : mix(LANDED.quick, LANDED.full, charge);
  return { strength: strength * (body ? LANDED.body : 1), reach, seconds: 0.26 + 0.22 * (over ? 1.3 : charge) };
}

/** `wound` goes from 0 to 1 as a seed gets ready to burst. */
export function seedLight(wound: number): Shine {
  return mix(SEED.fresh, SEED.ripe, wound * wound);
}

export const seedBurst = (radius: number): Flash => ({ strength: SEED.burst.strength * radius, reach: SEED.burst.reach * radius, seconds: SEED.burst.seconds });

interface Light extends Shine {
  /** Lights are lines, for the sake of Ray's beam. Most have the same place for both ends. */
  from: THREE.Vector3;
  to: THREE.Vector3;
  color: THREE.Color;
}

/** Those that matter most to someone at `eye`, the brightest first. */
export function choose<T extends Shine & { from: THREE.Vector3; to: THREE.Vector3 }>(lights: T[], eye: THREE.Vector3, most = MOST): T[] {
  const line = new THREE.Line3(), near = new THREE.Vector3();
  const worth = (light: T) => light.strength / (4 + line.set(light.from, light.to).closestPointToPoint(eye, true, near).distanceToSquared(eye));
  return lights.map((light) => ({ light, worth: worth(light) })).sort((a, b) => b.worth - a.worth).slice(0, most).map(({ light }) => light);
}

// What the shaders receive, as seen from the camera. A reach of 0 ends the list. Three.js copies the numbers of plain
// arrays for each material, but not of typed ones, so every material shares these.
const starts = new Float32Array(MOST * 4), spans = new Float32Array(MOST * 3), colors = new Float32Array(MOST * 3);
// It draws its standard materials with the shader called physical.
Object.assign(THREE.ShaderLib.physical.uniforms, { spellFrom: { value: starts }, spellSpan: { value: spans }, spellColor: { value: colors } });

THREE.ShaderChunk.lights_pars_begin += /* glsl */ `
#ifdef STANDARD
  uniform vec4 spellFrom[${MOST}];
  uniform vec3 spellSpan[${MOST}], spellColor[${MOST}];
#endif`;
// SPELL_SHADE is how much of the light gets to a surface that knows about the walls in between, or to a hunter who holds the light.
THREE.ShaderChunk.lights_fragment_begin += /* glsl */ `
#if defined(STANDARD) && defined(RE_Direct)
  for (int i = 0; i < ${MOST}; i++) {
    float reach = spellFrom[i].w;
    if (reach <= 0.0) break;
    vec3 way = spellFrom[i].xyz - geometryPosition, span = spellSpan[i];
    // The nearest place on the line.
    way += span * clamp(-dot(way, span) / max(0.0001, dot(span, span)), 0.0, 1.0);
    float far = dot(way, way), edge = far / (reach * reach);
    if (edge >= 1.0) continue;
    directLight.direction = way / max(0.001, sqrt(far));
    if (dot(geometryNormal, directLight.direction) <= 0.0) continue;
    // It never gets endlessly bright up close.
    directLight.color = spellColor[i] * pow(far + 0.35, -0.7) * pow2(1.0 - edge * edge);
    #ifdef SPELL_SHADE
      directLight.color *= SPELL_SHADE(way);
    #endif
    directLight.visible = true;
    RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
#endif`;

/** Gathers what every spell gives off, and hands it to the surfaces. */
export class SpellLights {
  /** Follows the graphics setting. */
  on = false;
  private flashes: (Light & { age: number; seconds: number })[] = [];
  private steady: Light[] = [];

  /** Forgets everything from the last game. */
  clear(): void {
    this.flashes = [];
    this.steady = [];
    starts.fill(0);
  }

  /** Lights a place for this one frame. */
  shine(at: Vec3, color: THREE.ColorRepresentation, { strength, reach }: Shine): void {
    if (!this.on) return;
    const place = new THREE.Vector3().copy(at);
    this.steady.push({ from: place, to: place, color: new THREE.Color(color), strength, reach });
  }

  /** Lights a place, or everything between two, and fades. */
  flash(from: Vec3, color: THREE.ColorRepresentation, { strength, reach, seconds }: Flash, to: Vec3 = from): void {
    if (!this.on) return;
    this.flashes.push({ from: new THREE.Vector3().copy(from), to: new THREE.Vector3().copy(to), color: new THREE.Color(color), strength, reach, seconds, age: 0 });
  }

  /** Call once a frame, after everything that shines has said so and the camera is in place. */
  update(camera: THREE.Camera, dt: number): void {
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), view = camera.matrixWorldInverse;
    const lights: Light[] = this.steady;
    for (const flash of this.flashes) lights.push({ ...flash, strength: flash.strength * (1 - flash.age / flash.seconds) ** 2 });
    this.steady = [];
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((flash) => flash.age < flash.seconds);

    const chosen = this.on ? choose(lights, eye) : [];
    const from = new THREE.Vector3(), span = new THREE.Vector3();
    chosen.forEach((light, i) => {
      from.copy(light.from).applyMatrix4(view).toArray(starts, i * 4);
      span.copy(light.to).applyMatrix4(view).sub(from).toArray(spans, i * 3);
      const far = Math.min(light.from.distanceTo(eye), light.to.distanceTo(eye));
      const left = 1 - THREE.MathUtils.smoothstep(far, FARTHEST * 0.7, FARTHEST);
      starts[i * 4 + 3] = left > 0 ? light.reach : 0.001;
      light.color.clone().multiplyScalar(light.strength * left).toArray(colors, i * 3);
    });
    if (chosen.length < MOST) starts[chosen.length * 4 + 3] = 0;
  }
}

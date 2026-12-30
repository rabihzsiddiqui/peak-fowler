import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import { firstSolidHit } from '../sim/collision';
import type { Player } from '../sim/game';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { freeAround } from './shelter';

// Spells light up what is around them: walls, floors, hunters and your own hand. Three.js needs new shaders whenever the
// number of its lights changes, and works out every light for every pixel. These lights are a short list of numbers that
// each surface goes through instead, leaving out what is too far away. With an empty list they cost next to nothing, so
// the setting can change at any time.

/** The most lights at once. Beyond that, those that matter least to the view are left out. */
export const MOST = 10;
/** Metres from the view where lights have faded out, as nobody could make out what they do. */
const FARTHEST = 60;
/** Metres from your eyes that your own hand can be. */
const ARM = 0.8;
/** Metres around stone that count as stone in part, for surfaces that look for it. */
const BLUR = 0.2;

/**
 * How bright a light is, and how many metres it reaches. Ember's blast, which has a light of its own in `eruption.ts`, has 90 and 14, or 150 and 19 when charged.
 * The larger `soft` is, the less it stands out how bright it is close by.
 */
export interface Shine {
  strength: number;
  reach: number;
  soft?: number;
}
/** A light that is gone after some seconds. */
export type Flash = Shine & { seconds: number };

/** How soft most lights are. */
const SOFT = 0.35;

const { lerp } = THREE.MathUtils;
const mix = (a: Shine, b: Shine, t: number): Required<Shine> => ({ strength: lerp(a.strength, b.strength, t), reach: lerp(a.reach, b.reach, t), soft: lerp(a.soft ?? SOFT, b.soft ?? SOFT, t) });

/** Spells in flight, from the weakest to the strongest. */
const FLYING = {
  quick: { strength: 10, reach: 6 }, full: { strength: 24, reach: 9 }, gold: { strength: 42, reach: 12 },
  ember: { strength: 16, reach: 7.5 }, charged: { strength: 32, reach: 10.5 },
};
/** Where a Bolt lands, and on a hunter, whom it would otherwise bleach. */
const LANDED = { quick: { strength: 17, reach: 7 }, full: { strength: 42, reach: 11 }, gold: { strength: 80, reach: 15 }, body: 0.5 };
/** One of the bird's seeds as it lies waiting, from the start to the moment it bursts, and the burst for each metre that it hurts. */
const SEED = { fresh: { strength: 5, reach: 4 }, ripe: { strength: 15, reach: 6 }, burst: { strength: 27, reach: 5.2, seconds: 0.6 } };
/** The light of a spell that only waits in the hand. It is soft, so that it spreads over the place around them. A flame gives off the most, and yellow light looks brighter than blue. */
export const WAITING: Record<SpellId, Required<Shine>> = {
  bolt: { strength: 16, reach: 6, soft: 1.2 }, ember: { strength: 22, reach: 7, soft: 1.2 }, ray: { strength: 8, reach: 6, soft: 1.2 },
};
/** The light of a charge in the hand, from its first glimmer to a full one, on the way to gold, and once it is gold. It stays about as bright as the spell is in flight. */
const HELD = {
  bolt: { start: { strength: 3, reach: 3.5 }, full: { strength: 21, reach: 8.5 }, brimming: { strength: 25, reach: 9 }, gold: { strength: 37, reach: 11 } },
  ember: { start: { strength: 4, reach: 4 }, full: { strength: 23, reach: 8.5 }, peak: { strength: 30, reach: 10 } },
};
/** Below this much charge it doesn't grow yet, so that quick shots don't make the hand flicker. */
const GLIMMER = 0.08;
/** How much stronger your own hand lights up the place in first person. What you see of the ground there is further from it than what others see. */
export const YOURS = 1.5;
/** Ray lights up everything along its beam, most of all where it strikes. */
export const RAY_LIGHT: { beam: Flash; mark: Flash } = { beam: { strength: 26, reach: 8, seconds: 0.32 }, mark: { strength: 42, reach: 10, seconds: 0.4 } };

export const flightLight = ({ kind, charge, over, burn }: { kind: 'bolt' | 'ember'; charge: number; over: boolean; burn: number }): Shine =>
  kind === 'ember' ? mix(FLYING.ember, FLYING.charged, burn ? charge : 0) : over ? FLYING.gold : mix(FLYING.quick, FLYING.full, charge);

/** What a hand gives off with a spell in it: a little while it waits there, and more and more as it is charged. */
export function heldLight({ spell, charge, over }: Pick<Player, 'spell' | 'charge' | 'over'>): Required<Shine> {
  return charged(spell, charge, over, WAITING[spell]) ?? WAITING[spell];
}

/** How much of it falls on your own hand in first person, which has a light of its own for a spell that waits there. */
export const chargeLight = ({ spell, charge, over }: Pick<Player, 'spell' | 'charge' | 'over'>): number => (spell === 'ray' ? 0 : charged(spell, charge, over, HELD[spell].start)?.strength ?? 0);

function charged(spell: SpellId, charge: number, over: number, start: Shine): Required<Shine> | undefined {
  if (spell === 'ray' || charge < GLIMMER) return undefined;
  if (charge < 1) return mix(start, HELD[spell].full, (charge - GLIMMER) / (1 - GLIMMER));
  const { full } = HELD[spell], [after, much] = spell === 'ember' ? [HELD.ember.peak, 1] : over < 1 ? [HELD.bolt.brimming, over] : [HELD.bolt.gold, 1];
  return mix(full, after, much);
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
  /** Set for the light of the spell in your own hand, in first person: how bright it is on that hand. */
  own?: number;
  /** What the hand that holds it keeps in the dark, from `heldBy`. */
  held?: THREE.Vector4;
}

type Line = { from: THREE.Vector3; to: THREE.Vector3 };
/** The place on a light that is nearest to another place. */
const nearest = ({ from, to }: Line, at: THREE.Vector3, out: THREE.Vector3) => LINE.set(from, to).closestPointToPoint(at, true, out);
const LINE = new THREE.Line3();

/** Those that matter most to someone at `eye`, the brightest first. */
export function choose<T extends Shine & Line>(lights: T[], eye: THREE.Vector3, most = MOST): T[] {
  const near = new THREE.Vector3();
  const worth = (light: T) => light.strength / (4 + nearest(light, eye, near).distanceToSquared(eye));
  return lights.map((light) => ({ light, worth: worth(light) })).sort((a, b) => b.worth - a.worth).slice(0, most).map(({ light }) => light);
}

// What the shaders receive, as seen from the camera: where each light starts and how far it reaches, the way to its other end
// and how many metres around it have no stone in them, and its colour and how soft it is. A reach of 0 ends the list. Stone
// also gets to know what is in the shade of the hand that holds it, in the space of the arena. Three.js copies the numbers of
// plain arrays for each material, but not of typed ones, so every material shares these.
const starts = new Float32Array(MOST * 4), spans = new Float32Array(MOST * 4), colors = new Float32Array(MOST * 4), holds = new Float32Array(MOST * 4);
export const HOLDS = { spellHeld: { value: holds } };
// It draws its standard materials with the shader called physical.
Object.assign(THREE.ShaderLib.physical.uniforms, { spellFrom: { value: starts }, spellSpan: { value: spans }, spellColor: { value: colors } });

THREE.ShaderChunk.lights_pars_begin += /* glsl */ `
#ifdef STANDARD
  uniform vec4 spellFrom[${MOST}], spellSpan[${MOST}], spellColor[${MOST}];
#endif`;
// SPELL_SHADE is how much of light `i` gets to a surface that knows about the walls in between, or to a hunter who holds the light.
THREE.ShaderChunk.lights_fragment_begin += /* glsl */ `
#if defined(STANDARD) && defined(RE_Direct)
  for (int i = 0; i < ${MOST}; i++) {
    float reach = spellFrom[i].w;
    if (reach <= 0.0) break;
    vec3 way = spellFrom[i].xyz - geometryPosition, span = spellSpan[i].xyz;
    // The nearest place on the line.
    way += span * clamp(-dot(way, span) / max(0.0001, dot(span, span)), 0.0, 1.0);
    float far = dot(way, way), edge = far / (reach * reach);
    if (edge >= 1.0) continue;
    directLight.direction = way / max(0.001, sqrt(far));
    if (dot(geometryNormal, directLight.direction) <= 0.0) continue;
    // It never gets endlessly bright up close.
    directLight.color = spellColor[i].rgb * pow(far + spellColor[i].w, -0.7) * pow2(1.0 - edge * edge);
    #ifdef SPELL_SHADE
      directLight.color *= SPELL_SHADE(way, i);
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
  /** What lights up the arena in this frame, and where the view is. */
  private chosen: Light[] = [];
  get shown(): readonly Light[] {
    return this.chosen;
  }
  private eye = new THREE.Vector3();
  private view = new THREE.Matrix4();
  /** Everything that can be in the way of light. */
  private solids: Solid[] = [];

  /** Forgets everything from the last game. */
  clear(): void {
    this.flashes = [];
    this.steady = [];
    this.chosen = [];
    starts.fill(0);
  }

  /** Lights a place for this one frame. `held` is for a spell in someone's hand, and `own` for the one in yours, in first person: how bright it is on that hand. */
  shine(at: Vec3, color: THREE.ColorRepresentation, { strength, reach, soft }: Shine, held?: THREE.Vector4, own?: number): void {
    if (!this.on) return;
    const place = new THREE.Vector3().copy(at);
    this.steady.push({ from: place, to: place, color: new THREE.Color(color), strength, reach, soft, held, own });
  }

  /** Lights a place, or everything between two, and fades. */
  flash(from: Vec3, color: THREE.ColorRepresentation, { strength, reach, seconds }: Flash, to: Vec3 = from): void {
    if (!this.on) return;
    this.flashes.push({ from: new THREE.Vector3().copy(from), to: new THREE.Vector3().copy(to), color: new THREE.Color(color), strength, reach, seconds, age: 0 });
  }

  /** Call once a frame, after everything that shines has said so and the camera is in place. */
  update(camera: THREE.Camera, dt: number, solids: Solid[]): void {
    const { eye } = this, lights: Light[] = this.steady;
    this.solids = solids;
    eye.setFromMatrixPosition(camera.matrixWorld);
    this.view.copy(camera.matrixWorldInverse);
    for (const flash of this.flashes) lights.push({ ...flash, strength: flash.strength * (1 - flash.age / flash.seconds) ** 2 });
    this.steady = [];
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((flash) => flash.age < flash.seconds);

    // Whatever lights up nothing in view would only take time.
    FRUSTUM.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const inView = ({ from, to, reach }: Light) => {
      SPHERE.center.lerpVectors(from, to, 0.5);
      SPHERE.radius = reach + from.distanceTo(to) / 2;
      return Math.min(from.distanceTo(eye), to.distanceTo(eye)) < FARTHEST && FRUSTUM.intersectsSphere(SPHERE);
    };
    this.chosen = this.on ? choose(lights.filter(inView), eye) : [];
    this.give(this.chosen);
  }

  /** Call before your own hand is drawn over the arena. What shines on it is only what gets there past the walls. */
  onHand(): void {
    const { eye, solids } = this, near = new THREE.Vector3();
    const gets = (light: Light) => light.own !== undefined || (nearest(light, eye, near).distanceTo(eye) < light.reach + ARM && firstSolidHit(near, eye, solids) === null);
    this.give(this.chosen.filter(gets).map((light) => (light.own === undefined ? light : { ...light, strength: light.own, soft: SOFT })).filter(({ strength }) => strength > 0.05));
  }

  /** Hands these lights to all surfaces that are drawn from now on. */
  private give(lights: Light[]): void {
    const { eye, view, solids } = this, from = new THREE.Vector3(), span = new THREE.Vector3();
    lights.forEach((light, i) => {
      from.copy(light.from).applyMatrix4(view).toArray(starts, i * 4);
      span.copy(light.to).applyMatrix4(view).sub(from).toArray(spans, i * 4);
      const left = 1 - THREE.MathUtils.smoothstep(Math.min(light.from.distanceTo(eye), light.to.distanceTo(eye)), FARTHEST * 0.7, FARTHEST);
      starts[i * 4 + 3] = light.reach;
      // To look for walls takes long, so surfaces only do it outside of this. Your own light is so close to your eyes that you see whatever it gets to, and nothing that it doesn't.
      spans[i * 4 + 3] = light.own !== undefined ? FARTHEST : light.from.equals(light.to) ? freeAround(light.from, solids) - BLUR : 0;
      light.color.clone().multiplyScalar(light.strength * left).toArray(colors, i * 4);
      colors[i * 4 + 3] = light.soft ?? SOFT;
      (light.held ?? FREE).toArray(holds, i * 4);
    });
    if (lights.length < MOST) starts[lights.length * 4 + 3] = 0;
  }
}

const FRUSTUM = new THREE.Frustum(), VIEW = new THREE.Matrix4(), SPHERE = new THREE.Sphere(), FREE = new THREE.Vector4(0, 0, 0, 0);

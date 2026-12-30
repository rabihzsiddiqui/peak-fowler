import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import type { Shine } from './change';
import { CROOKED } from './crackle';
import { gathered, type Motion } from './figure';
import { noise } from './fire';
import { Flame } from './flame';
import type { Gathering } from './gathering';
import { magicColour, OVERCHARGED } from './palette';
import { Fits } from './unruly';

/*
 * The spell that a hunter holds, as everyone else sees it. Whoever faces them has to know from across the arena what is about
 * to come their way, so each spell has its own shape and its own way to move as well as its colour: Bolt is a ball of light
 * with sparks flying around it, Ember a flame, and Ray a small sun. It also lights up the arm and the body beside it.
 * Nothing about Tusk's is as smooth. Small flashes snap off his ball instead of sparks, and the rays of his sun jump.
 *
 * It is one thing to draw for each hunter, and the graphics card moves its parts by itself.
 */

/** How far the glow of the ball and the sun reaches, in metres, and how large a flame is that isn't being fed. They fit in the hand. */
const REACH = 0.1, FLAME = { wide: 0.08, tall: 0.15 };
/** Tusk's flame is the one that he sees in his own hand, as large against his hand: at rest, with all that a charge adds, once it is ready, and as it leaves. */
const WILD = { rest: { wide: 0.115, tall: 0.145 }, fed: { wide: 0.12, tall: 0.19 }, blaze: { wide: 0.05, tall: 0.07 }, flash: { wide: 0.06, tall: 0.12 } };
/** The least that each of those reaches takes up of the screen's height, so that its colour can be told from across the arena. */
const LEAST = { reach: 0.009, tall: 0.0095 };
/** How bright it shines on whoever holds it. */
const LAMP: Record<SpellId, number> = { bolt: 0.42, ember: 0.5, ray: 0.42 };
/** Seconds until a spell that was just taken up burns at its full size, and until it is out after a final blow. */
const COMES_UP = 0.25, GOES_OUT = 0.2;
/** Sparks around the ball, and the pieces that each of their tails is made of. */
const SPARKS = 5, STEPS = 7;
const GILDED = new THREE.Color(OVERCHARGED);

/**
 * How large something is drawn that measures `own` metres, where `span` metres fit on the screen from top to bottom. At the distance
 * of a fight it is as large as it is in the hand. Further away it stops getting smaller on the screen at that `least` share of it.
 */
export const visible = (own: number, least: number, span: number) => Math.hypot(own, least * span);

const VERTEX = /* glsl */ `
attribute vec4 part; // 0 for the light itself. For a spark 1, where it starts, how its way around leans, and how fast it is
uniform float size, clock, ball;
varying vec2 at;
flat varying float spark;
#ifdef WILD
${CROOKED}
#endif
void main() {
  at = position.xy;
  spark = part.x;
  vec4 seen = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
  // Drawn a little nearer, so that the hand doesn't cut into it. From afar, no finger does either.
  seen.xyz *= 1.0 - (0.09 + 0.15 * smoothstep(3.0, 7.0, -seen.z)) / max(0.4, -seen.z);
  if (spark > 0.5) {
#ifdef WILD
    // A flash snaps off the ball, crooked, and a moment later another one somewhere else.
    float seed = part.y * 640.0 + mod(floor(clock * (7.0 + 5.0 * part.w) + part.z * 9.0), 128.0);
    vec4 d = dice4(seed);
    float lean = d.x * 6.2832, u = position.y, far = 0.4 + 0.45 * d.y;
    vec2 out1 = vec2(cos(lean), sin(lean)), aside = vec2(out1.y, -out1.x), way = out1 * far + aside * (crooked(u * 3.0 + 0.4, seed) - crooked(u * 3.0, seed)) * 1.5;
    seen.xy += (out1 * (0.12 + far * u) + aside * crooked(u * 3.0, seed) * 0.6 * u) * size;
    seen.z += (d.z - 0.3) * size * u;
    float wide = max(size * 0.045 * (1.0 - 0.8 * u), -seen.z * 0.0011) * step(d.w, 0.8);
#else
    // A spark is drawn out along its way, from its head at 1 to the end of its tail at 0.
    float turn = clock * (2.6 + 2.2 * part.w) + part.y * 6.2832 - (1.0 - position.y) * 1.5, lean = part.z * 6.2832;
    mat2 leaning = mat2(cos(lean), sin(lean), -sin(lean), cos(lean));
    vec2 way = leaning * vec2(-sin(turn), cos(turn) * 0.45);
    seen.xyz += vec3(leaning * vec2(cos(turn), sin(turn) * 0.45), sin(turn) * 0.9) * size * (0.5 + 0.09 * sin(clock * 1.9 + part.y * 40.0));
    // Round at its head and pointed at the end of its tail, but never thinner than a pixel or so, or it would flicker.
    float wide = max(size * 0.04 * position.y * sqrt(1.0 - pow(position.y, 9.0)), -seen.z * 0.0011);
#endif
    seen.xy += normalize(vec2(way.y, -way.x) + 1e-5) * position.x * wide * ball;
  } else {
    seen.xy += position.xy * size;
  }
  gl_Position = projectionMatrix * seen;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D stir;
uniform vec3 color;
uniform float clock, lit, ball, sun, veil, deep, pale;
varying vec2 at;
flat varying float spark;
#ifdef WILD
${CROOKED}
#endif
/** Bright threads that wind around the middle, faster there than further out. */
float threads(float far, float speed, float fine) {
#ifdef WILD
  float turn = floor(clock * 12.0) * 1.9 * speed + 4.0 * far;
#else
  float turn = clock * speed + 4.0 * far;
#endif
  vec2 p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * at;
  float line = 1.0 - abs(2.0 * texture2D(stir, p * fine + speed * 0.13).r - 1.0);
  line *= line;
  return line * line * line;
}
void main() {
  float light, cover;
  if (spark > 0.5) {
#ifdef WILD
    float head = 1.0 - 0.7 * at.y;
#else
    float head = at.y;
#endif
    light = (1.0 - at.x * at.x) * head * head * lit;
    cover = light * 0.6;
    gl_FragColor = vec4(mix(color, vec3(1.0), 0.8 * head * head * head), 1.0);
  } else {
    float far = length(at), soft = fwidth(at.x);
    if (far > 1.0) discard;
    // Gold light has no ball, only a bright heart.
    float glow = (1.0 - far) * (1.0 - far), solid = exp(-far * far * 26.0) * (1.0 - deep);
    vec3 inner = color + solid;
    if (ball > 0.0) {
      // Bolt: a round ball, deep blue at its edge and white in the middle, with threads of light winding inside it.
      float out1 = far / 0.32, wound = threads(far, 2.6, 0.62) + 0.7 * threads(far, -1.9, 0.9);
      float whole = smoothstep(1.0 + soft * 3.0, 0.86 - soft * 3.0, out1) * ball;
      inner = whole < solid ? inner : mix(color, color * color * vec3(1.0, 0.8, 1.0), smoothstep(0.25, 0.95, out1) * 0.75) + (exp(-out1 * out1 * 4.5) * 0.9 + wound * 0.5 * (1.0 - 0.4 * out1)) * pale;
      solid = max(solid, whole);
    }
    if (sun > 0.0) {
      // Ray: a small sun that turns slowly. Its rays taper to a point, and no two in a row are the same length.
#ifdef WILD
      // Tusk's spits. Every ray is thrown somewhere else again and again, so they never stand evenly around it.
      float slot = atan(at.y, at.x + 1e-5) * 1.7507, near = floor(slot + 0.5), own = mod(near + 11.0, 11.0);
      vec4 d = dice4(own * 17.0 + mod(floor(clock * 12.0), 256.0) * 211.0);
      float tip = 0.3 + 0.6 * d.x * d.x;
      near += (d.y - 0.5) * 0.7;
#else
      float slot = (atan(at.y, at.x + 1e-5) + clock * 0.3) * 1.7507, near = floor(slot + 0.5), own = mod(near, 11.0);
      float tip = 0.52 + 0.3 * fract(own * 0.618) + 0.04 * sin(clock * 1.7 + own * 2.4);
#endif
      float wide = 0.075 * (1.0 - far / tip), aside = abs(slot - near) * far / 1.7507;
      float disc = smoothstep(0.33 + soft, 0.22 - soft, far);
      solid = max(disc, smoothstep(-soft, 0.05 + soft, wide - aside) * (1.4 - 0.9 * far / tip)) * sun;
      inner = color + vec3(0.75, 0.75, 0.6) * exp(-far * far * 42.0) * pale;
    }
    // The glow gets deeper further out, and takes away some of what is behind it, or its colour would be lost on bright stone.
    gl_FragColor = vec4(mix(mix(color, color * color, (0.3 + 0.7 * far) * deep), min(inner, 1.0), solid), 1.0);
    light = max(solid, glow * 0.8) * lit;
    cover = max(solid, glow * veil) * lit;
  }
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * light, cover);
}`;

/** The shape that they all share: a square for the light, and a ribbon for each spark. */
let shape: THREE.BufferGeometry | undefined;
function lightShape(): THREE.BufferGeometry {
  if (shape) return shape;
  const position: number[] = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], part = new Array<number>(16).fill(0), index = [0, 1, 2, 0, 2, 3];
  for (let i = 0; i < SPARKS; i++) {
    for (let s = 0; s <= STEPS; s++) {
      const at = position.length / 3;
      for (const side of [-1, 1]) position.push(side, s / STEPS, 0), part.push(1, i / SPARKS, (i * 0.618) % 1, (i * 0.383) % 1);
      if (s) index.push(at - 2, at - 1, at, at, at - 1, at + 1);
    }
  }
  shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  shape.setIndex(index);
  return shape;
}

/** How a hunter holds their spell in this frame. */
export interface Hold {
  /** How much of it is in the hand, from 0 to 1. */
  lit: number;
  /** How far both hands are around a light that they gather, instead of holding it out. */
  hug: number;
  /** The flash of light as it leaves the hand, or as it is ready, and how much of that is gold. */
  flash: number;
  gilt: number;
  /** Tusk feeds his Ember: how far, and how much it blazes once it is ready. */
  fed?: number;
  blaze?: number;
  /** What they gather for a charged Bolt. It shines on them as well. */
  gathering: Gathering;
}

export class Held {
  /** Belongs where spells leave the hand. */
  readonly group = new THREE.Group();
  readonly flame: Flame;
  /** When Tusk's fire lashes out. */
  private fits?: Fits;
  private light: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private color = { value: new THREE.Color() };
  private spell?: SpellId;
  /** How far the spell has come up since it was taken up. */
  private up = 1;
  private clock = Math.random() * 50;
  /** The flame while it is being fed. Only then is it hot enough to bend the light behind it. */
  hot?: Flame;
  /** How much of its light there is, around 1. */
  glow = 0;

  /** `size` is how large it is up close, to fit the hand, and `wild` whether it is Tusk's. */
  constructor(private shine: Shine, private size: number, wild = false) {
    this.flame = new Flame(false, wild);
    if (wild) this.fits = new Fits();
    this.light = new THREE.Mesh(lightShape(), new THREE.ShaderMaterial({
      uniforms: { stir: { value: noise() }, color: this.color, clock: { value: 0 }, size: { value: 0 }, lit: { value: 0 }, ball: { value: 0 }, sun: { value: 0 }, veil: { value: 0 }, deep: { value: 0 }, pale: { value: 1 } },
      defines: wild ? { WILD: 1 } : {}, vertexShader: VERTEX, fragmentShader: FRAGMENT, premultipliedAlpha: true, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    this.light.frustumCulled = false;
    this.group.add(this.light, this.flame.mesh);
  }

  update(p: Player, { lit, hug, flash, gilt, fed = 0, blaze = 0, gathering }: Hold, { dt, span }: Motion): void {
    const { spell } = p, { clamp, smoothstep } = THREE.MathUtils, color = magicColour(p, this.color.value).lerp(GILDED, gilt);
    if (spell !== this.spell) this.up = this.spell ? 0 : 1;
    this.spell = spell;
    this.up = clamp(this.up + (p.health > 0 ? dt / COMES_UP : -dt / GOES_OUT), 0, 1);
    this.clock = (this.clock + dt) % 1000;
    const much = lit * smoothstep(this.up, 0, 1), ember = spell === 'ember';

    const [wide, tall] = (['wide', 'tall'] as const).map((way) => this.fits ? WILD.rest[way] + fed * WILD.fed[way] + blaze * WILD.blaze[way] + (fed ? flash * WILD.flash[way] : 0) : FLAME[way] * this.size) as [number, number];
    const larger = visible(tall, LEAST.tall, span) / tall;
    // From afar there is more colour and less white in it, or every small light would look the same.
    const away = smoothstep(span, 5, 14);
    if (this.fits) {
      this.fits.update(Math.max(fed, blaze), dt);
      this.flame.flare = this.fits.flare;
      // It may lash out any way but at him.
      this.group.getWorldPosition(this.flame.wild!.away).sub(p.pos).setY(0).normalize();
    }
    this.flame.update(dt, ember ? wide * larger * much : 0, ember ? tall * larger * much : 0, Math.max(fed * 0.6, blaze) - 1.4 * away * (1 - fed));
    // Fingers stand out before the fire up close. From afar they would only darken the brightest part of it.
    this.flame.mesh.material.uniforms.nearer!.value = 0.2 * away;
    this.hot = ember && fed ? this.flame : undefined;

    const { uniforms } = this.light.material;
    // Ray's light sinks after a shot, and calmly comes back.
    const ready = gathered(p) ** 2, golden = Math.max(gilt, smoothstep(p.over, 0.75, 1));
    const bright = much * (0.4 + 0.6 * ready);
    this.glow = bright * (ember ? this.flame.light : 1);
    // A flame has a light of its own, so this one only shows while it is fed, and as it leaves the hand.
    const shown = (ember ? Math.max(smoothstep(fed, 0, 0.3), Math.min(1, flash * 2)) : 1) * much;
    this.light.visible = shown > 0.01;
    uniforms.clock!.value = this.clock;
    uniforms.lit!.value = shown * (0.85 + 0.15 * ready) * (1 - 0.6 * hug);
    // Gold light pours out of the hand and leaves no ball in it.
    uniforms.ball!.value = spell === 'bolt' ? (1 - hug) * (1 - golden) : 0;
    uniforms.deep!.value = 1 - 0.8 * golden;
    uniforms.sun!.value = spell === 'ray' ? 1 : 0;
    uniforms.pale!.value = 1 - 0.65 * away;
    // It must not veil the light that they gather.
    uniforms.veil!.value = 0.6 * (1 - hug);
    uniforms.size!.value = visible(REACH * this.size, LEAST.reach, span) * (0.6 + 0.4 * much) * (0.65 + 0.35 * ready) * (1 + p.charge * 0.8 + (p.over >= 1 ? 0.5 : 0) + blaze * 0.6 + flash);

    const flicker = ember ? 1 + Math.sin(this.clock * 23) * 0.06 + Math.sin(this.clock * 37) * 0.05 : 1, own = LAMP[spell] * bright * flicker * (1 + fed + flash);
    if (gathering.light > own) this.shine.lamp(this.group, gathering.color.value, gathering.light);
    else this.shine.lamp(this.group, color, own);
  }
}

import * as THREE from 'three';
import { HUNTERS, type HunterId, type SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import type { Carried } from './carry';
import { gathered, openHand } from './figure';
import { Shine } from './change';
import { Conjured } from './conjure';
import { Flame } from './flame';
import { Firelight } from './firelight';
import { Flick, type Force, releaseOf } from './flick';
import type { Cloth } from './garb';
import { Hand } from './hand';
import { handIdle, Idle } from './idle';
import { HandChain } from './jewellery';
import { kindle, LOB, lobDrawn, lobHand, lobKindled } from './lob';
import { atPeak, BRUTE, glowSprite, LEATHER, magicColour, OVERCHARGED, shaded, SKIN, SPELL_COLOURS, surface } from './palette';
import { GOLDEN } from './radiance';
import { burst, pain, RECOILED, recoilOf } from './recoil';
import { grid } from './shape';
import { Sleeve } from './sleeve';
import { Streak } from './streak';
import { surfaceRay } from './surfaceRay';
import { Fits } from './unruly';

// The casting arm seen in first person. Each spell has its own hand gesture, and switching spells
// moves every joint from one gesture to the next.

/** Finger angles in radians. Curl bends towards the palm, spread leans away from the middle finger, twist turns the thumb about its length. */
interface Finger {
  curl: [number, number, number];
  spread: number;
  twist: number;
}

interface Gesture {
  /** Where the forearm points: up, then to the left. */
  arm: [number, number];
  /** How the wrist bends: up, then towards the thumb. */
  wrist: [number, number];
  /** Turns the forearm. With none the palm faces down. */
  roll: number;
  offset: [number, number, number];
  digits: [Finger, Finger, Finger, Finger, Finger]; // thumb to little finger
  /** Where the magic gathers, relative to the wrist. Without one, it is the tip of the index finger. */
  focus?: [number, number, number];
  /** How big the magic is at rest. */
  glow: number;
  /** Draws the glow this much further from the eye, so its flat picture never cuts through the hand. */
  behind: number;
  /** How casting kicks the hand at full strength: metres towards the eye, and how far the forearm and the wrist flick up. A quick Bolt has a movement of its own instead. */
  cast: { back: number; lift: number; flick: number };
}

const finger = (a: number, b: number, c: number, spread = 0, twist = 0): Finger => ({ curl: [a, b, c], spread, twist });

const GESTURES: Record<SpellId, Gesture> = {
  // Reaching out as if to take hold of a ball. The hand carries on in line with the forearm, bent back a little, with
  // the fingers hooked over at the tips and the thumb apart. It opens into CHARGED as the spell builds.
  bolt: {
    arm: [0.45, 0.1],
    wrist: [0.45, 0],
    roll: 0.05,
    offset: [0, -0.014, 0],
    digits: [finger(0.05, 0.5, 0.55, 0.05, 0.45), finger(0.05, 0.85, 0.55, 0.18), finger(0.04, 0.92, 0.5, 0.04), finger(0.12, 1, 0.55, -0.08), finger(0.22, 1.05, 0.55, -0.2)],
    focus: [-0.032, -0.028, -0.073],
    glow: 0.034,
    behind: 0.1,
    cast: { back: 0, lift: 0, flick: 0 },
  },
  // The palm turns up and cups a flame.
  ember: {
    arm: [0.32, 0.28],
    wrist: [-0.05, -0.1],
    roll: -2.95,
    offset: [-0.02, -0.035, -0.02],
    digits: [finger(0.1, 0.15, 0.2, -0.1), finger(0.3, 0.4, 0.3, 0.1), finger(0.28, 0.4, 0.3), finger(0.34, 0.44, 0.3, -0.04), finger(0.42, 0.45, 0.3, -0.12)],
    focus: [0, -0.078, -0.06],
    glow: 0.05,
    behind: -0.1,
    cast: { back: 0, lift: 0, flick: 0 },
  },
  // One finger points at the target. The wrist is raised, so that the finger dips from its knuckle to lie along the aim
  // and leads the eye to the crosshair. The others are tucked in under the palm, and the thumb
  // lies along the side of the hand, nearly straight.
  ray: {
    arm: [0.34, 0.19],
    wrist: [0.37, 0.13],
    roll: -0.17,
    offset: [0, 0, 0],
    digits: [finger(0.36, 0.27, 0.3, -0.24, 0.22), finger(0.35, 0.13, 0.06, 0.07), finger(1.08, 1.5, 0.75, 0.02), finger(1.2, 1.6, 0.8), finger(1.25, 1.6, 0.8, -0.05)],
    glow: 0.034,
    behind: 0,
    cast: { back: 0, lift: 0, flick: 0 },
  },
};

/**
 * Bolt at full charge: an open hand held up, palm to the enemy, fingers wide. The power in it has pushed the hand back
 * towards the shoulder. Things grow and spread out as they near the eye, so the place makes up for that: the wrist
 * stays at the same height on the screen and only slides a little outwards.
 */
const CHARGED: Gesture = {
  arm: [0.4, 0.12],
  wrist: [0.95, 0.04],
  roll: 0.1,
  offset: [-0.014, 0.002, 0.056],
  digits: [finger(-0.1, 0, 0.05, 0.1), finger(-0.02, 0.08, 0.06, 0.14), finger(-0.06, 0.05, 0.05, 0.03), finger(0, 0.1, 0.07, -0.07), finger(0.06, 0.14, 0.1, -0.18)],
  focus: [-0.034, -0.05, -0.058],
  glow: 0.05,
  behind: 0.12,
  cast: { back: 0.085, lift: 0.24, flick: 0.2 },
};

/**
 * Tusk's Bolt: an easy reach that carries on from his forearm. His fingers are too thick to splay or fold far, so they
 * only fan a little, bent as if around a boulder.
 */
const HEAVY: Gesture = {
  arm: [0.4, 0.2],
  wrist: [0.78, 0],
  roll: 0.15,
  offset: [0, -0.03, 0],
  digits: [finger(0.2, 0.5, 0.75, -0.36, 0.3), finger(0.08, 0.62, 0.42, 0.2), finger(0.08, 0.66, 0.42, 0.04), finger(0.12, 0.7, 0.42, -0.13), finger(0.18, 0.7, 0.42, -0.3)],
  focus: [-0.03, -0.047, -0.07],
  glow: 0.034,
  behind: 0.1,
  cast: { back: 0, lift: 0, flick: 0 },
};

/** The same at full charge: the hand comes up and opens. */
const HEAVY_CHARGED: Gesture = {
  ...HEAVY,
  wrist: [0.98, 0],
  roll: 0.2,
  digits: [finger(0.1, 0.35, 0.7, -0.26, 0.2), finger(0, 0.2, 0.2, 0.22), finger(-0.03, 0.18, 0.2, 0.04), finger(0.02, 0.22, 0.2, -0.14), finger(0.08, 0.28, 0.25, -0.32)],
  glow: 0.05,
  behind: 0.12,
  cast: { back: 0.085, lift: 0.24, flick: 0.2 },
  focus: [-0.045, -0.055, -0.07],
};

/** Tusk's Ember, with the end of his thumb curled in over the flame. */
const HEAVY_CUP: Gesture = {
  ...GESTURES.ember,
  digits: [finger(0.1, 0.4, 0.7, -0.1), ...GESTURES.ember.digits.slice(1)] as Gesture['digits'],
};

/** Tusk's Ray: a fist with one claw out, and the thick thumb straight beside it, low enough that the pointing finger stands clear. */
const HEAVY_POINT: Gesture = {
  ...GESTURES.ray,
  arm: [0.34, 0.26],
  wrist: [0.3, 0.08],
  roll: -0.1,
  digits: [finger(0.42, 0.25, 0.3, -0.28, 0.1), finger(0.22, 0.12, 0.08, 0.06), finger(1.05, 1.3, 0.65, 0.02), finger(1.15, 1.35, 0.65, -0.04), finger(1.2, 1.35, 0.65, -0.1)],
};

/**
 * The same hand serves both hunters, moved by `place`: right, up and towards the eye. Tusk's is heavier and darker, and
 * always looks bigger than Kestrel's on the screen, but sits further to the side to keep the view clear. `charged` is
 * Bolt at full charge.
 */
const HANDS: Record<HunterId, { size: number; tint: number; nail: number; place: Record<SpellId, [number, number, number]>; gestures: Record<SpellId, Gesture>; charged: Gesture }> = {
  kestrel: { size: 0.9, tint: 0xffffff, nail: 0xf2c4b6, place: { bolt: [0.015, -0.025, -0.035], ember: [0.015, -0.03, -0.035], ray: [0.015, -0.02, -0.035] }, gestures: GESTURES, charged: CHARGED },
  tusk: { size: 1.3, tint: 0x96705a, nail: 0x54483a, place: { bolt: [0.075, -0.055, -0.115], ember: [0.15, -0.12, -0.155], ray: [0.075, -0.045, -0.115] }, gestures: { bolt: HEAVY, ember: HEAVY_CUP, ray: HEAVY_POINT }, charged: HEAVY_CHARGED },
};

/** How a charge draws the hand back, ready to throw: its place, and how far the forearm and the wrist tip up. */
const DRAWN = { place: [0.02, -0.035, 0.075], arm: -0.32, wrist: 0.3 };

/** How much further an overcharge pushes the hand back. */
const STRAINED = 0.018;

/** How the hand swings back into place after a cast, as a weight on a spring: how quick it is, and how much it is held back. */
const SPRING = { speed: 30, damping: 0.8 };

/** How a quick Bolt opens the hand: the share of each finger's bend that it loses, and how far they fan out, from the thumb to the little finger, in radians. */
const OPENED = { bend: 0.62, grip: [[0.25, 0.6, 0.5], [0.45, 1, 0.7]], knuckle: 0.1, fan: [0.12, 0.17, 0.04, -0.1, -0.2] };

/** How big a star of light each kind of Bolt leaves in the palm. */
const STAR: Record<Force, number> = { quick: 0.42, full: 0.7, gold: 0.85 };

/** How each hunter's hand is held when Ray has burst it open: fingers apart, hooked at the ends with the strain. */
const BURST: Record<HunterId, Gesture['digits']> = {
  kestrel: [finger(0.02, 0.12, 0.35, 0.2, 0.3), finger(-0.04, 0.3, 0.3, 0.17), finger(0.02, 0.4, 0.36, 0.04), finger(0.1, 0.46, 0.38, -0.1), finger(0.16, 0.5, 0.4, -0.27)],
  tusk: [finger(0.1, 0.25, 0.5, 0.05, 0.2), finger(0, 0.32, 0.3, 0.2), finger(0.04, 0.4, 0.34, 0.04), finger(0.1, 0.44, 0.36, -0.13), finger(0.16, 0.48, 0.38, -0.3)],
};
/** Seconds of rest before the hand plays with its spell, and between one time and the next. */
const REST = { first: 3.5, every: 8 };

/** Sparks that gather for a new flame. */
const MOTES = 10;

/** How much more the hand's own movements bend its flame than the hunter's do. They are small, and right before your eyes. */
const SWINGS = 3;

const ELBOW = new THREE.Vector3(), FINGERTIP = new THREE.Vector3(), HEART = new THREE.Vector3();

/**
 * Where a flame sits in a cupped hand, in the palm's space, and how far apart the outer knuckles are, in metres. It comes
 * from the hand itself, so that the fire fits a hand of any shape.
 */
function cup(hand: Hand, { digits }: Gesture, size: number): { place: [number, number, number]; across: number } {
  digits.forEach(({ curl, spread, twist }, i) => hand.bend(i, curl, spread, twist));
  hand.root.updateMatrixWorld(true);
  const [knuckles, ends] = [4, 6].map((first) => [0, 3, 6, 9].map((i) => hand.palm.worldToLocal(hand.bones[first + i]!.getWorldPosition(new THREE.Vector3()))));
  const mean = (points: THREE.Vector3[], axis: 'y' | 'z') => points.reduce((sum, point) => sum + point[axis] / points.length, 0);
  return { place: [0, mean(ends!, 'y') * 1.65, mean(knuckles!, 'z') * 0.86], across: knuckles![0]!.distanceTo(knuckles![3]!) * size };
}

export class CastingArm {
  readonly group = new THREE.Group();
  private hand: Hand;
  private shine: Shine;
  private chain?: HandChain;
  private sleeve?: Sleeve;
  private magic = new THREE.Group();
  private halo = glowSprite(0xffffff, 1);
  private core = glowSprite(0xffffff, 1);
  private motes = Array.from({ length: MOTES }, () => glowSprite(0xffffff, 0.012));
  /** Bolt's light in the palm and Ray's on the fingertip. Each stays where it belongs, and goes out when its spell is put away. */
  private bolt: Conjured;
  private ray: Conjured;
  /** When Tusk's magic lashes out. Kestrel's never does. */
  private fits?: Fits;
  readonly flame = new Flame(true);
  private firelight: Firelight;
  private cup: ReturnType<typeof cup>;
  private idle: Idle;
  /** The line of light that an idle finger draws. */
  private streak = new Streak();
  private aim = { yaw: 0, pitch: 0 };
  /** Seconds since Ray was cast. */
  private struck = Infinity;
  private pose = structuredClone(GESTURES.bolt);
  /** Where Bolt's light is in the palm. It moves as the hand opens around it. */
  private palmed: number[];
  private opened = 0;
  private place: [number, number, number];
  private kick = 0;
  private recoil = 0;
  /** How far the cast has thrown the hand, how fast that changes, and which way it leans. */
  private jolt = 0;
  private jolting = 0;
  private lean = 0;
  private flick: Flick;
  /** Seconds until the light of a quick Bolt leaves the hand, and how strong it is. */
  private waiting = 0;
  private strength = 0;
  private force: Force = 'quick';
  /** How much of the throw of a Bolt is seen. A half opened hand hides some of a quick one. */
  private thrust = 1;
  private flash = 0;
  /** Seconds since Ember was thrown, and how far the hand was drawn back at the time and is now. */
  private thrown = Infinity;
  private from = 0;
  /** Seconds since the flame in the hand began, below zero while there is none, and the spell last held. */
  private born = Infinity;
  private held: SpellId;
  private drawn = 0;
  private color = new THREE.Color();
  /** How far the magic has swelled into its strongest state, and the burst of light as it does. */
  private swell = 0;
  /** How far Kestrel's fingertips have curled in to hold a full charge. An overcharge forces them straight. */
  private clench = 0;
  private pop = 0;
  /** How bright the light on the fingertip is. It goes out as Ray is cast, and flares when Ray is ready again. */
  private lit = 1;
  private wasFull = false;
  private time = 0;

  /** `cloth` is for a long sleeve. Without it the arm is bare. */
  constructor(private hunter: HunterId, cloth?: Cloth) {
    const { size, tint, nail } = HANDS[hunter];
    this.flick = new Flick(hunter);
    this.hand = new Hand(tint, nail, hunter === 'tusk');
    this.cup = cup(this.hand, HANDS[hunter].gestures.ember, size);
    this.idle = new Idle(hunter, REST.first, REST.every);
    this.group.add(this.hand.root, this.streak.mesh);
    this.group.scale.setScalar(size);
    // Each hunter starts with their own spell in hand.
    this.held = HUNTERS[hunter].spell;
    this.place = [...HANDS[hunter].place[this.held]];
    this.palmed = [...HANDS[hunter].gestures.bolt.focus!];
    if (hunter === 'tusk') this.fits = new Fits();
    [this.bolt, this.ray] = [new Conjured(false, !!this.fits), new Conjured(true, !!this.fits)];
    if (this.held !== 'ember') this[this.held].rise();

    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = shaded(new THREE.Mesh(geometry, material));
      parent.add(mesh);
      return mesh;
    };
    const ray = surfaceRay(this.hand.skin.geometry);
    if (cloth) this.hand.root.add((this.sleeve = new Sleeve(this.hand, cloth, ray)).mesh);
    else add(this.hand.root, this.hand.forearm(), surface(SKIN[hunter], { roughness: 0.52, rim: 0.35 }));
    if (hunter === 'kestrel') this.chain = new HandChain(this.hand, ray, this.sleeve);
    else this.dressTusk(add);

    this.magic.add(this.halo, this.core, this.flame.mesh, ...this.motes);
    this.shine = new Shine(this.group, 0xffffff);
    this.firelight = new Firelight(this.group);
    this.hand.palm.add(this.magic, this.bolt.mesh, this.ray.mesh);
  }

  /** Leather wound around the forearm in overlapping turns, with a gold band. */
  private dressTusk(add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => THREE.Mesh): void {
    const { lerp, smoothstep } = THREE.MathUtils;
    const from = 0.012, to = 0.4, turns = 15;
    const radius = (z: number) => 0.0535 + 0.041 * smoothstep(z, 0.02, 0.3);
    const wraps = grid(48, 120, (u, v, out) => {
      const angle = -u * Math.PI * 2, z = lerp(from, to, v);
      const wind = v * turns + 0.32 * Math.sin(angle + 0.8) + 0.08 * Math.sin(angle * 2 + v * 9);
      const layer = wind - Math.floor(wind);
      // Each turn starts thin and ends in a raised edge that covers the next. The first one tucks in at the wrist.
      const reach = radius(z) + 0.0085 * layer ** 1.4 * (layer > 0.93 ? (1 - layer) / 0.07 : 1) - 0.008 * (1 - smoothstep(v, 0, 0.02));
      out.set(Math.cos(angle) * reach, Math.sin(angle) * reach * 0.92, z);
    });
    add(this.hand.root, wraps, surface(LEATHER, { roughness: 0.75, rim: 0.4, doubleSided: true, grain: { strength: 0.22, scale: [300, 300, 300] } }));
    const gold = surface(BRUTE.gold, { metalness: 0.75, roughness: 0.35 });
    const z = 0.062, r = radius(z) + 0.0075;
    const band = grid(48, 10, (u, v, out) => {
      const angle = -u * Math.PI * 2, a = v * Math.PI * 2, reach = r + Math.cos(a) * 0.0028;
      out.set(Math.cos(angle) * reach, Math.sin(angle) * reach * 0.92, z + Math.sin(a) * 0.0068 + 0.006 * Math.sin(angle));
    });
    add(this.hand.root, band, gold);
  }

  /** `force` is how hard a Bolt is thrown. */
  cast(spell: SpellId, strength: number, force: Force = 'quick'): void {
    if (spell === 'ember') {
      this.thrown = 0;
      this.from = this.drawn;
      return;
    }
    // A Bolt leaves as the palm opens.
    this.strength = Math.min(1, strength);
    this.force = force;
    this.waiting = spell === 'bolt' ? releaseOf(force) : 0;
    if (!this.waiting) this.kick = this.flash = this.strength;
    if (force !== 'quick') {
      this.thrust = 1;
      this.flick.start(0.6 + this.opened * 0.4, force);
      return;
    }
    if (spell === 'ray') {
      this.struck = 0;
      return;
    }
    const { speed, damping } = SPRING, loose = Math.sqrt(1 - damping ** 2);
    // The push that carries the hand exactly this far.
    const far = 0.35 + strength * 0.65 + this.swell * 0.3;
    this.jolting += far * speed * Math.exp((damping / loose) * Math.acos(damping));
    this.lean = (Math.random() * 2 - 1) * strength;
    this.flick.start(1 - this.opened);
  }

  /** Lets the spring pull the hand back. In small steps, so that it moves the same at any frame rate. */
  private settle(dt: number): void {
    const { speed, damping } = SPRING, steps = Math.ceil(dt * 240);
    for (let i = 0; i < steps; i++) {
      this.jolting -= (this.jolt * speed ** 2 + this.jolting * 2 * damping * speed) * (dt / steps);
      this.jolt += this.jolting * (dt / steps);
    }
  }

  /** Where the magic of the spell in hand is, in the space the arm is drawn in. */
  focus(out: THREE.Vector3): THREE.Vector3 {
    return (this.held === 'ember' ? this.magic : this[this.held].mesh).getWorldPosition(out);
  }

  /** How much there is of the light in the hand, around 1. It leaves with a throw, sinks after a Ray, and Tusk's is never steady. */
  get glow(): number {
    return this.firelight.glow * (this.held === 'ember' ? 1 : 0.5 + 0.5 * this[this.held].surge);
  }

  /** Whether they stand there with nothing to do, looking the same way. */
  private rests(p: Player, walking: boolean, ready: boolean): boolean {
    const { aim } = this, turned = Math.abs(p.yaw - aim.yaw) + Math.abs(p.pitch - aim.pitch);
    const rests = !walking && p.grounded && turned < 0.002 && p.spell === this.held && !p.charge && !p.inForm && ready && this.thrown > LOB.back && this.struck > RECOILED && !this.flick.moving && Math.abs(this.jolt) < 0.02;
    aim.yaw = p.yaw;
    aim.pitch = p.pitch;
    return rests;
  }

  /** `carried` is how the body carries the arm along. */
  update(p: Player, carried: Carried, aspect: number, dt: number): void {
    this.time += dt;
    const { walking } = carried;
    this.idle.update(p.spell, !this.rests(p, walking, gathered(p) === 1), (walking ? 0.35 : 1) * (1 - openHand(p.charge)) * (p.spell === 'ray' && gathered(p) < 0.6 ? 0.3 : 1), dt);
    const idle = handIdle(this.idle, this.hunter, p.spell, this.time);
    this.settle(dt);
    this.kick *= Math.exp(-dt * 11);
    this.recoil += (this.kick - this.recoil) * (1 - Math.exp(-dt * 30));
    this.flick.update(dt);
    if (this.waiting > 0 && (this.waiting -= dt) <= 0) this.kick = this.flash = this.strength;
    this.flash *= Math.exp(-dt * (this.flick.pouring ? 4.5 : 16));
    if (this.thrown < LOB.release && this.thrown + dt >= LOB.release) this.flash = 1;
    this.thrown += dt;
    const feeding = p.spell === 'ember' ? openHand(p.charge) : 0;
    this.drawn += (feeding * 0.7 - this.drawn) * (1 - Math.exp(-dt * (feeding ? 12 : 30)));
    const throwing = this.thrown < LOB.back, lob = lobHand(this.thrown);
    // Charging draws the hand back, ready to throw.
    const drawn = throwing ? this.from * lobDrawn(this.thrown) : this.drawn;
    // A flame is made anew after every throw, and whenever Ember is taken up.
    this.born = throwing && this.thrown > LOB.release ? lobKindled(this.thrown) : p.spell === 'ember' && this.held !== 'ember' ? 0 : this.born + dt;
    this.held = p.spell;
    const making = kindle(p.spell !== 'ember' || this.thrown < LOB.release ? Infinity : this.born);
    const over = p.over >= 1;
    const peak = atPeak(p), full = p.charge >= 1;
    if (peak && this.swell === 0) this.pop = 1;
    // Tusk's Bolt goes no further than full, so a smaller flash marks that.
    else if (full && !this.wasFull && this.hunter === 'tusk') this.pop = 0.6;
    this.wasFull = full;
    const ready = gathered(p);
    if (ready === 1 && this.lit < 1 && p.spell === 'ray') this.pop = 0.6;
    this.lit = ready === 1 ? 1 : 0.06 + 0.4 * ready ** 2;
    this.pop *= Math.exp(-dt * 7);
    // Another spell in hand hurries the hand back.
    this.struck += dt * (p.spell === 'ray' ? 1 : 3);
    this.swell = peak ? this.swell + (1 - this.swell) * (1 - Math.exp(-dt * 14)) : 0;
    // The hand opens as Bolt charges, and closes again a moment after the charge is let go.
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * (this.flick.pouring ? 0 : this.flick.strong ? 3.5 : 6)));
    const holding = this.hunter === 'kestrel' && p.spell === 'bolt' && p.charge > 0 && !over;
    this.clench += ((holding ? this.opened : 0) - this.clench) * (1 - Math.exp(-dt * (over ? 16 : 22)));
    const { gestures, charged } = HANDS[this.hunter];
    const goal = p.spell === 'bolt' ? mix(gestures.bolt, charged, this.opened) : gestures[p.spell];
    const ease = 1 - Math.exp(-dt * 16);
    const { pose, recoil } = this;
    blend(pose.arm, goal.arm, ease);
    blend(pose.wrist, goal.wrist, ease);
    blend(pose.offset, goal.offset, ease);
    blend(this.place, HANDS[this.hunter].place[p.spell], ease);
    pose.cast = goal.cast;
    pose.glow += (goal.glow - pose.glow) * ease;
    pose.behind += (goal.behind - pose.behind) * ease;
    pose.roll += (goal.roll - pose.roll) * ease;
    pose.digits.forEach((f, i) => {
      blend(f.curl, goal.digits[i]!.curl, ease);
      f.spread += (goal.digits[i]!.spread - f.spread) * ease;
      f.twist += (goal.digits[i]!.twist - f.twist) * ease;
    });

    const { cast } = pose, { jolt, struck } = this;
    const hit = recoilOf(struck), shiver = pain(struck, 0);
    const { arm, wrist, strong, tremor } = this.flick;
    this.thrust = strong ? 1 : this.thrust + (1 - this.opened - this.thrust) * (1 - Math.exp(-dt * 25));
    const { thrust } = this;
    // Kestrel's charged Bolt already holds the hand back, so it mostly jumps up before it springs forward.
    const braced = this.hunter === 'kestrel' && p.spell === 'bolt' ? this.opened * 0.6 : 0;
    const back = jolt * cast.back * (1 - braced) + (this.hunter === 'kestrel' && p.spell === 'bolt' ? this.swell * STRAINED : p.charge * 0.03);
    const shake = p.charge * 0.002 + this.swell * 0.0045 + tremor * 0.006;
    this.group.position.set(
      0.165 * Math.min(1, aspect) + pose.offset[0] + this.place[0] * Math.min(1, aspect) + carried.place[0] + (Math.random() - 0.5) * shake + drawn * DRAWN.place[0]! - lob.ahead * 0.08 + jolt * this.lean * 0.006 - arm.across * thrust + hit.right + shiver * 0.0022 + idle.place[0],
      -0.115 + pose.offset[1] + this.place[1] + idle.place[1] + carried.place[1] + (Math.random() - 0.5) * shake + drawn * DRAWN.place[1]! + lob.up + jolt * cast.lift * 0.08 + arm.up * thrust + hit.up + pain(struck, 1.4) * 0.0022,
      -0.36 + pose.offset[2] + this.place[2] + back + drawn * DRAWN.place[2]! - lob.ahead - arm.ahead * thrust + hit.back + idle.place[2] + carried.place[2],
    );
    const strain = this.swell * 0.014 + tremor * 0.03;
    this.group.rotation.set(pose.arm[0] + jolt * cast.lift + drawn * DRAWN.arm + lob.arm + arm.tip * thrust + hit.tip + (Math.random() - 0.5) * strain + idle.arm[0] + carried.arm[0], pose.arm[1] + (Math.random() - 0.5) * strain + jolt * this.lean * 0.03 + arm.swing * thrust - hit.swing + idle.arm[1] + carried.arm[1], 0);
    this.hand.root.rotation.z = pose.roll + jolt * this.lean * 0.05 + arm.roll * thrust + hit.roll + shiver * 0.02 + idle.roll + carried.roll;
    this.hand.palm.rotation.set(pose.wrist[0] + jolt * cast.flick + drawn * DRAWN.wrist + lob.wrist + wrist[0] * thrust + hit.wrist + pain(struck, 0.7) * 0.025 + idle.wrist[0] + carried.wrist[0], pose.wrist[1] + wrist[1] * thrust - hit.aside + idle.wrist[1] + carried.wrist[1], 0);

    pose.digits.forEach((f, i) => {
      const [knuckle, middle, lean] = idle.fingers[i]!, trailing = carried.fingers[i]!;
      // Ray's shot bursts all of them open. The little finger is the first to close again, and the pointing one the last.
      const { curl, spread, twist } = mixed(f, BURST[this.hunter][i]!, burst(struck, i)), hurt = pain(struck, i * 1.3) * 0.05;
      // Cupped fingers give way as Ember's flame grows between them.
      // They close in around the sparks of a new flame, and make room as it leaps up.
      const open = (1 - idle.loose[i]! * (i === 1 ? 0 : 0.85)) * (1 - Math.max(lob.open, p.spell === 'ember' ? p.charge * 0.6 : 0) * 0.8 + Math.max(0, making.gather * (1 - making.flame)) * 0.35);
      // The fingertips hook in around a charge. An overcharge pushes them out straight, trembling.
      const hook = this.clench * [0.5, 1.1, 1, 0.75, 0.7][i]! + this.swell * (Math.random() - 0.5) * 0.12;
      const cast = this.flick.finger(i), wide = cast.open * thrust, bent = open * (1 - wide * OPENED.bend);
      const hold = OPENED.grip[i ? 1 : 0]!.map((part) => part * (cast.grip * thrust + (Math.random() - 0.5) * tremor * 0.12));
      this.hand.bend(i, [
        curl[0] * open + knuckle + trailing - wide * OPENED.knuckle + hold[0]!,
        curl[1] * bent + middle + hook * 0.26 + hold[1]! + hurt,
        curl[2] * bent + middle * 0.6 + hook * 0.48 + hold[2]! + hurt,
      ], spread + lean + OPENED.fan[i]! * (cast.fan * thrust + idle.loose[i]!), twist);
    });

    this.group.updateMatrixWorld(true);
    this.sleeve?.update();
    this.chain?.update();
    // The light of someone who can't be hurt yet runs out through the fingers.
    this.shine.guard(p.shield, this.time, this.group.localToWorld(ELBOW.set(0, 0, 0.12)), this.group.localToWorld(FINGERTIP.set(0, 0.02, -0.2)));
    // Every spell has a place of its own on the hand, so its light never travels to where another one belongs.
    if (goal.focus && p.spell === 'bolt') blend(this.palmed, goal.focus, ease);
    this.bolt.mesh.position.fromArray(this.palmed);
    // Ray's hangs just off the end of the finger.
    const { bones, tip } = this.hand;
    this.hand.palm.worldToLocal(bones[6]!.localToWorld(this.ray.mesh.position.copy(tip.position).setLength(tip.position.length() + 0.009)));
    this.magic.position.fromArray(this.cup.place);
    // An idle hand moves its light about. Ember's palm faces up, so off the palm is upwards.
    const ember = p.spell === 'ember', light = p.spell === 'ember' ? undefined : this[p.spell].mesh;
    (light ?? this.magic).position.add(LIFT.set(idle.light[0], -idle.light[1], -idle.light[2]));

    // The light of an overcharged Bolt stays gold until it has gone out.
    const color = magicColour(p, this.color);
    const gilt = p.spell === 'bolt' && this.force === 'gold' ? Math.min(1, this.flash * 6) : 0;
    color.lerp(GILDED, gilt);
    const flicker = 1 + Math.sin(this.time * 23) * 0.06 + Math.sin(this.time * 37) * 0.05;
    this.conjure(p, color, gilt, ready, recoil, dt);
    // A shot blows the line away.
    this.streak.update(this.focus(HEART), idle.trail, YELLOW, 0.0075, dt * (1 + this.flash * 20));

    // The magic flares as it leaves, then gathers again.
    const fed = ember ? p.charge : 0;
    const spark = 0.012 * making.gather ** 3 * (1 - making.flame) + making.flare * 0.035;
    const size = (pose.glow * (1 - recoil * 0.7) * making.flame + spark + p.charge * 0.06 + this.swell * 0.045 + this.pop * (fed ? 0.2 : 0.07)) * flicker + this.flash * 0.09;
    this.halo.material.color.copy(color);
    this.core.material.color.copy(WHITE).lerp(color, this.swell);
    // Real flames have a light of their own, so Ember's only glows while it is being made, and as it leaves or leaps up.
    const alight = ember ? Math.min(1, 1 - making.flame + making.flare + this.pop + this.flash) : 0;
    this.halo.material.opacity = alight * 0.7;
    this.core.material.opacity = (1 - this.swell * 0.55) * alight * 0.6;
    this.halo.visible = this.core.visible = alight > 0.02;
    const spot = this.focus(new THREE.Vector3());
    const further = 1 + pose.behind / spot.length(); // the eye is at the origin
    this.halo.position.copy(this.magic.worldToLocal(spot.multiplyScalar(further)));
    this.core.position.copy(this.halo.position);
    this.halo.scale.setScalar(size * 2.4 * further);
    this.core.scale.setScalar(size * 0.9 * further);
    // The flames climb out of Tusk's palm as he feeds them, leap up when they are ready, and stay high.
    // A new one starts thin and white hot.
    const burning = ember ? Math.max(0, making.flame) : 0;
    // Flames burn upwards even as you look up or down, but not so far that you would look along them.
    const tilt = Math.max(-0.6, Math.min(0.6, carried.pitch * 0.6));
    const wide = 0.05 + this.cup.across * 0.8 + fed * 0.07 + this.swell * 0.04 + this.pop * 0.07, high = 0.07 + this.cup.across * 0.8 + fed * 0.14 + this.swell * 0.04 + this.pop * 0.13;
    this.flame.update(dt, burning ** 1.5 * wide, burning * high, Math.max(fed * 0.6, this.swell, 1 - burning), MOVES.fromArray(carried.moves), RISE.set(0, Math.cos(tilt), -Math.sin(tilt)), SWINGS);
    // A fire lights up the hand by itself, and already does as its sparks gather. Its light sways with the tongues.
    if (ember) {
      const fire = Math.max(burning, making.flare * 0.5, making.gather * 0.12);
      this.flame.middle(HEART).x += wide * (0.12 * Math.sin(this.time * 6.4) + 0.05 * Math.sin(this.time * 2.3));
      this.firelight.update(dt, 'ember', fire, HEART, high * Math.max(burning, 0.5), flicker ** 2 * (1 + fed * 0.5 + this.pop));
    }
    // Sparks spiral in from all round the hand, one after another, and meet where the new flame will be.
    this.motes.forEach((mote, i) => {
      const { gather } = making;
      mote.visible = gather > 0 && gather < 1;
      const inwards = THREE.MathUtils.smoothstep(gather, (i % 4) * 0.08, 0.76 + (i % 4) * 0.08);
      const turn = (i / MOTES) * Math.PI * 2 + inwards * 4, far = 0.1 * (1 - inwards);
      mote.material.color.copy(color);
      mote.position.set(Math.cos(turn) * far, (0.35 - (i % 3) * 0.45) * far, Math.sin(turn) * far);
      mote.scale.setScalar(0.016 * Math.min(1, gather * 5) * (1 - inwards * 0.4));
    });
  }

  /** The light of Bolt and Ray: how large and how bright each is in this frame. */
  private conjure(p: Player, color: THREE.Color, gilt: number, ready: number, recoil: number, dt: number): void {
    const { swell, pop, flash, opened } = this, star = flash * STAR[this.force], bolt = p.spell === 'bolt', charge = bolt ? p.charge : 0, gold = Math.max(swell, gilt);
    this.unleash(charge, dt);
    // It leaves with the cast, then gathers again.
    this.bolt.update({
      held: bolt, color: bolt ? TINT.copy(color).lerp(GOLDEN, gold) : BLUE,
      ball: bolt ? (0.0145 + charge * 0.0195 + swell * 0.007 + pop * 0.01) * (1 - recoil * 0.75) : 0.0145,
      reach: 0.055 + charge * 0.065 + (bolt ? swell * 0.03 + pop * 0.045 + star * 0.11 : 0), behind: 0.1 + 0.02 * opened,
      lit: 1, charge, heat: bolt ? Math.max(swell, pop) : 0, burst: bolt ? swell * 0.5 + star * 1.6 + pop : 0, gold, gather: 1,
    }, dt);
    const ray = p.spell === 'ray', left = ray ? Math.max(this.lit, flash) : 1;
    this.ray.update({
      held: ray, color: ray ? color : YELLOW, ball: 0.0085 * (0.5 + 0.5 * left) + (ray ? pop * 0.003 : 0), reach: 0.054 * (0.6 + 0.4 * left) + (ray ? pop * 0.02 + flash * 0.02 : 0), behind: 0.012,
      lit: left, charge: 0, heat: ray ? pop : 0, burst: ray ? pop * 0.5 : 0, gold: 0, gather: ray ? THREE.MathUtils.smoothstep(ready, 0.45, 1) : 1,
    }, dt);
    if (bolt) this.firelight.update(dt, 'bolt', this.bolt.glow * (1 - recoil * 0.4), this.bolt.mesh.getWorldPosition(HEART), 0.07 + charge * 0.06, (1 + charge * 1.2 + swell + pop + star * 1.5) * this.bolt.surge, gold);
    else if (ray) this.firelight.update(dt, 'ray', this.ray.glow, this.ray.mesh.getWorldPosition(HEART), 0.06, (1 + pop) * this.ray.surge);
  }

  /** Lets Tusk's magic lash out: Bolt's at each of his claws, and Ray's at his thumb and back along the finger that points. */
  private unleash(charge: number, dt: number): void {
    const { fits, hand } = this, { claws } = hand as { claws?: readonly THREE.Vector3[] };
    if (!fits) return;
    fits.update(charge, dt);
    for (const light of [this.bolt, this.ray]) {
      light.lash = fits.flare;
      if (light.mesh.visible) light.ends.forEach((end, i) => {
        if (i && light === this.ray) hand.bones[ALONG[i - 1]!]!.localToWorld(end.set(0, 0.018, 0));
        else hand.bones[3 + i * 3]!.localToWorld(end.copy(claws?.[i] ?? hand.tip.position));
        light.mesh.worldToLocal(end);
      });
    }
  }
}

/** A finger part of the way from one pose to another. */
function mixed(from: Finger, to: Finger, amount: number): Finger {
  const between = (a: number, b: number) => a + (b - a) * amount;
  return { curl: from.curl.map((v, i) => between(v, to.curl[i]!)) as Finger['curl'], spread: between(from.spread, to.spread), twist: between(from.twist, to.twist) };
}

/** The gesture part of the way from one to another. */
function mix(from: Gesture, to: Gesture, amount: number): Gesture {
  const pose = structuredClone(from);
  const between = (a: number, b: number) => a + (b - a) * amount;
  blend(pose.arm, to.arm, amount);
  blend(pose.wrist, to.wrist, amount);
  blend(pose.offset, to.offset, amount);
  if (pose.focus && to.focus) blend(pose.focus, to.focus, amount);
  pose.roll = between(from.roll, to.roll);
  pose.glow = between(from.glow, to.glow);
  pose.behind = between(from.behind, to.behind);
  pose.digits.forEach((f, i) => {
    blend(f.curl, to.digits[i]!.curl, amount);
    f.spread = between(f.spread, to.digits[i]!.spread);
    f.twist = between(f.twist, to.digits[i]!.twist);
  });
  for (const key of ['back', 'lift', 'flick'] as const) pose.cast[key] = between(from.cast[key], to.cast[key]);
  return pose;
}

/** The joints that Ray's flashes creep back to: three of the finger that points, and one of the next. */
const ALONG = [6, 5, 4, 8];
const LIFT = new THREE.Vector3(), MOVES = new THREE.Vector3(), RISE = new THREE.Vector3();
const WHITE = new THREE.Color(0xffffff), BLUE = new THREE.Color(SPELL_COLOURS.bolt), YELLOW = new THREE.Color(SPELL_COLOURS.ray);
const GILDED = new THREE.Color(OVERCHARGED), TINT = new THREE.Color();

function blend(from: number[], to: number[], amount: number): void {
  to.forEach((v, i) => (from[i]! += (v - from[i]!) * amount));
}

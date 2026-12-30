import * as THREE from 'three';
import type { HunterId, SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import type { Body } from './body';
import { openHand, type Motion } from './figure';
import { Flick, type Force, releaseOf, throwBody, throwEnd } from './flick';
import { type Footing, type Gait, Steps } from './gait';
import { clenched, type Hurl, Hurler, type Moment } from './hurl';
import { bodyIdle, type BodyIdle, Idle } from './idle';
import { FINGERS, type HandPose, turn, type ArmPose } from './limbs';
import { follow, type Keys, kindle, LOB, lobArm, lobDrawn, lobKindled, lobPush } from './lob';
import { burst, pain, RECOILED, recoilOf } from './recoil';
import { mix, type Stance } from './stance';
import { type Arc, reach, type Swing, swung } from './swing';
import { gradeOf, Sole } from './treads';
import { type Wind, windOf, type Windup, woundUp } from './windup';

// How both hunters stand, run, jump and cast. Feet are placed on the ground first and the legs bend to reach them, so
// the body can crouch, lean and twist above them in any direction of travel.

/** The moves of one spell: standing with it in hand, aiming it, charging it, and the moment it leaves the hand. */
interface Cast {
  idle: Stance;
  ready: Stance;
  /** Drawn back to charge, or gathering light for as long as the charge lasts. */
  charge: Stance | Windup;
  strike: Stance;
  /** The strike of an overcharged Bolt, where it differs. */
  push?: Stance;
  /** How quickly the arm comes back from the strike. Bolt follows a movement of its own instead. */
  recover?: number;
  /** Fire on the palm on a run. */
  carry?: Carry;
  /** Fire that is heaved up and hurled with the whole body. It takes the place of all but `idle` and `carry`. */
  hurl?: Hurl;
}

/**
 * How fire is carried on a run: out at the side, where the wind blows it past them. This much is left of a running arm's swing, and of
 * how hard it beats down in a second jump in the air: a hand that points down would have the fire burn up along its arm.
 */
export interface Carry {
  right: Stance['right'];
  hand: Moment['hand'];
  pump: number;
  beat: number;
}

type Way = 'run' | 'strafe' | 'back';

export interface Style {
  /** Standing: half the distance between the feet, how far the left foot leads, how far toes point out. */
  feet: { wide: number; lead: number; out: number };
  /** How the legs move running ahead, sideways and backwards. */
  gaits: Record<Way, Gait>;
  /** Running: half the distance between the feet, how far they lean into it, how much the body moves, and how the arms swing. */
  run: { narrow: number; lean: number; bounce: number; roll: number; arms: Swing };
  /** Breathing and shifting weight while standing. */
  restless: { pace: number; sway: number; bob: number };
  /** How the body is held on the run. The numbers mean the same as in a stance. */
  sprint: Stance['body'];
  /** The free arm as they see it themselves when they look down: hanging a little out from their side, and how it swings on a run. */
  own: { hanging: Stance['left']; arms: Arc };
  /** A second jump in the air: where the arms are thrown up to, and where they beat down to. */
  beat: { up: Stance['right']; down: Stance['right'] };
  casts: Record<SpellId, Cast>;
}

const { lerp, clamp, smoothstep } = THREE.MathUtils;
/** How low the hips sink on the run. */
const runningSink = (style: Style) => style.sprint[3] * 0.4 + 0.04;
const facing = (yaw: number) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
const frame = (along: THREE.Vector3, ahead: THREE.Vector3) => {
  const a = along.clone().normalize(), b = ahead.clone().addScaledVector(a, -ahead.dot(a)).normalize();
  return new THREE.Matrix4().makeBasis(a, b, new THREE.Vector3().crossVectors(a, b));
};
const AHEAD = new THREE.Vector3(0, 0, -1);
/** On stairs, for each metre up along the way they run: how far they lean into it, how far ahead their feet land, and how low they keep. */
const UPHILL = { lean: 0.35, reach: 0.3, low: 0.1 };
/** How long before a foot lands its knee is furthest ahead, as a share of two steps. */
const LEAD = 0.2;
/**
 * A second jump, in the air: how far the knees are tucked up, how far the arms are thrown up, how far the arms have beaten
 * down, how far the legs have kicked down, and how far the back arches (below zero it curls forwards).
 */
const AIR_JUMP: Keys = [
  [0, 0, 0, 0, 0, 0],
  [0.06, 0.85, 1, 0, 0, -0.8],
  [0.11, 1, 0.75, 0.2, 0, -1],
  [0.19, 0.35, 0, 1, 0.65, 0.3],
  [0.26, 0, 0, 0.95, 1, 1],
  [0.34, 0, 0, 0.65, 0.8, 0.8],
  [0.58, 0, 0, 0, 0, 0],
];
const AIR_JUMP_ENDS = AIR_JUMP.at(-1)![0]!;
/**
 * Someone who looks down at themselves sees most of their body when they stand upright and straight: how much is left then of each turn,
 * of one foot leading the other and of the lean into a run, how far the chest leans, how low the hips are, and how much lower the foot
 * that leads in a jump. Eyes go along with the chest they are above, so on a run no more than `sways` is left of how it moves below them,
 * and the feet are so many times further apart that both legs can be told from each other.
 */
const UPRIGHT = { turns: 0.15, lead: 0.4, into: 0.25, lean: -0.1, low: 0.02, knee: 0.16, sways: 0.45, wide: 1.8 };
/** Seconds of standing still before they play with the spell in hand, and between one time and the next. */
const REST = { first: 6, every: 9 };
/** How far each finger bends, from the thumb on, when Ray has burst the hand open. */
const STRAINED = [-0.1, 0.14, 0.24, 0.32, 0.38];
/** How far the casting arm points where they look while they only stand there, and with fire on the palm. It does so fully while casting. */
const WATCH = 0.7;
const WARY = 0.35;
/** How far ahead the hand goes for a quick Bolt in first person, in metres, which stretches the arm of a body right out. */
const REACH = 0.085;
/** Seen from further away, the sideways sweep and the snap of the wrist are larger: radians for each metre, and times as far. */
const SWEEP = 13;
const WRIST = 1.4;
/** How bright the light in the hand flares as each kind of Bolt leaves it. */
const FLASH: Record<Force, number> = { quick: 0.4, full: 0.8, gold: 1 };

export class Fighter {
  /** How far the casting arm is up, from 0 to 1. */
  raised = 0;
  /** How far they are into a run ahead on the ground, with their arms swinging, from 0 to 1. */
  sprinting = 0;
  /** Where each arm should be, left then right. The first person to change it is the hunter, when turning into an animal. */
  readonly arms: { pose: ArmPose; base: THREE.Quaternion; shoulder: [number, number] }[] = [-1, 1].map(() => ({ pose: { swing: 0, splay: 0, twist: 0, elbow: 0 }, base: new THREE.Quaternion(), shoulder: [0, 0] }));
  /** How far each hand trails behind its arm on the run, at the wrist. */
  private trailing = [0, 0];
  private hold = 0;
  private strike = 0;
  private sinceCast = 9;
  /** A charged Bolt is thrown with the whole body: how hard, how far the hips lunge after it and how far it throws the arm up. */
  private force: Force = 'quick';
  private lunge = 0;
  private kick = 0;
  /** How far an overcharged Bolt is being pushed out with both hands, from 0 to 1. */
  pushing = 0;
  /** The light that flares in the hand as a Bolt leaves it, and how much of it is gold. */
  flash = 0;
  gilt = 0;
  /** What the hand does in first person as it throws a Bolt. The arm and the hand of the body do the same. */
  private bolt: Flick;
  private throws = false;
  /** Seconds since Ember was thrown, how far the arm was drawn back at the time, and how much charge went with it. */
  private thrown = Infinity;
  private from = 0;
  private spent = 0;
  private drawn = 0;
  /** The fire that a heavy body heaves and hurls. */
  private hurler?: Hurler;
  /** How far they are into having fire on the palm, from 0 to 1. */
  private grasp?: number;
  /** How far they are into gathering a Bolt's light, how long they have held all of it, and how far it is turned over in their hands. */
  wind: Wind = windOf(0, 0);
  private holding = 0;
  turned = 0;
  /** How far both hands are around that light instead of out in front, from 0 to 1. */
  hug = 0;
  /** How far they are seen through their own eyes, from 0 to 1. */
  within = 0;
  /** How far the back foot has stepped out. */
  private braced = 0;
  /** How they stand, moving over from one spell's stance to the next. */
  private guard?: Stance;
  private moving = 0;
  private steps: Record<Way, Steps>;
  /** How far they are through two steps, from the moment the right foot lands, and the distance walked by then. */
  private phase = 0;
  private walked?: number;
  private way = new THREE.Vector2(0, -1);
  private face = 0;
  private backwards = false;
  /** How much of their movement is sideways, from 0 to 1. */
  private aside = 0;
  private forwards = 1;
  private air = 0;
  /** Which knee drives up in a jump: 1 is the right one. From a run, it is the one that was coming forwards. */
  private drive = 1;
  private lead = 1;
  /** How far they are from rising to falling, from 0 to 1. */
  private falling = 0;
  /** Seconds since they jumped in the air, and how many times they have since they left the ground. */
  private jumped = Infinity;
  private jumps = 0;
  private squash = 0;
  private landed = true;
  private idle: Idle;
  private wave = 0;
  private carried?: SpellId;
  /** On stairs: both feet, left then right, how steeply they climb, and how far the hips are moved after the lower foot. */
  private soles = [new Sole(0.13, 0.05), new Sole(0.13, 0.05)];
  private grade = 0;
  private dip = 0;
  /** How they breathe, drift and play while they stand there. */
  private resting?: BodyIdle;

  constructor(private body: Body, private style: Style, private hunter: HunterId) {
    this.bolt = new Flick(hunter);
    this.idle = new Idle(hunter, REST.first, REST.every);
    const { hurl } = style.casts.ember;
    if (hurl) this.hurler = new Hurler(hurl);
    const start = (name: string) => body.rest.get(name)!.start;
    const hip = start('thigh_r'), knee = start('calf_r'), ankle = start('foot_r');
    const leg = { hip: hip.y - ankle.y - runningSink(style), thigh: hip.distanceTo(knee), shin: knee.distanceTo(ankle) };
    const { run, strafe, back } = style.gaits;
    this.steps = { run: new Steps(run, leg), strafe: new Steps(strafe, leg), back: new Steps(back, leg, true) };
  }

  /** The spell leaves the hand. */
  cast(spell: SpellId, charge: number, force: Force = 'quick'): void {
    this.hold = 0.9;
    // Fire is only let go on the way round, so the arm has the time to come up.
    if (spell !== 'ember' || !this.hurler) this.raised = Math.max(this.raised, 0.45);
    this.sinceCast = 0;
    this.force = force;
    this.from = this.drawn;
    if (spell === 'ember') {
      this.thrown = 0;
      this.spent = charge;
      this.hurler?.throw();
    }
    if (spell === 'bolt') this.bolt.start(force === 'quick' ? 1 - openHand(charge) * 0.5 : 1, force);
  }

  /** Where their legs are in two steps, in radians: at 0 the right knee is furthest ahead, at half a turn the left one. */
  get inStep(): number {
    return (this.phase + LEAD) * Math.PI * 2;
  }
  /** How much they move like someone with fire on the palm, from 0 to 1. */
  get fiery(): number {
    return this.grasp ?? 0;
  }
  /** How much a heavy body shows of heaving that fire up and hurling it, from 0 to 1. */
  get heaving(): number {
    return this.hurler ? this.fiery * this.raised : 0;
  }
  /** How far the hand is out at the side with that fire on a run, from 0 to 1. It leaves there for a throw, and comes back to it. */
  private get carrying(): number {
    return this.fiery * this.sprinting * (this.hurler ? 1 : 1 - lobPush(this.thrown));
  }
  /** How much of Ember's flame is in the hand, from 0 to 1. A new one grows after every throw. */
  get held(): number {
    return this.thrown < LOB.release ? 1 : Math.max(0, kindle(lobKindled(this.thrown), this.hunter === 'tusk').flame);
  }
  /** The charge of an Ember that has been cast and is still in the hand. */
  get leaving(): number {
    return this.thrown < LOB.release ? this.spent : 0;
  }
  /** Whether they are throwing a charged Bolt. */
  get throwing(): boolean {
    return this.force !== 'quick' && this.sinceCast < throwEnd(this.force);
  }
  /** The free hand, with some life in its fingers. */
  loosen(free: HandPose): HandPose {
    if (!this.resting) return free;
    const hand = { ...free }, { hand: [roll, wrist, grip], left } = this.resting;
    hand.roll += roll * 0.3;
    hand.wrist += wrist * 0.4 + left[3] * 0.5 - this.trailing[0]!;
    // One finger after another, from the little one on.
    FINGERS.forEach((name, i) => (hand[name] += (Math.sin(this.wave - i * 0.6) * 0.1 - 0.02 * i) * this.idle.calm + grip * 0.25));
    return this.fingered(hand, this.heaving * (1 - this.sprinting), this.hurler?.now.free);
  }
  /** The casting hand, moved on from how it is held by what it throws, or by what it does at rest. */
  gesture(held: HandPose): HandPose {
    const carried = this.fingered(this.moved(held), this.carrying, this.style.casts.ember.carry?.hand);
    return this.fingered(carried, this.heaving, this.hurler?.now.hand);
  }
  /** A hand on its way from one pose to another, which is told as how far it is rolled, how far the wrist bends and how far the fingers close. */
  private fingered(hand: HandPose, share: number, to?: Moment['hand']): HandPose {
    if (!to || share < 0.001) return hand;
    const [roll, wrist, curl] = to, fingers = clenched(curl), now = { ...hand, roll: lerp(hand.roll, roll, share), wrist: lerp(hand.wrist, wrist, share) };
    for (const name of FINGERS) now[name] = lerp(hand[name], fingers[name], share);
    return now;
  }
  private moved(held: HandPose): HandPose {
    if (this.throws) {
      const { bolt, raised } = this, hand = { ...held };
      hand.wrist += bolt.wrist[0] * WRIST * raised;
      hand.roll += bolt.arm.roll * raised;
      FINGERS.forEach((name, i) => {
        const { open, grip } = bolt.finger(i);
        hand[name] += (grip - held[name] * open * 0.8) * raised;
      });
      return hand;
    }
    if (this.thrown < LOB.back && !this.hurler) return { ...held, wrist: held.wrist + lobArm(this.thrown).wrist * this.raised };
    if (this.carried === 'ray' && this.sinceCast < RECOILED) {
      const { sinceCast } = this, hand = { ...held };
      hand.wrist += recoilOf(sinceCast).wrist * 1.4 + pain(sinceCast, 0.7) * 0.05;
      // From outside, the fingers wait for the arm to come forward before they close.
      const open = Math.max(burst(sinceCast, 0), burst(sinceCast - 0.12, 0));
      FINGERS.forEach((name, i) => (hand[name] += (STRAINED[i]! - held[name]) * open + pain(sinceCast, i * 1.3) * 0.07));
      return hand;
    }
    if (!this.resting) return held;
    const hand = { ...held }, { hand: [roll, wrist, grip] } = this.resting;
    hand.roll += roll;
    hand.wrist += wrist - this.trailing[1]!;
    // Fingers that are closed open the furthest.
    FINGERS.forEach((name, i) => (hand[name] += grip * Math.min(1, held[name]) + Math.sin(this.wave - i * 0.6) * 0.05 * this.idle.calm));
    return hand;
  }

  /** How far the right knee is ahead of the left one at some point in their steps, from -1 to 1. */
  private stepAt(phase: number): number {
    return Math.cos((phase + LEAD) * Math.PI * 2);
  }

  /** Poses everything but the arms, which are left in `arms`. */
  update(p: Player, { time, dt, stride, drift, pitch, change, climb, within = 0 }: Motion): void {
    const { style } = this;
    const near = (rate: number) => 1 - Math.exp(-dt * rate);
    const bone = (name: string) => this.body.bones.get(name)!;
    const rest = (name: string) => this.body.rest.get(name)!.start;

    // ---- What they are doing ----
    this.sinceCast += dt;
    this.thrown += dt;
    if (change.amount > 0) this.hold = 0;
    this.hold = p.charge > 0 ? 0.5 : this.hold - dt;
    this.raised += ((this.hold > 0 ? 1 : 0) - this.raised) * near(this.hold > 0 ? 24 : 5);
    const striking = this.sinceCast < 0.09;
    this.bolt.update(dt);
    this.throws = p.spell === 'bolt' && this.bolt.moving;
    const thrown = p.spell === 'bolt' && this.force !== 'quick' && this.throwing ? throwBody(this.force, this.sinceCast) : undefined;
    // A quick Bolt takes the arm as far out as the hand goes in first person.
    if (thrown) this.strike += (thrown.strike - this.strike) * near(90);
    else if (p.spell === 'bolt') this.strike += (this.bolt.arm.ahead / REACH - this.strike) * near(90);
    else if (p.spell === 'ray') this.strike += (burst(this.sinceCast, 0) - this.strike) * near(90);
    else this.strike += ((striking ? 1 : 0) - this.strike) * near(striking ? 32 : style.casts[p.spell].recover!);
    const gold = thrown && this.force === 'gold';
    this.pushing += ((gold ? 1 : 0) - this.pushing) * near(gold ? 60 : 14);
    const leaves = this.sinceCast - dt - (this.force === 'quick' ? 0 : releaseOf(this.force));
    if (p.spell === 'bolt' && leaves <= 0 && leaves > -dt - 1e-6) this.flash = FLASH[this.force];
    else this.flash *= Math.exp(-dt * (this.bolt.pouring ? 4.5 : 16));
    this.gilt = this.force === 'gold' ? Math.min(1, this.flash * 6) : 0;
    this.lunge += ((thrown?.lunge ?? 0) - this.lunge) * near(thrown ? 60 : 14);
    this.kick += ((thrown?.kick ?? 0) - this.kick) * near(thrown ? 60 : 14);
    const winding = p.spell === 'bolt' && p.charge > 0;
    this.holding = p.charge >= 1 ? this.holding + dt : 0;
    // Kestrel goes on to gold. Tusk has all of it now, and it only gets harder to hold.
    if (winding) this.wind = windOf(p.charge, this.hunter === 'kestrel' ? p.over : smoothstep(this.holding, 0, 0.5));
    const draw = p.spell === 'bolt' ? (winding ? this.wind.begun : 0) : openHand(p.charge);
    this.drawn += (draw - this.drawn) * near(draw > this.drawn ? 30 : 22);

    const { hurler } = this, { hurl, carry } = style.casts.ember, fire = p.spell === 'ember' ? 1 : 0;
    hurler?.update(fire * p.charge, smoothstep(this.holding, 0, 0.5), time, dt);
    // Turning to another spell in the middle of a throw, they go over from one to the other.
    if (carry) this.grasp = this.grasp === undefined ? fire : this.grasp + (fire - this.grasp) * near(14);

    const pace = Math.hypot(drift.x, drift.z);
    this.moving += (Math.min(1, pace / 6) - this.moving) * near(12);
    if (pace > 0.5) {
      this.way.lerp(new THREE.Vector2(drift.x / pace, drift.z / pace), near(14));
      this.backwards = this.way.y > (this.backwards ? 0.25 : 0.45);
    }
    // While they turn round, `way` shrinks and grows again, and so do the steps.
    const { way } = this, facingBack = this.backwards ? -1 : 1;
    this.forwards += (facingBack - this.forwards) * near(14);
    const { forwards } = this;
    // Hips face the way they run. Going backwards or sideways they stay turned towards the fight.
    const heading = clamp(Math.atan2(-way.x * facingBack, -way.y * facingBack), -1.5, 1.5);
    this.face += (heading * this.moving - this.face) * near(11);
    if (!p.grounded && this.landed) {
      this.landed = false;
      this.drive = this.lead = this.moving > 0.5 && this.stepAt(this.phase) < 0 ? -1 : 1;
      this.falling = 0;
    } else if (p.grounded && !this.landed) {
      this.landed = true;
      this.squash = 0.13;
      // Out of a leap they run on from the leg that was ahead.
      if (this.moving > 0.5) this.phase = this.drive > 0 ? 0.94 : 0.44;
    }
    this.lead += (this.drive - this.lead) * near(16);
    // On the ground they stay the way they came down.
    if (!p.grounded) this.falling += (smoothstep(-drift.y, -3, 8) - this.falling) * near(20);
    this.squash *= Math.exp(-dt * 7);
    this.air += ((p.grounded ? 0 : 1) - this.air) * near(p.grounded ? 24 : 16);
    this.jumped += dt;
    if (p.airJumps > this.jumps && change.amount < 0.1) {
      this.jumped = 0;
      // It takes another step in the air.
      if (this.moving > 0.5) this.drive *= -1;
    }
    this.jumps = p.airJumps;
    const jumping = this.jumped < AIR_JUMP_ENDS;
    // Landing early cuts it short.
    const [tucked, up, down, kickOff, arch] = (jumping ? follow(AIR_JUMP, this.jumped).map((part) => part * this.air) : [0, 0, 0, 0, 0]) as [number, number, number, number, number];
    const tuck = tucked * (1 - 0.55 * within);
    const { moving, face, air, raised } = this;
    const running = moving * (1 - air), still = 1 - moving;

    // Which of the three ways to move their steps are made of.
    const toSide = pace > 0.5 ? (drift.x / pace) ** 2 : this.aside;
    this.aside += (toSide - this.aside) * near(14);
    const back = 1 - (forwards + 1) / 2, aside = (1 - back) * this.aside, ahead = 1 - back - aside;
    const shares: [Steps, number][] = [[this.steps.run, ahead], [this.steps.strafe, aside], [this.steps.back, back]];
    const blend = (value: (steps: Steps) => number) => shares.reduce((sum, [steps, share]) => sum + value(steps) * share, 0);
    // Only a run ahead swings both arms freely. Going sideways or backwards they stay ready to cast at the opponent.
    const free = ahead + aside * 0.35 + back * 0.15, sprint = moving * free, ready = 1 - sprint;
    this.sprinting = sprint;
    this.within = within;

    // Standing with nothing to do, they breathe deeper, shift their weight and now and then play with their spell.
    const calm = p.charge > 0 || change.amount > 0 ? 0 : still * (1 - raised) * (1 - air);
    this.idle.update(p.spell, calm < 0.97 || p.spell !== this.carried, calm, dt);
    this.carried = p.spell;
    this.wave = time * style.restless.pace * 0.55;
    const idle = (this.resting = bodyIdle(this.idle, this.hunter, time, style.restless.pace));

    // ---- Their steps ----
    // Slower movement takes shorter steps, so that a foot on the ground still stays where it is.
    const cycle = blend((s) => s.gait.cycle), contact = blend((s) => s.contact);
    this.phase += this.walked === undefined ? stride / cycle : (stride - this.walked) / (cycle * Math.max(0.4, moving));
    this.phase %= 1;
    this.walked = stride;
    const beat = this.phase * Math.PI * 2, middleOfStep = contact * Math.PI;
    // The knee is furthest ahead well before its foot lands. The arms and shoulders turn with it, not with the landing.
    // The hips turn to bring that leg forwards, and the chest turns the other way, to bring the opposite arm forwards.
    // In a leap they stay as far apart as they get, and come together again on the way down.
    const { falling } = this;
    const knees = lerp(this.stepAt(this.phase), this.lead * lerp(1.2, 0.5, falling), air) * forwards, passing = this.stepAt(this.phase + 0.25) * forwards * (1 - air);
    const step = knees * moving;
    /** An arm that swings with the legs, or only part of the way. The left one goes with the right knee. */
    const swinging = (arms: Arc, side: number, much = 1) => swung(arms, -side * knees * much, -side * passing * much);

    // ---- The pose from the hips up ----
    const spell = style.casts[p.spell];
    this.guard = this.guard ? mix(this.guard, spell.idle, near(10)) : spell.idle;
    const strike = spell.push && this.pushing > 0.001 ? mix(spell.strike, spell.push, this.pushing) : spell.strike;
    // How far they still are from their aim, and from there to the strike.
    const coil = thrown ? this.from * thrown.coil : this.drawn, windup = 'call' in spell.charge ? spell.charge : undefined;
    this.hug = windup ? clamp(coil, 0, 1) * clamp(1 - this.strike, 0, 1) * (1 - within) : 0;
    this.turned = Math.sin(time * 2.1) * this.hug;
    const charging = 'call' in spell.charge ? mix(woundUp(spell.charge, this.wind, this.turned), spell.ready, within) : spell.charge;
    let casting = mix(mix(spell.ready, charging, coil), strike, this.strike);
    if (p.spell === 'ember' && this.thrown < LOB.back && !hurler) {
      // The body turns into the throw while the hand goes round: forwards and up, over with a flick, down and back.
      const before = mix(spell.ready, charging, this.from * lobDrawn(this.thrown)), { swing, elbow } = lobArm(this.thrown), from = before.right;
      casting = mix(before, spell.strike, lobPush(this.thrown));
      casting.right = [from[0] + swing, from[1], from[2], from[3] + elbow];
    }
    const { heaving } = this, planted = still * (1 - air), heavy = heaving > 0.001 ? hurler : undefined;
    const strain = this.wind.strain * this.hug + (heavy ? heavy.strain * heaving : 0), effort = (heavy ? hurl : windup)?.effort ?? { shake: 0, heave: 0, brace: 0 };
    // Fire is hurled off the back foot: it steps out to brace them, and its heel lifts as their weight goes forwards.
    const [weight, out, heel] = (heavy ? heavy.now.legs.map((part) => part * heaving * planted) : [0, 0, 0]) as Moment['legs'];
    this.braced += (this.hug * planted + out - this.braced) * near(9);
    // A charged Bolt pulls the body after the hand, and then its force throws the arm up and the shoulders back.
    // Quick ones in a row sweep from side to side and up and down, and the shoulders go with them.
    const { lunge, kick } = this, [swing, splay, twist, elbow] = casting.right, [hipTurn, chestTurn, bend, low] = casting.body;
    const sweep = this.throws && this.force === 'quick' ? this.bolt.arm.across * SWEEP : 0, shake = this.throws ? this.bolt.tremor * Math.sin(time * 95) * 0.025 : 0;
    casting.right = [swing + kick * 0.42 + shake - sweep * 0.45, splay + kick * 0.06 - sweep, twist + sweep * 0.5, elbow + kick * 0.55];
    casting.body = [hipTurn + lunge * 0.1 + sweep * 0.25, chestTurn + lunge * 0.14 - kick * 0.22 + sweep * 0.7, bend + lunge * 0.1 - kick * 0.16, low + lunge * 0.025];
    if (heavy) casting = mix(casting, heavy.now, this.fiery);
    else if (carry) casting = mix(casting, { ...casting, right: carry.right }, this.carrying);
    // The free arm balances a cast made standing. On the run it swings with the legs instead, cast or no cast.
    // With fire to throw it stays on the target for as long as they face that way.
    const { arms } = style.run, loosely = hurler ? lerp(moving, sprint, this.fiery) : moving;
    casting.left = mix(casting, { ...casting, left: swinging(arms, -1, free) }, loosely).left;
    const freely: Stance = { right: swinging(arms, 1), left: swinging(arms, -1), body: style.sprint };
    const going = carry ? mix(freely, { ...freely, right: carry.right }, this.fiery) : freely;
    const seen = mix(mix(this.guard, going, sprint), casting, raised), [turned, twisted] = seen.body;
    const upright: Stance = {
      right: seen.right,
      left: mix({ ...seen, left: style.own.hanging }, { ...seen, left: swinging(style.own.arms, -1) }, sprint).left,
      body: [turned * UPRIGHT.turns, twisted * UPRIGHT.turns, UPRIGHT.lean, UPRIGHT.low],
    };
    const { right, left, body } = within ? mix(seen, upright, within) : seen;
    // Weight goes over to one leg, rests there a while and comes back.
    const breath = Math.sin(time * style.restless.pace) + Math.sin(time * 6.2) * strain * effort.heave, wander = Math.sin(time * style.restless.pace * 0.45), shift = lerp(wander, Math.tanh(wander * 1.9), this.idle.calm);

    const lean = (body[2] + idle.body[2]) * (1 - moving * 0.25) - arch * 0.3, into = style.run.lean * moving * (1 - air * lerp(0.2, 0.7, falling)) * lerp(0.35, 1, forwards / 2 + 0.5) * lerp(1, UPRIGHT.into, within);
    this.grade += ((climb ? gradeOf(climb, way.x, way.y) * running : 0) - this.grade) * near(12);
    // Backing away they still lean towards the opponent, not away from them. On stairs they lean towards the higher steps.
    const onward = Math.max(0, -way.y) * into - way.y * this.grade * UPHILL.lean;
    const hips = lerp(body[0], face * lerp(0.6, 0.36, aside), moving) + step * 0.2 + idle.body[0];
    const steady = lerp(1, UPRIGHT.sways, within), chest = lerp(body[1], body[1] * 0.75 + face * 0.18, moving) - step * 0.26 * (1 - raised * 0.6) * steady + idle.body[1];
    const pelvis = turn(-lean * 0.35 - onward * 0.5, hips, -way.x * into * 0.35 + Math.cos(beat - middleOfStep) * style.run.roll * running + shift * (0.03 + this.idle.calm * 0.035) * still);
    const upper = turn(-lean - onward + breath * 0.012 + pitch * 0.3 * (this.hug + (heavy ? heavy.drawn * heaving : 0)), chest, -way.x * into * 0.5 - Math.cos(beat - middleOfStep) * style.run.roll * 0.6 * running * steady - shift * 0.04 * this.idle.calm);
    const sink = lerp(body[3], runningSink(style) + blend((s) => s.gait.low ?? 0), moving) + this.squash + breath * style.restless.bob * still + idle.body[3];
    // The body is lowest over a foot on the ground, and highest in the air between steps.
    const bounce = -Math.cos((beat - middleOfStep) * 2) * style.run.bounce * running * steady;
    const middle = rest('pelvis').clone().add(new THREE.Vector3(shift * style.restless.sway * (1 + this.idle.calm * 0.6) * still, -sink * (1 - air * 0.6) + bounce + this.dip * (1 - air), (lean * 0.12 - lunge * 0.1 + this.braced * effort.brace * 0.8) * still - weight));
    bone('pelvis').position.copy(middle);
    bone('pelvis').quaternion.copy(pelvis);
    const third = new THREE.Quaternion().slerp(pelvis.clone().invert().multiply(upper), 1 / 3);
    for (const name of ['spine_01', 'spine_02', 'spine_03']) bone(name).quaternion.copy(third);

    // Their eyes never leave the opponent, whatever the body does.
    const level = upper.clone().invert();
    const look = level.clone().multiply(turn(pitch * 0.7 - 0.05 + idle.look[0], Math.sin(time * 0.7) * 0.05 * still + idle.look[1], shift * 0.02 * still));
    const neck = new THREE.Quaternion().slerp(look, 0.45);
    bone('neck_01').quaternion.copy(neck);
    bone('head').quaternion.copy(neck.invert().multiply(look));

    // ---- Legs ----
    const { feet, run } = style;
    const hipBack = rest('thigh_r').z - rest('pelvis').z, standing = (1 - air) * (1 - smoothstep(change.amount, 0, 0.15));
    let lowest = Infinity;
    for (const side of [-1, 1]) {
      const s = side > 0 ? 'r' : 'l';
      const ankle = rest(`foot_${s}`);
      const lead = feet.lead * lerp(1, UPRIGHT.lead, within), at = new THREE.Vector3(side * feet.wide + lead * 0.15, ankle.y, ankle.z + side * lead);
      let toes = -side * feet.out + body[0] * 0.4, tilt = 0;
      if (side > 0) {
        at.add(new THREE.Vector3(0.3, Math.sin(this.braced * Math.PI) * 0.35, 1).multiplyScalar(this.braced * effort.brace));
        at.add(new THREE.Vector3(0, 0.084, -0.088).multiplyScalar(heel));
        tilt = -0.6 * heel;
      }

      const foot: Footing = { along: 0, up: 0, tilt: 0 };
      for (const [steps, share] of shares) if (share > 0.001) steps.add(this.phase + (side > 0 ? 0 : 0.5), share, foot);
      // Uphill their steps reach further ahead, and downhill less far.
      foot.along += this.grade * UPHILL.reach * forwards;
      const beside = facing(face).cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(side * run.narrow * lerp(1, UPRIGHT.wide, within));
      const stepping = new THREE.Vector3(middle.x + beside.x + way.x * foot.along * forwards, ankle.y + foot.up, middle.z + hipBack + beside.z + way.y * foot.along * forwards);
      at.lerp(stepping, moving);
      toes = lerp(toes, face * lerp(0.75, 0.5, aside), moving);
      tilt = lerp(tilt, foot.tilt, moving);

      // In the air one knee drives up while the other leg trails, and both reach down to land.
      const first = 0.5 + (side * this.lead) / 2;
      const hop = new THREE.Vector3(side * feet.wide * 0.55, middle.y - lerp(lerp(0.6, 0.42 + UPRIGHT.knee * within, first), lerp(0.76, 0.68, first), falling), ankle.z + lerp(0.3, -0.2, first) * lerp(1, 0.6, falling));
      // Running, it is a leap: the legs split far apart along the way they go.
      const split = lerp(-0.63, 0.42, first) * lerp(1, 0.5, falling) * (ahead + aside * 0.55 + back * 0.45) * forwards;
      const leap = new THREE.Vector3(middle.x + beside.x + way.x * split, middle.y - lerp(lerp(0.48, 0.37 + UPRIGHT.knee * within, first), lerp(0.7, 0.72, first), falling), middle.z + hipBack + beside.z + way.y * split);
      at.lerp(hop.lerp(leap, moving), air);
      tilt = lerp(tilt, lerp(-0.7, -0.35, first), air);
      if (jumping) {
        // Both knees come up to the chest, and then both feet kick down against the air.
        at.lerp(new THREE.Vector3(side * feet.wide * 0.5, middle.y - lerp(0.36, 0.3, first), middle.z + lerp(0.08, -0.06, first)), tuck);
        at.lerp(new THREE.Vector3(side * feet.wide * 0.3, middle.y - lerp(0.92, 0.84, first), middle.z + lerp(0.2, 0.04, first)), kickOff * 0.9);
        tilt = lerp(tilt, -1, Math.max(tuck * 0.6, kickOff));
      }
      const through = ((this.phase + (side > 0 ? 0 : 0.5)) % 1 - contact) / (1 - contact), lifted = smoothstep(through, 0, 0.2) * smoothstep(1 - through, 0, 0.2) * moving;
      const step = this.soles[side > 0 ? 1 : 0]!.under(climb, at.x, at.z, toes, lifted, dt) * standing;
      at.y += step;
      lowest = Math.min(lowest, step);
      this.plant(s, at, toes, tilt, lerp(-side * feet.out * 0.8, 0, moving) + lerp(hips, toes, 0.5), pelvis, middle);
    }
    this.dip += (lerp(lowest, -Math.abs(this.grade) * UPHILL.low, moving) - this.dip) * near(16);

    // ---- Arms ----
    const leaping = air * sprint;
    for (const [i, [swing, splay, twist, elbow]] of [left, right].entries()) {
      const loose = i ? 1 - raised * 0.9 : 1 - within * 0.6, fire = i && carry ? this.fiery : 0, side = i ? 1 : -1;
      const arm = this.arms[i]!, rest = i ? idle.right : idle.left;
      // An arm that casts or carries fire still sways a little with the steps.
      const sway = i ? -step * free * reach(arms) * lerp(raised * 0.1, (carry?.pump ?? 1) * loose, fire) : 0;
      // The shoulder goes ahead of its arm.
      const much = sprint * loose * lerp(1, carry?.pump ?? 1, fire), at = -side * (knees * 0.95 + passing * 0.3);
      arm.shoulder = [arms.shoulder.ahead * at * much, (arms.shoulder.up * (at * at - at) * much) / 2];
      this.trailing[i] = -side * passing * arms.trails * much;
      arm.pose.swing = swing + rest[0] + sway + breath * 0.02;
      // In a leap the arms open, and spread out for balance on the way down.
      arm.pose.splay = splay + rest[1] + breath * 0.015 + lerp(0.12, 0.5, falling) * leaping * loose;
      arm.pose.twist = twist + rest[2];
      const tremble = Math.sin(time * 71 + i * 2) * strain * effort.shake;
      arm.pose.swing += tremble;
      arm.pose.elbow = elbow + rest[3] - tremble * 1.3 + sway * 0.55 - lerp(0.25, 0.55, falling) * leaping * loose;
      if (jumping) {
        const { beat: beats } = style, beaten = down * loose * lerp(1, carry?.beat ?? 1, fire);
        (['swing', 'splay', 'twist', 'elbow'] as const).forEach((part, k) => {
          arm.pose[part] = lerp(lerp(arm.pose[part], beats.up[k]!, up * loose), beats.down[k]!, beaten);
        });
      }
      // The casting arm points where they aim, however the chest is turned, unless it holds light close to the body, or fire.
      let aimed = i ? lerp(raised, 1, ready * WATCH) * (1 - this.hug) : 0;
      if (i && carry) aimed = lerp(aimed, lerp(WARY, hurler?.now.aim[0] ?? 1, raised), this.fiery);
      else if (hurler) aimed = hurler.now.aim[1] * this.heaving * (1 - loosely);
      arm.base.identity().slerp(level.clone().multiply(turn(pitch)), aimed * (1 - Math.max(up, down) * loose));
    }
  }

  /** Bends a leg so that its ankle is at a point, with the knee towards `knee` and the foot turned and tilted. */
  private plant(s: string, ankle: THREE.Vector3, toes: number, tilt: number, knee: number, pelvis: THREE.Quaternion, middle: THREE.Vector3): void {
    const rest = (name: string) => this.body.rest.get(`${name}_${s}`)!.start;
    const bone = (name: string) => this.body.bones.get(`${name}_${s}`)!;
    const thigh = rest('calf').clone().sub(rest('thigh')), shin = rest('foot').clone().sub(rest('calf'));
    const hip = rest('thigh').clone().sub(this.body.rest.get('pelvis')!.start).applyQuaternion(pelvis).add(middle);
    const to = ankle.clone().sub(hip), a = thigh.length(), b = shin.length();
    // The leg eases into being straight, so that the knee never snaps.
    const straight = a + b - 0.003, ease = 0.05, over = to.length() - straight + ease;
    const far = Math.max(Math.abs(a - b) + 0.05, over > 0 ? straight - ease * Math.exp(-over / ease) : to.length());
    to.normalize();
    const ahead = facing(knee);
    ahead.addScaledVector(to, -ahead.dot(to)).normalize();
    const cos = (a * a + far * far - b * b) / (2 * a * far);
    const upper = to.clone().multiplyScalar(cos).addScaledVector(ahead, Math.sqrt(Math.max(0, 1 - cos * cos)));
    const lower = to.clone().multiplyScalar(far).addScaledVector(upper, -a);
    const turned = (way: THREE.Vector3, from: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(frame(way, ahead).multiply(frame(from, AHEAD).transpose()));
    const top = turned(upper, thigh), bottom = turned(lower, shin);
    bone('thigh').quaternion.copy(pelvis).invert().multiply(top);
    bone('calf').quaternion.copy(top).invert().multiply(bottom);
    bone('foot').quaternion.copy(bottom).invert().multiply(turn(0, toes).multiply(turn(tilt)));
  }
}

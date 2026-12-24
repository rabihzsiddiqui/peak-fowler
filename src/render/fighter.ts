import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import type { Body } from './body';
import { openHand, type Motion } from './figure';
import { turn, type ArmPose } from './limbs';
import { kindle, LOB, lobArm, lobDrawn, lobKindled, lobPush } from './lob';

// How both hunters stand, run, jump and cast. Feet are placed on the ground first and the legs bend to reach them, so
// the body can crouch, lean and twist above them in any direction of travel.

/**
 * A pose from the hips up, in radians and metres. Each arm: swung forwards, splayed outwards, turned inwards, elbow bent.
 * The body: hips turned left, chest turned left, chest leaning forwards, and how low the hips sink.
 */
export interface Stance {
  right: [number, number, number, number];
  left: [number, number, number, number];
  body: [number, number, number, number];
}

/** The moves of one spell: standing with it in hand, aiming it, drawing it back to charge, and the moment it leaves the hand. */
interface Cast {
  idle: Stance;
  ready: Stance;
  charge: Stance;
  strike: Stance;
  /** How quickly the arm comes back from the strike. */
  recover: number;
}

export interface Style {
  /** Standing: half the distance between the feet, how far the left foot leads, how far toes point out. */
  feet: { wide: number; lead: number; out: number };
  /** Running: metres per two steps, share of it with a foot down, half the distance between the feet, and how high heels kick. */
  run: { cycle: number; contact: number; narrow: number; kick: number; lean: number; bounce: number; roll: number; pump: number };
  /** Breathing and shifting weight while standing. */
  restless: { pace: number; sway: number; bob: number };
  sprint: Stance;
  casts: Record<SpellId, Cast>;
}

const { lerp, clamp, smoothstep } = THREE.MathUtils;
const mix = (a: Stance, b: Stance, t: number): Stance => {
  const blend = (key: keyof Stance) => a[key].map((v, i) => lerp(v, b[key][i]!, t)) as [number, number, number, number];
  return { right: blend('right'), left: blend('left'), body: blend('body') };
};
const facing = (yaw: number) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
const frame = (along: THREE.Vector3, ahead: THREE.Vector3) => {
  const a = along.clone().normalize(), b = ahead.clone().addScaledVector(a, -ahead.dot(a)).normalize();
  return new THREE.Matrix4().makeBasis(a, b, new THREE.Vector3().crossVectors(a, b));
};
const AHEAD = new THREE.Vector3(0, 0, -1);
/** How long before landing a foot is furthest ahead, as a share of two steps. */
const LEAD = 0.13;
/** How far the casting arm points where they look while they only stand there. It does so fully while casting. */
const WATCH = 0.7;

export class Fighter {
  /** How far the casting arm is up, from 0 to 1. */
  raised = 0;
  /** How far they are into a run on the ground, from 0 to 1. */
  running = 0;
  /** Where each arm should be, left then right. The first person to change it is the hunter, when turning into an animal. */
  readonly arms: { pose: ArmPose; base: THREE.Quaternion }[] = [-1, 1].map(() => ({ pose: { swing: 0, splay: 0, twist: 0, elbow: 0 }, base: new THREE.Quaternion() }));
  private hold = 0;
  private strike = 0;
  private sinceCast = 9;
  private power = 1;
  /** Seconds since Ember was thrown, and how far the arm was drawn back at the time. */
  private thrown = Infinity;
  private from = 0;
  private drawn = 0;
  /** How they stand, moving over from one spell's stance to the next. */
  private guard?: Stance;
  private moving = 0;
  private way = new THREE.Vector2(0, -1);
  private face = 0;
  private backwards = false;
  private forwards = 1;
  private air = 0;
  private squash = 0;
  private landed = true;

  constructor(private body: Body, private style: Style) {}

  /** The spell leaves the hand. */
  cast(spell: SpellId, charge: number): void {
    this.hold = 0.9;
    this.raised = Math.max(this.raised, 0.45);
    this.sinceCast = 0;
    if (spell === 'ember') {
      this.thrown = 0;
      this.from = this.drawn;
    }
    this.power = spell === 'bolt' ? lerp(0.6, 1, charge) : 1;
  }

  /** How much of Ember's flame is in the hand, from 0 to 1. A new one grows after every throw. */
  get held(): number {
    return this.thrown < LOB.release ? 1 : Math.max(0, kindle(lobKindled(this.thrown)).flame);
  }
  /** How far the wrist is flicked down by a throw, in radians. */
  get flick(): number {
    return lobArm(this.thrown).wrist * this.raised;
  }

  /** Poses everything but the arms, which are left in `arms`. */
  update(p: Player, { time, dt, stride, drift, pitch, change }: Motion): void {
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
    this.strike += ((striking ? this.power : 0) - this.strike) * near(striking ? 32 : style.casts[p.spell].recover);
    const draw = openHand(p.charge);
    this.drawn += (draw - this.drawn) * near(draw > this.drawn ? 30 : 22);

    const pace = Math.hypot(drift.x, drift.z);
    this.moving += (Math.min(1, pace / 6) - this.moving) * near(12);
    if (pace > 0.5) {
      this.way.lerp(new THREE.Vector2(drift.x / pace, drift.z / pace), near(14));
      this.backwards = this.way.y > (this.backwards ? -0.2 : 0.2);
    }
    // While they turn round, `way` shrinks and grows again, and so do the steps.
    const { way } = this, facingBack = this.backwards ? -1 : 1;
    this.forwards += (facingBack - this.forwards) * near(14);
    const { forwards } = this;
    // Hips face the way they run. Going backwards or sideways they stay turned towards the fight.
    const heading = clamp(Math.atan2(-way.x * facingBack, -way.y * facingBack), -1.5, 1.5);
    this.face += (heading * this.moving - this.face) * near(11);
    if (!p.grounded) this.landed = false;
    else if (!this.landed) {
      this.landed = true;
      this.squash = 0.13;
    }
    this.squash *= Math.exp(-dt * 7);
    this.air += ((p.grounded ? 0 : 1) - this.air) * near(16);
    const { moving, face, air, raised } = this;
    const running = (this.running = moving * (1 - air)), still = 1 - moving;

    // ---- The pose from the hips up ----
    const spell = style.casts[p.spell];
    this.guard = this.guard ? mix(this.guard, spell.idle, near(10)) : spell.idle;
    let casting = mix(mix(spell.ready, spell.charge, this.drawn), spell.strike, this.strike);
    if (p.spell === 'ember' && this.thrown < LOB.back) {
      // The body turns into the throw while the hand goes round: forwards and up, over with a flick, down and back.
      casting = mix(mix(spell.ready, spell.charge, this.from * lobDrawn(this.thrown)), spell.strike, lobPush(this.thrown));
      const { swing, elbow } = lobArm(this.thrown), from = mix(spell.ready, spell.charge, this.from * lobDrawn(this.thrown)).right;
      casting.right = [from[0] + swing, from[1], from[2], from[3] + elbow];
    }
    // The free arm balances a cast made standing. On the run it swings with the legs instead, cast or no cast.
    casting.left = mix(casting, style.sprint, moving).left;
    const { right, left, body } = mix(mix(this.guard, style.sprint, moving), casting, raised);
    const beat = (stride / style.run.cycle) * Math.PI * 2;
    // The foot is furthest ahead a moment before it lands. The arms and shoulders turn with it, not with the landing.
    // The hips turn to bring that leg forwards, and the chest turns the other way, to bring the opposite arm forwards.
    const step = Math.cos(beat + LEAD * Math.PI * 2);
    const breath = Math.sin(time * style.restless.pace), shift = Math.sin(time * style.restless.pace * 0.45);

    const lean = body[2] * (1 - moving * 0.25), into = style.run.lean * running * lerp(0.35, 1, forwards / 2 + 0.5);
    const hips = lerp(body[0], face * 0.6, moving) + step * 0.2 * running * forwards;
    const chest = lerp(body[1], body[1] * 0.75 + face * 0.18, moving) - step * 0.26 * running * forwards * (1 - raised * 0.6);
    const pelvis = turn(-lean * 0.35 + way.y * into * 0.5, hips, -way.x * into * 0.35 + Math.sin(beat) * style.run.roll * running + shift * 0.03 * still);
    const upper = turn(-lean + way.y * into + breath * 0.012, chest, -way.x * into * 0.5 - Math.sin(beat) * style.run.roll * 0.6 * running);
    const sink = lerp(body[3], body[3] * 0.4 + 0.04, moving) + this.squash + breath * style.restless.bob * still;
    const bounce = Math.cos(beat * 2 - 0.9) * style.run.bounce * running;
    const middle = rest('pelvis').clone().add(new THREE.Vector3(shift * style.restless.sway * still - way.x * into * 0.1, -sink * (1 - air * 0.6) + bounce, lean * 0.12 - way.y * into * 0.1));
    bone('pelvis').position.copy(middle);
    bone('pelvis').quaternion.copy(pelvis);
    const third = new THREE.Quaternion().slerp(pelvis.clone().invert().multiply(upper), 1 / 3);
    for (const name of ['spine_01', 'spine_02', 'spine_03']) bone(name).quaternion.copy(third);

    // Their eyes never leave the opponent, whatever the body does.
    const level = upper.clone().invert();
    const look = level.clone().multiply(turn(pitch * 0.7 - 0.05, Math.sin(time * 0.7) * 0.05 * still, shift * 0.02 * still));
    const neck = new THREE.Quaternion().slerp(look, 0.45);
    bone('neck_01').quaternion.copy(neck);
    bone('head').quaternion.copy(neck.invert().multiply(look));

    // ---- Legs ----
    const { feet, run } = style;
    const reach = (run.cycle * run.contact) / 2;
    const falling = smoothstep(-drift.y, -3, 8);
    for (const side of [-1, 1]) {
      const s = side > 0 ? 'r' : 'l';
      const ankle = rest(`foot_${s}`);
      const at = new THREE.Vector3(side * feet.wide + feet.lead * 0.15, ankle.y, ankle.z + side * feet.lead);
      let toes = -side * feet.out + body[0] * 0.4, tilt = 0;

      // Down and back under the body, then up behind and swinging through.
      const phase = (((stride / run.cycle + (side > 0 ? 0 : 0.5)) % 1) + 1) % 1;
      const down = phase < run.contact, t = down ? phase / run.contact : (phase - run.contact) / (1 - run.contact);
      const along = (down ? lerp(1, -1, t) : lerp(-1, 1, smoothstep(t, 0, 0.92))) * reach;
      const push = down ? smoothstep(t, 0.55, 1) : 1 - smoothstep(t, 0, 0.5);
      const lift = down ? push * 0.07 : 0.07 * push + run.kick * Math.sin(Math.PI * t ** 0.55) ** 1.3;
      const beside = facing(face).cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(side * run.narrow);
      const stepping = new THREE.Vector3(beside.x + way.x * along, ankle.y + lift * lerp(0.6, 1, forwards / 2 + 0.5), ankle.z + beside.z + way.y * along);
      at.lerp(stepping, moving);
      toes = lerp(toes, face * 0.75, moving);
      tilt = lerp(tilt, (-0.75 * push + (down ? 0.2 * (1 - smoothstep(t, 0, 0.2)) : 0.25 * smoothstep(t, 0.6, 1))) * forwards, moving);

      // In the air one knee drives up while the other leg trails, and both reach down to land.
      const hop = new THREE.Vector3(side * feet.wide * 0.55, middle.y - lerp(side > 0 ? 0.42 : 0.6, side > 0 ? 0.68 : 0.76, falling), ankle.z + (side > 0 ? -0.2 : 0.3) * lerp(1, 0.6, falling));
      at.lerp(hop, air);
      tilt = lerp(tilt, side > 0 ? -0.35 : -0.7, air);
      this.plant(s, at, toes, tilt, lerp(-side * feet.out * 0.8, 0, moving) + lerp(hips, toes, 0.5), pelvis, middle);
    }

    // ---- Arms ----
    // Going sideways or backwards they stand straighter, and a full swing would bring the hands up to the face.
    const pump = step * run.pump * running * forwards * lerp(0.6, 1, clamp(-way.y, 0, 1));
    for (const [i, [swing, splay, twist, elbow]] of [left, right].entries()) {
      const free = i ? 1 - raised * 0.9 : 1;
      const arm = this.arms[i]!;
      arm.pose.swing = swing + (i ? -pump : pump) * free + breath * 0.02;
      arm.pose.splay = splay + breath * 0.015;
      arm.pose.twist = twist;
      arm.pose.elbow = elbow + (i ? -pump : pump) * 0.55 * free;
      // The casting arm points where they aim, however the chest is turned.
      arm.base.identity();
      if (i) arm.base.slerp(level.clone().multiply(turn(pitch)), lerp(raised, 1, still * WATCH));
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

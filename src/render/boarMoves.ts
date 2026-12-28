import { RAM } from '../sim/arsenal';
import { follow, type Keys } from './lob';
import { between, Spring } from './spring';

/*
 * How Tusk's boar moves. He trots when he is slow and gallops when he is fast: the hind feet land one after the other
 * and push, the front feet catch him, and his back bends and stretches in between. Each foot that is down stays where it
 * landed while the body passes over it. The rest is weight: he sits back to set off and dips to stop, bends into turns,
 * runs with his body turned the way he goes while his head keeps to where he looks, and lands front feet first. His ears,
 * mane, tail and belly trail behind all of that.
 *
 * Lengths are in metres and turns in radians. Everything is told as he sees it: right, up and ahead.
 */

const { sin, cos, tanh, exp, abs, sign, min, max, hypot, atan2, PI } = Math;
const TURN = 2 * PI;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, low: number, high: number) => min(high, max(low, x));
const smooth = (t: number, from = 0, to = 1) => {
  const s = clamp((t - from) / (to - from), 0, 1);
  return s * s * (3 - 2 * s);
};

export type FootId = 'fr' | 'fl' | 'br' | 'bl';
export const FEET: FootId[] = ['fr', 'fl', 'br', 'bl'];

/** Where a foot is, as a change from where it stands. */
export interface Foot {
  right: number;
  up: number;
  ahead: number;
  /** How far the hoof tips toes down. */
  curl: number;
  /** The same for a foot that hangs from the body instead of standing on the ground, and how much of that shows. */
  hang: { up: number; ahead: number; curl: number };
  loose: number;
}

/** Turns are nose or tip up, then to the left, then leaning to the left. */
export type Turns = [number, number, number];

export interface BoarPose {
  /** How far the whole body is turned to the right of where he looks, and how high, tipped and leaning it is. */
  heading: number;
  height: number;
  pitch: number;
  roll: number;
  /** How far he is stretched out along his back. */
  long: number;
  chest: Turns;
  rump: Turns;
  head: Turns;
  /** Right and left: how far each lies back, and how far it flops outwards. */
  ears: [[number, number], [number, number]];
  tail: Turns;
  tip: Turns;
  /** How far the tips of his mane have moved, from his brow to his back: right, up and back. */
  mane: [number, number, number][];
  belly: { up: number; full: number };
  feet: Record<FootId, Foot>;
}

/** What he does right now. */
export interface BoarState {
  /** Speed to the right, up and ahead, as he looks. */
  right: number;
  up: number;
  ahead: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  /** Seconds until he can ram again. */
  cooldown: number;
  /** Whether he rams right now. A wall can stop him early. */
  ramming?: boolean;
  /** How steeply he dives at the ground, in radians. */
  dive?: number;
}

/** Where in a full stride each foot lands. At a trot, opposite feet go together. */
const TROT: Record<FootId, number> = { bl: 0, br: 0.5, fl: 0.5, fr: 1 };
const GALLOP: Record<FootId, number> = { bl: 0, br: 0.13, fl: 0.46, fr: 0.6 };
/** How far ahead of its place a foot lands, how far behind it leaves the ground, and how high it swings at a trot and at a gallop. */
const REACH = { front: { ahead: 0.23, behind: 0.28, trot: 0.12, gallop: 0.18 }, back: { ahead: 0.29, behind: 0.27, trot: 0.09, gallop: 0.14 } };
/** Full speed on foot. */
const RUN = 9;

/** The ram, second by second: how low he goes, nose up, head up, stretched out, and how much of the charge shows in his ears, mane and tail. */
const RAMS: Keys = [
  [0, 0, 0, 0, 0, 0],
  [0.05, 0.035, -0.02, -0.34, 0.03, 0.8],
  [0.14, 0.06, -0.05, -0.52, 0.075, 1],
  [RAM.time - 0.02, 0.06, -0.04, -0.5, 0.075, 1],
  // Then he tosses his head, tusks first.
  [RAM.time + 0.1, 0, 0.16, 0.5, -0.02, 0.6],
  [RAM.time + 0.22, -0.01, 0.1, 0.32, -0.02, 0.3],
  [RAM.time + 0.4, 0.015, -0.03, -0.1, 0, 0.08],
  [RAM.time + 0.6, 0, 0, 0, 0, 0],
];

/** What he does when he has stood still for a while. */
type Play = 'paw' | 'sniff' | 'shake';
const PLAYS: Record<Play, number> = { paw: 2, sniff: 2.6, shake: 1.15 };
/** Pawing the ground: the foot ahead, up and curled, then how far he leans back and lowers his head. */
const PAW: Keys = [
  [0, 0, 0, 0, 0, 0],
  [0.3, 0.1, 0.13, 0.9, 0.7, 0.5],
  [0.48, 0.15, 0, 0, 1, 1],
  [0.72, -0.15, 0, 0.35, 0.8, 1],
  [0.95, 0.09, 0.12, 0.9, 1, 0.9],
  [1.12, 0.15, 0, 0, 1, 1],
  [1.36, -0.16, 0, 0.35, 0.8, 1],
  [1.62, -0.02, 0.07, 0.6, 0.4, 0.4],
  [PLAYS.paw, 0, 0, 0, 0, 0],
];
/** Smelling the ground: head down, and to the left. */
const SNIFF: Keys = [[0, 0, 0], [0.45, 1, 0.1], [0.9, 0.95, 0.5], [1.4, 1, -0.45], [1.85, 0.8, -0.3], [2.1, 0.25, 0], [PLAYS.sniff, 0, 0]];

/** Where a foot is within a full stride: 0 is the moment it lands. `share` of the stride it stays down. */
function step(phase: number, share: number, { ahead, behind }: { ahead: number; behind: number }, lift: number) {
  const reach = ahead + behind, p = ((phase % 1) + 1) % 1;
  if (p < share) {
    const t = p / share, heel = smooth(t, 0.6, 1.2);
    return { ahead: ahead - reach * t, up: heel * 0.035, curl: heel * 0.5 };
  }
  // It leaves the ground as fast as it was passing, swings through and comes down again already moving back.
  const u = (p - share) / (1 - share), v = 1 - u, rush = min(1.6, ((1 - share) / share) * 0.4) * reach;
  return {
    ahead: -behind * (1 + 2 * u) * v * v + ahead * u * u * (3 - 2 * u) - rush * u * v * v + rush * u * u * v,
    up: 0.035 * smooth(v, 0.7, 1) + lift * sin(PI * u ** 0.85),
    curl: 0.5 * smooth(v, 0.8, 1) + 1.15 * sin(PI * min(1, u * 1.12)) - 0.2 * smooth(u, 0.75, 1),
  };
}

const foot = (): Foot => ({ right: 0, up: 0, ahead: 0, curl: 0, hang: { up: 0, ahead: 0, curl: 0 }, loose: 0 });

export class BoarMoves {
  readonly pose: BoarPose = {
    heading: 0, height: 0, pitch: 0, roll: 0, long: 0, chest: [0, 0, 0], rump: [0, 0, 0], head: [0, 0, 0], ears: [[0, 0], [0, 0]],
    tail: [0, 0, 0], tip: [0, 0, 0], mane: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], belly: { up: 0, full: 0 }, feet: { fr: foot(), fl: foot(), br: foot(), bl: foot() },
  };
  /** Where he is in his stride, how much of it shows, and how much of that is a gallop. */
  private phase = 0;
  private going = 0;
  private gallop = 0;
  private loose = 0;
  private time = 0;
  /** Which way he runs from where he looks. */
  private heading = new Spring(12, 0.78);
  private backing = false;
  private last?: { yaw: number; heading: number; fall: number; grounded: boolean; cooldown: number; rise: number };
  /** How fast he turns, and the speed his weight still has. */
  private turning = 0;
  private carried = { right: 0, ahead: 0 };
  /** His weight over his front feet, over his hind feet, and to the side. */
  private fore = new Spring(19, 0.42);
  private hind = new Spring(17, 0.42);
  private lean = new Spring(12, 0.6);
  private bend = new Spring(11, 0.55);
  private flight = new Spring(19, 0.8);
  private jolt = { left: 0, hard: 0 };
  private rammed = 99;
  private charging = false;
  private plunge = new Spring(26, 0.8);
  /** The side he tosses his head to. */
  private side = 1;
  private nod = new Spring(16, 0.5);
  private look = new Spring(7, 0.8);
  private ear = [new Spring(24, 0.24), new Spring(21, 0.24)];
  private flop = [new Spring(19, 0.25), new Spring(22, 0.25)];
  private swish = [new Spring(13, 0.35), new Spring(9, 0.28)];
  private hoist = [new Spring(12, 0.4), new Spring(9, 0.3)];
  private hair = [18, 15, 12].map((quick) => [new Spring(quick, 0.3), new Spring(quick * 1.2, 0.3), new Spring(quick, 0.35)] as const);
  private paunch = new Spring(20, 0.28);
  // Standing still.
  private quiet = 0;
  private wait = 2.5;
  private play: Play = 'sniff';
  private playing = 99;
  private shown = 0;
  private hoof: 'fr' | 'fl' = 'fr';
  private glance = { to: 0, left: 1 };
  private flicks = [{ left: 2, at: Infinity }, { left: 3.1, at: Infinity }];

  /** `chance` gives numbers from 0 to 1, and `less` is whether to leave out what he does while he stands still. */
  constructor(private chance: () => number = Math.random, private less: () => boolean = () => false) {}

  /** `whole` is how much of him is a boar yet, from 0 to 1. */
  update(state: BoarState, whole: number, dt: number): BoarPose {
    const { pose, last } = this;
    if (!dt) return pose;
    this.time += dt;
    const { time } = this, { grounded } = state;
    const speed = hypot(state.right, state.ahead), moving = speed > 0.25;
    const ease = (rate: number) => 1 - exp(-dt * rate);

    // ---- The ram ----
    if (last && state.cooldown > last.cooldown + 0.1) {
      this.rammed = 0;
      this.side = -this.side;
    } else this.rammed += dt;
    // He keeps his tusks down for as long as he dives, and tosses them up as soon as something stops him.
    if (state.dive) this.rammed = min(this.rammed, RAM.time - 0.02);
    else if (this.charging && !state.ramming) this.rammed = max(this.rammed, RAM.time - 0.02);
    this.charging = state.ramming === true;
    const plunge = this.plunge.follow(state.dive ?? 0, dt);
    const [ramLow, ramPitch, ramHead, ramLong, ramming] = follow(RAMS, this.rammed) as [number, number, number, number, number];
    const toss = smooth(this.rammed, RAM.time, RAM.time + 0.1) * (1 - smooth(this.rammed, RAM.time + 0.15, RAM.time + 0.45));

    // ---- Which way he runs ----
    // He turns into the way he goes. Going back he keeps facing you and bounds backwards.
    const way = moving ? atan2(state.right, state.ahead) : 0;
    this.backing = moving && abs(way) > (this.backing ? 1.7 : 2.05);
    const goal = moving && this.rammed > RAM.time ? clamp((this.backing ? way - sign(way) * PI : way) * 0.8, -1.15, 1.15) : 0;
    const heading = this.heading.follow(goal, dt);
    const ahead = state.ahead * cos(heading) + state.right * sin(heading), aside = state.right * cos(heading) - state.ahead * sin(heading);
    const spin = last ? (between(last.yaw, state.yaw) - (heading - last.heading)) / dt : 0;
    this.turning += (clamp(spin, -14, 14) - this.turning) * ease(14);
    const bend = this.bend.follow(tanh(this.turning / 6), dt);

    // ---- Steps ----
    const pivot = grounded && !moving ? min(1, abs(this.turning) / 3) : 0;
    this.going += ((grounded ? min(1, speed / 1.2) : 0) - this.going) * ease(grounded && moving ? 22 : 12);
    this.gallop += ((this.backing ? 0.55 : 1) * smooth(speed, 4, 7.5) - this.gallop) * ease(9);
    const { going, gallop } = this;
    const slow = smooth(speed, 0.4, 3.5), small = mix(0.55, 1, slow);
    const cycle = speed < 4 ? mix(0.6, 1.25, speed / 4) : speed < RUN ? mix(1.25, this.backing ? 2.1 : 2.75, smooth(speed, 4, RUN)) : mix(this.backing ? 2.1 : 2.75, 3.7, smooth(speed, RUN, RAM.speed));
    this.phase = (this.phase + (grounded ? (speed * dt) / cycle + pivot * abs(this.turning) * 0.45 * dt : dt * 1.1)) % 1;
    const { phase } = this;
    const wave = (at: number, times = 1) => cos(TURN * times * (phase - at));
    /** 1 when his feet are gathered under him, and -1 when he is stretched out. */
    const gathered = wave(0.9) * gallop * going;
    const trot = (1 - gallop) * going * slow;

    // ---- Weight ----
    const fade = exp(-dt * 6.5);
    this.carried.ahead = ahead + (this.carried.ahead - ahead) * fade;
    this.carried.right = state.right + (this.carried.right - state.right) * fade;
    const surge = grounded ? tanh((ahead - this.carried.ahead) / 6) : 0, shove = tanh((state.right - this.carried.right) / 7);
    if (last && grounded && !last.grounded && last.fall < -2) this.jolt = { left: 0.055, hard: min(1, -last.fall / 11) };
    if (last && grounded && !last.grounded) this.fore.push(-3.2 * min(1, max(0, -last.fall) / 11));
    // The hind feet come down a moment after the front ones.
    if (this.jolt.left > 0 && (this.jolt.left -= dt) <= 0) this.hind.push(-2.9 * this.jolt.hard);
    const fore = clamp(this.fore.follow(surge * 0.075, dt), -0.13, 0.12), hind = clamp(this.hind.follow(-surge * 0.07, dt), -0.13, 0.1);
    const lean = this.lean.follow(clamp(-shove * 0.2 + tanh((this.turning * speed) / 45) * 0.24, -0.34, 0.34), dt);

    // ---- In the air ----
    this.loose += ((grounded ? 0 : 1) - this.loose) * ease(grounded ? 30 : 24);
    const { loose } = this, flight = this.flight.follow(grounded ? 0 : tanh(state.up / 5.5), dt);
    const climbing = max(0, flight), falling = max(0, -flight), hanging = loose * (1 - min(1, abs(flight) * 1.3));

    // ---- Standing still ----
    const idle = grounded && !moving && !pivot && this.rammed > 1.1;
    this.rest(idle, dt);
    const calm = (1 - going) * (1 - loose), breath = sin(time * 1.9), shown = this.shown * calm;
    const played = this.play === 'shake' ? smooth(this.playing, 0, 0.15) * (1 - smooth(this.playing, 0.6, PLAYS.shake)) * shown : 0;
    const rattle = sin(this.playing * TURN * 6.5) * played;
    const [sniffing, sweep] = this.play === 'sniff' ? follow(SNIFF, this.playing).map((x) => x * shown) as [number, number] : [0, 0];
    const paw = this.play === 'paw' ? follow(PAW, this.playing).map((x) => x * shown) as [number, number, number, number, number] : [0, 0, 0, 0, 0] as const;
    const glance = this.look.follow(this.glance.to * calm * (1 - shown), dt);

    // ---- The body ----
    pose.heading = heading * whole;
    const bob = wave(0.93) * 0.042 * gallop * going + wave(0.2, 2) * 0.02 * trot;
    pose.height = (bob - 0.035 * going * mix(0.4, 1, gallop) - ramLow + (fore + hind) / 2 - 0.012 * calm - paw[3] * 0.012 - played * 0.03 - pivot * 0.02) * whole;
    pose.pitch = (wave(0.2) * 0.085 * gallop * going + ramPitch + (fore - hind) / 0.62 + climbing * 0.42 - falling * 0.3 - plunge * 0.75 + paw[3] * 0.02 - sniffing * 0.05) * whole;
    pose.roll = (lean + wave(0.33) * 0.045 * gallop * going + wave(0.27) * 0.05 * trot + sin(time * 0.63) * 0.012 * calm + rattle * 0.1) * whole;
    const stretch = -gathered * 0.5 + climbing * 0.9 - hanging * 0.6;
    pose.long = (ramLong + stretch * 0.03 + surge * 0.015) * whole;

    pose.chest[0] = (-gathered * 0.12 + climbing * 0.12 - hanging * 0.14 - falling * 0.05 + breath * 0.012 * calm - sniffing * 0.14 - paw[4] * 0.05 + fore * 0.6) * whole;
    pose.chest[1] = (bend * 0.2 + heading * 0.24 + wave(0.55) * 0.04 * going + sweep * 0.08 + glance * 0.15) * whole;
    pose.chest[2] = (-wave(0.27) * 0.06 * trot - wave(0.5) * 0.05 * gallop * going + rattle * 0.16 + paw[3] * (this.hoof === 'fr' ? 0.05 : -0.05)) * whole;
    pose.rump[0] = (gathered * 0.25 - ramming * 0.04 - climbing * 0.2 + hanging * 0.3 + falling * 0.12 - hind * 0.7 - 0.02 * going) * whole;
    pose.rump[1] = (-bend * 0.3 - heading * 0.08 + wave(0.05) * 0.075 * going) * whole;
    pose.rump[2] = (wave(0.27) * 0.085 * going - rattle * 0.14) * whole;

    // His head holds steadier than the body, and nods a moment later.
    const nod = this.nod.follow(-(pose.pitch + pose.chest[0]) * 0.6, dt);
    pose.head[0] = (nod - 0.06 * going + ramHead + state.pitch * 0.25 + surge * 0.1 + this.backwards() * 0.14 - sniffing * 0.5 + sin(time * 31) * 0.022 * sniffing - paw[4] * 0.3 + breath * 0.02 * calm + climbing * 0.12) * whole;
    pose.head[1] = (bend * 0.34 + heading * 0.5 + glance + sweep * 0.6 + toss * 0.3 * this.side) * whole;
    pose.head[2] = (-pose.roll * 0.6 + rattle * 0.42 + toss * 0.4 * this.side + glance * 0.15) * whole;

    // ---- What trails behind ----
    // How fast his head and his rump go up, jumps included.
    const rise = pose.height, lift = clamp(last ? (rise - last.rise) / dt : 0, -2, 2) + (grounded ? 0 : state.up * 0.35);
    const run = min(1, speed / RUN) * (this.backing ? -0.5 : 1);
    this.flicks.forEach((flick, i) => {
      flick.at += dt;
      if (idle && (flick.left -= dt) <= 0) Object.assign(flick, { left: 1.2 + this.chance() * 3.5, at: 0 });
      const twitch = flick.at < 0.34 && !this.less() ? sin((flick.at / 0.34) * TURN) * 0.55 : 0, out = i ? -1 : 1;
      const back = 0.05 + run * 0.32 + ramming * 0.75 + lift * 0.14 + sniffing * -0.3 + twitch;
      pose.ears[i]![0] = clamp(this.ear[i]!.follow(back, dt), -0.45, 1.05) * whole;
      pose.ears[i]![1] = clamp(this.flop[i]!.follow(-lift * 0.12 + run * 0.08 - ramming * 0.1 + rattle * 0.8 * out - bend * 0.35 * out, dt), -0.4, 0.55) * whole;
    });
    const raised = 0.45 * abs(run) + ramming * 0.45 + climbing * 0.1 + falling * 0.5 + played * 0.3;
    const wag = sin(time * 2.3) * 0.24 * calm + sin(time * 7.7) * 0.05 * calm + sin(TURN * phase) * 0.26 * going - this.turning * 0.09 + rattle * 0.5;
    pose.tail[0] = this.hoist[0]!.follow(raised - pose.rump[0] * 0.8 - lift * 0.1, dt) * whole;
    pose.tail[1] = this.swish[0]!.follow(wag, dt) * whole;
    pose.tip[0] = this.hoist[1]!.follow(raised * 0.6 - lift * 0.22, dt) * whole;
    pose.tip[1] = this.swish[1]!.follow(wag * 1.4, dt) * whole;
    this.hair.forEach(([across, along, up], i) => {
      const gust = sin(time * 2.1 - i * 0.9) * 0.006 + sin(time * 5.3 - i * 1.4) * 0.003;
      const tip = pose.mane[i]!;
      tip[0] = clamp(across.follow(gust + this.turning * 0.011 - shove * 0.03 - pose.roll * 0.05 + rattle * 0.13, dt), -0.09, 0.09) * whole;
      tip[1] = clamp(up.follow(-lift * 0.042 - run * 0.012 - ramming * 0.035, dt), -0.075, 0.06) * whole;
      tip[2] = clamp(along.follow(run * 0.045 + ramming * 0.05 + surge * 0.05 + gust, dt), -0.05, 0.12) * whole;
    });
    pose.belly.up = clamp(this.paunch.follow(-lift * 0.028, dt), -0.035, 0.03) * whole;
    pose.belly.full = breath * 0.035 * calm + sniffing * sin(time * 15.5) * 0.02;

    // ---- Feet ----
    const towards = speed > 0.05 ? { ahead: ahead / speed, aside: aside / speed } : { ahead: 1, aside: 0 };
    for (const id of FEET) {
      const to = pose.feet[id], back = id[0] === 'b', out = id[1] === 'r' ? 1 : -1, part = back ? REACH.back : REACH.front;
      const at = phase - mix(TROT[id], GALLOP[id], gallop);
      // Down for just as long as the ground takes to pass from one end of its reach to the other.
      const share = min(0.8, (small * (part.ahead + part.behind)) / cycle);
      const swung = step(at, share, { ahead: part.ahead * small, behind: part.behind * small }, mix(part.trot, part.gallop, gallop) * mix(0.6, 1, slow));
      // As he stops, each foot is set down in its place with a last small step.
      const settling = 4 * going * (1 - going) * (moving ? 0 : 1) * max(0, sin(TURN * at)) * 0.05;
      to.ahead = swung.ahead * towards.ahead * going;
      to.right = swung.ahead * towards.aside * going - out * 0.035 * gallop * going;
      to.up = swung.up * going + settling;
      to.curl = swung.curl * going * (towards.ahead < -0.3 ? 0.45 : 1);
      // Turning on the spot he steps round.
      if (pivot) {
        const round = step(at, 0.6, { ahead: 0.09, behind: 0.09 }, 0.07), left = sign(this.turning) * (back ? -1 : 1);
        to.right -= round.ahead * left * pivot;
        to.up += round.up * pivot;
        to.curl += round.curl * 0.5 * pivot;
      }
      // He braces against a stop with his front feet, and digs in behind to set off.
      to.ahead += (back ? -max(0, surge) * 0.05 : max(0, -surge) * 0.1) * going;
      if (id === this.hoof) {
        to.ahead += paw[0];
        to.up += paw[1];
        to.curl += paw[2];
      }
      // In a jump the hind legs push off and stretch out behind, are gathered in, and the front legs reach for the ground.
      const paddle = sin(TURN * (phase + (out > 0 ? 0.12 : 0.5))) * 0.035;
      to.hang.ahead = paddle + (back ? -0.32 * climbing + 0.15 * hanging + 0.12 * falling : 0.1 * climbing + 0.02 * hanging + 0.19 * falling);
      to.hang.up = back ? 0.03 * climbing + 0.17 * hanging + 0.12 * falling : 0.19 * climbing + 0.17 * hanging + 0.02 * falling;
      to.hang.curl = back ? 0.9 * climbing + 0.6 * hanging + 0.2 * falling : 1.2 * climbing + 0.9 * hanging - 0.15 * falling;
      to.loose = max(loose, 1 - whole);
    }

    this.last = { yaw: state.yaw, heading, fall: grounded ? 0 : state.up, grounded, cooldown: state.cooldown, rise };
    return pose;
  }

  private backwards(): number {
    return this.backing ? this.going : 0;
  }

  /** Decides what he does while he stands about. Anything else cuts it short. */
  private rest(idle: boolean, dt: number): void {
    if ((this.glance.left -= dt) <= 0) this.glance = { to: this.less() || this.chance() < 0.35 ? 0 : (this.chance() - 0.5) * 0.75, left: 0.9 + this.chance() * 2.2 };
    if (!idle) {
      this.quiet = 0;
      this.wait = 2.5;
      this.shown *= exp(-dt * 14);
      this.playing += dt;
      return;
    }
    this.playing += dt;
    if (this.playing < PLAYS[this.play]) return;
    this.shown = 0;
    this.quiet += dt;
    if (this.quiet < this.wait || this.less()) return;
    const others = (Object.keys(PLAYS) as Play[]).filter((play) => play !== this.play);
    this.play = others[Math.floor(this.chance() * 0.999 * others.length)]!;
    this.hoof = this.chance() < 0.5 ? 'fr' : 'fl';
    this.playing = 0;
    this.shown = 1;
    this.quiet = 0;
    this.wait = 1.8 + this.chance() * 2.5;
  }
}

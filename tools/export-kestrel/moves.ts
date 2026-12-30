import * as THREE from 'three';
import type { SpellId } from '../../src/sim/arsenal';
import type { Player } from '../../src/sim/game';
import { newChange } from '../../src/render/change';
import type { Force } from '../../src/render/flick';
import { Hero } from '../../src/render/hero';
import { about, type Thread, threadNow } from './model';

/*
 * Kestrel's moves as animations. The game works them out frame by frame, so here it does that at an even 60 frames a second
 * while her bones and her face are written down. She stays in place, as games usually want it. Her clothes are written
 * down as well if they have bones, and are otherwise left to whoever simulates them.
 */

const FPS = 60, DT = 1 / FPS;
const JUMP = 7.2, AIR_JUMP = 6.8, GRAVITY = 20, SPEED = 8.5;

/** What she is doing at a moment of a move. */
interface Moment {
  spell?: SpellId;
  /** Velocity in her own space: right, up and back. */
  vel?: [number, number, number];
  charge?: number;
  over?: number;
  air?: boolean;
  airJumps?: number;
}

interface Move {
  name: string;
  /** Without `loop` it plays once. With it the last frame runs into the first, over so many seconds. */
  seconds: number;
  loop?: number;
  at?(t: number): Moment;
  /** When a spell leaves her hand, with how much charge. */
  cast?: { t: number; spell: SpellId; charge: number; force: Force };
}

/** Charges up from the start, holds for a moment and lets go. */
const charged = (name: string, force: Force, release: number): Move => ({
  name, seconds: release + 1.3, cast: { t: release, spell: 'bolt', charge: 1, force },
  at: (t) => (t < release ? { charge: Math.min(1, t / 0.9), over: force === 'gold' ? THREE.MathUtils.clamp((t - 0.9) / 0.4, 0, 1) : 0 } : {}),
});
/** A jump that takes off at `start`, with a second one in the air at `again`. */
const jump = (name: string, forwards: number, again = Infinity): Move => {
  const start = 0.1, rise = (t: number) => JUMP * t - (GRAVITY * t * t) / 2;
  const second = (t: number) => rise(again) + AIR_JUMP * (t - again) - (GRAVITY * (t - again) ** 2) / 2;
  let lands = 0.05;
  while ((lands < again ? rise(lands) : second(lands)) > 0) lands += DT;
  return {
    name, seconds: start + lands + 0.6,
    at: (time) => {
      const t = time - start, air = t >= 0 && t < lands;
      return { vel: [0, air ? (t < again ? JUMP - GRAVITY * t : AIR_JUMP - GRAVITY * (t - again)) : 0, -forwards], air, airJumps: air && t >= again ? 1 : 0 };
    },
  };
};
const run = (name: string, x: number, z: number, cycle: number): Move => ({ name, seconds: cycle / SPEED, loop: cycle / SPEED, at: () => ({ vel: [x * SPEED, 0, z * SPEED] }) });
const idle = (name: string, spell: SpellId): Move => ({ name, seconds: 5.45, loop: 0.6, at: () => ({ spell }) });

const MOVES: Move[] = [
  idle('Idle_Bolt', 'bolt'), idle('Idle_Ember', 'ember'), idle('Idle_Ray', 'ray'),
  // Two steps cover as much ground as in hero.ts.
  run('Run_Forward', 0, -1, 4.1), run('Run_Back', 0, 1, 4.6), run('Run_Left', -1, 0, 5), run('Run_Right', 1, 0, 5),
  jump('Jump', 0), jump('Jump_Running', SPEED), jump('Double_Jump', 0, 0.36),
  { name: 'Cast_Bolt_Quick', seconds: 1.8, cast: { t: 0.1, spell: 'bolt', charge: 0, force: 'quick' } },
  charged('Cast_Bolt_Charged', 'full', 1), charged('Cast_Bolt_Gold', 'gold', 1.5),
  { name: 'Cast_Ember', seconds: 2, at: () => ({ spell: 'ember' }), cast: { t: 0.1, spell: 'ember', charge: 0, force: 'quick' } },
  { name: 'Cast_Ray', seconds: 2, at: () => ({ spell: 'ray' }), cast: { t: 0.1, spell: 'ray', charge: 0, force: 'quick' } },
];

/** One frame: how each bone is turned, where her hips are, and how strongly each look shows on her face. */
interface Frame {
  turns: THREE.Quaternion[];
  hips: THREE.Vector3;
  face: number[];
  /** Where each point of her clothes is, how it is turned and how wide it is. */
  cloth: Pose[];
}
interface Pose {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
  size: THREE.Vector3;
}
/** Cloth is written down every so many frames. */
const EVERY = 2, SIZES = true;

const between = (a: Frame, b: Frame, t: number): Frame => ({
  turns: a.turns.map((turn, i) => turn.clone().slerp(b.turns[i]!, t)),
  hips: a.hips.clone().lerp(b.hips, t),
  face: a.face.map((x, i) => THREE.MathUtils.lerp(x, b.face[i]!, t)),
  cloth: a.cloth.map(({ at, turn, size }, i) => ({ at: at.clone().lerp(b.cloth[i]!.at, t), turn: turn.clone().slerp(b.cloth[i]!.turn, t), size: size.clone().lerp(b.cloth[i]!.size, t) })),
});

function record({ name, seconds, loop = 0, at = () => ({}), cast }: Move, meshes: THREE.SkinnedMesh[], threads: Thread[]): THREE.AnimationClip {
  const looks = Object.keys(meshes[0]!.morphTargetDictionary!), hero = new Hero(), bones = [...hero['body'].bones], change = newChange(), frames: Frame[] = [];
  const count = Math.round(seconds * FPS), lead = Math.round(loop * FPS), WARM = 240;
  // Its length is made to fit whole frames.
  const step = loop ? seconds / count : DT;
  let stride = 0;
  for (let i = -WARM; i <= count; i++) {
    const t = i * step, { spell = 'bolt', vel = [0, 0, 0], charge = 0, over = 0, air = false, airJumps = 0 } = at(Math.max(0, t));
    const [x, y, z] = vel;
    stride += air ? 0 : Math.hypot(x, z) * step;
    const player = { hunter: 'kestrel', id: 0, spell, charge, over, airJumps, grounded: !air, health: 100, cooldown: 0, inForm: false, vel: { x, y, z } } as unknown as Player;
    if (cast && i === Math.round(cast.t * FPS)) hero.cast(cast.spell, cast.charge, cast.force);
    hero.update(player, { time: 20 + t, dt: step, stride, drift: new THREE.Vector3(x, y, z), pitch: 0, change, space: { left: 9, right: 9, front: 9, back: 9, up: 9 } as never, span: 4, billow: threads.length > 0 });
    if (i < -lead) continue;
    frames.push({
      turns: bones.map(([, { quaternion: q }]) => new THREE.Quaternion(-q.x, q.y, -q.z, q.w)),
      hips: about(hero['body'].bones.get('pelvis')!.position.clone()),
      face: looks.map((look) => hero['expression'].now[look as 'blink']),
      cloth: threads.map((thread) => {
        const pose = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), size: new THREE.Vector3() };
        threadNow(thread, hero).decompose(pose.at, pose.turn, pose.size);
        return pose;
      }),
    });
  }
  // Towards the end it goes over into what came right before the first frame.
  const before = frames.splice(0, lead);
  for (let k = 1; k <= lead; k++) {
    const i = count - lead + k;
    frames[i] = between(frames[i]!, before[k] ?? frames[0]!, k / lead);
  }

  const times = frames.map((_, i) => i * step), tracks: THREE.KeyframeTrack[] = [];
  bones.forEach(([bone], b) => {
    // The same turn can be written in two ways. Neighbouring frames use the same one.
    frames.forEach(({ turns }, i) => { if (i && turns[b]!.dot(frames[i - 1]!.turns[b]!) < 0) turns[b]!.set(-turns[b]!.x, -turns[b]!.y, -turns[b]!.z, -turns[b]!.w); });
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, frames.flatMap(({ turns }) => turns[b]!.toArray())));
  });
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, frames.flatMap(({ hips }) => hips.toArray())));
  const kept = frames.map((_, i) => i).filter((i) => i % EVERY === 0 || i === count), then = kept.map((i) => times[i]!);
  threads.forEach(({ bone }, k) => {
    const poses = kept.map((i) => frames[i]!.cloth[k]!);
    poses.forEach(({ turn }, i) => { if (i && turn.dot(poses[i - 1]!.turn) < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w); });
    tracks.push(new THREE.VectorKeyframeTrack(`${bone}.position`, then, poses.flatMap(({ at }) => at.toArray())));
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, then, poses.flatMap(({ turn }) => turn.toArray())));
    if (SIZES) tracks.push(new THREE.VectorKeyframeTrack(`${bone}.scale`, then, poses.flatMap(({ size }) => size.toArray())));
  });
  // Every part of her face shows the same look.
  for (const mesh of meshes) tracks.push(new THREE.NumberKeyframeTrack(`${mesh.name}.morphTargetInfluences`, times, frames.flatMap(({ face }) => face)));
  return new THREE.AnimationClip(name, seconds, tracks).optimize();
}

export function recordMoves(meshes: THREE.SkinnedMesh[], threads: Thread[]): THREE.AnimationClip[] {
  const faces = meshes.filter((mesh) => mesh.morphTargetDictionary);
  return MOVES.map((move) => record(move, faces, threads));
}

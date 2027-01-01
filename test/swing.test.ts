import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import bodyData from '../src/assets/body/body.bin?inline';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { newChange } from '../src/render/change';
import { Fighter, type Style } from '../src/render/fighter';
import type { Motion } from '../src/render/figure';
import { STYLE as KESTREL } from '../src/render/hero';
import { Arm, type HandPose } from '../src/render/limbs';
import { type Swing, swung } from '../src/render/swing';
import { STYLE as TUSK } from '../src/render/tusk';
import type { HunterId } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

const LOOSE: HandPose = { roll: 0, wrist: 0, thumb: 0.5, index: 0.7, middle: 0.8, ring: 0.9, pinky: 1, palm: 1 };
/** Their bones, their style and how fast they run. */
const HUNTERS: [HunterId, string, Style, number][] = [['kestrel', bodyData, KESTREL, 8.5], ['tusk', tuskData, TUSK, 7.2]];

/** Every frame of a second on the run, seen from outside or through their own eyes. Lengths are in metres: to their right, up and ahead of their feet. */
function run(who: HunterId, bones: string, style: Style, speed: number, within = 0) {
  const root = new THREE.Group(), body = new Body(root, bones), fighter = new Fighter(body, style, who), arms = [-1, 1].map((side) => new Arm(body, side));
  const at = (name: string) => new THREE.Vector3().setFromMatrixPosition(body.bones.get(name)!.matrixWorld);
  let time = 0;
  return Array.from({ length: 150 }, () => {
    time += 1 / 60;
    const p = { spell: 'bolt', charge: 0, over: 0, grounded: true, airJumps: 0 } as Player;
    fighter.update(p, { time, dt: 1 / 60, stride: time * speed, drift: new THREE.Vector3(0, 0, -speed), pitch: 0, change: newChange(), within } as Motion);
    arms.forEach((arm, i) => arm.pose(fighter.arms[i]!.pose, LOOSE, 0, fighter.arms[i]!.base, fighter.arms[i]!.shoulder));
    root.updateMatrixWorld(true);
    return ['l', 'r'].map((s, i) => ({
      shoulder: at(`upperarm_${s}`), elbow: at(`lowerarm_${s}`), hand: at(`middle_01_${s}`), head: at('head'),
      /** The way the palm faces, with the middle of the body on the positive side of x. */
      palm: arms[i]!.back.clone().negate().applyQuaternion(body.bones.get(`hand_${s}`)!.getWorldQuaternion(new THREE.Quaternion())).multiply(new THREE.Vector3(i ? -1 : 1, 1, 1)),
      bent: fighter.arms[i]!.pose.elbow,
      out: (point: THREE.Vector3) => point.x * (i ? 1 : -1),
    }));
  }).slice(90);
}

describe('the swing of an arm', () => {
  const SWING: Swing = { ahead: [0.9, 0.2, 0.3, 1.8], past: [0.1, 0.5, 0.2, 1.3], behind: [-0.8, 0.7, 0.1, 1.6], bends: 0.2, trails: 0.1, shoulder: { ahead: 0.2, up: 0.1 } };

  it('goes from one end through the middle to the other', () => {
    for (const [at, limb] of [[1, SWING.ahead], [0, SWING.past], [-1, SWING.behind]] as const) swung(SWING, at).forEach((angle, i) => expect(angle).toBeCloseTo(limb[i]!));
  });

  it('opens at the elbow on the way back and stays bent on the way forwards', () => {
    expect(swung(SWING, 0, -1)[3]).toBeCloseTo(1.1);
    expect(swung(SWING, 0, 1)[3]).toBeCloseTo(1.5);
  });
});

/** How far out from the middle of the body an elbow has to stay, at any time and while it is behind the body, in metres. */
const ROOM = { kestrel: [0.15, 0.2], tusk: [0.28, 0.4] } as const;

describe.each(HUNTERS)('how %s swings both arms on the run', (who, bones, style, speed) => {
  const frames = run(who, bones, style, speed).flat(), own = run(who, bones, style, speed, 1).map(([left]) => left!);
  /** How far the elbow is ahead of the shoulder. */
  const ahead = ({ elbow, shoulder }: (typeof frames)[number]) => shoulder.z - elbow.z;
  const range = (seen: typeof frames, value: (f: (typeof frames)[number]) => number) => [Math.min(...seen.map(value)), Math.max(...seen.map(value))] as const;
  const most = frames.reduce((a, b) => (ahead(b) > ahead(a) ? b : a)), least = frames.reduce((a, b) => (ahead(b) < ahead(a) ? b : a));

  it('leaves room between the arms and the body', () => {
    const [always, behind] = ROOM[who];
    for (const f of frames) expect(f.out(f.elbow)).toBeGreaterThan(ahead(f) < -0.12 ? behind : always);
  });

  it('drives the elbows back bent, and brings the hands up in front of the chest without crossing them', () => {
    expect(ahead(least)).toBeLessThan(-0.19);
    expect(ahead(most)).toBeGreaterThan(0.12);
    expect(least.bent).toBeGreaterThan(1.3);
    for (const f of frames) {
      expect(f.bent).toBeGreaterThan(0.95);
      expect(f.out(f.hand)).toBeGreaterThan(0.03);
      expect(f.head.y - f.hand.y).toBeGreaterThan(0.17);
    }
  });

  it('takes the shoulders along with the arms', () => {
    expect(least.shoulder.z - most.shoulder.z).toBeGreaterThan(0.08);
  });

  it('keeps the palms towards the body', () => {
    for (const { palm } of frames) expect(palm.x).toBeGreaterThan(0.75);
  });

  it('keeps the free hand beside the body, out of the middle of the view, for someone who looks down at it', () => {
    for (const f of own) {
      expect(f.out(f.hand)).toBeGreaterThan(who === 'tusk' ? 0.23 : 0.11);
      expect(f.bent).toBeGreaterThan(1);
    }
    // It comes up less high than others see it, but still goes to and fro.
    expect(range(own, (f) => f.head.y - f.hand.y)[0]).toBeGreaterThan(range(frames, (f) => f.head.y - f.hand.y)[0] + 0.05);
    const [back, front] = range(own, (f) => f.head.z - f.hand.z);
    expect(front - back).toBeGreaterThan(0.2);
  });
});

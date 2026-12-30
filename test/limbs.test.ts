import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import bodyData from '../src/assets/body/body.bin?inline';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { HAND_POSES as HERS } from '../src/render/hero';
import { Arm, FINGERS, type HandPose } from '../src/render/limbs';
import { CLAWED, HAND_POSES as HIS, TUCKED } from '../src/render/tusk';

const FLAT: HandPose = { roll: 0, wrist: 0, thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0, palm: 1 };

/** A hand on an arm that hangs down. Places are in its own directions, in metres: x along the fingers, y across towards the thumb, z out of the palm. */
function hold(data: string, side: number, pose: Partial<HandPose>, closes?: number, tucks?: number) {
  const root = new THREE.Group(), body = new Body(root, data), arm = new Arm(body, side, closes, tucks), s = side > 0 ? 'r' : 'l';
  arm.pose({ swing: 0, splay: 0, twist: 0, elbow: 0 }, { ...FLAT, ...pose });
  root.updateMatrixWorld(true);
  const from = body.bones.get(`hand_${s}`)!.matrixWorld.clone().invert(), rest = (name: string) => body.rest.get(`${name}_${s}`)!;
  const own = (p: THREE.Vector3) => new THREE.Vector3(p.dot(arm.along), p.dot(arm.across), -p.dot(arm.back));
  /** Where a point that lies there at rest is now, if this bone moves it. */
  const moved = (point: THREE.Vector3, name: string) => own(point.clone().sub(rest(name).start).applyMatrix4(body.bones.get(`${name}_${s}`)!.matrixWorld).applyMatrix4(from));
  const bone = (name: string) => new THREE.Line3(moved(rest(name).start, name), moved(rest(name).end, name));
  /** The points of a part that a bone holds more than anything else does. */
  const points = (part: string, name: string) => {
    const { position, skinIndex, skinWeight } = body.geometry(part).attributes as Record<string, THREE.BufferAttribute>, number = body.number(`${name}_${s}`);
    return Array.from({ length: position!.count }, (_, i) => i)
      .filter((i) => [0, 1, 2, 3].some((k) => skinIndex!.getComponent(i, k) === number && skinWeight!.getComponent(i, k) > 0.5))
      .map((i) => moved(new THREE.Vector3().fromBufferAttribute(position!, i), name));
  };
  return { bone, points };
}
/** The shortest way between two bones, from a point of the first to one of the second. */
function between(a: THREE.Line3, b: THREE.Line3): THREE.Line3 {
  const ways = Array.from({ length: 21 }, (_, i) => a.at(i / 20, new THREE.Vector3())).map((p) => new THREE.Line3(p, b.closestPointToPoint(p, true, new THREE.Vector3())));
  return ways.reduce((least, way) => (way.distance() < least.distance() ? way : least));
}

/** Their bones, how large their hands are against hers, their fist on a run as they see it themselves, how far their fingers close, and how far their thumb is drawn in. */
const HANDS: [string, string, number, HandPose, number | undefined, number | undefined][] = [['Kestrel', bodyData, 1, HERS.fist, undefined, undefined], ['Tusk', tuskData, 2.4, HIS.pump, CLAWED, TUCKED]];
const SIDES = [['left', -1], ['right', 1]] as const;

describe.each(HANDS)("%s's hands", (_, data, large, fist, closes, tucks) => {
  it.each(SIDES)('bend the %s thumb across the palm, and not out of it like a finger', (_, side) => {
    const tip = (thumb: number) => hold(data, side, { thumb }).bone('thumb_03').end, way = tip(0.6).sub(tip(0));
    expect(way.y).toBeLessThan(-0.035 * large);
    expect(Math.abs(way.z)).toBeLessThan(0.012 * large);
  });

  it.each(SIDES)('lay the %s thumb on the closed fingers, on the outside of the fist', (_, side) => {
    const { bone } = hold(data, side, fist, closes, tucks), way = between(bone('thumb_03'), bone('index_02'));
    // Both are about as thick as this.
    expect(way.distance()).toBeGreaterThan(0.007 * large);
    expect(way.distance()).toBeLessThan(0.02 * large);
    expect(way.start.z).toBeGreaterThan(way.end.z);
    // It reaches across the index finger and doesn't point back to the wrist.
    expect(bone('thumb_03').end.y).toBeLessThan(bone('index_02').start.y);
    const { start, end } = bone('thumb_03');
    expect(start.y - end.y).toBeGreaterThan(1.5 * Math.abs(end.x - start.x));
    expect(end.x).toBeGreaterThan(bone('thumb_02').start.x);
  });
});

describe("Tusk's claws", () => {
  it.each(SIDES)('hook the way that the fingers of his %s hand bend', (_, side) => {
    const flat = hold(tuskData, side, {});
    for (const finger of FINGERS) {
      const { start, end } = flat.bone(`${finger}_03`), along = end.clone().sub(start).normalize();
      const aside = (v: THREE.Vector3) => v.addScaledVector(along, -v.dot(along));
      // The claw is what goes on past the flesh. Its very point is chipped, so a few points there don't tell which way it goes.
      const claw = flat.points('hands', `${finger}_03`).filter((p) => p.dot(along) > end.dot(along)).sort((a, b) => a.dot(along) - b.dot(along)), middle = (list: THREE.Vector3[]) => list.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(list.length);
      const hooks = aside(middle(claw.slice(-16)).sub(middle(claw.slice(0, 16)))), bends = aside(hold(tuskData, side, { [finger]: 0.1 }).bone(`${finger}_03`).end.sub(end));
      expect(hooks.length()).toBeGreaterThan(0.01);
      expect(hooks.angleTo(bends)).toBeLessThan(0.3);
    }
  });

  it('stay inside his hand, however far it is closed', () => {
    const fist = hold(tuskData, -1, { thumb: 0.6, index: 3, middle: 3, ring: 3, pinky: 3 }, CLAWED, TUCKED), back = fist.points('hands', 'hand');
    for (const finger of FINGERS.slice(1)) {
      for (const p of fist.points('hands', `${finger}_03`)) {
        const near = back.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.013).map((q) => q.z), low = Math.min(...near);
        // Beside the edge of his hand nothing is behind them.
        if (Math.max(...near) - low > 0.015) expect(p.z).toBeGreaterThan(low + 0.01);
      }
    }
  });
});

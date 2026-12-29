import * as THREE from 'three';
import type { Body } from './body';
import { gemstone } from './gem';
import type { Gilding } from './gilding';
import { DOWN } from './limbs';
import { grid } from './shape';

/** What Kestrel wears on each hand: a bangle over her cuff, with chains over the back of the hand to a gem and on to a ring. */
export function jewels(body: Body, gold: Gilding, gems: Gilding): void {
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const band = (radius: number, thick: number, tall: number, around: number) => grid(around, 6, (u, v, out) => {
    const a = u * Math.PI * 2, b = v * Math.PI * 2, r = radius + Math.cos(b) * thick;
    out.set(Math.cos(a) * r, Math.sin(b) * tall, Math.sin(a) * r * 0.9);
  });
  for (const s of ['l', 'r']) {
    const rest = (name: string) => body.rest.get(`${name}_${s}`)!, way = (from: string, to: string) => rest(to).start.clone().sub(rest(from).start).normalize();
    const { start: elbow, end: wrist } = rest('lowerarm'), finger = rest('ring_01');
    const threaded = (shape: THREE.BufferGeometry, from: THREE.Vector3, to: THREE.Vector3, share: number) => shape.applyMatrix4(matrix.compose(from.clone().lerp(to, share), turn.setFromUnitVectors(DOWN, to.clone().sub(from).normalize()), one));
    gold.hang(threaded(band(0.0262, 0.0012, 0.0032, 28), elbow, wrist, 0.93), `lowerarm_${s}`);
    gold.hang(threaded(band(0.0088, 0.0007, 0.0012, 16), finger.start, finger.end, 0.55), `ring_01_${s}`);

    // Points on the back of the hand: so far along it from the wrist, and so far across towards the thumb.
    const along = way('hand', 'middle_01'), across = way('pinky_01', 'index_01').addScaledVector(along, -way('pinky_01', 'index_01').dot(along)).normalize();
    const back = new THREE.Vector3().crossVectors(along, across).multiplyScalar(s === 'r' ? 1 : -1), hand = `hand_${s}`;
    const on = (forward: number, aside: number, out: number) => wrist.clone().addScaledVector(along, forward).addScaledVector(across, aside).addScaledVector(back, out);
    const middle = on(0.042, 0, 0.0165), small = 0.2;
    const { gold: rim, gem } = gemstone(([x, y, lift], out) => out.copy(middle).addScaledVector(across, x * small * 0.8).addScaledVector(along, y * small).addScaledVector(back, lift * small * 1.6), true);
    gold.hang(rim, hand), gems.hang(gem, hand);
    const knuckle = finger.start.clone().sub(wrist), reach = knuckle.dot(along), side = knuckle.dot(across);
    for (const w of [-1, 1]) {
      const chains = [
        [on(-0.018, w * 0.0185, 0.0165), on(0.01, w * 0.0115, 0.0195), on(0.034, w * 0.001, 0.0175)],
        [on(0.05, w * 0.001, 0.0172), on(THREE.MathUtils.lerp(0.05, reach, 0.55), side / 2 + w * 0.004, 0.0165), on(reach - 0.004, side + w * 0.005, 0.0135), finger.start.clone().lerp(finger.end, 0.55).addScaledVector(back, 0.0088).addScaledVector(across, w * 0.0025)],
      ];
      chains.forEach((path, i) => {
        const chain = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 12, 0.0008, 4), bones: number[] = [], shares: number[] = [];
        for (let k = 0; k < chain.getAttribute('position').count; k++) {
          // Past the knuckle they go along with the finger.
          const past = i ? THREE.MathUtils.smoothstep(Math.floor(k / 5) / 12, 0.55, 0.85) : 0;
          bones.push(body.number(hand), body.number(`ring_01_${s}`), 0, 0), shares.push(1 - past, past, 0, 0);
        }
        gold.add(chain, bones, shares);
      });
    }
  }
}

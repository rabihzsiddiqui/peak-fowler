import * as THREE from 'three';
import type { HunterId } from '../sim/arsenal';
import { HERO, rehue, surface } from './palette';
import { strand } from './shape';

const COUNT = 72;
/** Squeezes the feather's shape into a clod of earth. */
const LUMP = new THREE.Vector3(3.4, 3, 0.6), ONE = new THREE.Vector3(1, 1, 1);
const COLOURS: Record<HunterId, number[]> = {
  kestrel: [HERO.violet, HERO.hair, HERO.blue, HERO.hair, HERO.violet, HERO.white],
  tusk: [0x6d4634, 0x8a7460, 0x55473c, 0xff9a4a],
};

interface Mote {
  place: THREE.Vector3;
  speed: THREE.Vector3;
  turn: THREE.Euler;
  spin: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  /** Feathers float, earth falls. */
  weight: number;
}

/** What flies off when a hunter changes shape: feathers for Kestrel, earth and sparks for Tusk. */
export class Flurry {
  readonly mesh: THREE.InstancedMesh;
  private motes: Mote[] = Array.from({ length: COUNT }, () => ({
    place: new THREE.Vector3(), speed: new THREE.Vector3(), turn: new THREE.Euler(), spin: new THREE.Vector3(), age: 1, life: 1, size: 0, weight: 0,
  }));
  private next = 0;

  constructor() {
    const feather = strand([[0, 0, 1], [0, 0.1, 0.4], [0, 0.12, -0.3], [0, 0, -1]], 0.17, 0.035, [1, 0, 0], 0.4, 0.3, [6, 8]);
    this.mesh = new THREE.InstancedMesh(feather, surface(0xffffff, { rim: 0.8, roughness: 0.6 }), COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    // Gives every mote a colour from the start, so the shader never has to be rebuilt during play.
    for (let i = 0; i < COUNT; i++) this.mesh.setColorAt(i, new THREE.Color(0xffffff));
    this.update(0);
  }

  /** `cloth` is the colour of Kestrel's alternate look, for her feathers. */
  burst(from: THREE.Vector3, hunter: HunterId, velocity: THREE.Vector3, cloth?: number): void {
    const feathers = hunter === 'kestrel';
    const amount = feathers ? 22 : 24;
    for (let i = 0; i < amount; i++) {
      const at = this.next;
      this.next = (at + 1) % COUNT;
      const mote = this.motes[at]!;
      const angle = (i / amount) * Math.PI * 2 + Math.random() * 0.5;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      mote.place.copy(from).addScaledVector(out, 0.25 + Math.random() * 0.3);
      mote.place.y += (Math.random() - 0.4) * (feathers ? 0.9 : 0.3);
      // Feathers are drawn round in a spiral. Earth is thrown straight out from the slam.
      const pace = feathers ? 1.6 + Math.random() * 2 : 2.2 + Math.random() * 3;
      mote.speed.copy(velocity).multiplyScalar(0.3).addScaledVector(out, pace);
      if (feathers) mote.speed.add(new THREE.Vector3(-out.z, 0, out.x).multiplyScalar(2.6));
      mote.speed.y += feathers ? 0.6 + Math.random() * 1.8 : 1.5 + Math.random() * 2.6;
      mote.turn.set(Math.random() * 6, Math.random() * 6, 0);
      mote.spin.set(Math.random() * 6 - 3, Math.random() * 8 - 4, Math.random() * 6 - 3);
      mote.age = 0;
      mote.life = feathers ? 0.9 + Math.random() * 0.8 : 0.5 + Math.random() * 0.4;
      mote.size = feathers ? 0.09 + Math.random() * 0.07 : 0.04 + Math.random() * 0.06;
      mote.weight = feathers ? 1.6 : 12;
      const palette = COLOURS[hunter];
      this.mesh.setColorAt(at, rehue(new THREE.Color(palette[i % palette.length]!), feathers ? cloth : undefined));
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** `eye` is the camera, which motes shrink away from so that none fills the view. */
  update(dt: number, eye?: THREE.Vector3): void {
    // As many are drawn as it takes to reach the last one in the air. Most of the time that is none.
    let count = 0;
    this.motes.forEach((mote, i) => {
      mote.age += dt;
      if (mote.age < mote.life) count = i + 1;
    });
    this.mesh.visible = count > 0;
    if (!count) {
      this.next = 0;
      return;
    }
    this.mesh.count = count;
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
    this.motes.slice(0, count).forEach((mote, i) => {
      const left = Math.max(0, 1 - mote.age / mote.life);
      if (left > 0) {
        mote.speed.y -= mote.weight * dt;
        if (mote.weight < 5) mote.speed.multiplyScalar(Math.exp(-dt * 2.4));
        mote.place.addScaledVector(mote.speed, dt);
        mote.turn.x += mote.spin.x * dt;
        mote.turn.y += mote.spin.y * dt;
        mote.turn.z += mote.spin.z * dt;
      }
      matrix.compose(mote.place, rotation.setFromEuler(mote.turn), scale.setScalar(mote.size * Math.min(1, left * 3) * (eye ? THREE.MathUtils.smoothstep(eye.distanceTo(mote.place), 0.9, 2.2) : 1)).multiply(mote.weight < 5 ? ONE : LUMP));
      this.mesh.setMatrixAt(i, matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

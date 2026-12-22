import * as THREE from 'three';
import type { Player } from '../sim/game';
import { carryAnimal, ease, pathOf, Shine } from './change';
import type { Figure, Motion } from './figure';
import { clothTexture, pendant } from './outfit';
import { HERO, shaded, surface } from './palette';
import { body, Cloth, strand } from './shape';

const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => shaded(new THREE.Mesh(geometry, material));

function at<T extends THREE.Object3D>(object: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T {
  object.position.set(x, y, z);
  object.rotation.set(rx, ry, rz);
  return object;
}

/** Her bird form: the same blue crest, white breast, violet train and gem. */
export class HeroBird implements Figure {
  readonly group = new THREE.Group();
  private bird = new THREE.Group();
  private wings: { inner: THREE.Group; outer: THREE.Group; side: number }[] = [];
  private train: Cloth[] = [];
  private shine: Shine;

  constructor() {
    this.group.add(this.bird);
    const blue = surface(HERO.hair, { roughness: 0.42, rim: 1.1 });
    const deep = surface(HERO.blue, { roughness: 0.45, rim: 1 });
    const light = surface(HERO.hairLight, { roughness: 0.4, rim: 1 });
    const violet = surface(HERO.violet, { roughness: 0.5, rim: 1.1 });
    const white = surface(HERO.white, { roughness: 0.55, rim: 0.8 });
    const gold = surface(HERO.gold, { metalness: 0.7, roughness: 0.35 });
    const lying = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2); // from upright to nose along -z

    // The trunk is modelled standing up: its front becomes the back of the bird once it lies down.
    this.bird.add(
      mesh(lying(body([[-0.42, 0.02, 0.02], [-0.3, 0.075, 0.06], [-0.1, 0.125, 0.11], [0.1, 0.13, 0.125], [0.24, 0.085, 0.09], [0.34, 0.072, 0.078], [0.42, 0.075, 0.078], [0.5, 0.04, 0.045], [0.52, 0, 0]], 24)), blue),
      mesh(lying(body([[-0.2, 0.03, 0.03, 0.045], [0, 0.078, 0.07, 0.056], [0.14, 0.082, 0.075, 0.056], [0.28, 0.045, 0.045, 0.045], [0.33, 0, 0, 0.04]].map(([y, w, d, f]) => [y!, w!, d!, -f!] as [number, number, number, number]), 20)), white),
      mesh(strand([[0, 0.01, -0.49], [0, 0, -0.55], [0, -0.03, -0.585], [0, -0.062, -0.58]], 0.02, 0.024, [1, 0, 0], 0.1, 0.9), gold),
      // The bright point of her fringe, and the crest that echoes her swept-back hair.
      mesh(strand([[0, 0.05, -0.32], [0, 0.082, -0.42], [0, 0.058, -0.485], [0, 0.02, -0.52]], 0.024, 0.01, [1, 0, 0]), light),
      mesh(strand([[-0.01, 0.06, -0.4], [-0.02, 0.1, -0.3], [-0.035, 0.13, -0.2], [-0.05, 0.19, -0.1]], 0.026, 0.014, [0, 1, 0.5]), blue),
      mesh(strand([[0.01, 0.05, -0.38], [0.025, 0.08, -0.28], [0.04, 0.1, -0.18], [0.055, 0.14, -0.09]], 0.024, 0.014, [0, 1, 0.5]), light),
      at(pendant(), 0, -0.135, -0.16, -Math.PI / 2 + 0.35, 0, Math.PI),
    );
    for (const side of [-1, 1]) {
      this.bird.add(
        at(mesh(new THREE.SphereGeometry(0.013, 10, 8), surface(0x8fd0ff, { glow: 1.2 })), side * 0.066, 0.022, -0.44),
        mesh(strand([[side * 0.055, 0.045, -0.49], [side * 0.072, 0.045, -0.44], [side * 0.075, 0.04, -0.38]], 0.012, 0.005, [0, 1, 0]), deep),
      );
    }

    for (const side of [-1, 1]) {
      const inner = at(new THREE.Group(), side * 0.09, 0.05, -0.1);
      const outer = at(new THREE.Group(), side * 0.42, 0, -0.06);
      const feather = (parent: THREE.Group, x: number, z: number, length: number, sweep: number, width: number, y: number, material: THREE.Material) =>
        parent.add(mesh(strand([[side * x, y, z], [side * (x + sweep * length * 0.5), y + 0.012, z + length * 0.5], [side * (x + sweep * length), y - 0.01, z + length * Math.sqrt(1 - sweep * sweep * 0.7)]], width, 0.006, [1, 0, -0.3 * side], 0.45, 0.7), material));
      inner.add(mesh(strand([[0, 0, 0], [side * 0.2, 0.01, -0.07], [side * 0.44, 0, -0.06]], 0.05, 0.028, [0, 0, 1], 0.3, 0.9), blue));
      outer.add(mesh(strand([[0, 0, 0], [side * 0.2, 0, 0.0], [side * 0.42, -0.01, 0.1]], 0.042, 0.02, [0, 0, 1], 0.1, 1), blue));
      for (let i = 0; i < 6; i++) feather(inner, 0.02 + i * 0.075, -0.02, 0.32, 0.05 + i * 0.03, 0.046, -0.012, i % 2 ? deep : violet);
      for (let i = 0; i < 6; i++) feather(inner, 0.03 + i * 0.075, -0.04, 0.17, 0.05 + i * 0.03, 0.042, 0.012, i % 2 ? white : light);
      for (let i = 0; i < 7; i++) feather(outer, 0.03 + i * 0.06, i * 0.012, 0.36 + i * 0.045, 0.2 + i * 0.105, 0.04, -0.01, i % 2 ? deep : violet);
      for (let i = 0; i < 5; i++) feather(outer, 0.03 + i * 0.065, i * 0.012, 0.18, 0.2 + i * 0.1, 0.036, 0.01, i % 2 ? white : light);
      inner.add(outer);
      this.bird.add(inner);
      this.wings.push({ inner, outer, side });
    }

    // Long ribbons for a tail, cut like the tails of her cape.
    [-1, 0, 1].forEach((side, i) => {
      const material = surface(0xffffff, { map: clothTexture(side ? HERO.violet : HERO.blue, side ? 0x7a3bd0 : HERO.violet, 9), doubleSided: true, rim: 0.9 });
      const long = side ? 0.95 : 0.7;
      const ribbon = new Cloth(material, (u, v, out) => {
        const taper = v < 0.5 ? 0.6 + v * 0.8 : 1 - ((v - 0.5) / 0.5) ** 1.6;
        out.set(side * (0.03 + v * 0.2) + (u - 0.5) * 0.16 * taper, 0.01 - v * 0.05, 0.28 + v * long);
      }, 0.7, i * 2);
      this.train.push(ribbon);
      this.bird.add(ribbon.mesh);
    });
    this.shine = new Shine(this.bird, 0x3f6dff);
  }

  update(p: Player, { time, drift, pitch, change }: Motion): void {
    const rising = !p.grounded;
    // Out of the change she carries on her last wing beat, then settles into her own rhythm.
    const settled = ease(change.amount, 0.62, 1);
    const beat = Math.sin(time * (rising ? 17 : 5));
    for (const { inner, outer, side } of this.wings) {
      const own = [0.12 + beat * (rising ? 0.55 : 0.12), -0.1 + Math.sin(time * (rising ? 17 : 5) - 0.9) * (rising ? 0.5 : 0.12)];
      const stroke = -Math.cos((change.amount - 0.5) * Math.PI * 5);
      inner.rotation.z = side * THREE.MathUtils.lerp(-0.1 + stroke * 0.75, own[0]!, settled);
      outer.rotation.z = side * THREE.MathUtils.lerp(-0.05 + stroke * 0.55, own[1]!, settled);
    }
    const path = pathOf('kestrel', change);
    const lean = p.grounded ? pitch * 0.15 : Math.max(-0.4, Math.min(0.5, drift.y * 0.05));
    this.bird.scale.setScalar(THREE.MathUtils.lerp(0.86, 1, settled));
    carryAnimal(this.bird, path, 0, lean * settled, Math.sin(time * 2.4) * 0.03 * settled);
    this.shine.set(path.shine);
    const calm = drift.clone().multiplyScalar(0.25);
    for (const ribbon of this.train) ribbon.update(time, calm);
  }
}

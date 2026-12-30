import * as THREE from 'three';
import { DIGITS, type Hand } from './hand';
import { HERO, shaded, surface } from './palette';
import { grid } from './shape';
import type { Sleeve } from './sleeve';
import type { Ray, Touch } from './surfaceRay';

// The gold hand chain: a bangle at the wrist, chains wrapping to a gem on the back of the hand,
// and more chains from the gem down to a ring. Lengths are in metres, in the hand's own space.

const BANGLE = 0.03;
const GEM = new THREE.Vector2(0.001, -0.046);
const LINK = 0.0021;

/** A place on the skin that moves with it, as the three corners around it do. `worn` is how much of it goes with the sleeve that it lies on. */
interface Spot extends Pick<Touch, 'corners' | 'shares' | 'normal'> {
  rest: THREE.Vector3;
  worn?: number;
}

export class HandChain {
  private chains: { spots: Spot[]; links: THREE.InstancedMesh }[] = [];
  private gold = surface(HERO.gold, { metalness: 0.9, roughness: 0.28 });

  /** Everything is fitted to the hand at rest, over the sleeve if there is one. */
  constructor(private hand: Hand, private ray: Ray, private sleeve?: Sleeve) {
    const bangle = this.addBangle();
    this.addGem();
    const ring = this.addRing();

    // Two chains on each side, from the gem around to the bangle.
    for (const side of [-1, 1]) {
      for (const [start, dip] of [[-0.003, 0.011], [0.0045, 0.002]] as const) {
        this.addChain(34, (t) => {
          const angle = Math.PI / 2 - side * (0.2 + 1.95 * t);
          const z = GEM.y + start + 0.002 + (BANGLE - 0.004 - GEM.y - start) * t ** 0.8 - dip * Math.sin(t * Math.PI);
          // High enough to ride over the fold of the bent wrist. At the end it comes off her arm, up to the bangle.
          const spot = this.around(new THREE.Vector3(0, -0.002, z), angle, 0.0006 + 0.0012 * Math.sin(t * Math.PI));
          spot.rest.lerp(bangle(angle), THREE.MathUtils.smoothstep(t, 0.7, 1));
          return spot;
        });
      }
    }
    // Two more meet the ring on either side.
    for (const side of [-1, 1]) {
      this.addChain(30, (t) => {
        const bow = side * 0.0035 * Math.sin(t * Math.PI * 0.75);
        return this.above(THREE.MathUtils.lerp(GEM.x + side * 0.0008, ring.x + side * 0.0045, t) + bow, THREE.MathUtils.lerp(GEM.y - 0.012, ring.z, t));
      });
    }
    this.update();
  }

  /** Lays the chains over the skin and the sleeve as they are now. */
  update(): void {
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion();
    const along = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const from = new THREE.Vector3(), to = new THREE.Vector3(), middle = new THREE.Vector3();
    for (const { spots, links } of this.chains) {
      const points = spots.map(({ rest, corners, shares, worn = 0 }) => {
        const at = new THREE.Vector3();
        corners.forEach((corner, i) => at.addScaledVector(this.hand.skin.applyBoneTransform(corner, middle.copy(rest)), shares[i]!));
        return worn ? at.lerp(this.sleeve!.carry(middle.copy(rest)), worn) : at;
      });
      const lengths = [0];
      for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1]! + points[i]!.distanceTo(points[i - 1]!));
      const total = lengths.at(-1)!;
      const place = (distance: number, result: THREE.Vector3) => {
        let i = 1;
        while (i < points.length - 1 && lengths[i]! < distance) i++;
        return result.lerpVectors(points[i - 1]!, points[i]!, (distance - lengths[i - 1]!) / Math.max(1e-6, lengths[i]! - lengths[i - 1]!));
      };
      links.count = Math.min(links.instanceMatrix.count, Math.floor(total / LINK));
      for (let i = 0; i < links.count; i++) {
        const step = total / links.count;
        place(i * step, from);
        place((i + 1) * step, to);
        along.subVectors(to, from).normalize();
        up.copy(spots[Math.floor((i / links.count) * spots.length)]!.normal).addScaledVector(along, -up.dot(along)).normalize();
        out.crossVectors(along, up);
        // Each link is turned a quarter from the last, as in a real chain.
        const lean = i % 2 ? 0.8 : -0.8;
        up.multiplyScalar(Math.cos(lean)).addScaledVector(out, Math.sin(lean));
        out.crossVectors(along, up);
        turn.setFromRotationMatrix(matrix.makeBasis(along, up, out));
        links.setMatrixAt(i, matrix.compose(middle.addVectors(from, to).multiplyScalar(0.5), turn, one));
      }
      links.instanceMatrix.needsUpdate = true;
    }
  }

  private hit(origin: THREE.Vector3, direction: THREE.Vector3, lift = 0.0006): Spot {
    const touch = this.ray(origin, direction);
    if (!touch) return { rest: origin.clone(), corners: [0, 0, 0], shares: [1, 0, 0], normal: new THREE.Vector3(0, 1, 0) };
    const { point, normal, corners, shares } = touch;
    return { rest: point.addScaledVector(normal, lift), corners, shares, normal };
  }

  /** The skin, or the cloth on it, around the hand's long axis. A quarter turn is the back of the hand. */
  private around(middle: THREE.Vector3, angle: number, lift = 0.0006): Spot {
    const way = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0), cloth = this.sleeve?.under(angle - Math.PI / 2, middle.z), worn = cloth?.share ?? 0;
    // Cloth has no creases to clear, so a chain lies close to it.
    const spot = this.hit(middle, way, THREE.MathUtils.lerp(lift, Math.min(lift, 0.001), worn));
    if (cloth) spot.rest.addScaledVector(way, cloth.lift);
    return { ...spot, worn };
  }

  /** The back of the hand, seen from straight above. */
  private above(x: number, z: number, lift?: number): Spot {
    return this.hit(new THREE.Vector3(x, 0.1, z), new THREE.Vector3(0, -1, 0), lift);
  }

  private addChain(count: number, path: (t: number) => Spot): void {
    const link = new THREE.TorusGeometry(LINK * 0.42, LINK * 0.13, 5, 10).scale(1.45, 0.85, 1);
    const links = shaded(new THREE.InstancedMesh(link, this.gold, 70));
    links.frustumCulled = false;
    this.chains.push({ spots: Array.from({ length: count + 1 }, (_, i) => path(i / count)), links });
    this.hand.root.add(links);
  }

  /** Moves something built in the resting hand's space onto one of its bones. */
  private attach(object: THREE.Object3D, bone: number): void {
    const { bones, restWorld } = this.hand;
    object.applyMatrix4(restWorld[bone]!.clone().invert());
    bones[bone]!.add(object);
  }

  /** A band whose radius follows the skin, with softly rounded edges. */
  private band(radius: (angle: number) => number, width: number, thick: number): THREE.Mesh {
    const shape = grid(72, 16, (u, v, out) => {
      const angle = u * Math.PI * 2, section = v * Math.PI * 2;
      const soft = (x: number) => Math.sign(x) * Math.abs(x) ** 0.55;
      const r = radius(angle) + thick / 2 + (soft(Math.cos(section)) * thick) / 2;
      out.set(Math.cos(angle) * r, Math.sin(angle) * r, (soft(Math.sin(section)) * width) / 2);
    });
    return shaded(new THREE.Mesh(shape, this.gold));
  }

  /** Returns where the middle of the band is, by the way round. */
  private addBangle(): (angle: number) => THREE.Vector3 {
    const middle = new THREE.Vector3(0, -0.002, BANGLE);
    // An even oval that clears the wrist all the way round.
    let wide = 0, high = 0;
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const { rest } = this.around(middle, angle, 0);
      wide = Math.max(wide, Math.abs(rest.x));
      high = Math.max(high, Math.abs(rest.y - middle.y));
    }
    wide += 0.0034;
    high += 0.0036;
    const thick = 0.0018, inside = (a: number) => (wide * high) / Math.hypot(high * Math.cos(a), wide * Math.sin(a));
    const bangle = this.band(inside, 0.0056, thick);
    bangle.position.copy(middle);
    bangle.rotation.set(0.1, 0.09, 0);
    this.hand.root.add(bangle);
    return (a) => new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(inside(a) + thick / 2).applyEuler(bangle.rotation).add(middle);
  }

  private addGem(): void {
    const { rest, normal } = this.above(GEM.x, GEM.y, 0.0006);
    // It lies against a sinew, so it leans the way that all the skin under it does.
    for (const [x, z] of [[-1, 0], [1, 0], [0, -1.6], [0, 1.6]] as const) normal.add(this.above(GEM.x + x * 0.004, GEM.y + z * 0.004).normal);
    normal.normalize();
    const setting = new THREE.Group();
    // A diamond outline with its long side towards the fingers.
    const diamond = (scale: number, height: number) => {
      const w = 0.0062 * scale, l = 0.0098 * scale;
      return [[0, height, -l], [w, height, 0], [0, height, l], [-w, height, 0]] as [number, number, number][];
    };
    const frame = grid(4, 4, (u, v, out) => {
      const [scale, height] = [[1.2, 0], [1.2, 0.0016], [1.12, 0.0022], [0.95, 0.0022], [0.95, 0]][Math.round(v * 4)] as [number, number];
      out.set(...diamond(scale, height)[Math.round(u * 4) % 4]!);
    });
    const metal = surface(HERO.gold, { metalness: 0.9, roughness: 0.28, flat: true, doubleSided: true });
    const corners = diamond(0.96, 0.0015), top: [number, number, number] = [0, 0.0046, 0];
    const facets = new THREE.BufferGeometry();
    facets.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap((c, i) => [...c, ...top, ...corners[(i + 1) % 4]!]), 3));
    facets.computeVertexNormals();
    setting.add(shaded(new THREE.Mesh(frame, metal)), shaded(new THREE.Mesh(facets, surface(HERO.gem, { flat: true, roughness: 0.08, glow: 0.55, doubleSided: true }))));
    setting.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    setting.position.copy(rest);
    this.attach(setting, 0);
  }

  /** The ring sits on the finger beside the little one. Returns where the chains meet it. */
  private addRing(): THREE.Vector3 {
    const bone = 1 + DIGITS.indexOf('ring-finger') * 3;
    const joint = (i: number) => new THREE.Vector3().setFromMatrixPosition(this.hand.restWorld[i]!);
    const start = joint(bone), end = joint(bone + 1);
    const ring = new THREE.Object3D();
    ring.position.lerpVectors(start, end, 0.6);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), end.clone().sub(start).normalize());
    // A finger is no even tube, but a ring is one: the smallest oval that goes round this one.
    const around = Array.from({ length: 48 }, (_, i) => {
      const angle = (i / 48) * Math.PI * 2, way = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
      return way.multiplyScalar(this.hit(ring.position, way.clone().applyQuaternion(ring.quaternion), 0).rest.distanceTo(ring.position));
    });
    const [left, right] = [Math.min, Math.max].map((most) => most(...around.map(({ x }) => x))) as [number, number], [low, high] = [Math.min, Math.max].map((most) => most(...around.map(({ y }) => y))) as [number, number];
    const middle = new THREE.Vector3((left + right) / 2, (low + high) / 2, 0), across = (right - left) / 2, tall = (high - low) / 2;
    const size = Math.max(...around.map(({ x, y }) => Math.hypot((x - middle.x) / across, (y - middle.y) / tall)));
    const inside = (a: number) => (size * across * tall) / Math.hypot(tall * Math.cos(a), across * Math.sin(a));
    ring.position.add(middle.applyQuaternion(ring.quaternion));
    ring.updateMatrix();
    ring.add(this.band(inside, 0.0026, 0.0009));
    const stud = shaded(new THREE.Mesh(new THREE.OctahedronGeometry(0.0026).scale(1.1, 0.7, 1.1), surface(HERO.gold, { metalness: 0.9, roughness: 0.25, flat: true })));
    stud.position.y = inside(Math.PI / 2) + 0.0011;
    ring.add(stud);
    const top = new THREE.Vector3(0, stud.position.y, 0.0014).applyMatrix4(ring.matrix);
    this.attach(ring, bone);
    return top;
  }
}

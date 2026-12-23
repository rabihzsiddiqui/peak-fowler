import * as THREE from 'three';
import type { Body } from './body';
import { featherTexture } from './bird';
import { surface, type Dyes } from './palette';
import { grid } from './shape';

const { lerp, clamp, smoothstep, degToRad } = THREE.MathUtils;

/** Where a feather sits. `at` runs along the arm: -1 is the middle of her back, 0 the shoulder, 1 the elbow, 2 the wrist and 3 the fingertips. */
interface Quill {
  side: number;
  at: number;
  /** Its angle in the open wing, from straight back towards the tip. */
  turn: number;
  length: number;
  width: number;
  /** Rows lie over each other: 0 for the long feathers, then the shorter ones that cover their roots. */
  row: number;
  /** When its turn comes, from 0 for the first to 1 for the last. */
  order: number;
}

/** How long the last feather waits for the first, compared with the time one takes to open. */
const LAG = 1.5;
/** The length of the bird's feathers compared with these. */
export const BIRD_FEATHER = 0.6;

function quills(): Quill[] {
  const list: Quill[] = [];
  const add = (row: number, count: number, from: number, to: number, shape: (t: number) => { turn: number; length: number; width: number }) => {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1), at = lerp(from, to, t);
      const { turn, length, width } = shape(t);
      const order = clamp((at + 1) / 3.8 + row * 0.07, 0, 1);
      for (const side of [-1, 1]) list.push({ side, at, turn: degToRad(turn), length, width, row, order });
    }
  };
  // The long feathers: over her back, along the arm, and the fingers of the wing.
  add(0, 5, -0.9, 0.1, (t) => ({ turn: lerp(-4, 5, t), length: lerp(0.62, 0.66, t), width: 0.15 }));
  add(0, 9, 0.3, 1.95, (t) => ({ turn: lerp(6, 24, t), length: 0.64 + t * 0.05, width: 0.135 }));
  add(0, 8, 2.1, 2.95, (t) => ({ turn: lerp(29, 80, t ** 1.1), length: 0.66 + Math.sin(t * Math.PI * 0.8) * 0.12, width: lerp(0.125, 0.095, t) }));
  // Two rows of shorter ones over their roots.
  add(1, 15, -0.8, 2.85, (t) => ({ turn: lerp(-2, 62, t ** 2.2), length: lerp(0.36, 0.33, t), width: 0.115 }));
  add(2, 14, -0.6, 2.75, (t) => ({ turn: lerp(0, 58, t ** 2.4), length: 0.19, width: 0.095 }));
  return list;
}

/** One feather, a metre long and a metre wide, from its root along y. It bows a little, both along and across. */
function blade(): THREE.BufferGeometry {
  const shape = grid(6, 12, (u, v, out) => {
    const across = u * 2 - 1;
    const full = v < 0.25 ? lerp(0.35, 1, Math.sin((v / 0.25) * (Math.PI / 2))) : v < 0.7 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - 0.7) / 0.3) ** 2.4));
    out.set(across * 0.5 * full, v, -0.05 * v * v - 0.045 * across * across * full);
  });
  // Darker at the root and paler at the tip, so that every one stands out from the next.
  const uv = shape.getAttribute('uv'), colors: number[] = [];
  for (let i = 0; i < uv.count; i++) {
    const v = uv.getY(i), light = lerp(0.6, 1.7, v ** 1.4) * (1 - 0.18 * Math.abs(uv.getX(i) * 2 - 1));
    colors.push(light, light, light);
  }
  return shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

const ASIDE = new THREE.Vector3(1, 0, 0), DOWN = new THREE.Vector3(0, -1, 0), BACK = new THREE.Vector3(0, 0, 1);

/** The feathers Kestrel's cape turns into. They open one after another from her back to her fingertips, each dropping from under the one before. */
export class Plumage {
  readonly mesh: THREE.InstancedMesh;
  private quills = quills();
  private joints: { side: number; bones: THREE.Bone[]; points: THREE.Vector3[] }[];
  private chest: THREE.Bone;

  constructor(private body: Body, dyes: Dyes) {
    const material = surface(0xffffff, { map: featherTexture(), doubleSided: true, coloured: true, roughness: 0.55, rim: 0.35 });
    this.mesh = new THREE.InstancedMesh(blade(), material, this.quills.length);
    // They lie too close together to shade each other cleanly.
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const violet = new THREE.Color(dyes.violet), bright = new THREE.Color(dyes.bright), blue = new THREE.Color(dyes.blue), color = new THREE.Color();
    this.quills.forEach(({ row, order }, i) => {
      // The long ones keep the cape's violet. Those above them take the blue of the bird's back.
      if (row === 0) color.copy(violet).lerp(bright, 0.25 + order * 0.4);
      else color.copy(violet).lerp(blue, row === 1 ? 0.6 : 1);
      this.mesh.setColorAt(i, color.multiplyScalar(i % 4 < 2 ? 1 : 1.18));
    });
    this.chest = body.bones.get('spine_03')!;
    this.joints = [-1, 1].map((side) => {
      const s = side > 0 ? 'r' : 'l';
      return { side, bones: ['upperarm', 'lowerarm', 'hand'].map((name) => body.bones.get(`${name}_${s}`)!), points: Array.from({ length: 5 }, () => new THREE.Vector3()) };
    });
  }

  /** `open` is how far the wings have opened, from 0 as a cape to 1. `beat` bends the outer feathers against the stroke, and `blend` takes their size to that of the bird's. */
  update(open: number, beat: number, blend: number): void {
    this.mesh.visible = open > 0;
    if (!open) return;
    const space = this.mesh.parent!;
    space.updateWorldMatrix(true, true);
    const inverse = space.matrixWorld.clone().invert();
    const turned = new THREE.Quaternion().setFromRotationMatrix(inverse.clone().multiply(this.chest.matrixWorld));
    // Her chest's own down and back, which the wing opens against.
    const rest = this.body.rest.get('spine_03')!.start, heart = this.chest.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
    const down = DOWN.clone().applyQuaternion(turned), back = BACK.clone().applyQuaternion(turned);
    for (const { side, bones, points } of this.joints) {
      bones.forEach((bone, i) => points[i + 1]!.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse));
      const [spine, shoulder, elbow, wrist, tip] = points as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
      spine.set(side * 0.02, this.body.rest.get('upperarm_r')!.start.y - 0.05 - rest.y, 0.11 - rest.z).applyQuaternion(turned).add(heart);
      tip.copy(wrist).sub(elbow).setLength(0.15).add(wrist);
      // They hang from behind the shoulder, not from the joint inside it.
      shoulder.addScaledVector(back, 0.05);
      elbow.addScaledVector(back, 0.03);
      wrist.addScaledVector(back, 0.024);
      tip.addScaledVector(back, 0.024);
    }

    const root = new THREE.Vector3(), way = new THREE.Vector3(), out = new THREE.Vector3(), trail = new THREE.Vector3(), face = new THREE.Vector3(), hang = new THREE.Vector3(), across = new THREE.Vector3();
    const scale = lerp(1, BIRD_FEATHER, blend);
    const place = new THREE.Matrix4(), size = new THREE.Vector3(), roll = new THREE.Matrix4();
    this.quills.forEach(({ side, at, turn, length, width, row, order }, i) => {
      const { points } = this.joints[side > 0 ? 1 : 0]!;
      const mine = clamp(open * (1 + LAG) - order * LAG, 0, 1);
      // It swings a little past its place and settles.
      const swung = 1 + 2.4 * (mine - 1) ** 3 + 1.4 * (mine - 1) ** 2;
      const grown = smoothstep(mine, 0, 0.55);
      const k = Math.min(3, Math.floor(at + 1)), from = points[k]!, to = points[k + 1]!;
      root.lerpVectors(from, to, at + 1 - k);
      // The wing's plane: outwards along the arm, and back from it.
      out.subVectors(points[3]!, points[1]!).normalize();
      if (at < 0) out.set(side, 0, 0).applyQuaternion(turned);
      trail.copy(down).addScaledVector(back, 0.12).normalize();
      // While the arm is still low, back from it would be in towards her spine, so the feathers just hang.
      const raised = smoothstep(Math.abs(across.copy(ASIDE).applyQuaternion(turned).dot(out)), 0.6, 0.95);
      trail.addScaledVector(out, -trail.dot(out) * raised).normalize();
      way.copy(trail).multiplyScalar(Math.cos(turn)).addScaledVector(out, Math.sin(turn));
      // Before its turn it hangs where the cape did.
      hang.copy(down).addScaledVector(back, 0.22).normalize();
      way.lerp(hang, 1 - swung).normalize();
      face.copy(back).addScaledVector(way, -back.dot(way)).normalize();
      way.addScaledVector(face, -beat * smoothstep(at, 0, 3) * 0.55).normalize();
      face.copy(back).addScaledVector(way, -back.dot(way)).normalize();
      across.crossVectors(way, face);
      root.addScaledVector(face, 0.012 + row * 0.014 - (at + 1) * 0.004);
      place.makeBasis(across, way, face).multiply(roll.makeRotationY(side * 0.2));
      size.set(width * lerp(0.4, 1, grown), length * lerp(0.3, 1, grown), length).multiplyScalar(mine > 0 ? scale : 0);
      this.mesh.setMatrixAt(i, place.scale(size).setPosition(root));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

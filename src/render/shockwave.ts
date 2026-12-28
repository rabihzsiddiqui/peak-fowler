import * as THREE from 'three';
import { firstSolidHit, PLAYER_RADIUS } from '../sim/collision';
import type { Solid } from '../sim/room';
import type { Vec3 } from '../sim/vec';
import { OPEN } from './bloom';
import { faceNear, NOISE, roomOn, type Face } from './eruption';

/*
 * The shockwave of the boar's charge. It is a ball that grows out of the place he struck, exactly as far as it hurts, and it
 * shows as a front of dust on every surface it runs over: along the ground, up and across a wall, and around a corner from one
 * to the other. The stone is cracked for a while where he struck.
 */

const POOL = 4;
/** Surfaces that one wave can run over: what he struck, the ground, walls on four sides, and a step up or down. */
const PANELS = 7;
/** Seconds that the wave takes, and that the cracks stay. */
const WAVE = 0.45, CRACKS = 4;
/** How much of the wave's reach the cracks take up. */
const BROKEN = 0.42;
/** Places along each side of a surface at which it is checked whether the wave can get there. */
const CELLS = 32;

const VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const WAVE_VERTEX = `
  uniform vec3 heart;
  uniform float radius;
  varying vec2 at;
  varying vec3 way;
  void main() {
    at = position.xy * 0.5 + 0.5;
    vec4 place = modelMatrix * vec4(position, 1.0);
    way = (place.xyz - heart) / radius;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;
const WAVE_FRAGMENT = `
  uniform float age, turn;
  uniform sampler2D open2; // where the wave gets to
  varying vec2 at;
  varying vec3 way; // from the middle of the wave, 1 at its edge
  ${NOISE}
  ${OPEN}
  /** The same on both sides of a corner, as it only depends on the way from the middle. */
  float around(vec3 lean, float fine) { return cloud(lean.xz * fine + lean.y * fine * vec2(0.8, -0.6) + turn); }
  void main() {
    float r = length(way), clear = smoothstep(0.5, 0.85, texture2D(open2, at).r);
    if (r > 1.0 || clear <= 0.0) discard;
    vec3 lean = way / max(r, 0.001);
    float rays = around(lean, 9.0) * 0.6 + around(lean, 23.0) * 0.4, left = pow(1.0 - age, 1.3);
    // Its front is ragged and frays, as earth does and light doesn't.
    float front = 0.98 * open(age * 1.1) - 0.07 * around(lean, 14.0), behind = front - r;
    float grit = smoothstep(0.25, 0.7, cloud(way.xz * 26.0 + way.y * vec2(21.0, -15.0) + turn) * 0.6 + rays * 0.5);
    float line = exp(-pow(behind * 17.0, 2.0)) * grit, wake = step(0.0, behind) * exp(-behind * 5.5) * rays;
    gl_FragColor = vec4(mix(vec3(0.42, 0.36, 0.31), vec3(0.86, 0.7, 0.52), line), 1.0);
    #include <colorspace_fragment>
    float alpha = min(1.0, line * 0.9 + wake * 0.8) * left * clear;
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
  }`;
const CRACK_FRAGMENT = `
  uniform float age, turn;
  varying vec2 at;
  ${NOISE}
  void main() {
    float r = length(at), around = atan(at.y, at.x) + turn;
    // Jagged lines run out from the middle, and a few run across them.
    float jag = (cloud(at * 5.0 + turn * 7.0) - 0.5) * 0.85 + (cloud(at * 13.0) - 0.5) * 0.3;
    float spoke = (around + jag) * 9.0 / 6.2832, which = floor(spoke), off = abs(fract(spoke) - 0.5) * 6.2832 / 9.0 * r;
    float far = 0.5 + 0.5 * grain(vec2(mod(which, 9.0), 3.0)), thin = 0.03 * (1.0 - r / far);
    float crack = smoothstep(thin, thin * 0.35, off) * step(r, far);
    float ring = abs(r - 0.36 - jag * 0.2) , across = smoothstep(0.014, 0.005, ring) * step(0.45, cloud(vec2(around * 3.0, 2.0)));
    float crushed = smoothstep(0.3, 0.0, r + (cloud(at * 9.0) - 0.5) * 0.22);
    float alpha = clamp(max(max(crack, across), crushed * 0.7), 0.0, 1.0) * 0.8 * smoothstep(1.0, 0.65, age);
    gl_FragColor = vec4(vec3(0.02, 0.017, 0.016) * alpha, alpha);
  }`;

type Sheet = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
interface Wave {
  panels: { sheet: Sheet; open: THREE.DataTexture }[];
  /** How many of them this wave uses. */
  used: number;
  cracks: Sheet;
  age: number;
}

const OUT = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** How far off a surface something still counts as being on it. */
const SKIN = 0.1;

/** The ground right under a dive, or at the foot of a wall. */
export function groundOf(pos: Vec3, normal: Vec3, solids: Solid[]): Face | undefined {
  if (normal.y > 0.5) return faceNear({ ...pos, y: pos.y + 0.05 }, solids);
  const from = { x: pos.x + normal.x * PLAYER_RADIUS, y: pos.y, z: pos.z + normal.z * PLAYER_RADIUS }, t = firstSolidHit(from, { ...from, y: from.y - 2 }, solids);
  return t ? { at: new THREE.Vector3(from.x, from.y - 2 * t, from.z), normal: UP.clone() } : undefined;
}

/** The solids that a wave can touch at all, which leaves only a few to check every place against. */
export const within = (pos: Vec3, radius: number, solids: Solid[]): Solid[] =>
  solids.filter(({ min, max }) => (['x', 'y', 'z'] as const).every((a) => min[a] < pos[a] + radius && max[a] > pos[a] - radius));

/** Every flat surface that a wave from `heart` runs over, the one that was struck first. */
export function surfacesAround(heart: THREE.Vector3, struck: Face | undefined, ground: Face | undefined, radius: number, solids: Solid[]): Face[] {
  const faces: Face[] = [];
  const add = (face?: Face) => {
    if (!face || faces.length >= PANELS) return;
    const known = faces.some((f) => f.normal.dot(face.normal) > 0.999 && Math.abs(new THREE.Vector3().subVectors(face.at, f.at).dot(f.normal)) < 0.05);
    if (!known) faces.push(face);
  };
  add(struck);
  add(ground);
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  /** Where a level line from beside the middle of the wave meets something. */
  const meets = (x: number, z: number, aside: number, up: number) => {
    from.set(heart.x - z * aside, heart.y + up, heart.z + x * aside);
    to.copy(from).add(new THREE.Vector3(x * radius, 0, z * radius));
    const t = firstSolidHit(from, to, solids);
    return t ? from.clone().lerp(to, t) : undefined;
  };
  for (const [x, z] of SIDES) {
    for (const aside of [0, radius * 0.4, -radius * 0.4]) {
      const low = meets(x, z, aside, 0.25), high = meets(x, z, aside, 0.4);
      // What gives way further up is a slope, not a wall.
      if (!low || !high || Math.hypot(low.x - high.x, low.z - high.z) > 0.02) continue;
      add({ at: low, normal: new THREE.Vector3(-x, 0, -z) });
      break;
    }
  }
  // Ground at another height, beside a ledge or a ramp.
  for (const [x, z] of SIDES) {
    const floor = (far: number) => {
      from.set(heart.x + x * far, heart.y + 0.6, heart.z + z * far);
      to.copy(from).setY(heart.y - radius);
      const t = firstSolidHit(from, to, solids);
      return t ? from.clone().lerp(to, t) : undefined;
    };
    const near = floor(radius * 0.5), far = floor(radius * 0.6);
    if (near && far && Math.abs(near.y - far.y) < 0.01) add({ at: near, normal: UP.clone() });
  }
  return faces;
}

/** Whether a wave from `heart` gets to a place on a surface: the surface must be there, with nothing solid in the way. */
export function reaches(heart: THREE.Vector3, place: THREE.Vector3, normal: THREE.Vector3, solids: Solid[]): boolean {
  const above = place.clone().addScaledVector(normal, SKIN), below = place.clone().addScaledVector(normal, -SKIN);
  const t = firstSolidHit(above, below, solids);
  return t !== null && Math.abs(t - 0.5) < 0.2 && firstSolidHit(heart, above, solids) === null;
}

export class Shockwaves {
  readonly group = new THREE.Group();
  private waves: Wave[];

  constructor(private solids: Solid[]) {
    const square = new THREE.PlaneGeometry(2, 2);
    const lay = (uniforms: Record<string, THREE.IUniform>, vertexShader: string, fragmentShader: string, order: number): Sheet => {
      const mesh = new THREE.Mesh(square, new THREE.ShaderMaterial({
        uniforms: { age: { value: 0 }, turn: { value: 0 }, ...uniforms }, vertexShader, fragmentShader,
        transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide,
      }));
      mesh.renderOrder = order;
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    };
    this.waves = Array.from({ length: POOL }, () => {
      const heart = { value: new THREE.Vector3() }, radius = { value: 1 };
      const panels = Array.from({ length: PANELS }, () => {
        const open = new THREE.DataTexture(new Uint8Array(CELLS * CELLS), CELLS, CELLS, THREE.RedFormat);
        open.minFilter = open.magFilter = THREE.LinearFilter;
        return { open, sheet: lay({ heart, radius, open2: { value: open } }, WAVE_VERTEX, WAVE_FRAGMENT, 2) };
      });
      return { panels, used: 0, cracks: lay({}, VERTEX, CRACK_FRAGMENT, 1), age: Infinity };
    });
  }

  /** `radius` is how far it hurts, and `normal` the way the struck surface faces. */
  burst(pos: Vec3, normal: Vec3, radius: number): void {
    const next = this.waves.reduce((a, b) => (b.age > a.age ? b : a)), { panels, cracks } = next;
    next.age = 0;
    const turn = Math.random() * 50, place = (sheet: Sheet, { at, normal: up }: Face, size: number, height: number) => {
      sheet.quaternion.setFromUnitVectors(OUT, up);
      sheet.position.copy(at).addScaledVector(up, height);
      sheet.scale.setScalar(size || 1);
      sheet.material.uniforms.turn!.value = turn;
      sheet.updateMatrixWorld();
    };
    const near = within(pos, radius + 0.5, this.solids), ground = groundOf(pos, normal, near);
    const struck = normal.y < 0.5 ? { at: new THREE.Vector3().copy(pos), normal: new THREE.Vector3().copy(normal) } : ground;
    // Just clear of the surface, so that the surface itself is never in the way.
    const heart = new THREE.Vector3().copy(pos).addScaledVector(normal as THREE.Vector3, 0.15);
    const faces = surfacesAround(heart, struck, ground, radius, near);
    next.used = 0;
    for (const face of faces) {
      const { sheet, open } = panels[next.used]!, off = new THREE.Vector3().subVectors(heart, face.at).dot(face.normal);
      if (off < 0 || off >= radius) continue;
      // The part of the ball that this surface cuts off, around the point nearest to its middle.
      const middle = heart.clone().addScaledVector(face.normal, -off);
      place(sheet, { at: middle, normal: face.normal }, Math.sqrt(radius ** 2 - off ** 2), 0.04 + next.used * 0.004);
      sheet.material.uniforms.heart!.value.copy(heart);
      sheet.material.uniforms.radius!.value = radius;
      const data = open.image.data as Uint8Array, spot = new THREE.Vector3();
      for (let i = 0; i < data.length; i++) {
        spot.set((((i % CELLS) + 0.5) / CELLS) * 2 - 1, ((Math.floor(i / CELLS) + 0.5) / CELLS) * 2 - 1, 0);
        const inside = spot.lengthSq() < 1.15;
        spot.multiplyScalar(sheet.scale.x).applyQuaternion(sheet.quaternion).add(middle);
        data[i] = inside && reaches(heart, spot, face.normal, near) ? 255 : 0;
      }
      open.needsUpdate = true;
      next.used++;
    }
    const size = struck ? roomOn(struck, new THREE.Quaternion().setFromUnitVectors(OUT, struck.normal), radius * BROKEN, near) : 0;
    cracks.userData.on = size > 0;
    if (struck) place(cracks, struck, size, 0.02);
  }

  update(dt: number): void {
    for (const next of this.waves) {
      next.age += dt;
      const { panels, used, cracks, age } = next;
      panels.forEach(({ sheet }, i) => {
        sheet.visible = i < used && age < WAVE;
        sheet.material.uniforms.age!.value = Math.min(1, age / WAVE);
      });
      cracks.visible = cracks.userData.on === true && age < CRACKS;
      cracks.material.uniforms.age!.value = Math.min(1, age / CRACKS);
    }
  }
}

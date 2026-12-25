import * as THREE from 'three';
import type { Theme } from '../sim/room';
import { blotches } from './relief';
import { scatter } from './scatter';
import { shownAs, SKIES } from './sky';

// What lies between the towers beyond the walls, so that the place feels lived in: banks of fog that drift at three
// distances, and a flock that circles the towers. The fog and the flock are one thing to draw each.

interface Bank {
  /** Metres from the edge of the arena, and how high it reaches. */
  beyond: number;
  height: number;
  strength: number;
  /** How many times the picture goes round, and how fast it drifts. */
  repeat: number;
  drift: number;
}
/** The furthest first, because the nearer ones are drawn over it. */
const BANKS: Bank[] = [
  { beyond: 128, height: 100, strength: 0.95, repeat: 5, drift: 0.0016 },
  { beyond: 60, height: 56, strength: 0.85, repeat: 4, drift: -0.0028 },
  { beyond: 17, height: 30, strength: 0.72, repeat: 3, drift: 0.0045 },
];
const SIDES = 48;
const FLOCK = 26;

let puffs: THREE.Texture | undefined;
/** Soft fog that repeats without a seam. */
function fogPicture(): THREE.Texture {
  if (puffs) return puffs;
  const SIZE = 256;
  puffs = new THREE.DataTexture(Uint8Array.from(blotches(SIZE, 4, 5, 5, 131), (x) => x * 255), SIZE, SIZE, THREE.RedFormat);
  puffs.wrapS = puffs.wrapT = THREE.RepeatWrapping;
  puffs.magFilter = THREE.LinearFilter;
  puffs.minFilter = THREE.LinearMipmapLinearFilter;
  puffs.generateMipmaps = true;
  puffs.needsUpdate = true;
  return puffs;
}

export class Beyond {
  private readonly time = { value: 0 };

  constructor(private readonly theme: Theme) {}

  update(time: number): void {
    this.time.value = time;
  }

  /** `edge` is how far the arena reaches from its middle. */
  objects(edge: number): THREE.Object3D[] {
    return [this.fog(edge), this.flock(edge)];
  }

  private fog(edge: number): THREE.Mesh {
    const position: number[] = [], place: number[] = [], look: number[] = [], index: number[] = [];
    for (const { beyond, height, strength, repeat, drift } of BANKS) {
      const first = position.length / 3;
      for (let i = 0; i <= SIDES; i++) {
        const angle = (i / SIDES) * Math.PI * 2;
        for (const up of [0, 1]) {
          position.push(Math.cos(angle) * (edge + beyond), -2 + up * height, Math.sin(angle) * (edge + beyond));
          place.push((i / SIDES) * repeat, up);
          look.push(strength, drift);
        }
        const at = first + i * 2;
        if (i < SIDES) index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('place', new THREE.Float32BufferAttribute(place, 2));
    geometry.setAttribute('look', new THREE.Float32BufferAttribute(look, 2));
    geometry.setIndex(index);
    const { bank, from } = SKIES[this.theme];
    const material = new THREE.ShaderMaterial({
      uniforms: {
        time: this.time, puffs: { value: fogPicture() }, low: { value: shownAs(bank.low) }, lit: { value: shownAs(bank.lit) },
        sun: { value: new THREE.Vector2(from.x, from.z).normalize() },
      },
      vertexShader: `
        attribute vec2 place, look;
        varying vec2 at, how;
        varying vec3 sight;
        void main() {
          at = place;
          how = look;
          sight = position - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float time;
        uniform sampler2D puffs;
        uniform vec3 low, lit;
        uniform vec2 sun;
        varying vec2 at, how;
        varying vec3 sight;
        void main() {
          // Two layers that slide over each other, so that it billows and never just turns.
          float broad = texture2D(puffs, vec2(at.x + time * how.y, at.y * 0.55 + time * how.y * 0.4)).r;
          float fine = texture2D(puffs, vec2(at.x * 2.0 - time * how.y * 1.3 + 0.3, at.y * 1.3 - time * how.y * 0.7)).r;
          float cloud = broad * 0.65 + fine * 0.35;
          // Thick at the foot, and torn along the top.
          float thick = smoothstep(0.0, 0.5, 1.0 - at.y + (cloud - 0.5) * 1.9 - 0.22) * (1.0 - smoothstep(0.7, 1.0, at.y));
          float towards = max(0.0, dot(normalize(sight.xz), sun));
          vec3 color = mix(low, lit, (0.22 + 0.6 * towards * towards * towards) * smoothstep(0.3, 0.75, cloud));
          // A little unevenness, too fine to see, keeps the soft edges from showing as steps.
          float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          gl_FragColor = vec4(color + grain / 160.0, thick * how.x);
        }`,
      side: THREE.DoubleSide, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = -1; // behind every light and spell in the arena
    return mesh;
  }

  /** Birds that circle the towers, each on a path of its own. */
  private flock(edge: number): THREE.Mesh {
    const random = scatter(211);
    const middle: number[] = [], path: number[] = [];
    for (let i = 0; i < FLOCK; i++) {
      // Four loose groups, each around its own tower.
      const around = [0, 1.35, 3.1, 4.5][i % 4]! + random() * 0.12, far = edge + 27 + random() * 5;
      middle.push(Math.cos(around) * far, 27 + random() * 15, Math.sin(around) * far);
      path.push(9 + random() * 9, (0.2 + random() * 0.1) * (i % 4 < 2 ? 1 : -1), random() * 7, 0.55 + random() * 0.35);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    // Beak, tail, and for each wing the joint and the tip. The last number is how much it beats.
    const [beak, chest, tail, left, right, tipL, tipR] = [[0, 0.55, 0], [0, -0.12, 0], [0, -0.55, 0], [-0.62, 0.2, 0.45], [0.62, 0.2, 0.45], [-1.5, -0.25, 1], [1.5, -0.25, 1]] as const;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([beak, chest, left, left, chest, tipL, beak, right, chest, right, tipR, chest, [0.1, 0, 0], [-0.1, 0, 0], tail].flat(), 3));
    geometry.setAttribute('middle', new THREE.InstancedBufferAttribute(new Float32Array(middle), 3));
    geometry.setAttribute('path', new THREE.InstancedBufferAttribute(new Float32Array(path), 4));
    geometry.instanceCount = FLOCK;
    const { bank } = SKIES[this.theme];
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { time: this.time, color: { value: this.theme === 'mews' ? shownAs(0x1c0f0a) : shownAs(bank.low).multiplyScalar(0.8) } },
      vertexShader: `
        uniform float time;
        attribute vec3 middle;
        attribute vec4 path;
        void main() {
          float turn = time * path.y + path.z, way = sign(path.y);
          vec3 outward = vec3(cos(turn), 0.0, sin(turn)), ahead = vec3(-outward.z, 0.0, outward.x) * way;
          // They beat their wings for a while and then glide.
          float beat = smoothstep(-0.2, 0.5, sin(time * 0.7 + path.z * 3.0));
          float lift = position.z * mix(0.25, sin(time * 9.0 + path.z * 5.0) * 0.75, beat);
          vec3 side = normalize(outward + vec3(0.0, 0.35, 0.0));
          vec3 at = middle + outward * path.x + vec3(0.0, sin(time * 0.4 + path.z) * 1.8, 0.0);
          at += (side * position.x + ahead * position.y + vec3(0.0, lift, 0.0)) * path.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 color;
        void main() { gl_FragColor = vec4(color, 1.0); }`,
      side: THREE.DoubleSide,
    }));
    mesh.frustumCulled = false;
    return mesh;
  }
}

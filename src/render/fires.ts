import * as THREE from 'three';
import type { Theme } from '../sim/room';
import { BRONZE, chain, type Finish, Fixtures, GILT, IRON, placed, plate, rod, turned } from './fixtures';

/** A place for a fire on a wall, 45 cm away from it. `turn` faces it away from the wall. */
export interface Fire {
  pos: THREE.Vector3;
  turn: number;
  /** Whether it lights its surroundings. Real lights are costly, so most fires only glow. */
  lit: boolean;
}

interface FireLook {
  glow: number;
  /** From the edge of the flame to its heart. */
  edge: number;
  heart: number;
  /** How wide and tall the flame is, and how high above its place it starts, in metres. */
  size: [number, number, number];
  holder: () => Fixtures;
}

const LOOKS: Record<Theme, FireLook> = {
  castle: { glow: 0x5b8bff, edge: 0x1c3dff, heart: 0xcfe2ff, size: [0.62, 1.15, 0.08], holder: cresset },
  mews: { glow: 0xff9440, edge: 0xff4a0c, heart: 0xffe6a6, size: [0.42, 0.66, 0.05], holder: cageLantern },
};

const WALL = -0.45;
/** How far a fire's halo reaches, and how high above the fire its middle is. */
const HALO = { reach: 1.7, up: 0.45 };

/** Fires on the walls. Their holders are added to `fixtures`, and all the flames together are one more thing to draw. */
export function wallFires(fires: Fire[], theme: Theme, fixtures: Fixtures) {
  const look = LOOKS[theme], holder = look.holder();
  const group = new THREE.Group();
  const lights: { light: THREE.PointLight; phase: number }[] = [];
  fires.forEach(({ pos, turn, lit }, i) => {
    const at = placed(pos.x, pos.y, pos.z, turn);
    fixtures.put(holder, at);
    if (!lit) return;
    const light = new THREE.PointLight(look.glow, 1, 24, 1.5);
    light.position.set(0, 0.8, 0.9).applyMatrix4(at);
    lights.push({ light, phase: i * 1.7 });
    group.add(light);
  });
  const flames = flameSheet(fires, look);
  group.add(flames);
  return {
    group,
    update(time: number) {
      flames.material.uniforms.time!.value = time;
      for (const { light, phase } of lights) light.intensity = 38 * (1 + Math.sin(time * 11 + phase) * 0.1 + Math.sin(time * 17.3 + phase * 2) * 0.07);
    },
  };
}

/** One card for each fire that turns to face you, with the flame and the halo around it worked out on it. */
function flameSheet(fires: Fire[], { glow, edge, heart, size }: FireLook) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(fires.flatMap(({ pos }, i) => [pos.x, pos.y, pos.z, i * 1.7])), 4));
  geometry.setAttribute('front', new THREE.InstancedBufferAttribute(new Float32Array(fires.flatMap(({ turn }) => [Math.sin(turn), Math.cos(turn)])), 2));
  geometry.instanceCount = fires.length;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 }, glow: { value: new THREE.Color(glow).convertLinearToSRGB() }, edge: { value: new THREE.Color(edge) },
      heart: { value: new THREE.Color(heart) }, size: { value: new THREE.Vector3(...size) },
    },
    vertexShader: `
      attribute vec4 place;
      attribute vec2 front;
      varying vec2 at;
      varying float phase, clear;
      void main() {
        at = position.xy;
        phase = place.w;
        vec4 seen = viewMatrix * vec4(place.xyz, 1.0);
        vec2 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy + vec2(0.0, 0.001));
        vec2 off = position.xy * ${HALO.reach.toFixed(2)} + vec2(0.0, ${HALO.up.toFixed(2)});
        seen.xy += up * off.y + vec2(up.y, -up.x) * off.x;
        gl_Position = projectionMatrix * seen;
        // Metres in front of the wall, so that the halo can fade before it runs into the stone.
        clear = dot(seen.xyz - (viewMatrix * vec4(place.xyz, 1.0)).xyz, mat3(viewMatrix) * vec3(front.x, 0.0, front.y)) + ${-WALL};
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 glow, edge, heart, size;
      varying vec2 at;
      varying float phase, clear;
      float speck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cloud(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(speck(i), speck(i + vec2(1, 0)), f.x), mix(speck(i + vec2(0, 1)), speck(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float flicker = 1.0 + sin(time * 11.0 + phase) * 0.1 + sin(time * 17.3 + phase * 2.0) * 0.07;
        float far = min(1.0, length(at) / flicker);
        float halo = (far < 0.25 ? mix(1.0, 0.45, far * 4.0) : mix(0.45, 0.0, (far - 0.25) / 0.75)) * smoothstep(0.0, 0.4, clear) * 0.6;
        vec3 color = vec3(0.0);
        vec2 p = (at * ${HALO.reach.toFixed(2)} + vec2(0.0, ${HALO.up.toFixed(2)} - size.z)) / vec2(size.x * 0.5, size.y);
        if (abs(p.x) < 1.6 && p.y > 0.0 && p.y < 1.0) {
          float y = p.y, t = time + phase * 7.0;
          // The higher up, the more it sways and the more it is torn into tongues.
          float sway = (cloud(vec2(p.x * 0.8, y * 2.0 - t * 1.9)) - 0.5) * 1.1 * y;
          float torn = cloud(vec2(p.x * 2.4 + phase, y * 2.8 - t * 3.0)) * 0.65 + cloud(vec2(p.x * 5.0, y * 5.5 - t * 4.6)) * 0.35;
          float wide = 0.95 * sqrt(min(1.0, y * 6.0 + 0.15)) * (1.0 - y * y * 0.8);
          float inside = 1.0 - abs(p.x + sway) / max(0.01, wide);
          float fire = clamp(inside * 1.8 - torn * (0.45 + y * 1.7), 0.0, 1.0) * smoothstep(1.0, 0.7, y) * smoothstep(0.0, 0.06, y);
          // Deep at the edges and pale only in the heart.
          color = edge * smoothstep(0.0, 0.3, fire) + (heart - edge) * smoothstep(0.3, 1.0, fire) * 0.9;
        }
        gl_FragColor = vec4(max(color, 0.0), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += glow * halo * (1.0 - 0.6 * max(gl_FragColor.r, gl_FragColor.b));
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** The castle's: a wrought iron basket of coals, on a scrolled arm from a pointed plate. */
function cresset(): Fixtures {
  const set = new Fixtures();
  const coal: Finish = { color: 0x3f6cff, rough: 0.9, metal: 0, glow: 1.1 };
  set.add(plate([[0, -0.82], [0.13, -0.6], [0.1, -0.35], [0.17, -0.05], [0.1, 0.16], [0, 0.42], [-0.1, 0.16], [-0.17, -0.05], [-0.1, -0.35], [-0.13, -0.6]], 0.04).translate(0, 0, WALL), IRON);
  for (const y of [-0.55, 0.12]) set.add(new THREE.OctahedronGeometry(0.045, 0).scale(1, 1, 0.7).translate(0, y, WALL + 0.06), GILT);
  set.add(rod([[0, -0.12, WALL], [0, -0.3, -0.3], [0, -0.34, -0.1], [0, -0.16, 0]], 0.035, 0.03, 6), IRON);
  // The arm's lower end curls round on itself.
  set.add(rod([[0, -0.5, WALL], [0, -0.42, -0.24], [0, -0.52, -0.12], [0, -0.62, -0.19], [0, -0.55, -0.26], [0, -0.51, -0.2]], 0.028, 0.014, 5), IRON);
  set.add(turned([[0, -0.24], [0.05, -0.19], [0.05, -0.15], [0.12, -0.1], [0.2, 0.02], [0.17, 0.02], [0, -0.05]], 8), IRON);
  const BARS = 8;
  for (let i = 0; i < BARS; i++) {
    set.add(rod([[0, -0.06, 0.15], [0, 0.06, 0.25], [0, 0.22, 0.27], [0, 0.36, 0.33], [0, 0.44, 0.4]], 0.021, 0.008, 3, 5).rotateY((i / BARS) * Math.PI * 2), IRON);
  }
  for (const [y, radius, width] of [[0.06, 0.25, 0.018], [0.25, 0.285, 0.024]] as const) {
    set.add(new THREE.TorusGeometry(radius, width, 4, 14).rotateX(Math.PI / 2).translate(0, y, 0), y > 0.1 ? GILT : IRON);
  }
  for (let i = 0; i < 6; i++) {
    set.add(new THREE.IcosahedronGeometry(0.085, 0).rotateX(i * 2).translate(Math.cos(i * 1.05) * 0.12, 0.05 + (i % 2) * 0.05, Math.sin(i * 1.05) * 0.12), coal, { crease: 0.1 });
  }
  return set;
}

/** The Mews': a small birdcage with a fire in it, like the great one over the well. */
function cageLantern(): Fixtures {
  const set = new Fixtures();
  const oil: Finish = { color: 0xff8a2a, rough: 0.9, metal: 0, glow: 1.2 };
  set.add(turned([[0, 0.07], [0.05, 0.07], [0.07, 0.045], [0.14, 0.035], [0.17, 0]], 12).rotateX(Math.PI / 2).translate(0, 0.52, WALL), BRONZE);
  set.add(rod([[0, 0.52, WALL], [0, 0.72, -0.4], [0, 1, -0.26], [0, 1.08, -0.08], [0, 1, 0.02], [0, 0.93, -0.01]], 0.032, 0.018, 5, 9), IRON);
  set.add(rod([[0, 0.5, WALL], [0, 0.56, -0.28], [0, 0.72, -0.24], [0, 0.7, -0.33]], 0.02, 0.01, 5), IRON);
  set.add(chain(0.12, 0.066).translate(0, 0.97, 0), IRON);
  set.add(turned([[0, -0.2], [0.03, -0.16], [0.02, -0.12], [0.1, -0.08], [0.26, -0.05], [0.28, -0.02], [0.26, 0.01], [0.15, 0.01], [0.13, 0.05], [0.1, 0.05], [0, 0.03]], 10), BRONZE);
  set.add(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 10).translate(0, 0.045, 0), oil);
  const BARS = 10;
  for (let i = 0; i < BARS; i++) {
    set.add(rod([[0, -0.01, 0.25], [0, 0.26, 0.275], [0, 0.5, 0.25], [0, 0.68, 0.14], [0, 0.76, 0.02]], 0.012, 0.012, 3, 6).rotateY((i / BARS) * Math.PI * 2), IRON);
  }
  set.add(new THREE.TorusGeometry(0.252, 0.018, 4, 14).rotateX(Math.PI / 2).translate(0, 0.49, 0), BRONZE);
  set.add(turned([[0.07, 0.72], [0.05, 0.77], [0.02, 0.8], [0.02, 0.84], [0, 0.85]], 8), BRONZE);
  return set;
}

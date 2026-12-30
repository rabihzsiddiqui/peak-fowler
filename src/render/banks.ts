import * as THREE from 'three';
import type { Graphics } from '../settings';
import type { Solid } from '../sim/room';
import { scatter } from './scatter';
import { SHELTER } from './shelter';

const COUNT = 22;
/** Corners of a bank. More of them would follow its round outline closer, which leaves less empty space to draw. */
const CORNERS = 10;
/** How far out from the middle its picture has anything on it, where 0.5 is the edge of the picture. */
const FILLED = 0.485;

/** Soft puffs lying over each other. */
function puffs(random: () => number): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  for (let i = 0; i < 46; i++) {
    const angle = random() * 7, far = random() * 36;
    const x = 64 + Math.cos(angle) * far, y = 64 + Math.sin(angle) * far, r = 10 + random() * 16;
    const puff = c.createRadialGradient(x, y, 0, x, y, r);
    puff.addColorStop(0, 'rgb(255 255 255 / 0.16)');
    puff.addColorStop(1, 'rgb(255 255 255 / 0)');
    c.fillStyle = puff;
    c.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * Slow banks of mist lying on the ground, all drawn in one go. They thin out towards walls, where a flat sheet would end in a
 * hard line. Mist that can be stirred goes without them, because they would lie still in it.
 */
export function lowMist(floor: Solid, colours: [number, number]) {
  const random = scatter(63), map = puffs(random), edge = floor.max.x - 1;
  const banks = Array.from({ length: COUNT }, (_, i) => {
    const size = 9 + random() * 9, turn = random() * 7;
    return { size, turn, color: new THREE.Color(colours[i % 3 ? 0 : 1]), x: (random() * 2 - 1) * edge, z: (random() * 2 - 1) * edge, y: 0.12 + (i % 6) * 0.09, phase: random() * 7 };
  });
  // Every other one first, as those are what is left of a light mist.
  banks.push(...banks.splice(0).map((bank, i) => ({ bank, i })).sort((a, b) => (a.i % 2) - (b.i % 2) || a.i - b.i).map(({ bank }) => bank));

  const geometry = new THREE.InstancedBufferGeometry();
  const corners = Array.from({ length: CORNERS }, (_, i) => {
    const angle = (i / CORNERS) * Math.PI * 2, far = FILLED / Math.cos(Math.PI / CORNERS);
    return [Math.cos(angle) * far, Math.sin(angle) * far] as const;
  });
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, z]) => [x, 0, z]), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(([x, z]) => [x + 0.5, 0.5 - z]), 2));
  geometry.setIndex(Array.from({ length: CORNERS - 2 }, (_, i) => [0, i + 2, i + 1]).flat());
  geometry.setAttribute('bank', new THREE.InstancedBufferAttribute(new Float32Array(banks.flatMap(({ x, y, z, phase }) => [x, y, z, phase])), 4));
  geometry.setAttribute('shape', new THREE.InstancedBufferAttribute(new Float32Array(banks.flatMap(({ size, turn }) => [Math.cos(turn) * size, Math.sin(turn) * size])), 2));
  geometry.setAttribute('tone', new THREE.InstancedBufferAttribute(new Float32Array(banks.flatMap(({ color }) => color.toArray())), 3));

  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }), now = { value: 0 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { now, shelterStone: SHELTER.stone, shelterFrom: SHELTER.from, shelterSpan: SHELTER.span });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 bank;\nattribute vec2 shape;\nattribute vec3 tone;\nuniform float now;\nvarying vec4 vMist;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', `vec3 transformed = bank.xyz + vec3(sin(now * 0.07 + bank.w) * 3.0, 0.0, cos(now * 0.05 + bank.w) * 3.0);
        transformed.xz += vec2(position.x * shape.x + position.z * shape.y, position.z * shape.x - position.x * shape.y);
        // A flat sheet seen from its own height would show as a line, so it is thinner there.
        vMist = vec4(tone, 0.3 * min(1.0, abs(cameraPosition.y - bank.y) * 0.9));
        vGround = transformed.xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform highp sampler3D shelterStone;\nuniform vec3 shelterFrom, shelterSpan;\nvarying vec4 vMist;\nvarying vec2 vGround;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor *= vMist;
        // How much stone is near, at a height where the floor no longer counts.
        diffuseColor.a *= smoothstep(0.46, 0.12, texture(shelterStone, (vec3(vGround.x, 0.95, vGround.y) - shelterFrom) / shelterSpan).r);`);
  };
  material.customProgramCacheKey = () => 'bank';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // its places are only known to the shader
  mesh.renderOrder = -1; // so that everything that glows is drawn over it
  return {
    mesh,
    thicken(amount: Graphics['mist']) {
      mesh.visible = amount === 'light' || amount === 'full';
      geometry.instanceCount = amount === 'light' ? COUNT / 2 : COUNT;
    },
    update(time: number) {
      now.value = time;
    },
  };
}

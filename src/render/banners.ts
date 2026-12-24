import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type Fixtures, GILT, IRON, placed, rod } from './fixtures';
import { css, GOLD, painted, surface } from './palette';
import { scatter } from './scatter';

const WIDE = 1.7, LONG = 3.5;
const ACROSS = 14, DOWN = 14;

/** Long cloths that stir in the wind, hanging from poles that are added to `fixtures`. All of them are drawn at once. */
export function banners(places: { x: number; y: number; z: number; turn: number }[], fixtures: Fixtures) {
  const random = scatter(17);
  const cloths = places.map(({ x, y, z, turn }, i) => {
    const at = placed(x, y, z, turn);
    fixtures.add(rod([[-1.05, 0.02, 0.08], [1.05, 0.02, 0.08]], 0.035, 0.035, 6, 1), IRON, { at });
    for (const side of [-1, 1]) {
      fixtures.add(new THREE.OctahedronGeometry(0.1, 0).scale(1.7, 1, 1).translate(side * 1.12, 0.02, 0.08), GILT, { at });
      fixtures.add(rod([[side * 0.7, 0.16, -0.03], [side * 0.7, 0.13, 0.08], [side * 0.7, 0, 0.1]], 0.02, 0.014, 4), IRON, { at });
    }
    return cloth(i % 2, random).applyMatrix4(at);
  });
  const material = surface(0xffffff, { map: painted(512, 512, paint), doubleSided: true, roughness: 0.92, rim: 0.25 });
  const time = { value: 0 }, before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time;')
      // The lower down, the more it moves.
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float hang = 1.0 - uv.y, sway = position.x + position.z;
        transformed += normal * hang * hang * (0.07 * sin(time * 1.3 + sway) + 0.05 * sin(time * 2.1 + sway * 2.0 + hang * 6.0));`);
  };
  material.customProgramCacheKey = () => 'banner';
  const mesh = new THREE.Mesh(mergeGeometries(cloths), material);
  mesh.receiveShadow = true;
  return { mesh, update: (now: number) => void (time.value = now) };
}

/** One cloth with its folds, facing +z. `which` picks a half of the picture. */
function cloth(which: number, random: () => number): THREE.BufferGeometry {
  const sheet = new THREE.PlaneGeometry(1, 1, ACROSS, DOWN);
  const pos = sheet.getAttribute('position'), uv = sheet.getAttribute('uv');
  const phase = random() * 7, torn = 2 + Math.floor(random() * (ACROSS - 4));
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i), hang = 1 - uv.getY(i), column = Math.round(u * ACROSS);
    // Two points at the bottom, and a tear that the years have made.
    const end = LONG + 0.75 * (1 - Math.abs(Math.abs(u - 0.5) * 4 - 1)) - (column === torn ? 0.75 : 0) - (column % 3 === 1 ? 0.1 : 0);
    const fold = Math.sin(u * 15 + phase) * 0.05 + Math.sin(u * 6 + phase * 2) * 0.05;
    pos.setXYZ(i, (u - 0.5) * WIDE * (1 - hang * 0.05), -hang * end, 0.1 + fold * (0.25 + hang * 0.75));
    uv.setXY(i, (which + 0.02 + u * 0.96) / 2, 1 - (hang * end) / (LONG + 0.75));
  }
  sheet.computeVertexNormals();
  return sheet;
}

/** Two cloths side by side, blue and violet: a gold falcon with spread wings over a diamond, and a woven border. */
function paint(c: CanvasRenderingContext2D): void {
  const random = scatter(5);
  [['#1b2a86', '#0c1244'], ['#43208a', '#1a0c40']].forEach(([light, dark], half) => {
    c.save();
    c.translate(half * 256, 0);
    c.beginPath();
    c.rect(0, 0, 256, 512);
    c.clip();
    const dye = c.createLinearGradient(0, 0, 0, 512);
    dye.addColorStop(0, light!);
    dye.addColorStop(1, dark!);
    c.fillStyle = dye;
    c.fillRect(0, 0, 256, 512);
    // Threads, and years of rain.
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgb(${i % 2 ? '255 255 255' : '0 0 0'} / ${0.02 + random() * 0.05})`;
      c.fillRect(random() * 256, random() * 400 - 60, 1 + random() * 2, 90 + random() * 260);
    }
    c.strokeStyle = c.fillStyle = css(GOLD);
    c.lineWidth = 7;
    c.strokeRect(15, 12, 226, 560);
    c.lineWidth = 2;
    c.strokeRect(26, 23, 204, 560);
    for (let y = 40; y < 512; y += 24) for (const x of [15, 241]) diamond(c, x, y, 6, 9);
    c.translate(128, 170);
    falcon(c);
    c.translate(0, 150);
    diamond(c, 0, 0, 24, 40);
    c.fillStyle = '#5b93f5';
    diamond(c, 0, 0, 13, 25);
    c.restore();
  });
}

function diamond(c: CanvasRenderingContext2D, x: number, y: number, wide: number, high: number): void {
  c.beginPath();
  c.moveTo(x, y - high);
  c.lineTo(x + wide, y);
  c.lineTo(x, y + high);
  c.lineTo(x - wide, y);
  c.fill();
}

function falcon(c: CanvasRenderingContext2D): void {
  for (const side of [1, -1]) {
    c.save();
    c.scale(side, 1);
    // The arm of the wing, then its feathers hanging from it.
    c.beginPath();
    c.moveTo(6, -22);
    c.quadraticCurveTo(38, -74, 84, -78);
    c.quadraticCurveTo(62, -50, 60, -34);
    c.lineTo(10, 4);
    c.fill();
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      c.save();
      c.translate(20 + t * 58, -30 - Math.sin(t * 1.6) * 38);
      c.rotate(-0.1 - t * 0.42);
      c.beginPath();
      c.ellipse(0, 34 + t * 14, 5.4, 36 + t * 14, 0, 0, 7);
      c.fill();
      c.restore();
    }
    c.restore();
  }
  c.beginPath();
  c.ellipse(0, -2, 15, 38, 0, 0, 7);
  c.fill();
  // The head looks to the side.
  c.beginPath();
  c.arc(0, -46, 12, 0, 7);
  c.fill();
  c.beginPath();
  c.moveTo(4, -56);
  c.quadraticCurveTo(22, -54, 21, -36);
  c.quadraticCurveTo(14, -42, 5, -40);
  c.fill();
  for (let i = -2; i <= 2; i++) {
    c.save();
    c.translate(0, 26);
    c.rotate(i * -0.2);
    c.beginPath();
    c.ellipse(0, 26, 5, 28, 0, 0, 7);
    c.fill();
    c.restore();
  }
}

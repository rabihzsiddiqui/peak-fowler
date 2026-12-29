import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pickup } from '../sim/game';
import type { Pad, Theme } from '../sim/room';
import { BRONZE, feather, Fixtures, GILT, grounded, IRON, MOONSTONE, placed, plate, type Reached, rod, SANDSTONE, TIMBER, turned } from './fixtures';
import { HERO } from './palette';
import { pickupColour } from './props';
import { scatter } from './scatter';

// The stands under pickups and the pads that throw people into the air. Nobody bumps into them, so they stay low.
// However many there are, they take three things to draw: what they are made of, their lights, and the wind.

interface Make {
  /** What it is made of, and the shapes on it that shine. Pads are built to throw towards +z. */
  stand: () => [Fixtures, THREE.BufferGeometry];
  pad: () => [Fixtures, THREE.BufferGeometry];
  /** The light in the pads, and the wind over them. */
  wind: number;
  /** How strongly the wind shows. Pale wind stands out more than blue. */
  strength: number;
}
const MAKES: Record<Theme, Make> = {
  castle: { stand: pedestal, pad: windWell, wind: 0x7f92ff, strength: 1 },
  mews: { stand: nest, pad: featherWheel, wind: 0xfff1d6, strength: 0.6 },
};

export interface Stands {
  group: THREE.Group;
  /** Lights the stand of a pickup that is there to take, and dims one that is empty. */
  light(pickup: number, on: boolean): void;
  update(time: number): void;
}

export function buildStands(theme: Theme, pickups: Pickup[], pads: Pad[], reached: Reached): Stands {
  const group = new THREE.Group(), set = new Fixtures(), lights: THREE.BufferGeometry[] = [];
  const make = MAKES[theme];
  const shine = (shape: THREE.BufferGeometry, at: THREE.Matrix4, color: number) => {
    const light = shape.clone().applyMatrix4(at), { r, g, b } = new THREE.Color(color);
    light.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: light.getAttribute('position').count }, () => [r, g, b]).flat(), 3));
    lights.push(light);
  };
  if (pickups.length) {
    const [body, glyphs] = make.stand();
    for (const { kind, pos } of pickups) {
      const at = placed(pos.x, pos.y, pos.z);
      set.put(body, at);
      shine(glyphs, at, pickupColour(kind));
    }
  }
  const time = { value: 0 };
  if (pads.length) {
    const [body, glyphs] = make.pad();
    for (const { pos, vel } of pads) {
      const at = placed(pos.x, pos.y, pos.z, Math.atan2(vel.x, vel.z));
      set.put(body, at);
      shine(glyphs, at, make.wind);
    }
    group.add(risingWind(pads, make, time));
  }
  if (!lights.length) return { group, light() {}, update() {} };
  const each = pickups.length ? lights[0]!.getAttribute('position').count : 0;
  const glow = new THREE.Mesh(mergeGeometries(lights), new THREE.MeshBasicMaterial({
    vertexColors: true, toneMapped: false, side: THREE.DoubleSide,
  }));
  group.add(set.build(reached), glow);
  const colors = glow.geometry.getAttribute('color') as THREE.BufferAttribute;
  const lit = pickups.map(() => true), shade = new THREE.Color();
  return {
    group,
    light(i, on) {
      if (lit[i] === on) return;
      lit[i] = on;
      shade.set(pickupColour(pickups[i]!.kind)).multiplyScalar(on ? 1 : 0.1);
      for (let j = i * each; j < (i + 1) * each; j++) colors.setXYZ(j, shade.r, shade.g, shade.b);
      colors.needsUpdate = true;
    },
    update: (now) => void (time.value = now),
  };
}

/** A flat ribbon that winds outwards from `from` to `to`, turning by `turn` on the way. */
function swirl(from: number, to: number, start: number, turn: number, width: number, y: number): THREE.BufferGeometry {
  const at: number[] = [], faces: number[] = [];
  const STEPS = 12;
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS, angle = start + turn * t, radius = from + (to - from) * t;
    const half = (width / 2) * Math.sin(Math.PI * (0.06 + 0.88 * t));
    for (const side of [-1, 1]) {
      // Across the ribbon is roughly along the circle where it runs outwards, and outwards where it runs round.
      const a = angle + (side * half) / radius;
      at.push(Math.sin(a) * radius, y, Math.cos(a) * radius);
    }
    if (i < STEPS) faces.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(faces);
  return geometry;
}

/** Shapes that shine only need their places. */
function bare(shapes: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(shapes.map((shape) => {
    const plain = shape.index ? shape.toNonIndexed() : shape;
    for (const name of Object.keys(plain.attributes)) if (name !== 'position') plain.deleteAttribute(name);
    return plain;
  }));
}

const round = (count: number, make: (angle: number, i: number) => void) => {
  for (let i = 0; i < count; i++) make((i / count) * Math.PI * 2, i);
};

/** The castle's: a gothic pedestal with four gilded claws, and runes in the spell's colour around its bowl. */
function pedestal(): [Fixtures, THREE.BufferGeometry] {
  const set = new Fixtures();
  set.add(turned([[0.58, 0], [0.58, 0.045], [0.54, 0.07], [0.42, 0.085], [0.35, 0.12], [0.33, 0.155], [0.36, 0.19], [0.45, 0.225], [0.47, 0.24], [0.47, 0.27], [0.44, 0.29], [0.29, 0.29], [0.25, 0.262], [0, 0.255]], 8), MOONSTONE, { shade: grounded });
  set.add(turned([[0.335, 0.14], [0.36, 0.148], [0.36, 0.164], [0.335, 0.172]], 8), GILT);
  set.add(new THREE.TorusGeometry(0.285, 0.013, 4, 24).rotateX(Math.PI / 2).translate(0, 0.29, 0), GILT);
  round(4, (angle) => {
    set.add(rod([[0, 0.1, 0.44], [0, 0.2, 0.52], [0, 0.32, 0.51], [0, 0.42, 0.42], [0, 0.47, 0.33]], 0.036, 0.004, 5, 9).rotateY(angle + Math.PI / 4), GILT);
    set.add(new THREE.OctahedronGeometry(0.04, 0).scale(0.9, 1.3, 0.6).translate(0, 0.035, 0.545).rotateY(angle), { color: HERO.gem, rough: 0.2, metal: 0, glow: 0.7 });
  });
  const lights: THREE.BufferGeometry[] = [new THREE.RingGeometry(0.13, 0.2, 20).rotateX(-Math.PI / 2).translate(0, 0.268, 0)];
  round(16, (angle, i) => {
    const long = i % 2 ? 0.05 : 0.085;
    lights.push(new THREE.CircleGeometry(1, 4).scale(i % 2 ? 0.014 : 0.02, long / 2 + 0.012, 1).rotateX(-Math.PI / 2).translate(0, 0.296, 0.365).rotateY(angle));
  });
  return [set, bare(lights)];
}

/** The Mews': a nest of twigs and gilded feathers on the stump of a column. */
function nest(): [Fixtures, THREE.BufferGeometry] {
  const set = new Fixtures(), random = scatter(23);
  set.add(turned([[0.57, 0], [0.57, 0.055], [0.53, 0.085], [0.43, 0.09], [0.4, 0.12], [0.4, 0.17], [0.44, 0.2], [0.44, 0.235], [0.38, 0.25], [0, 0.25]], 14), SANDSTONE, { shade: grounded });
  set.add(turned([[0.395, 0.125], [0.425, 0.13], [0.425, 0.16], [0.395, 0.165]], 14), BRONZE);
  round(7, (angle) => set.add(new THREE.OctahedronGeometry(0.02, 0).translate(0, 0.145, 0.43).rotateY(angle), BRONZE));
  const browns = [0x6b4a2e, 0x4f3420, 0x86623c, 0x5d4530];
  for (let i = 0; i < 34; i++) {
    // Each twig follows a part of the ring and sticks out at its ends.
    const start = random() * Math.PI * 2, sweep = 0.7 + random() * 0.7, radius = 0.29 + random() * 0.1, y = 0.265 + random() * 0.1, tilt = (random() - 0.5) * 0.1;
    const point = (t: number, out: number, up: number) => [Math.sin(start + sweep * t) * (radius + out), y + up, Math.cos(start + sweep * t) * (radius + out)] as const;
    set.add(rod([point(0, 0.05 + random() * 0.05, -tilt), point(0.33, 0, 0), point(0.67, 0, 0), point(1, 0.05 + random() * 0.06, tilt)], 0.015, 0.006, 3, 5), { ...TIMBER, color: browns[i % 4]! });
  }
  for (const [angle, lean] of [[0.6, 0.75], [1.1, 0.55], [3.4, 0.65], [5.2, 0.7]] as const) {
    set.add(feather(0.32, 0.1, 0.05).rotateX(-lean).translate(0, 0.3, 0.33).rotateY(angle), GILT);
  }
  return [set, bare([new THREE.RingGeometry(0.13, 0.22, 20).rotateX(-Math.PI / 2).translate(0, 0.262, 0), new THREE.RingGeometry(0.455, 0.5, 28).rotateX(-Math.PI / 2).translate(0, 0.0945, 0)])];
}

/** The castle's: a round dais with vanes that wind out from an open shaft, and a gilded point towards where it throws. */
function windWell(): [Fixtures, THREE.BufferGeometry] {
  const set = new Fixtures();
  set.add(turned([[1.12, 0], [1.12, 0.04], [1.07, 0.085], [0.95, 0.105], [0.88, 0.105], [0.85, 0.06], [0.24, 0.05]], 16), MOONSTONE, { shade: grounded });
  set.add(turned([[0.24, 0.05], [0.24, 0.1], [0.19, 0.1], [0.17, 0.01], [0, 0.01]], 16), IRON);
  set.add(new THREE.TorusGeometry(0.865, 0.018, 4, 32).rotateX(Math.PI / 2).translate(0, 0.105, 0), GILT);
  const lights: THREE.BufferGeometry[] = [new THREE.CircleGeometry(0.17, 16).rotateX(-Math.PI / 2).translate(0, 0.02, 0)];
  round(8, (angle, i) => {
    set.add(rod([0, 0.35, 0.7, 1].map((t) => [Math.sin(angle + t * 1.1) * (0.28 + t * 0.53), 0.06, Math.cos(angle + t * 1.1) * (0.28 + t * 0.53)] as const), 0.05, 0.022, 4, 8), MOONSTONE);
    lights.push(swirl(0.28, 0.82, angle + 0.4, 1.1, 0.07, 0.068));
    if (i) set.add(new THREE.OctahedronGeometry(0.045, 0).scale(1, 0.6, 1).translate(0, 0.105, 0.98).rotateY(angle), GILT);
  });
  // Four horns of stone lean in around the wind.
  round(4, (angle) => {
    const at = angle + Math.PI / 4;
    set.add(rod([[0, 0, 1.06], [0, 0.18, 1.13], [0, 0.38, 1.08], [0, 0.55, 0.92]], 0.095, 0.008, 5, 8).rotateY(at), MOONSTONE, { shade: grounded });
    set.add(new THREE.TorusGeometry(0.083, 0.016, 4, 8).rotateX(Math.PI / 2 + 0.25).translate(0, 0.17, 1.125).rotateY(at), GILT);
  });
  const arrow = [[0, 1.42], [0.2, 1.1], [0.07, 1.14], [0, 0.94], [-0.07, 1.14], [-0.2, 1.1]] as const;
  set.add(plate(arrow, 0.03, 0.015).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.095, 0), GILT);
  return [set, bare(lights)];
}

/** The Mews': a wheel of bronze feathers on a round stone, with a spread of longer ones towards where it throws. */
function featherWheel(): [Fixtures, THREE.BufferGeometry] {
  const set = new Fixtures();
  set.add(turned([[1.1, 0], [1.1, 0.045], [1.05, 0.075], [0.98, 0.08], [0.95, 0.04], [0, 0.04]], 24), SANDSTONE, { shade: grounded });
  set.add(new THREE.TorusGeometry(1.0, 0.028, 5, 36).rotateX(Math.PI / 2).translate(0, 0.08, 0), BRONZE);
  const lights: THREE.BufferGeometry[] = [new THREE.RingGeometry(0.2, 0.26, 24).rotateX(-Math.PI / 2).translate(0, 0.105, 0)];
  const FEATHERS = 14;
  round(FEATHERS, (angle, i) => {
    // They all lie a little on one side, like the blades of a wheel.
    set.add(feather(0.72, 0.3, 0.035).rotateZ(0.16).translate(0, 0.075, 0.2).rotateY(angle), i % 2 ? BRONZE : GILT);
    lights.push(new THREE.CircleGeometry(1, 4).scale(0.022, 0.13, 1).rotateX(-Math.PI / 2).translate(0, 0.088, 0.82).rotateY(angle + Math.PI / FEATHERS));
  });
  for (let i = -2; i <= 2; i++) set.add(feather(0.62 - Math.abs(i) * 0.09, 0.2, -0.05).translate(0, 0.085, 0.92).rotateY(i * 0.2), i % 2 ? BRONZE : GILT);
  set.add(turned([[0.2, 0.08], [0.19, 0.12], [0.12, 0.145], [0, 0.15]], 14), BRONZE);
  set.add(new THREE.OctahedronGeometry(0.07, 0).scale(1, 0.7, 1).translate(0, 0.16, 0), { color: 0xffb52e, rough: 0.2, metal: 0, glow: 0.9 });
  return [set, bare(lights)];
}

/** Wind that winds upwards over every pad and leans the way it throws. */
function risingWind(pads: Pad[], { wind, strength }: Make, time: { value: number }): THREE.Mesh {
  const TALL = 1.9;
  const parts = pads.flatMap(({ pos, vel }) =>
    [[0.4, 0.62], [0.72, 0.95]].map(([low, high]) => {
      const part = new THREE.CylinderGeometry(high, low, TALL, 28, 6, true).translate(0, TALL / 2, 0);
      const at = part.getAttribute('position');
      for (let i = 0; i < at.count; i++) {
        const up = at.getY(i), lean = (up * up * 0.16) / Math.hypot(vel.x, vel.z);
        at.setXYZ(i, at.getX(i) + vel.x * lean + pos.x, up + pos.y + 0.08, at.getZ(i) + vel.z * lean + pos.z);
      }
      return part;
    }),
  );
  const material = new THREE.ShaderMaterial({
    uniforms: { time, color: { value: new THREE.Color(wind).convertLinearToSRGB().multiplyScalar(strength) } },
    vertexShader: `
      varying vec2 at;
      void main() {
        at = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 color;
      varying vec2 at;
      void main() {
        // The sums are done as the screen shows light, which keeps it faint enough to see through. Whole turns only, so the ends of each streak meet at the seam.
        float round = at.x * 6.2832, up = at.y;
        float streak = smoothstep(0.55, 1.0, sin(round * 2.0 + up * 7.0 - time * 5.0));
        streak += 0.6 * smoothstep(0.7, 1.0, sin(round * 5.0 + up * 11.0 - time * 8.0 + 1.3 * sin(round * 2.0 + time)));
        streak *= 0.55 + 0.45 * sin(round * 3.0 - time * 1.7 + up * 3.0);
        float seen = smoothstep(0.0, 0.08, up) * (1.0 - up) * (1.0 - up);
        gl_FragColor = vec4(color * (max(0.0, streak) * 0.52 + 0.06) * seen, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  return new THREE.Mesh(mergeGeometries(parts), material);
}

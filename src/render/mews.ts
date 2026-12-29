import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type Fire, wallFires } from './fires';
import { BRONZE, chain, Fixtures, GILT, IRON as WROUGHT, placed, rod, SANDSTONE, TIMBER, turned } from './fixtures';
import type { Graphics } from '../settings';
import { carved, glowSprite, GOLD, HERO, painted } from './palette';
import { SKIES } from './sky';
import { scatter } from './scatter';

// The ornaments of the Mews. None of them can be touched, so all stay out of the way of play.

const IRON = 0x2b2a33;
const CAGE_FLOOR = 8.6; // just above what the bird can reach from the bridge
const CAGE_RADIUS = 2.1;

export function mewsOrnaments(top: number) {
  const fixtures = new Fixtures();
  const fires = wallFires(FIRES, 'mews', fixtures);
  const cage = greatCage(top);
  const group = new THREE.Group();
  const beams = sunbeams();
  ribs(top, fixtures);
  perches(fixtures);
  const falcon = stoneFalcon();
  for (const end of [1, -1]) fixtures.put(falcon, placed(0, 6.6, 21.95 * end, end > 0 ? Math.PI : 0));
  group.add(fixtures.build(), fires.group, cage.group, beams.group);
  return {
    group,
    /** The beams are light caught in the mist, so they go with it. */
    adjust: ({ mist }: Graphics) => beams.strengthen({ off: 0, light: 0.65, full: 1, interactive: 1 }[mist]),
    update(time: number, eye: THREE.Vector3) {
      beams.update(time, eye);
      fires.update(time);
      cage.update(time);
    },
  };
}

/** Where a sunbeam lands, how wide it is and how strong. */
const BEAMS: [number, number, number, number, number][] = [
  [-7, 0, 0, 2.6, 0.9],
  [-6.6, 0, 6.5, 1.7, 0.7],
  [-2.6, 4, 2.5, 2.2, 1],
  [-2.4, 4, 9.5, 1.5, 0.75],
  [-6.5, 0, 12.5, 2.4, 0.8],
  [-5.5, 4, 18.5, 2.8, 1],
  [0.5, 0, 3.5, 1.6, 0.6],
];

/** Low sun falling between the ribs and catching in the dust. Each beam is one sheet that turns to face you. */
function sunbeams() {
  const HIGH = 17;
  const from = SKIES.mews.from.clone().normalize();
  const map = painted(64, 128, (c) => {
    for (let x = 0; x < 64; x++) {
      const side = Math.sin((x / 63) * Math.PI) ** 2 * (0.8 + 0.2 * Math.sin(x * 0.9));
      const fade = c.createLinearGradient(0, 0, 0, 128);
      fade.addColorStop(0, 'rgb(255 255 255 / 0)');
      fade.addColorStop(0.3, `rgb(255 255 255 / ${side * 0.8})`);
      fade.addColorStop(0.85, `rgb(255 255 255 / ${side})`);
      fade.addColorStop(1, 'rgb(255 255 255 / 0)');
      c.fillStyle = fade;
      c.fillRect(x, 0, 1, 128);
    }
  });
  const group = new THREE.Group();
  const beams = BEAMS.map(([x, y, z, width, strength], i) => {
    const long = (HIGH - y) / from.y;
    const material = new THREE.MeshBasicMaterial({ map, color: 0xffa94e, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(width, long).translate(0, long / 2, 0), material);
    beam.position.set(x, y, z);
    group.add(beam);
    return { beam, material, strength, phase: i * 2.1 };
  });
  const side = new THREE.Vector3(), front = new THREE.Vector3(), turn = new THREE.Matrix4();
  let share = 1;
  return {
    group,
    strengthen(to: number) {
      share = to;
      group.visible = to > 0;
    },
    update(time: number, eye: THREE.Vector3) {
      for (const { beam, material, strength, phase } of beams) {
        side.crossVectors(from, front.subVectors(eye, beam.position));
        // Seen from inside, a sheet would cut across the view, so it fades as you walk into it.
        const away = side.length();
        side.normalize();
        beam.quaternion.setFromRotationMatrix(turn.makeBasis(side, from, front.crossVectors(side, from)));
        material.opacity = 0.2 * share * strength * (0.85 + 0.15 * Math.sin(time * 0.5 + phase)) * THREE.MathUtils.smoothstep(away, 0.4, 3);
      }
    },
  };
}

/** Each fire has a twin on the other side of the arena, half a turn away. */
const FIRES: Fire[] = (
  [
    [8.55, 6.4, 9, -Math.PI / 2, true], // hall, over the stairs
    [8.55, 5.2, -10.5, -Math.PI / 2, false],
    [15.55, 2.3, -7, -Math.PI / 2, true], // the wide gallery room
    [15.55, 2.3, 12, -Math.PI / 2, false],
    [7, 6.6, 21.55, Math.PI, false], // beside the falcon
    [-7, 6.6, 21.55, Math.PI, false],
    [-8.55, 2.2, 18.5, Math.PI / 2, false], // under the roost
  ] as const
).flatMap(([x, y, z, turn, lit]) => [
  { pos: new THREE.Vector3(x, y, z), turn, lit },
  { pos: new THREE.Vector3(-x, y, -z), turn: turn + Math.PI, lit },
]);

/** The landmark: an iron birdcage the size of a house over the well, burst open, with a cold fire still burning in it. */
function greatCage(top: number) {
  const group = new THREE.Group();
  const metal: THREE.BufferGeometry[] = [];
  const height = 3.4;
  const ring = (y: number, radius: number, width: number) =>
    metal.push(new THREE.TorusGeometry(radius, width, 6, 32).rotateX(Math.PI / 2).translate(0, y, 0));
  ring(0, CAGE_RADIUS, 0.13);
  ring(height * 0.5, CAGE_RADIUS, 0.07);
  ring(height, CAGE_RADIUS, 0.1);
  const BARS = 16;
  for (let i = 0; i < BARS; i++) {
    const angle = (i / BARS) * Math.PI * 2;
    const at = (y: number, radius: number) => new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    // Something once broke out through these three, and bent them outwards.
    const torn = i >= 3 && i <= 5;
    const curves = torn
      ? [[at(0, CAGE_RADIUS), at(0.6, CAGE_RADIUS + 0.2), at(1.1, CAGE_RADIUS + 0.9)], [at(height, CAGE_RADIUS), at(height - 0.6, CAGE_RADIUS + 0.15), at(height - 1, CAGE_RADIUS + 0.7)]]
      : [[at(0, CAGE_RADIUS), at(height, CAGE_RADIUS)]];
    curves.push([at(height, CAGE_RADIUS), at(height + 0.9, CAGE_RADIUS * 0.85), at(height + 1.7, CAGE_RADIUS * 0.45), at(height + 2, 0.12)]);
    for (const points of curves) metal.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 8, 0.05, 5));
  }
  for (const turn of [0, Math.PI / 2]) metal.push(new THREE.BoxGeometry(CAGE_RADIUS * 2, 0.1, 0.16).rotateY(turn));
  const chainTop = top + 6.6 - CAGE_FLOOR;
  for (let y = height + 2.2, i = 0; y < chainTop; y += 0.36, i++) {
    metal.push(new THREE.TorusGeometry(0.2, 0.055, 5, 10).scale(0.7, 1.2, 1).rotateY(i % 2 ? Math.PI / 2 : 0).translate(0, y, 0));
  }
  // Merging needs every shape stored the same way.
  const frame = carved(mergeGeometries(metal.map((g) => g.toNonIndexed()))!, IRON, { metalness: 0.6, roughness: 0.5 });
  const finial = carved(new THREE.OctahedronGeometry(0.4, 0).scale(0.8, 1.4, 0.8).translate(0, -0.55, 0), GOLD, { metalness: 0.6 });

  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0).scale(0.8, 1.5, 0.8), new THREE.MeshBasicMaterial({ color: 0xc4d8ff, fog: false }));
  const glow = glowSprite(HERO.gem, 6, 0.8);
  const light = new THREE.PointLight(0x5b8bff, 60, 26, 1.4);
  for (const part of [heart, glow, light]) part.position.y = height * 0.45;
  group.add(frame, finial, heart, glow, light);
  group.position.y = CAGE_FLOOR;
  return {
    group,
    update(time: number) {
      const beat = 1 + Math.sin(time * 1.7) * 0.12 + Math.sin(time * 9) * 0.03;
      heart.rotation.y = time * 0.6;
      heart.scale.setScalar(beat);
      glow.scale.setScalar(6 * beat);
      light.intensity = 60 * beat;
      group.rotation.set(Math.sin(time * 0.5) * 0.012, Math.sin(time * 0.13) * 0.08, Math.cos(time * 0.4) * 0.012);
    },
  };
}

/** Stone arches that once held the roof. Some have fallen in, and their broken ends are ragged. */
function ribs(top: number, fixtures: Fixtures): void {
  const random = scatter(37);
  const WIDE = 9.4, HIGH = 6.6, STONES = 26;
  /** A place on the arch, or as far outside it as asked. */
  const at = (share: number, out: number) => {
    const angle = share * Math.PI, x = Math.cos(angle) / WIDE, y = Math.sin(angle) / HIGH, long = Math.hypot(x, y);
    return new THREE.Vector2(Math.cos(angle) * WIDE + (x / long) * out, Math.sin(angle) * HIGH + (y / long) * out);
  };
  const wedge = (from: number, to: number, inside: number, outside: number, depth: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape([at(from, inside), at(from, outside), at(to, outside), at(to, inside)]), {
      depth, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 1, bevelOffset: -0.035,
    }).translate(0, 0, -depth / 2);
  const arch = (z: number, spans: [number, number][]) => {
    for (const [from, to] of spans) {
      const first = Math.round(from * STONES), last = Math.round(to * STONES);
      for (let i = first; i < last; i++) {
        // At a break, half the stone is gone too.
        const ragged = (i === first && first > 0) || (i === last - 1 && last < STONES);
        const shift = random() * 0.05 - 0.025, place = placed(0, top, z);
        const stone = { ...SANDSTONE, color: [0xa67c54, 0x9a7049, 0xb0875d, 0x8f6b4a][Math.floor(random() * 4)]! };
        fixtures.add(wedge(i / STONES, (i + 1) / STONES, -0.2 + shift, ragged ? 0.12 : 0.42 + shift, 0.8), stone, { at: place });
        if (!ragged) fixtures.add(wedge(i / STONES, (i + 1) / STONES, -0.42, -0.2, 0.42), { ...stone, color: 0x8f6b4a }, { at: place });
      }
    }
    // Feet for the arch to rest on.
    for (const side of [-1, 1]) {
      fixtures.add(turned([[0, -0.75], [0.12, -0.62], [0.2, -0.4], [0.5, -0.12], [0.58, -0.1], [0.58, 0.06], [0, 0.06]], 8), SANDSTONE, { at: placed(side * 9.36, top, z) });
    }
  };
  arch(-16, [[0, 1]]);
  arch(-8, [[0, 0.42], [0.78, 1]]);
  arch(0, [[0, 1]]);
  arch(8, [[0, 0.22], [0.6, 1]]);
  arch(16, [[0, 1]]);
}

/** Long perches on chains along the hall, some hanging by one end. */
function perches(fixtures: Fixtures): void {
  const random = scatter(43), HALF = 2.1, HOOK = 1.7;
  const leather = { color: 0x6b3a22, rough: 0.7, metal: 0 };
  for (const [x, z, broken] of [[-5, 8, false], [5, -8, false], [5, 13, true], [-5, -13, true]] as const) {
    const y = 9 + random() * 0.4;
    const at = placed(x, y, z);
    // A broken one has swung down around the hook that still holds.
    if (broken) at.multiply(placed(0, 0, -HOOK)).multiply(new THREE.Matrix4().makeRotationX(0.62)).multiply(placed(0, 0, HOOK));
    const along = (shape: THREE.BufferGeometry) => shape.rotateX(Math.PI / 2);
    fixtures.add(along(turned([[0.08, -HALF], [0.1, -1.9], [0.085, -1.6], [0.12, -1.45], [0.1, -0.9], [0.115, 0], [0.1, 0.9], [0.12, 1.45], [0.085, 1.6], [0.1, 1.9], [0.08, HALF]], 9)), TIMBER, { at });
    for (const end of [-1, 1]) {
      fixtures.add(along(turned([[0.12, 0], [0.13, 0.08], [0.09, 0.14], [0.11, 0.2], [0, 0.42]].map(([r, h]) => [r!, h! * end] as const).sort((a, b) => a[1] - b[1]), 9)).translate(0, 0, end * 2), BRONZE, { at });
      fixtures.add(along(turned([[0.105, -0.12], [0.135, -0.1], [0.135, 0.1], [0.105, 0.12]], 9)).translate(0, 0, end * 0.55), leather, { at });
      fixtures.add(new THREE.TorusGeometry(0.17, 0.028, 5, 14).translate(0, 0.02, end * HOOK), WROUGHT, { at });
    }
    // The straps that once held the birds.
    for (const strap of [-0.6, -0.5, 0.52]) {
      const long = 0.55 + random() * 0.4;
      fixtures.add(rod([[0.11, 0, strap], [0.14, -long * 0.5, strap + 0.03], [0.1, -long, strap - 0.02]], 0.018, 0.012, 3), leather, { at });
    }
    for (const end of broken ? [-1] : [-1, 1]) fixtures.add(chain(7), WROUGHT, { at: placed(x, y + 7.15, z + end * HOOK) });
  }
}

/** A great falcon in relief with its wings spread, facing +z. */
function stoneFalcon(): Fixtures {
  const stone: THREE.BufferGeometry[] = [];
  const gilt: THREE.BufferGeometry[] = [];
  const slab = (points: [number, number][], depth: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.06, bevelSegments: 1 });
  const feather = (length: number, width: number) =>
    slab([[-width / 2, 0], [width / 2, 0], [width / 2, -length * 0.75], [0, -length], [-width / 2, -length * 0.75]], 0.1);
  for (const side of [1, -1]) {
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 9 - row; i++) {
        const out = i / 8;
        // Long feathers fan out from the shoulder, with two shorter rows lying over them.
        const part = feather((2.5 - row * 0.8) * (1 - out * 0.25), 0.46).rotateZ(side * (0.12 + out * 1.05));
        part.translate(side * (0.6 + out * 3.5), 1 + Math.sin(out * 2.4) * 1.15, row * 0.12);
        (row === 2 ? gilt : stone).push(part);
      }
    }
  }
  for (let i = -2; i <= 2; i++) stone.push(feather(1.5, 0.34).rotateZ(i * 0.17).translate(i * 0.16, -1.1, 0.05));
  stone.push(slab([[-0.62, 1.1], [0.62, 1.1], [0.72, 0.2], [0.35, -1.3], [0, -1.6], [-0.35, -1.3], [-0.72, 0.2]], 0.42));
  // The head is turned to the side, so the hooked beak shows from below.
  stone.push(slab([[-0.4, 1], [0.4, 1], [0.46, 1.7], [0.2, 2.1], [-0.25, 2.1], [-0.5, 1.75]], 0.5));
  gilt.push(slab([[0.36, 1.8], [0.8, 1.68], [0.92, 1.36], [0.7, 1.46], [0.4, 1.42]], 0.5));
  const gem = { color: HERO.gem, rough: 0.2, metal: 0 };
  return new Fixtures()
    .add(mergeGeometries(stone), SANDSTONE)
    .add(mergeGeometries(gilt), GILT)
    .add(new THREE.OctahedronGeometry(0.11, 0).translate(0.16, 1.74, 0.6), { ...gem, glow: 1 })
    .add(new THREE.OctahedronGeometry(0.26, 0).scale(0.8, 1.35, 0.5).translate(0, 0.35, 0.52), { ...gem, glow: 0.7 });
}

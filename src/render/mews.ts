import * as THREE from 'three';
import { type Fire, wallFires } from './fires';
import { BRONZE, chain, Fixtures, GILT, IRON as WROUGHT, placed, type Reached, rod, SANDSTONE, TIMBER, turned } from './fixtures';
import type { Graphics } from '../settings';
import { glowSprite, GOLD, HERO, painted } from './palette';
import { SKIES } from './sky';
import { scatter } from './scatter';

// The ornaments of the Mews. None of them can be touched, so all stay out of the way of play.

const IRON = 0x2b2a33;
const CAGE_FLOOR = 8.6; // just above what the bird can reach from the bridge
const CAGE_RADIUS = 2.1;

export function mewsOrnaments(top: number, reached: Reached) {
  const fixtures = new Fixtures();
  const fires = wallFires(FIRES, 'mews', fixtures);
  const cage = greatCage(top);
  const group = new THREE.Group();
  const beams = sunbeams();
  ribs(top, fixtures);
  perches(fixtures);
  // By far the most detailed ornaments, so each is drawn by itself, and only while it is in view.
  const falcon = stoneFalcon();
  for (const end of [1, -1]) group.add(new Fixtures().put(falcon, placed(0, 6.6, 21.95 * end, end > 0 ? Math.PI : 0)).build(reached));
  group.add(fixtures.build(reached), fires.group, cage.group, beams.group);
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
  const set = new Fixtures();
  for (const shape of metal) set.add(shape, { color: IRON, rough: 0.5, metal: 0.6 }, { crease: 0.9 });
  set.add(new THREE.OctahedronGeometry(0.4, 0).scale(0.8, 1.4, 0.8).translate(0, -0.55, 0), { color: GOLD, rough: 0.35, metal: 0.6 }, { crease: 0.1 });

  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0).scale(0.8, 1.5, 0.8), new THREE.MeshBasicMaterial({ color: 0xc4d8ff, fog: false }));
  const glow = glowSprite(HERO.gem, 6, 0.8);
  const light = new THREE.PointLight(0x5b8bff, 60, 26, 1.4);
  for (const part of [heart, glow, light]) part.position.y = height * 0.45;
  group.add(set.build(), heart, glow, light);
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

/**
 * A feather carved in relief, hanging down from its root and facing +z. It is raised along the shaft, bends to one side and
 * has edges as deep as `edge`. Long ones take more steps to come out smooth.
 */
function carvedFeather(length: number, width: number, bend: number, edge = 0.07): THREE.BufferGeometry {
  const ACROSS = [[-1, -edge], [-1, 0], [-0.45, 0.6], [0, 1], [0.45, 0.6], [1, 0], [1, -edge]] as const, steps = length > 1.3 ? 6 : 4;
  const at: number[] = [], index: number[] = [], high = Math.min(0.09, width * 0.24);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, half = (width / 2) * Math.sqrt(Math.min(1, t * 2.4 + 0.3)) * Math.sqrt(Math.max(0, 1 - t ** 3.4));
    for (const [side, up] of ACROSS) at.push(side * half + bend * t * t * length, -t * length, up < 0 ? up : up * high * (1 - t * 0.55));
    if (i === steps) break;
    for (let k = 0; k < ACROSS.length - 1; k++) {
      const a = i * ACROSS.length + k, b = a + ACROSS.length;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A great falcon in relief with its wings spread, facing +z. Its head is turned, so that the hooked beak shows from below. */
function stoneFalcon(): Fixtures {
  const set = new Fixtures(), gem = { color: HERO.gem, rough: 0.2, metal: 0 };
  const egg = (x: number, y: number, z: number, wide: number, tall: number, deep: number) => new THREE.SphereGeometry(1, 14, 10).scale(wide, tall, deep).translate(x, y, z);
  /** Darker near the root, where the row above lies over it. */
  const under = (length: number) => (color: THREE.Color, { y }: THREE.Vector3) => color.multiplyScalar(0.55 + 0.5 * THREE.MathUtils.smoothstep(-y / length, 0.15, 0.75));

  for (const side of [1, -1]) {
    const arm = new THREE.CatmullRomCurve3([[0.42, 0.85, 0.16], [1.3, 1.62, 0.2], [2.45, 2, 0.16], [3.5, 1.72, 0.06]].map(([x, y, z]) => new THREE.Vector3(x! * side, y, z)));
    // Long feathers fan out from the arm, and each shorter row lies over the one before.
    const ROWS = [
      { count: 13, share: 1, width: 0.4, up: 0, finish: SANDSTONE },
      { count: 12, share: 0.56, width: 0.36, up: 0.1, finish: { ...SANDSTONE, color: 0xb58a5f } },
      { count: 11, share: 0.31, width: 0.33, up: 0.19, finish: GILT },
    ];
    for (const { count, share, width, up, finish } of ROWS) {
      for (let i = 0; i < count; i++) {
        const out = i / (count - 1), root = arm.getPoint(out);
        const length = (1.55 + 1.15 * Math.sin(Math.min(1, out * 0.75 + 0.12) * Math.PI)) * share;
        const at = new THREE.Matrix4().makeRotationZ(side * (0.1 + 1.12 * out ** 1.25)).setPosition(root.x, root.y, root.z + up - 0.12 + (i % 2) * 0.012);
        set.add(carvedFeather(length, width, side * 0.06), finish, { at, crease: 0.7, tint: under(length) });
      }
    }
    set.add(rod(arm.getPoints(5).map((p) => [p.x, p.y, p.z + 0.12] as const), 0.2, 0.08, 8, 14), { ...SANDSTONE, color: 0xb58a5f }, { crease: 1 });
    // Its legs, with claws around the edge of the ledge below.
    set.add(egg(side * 0.3, -1.05, 0.2, 0.23, 0.46, 0.26), SANDSTONE, { crease: 1 });
    for (const claw of [-0.13, 0, 0.13]) {
      const x = side * 0.3 + claw;
      set.add(rod([[x * 0.94 + side * 0.02, -1.38, 0.24], [x, -1.5, 0.42], [x + claw * 0.3, -1.66, 0.4]], 0.065, 0.012, 6), GILT, { crease: 1 });
    }
  }
  for (let i = -3; i <= 3; i++) {
    const at = new THREE.Matrix4().makeRotationZ(i * 0.15).setPosition(i * 0.13, -0.95, 0.04 - Math.abs(i) * 0.025);
    set.add(carvedFeather(1.75 - Math.abs(i) * 0.09, 0.36, i * 0.02), SANDSTONE, { at, crease: 0.7, tint: under(1.6) });
  }

  // The body, with rows of small feathers lying close along it.
  const BODY = { y: 0.05, wide: 0.62, tall: 1.3, deep: 0.46 };
  set.add(egg(0, BODY.y, 0, BODY.wide, BODY.tall, BODY.deep), SANDSTONE, { crease: 1 });
  for (let row = 0; row < 7; row++) {
    const y = -0.62 + row * 0.27, across = 5 - (row % 2);
    const half = BODY.wide * Math.sqrt(Math.max(0, 1 - ((y - 0.15 - BODY.y) / BODY.tall) ** 2)) * 0.8;
    for (let i = 0; i < across; i++) {
      const x = ((i / (across - 1)) * 2 - 1) * half, scale = carvedFeather(0.42, 0.3, 0, 0.05), pos = scale.getAttribute('position');
      for (let k = 0; k < pos.count; k++) {
        const px = pos.getX(k) + x, py = pos.getY(k) + y;
        const round = Math.sqrt(Math.max(0.02, 1 - (px / BODY.wide) ** 2 - ((py - BODY.y) / BODY.tall) ** 2));
        pos.setXYZ(k, px, py, BODY.deep * round + pos.getZ(k) + (y - py) * 0.12);
      }
      set.add(scale, { ...SANDSTONE, color: (row + i) % 3 ? 0xb0875d : 0xa67c54 }, { crease: 0.7 });
    }
  }

  // The head, looking to one side under a heavy brow.
  set.add(egg(0, 1.3, 0.06, 0.4, 0.46, 0.38), SANDSTONE, { crease: 1 });
  set.add(egg(0.05, 1.74, 0.16, 0.37, 0.33, 0.36), { ...SANDSTONE, color: 0xb58a5f }, { crease: 1 });
  set.add(rod([[-0.05, 1.96, 0.4], [0.18, 1.91, 0.5], [0.4, 1.8, 0.42]], 0.05, 0.035, 6), { ...SANDSTONE, color: 0x8f6b4a }, { crease: 1 });
  set.add(rod([[0.2, 1.7, 0.5], [0.22, 1.56, 0.5], [0.15, 1.4, 0.44]], 0.06, 0.015, 6), { ...SANDSTONE, color: 0x7a583b }, { crease: 1 });
  set.add(rod([[0.3, 1.74, 0.26], [0.52, 1.76, 0.3], [0.68, 1.66, 0.3], [0.7, 1.47, 0.29]], 0.15, 0.012, 8, 9), GILT, { crease: 1 });
  set.add(new THREE.OctahedronGeometry(0.075, 0).translate(0.2, 1.8, 0.5), { ...gem, glow: 1 });
  // The stone on its breast, in a gilt frame.
  set.add(new THREE.OctahedronGeometry(0.26, 0).scale(0.8, 1.35, 0.5).translate(0, 0.42, 0.56), { ...gem, glow: 0.7 }, { crease: 0.1 });
  set.add(new THREE.TorusGeometry(0.3, 0.045, 6, 4).scale(0.8, 1.35, 1).translate(0, 0.42, 0.52), GILT, { crease: 0.5 });
  return set;
}

import * as THREE from 'three';
import { divide, type Point, type Raised, ribbon, trims } from './needlework';
import { glowSprite, HERO, keep, painted, shaded, surface } from './palette';
import { scatter } from './scatter';

// Kestrel's blue gem in its golden frame: on her chest, on her hands, and on the bird she turns into.

/** Smooth gold with a few faint dents in it. A little `glow` keeps thin trim from going dark. */
export const worn = (roughness: number, glow?: number) => surface(HERO.gold, { metalness: 0.8, roughness, glow, doubleSided: true, lies: 'over', grain: { strength: 0.13, scale: [170, 110, 170] } });
const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => shaded(new THREE.Mesh(geometry, material));

/** The gold around her gem, as distances from the gem's middle. Facing -z, her right is on the left. */
export const FRAME: { points: Point[]; width: number; height: number; open?: boolean }[] = [
  { points: [[0, 0.0445], [0.0432, 0], [0, -0.053], [-0.0432, 0]], width: 0.0102, height: 0.005 },
  { points: [[0, -0.0555], [0.0138, -0.0845], [0, -0.1095], [-0.0138, -0.0845]], width: 0.0064, height: 0.0038 },
  ...[-1, 1].map((s) => ({ points: [[s * 0.0225, -0.0335], [s * 0.0318, -0.0425], [s * 0.0165, -0.0655]] as Point[], width: 0.0066, height: 0.0036, open: true })),
  { points: [[0, 0.0685], [0.0062, 0.0605], [0, 0.0535], [-0.0062, 0.0605]], width: 0.0082, height: 0.0044 },
];
/** Half the gem's width and height, how far its middle is above theirs, and how far its middle and its rim stand up. */
const GEM = { wide: 0.0392, tall: 0.0445, off: -0.0042, peak: 0.0085, rim: 0.002 };

/** A cut gem set in gold. `place` puts a point of it, so far across, up and raised, where it goes. `simple` leaves out all but the frame. */
export function gemstone(place: (at: Raised, out: THREE.Vector3) => void, simple = false): { gold: THREE.BufferGeometry; gem: THREE.BufferGeometry } {
  const gold = trims(FRAME.slice(0, simple ? 1 : undefined).flatMap(({ points, width, height, open }) => {
    // In short steps, so that it can bend with what it lies on.
    const line = divide(open ? points : [...points, points[0]!], simple ? 1 : 0.006);
    return ribbon(open ? line : line.slice(0, -1), { width, height, closed: !open });
  }), place);

  // Four facets that meet in a ridge.
  const { wide, tall, off, peak, rim } = GEM, corners: Point[] = [[0, tall + off], [-wide, 0], [0, off - tall], [wide, 0]], at: number[] = [], uv: number[] = [], point = new THREE.Vector3();
  corners.forEach(([x, y], i) => {
    for (const corner of [[x, y, rim], [...corners[(i + 1) % 4]!, rim], [0, 0.002, peak]] as const) {
      place(corner, point);
      at.push(point.x, point.y, point.z), uv.push(corner[0] / wide / 2 + 0.5, (corner[1] - off) / tall / 2 + 0.5);
    }
  });
  const gem = new THREE.BufferGeometry();
  gem.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  gem.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  gem.computeVertexNormals();
  return { gold, gem };
}
/** What her gems are made of. */
export function cutStone(): THREE.MeshStandardMaterial {
  const stone = surface(0xffffff, { map: (gemPicture ??= keep(drawGem())), roughness: 0.14, rim: 0.05, glow: 0.35, doubleSided: true });
  stone.emissiveMap = stone.map;
  return stone;
}

/** The jewel for her bird form, facing -z and of this size. `fall` is how far what it lies on falls away from its middle, across and up. */
export function inlaid(size: number, fall: (x: number, y: number) => number): THREE.Group {
  const { gold, gem } = gemstone(([x, y, lift], out) => out.set(x * size, y * size, -fall(x * size, y * size) - lift * size * 1.3));
  const glow = glowSprite(HERO.gem, 0.15 * size, 0.22);
  glow.position.z = -0.03 * size;
  return new THREE.Group().add(mesh(gold, worn(0.3, 0.16)), mesh(gem, cutStone()), glow);
}

let gemPicture: THREE.Texture | undefined;
/** The inside of the gem: deep blue with cloudy light in it, and bright lines where the facets meet. */
function drawGem(): THREE.Texture {
  return painted(256, 256, (c) => {
    const random = scatter(9), middle = 118;
    const heart = c.createRadialGradient(150, 170, 10, 128, 128, 150);
    heart.addColorStop(0, '#165cf5'), heart.addColorStop(0.45, '#0829d0'), heart.addColorStop(1, '#030e78');
    c.fillStyle = heart;
    c.fillRect(0, 0, 256, 256);
    // Each facet catches the light in its own way.
    const facets: [string, Point, Point][] = [['rgb(90 150 255 / 0.24)', [0, 128], [128, 0]], ['rgb(0 6 90 / 0.3)', [128, 0], [256, 128]], ['rgb(50 110 255 / 0.18)', [256, 128], [128, 256]], ['rgb(0 4 80 / 0.42)', [128, 256], [0, 128]]];
    for (const [color, a, b] of facets) c.fillStyle = color, c.beginPath(), c.moveTo(...a), c.lineTo(...b), c.lineTo(128, middle), c.fill();
    for (let i = 0; i < 34; i++) {
      const x = 30 + random() * 196, y = 30 + random() * 196, long = 14 + random() * 60, turn = (random() - 0.5) * 2.4 + 0.8;
      const mist = c.createRadialGradient(0, 0, 0, 0, 0, long);
      mist.addColorStop(0, random() < 0.6 ? 'rgb(96 170 255 / 0.3)' : 'rgb(2 4 90 / 0.35)'), mist.addColorStop(1, 'rgb(40 90 255 / 0)');
      c.save(), c.translate(x, y), c.rotate(turn), c.scale(1, 0.22), c.fillStyle = mist, c.fillRect(-long, -long, long * 2, long * 2), c.restore();
    }
    for (const [width, color] of [[7, 'rgb(130 190 255 / 0.28)'], [2.2, 'rgb(214 234 255 / 0.95)']] as const) {
      c.strokeStyle = color, c.lineWidth = width;
      c.beginPath(), c.moveTo(0, 128), c.lineTo(128, middle), c.lineTo(256, 128), c.moveTo(128, 0), c.lineTo(128, middle), c.lineTo(128, 256), c.stroke();
    }
  });
}

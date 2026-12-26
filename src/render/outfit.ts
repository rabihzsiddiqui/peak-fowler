import * as THREE from 'three';
import type { Body } from './body';
import { type Drape, makeCape } from './cape';
import type { Sheet } from './fabric';
import { curve, divide, Needlework, type Point, type Raised, ribbon, trims } from './needlework';
import { css, glowSprite, HERO, keep, painted, shaded, surface, type Dyes } from './palette';
import { scatter } from './scatter';
import { grid } from './shape';
import { deep, makeSkirt, SILVER } from './skirt';

// Her clothes, fitted around the body: the bodice's picture, the gem and the shoes' heels. The skirt is in skirt.ts and the cape in cape.ts.
// Heights are in metres from the ground, and angles run from the front (0) towards her right. The skirt's panels are all sewn
// onto one sheet and the cape's tails onto another, so no piece can pass through the next (see fabric.ts).

const { lerp } = THREE.MathUtils;

/** Gold with a few small dents and scratches in it. A little `glow` keeps thin trim from going dark. */
export const worn = (roughness: number, glow?: number) => surface(HERO.gold, { metalness: 0.8, roughness, glow, doubleSided: true, grain: { strength: 0.22, scale: [170, 110, 170] } });
const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => shaded(new THREE.Mesh(geometry, material));
/** Too small to cast a shadow that shows. */
const fine = (geometry: THREE.BufferGeometry, material: THREE.Material) => Object.assign(new THREE.Mesh(geometry, material), { receiveShadow: true });

/** The bodice, unrolled with its front in the middle. */
function drawBodice(body: Body, dyes: Dyes): Needlework {
  const { torsoTop, torsoBottom } = body.size, W = 2048, H = 1024;
  const art = new Needlework(W, H), c = art.colour;
  /** The way around at which her outline is this far to the side. */
  const angleAt = (x: number, y: number) => {
    const goal = Math.abs(x);
    let low = 0, high = Math.PI / 2;
    if (body.girth(high, y) <= goal) return Math.sign(x) * (high + (goal - body.girth(high, y)) * 9);
    for (let i = 0; i < 14; i++) {
      const middle = (low + high) / 2;
      if (body.girth(middle, y) * Math.sin(middle) < goal) low = middle;
      else high = middle;
    }
    return Math.sign(x) * low;
  };
  const dot = (angle: number, y: number): Point => [(angle / (Math.PI * 2) + 0.5) * W, (1 - (y - torsoBottom) / (torsoTop - torsoBottom)) * H];
  const trace = (points: readonly Point[], closed: boolean, place: (x: number, y: number) => Point) => {
    const path = new Path2D();
    divide(closed ? [...points, points[0]!] : points, 0.004).forEach(([x, y]) => path.lineTo(...place(x, y)));
    if (closed) path.closePath();
    return path;
  };
  /** Shapes in front are given as distances from her middle and heights, and those further round as angles and heights. */
  const front = (points: readonly Point[], closed = false) => trace(points, closed, (x, y) => dot(angleAt(x, y), y));
  const round = (points: readonly Point[], closed = false) => trace(points, closed, dot);
  const fill = (path: Path2D, color: string) => {
    c.fillStyle = color;
    c.fill(path);
  };
  /** Soft shade inside a shape, spreading out from another one. */
  const shade = (within: Path2D | undefined, from: Path2D, color: string, blur: number, width = 0) => {
    c.save();
    if (within) c.clip(within);
    // Only the shadow is wanted, so what casts it is drawn far off to the side.
    c.shadowColor = color, c.shadowBlur = blur, c.shadowOffsetX = W * 2;
    c.translate(-W * 2, 0);
    c.fillStyle = c.strokeStyle = '#000';
    if (width) c.lineWidth = width, c.stroke(from);
    else c.fill(from);
    c.restore();
  };
  /** A seam on her front that fades out at both ends. */
  const fading = (points: readonly Point[], strength: number, width?: number) => {
    const line = curve(points, 0.008), end = ([x, y]: Point) => dot(angleAt(x, y), y);
    art.seam(front(line), strength, width, [end(points[0]!), end(points.at(-1)!)]);
  };
  const both = (draw: (side: number) => void) => [-1, 1].forEach(draw);
  const flip = (points: readonly Point[], side: number): Point[] => points.map(([x, y]) => [x * side, y]);
  const ivory = css(HERO.ivory), silver = css(SILVER);

  fill(round([[-Math.PI, 0.86], [Math.PI, 0.86], [Math.PI, 1.53], [-Math.PI, 1.53]], true), css(deep(dyes)));
  // The threads of the blue cloth, drawn together towards her waist.
  const random = scatter(31);
  for (let i = 0; i < 420; i++) {
    const at = (random() * 2 - 1) * Math.PI, y = 0.9 + random() * 0.5, long = 0.05 + random() * 0.14, lean = (random() - 0.5) * 0.12;
    c.strokeStyle = random() < 0.5 ? `rgb(4 4 40 / ${0.03 + random() * 0.08})` : `rgb(70 90 235 / ${0.04 + random() * 0.09})`;
    c.lineWidth = 1 + random() * 6;
    c.stroke(round(curve([[at, y], [at + lean, y - long / 2], [at + lean * 0.6, y - long]], 0.02)));
  }

  both((s) => {
    const sides = s * Math.PI;
    // Darker panels at her sides and back, in two pieces.
    const flank = round(curve(flip([[1.62, 1.31], [1.2, 1.262], [1.0, 1.215], [0.98, 1.15], [0.86, 1.09], [0.79, 1.03], [1.5, 1.0], [2.5, 1.1], [2.2, 1.3], [1.62, 1.31]], s), 0.02), true);
    fill(flank, css(dyes.navy));
    shade(flank, flank, 'rgb(90 110 220 / 0.22)', 26, 10);
    art.seam(flank, 0.8, 2);
    art.seam(round(curve(flip([[1.42, 1.28], [1.2, 1.2], [1.22, 1.12], [1.06, 1.06]], s), 0.02)), 0.8);

    // The wide ivory bands, from the collar over the chest to a point at her waist.
    const outer = curve(flip([[0.04, 1.44], [0.052, 1.408], [0.08, 1.374], [0.112, 1.348], [0.15, 1.335]], s), 0.01), under = curve(flip([[0.15, 1.266], [0.112, 1.246], [0.079, 1.215], [0.06, 1.175], [0.036, 1.115], [0, 1.034]], s), 0.01);
    const inner = [...divide(flip([[0, 1.418], [0.06, 1.342]], s), 0.01), ...curve(flip([[0.06, 1.342], [0.058, 1.31], [0.044, 1.25], [0.024, 1.19], [0, 1.128]], s), 0.01).slice(1)];
    const band = front([...outer, ...under, ...[...inner].reverse()], true);
    fill(band, ivory);
    // It falls into shade under her chest and towards her sides.
    shade(band, front(curve(flip([[0.15, 1.25], [0.11, 1.235], [0.07, 1.225], [0.045, 1.225]], s), 0.01)), 'rgb(58 42 78 / 0.5)', 60, 34);
    shade(band, round(flip([[1.5, 1.4], [1.62, 1.2]], s)), 'rgb(58 42 78 / 0.42)', 70, 40);
    shade(band, front(flip([[0, 1.06], [0.02, 1.09]], s)), 'rgb(58 42 78 / 0.3)', 50, 24);
    // Panels sewn together over the chest.
    fading(flip([[0.05, 1.42], [0.055, 1.4], [0.083, 1.345], [0.09, 1.3], [0.073, 1.235], [0.045, 1.16], [0.006, 1.07]], s), 0.42, 1.3);
    fading(flip([[0.106, 1.355], [0.116, 1.31], [0.11, 1.27], [0.092, 1.232]], s), 0.4, 1.3);
    shade(undefined, front(inner), 'rgb(4 4 30 / 0.5)', 24, 10);
    shade(undefined, front(under), 'rgb(4 4 30 / 0.5)', 28, 10);
    art.piping(front(inner), silver, 15);
    art.piping(front(under), silver, 15);
    art.piping(front(outer), silver, 13);

    // The blue shoulders have a gold line along the armhole.
    art.piping(round(curve(flip([[0.052, 1.446], [0.071, 1.404], [0.1, 1.372], [0.122, 1.36]], s).map(([x, y]): Point => [angleAt(x, y), y]), 0.01)), css(HERO.gold), 5);

    // The ivory yoke on her hip, whose lower edge lies under the skirt's gold.
    const yoke = curve(flip([[1.72, 1.152], [1.36, 1.136], [1.12, 1.095], [0.92, 1.05], [0.74, 1.022]], s), 0.02), hip = [...yoke, ...divide(flip([[0.74, 1.022], [0.7, 1.0], [0.76, 1.008], [1.0, 1.05], [1.35, 1.077], [1.8, 1.079], [2.25, 1.056], [2.62, 1.0], [Math.PI, 0.99], [Math.PI, 1.07]], s), 0.02).slice(1), ...curve(flip([[Math.PI, 1.07], [2.7, 1.105], [2.3, 1.145], [1.72, 1.152]], s), 0.02).slice(1)];
    const shape = round(hip, true);
    // Under the skirt it is as dark as the shade there.
    fill(round(flip([[0, 0.99], [0.7, 0.99], [1.35, 1.07], [1.8, 1.07], [2.62, 1.0], [Math.PI, 1.0], [Math.PI, 0.86], [0, 0.86]], s), true), css(dyes.navy));
    fill(shape, ivory);
    shade(shape, round(flip([[0.7, 0.99], [1.0, 1.035], [1.35, 1.06], [1.8, 1.06], [2.25, 1.04], [2.65, 0.99]], s)), 'rgb(48 34 60 / 0.6)', 40, 22);
    shade(shape, round(yoke), 'rgb(58 42 78 / 0.25)', 40, 14);
    art.seam(round(curve(flip([[1.28, 1.13], [1.12, 1.07], [0.98, 1.03]], s), 0.02)), 0.4);
    art.seam(round(curve(flip([[1.75, 1.15], [1.72, 1.11], [1.74, 1.06]], s), 0.02)), 0.5);
    art.piping(round(yoke), silver, 13);
    art.piping(round(curve(flip([[Math.PI, 1.07], [2.7, 1.105], [2.3, 1.145], [1.72, 1.152]], s), 0.02)), silver, 13);

    // The back: ivory down the spine with a blue diamond in it.
    const spine = curve([[sides - s * 0.95, 1.45], [sides - s * 0.6, 1.4], [sides - s * 0.32, 1.33], [sides - s * 0.5, 1.24], [sides - s * 0.24, 1.15], [sides, 1.09]], 0.02), back = round([[sides, 1.46], ...spine], true);
    fill(back, ivory);
    art.piping(round(spine), silver, 13);
    const diamond: Point[] = [[sides, 1.35], [sides - s * 0.24, 1.265], [sides, 1.16]];
    fill(round(diamond, true), css(deep(dyes)));
    art.seam(round(diamond), 0.7);
  });

  // A seam down the middle of the blue, and one from the point of the bands to the skirt.
  art.seam(front([[0, 1.24], [0, 1.14]]), 0.8, 2);
  art.seam(front([[0, 1.03], [0, 0.98]]), 0.7, 2);
  both((s) => fading(flip([[0.058, 1.185], [0.05, 1.12], [0.04, 1.05], [0.03, 1.0]], s), 0.5));

  // The gold around the gem sits in the cloth, which is darker along its edges.
  for (const { points, width, open } of FRAME) shade(undefined, front(points.map(([x, y]) => [x, SET + y]), !open), 'rgb(2 2 24 / 0.9)', 16, (width / (torsoTop - torsoBottom)) * H * 1.6);

  // The collar is ivory all the way round, with a blue band at the top, and folds open at her throat.
  const foot = [-1, 1].flatMap((s) => {
    const half = curve([[0, 1.41], [0.3, 1.416], [0.6, 1.43], [0.95, 1.447], [1.35, 1.459], [1.9, 1.463], [2.5, 1.457], [Math.PI, 1.45]].map(([a, y]) => [a! * s, y!] as Point), 0.03);
    return s < 0 ? half.reverse() : half.slice(1);
  });
  const collar = round([...foot, [Math.PI, 1.53], [-Math.PI, 1.53]], true);
  fill(collar, ivory);
  shade(collar, round(foot.filter(([a]) => Math.abs(a) > 0.8 && a < 0)), 'rgb(58 42 78 / 0.4)', 26, 8);
  shade(collar, round(foot.filter(([a]) => a > 0.8)), 'rgb(58 42 78 / 0.4)', 26, 8);
  shade(collar, round([[-Math.PI, 1.52], [Math.PI, 1.52]]), 'rgb(58 42 78 / 0.4)', 46, 30);
  both((s) => art.seam(round(foot.filter(([a]) => a * s > 0.85)), 0.6, 2));
  both((s) => {
    art.seam(round(curve(flip([[1.1, 1.5], [0.85, 1.455], [0.7, 1.43]], s), 0.02)), 0.4);
    fill(front([[0, 1.418], [s * 0.0045, 1.44], [s * 0.012, 1.53], [0, 1.53]], true), css(HERO.skin));
  });
  shade(front([[0, 1.418], [0.0045, 1.44], [0.012, 1.53], [-0.012, 1.53], [-0.0045, 1.44]], true), front([[0, 1.41], [0, 1.45]]), 'rgb(90 40 40 / 0.6)', 24, 8);
  both((s) => art.piping(front([[0, 1.414], [s * 0.0055, 1.44], [s * 0.0135, 1.53]]), css(HERO.gold), 9));
  return art;
}

/** The same for every Kestrel, and one picture for each set of dyes. */
const bodices = new Map<number, THREE.Texture>();
let seams: THREE.Texture | undefined;
function bodiceCloth(body: Body, dyes: Dyes): THREE.MeshStandardMaterial {
  let map = bodices.get(dyes.blue);
  if (!map) {
    const art = drawBodice(body, dyes);
    bodices.set(dyes.blue, (map = keep(art.picture())));
    seams ??= keep(art.facing(9));
  }
  return surface(0xffffff, { map, facing: seams, roughness: 0.5, rim: 0.35, outward: true, weave: { repeat: [52, 38], strength: 0.17 } });
}

/** The gold around her gem, as distances from the gem's middle. Facing -z, her right is on the left. */
const FRAME: { points: Point[]; width: number; height: number; open?: boolean }[] = [
  { points: [[0, 0.055], [0.041, 0], [0, -0.055], [-0.041, 0]], width: 0.0095, height: 0.005 },
  { points: [[0, -0.057], [0.0135, -0.0795], [0, -0.102], [-0.0135, -0.0795]], width: 0.0062, height: 0.0036 },
  ...[-1, 1].map((s) => ({ points: [[s * 0.0225, -0.031], [s * 0.0335, -0.0395], [s * 0.0155, -0.0635]] as Point[], width: 0.0062, height: 0.0034, open: true })),
  { points: [[0, 0.087], [0.0075, 0.074], [0, 0.0595], [-0.0075, 0.074]], width: 0.008, height: 0.0042 },
];
/** Half the gem's width and height, and how far its middle and its rim stand up. */
const GEM = { wide: 0.0385, tall: 0.0515, peak: 0.0075, rim: 0.002 };

/** A cut gem set in gold. `place` puts a point of it, so far across, up and raised, where it goes. */
function gemstone(place: (at: Raised, out: THREE.Vector3) => void): { gold: THREE.BufferGeometry; gem: THREE.BufferGeometry; stone: THREE.Material } {
  const gold = trims(FRAME.flatMap(({ points, width, height, open }) => {
    // In short steps, so that it can bend with what it lies on.
    const line = divide(open ? points : [...points, points[0]!], 0.006);
    return ribbon(open ? line : line.slice(0, -1), { width, height, closed: !open });
  }), place);

  // Four facets that meet in a ridge.
  const { wide, tall, peak, rim } = GEM, corners: Point[] = [[0, tall], [-wide, 0], [0, -tall], [wide, 0]], at: number[] = [], uv: number[] = [], point = new THREE.Vector3();
  corners.forEach(([x, y], i) => {
    for (const corner of [[x, y, rim], [...corners[(i + 1) % 4]!, rim], [0, 0.004, peak]] as const) {
      place(corner, point);
      at.push(point.x, point.y, point.z), uv.push(corner[0] / wide / 2 + 0.5, corner[1] / tall / 2 + 0.5);
    }
  });
  const gem = new THREE.BufferGeometry();
  gem.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  gem.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  gem.computeVertexNormals();
  const stone = surface(0xffffff, { map: (gemPicture ??= keep(drawGem())), roughness: 0.14, rim: 0.05, glow: 0.35, doubleSided: true });
  stone.emissiveMap = stone.map;
  return { gold, gem, stone };
}

/** The jewel for her bird form, facing -z and of this size. `fall` is how far what it lies on falls away from its middle, across and up. */
export function inlaid(size: number, fall: (x: number, y: number) => number): THREE.Group {
  const { gold, gem, stone } = gemstone(([x, y, lift], out) => out.set(x * size, y * size, -fall(x * size, y * size) - lift * size * 1.3));
  const glow = glowSprite(HERO.gem, 0.15 * size, 0.22);
  glow.position.z = -0.03 * size;
  return new THREE.Group().add(mesh(gold, worn(0.3, 0.16)), mesh(gem, stone), glow);
}

/** Where the middle of the gem is on her chest. */
const SET = 1.345;
/** The jewel set into her bodice. It lies on the cloth all over, and bends and moves with it. */
function setGem(body: Body, chest: THREE.Group): void {
  const cloth = body.front('bodice', new THREE.Box2(new THREE.Vector2(-0.05, SET - 0.11), new THREE.Vector2(0.05, SET + 0.095)));
  let bones: number[] = [], shares: number[] = [];
  const { gold, gem, stone } = gemstone(([x, y, lift], out) => {
    const holds = cloth(x, SET + y, lift, out);
    bones.push(...holds.bones), shares.push(...holds.shares);
  });
  // The gold's points come first, in the order they were placed.
  for (const [geometry, material] of [[gold, worn(0.3)], [gem, stone]] as const) {
    const count = geometry.getAttribute('position').count * 4;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones.slice(0, count), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(shares.slice(0, count), 4));
    bones = bones.slice(count), shares = shares.slice(count);
    body.wear(geometry, material).receiveShadow = true;
  }
  const glow = glowSprite(HERO.gem, 0.13, 0.14);
  cloth(0, SET, 0.02, glow.position);
  chest.add(glow);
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

export interface Outfit {
  /** What the skirt hangs from. */
  hips: THREE.Group;
  drape: Drape;
  skirt: Sheet;
  cape: Sheet;
}

export function dress(body: Body, dyes: Dyes): Outfit {
  shaded(body.wear(body.geometry('bodice'), bodiceCloth(body, dyes)));
  body.wear(body.geometry('piping'), surface(dyes.blue, { roughness: 0.4 }));

  const chest = body.anchor('spine_03');
  setGem(body, chest);

  // Shoes: closed toes and heel cups with straps across, on a slim heel.
  const leather = surface(deep(dyes), { roughness: 0.3, doubleSided: true, grain: { strength: 0.12, scale: [560, 560, 560] } });
  shaded(body.wear(body.geometry('shoes'), leather));
  shaded(body.wear(body.geometry('straps'), leather));
  const gilt = worn(0.32);
  body.size.heels.forEach(([x, y, z], i) => {
    const slim = (from: number, to: number, wider: number) => grid(16, 10, (u, v, out) => {
      const a = u * Math.PI * 2, down = lerp(from, to, v), r = lerp(0.0062, 0.0195, (1 - down) ** 2.6) + wider;
      out.set(x + Math.cos(a) * r, lerp(y + 0.004, 0, down), z - 0.018 + Math.sin(a) * r * 1.1 + 0.009 * (1 - down) ** 2);
    });
    body.anchor(i ? 'foot_r' : 'foot_l').add(mesh(slim(0, 1, 0), leather), fine(slim(0.9, 1, 0.0006), gilt));
  });

  const hips = body.anchor('pelvis'), skirt = makeSkirt(body, dyes, worn(0.34), hips);
  const { cape, drape } = makeCape(body, dyes, chest);
  return { hips, drape, skirt, cape };
}

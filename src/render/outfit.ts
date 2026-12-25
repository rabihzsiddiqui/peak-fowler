import * as THREE from 'three';
import type { Body } from './body';
import { css, glowSprite, HERO, painted, shaded, surface, type Dyes } from './palette';
import { type Cut, type Hold, Pattern, type Piece, Sheet } from './fabric';
import { grid } from './shape';

// Her clothes, fitted around the body: the bodice's picture, the gem, the skirt, the cape and the shoes' heels.
// Heights are in metres from the ground, and angles run from the front (0) towards her right. The skirt's panels are all sewn
// onto one sheet and the cape's tails onto another, so no piece can pass through the next (see fabric.ts).

const { smoothstep, lerp } = THREE.MathUtils;
type Point = readonly [number, number];

const metal = () => surface(HERO.gold, { metalness: 0.8, roughness: 0.32 });
const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => shaded(new THREE.Mesh(geometry, material));

/** The bodice, unrolled with its front in the middle. Shapes are given as distances from her middle and heights. */
function bodiceTexture(body: Body, dyes: Dyes): THREE.Texture {
  const { torsoTop, torsoBottom } = body.size;
  const W = 2048, H = 1024;
  return painted(W, H, (c) => {
    /** The way around at which her outline is this far to the side. */
    const angleAt = (x: number, y: number) => {
      const goal = Math.abs(x);
      let angle = 0;
      while (angle < Math.PI / 2 && body.girth(angle, y) * Math.sin(angle) < goal) angle += 0.01;
      if (angle >= Math.PI / 2) angle += (goal - body.girth(Math.PI / 2, y)) * 9;
      return Math.sign(x) * Math.max(0, angle);
    };
    /** Shapes on the back name their side, because the seam in her middle is at both ends of the picture. */
    const place = (x: number, y: number, back: number): Point => {
      let angle = angleAt(x, y);
      if (back) angle = back * Math.PI - angle;
      return [(angle / (Math.PI * 2) + 0.5) * W, (1 - (y - torsoBottom) / (torsoTop - torsoBottom)) * H];
    };
    const trace = (points: Point[], closed: boolean, back = 0) => {
      c.beginPath();
      points.forEach((from, i) => {
        if (!closed && i === points.length - 1) return;
        const to = points[(i + 1) % points.length]!;
        for (let k = 0; k <= 16; k++) c.lineTo(...place(lerp(from[0], to[0], k / 16), lerp(from[1], to[1], k / 16), back));
      });
      if (closed) c.closePath();
    };
    const fill = (points: Point[], color: number, back = 0) => {
      trace(points, true, back);
      c.fillStyle = css(color);
      c.fill();
    };
    const line = (points: Point[], color: string, width: number, back = 0) => {
      trace(points, false, back);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineJoin = 'round';
      c.stroke();
    };
    const both = (draw: (side: number) => void) => [-1, 1].forEach(draw);
    const flip = (points: Point[], side: number): Point[] => points.map(([x, y]) => [x * side, y]);

    c.fillStyle = css(dyes.blue);
    c.fillRect(0, 0, W, H);
    both((s) => {
      // Dark panels at the sides of the waist.
      fill(flip([[0.126, 1.29], [0.4, 1.3], [0.4, 0.9], [0.07, 0.9], [0.046, 1.06], [0.058, 1.17], [0.1, 1.245]], s), dyes.navy);
      const outer: Point[] = [[0.05, 1.47], [0.053, 1.42], [0.072, 1.392], [0.1, 1.362], [0.12, 1.325], [0.128, 1.29], [0.108, 1.24], [0.07, 1.17], [0.048, 1.12], [0, 1.02]];
      const inner: Point[] = [[0, 1.435], [0.061, 1.345], [0.062, 1.32], [0.04, 1.235], [0.022, 1.165], [0, 1.105]];
      fill(flip([...outer, ...[...inner].reverse()], s), HERO.white);
      // Seams down the white bands, then piping along both sides of them.
      line(flip([[0.03, 1.42], [0.085, 1.345], [0.092, 1.3], [0.07, 1.225], [0.036, 1.13], [0, 1.06]], s), 'rgb(90 90 130 / 0.4)', 2);
      line(flip([[0.045, 1.4], [0.108, 1.33], [0.112, 1.285], [0.084, 1.21], [0.045, 1.13]], s), 'rgb(90 90 130 / 0.3)', 2);
      line(flip(outer, s), css(HERO.silver), 9);
      line(flip(inner, s), css(HERO.silver), 9);
      line(flip([[0.09, 1.24], [0.062, 1.16], [0.06, 1.05]], s), 'rgb(120 140 230 / 0.6)', 3);
      // The back: a white band down the spine with blue between.
      const spine: Point[] = [[0.055, 1.47], [0.05, 1.4], [0.032, 1.33], [0.05, 1.24], [0.02, 1.13], [0, 1.08]];
      fill(flip([[0, 1.47], ...spine], s), HERO.white, s);
      line(flip(spine, s), css(HERO.silver), 9, s);
      fill(flip([[0, 1.34], [0.022, 1.27], [0, 1.16]], s), dyes.blue, s);
    });

    // The collar is white all the way round, with a blue edge and a slit at the throat.
    const collar = (y: number) => (1 - (y - torsoBottom) / (torsoTop - torsoBottom)) * H;
    c.fillStyle = css(HERO.white);
    c.fillRect(0, 0, W, collar(1.432));
    both((s) => {
      fill([[0, 1.418], [s * 0.004, 1.435], [s * 0.011, 1.52], [0, 1.52]], HERO.skin);
      line([[0, 1.418], [s * 0.004, 1.435], [s * 0.011, 1.52]], css(dyes.blue), 8);
    });
  });
}

/** Strips of cloth: gold along the edges and the hem, gathered folds, and a colour that can change towards the tip. */
export function clothTexture(base: number, tip: number, trim: number): THREE.Texture {
  return painted(256, 512, (c) => {
    const fade = c.createLinearGradient(0, 0, 0, 512);
    fade.addColorStop(0, css(tip));
    fade.addColorStop(0.5, css(base));
    fade.addColorStop(1, css(base));
    c.fillStyle = fade;
    c.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = i % 2 ? 'rgb(0 0 24 / 0.14)' : 'rgb(190 205 255 / 0.1)';
      c.fillRect(18 + i * 26 + ((i * 7) % 9), 0, 13, 512);
    }
    if (!trim) return;
    c.strokeStyle = 'rgb(10 10 40 / 0.5)';
    c.lineWidth = trim * 2 + 5;
    c.strokeRect(0, -20, 256, 560);
    c.strokeStyle = css(HERO.gold);
    c.lineWidth = trim * 2;
    c.strokeRect(0, 0, 256, 560);
  });
}

/** A cut gem in a gold frame, with smaller links hanging below it. It faces -z. */
export function pendant(): THREE.Group {
  const group = new THREE.Group();
  const gold = metal();
  const bar = (from: Point, to: Point, thick: number, z = 0) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) + thick * 0.8;
    const piece = mesh(new THREE.CylinderGeometry(thick * 0.72, thick * 0.72, length, 4, 1).rotateY(Math.PI / 4), gold);
    piece.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z);
    piece.rotation.z = Math.atan2(to[1] - from[1], to[0] - from[0]) - Math.PI / 2;
    group.add(piece);
  };
  const diamond = (w: number, h: number, thick: number, y: number) => {
    const corners: Point[] = [[0, y + h], [w, y], [0, y - h], [-w, y]];
    corners.forEach((corner, i) => bar(corner, corners[(i + 1) % 4]!, thick));
  };
  const gem = mesh(new THREE.OctahedronGeometry(1, 0).scale(0.031, 0.044, 0.013), surface(HERO.gem, { flat: true, roughness: 0.1, glow: 0.7 }));
  const glow = glowSprite(HERO.gem, 0.15, 0.35);
  glow.position.z = -0.03;
  group.add(gem, glow);
  diamond(0.036, 0.051, 0.006, 0);
  diamond(0.013, 0.02, 0.0045, -0.083);
  for (const s of [-1, 1]) {
    bar([s * 0.02, -0.036], [s * 0.032, -0.046], 0.0045);
    bar([s * 0.032, -0.046], [s * 0.017, -0.071], 0.0045);
  }
  bar([0, 0.051], [0, 0.066], 0.005);
  return group;
}

/** A value between points in a list, in order of the first number. */
function between(list: readonly Point[], x: number): number {
  const i = Math.max(1, list.findIndex(([to]) => to >= x)), [a, from] = list[i - 1]!, [b, to] = list[i]!;
  return lerp(from, to, smoothstep(x, a, b));
}

/** How far the surface of her body is from the line up her middle, towards `out`, seen at an angle around her. */
function reachOf(body: Body, angle: number, height: number, out: THREE.Vector3): number {
  return body.onTorso(angle, height, 0, new THREE.Vector3()).setY(0).dot(out);
}

// ---- Skirt ----

/** The skirt hangs from here all the way round, longer behind than in front, and opens out towards the hem. */
const WAIST = 1.04, SKIRT = { columns: 24, rows: 8 };
/** Its length and how much it opens out, by the angle from the front. */
const LENGTH: readonly Point[] = [[0, 0.38], [0.5, 0.4], [0.9, 0.46], [1.3, 0.58], [1.7, 0.7], [2.2, 0.74], [2.7, 0.84], [Math.PI, 0.84]];
const FLARE: readonly Point[] = [[0, 0.13], [0.72, 0.19], [1.12, 0.25], [1.6, 0.27], [1.9, 0.32], [2.4, 0.34], [Math.PI, 0.36]];
/** Below this height it no longer follows her body. */
const WIDEST = 0.93;

const fromFront = (angle: number) => Math.abs(THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI);
const skirtLength = (angle: number) => between(LENGTH, fromFront(angle));

function skirtCut(body: Body): Cut {
  const angleOf = (column: number) => ((column / SKIRT.columns) * 2 - 1) * Math.PI;
  const outwards = (column: number, out: THREE.Vector3) => out.set(Math.sin(angleOf(column)), 0, -Math.cos(angleOf(column)));
  return {
    ...SKIRT,
    closed: true,
    air: 0.7,
    surface(column, row, out) {
      const angle = angleOf(column), y = WAIST - (skirtLength(angle) * row) / (SKIRT.rows - 1);
      body.onTorso(angle, Math.max(y, WIDEST), 0.004 + between(FLARE, fromFront(angle)) * Math.max(0, 1 - y) ** 1.15, out).setY(y);
    },
    outwards,
    body: (column, height) => (height < 0.87 ? 0 : 0.004 + reachOf(body, angleOf(column), height, outwards(column, new THREE.Vector3()))),
  };
}

interface Panel {
  /** Middle of the panel and half its width, as angles. */
  angle: number;
  half: number;
  top: number;
  /** Length at its longest point, and where across the panel that point is, from -1 to 1. */
  length: number;
  point: number;
  /** How much shorter the hem gets away from the point. */
  rise: number;
  /** Which layer it is in. No two panels in one layer overlap. */
  layer: number;
  /** Narrows the panel towards the hem. */
  narrow?: number;
}

/** Where the panels start: lower in front, under the point of the bodice. */
const waistline = (angle: number) => 1.03 + 0.04 * smoothstep(fromFront(angle), 0.15, 1.4);

/** A panel of the skirt. Layers lie closer together at the waist than at the hem. */
const panel = ({ angle, half, top, length, point, rise, layer, narrow = 0 }: Panel): Piece => ({
  around: 12,
  along: 20,
  place(u, v) {
    const across = u * 2 - 1, long = length * (1 - rise * (Math.abs(across - point) / (1 + Math.abs(point))) ** 1.15);
    const a = angle + across * half * (1 - narrow * v), y = lerp(waistline(a), top - long, v);
    return [(a / Math.PI + 1) * 0.5 * SKIRT.columns, ((WAIST - y) / skirtLength(a)) * (SKIRT.rows - 1), 0.002 + layer * (0.0026 + 0.013 * Math.max(0, 1.06 - y))];
  },
});

// ---- Cape ----

/** The cape hangs from under the drape, across her back. It is cut into two tails, but moves as one. */
const CAPE = { columns: 11, rows: 9 }, CAPE_LENGTH = 1.13;
/** How far round it reaches to either side, from the middle of her back. */
const CAPE_HALF = 1.35;
/** Rows of it that the drape lies on. */
const COVERED = 4;
const capeTop = (body: Body) => body.rest.get('upperarm_r')!.start.y - 0.045;
const capeColumn = (angle: number) => (angle / CAPE_HALF + 1) * 0.5 * (CAPE.columns - 1);

function capeCut(body: Body): Cut {
  const top = capeTop(body), angleOf = (column: number) => ((column / (CAPE.columns - 1)) * 2 - 1) * CAPE_HALF;
  // Mostly straight back, so that it hangs behind her arms and not around them.
  const outwards = (column: number, out: THREE.Vector3) => out.set(-0.35 * Math.sin(angleOf(column)), 0, 1).normalize();
  return {
    ...CAPE,
    closed: false,
    air: 0.95,
    surface(column, row, out) {
      const angle = angleOf(column), v = row / (CAPE.rows - 1), wide = 0.165 + 0.3 * Math.max(0, v) ** 1.1;
      out.set(-Math.sin(angle) * wide, top - CAPE_LENGTH * v, Math.cos(angle) * (0.09 + (wide - 0.165) * 1.1 + 0.03 * Math.max(0, v)));
    },
    outwards,
    body: (column, height) => (height < 0.9 ? 0 : 0.012 + reachOf(body, Math.PI + angleOf(column), height, outwards(column, new THREE.Vector3()))),
  };
}

/** One of the two long tails, which curves outwards to a point. */
const tail = (side: number): Piece => ({
  around: 12,
  along: 20,
  place(u, v) {
    const taper = v < 0.55 ? 1 : 1 - ((v - 0.55) / 0.45) ** 1.6, spread = 0.6 + v * 0.1;
    const angle = side * (0.08 - spread - 0.35 * v ** 2) + (u - 0.5) * 2 * spread * taper * (1 - 0.15 * v);
    // Where they meet at the top, one lies on the other.
    return [capeColumn(angle), v * (CAPE.rows - 1), Math.sin(u * Math.PI * 3) * 0.018 * v + (side > 0 ? 0.004 : 0)];
  },
});

/**
 * The top of the cape. It starts beside the neckline, falls off both shoulders and wraps the upper arms, and closes across the
 * back on top of the tails. The parts lying on the arms move with them, and the part at the back moves with the cape.
 */
class Drape {
  readonly mesh: THREE.Mesh;
  private shoulder: THREE.Vector3;

  constructor(body: Body, private cape: Sheet, color: number) {
    this.shoulder = body.rest.get('upperarm_r')!.start;
    const level = this.shoulder.y, chest = cape.spare, point = new THREE.Vector3(), behind = new THREE.Vector3();
    const pattern = new Pattern();
    pattern.grid(112, 22, (u, v) => {
      // Measured from the front. The front edges run outwards as they fall, so the bodice stays in view.
      const open = lerp(0.62, 1.2, v ** 0.8);
      const angle = Math.PI + (u * 2 - 1) * (Math.PI - open);
      const from = Math.min(angle, Math.PI * 2 - angle);
      const top = level + 0.05 - 0.088 * smoothstep(from, 0.55, 1.35) + 0.03 * smoothstep(from, 1.9, Math.PI);
      const fall = 0.09 + 0.1 * smoothstep(from, 0.6, 1.5) + 0.09 * smoothstep(from, 1.7, 2.7) + 0.012 * Math.sin(from * 9);
      const y = top - fall * v;
      body.onTorso(angle, Math.min(y, level + 0.055), 0.015, point);
      // Wide enough at the sides to go around the arms.
      const armed = smoothstep(level + 0.045 - y, 0, 0.09);
      const oval = Math.hypot(Math.sin(angle) / (0.212 + 0.02 * v), Math.cos(angle) / (Math.cos(angle) > 0 ? 0.142 : 0.125));
      const reach = lerp(Math.hypot(point.x, point.z), Math.max(1 / oval, Math.hypot(point.x, point.z)), armed);
      // A rolled upper edge, and folds that fan out from the neckline.
      const roll = 0.007 * Math.exp(-(((v - 0.08) / 0.1) ** 2));
      const folds = (Math.sin(from * 9 - v * 5) * 0.0055 + Math.sin(from * 17 + v * 3) * 0.0025) * (0.35 + v);
      point.set(Math.sin(angle) * (reach + roll + folds), y, -Math.cos(angle) * (reach + roll + folds));
      // At the back it lies on the tails instead.
      const back = smoothstep(from, 1.75, 2.35) * smoothstep(v, 0.05, 0.3), column = capeColumn(angle - Math.PI), row = ((level - 0.045 - y) / CAPE_LENGTH) * (CAPE.rows - 1);
      point.lerp(cape.lie(column, Math.max(0, row), 0.02 + folds, behind).setY(y), back);
      const arm = smoothstep(Math.abs(point.x), 0.11, 0.18) * smoothstep(level + 0.018 - y, 0.02, 0.1) * 0.9 * (1 - back);
      // Only the cloth near the shoulder turns with the arm. The rest hangs from it.
      const holds: Hold[] = [[chest, 1 - arm - back], [chest + (point.x > 0 ? 3 : 1) + (y < level - HANGS ? 1 : 0), arm]];
      for (const [bone, share] of cape.holdFirmly(column, row)) holds.push([bone, share * back]);
      return { point, holds };
    });
    this.mesh = pattern.mesh(surface(0xffffff, { map: clothTexture(color, color, 0), doubleSided: true, roughness: 0.62, rim: 0.8 }), cape.threads);
  }

  /** Moves the cloth with the arms, given how far each has turned from hanging straight down, left then right. */
  follow(turns: THREE.Quaternion[]): void {
    const { shoulder, cape } = this;
    turns.forEach((turn, i) => {
      TURN.makeRotationFromQuaternion(turn);
      PIVOT.set(shoulder.x * (i ? 1 : -1), shoulder.y, shoulder.z);
      TURN.setPosition(MOVED.copy(PIVOT).applyQuaternion(turn).negate().add(PIVOT));
      cape.threads.set(cape.spare + 1 + i * 2, TURN);
      // Below the edge that the arm carries, it hangs more and turns less.
      MOVED.copy(PIVOT.setY(PIVOT.y - HANGS)).applyMatrix4(TURN);
      TURN.makeRotationFromQuaternion(HALF.identity().slerp(turn, 0.6));
      TURN.setPosition(MOVED.sub(PIVOT.applyMatrix4(TURN)));
      cape.threads.set(cape.spare + 2 + i * 2, TURN);
    });
  }
}

/** How far below the shoulder the drape stops turning with the arm. */
const HANGS = 0.1;
const TURN = new THREE.Matrix4(), HALF = new THREE.Quaternion(), PIVOT = new THREE.Vector3(), MOVED = new THREE.Vector3();

export interface Outfit {
  /** What the skirt hangs from. */
  hips: THREE.Group;
  drape: Drape;
  skirt: Sheet;
  cape: Sheet;
}

export function dress(body: Body, dyes: Dyes): Outfit {
  const bodice = surface(0xffffff, { map: bodiceTexture(body, dyes), roughness: 0.5, rim: 0.6 });
  shaded(body.wear(body.geometry('bodice'), bodice));
  body.wear(body.geometry('piping'), surface(dyes.blue, { roughness: 0.4 }));

  const chest = body.anchor('spine_03');
  const jewel = pendant();
  const below = body.onTorso(0, 1.29, 0, new THREE.Vector3()), above = body.onTorso(0, 1.4, 0, new THREE.Vector3());
  jewel.rotation.x = Math.atan2(above.z - below.z, above.y - below.y);
  body.onTorso(0, 1.345, 0.008, jewel.position);
  chest.add(jewel);

  // Shoes: closed toes and heel cups with straps across, on a slim heel.
  const leather = surface(dyes.blue, { roughness: 0.28, doubleSided: true });
  shaded(body.wear(body.geometry('shoes'), leather));
  shaded(body.wear(body.geometry('straps'), leather));
  body.size.heels.forEach(([x, y, z], i) => {
    const heel = grid(16, 10, (u, v, out) => {
      const a = u * Math.PI * 2;
      const r = lerp(0.0062, 0.021, (1 - v) ** 2.6);
      out.set(x + Math.cos(a) * r, lerp(y + 0.006, 0, v), z - 0.004 + Math.sin(a) * r * 1.1 + 0.012 * (1 - v) ** 2 - 0.004);
    });
    body.anchor(i ? 'foot_r' : 'foot_l').add(mesh(heel, leather));
  });

  // ---- Skirt ----
  const cloth = (base: number, tip: number, trim: number) => surface(0xffffff, { map: clothTexture(base, tip, trim), doubleSided: true, roughness: 0.6, rim: 0.7 });
  const hips = body.anchor('pelvis'), skirt = new Sheet(skirtCut(body));
  const sides = (make: (s: number) => Panel) => [-1, 1].map((s) => panel(make(s)));
  const sewn: [THREE.Material, Piece[]][] = [
    [cloth(HERO.white, HERO.white, 9), [
      // In front: a white point under a blue one, short enough to leave her legs free.
      panel({ angle: 0.08, half: 0.6, top: 1.03, length: 0.36, point: 0.25, rise: 0.5, layer: 2, narrow: 0.35 }),
      ...sides((s) => ({ angle: s * 1.12, half: 0.4, top: 1.075, length: 0.55, point: s * 0.8, rise: 0.42, layer: 2 })),
      ...sides((s) => ({ angle: s * 2.25, half: 0.36, top: 1.08, length: 0.68, point: s * 0.3, rise: 0.35, layer: 2 })),
    ]],
    [cloth(dyes.blue, dyes.blue, 9), [
      panel({ angle: 0, half: 0.4, top: 1.05, length: 0.29, point: 0, rise: 0.45, layer: 3, narrow: 0.3 }),
      ...sides((s) => ({ angle: s * 0.72, half: 0.42, top: 1.03, length: 0.4, point: s * 0.7, rise: 0.4, layer: 1 })),
      ...sides((s) => ({ angle: s * 1.75, half: 0.45, top: 1.06, length: 0.72, point: s * 0.6, rise: 0.3, layer: 1 })),
    ]],
    [cloth(dyes.blue, dyes.blue, 16), sides((s) => ({ angle: s * 1.6, half: 0.5, top: 1.1, length: 0.44, point: s * 0.9, rise: 0.55, layer: 3 }))],
    [cloth(dyes.blue, dyes.violet, 9), sides((s) => ({ angle: s * 2.72, half: 0.5, top: 1.08, length: 0.88, point: -s * 0.3, rise: 0.25, layer: s > 0 ? 1 : 0 }))],
  ];
  for (const [material, pieces] of sewn) hips.add(skirt.sew(pieces, material));

  // ---- Cape ----
  const cape = new Sheet(capeCut(body), COVERED, 5), drape = new Drape(body, cape, dyes.violet);
  chest.add(drape.mesh, cape.sew([-1, 1].map(tail), cloth(dyes.violet, dyes.bright, 0)));
  return { hips, drape, skirt, cape };
}

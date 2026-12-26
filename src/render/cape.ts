import * as THREE from 'three';
import type { Body } from './body';
import { type Cut, type Hold, Pattern, type Piece, Sheet } from './fabric';
import { Needlework, type Point } from './needlework';
import { type Dyes, keep, surface } from './palette';
import { scatter } from './scatter';

// Kestrel's cape: heavy violet silk, gathered under a drape that lies off both shoulders, and cut into two long tails.
// It is plain, with a rolled hem. What makes it rich are its pleats, the brushed light along them and its fine weave.

const { smoothstep, lerp } = THREE.MathUtils;

/** How far the surface of her body is from the line up her middle, towards `out`, seen at an angle around her. */
function reachOf(body: Body, angle: number, height: number, out: THREE.Vector3): number {
  return body.onTorso(angle, height, 0, new THREE.Vector3()).setY(0).dot(out);
}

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
    lift: 0.7,
    surface(column, row, out) {
      const angle = angleOf(column), v = row / (CAPE.rows - 1), wide = 0.165 + 0.3 * Math.max(0, v) ** 1.1;
      out.set(-Math.sin(angle) * wide, top - CAPE_LENGTH * v, Math.cos(angle) * (0.09 + (wide - 0.165) * 1.1 + 0.03 * Math.max(0, v)));
    },
    outwards,
    body: (column, height) => (height < 0.9 ? 0 : 0.012 + reachOf(body, Math.PI + angleOf(column), height, outwards(column, new THREE.Vector3()))),
  };
}

/** How many pleats each tail is gathered into. */
const PLEATS = 7;
/** Makes some pleats broad and others narrow. `evenly` turns a place among them back into a place on the tail. */
const uneven = (u: number) => u + 0.045 * Math.sin(u * 13);
function evenly(pleats: number): number {
  let u = pleats;
  for (let i = 0; i < 12; i++) u = pleats - 0.045 * Math.sin(u * 13);
  return u;
}
/** The pleats at a place on a tail, from -1 in the creases to 1 on the ridges. They sway a little on the way down. */
const pleat = (u: number, v: number) => Math.cos((uneven(u) * PLEATS + 0.22 * Math.sin(v * 5 + u * 4)) * Math.PI * 2);

/** One of the two long tails, which curves outwards to a point. */
const tail = (side: number): Piece => ({
  around: 35,
  along: 24,
  place(across, v) {
    // Turned round, so that its right side faces out.
    const u = 1 - across, taper = v < 0.55 ? 1 : 1 - ((v - 0.55) / 0.45) ** 1.6, spread = (0.6 + v * 0.1) * lerp(0.62, 1, smoothstep(v, 0.1, 0.34));
    const angle = side * (0.08 - spread - 0.35 * v ** 2) + (u - 0.5) * 2 * spread * taper * (1 - 0.15 * v);
    // It is drawn together under the drape. The pleats are tight there, and open into a few wide folds. Where the tails meet at the top, one lies on the other.
    const folds = pleat(outer(u, side), v) * 0.0048 * (1 - 0.7 * smoothstep(v, 0.15, 0.75)) * smoothstep(1 - v, 0, 0.25) + Math.sin(u * Math.PI * 3) * 0.018 * v;
    return [capeColumn(angle), v * (CAPE.rows - 1), folds + (side > 0 ? 0.004 : 0)];
  },
  picture: (across, v) => [outer(1 - across, side) * TAIL, 1 - v],
});
/** The way across a tail, from the edge at her side to the one in the middle. The two tails mirror each other. */
const outer = (u: number, side: number) => (side > 0 ? u : 1 - u);

// ---- Its cloth ----

/** The picture's size, and how much of its width the tails have. The drape has the rest, lying on its side. */
const SIZE = 1024, TAIL = 0.5;

/** Every cape has the same folds, and its picture is painted once for each colour. */
const pictures = new Map<number, THREE.Texture>();
let folds: THREE.Texture | undefined;

function silk(dyes: Dyes): THREE.MeshStandardMaterial {
  let map = pictures.get(dyes.violet);
  if (!map) {
    const art = paint(dyes);
    pictures.set(dyes.violet, (map = keep(art.picture())));
    folds ??= keep(art.facing(3.2));
  }
  const cloth = surface(0xffffff, { map, facing: folds, doubleSided: true, outward: true, roughness: 0.56, rim: 0.32, inside: 0.6, glow: 0.24, weave: { repeat: [70, 70], strength: 0.2 } });
  // The night is so blue that violet turns black in it without a little light of its own.
  cloth.emissiveMap = map;
  return cloth;
}

function paint(dyes: Dyes): Needlework {
  const art = new Needlework(SIZE, SIZE), { colour: c, height: h } = art, random = scatter(31), wide = SIZE * TAIL;
  const tone = (color: number, light: number, alpha = 1) => {
    const made = new THREE.Color(color).multiplyScalar(light);
    return `rgb(${[made.r, made.g, made.b].map((x) => Math.round(255 * Math.min(1, new THREE.Color(x, x, x).convertLinearToSRGB().r))).join(' ')} / ${alpha})`;
  };
  const { violet, bright } = dyes, crease = tone(new THREE.Color(violet).lerp(new THREE.Color(dyes.navy), 0.3).getHex(), 0.5), light = tone(bright, 1.05);
  /** A soft brush stroke, in the colour and in the height: several on top of each other, each narrower than the last. */
  const brush = (path: Path2D, color: string, alpha: number, width: number, level?: number, deep = 0) => {
    c.strokeStyle = color, h.strokeStyle = `rgb(${level} ${level} ${level})`;
    for (const share of [1, 0.72, 0.46, 0.24]) {
      c.globalAlpha = alpha / 4, c.lineWidth = width * share, c.stroke(path);
      if (level !== undefined) h.globalAlpha = deep / 4, h.lineWidth = width * share, h.stroke(path);
    }
    c.globalAlpha = h.globalAlpha = 1;
  };
  /** Clips both pictures to a part of the cape while it is painted. */
  const within = (x: number, width: number, draw: () => void) => {
    for (const each of [c, h]) each.save(), each.beginPath(), each.rect(x, 0, width, SIZE), each.clip(), (each.lineCap = 'round');
    draw();
    for (const each of [c, h]) each.restore();
  };
  const line = (points: Point[]) => {
    const path = new Path2D();
    for (const point of points) path.lineTo(...point);
    return path;
  };
  /** A seam sewn along a hem, and the hem's rolled edge. */
  const hem = (edge: Path2D, seam: Path2D) => {
    art.seam(seam, 0.5, 1.6);
    art.piping(edge, tone(violet, 1), 9);
  };

  // The tails: deep violet under the drape, and lighter towards their tips.
  within(0, wide, () => {
    const fade = c.createLinearGradient(0, 0, 0, SIZE);
    for (const [at, color, light] of [[0, violet, 0.36], [0.2, violet, 0.5], [0.42, violet, 0.64], [0.72, violet, 0.8], [1, bright, 0.8]] as const) fade.addColorStop(at, tone(color, light));
    c.fillStyle = fade;
    c.fillRect(0, 0, wide, SIZE);
    /** A line down the cape that goes along with the pleats. */
    const down = (u: number, from: number, to: number) => line(Array.from({ length: 13 }, (_, i) => {
      const v = lerp(from, to, i / 12);
      return [(u - (0.22 / PLEATS) * Math.sin(v * 5 + u * 4)) * wide, v * SIZE];
    }));
    for (let k = 0; k <= PLEATS; k++) {
      const dark = 0.36 + random() * 0.3, long = 0.5 + random() * 0.42;
      // Each crease is deep where it is gathered, and runs out further down.
      for (const share of [1, 0.7, 0.4]) brush(down(evenly((k - 0.5) / PLEATS), 0, long * share), crease, dark * 0.4, 34 - 8 * share, 98, 0.36);
      for (const share of [1, 0.6]) brush(down(evenly((k + (random() - 0.5) * 0.2) / PLEATS), 0.1, long * share + 0.1), light, 0.09, 34, 160, 0.3);
    }
    // Fine creases between them, and light brushed along the threads.
    for (let i = 0; i < 26; i++) {
      const from = random() * 0.5;
      brush(down(random(), from, from + 0.2 + random() * 0.4), crease, 0.16, 5 + random() * 9, 112, 0.5);
    }
    for (let i = 0; i < 300; i++) {
      const from = random() * 0.95 - 0.1, kind = random();
      brush(down(random(), from, from + 0.08 + random() * 0.34), kind < 0.5 ? crease : light, (kind < 0.5 ? 0.13 : 0.07) + 0.08 * smoothstep(from, 0.4, 0.9), 1.2 + random() * 3.4, kind < 0.5 ? 122 : 134, 0.7);
    }
    for (const side of [0, 1]) {
      const at = (off: number) => Math.abs(side * wide - off);
      hem(line([[at(4), 0], [at(4), SIZE]]), line([[at(19), 0], [at(19), SIZE]]));
    }
  });

  // The drape: across is from its rolled top edge down to its hem, and down is all the way round her, with her back in the middle.
  within(wide, SIZE - wide, () => {
    const high = SIZE - wide, fade = c.createLinearGradient(wide, 0, SIZE, 0);
    for (const [at, light] of [[0, 0.6], [0.12, 0.74], [0.35, 0.56], [0.8, 0.66], [1, 0.76]] as const) fade.addColorStop(at, tone(violet, light));
    c.fillStyle = fade;
    c.fillRect(wide, 0, high, SIZE);
    /** A fold that starts at one of the front edges, or at the top, and falls more steeply the further back it gets. */
    const fold = (half: number, start: number, drop: number, long: number) => {
      const points: Point[] = [];
      let v = drop;
      for (let i = 0; i <= 16; i++) {
        const t = start + (long * i) / 16;
        points.push([wide + v * high, (half ? 1 - t / 2 : t / 2) * SIZE]);
        v += (0.3 + 4.5 * smoothstep(t, 0.25, 0.8)) * (long / 16);
      }
      return line(points);
    };
    for (const half of [0, 1]) within(wide, high, () => {
      // The folds from both sides end at the middle of her back.
      const middle = new Path2D();
      middle.rect(wide, (half * SIZE) / 2, high, SIZE / 2);
      c.clip(middle), h.clip(middle);
      const spread = (deep: number, count: number, draw: (path: Path2D, k: number) => void) => {
        for (let k = 0; k < count; k++) {
          const at = (k + random() * 0.6) / count, front = at < 0.4;
          draw(front ? fold(half, 0, at * 2.2 + 0.04, deep * (0.6 + random() * 0.5)) : fold(half, (at - 0.4) * 1.6, 0.02, deep * (0.35 + random() * 0.4)), k);
        }
      };
      spread(0.75, 13, (path) => { for (const wider of [1, 0.5]) brush(path, crease, 0.3, 30 * wider, 96, 0.36); });
      spread(0.7, 13, (path) => brush(path, light, 0.07, 30, 158, 0.3));
      spread(0.6, 150, (path, k) => brush(path, k % 2 ? crease : light, k % 2 ? 0.14 : 0.07, 1.2 + random() * 3, k % 2 ? 120 : 135, 0.7));
    });
    hem(line([[SIZE - 5, 0], [SIZE - 5, SIZE]]), line([[SIZE - 26, 0], [SIZE - 26, SIZE]]));
    for (const y of [4, SIZE - 4]) art.piping(line([[wide, y], [SIZE, y]]), tone(violet, 1), 7);
  });
  return art;
}

// ---- The drape ----

/**
 * The top of the cape. It starts beside the neckline, falls off both shoulders and wraps the upper arms, and closes across the
 * back on top of the tails. The parts lying on the arms move with them, and the part at the back moves with the cape.
 */
export class Drape {
  readonly mesh: THREE.Mesh;
  private shoulder: THREE.Vector3;

  constructor(body: Body, private cape: Sheet, cloth: THREE.Material) {
    this.shoulder = body.rest.get('upperarm_r')!.start;
    const level = this.shoulder.y, chest = cape.spare, point = new THREE.Vector3(), behind = new THREE.Vector3();
    const pattern = new Pattern();
    pattern.grid(112, 22, (across, v) => {
      // Turned round, so that its right side faces out.
      const u = 1 - across;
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
      return { point, holds, at: [lerp(TAIL, 1, v), 1 - u] };
    });
    this.mesh = pattern.mesh(cloth, cape.threads);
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

/** Makes her cape and drape. They hang from `chest`, which moves with her upper spine. */
export function makeCape(body: Body, dyes: Dyes, chest: THREE.Group): { cape: Sheet; drape: Drape } {
  const cloth = silk(dyes), cape = new Sheet(capeCut(body), COVERED, 5), drape = new Drape(body, cape, cloth);
  chest.add(drape.mesh, cape.sew([-1, 1].map(tail), cloth));
  return { cape, drape };
}

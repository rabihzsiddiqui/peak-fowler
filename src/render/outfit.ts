import * as THREE from 'three';
import type { Body } from './body';
import { css, glowSprite, HERO, painted, shaded, surface, type Dyes } from './palette';
import { Cloth, grid, reshade } from './shape';

// Her clothes, fitted around the body: the bodice's picture, the gem, the skirt, the cape and the shoes' heels.
// Heights are in metres from the ground, and angles run from the front (0) towards her right.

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

interface Panel {
  material: THREE.Material;
  /** Middle of the panel and half its width, as angles. */
  angle: number;
  half: number;
  top: number;
  /** Length at its longest point, and where across the panel that point is, from -1 to 1. */
  length: number;
  point: number;
  /** How much shorter the hem gets away from the point. */
  rise: number;
  flare: number;
  lift: number;
  /** Narrows the panel towards the hem. */
  narrow?: number;
}

/**
 * The top of the cape. It starts beside the neckline, falls off both shoulders, wraps the upper arms and
 * closes across the back. The parts lying on the arms move with them.
 */
export class Drape {
  readonly mesh: THREE.Mesh;
  private rest: Float32Array;
  /** How far each point follows the arm on its side. */
  private grip: number[] = [];
  private shoulder: THREE.Vector3;

  constructor(body: Body, color: number) {
    this.shoulder = body.rest.get('upperarm_r')!.start;
    const level = this.shoulder.y;
    const geometry = grid(112, 22, (u, v, out) => {
      // Measured from the front. The front edges run outwards as they fall, so the bodice stays in view.
      const open = lerp(0.62, 1.2, v ** 0.8);
      const angle = Math.PI + (u * 2 - 1) * (Math.PI - open);
      const from = Math.min(angle, Math.PI * 2 - angle);
      const top = level + 0.05 - 0.088 * smoothstep(from, 0.55, 1.35) + 0.03 * smoothstep(from, 1.9, Math.PI);
      const fall = 0.09 + 0.1 * smoothstep(from, 0.6, 1.5) + 0.2 * smoothstep(from, 1.7, 2.7) + 0.012 * Math.sin(from * 9);
      const y = top - fall * v;
      body.onTorso(angle, Math.min(y, level + 0.055), 0.012, out);
      // Wide enough at the sides to go around the arms.
      const armed = smoothstep(level + 0.045 - y, 0, 0.09);
      const oval = Math.hypot(Math.sin(angle) / (0.212 + 0.02 * v), Math.cos(angle) / (Math.cos(angle) > 0 ? 0.142 : 0.125));
      const reach = lerp(Math.hypot(out.x, out.z), Math.max(1 / oval, Math.hypot(out.x, out.z)), armed);
      // A rolled upper edge, and folds that fan out from the neckline.
      const roll = 0.007 * Math.exp(-(((v - 0.08) / 0.1) ** 2));
      const folds = (Math.sin(from * 9 - v * 5) * 0.0055 + Math.sin(from * 17 + v * 3) * 0.0025) * (0.35 + v);
      const far = reach + roll + folds;
      out.set(Math.sin(angle) * far, y, -Math.cos(angle) * far);
      this.grip.push(smoothstep(Math.abs(out.x), 0.11, 0.18) * smoothstep(level + 0.018 - y, 0.02, 0.1) * 0.9);
    });
    this.rest = Float32Array.from(geometry.getAttribute('position').array);
    this.mesh = mesh(geometry, surface(0xffffff, { map: clothTexture(color, color, 0), doubleSided: true, roughness: 0.62, rim: 0.8 }));
    this.mesh.frustumCulled = false;
  }

  /** Moves the cloth with the arms, given how far each has turned from hanging straight down, left then right. */
  follow(turns: THREE.Quaternion[]): void {
    const position = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const still = new THREE.Vector3(), moved = new THREE.Vector3(), shoulder = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      still.fromArray(this.rest, i * 3);
      const right = still.x > 0;
      shoulder.copy(this.shoulder);
      if (!right) shoulder.x *= -1;
      moved.copy(still).sub(shoulder);
      // Only the cloth near the shoulder turns with the arm. The rest hangs from it.
      const hanging = Math.min(0, moved.y + 0.1);
      moved.y -= hanging;
      moved.applyQuaternion(turns[right ? 1 : 0]!).add(shoulder);
      moved.y += hanging;
      still.lerp(moved, this.grip[i]!);
      position.setXYZ(i, still.x, still.y, still.z);
    }
    position.needsUpdate = true;
    reshade(this.mesh.geometry);
  }
}

export interface Outfit {
  drape: Drape;
  skirt: Cloth[];
  cape: Cloth[];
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
  const hips = body.anchor('pelvis');
  const cloth = (base: number, tip: number, trim: number) => surface(0xffffff, { map: clothTexture(base, tip, trim), doubleSided: true, roughness: 0.6, rim: 0.7 });
  const blue = cloth(dyes.blue, dyes.blue, 9), white = cloth(HERO.white, HERO.white, 9), broad = cloth(dyes.blue, dyes.blue, 16), train = cloth(dyes.blue, dyes.violet, 9);
  const skirt: Cloth[] = [];
  const WIDEST = 0.93;
  const panel = ({ material, angle, half, top, length, point, rise, flare, lift, narrow = 0 }: Panel) => {
    const piece = new Cloth(material, (u, v, out) => {
      const across = u * 2 - 1;
      const long = length * (1 - rise * (Math.abs(across - point) / (1 + Math.abs(point))) ** 1.15);
      const y = top - long * v;
      const a = angle + across * half * (1 - narrow * v);
      const reach = body.girth(a, Math.max(y, WIDEST)) + lift + flare * Math.max(0, top - 0.06 - y) ** 1.15;
      body.onTorso(a, Math.max(y, WIDEST), 0, out);
      const middle = out.z + Math.cos(a) * body.girth(a, Math.max(y, WIDEST));
      out.set(Math.sin(a) * reach, y, middle - Math.cos(a) * reach);
    }, length, angle, lift);
    skirt.push(piece);
    hips.add(piece.mesh);
  };
  // In front: a white point under a blue one, short enough to leave her legs free.
  panel({ material: white, angle: 0.08, half: 0.6, top: 1.03, length: 0.36, point: 0.25, rise: 0.5, flare: 0.1, lift: 0.013, narrow: 0.35 });
  panel({ material: blue, angle: 0, half: 0.4, top: 1.05, length: 0.29, point: 0, rise: 0.45, flare: 0.1, lift: 0.019, narrow: 0.3 });
  for (const s of [-1, 1]) {
    panel({ material: blue, angle: s * 0.72, half: 0.42, top: 1.03, length: 0.4, point: s * 0.7, rise: 0.4, flare: 0.17, lift: 0.011 });
    panel({ material: white, angle: s * 1.12, half: 0.4, top: 1.075, length: 0.55, point: s * 0.8, rise: 0.42, flare: 0.24, lift: 0.017 });
    panel({ material: broad, angle: s * 1.6, half: 0.5, top: 1.1, length: 0.44, point: s * 0.9, rise: 0.55, flare: 0.25, lift: 0.023 });
    panel({ material: blue, angle: s * 1.75, half: 0.45, top: 1.06, length: 0.72, point: s * 0.6, rise: 0.3, flare: 0.33, lift: 0.011 });
    panel({ material: white, angle: s * 2.25, half: 0.36, top: 1.08, length: 0.68, point: s * 0.3, rise: 0.35, flare: 0.33, lift: 0.017 });
    panel({ material: train, angle: s * 2.72, half: 0.5, top: 1.08, length: 0.88, point: -s * 0.3, rise: 0.25, flare: 0.36, lift: 0.013 });
  }

  // ---- Cape ----
  const drape = new Drape(body, dyes.violet);
  chest.add(drape.mesh);
  const violet = cloth(dyes.violet, dyes.bright, 0);
  const level = body.rest.get('upperarm_r')!.start.y;
  const cape = [-1, 1].map((s) => {
    // Two long tails from under the drape, parting down the back and curving to a point.
    const tail = new Cloth(violet, (u, v, out) => {
      const taper = v < 0.55 ? 1 : 1 - ((v - 0.55) / 0.45) ** 1.6;
      const spread = 0.6 + v * 0.1;
      const a = s * (Math.PI + 0.08 - spread) + (u - 0.5) * 2 * spread * taper * (1 - 0.15 * v) - s * 0.35 * v ** 2;
      const r = 0.165 + 0.3 * v ** 1.1 + Math.sin(u * Math.PI * 3) * 0.018 * v;
      out.set(Math.sin(a) * r, level - 0.045 - 1.13 * v, -Math.cos(a) * (0.09 + (r - 0.165) * 1.1 + 0.03 * v));
    }, 1.25, s * 1.3 + 2);
    // Each tail can open into a wing, with its front edge along her arm and a hem like flight feathers.
    tail.addWing((u, v, out) => {
      const span = s > 0 ? 1 - u : u;
      const feathers = 1 - 0.2 * Math.abs(Math.sin(span * Math.PI * 4.5)) * v;
      const chord = (0.82 - 0.42 * span ** 1.6) * feathers;
      out.set(s * (0.06 + span * 0.98), level + 0.015 + 0.07 * Math.sin(span * Math.PI) - chord * v - 0.1 * span * v, 0.035 + 0.06 * Math.sin(v * Math.PI));
    });
    chest.add(tail.mesh);
    return tail;
  });
  return { drape, skirt, cape };
}

import * as THREE from 'three';
import type { SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import { openHand, type Figure, type Motion } from './figure';
import { glowSprite, HERO, shaded, SPELL_COLOURS, surface } from './palette';
import { body, Cloth, grid, limb, spline, strand } from './shape';

// The main character and her bird form. Proportions are in metres, colours are in palette.ts.

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

function painted(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function polygon(c: CanvasRenderingContext2D, points: number[][], fill?: string, stroke?: string, line = 0): void {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x!, y!) : c.moveTo(x!, y!)));
  if (fill) {
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = line;
    c.stroke();
  }
}

/** The bodice, unrolled: x is the way around with the front at 512, y runs from the collar down to the hips. */
function bodiceTexture(): THREE.Texture {
  return painted(1024, 512, (c) => {
    c.fillStyle = css(HERO.navy);
    c.fillRect(0, 0, 1024, 512);
    for (const side of [-1, 1]) {
      const x = (v: number) => 512 + side * v;
      // Blue side panels, then white bands that meet in a point at the waist.
      polygon(c, [[x(150), 0], [x(300), 0], [x(330), 512], [x(120), 512]], css(HERO.blue));
      polygon(c, [[x(34), 0], [x(170), 0], [x(225), 190], [x(135), 340], [x(10), 512], [x(0), 512], [x(0), 450], [x(104), 200]], css(HERO.white));
      polygon(c, [[x(170), 0], [x(225), 190], [x(135), 340], [x(10), 512]], undefined, css(HERO.gold), 7);
      polygon(c, [[x(330), 512], [x(250), 380], [x(170), 440], [x(130), 512]], css(HERO.white));
      polygon(c, [[x(330), 500], [x(250), 380], [x(170), 440]], undefined, css(HERO.gold), 9);
    }
    // The blue centre narrows to a point.
    polygon(c, [[478, 0], [546, 0], [616, 200], [512, 452], [408, 200]], css(HERO.blue));
    polygon(c, [[478, 0], [408, 200], [512, 452], [616, 200], [546, 0]], undefined, '#8a95d8', 7);
    c.fillStyle = css(HERO.white);
    c.fillRect(0, 0, 1024, 26);
    c.fillStyle = css(HERO.gold);
    c.fillRect(0, 26, 1024, 7);
  });
}

/** A strip of cloth with gold along both edges, darker towards the top where it is gathered. */
function panelTexture(base: number, tip: number, trim: boolean): THREE.Texture {
  return painted(128, 256, (c) => {
    const fade = c.createLinearGradient(0, 256, 0, 0);
    fade.addColorStop(0, css(base));
    fade.addColorStop(0.55, css(base));
    fade.addColorStop(1, css(tip));
    c.fillStyle = fade;
    c.fillRect(0, 0, 128, 256);
    c.globalAlpha = 0.22;
    for (const x of [22, 50, 82, 104]) {
      c.fillStyle = x % 4 ? '#000018' : '#9db4ff';
      c.fillRect(x, 0, 9, 256);
    }
    c.globalAlpha = 1;
    if (!trim) return;
    c.fillStyle = css(HERO.gold);
    c.fillRect(0, 0, 9, 256);
    c.fillRect(119, 0, 9, 256);
  });
}

// The face picture covers this much of the head, in metres: x from -HALF_FACE to HALF_FACE, y from CHIN upwards.
const HALF_FACE = 0.085, CHIN = -0.125, FACE_HEIGHT = 0.245;

/** The face, seen straight on. The left half of each feature is drawn once and mirrored. */
function faceTexture(): THREE.Texture {
  return painted(1024, 1024, (c) => {
    c.scale(2, 2);
    c.fillStyle = css(HERO.skin);
    c.fillRect(0, 0, 512, 512);
    for (const side of [-1, 1]) {
      c.save();
      c.translate(256, 0);
      c.scale(side, 1);

      const blush = c.createRadialGradient(126, 342, 4, 126, 342, 58);
      blush.addColorStop(0, 'rgb(224 120 124 / 0.34)');
      blush.addColorStop(1, 'rgb(224 120 124 / 0)');
      c.fillStyle = blush;
      c.fillRect(50, 270, 160, 150);

      // Blue-violet shadow on the lid.
      const lid = c.createLinearGradient(0, 246, 0, 282);
      lid.addColorStop(0, 'rgb(84 84 190 / 0)');
      lid.addColorStop(1, 'rgb(70 70 176 / 0.6)');
      c.fillStyle = lid;
      c.fill(new Path2D('M46 292 Q72 246 116 248 Q150 252 166 272 L150 282 Q100 262 46 292 Z'));

      // A long almond eye that lifts at the outer corner.
      const eye = new Path2D('M47 297 Q66 272 100 270 Q132 269 152 281 Q136 303 104 306 Q70 307 47 297 Z');
      c.fillStyle = '#eceefa';
      c.fill(eye);
      c.save();
      c.clip(eye);
      const iris = c.createRadialGradient(100, 294, 3, 100, 286, 27);
      iris.addColorStop(0, '#a5dcff');
      iris.addColorStop(0.55, '#3f86e6');
      iris.addColorStop(1, '#122c78');
      c.fillStyle = iris;
      c.beginPath();
      c.ellipse(100, 286, 26, 20, 0, 0, 7);
      c.fill();
      c.fillStyle = '#080c22';
      c.beginPath();
      c.ellipse(100, 286, 10, 8.5, 0, 0, 7);
      c.fill();
      c.fillStyle = 'rgb(20 24 70 / 0.4)';
      c.fillRect(40, 266, 120, 9);
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.ellipse(100 - side * 9, 279, 5.5, 4.5, 0, 0, 7);
      c.fill();
      c.restore();

      // Lashes, thicker towards the outside, then the lower lid.
      c.fillStyle = '#10143a';
      c.fill(new Path2D('M45 298 Q64 269 100 266 Q136 264 170 270 Q160 279 152 283 Q132 272 100 273 Q68 275 45 298 Z'));
      c.strokeStyle = 'rgb(50 40 90 / 0.65)';
      c.lineCap = 'round';
      c.lineWidth = 2;
      c.stroke(new Path2D('M66 303 Q104 311 148 286'));

      c.fillStyle = '#2a50b4';
      c.fill(new Path2D('M42 252 Q104 226 172 238 Q108 236 44 260 Z'));

      c.fillStyle = 'rgb(140 74 78 / 0.55)';
      c.beginPath();
      c.ellipse(13, 379, 6, 2.6, -0.2, 0, 7);
      c.fill();
      c.restore();
    }
    c.fillStyle = '#c24c5a';
    c.fill(new Path2D('M212 419 Q238 408 250 410 Q256 412 262 410 Q274 408 300 419 Q256 425 212 419 Z'));
    c.fillStyle = '#de7480';
    c.fill(new Path2D('M216 420 Q256 426 296 420 Q278 436 256 436 Q234 436 216 420 Z'));
    c.fillStyle = 'rgb(255 225 225 / 0.45)';
    c.fill(new Path2D('M240 427 Q256 430 270 427 Q256 433 240 427 Z'));
    c.strokeStyle = '#74273a';
    c.lineWidth = 2;
    c.stroke(new Path2D('M209 418 Q256 426 303 418'));
  });
}

/** Fine strands running down the hair. White, so the hair's own colours show through. */
function strandTexture(): THREE.Texture {
  return painted(1024, 64, (c) => {
    c.fillStyle = '#e6e6e6';
    c.fillRect(0, 0, 1024, 64);
    for (let i = 0; i < 520; i++) {
      const wide = 1 + ((i * 7) % 5);
      c.fillStyle = i % 2 ? `rgb(255 255 255 / ${0.12 + ((i * 13) % 10) * 0.03})` : `rgb(40 44 90 / ${0.05 + ((i * 17) % 10) * 0.025})`;
      c.fillRect((i * 619) % 1024, 0, wide, 64);
    }
  });
}

const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => shaded(new THREE.Mesh(geometry, material));

function at<T extends THREE.Object3D>(object: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T {
  object.position.set(x, y, z);
  object.rotation.set(rx, ry, rz);
  return object;
}

/** A cut gem in a gold frame, with smaller links hanging below it. It faces -z. */
function pendant(): THREE.Group {
  const group = new THREE.Group();
  const gold = surface(HERO.gold, { metalness: 0.75, roughness: 0.35 });
  const frame = (w: number, h: number, thick: number, y: number) => {
    const corners = [[0, h], [w, 0], [0, -h], [-w, 0]] as const;
    corners.forEach(([x, cy], i) => {
      const [nx, ny] = corners[(i + 1) % 4]!;
      const bar = mesh(new THREE.BoxGeometry(Math.hypot(nx - x, ny - cy) + thick, thick, thick), gold);
      group.add(at(bar, (x + nx) / 2, y + (cy + ny) / 2, 0, 0, 0, Math.atan2(ny - cy, nx - x)));
    });
  };
  const gem = mesh(new THREE.OctahedronGeometry(1, 0).scale(0.026, 0.042, 0.016), surface(HERO.gem, { flat: true, roughness: 0.12, glow: 0.75 }));
  group.add(gem, at(glowSprite(HERO.gem, 0.16, 0.45), 0, 0, -0.03));
  frame(0.032, 0.05, 0.007, 0);
  frame(0.012, 0.018, 0.005, -0.075);
  for (const side of [-1, 1]) group.add(at(mesh(new THREE.BoxGeometry(0.006, 0.03, 0.006), gold), side * 0.024, -0.05, 0, 0, 0, side * 0.6));
  return group;
}

/** The way around the body, in radians: 0 is the front, positive is her right. */
const around = (angle: number, rx: number, rz: number, y: number, out: THREE.Vector3) =>
  out.set(Math.sin(angle) * rx, y, -Math.cos(angle) * rz);

/**
 * The top of the cape. It starts beside the neckline, falls off both shoulders, wraps the upper arms and
 * closes across the back. The parts lying on the arms move with them.
 */
class Drape {
  readonly mesh: THREE.Mesh;
  private rest: Float32Array;
  /** How far each point follows the arm on its side. */
  private grip: number[] = [];

  constructor(material: THREE.Material) {
    const { smoothstep, lerp } = THREE.MathUtils;
    const geometry = grid(96, 20, (u, v, out) => {
      // Measured from the front. The front edges run outwards as they fall, so the bodice stays in view.
      const open = lerp(0.42, 1.12, v ** 0.8);
      const angle = Math.PI + (u * 2 - 1) * (Math.PI - open);
      const from = Math.abs(Math.PI * 2 - angle < angle ? Math.PI * 2 - angle : angle);
      const top = 1.396 - 0.1 * smoothstep(from, 0.4, 1.35) + 0.04 * smoothstep(from, 1.9, Math.PI);
      const drop = 0.1 + 0.1 * smoothstep(from, 0.5, 1.5) + 0.2 * smoothstep(from, 1.7, 2.7) + 0.012 * Math.sin(from * 9);
      const y = top - drop * v;
      const front = Math.cos(angle) > 0;
      // Close to the body beside the neck, then wide enough to go around the arms.
      const wide = lerp(0.1, 0.183, smoothstep(1.405 - y, 0, 0.1)) + 0.02 * smoothstep(1.3 - y, 0, 0.15);
      const deep = front ? lerp(0.066, 0.138, smoothstep(1.41 - y, 0, 0.17)) : lerp(0.062, 0.112, smoothstep(1.4 - y, 0, 0.2));
      // A rolled upper edge, and folds that fan out from the neckline.
      const roll = 0.007 * Math.exp(-(((v - 0.1) / 0.12) ** 2));
      const folds = (Math.sin(from * 9 - v * 5) * 0.0055 + Math.sin(from * 17 + v * 3) * 0.0025) * (0.35 + v);
      around(angle, wide + roll + folds, deep + roll + folds, y, out);
      const side = smoothstep(Math.abs(out.x), 0.1, 0.17);
      this.grip.push(side * smoothstep(1.36 - y, 0.02, 0.1) * 0.9);
    });
    this.rest = Float32Array.from(geometry.getAttribute('position').array);
    this.mesh = mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Moves the cloth with the shoulders, given left then right. */
  follow(shoulders: THREE.Object3D[]): void {
    const position = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const still = new THREE.Vector3(), moved = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      still.fromArray(this.rest, i * 3);
      const shoulder = shoulders[still.x > 0 ? 1 : 0]!;
      moved.copy(still).sub(shoulder.position);
      // Only the cloth near the shoulder turns with the arm. The rest hangs from it.
      const hanging = Math.min(0, moved.y + 0.1);
      moved.y -= hanging;
      moved.applyEuler(shoulder.rotation).add(shoulder.position);
      moved.y += hanging;
      still.lerp(moved, this.grip[i]!);
      position.setXYZ(i, still.x, still.y, still.z);
    }
    position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

/** How her casting hand is held. The roll turns the palm down, and the wrist then bends it up to face forward. */
interface HandPose {
  roll: number;
  wrist: number;
  index: number;
  curl: number;
  /** Where the magic gathers: 0 is the fingertip, 1 is in front of the palm. */
  palm: number;
}

const HAND_POSES: Record<SpellId | 'charged' | 'idle', HandPose> = {
  bolt: { roll: 1.5, wrist: 0.4, index: 0.6, curl: 0.65, palm: 0.6 },
  charged: { roll: 1.5, wrist: 1.2, index: -0.05, curl: 0, palm: 1 },
  ember: { roll: -1.5, wrist: 0, index: 0.5, curl: 0.55, palm: 1 },
  ray: { roll: 0, wrist: 0, index: 0, curl: 1.2, palm: 0 },
  idle: { roll: 0, wrist: 0, index: 0.2, curl: 0.25, palm: 0.5 },
};

const POSE_PARTS = ['roll', 'wrist', 'index', 'curl', 'palm'] as const;

export class Hero implements Figure {
  readonly group = new THREE.Group();
  readonly focus = new THREE.Object3D();
  private figure = new THREE.Group();
  private head = new THREE.Group();
  private cloths: Cloth[] = [];
  private drape!: Drape;
  private legs: { hip: THREE.Group; knee: THREE.Group; side: number }[] = [];
  private arms: { shoulder: THREE.Group; elbow: THREE.Group; side: number }[] = [];
  private casting!: THREE.Group;
  private fingers: THREE.Mesh[] = [];
  private pose = { ...HAND_POSES.bolt };
  private opened = 0;
  private magic = glowSprite(SPELL_COLOURS.bolt, 0.3);
  private raised = 0;
  private hold = 0;

  constructor() {
    this.group.add(this.figure);
    const skin = surface(HERO.skin, { roughness: 0.55, rim: 0.8 });
    this.buildTorso(skin);
    this.buildHead();
    this.buildLegs(skin);
    this.buildArms(skin);
    this.buildDress();
  }

  private buildTorso(skin: THREE.Material): void {
    const dress = surface(0xffffff, { map: bodiceTexture(), roughness: 0.5, rim: 0.7 });
    this.figure.add(
      mesh(body([[0.86, 0.15, 0.115], [0.94, 0.148, 0.112], [1.05, 0.106, 0.084], [1.14, 0.114, 0.092, 0.004], [1.225, 0.132, 0.112, 0.014], [1.31, 0.13, 0.088, 0.004], [1.375, 0.088, 0.062], [1.41, 0.05, 0.05]], 40), dress),
      mesh(body([[1.26, 0.112, 0.07], [1.315, 0.132, 0.06], [1.35, 0.14, 0.05], [1.374, 0.122, 0.044], [1.394, 0.084, 0.042], [1.418, 0.05, 0.042], [1.45, 0.038, 0.04], [1.53, 0.039, 0.042]], 36), skin),
      mesh(body([[1.408, 0.053, 0.053], [1.44, 0.045, 0.047]], 24), surface(HERO.white)),
      at(pendant(), 0, 1.252, -0.128, 0.05),
    );
  }

  private buildHead(): void {
    const { smoothstep, lerp } = THREE.MathUtils;
    const bump = (d: number, width: number) => Math.exp(-((d / width) ** 2));

    // Outlines of the head from chin to crown: height, half-width, and how far it reaches forwards and backwards.
    const outline = [
      [-0.119, 0.004, 0.06, -0.05], [-0.115, 0.018, 0.071, -0.03], [-0.1, 0.036, 0.081, 0.012], [-0.075, 0.056, 0.086, 0.05],
      [-0.04, 0.0715, 0.0885, 0.08], [0, 0.0775, 0.089, 0.096], [0.04, 0.077, 0.086, 0.098], [0.08, 0.06, 0.066, 0.078], [0.104, 0.034, 0.036, 0.046], [0.114, 0.002, 0.002, 0.004],
    ];
    const slice = (y: number, column: 1 | 2 | 3) => {
      const k = Math.max(1, outline.findIndex((o) => o[0]! >= y));
      const from = outline[k - 1]!, to = outline[k]!;
      const before = outline[Math.max(0, k - 2)]!, after = outline[Math.min(outline.length - 1, k + 1)]!;
      return spline(before[column]!, from[column]!, to[column]!, after[column]!, (y - from[0]!) / (to[0]! - from[0]!));
    };
    const skull = grid(88, 76, (u, v, out) => {
      // Most of the points go to the face, where the detail is.
      const across = u * 2 - 1;
      const angle = Math.sign(across) * Math.abs(across) ** 1.6 * Math.PI;
      const y = lerp(0.114, -0.119, v);
      const cos = Math.cos(angle);
      const x = -Math.sin(angle) * slice(y, 1);
      let z = cos > 0 ? -(cos ** 0.8) * slice(y, 2) : -cos * slice(y, 3);
      if (cos > 0) {
        const bridge = smoothstep(-y, -0.004, 0.054) * (1 - smoothstep(-y, 0.056, 0.069));
        z -= 0.0135 * bridge * bump(x, 0.0065 + 0.0035 * bridge);
        z += 0.005 * bump(Math.abs(x) - 0.033, 0.017) * bump(y + 0.014, 0.014); // eyes sit back a little
        z -= 0.003 * bump(x, 0.015) * bump(y + 0.08, 0.008); // lips
        z -= 0.003 * bump(x, 0.013) * bump(y + 0.106, 0.01); // chin
      }
      out.set(x, y, z);
    });
    const pos = skull.getAttribute('position'), uv = skull.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      // Only the front shows the face. Elsewhere the edge of the picture is plain skin.
      uv.setXY(i, pos.getZ(i) < -0.01 ? 0.5 - pos.getX(i) / (2 * HALF_FACE) : 0.01, (pos.getY(i) - CHIN) / FACE_HEIGHT);
    }
    const face = surface(0xffffff, { map: faceTexture(), roughness: 0.55, rim: 0.4 });
    // Hair shades the whole face, so give it a little light of its own to stay readable.
    face.emissive.set(0xffffff);
    face.emissiveMap = face.map;
    face.emissiveIntensity = 0.13;
    this.head.add(mesh(skull, face));

    // The bob is one smooth shell over the head. Its lower edge does the styling: a V between the brows,
    // open at the temples, long points beside the chin, then shorter towards the nape.
    const TEMPLE = 0.86, FRONT = 1.02, TOP = 0.13, WIDEST = 0.02;
    const hem = (angle: number) => {
      if (angle < TEMPLE) return -0.006 + 0.068 * (angle / TEMPLE) ** 0.85;
      if (angle < FRONT) return lerp(0.062, -0.172, (angle - TEMPLE) / (FRONT - TEMPLE));
      const back = (angle - FRONT) / (Math.PI - FRONT);
      const tips = Math.abs(((back * 5) % 1) - 0.5) * 0.026;
      return -0.172 + 0.088 * back ** 0.62 + tips * Math.min(1, back * 5);
    };
    const shell = grid(180, 40, (u, v, out) => {
      const angle = (u - 0.5) * Math.PI * 2, from = Math.abs(angle);
      const y = lerp(TOP, hem(from), v ** 1.7);
      const low = Math.max(0, WIDEST - y) / 0.19;
      const dome = y > WIDEST ? Math.sqrt(Math.max(0, 1 - ((y - WIDEST) / (TOP - WIDEST)) ** 2)) : 1 - 0.2 * low ** 1.8;
      const fringe = 0.005 * (1 - smoothstep(from, TEMPLE - 0.08, TEMPLE + 0.02));
      const strands = 1 + 0.009 * Math.sin(from * 21) * Math.min(1, v * 2);
      const wide = (0.0945 + fringe + 0.012 * bump(y + 0.035, 0.05)) * dome * strands;
      const front = (0.106 + fringe) * dome * strands, behind = (0.117 - 0.03 * low) * dome * strands;
      const cos = Math.cos(angle);
      out.set(-Math.sin(angle) * wide, y, cos > 0 ? -(cos ** 0.9) * front : -cos * behind);
    });
    const colors: number[] = [];
    const dark = new THREE.Color(HERO.hair).multiplyScalar(0.62), main = new THREE.Color(HERO.hair), bright = new THREE.Color(HERO.hairLight);
    const tone = new THREE.Color();
    for (let row = 0; row <= 40; row++) {
      for (let column = 0; column <= 180; column++) {
        const angle = (column / 180 - 0.5) * Math.PI * 2;
        tone.copy(dark).lerp(main, smoothstep(row / 40, 0, 0.7));
        // One half of the fringe catches the light.
        if (angle > 0 && angle < TEMPLE) tone.lerp(bright, 0.75 * (1 - angle / TEMPLE) + 0.15);
        colors.push(tone.r, tone.g, tone.b);
      }
    }
    shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const bob = surface(0xffffff, { map: strandTexture(), roughness: 0.42, rim: 0.9, doubleSided: true });
    bob.vertexColors = true;
    this.head.add(mesh(shell, bob));

    const hair = surface(HERO.hair, { roughness: 0.42, rim: 0.9 });
    const light = surface(HERO.hairLight, { roughness: 0.4, rim: 0.9 });
    const lock = (points: [number, number, number][], width: number, thick: number, side: [number, number, number], material = hair, fullest = 0.35) =>
      this.head.add(mesh(strand(points, width, thick, side, fullest, 0.5), material));
    // The swept-back spikes.
    lock([[-0.02, 0.07, 0.06], [-0.045, 0.05, 0.13], [-0.075, 0.062, 0.19], [-0.105, 0.09, 0.25]], 0.036, 0.018, [0, 1, 0.2], hair, 0.25);
    lock([[-0.03, 0.02, 0.07], [-0.06, 0, 0.13], [-0.09, -0.008, 0.18], [-0.125, 0.008, 0.225]], 0.034, 0.018, [0, 1, 0.2], light, 0.25);
    lock([[0.02, 0.05, 0.07], [0.03, 0.03, 0.13], [0.03, 0.035, 0.18], [0.02, 0.06, 0.225]], 0.03, 0.017, [0, 1, 0.2], hair, 0.25);

    this.head.scale.setScalar(1.12);
    this.figure.add(at(this.head, 0, 1.622, -0.008));
  }

  private buildLegs(skin: THREE.Material): void {
    const strap = surface(HERO.blue, { roughness: 0.5 });
    for (const side of [-1, 1]) {
      const hip = at(new THREE.Group(), side * 0.072, 0.9, 0);
      const knee = at(new THREE.Group(), 0, -0.43, 0);
      hip.add(mesh(body([[-0.45, 0.043, 0.045], [-0.38, 0.046, 0.05], [-0.2, 0.062, 0.066], [-0.04, 0.074, 0.08], [0.03, 0.06, 0.07]], 16), skin), knee);
      knee.add(
        mesh(body([[-0.42, 0.024, 0.026], [-0.36, 0.024, 0.027], [-0.2, 0.038, 0.043, -0.008], [-0.08, 0.043, 0.046, -0.004], [0.02, 0.043, 0.045], [0.05, 0.03, 0.03]], 16), skin),
        at(mesh(limb(0.03, 0.02, 0.12, 0.6), skin), 0, -0.43, -0.005, -0.32),
        at(mesh(limb(0.034, 0.024, 0.13, 0.25), strap), 0, -0.452, 0, -0.3),
        at(mesh(new THREE.ConeGeometry(0.013, 0.075, 8).rotateX(Math.PI), strap), 0, -0.445, 0.035),
      );
      [[-0.36, 0.35], [-0.32, -0.35], [-0.27, 0.35], [-0.4, 0]].forEach(([y, tilt], i) => {
        const wrap = mesh(new THREE.TorusGeometry(0.027 + (i === 2 ? 0.006 : 0), 0.0045, 6, 18).rotateX(Math.PI / 2), strap);
        knee.add(at(wrap, 0, y!, 0, 0, 0, tilt!));
      });
      this.figure.add(hip);
      this.legs.push({ hip, knee, side });
    }
  }

  private buildArms(skin: THREE.Material): void {
    for (const side of [-1, 1]) {
      const shoulder = at(new THREE.Group(), side * 0.129, 1.342, 0);
      const elbow = at(new THREE.Group(), 0, -0.255, 0);
      const down = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2); // limbs point along -z, arms hang down
      const hand = at(new THREE.Group(), 0, -0.235, 0);
      shoulder.add(mesh(body([[-0.27, 0.0205, 0.022], [-0.2, 0.0225, 0.0245], [-0.11, 0.0265, 0.029], [-0.04, 0.032, 0.0345], [0.006, 0.0315, 0.034], [0.026, 0.021, 0.024], [0.034, 0, 0]], 20), skin), elbow);
      elbow.add(mesh(down(limb(0.0225, 0.0155, 0.235)), skin), hand);
      hand.add(mesh(body([[-0.088, 0.013, 0.026], [-0.05, 0.012, 0.027], [0, 0.013, 0.0155]], 12), skin));
      [-0.021, -0.007, 0.007, 0.02].forEach((z, i) => {
        const length = [0.06, 0.066, 0.061, 0.048][i]!;
        const finger = at(mesh(down(limb(0.0072, 0.005, length)), skin), 0, -0.085, z, 0, 0, side * -0.25);
        hand.add(finger);
        if (side > 0) this.fingers.push(finger);
      });
      hand.add(at(mesh(down(limb(0.0085, 0.006, 0.045)), skin), 0, -0.03, -0.024, 0.55));
      if (side > 0) (this.casting = hand).add(this.focus);
      this.figure.add(shoulder);
      this.arms.push({ shoulder, elbow, side });
    }
    this.focus.add(this.magic);
  }

  private buildDress(): void {
    const cloth = (base: number, tip: number, trim: boolean) =>
      surface(0xffffff, { map: panelTexture(base, tip, trim), doubleSided: true, roughness: 0.6, rim: 0.7 });
    const blue = cloth(HERO.blue, HERO.blue, true);
    const white = cloth(HERO.white, HERO.white, true);
    const train = cloth(HERO.blue, HERO.violet, true);
    const cape = cloth(HERO.violet, 0x7a3bd0, false);

    /** A pointed panel hanging from the hips. */
    const panel = (material: THREE.Material, angle: number, half: number, length: number, flare: number, layer: number) => {
      const point = angle + Math.sign(angle) * 0.12;
      this.addCloth(material, length, angle * 3, (u, v, out) => {
        const taper = v < 0.55 ? 1 : 1 - ((v - 0.55) / 0.45) ** 1.3;
        const a = THREE.MathUtils.lerp(angle, point, v) + (u - 0.5) * 2 * half * taper;
        // Tight at the waist, over the hips, then out.
        const down = length * v;
        const r = 0.11 + layer * (0.002 + v * 0.005) + 0.042 * THREE.MathUtils.smoothstep(down, 0, 0.13) + flare * v ** 1.2;
        around(a, r, r * 0.83, 1.045 - down, out);
      });
    };
    // A plain underskirt closes the gaps between the panels.
    panel(blue, 0, 0.5, 0.62, 0.07, 2);
    for (const s of [-1, 1]) {
      panel(white, s * 0.62, 0.42, 0.66, 0.08, 3);
      panel(blue, s * 1.2, 0.48, 0.77, 0.12, 4);
      panel(white, s * 1.75, 0.42, 0.82, 0.15, 3);
      panel(train, s * 2.35, 0.5, 0.94, 0.26, 2);
    }
    panel(train, Math.PI, 0.5, 1, 0.32, 1);
    for (let i = 0; i < 6; i++) panel(blue, (i / 6) * Math.PI * 2 + 0.01, 0.62, 0.56, 0.05, -1);

    // A gold belt that dips to a point at the front.
    const belt = grid(48, 3, (u, v, out) => {
      const a = (u - 0.5) * Math.PI * 2;
      const dip = Math.max(0, 1 - Math.abs(a) / 0.9) * 0.045;
      around(a, 0.135, 0.113, 1.058 - v * 0.02 - dip, out);
    });
    this.figure.add(mesh(belt, surface(HERO.gold, { metalness: 0.7, roughness: 0.35, doubleSided: true })));

    this.drape = new Drape(surface(0xffffff, { map: panelTexture(HERO.violet, HERO.violet, false), doubleSided: true, roughness: 0.62, rim: 0.8 }));
    this.figure.add(this.drape.mesh);

    // Two long cape tails from behind the shoulders, parting down the back.
    for (const s of [-1, 1]) {
      this.addCloth(cape, 1.25, s * 1.3 + 2, (u, v, out) => {
        const taper = v < 0.6 ? 1 : 1 - ((v - 0.6) / 0.4) ** 1.5;
        const spread = 0.62 + v * 0.1;
        const a = s * (Math.PI + 0.1 - spread) + (u - 0.5) * 2 * spread * taper * (1 - 0.15 * v) + s * v * -0.12;
        const r = 0.155 + 0.28 * v ** 1.1 + Math.sin(u * Math.PI * 3) * 0.018 * v;
        around(a, r, 0.08 + (r - 0.155) * 1.1 + 0.03 * v, 1.3 - 1.17 * v, out);
      });
    }
  }

  private addCloth(material: THREE.Material, length: number, phase: number, place: (u: number, v: number, out: THREE.Vector3) => void): void {
    const cloth = new Cloth(material, place, length, phase);
    this.cloths.push(cloth);
    this.figure.add(cloth.mesh);
  }

  cast(): void {
    this.hold = 0.9;
    this.raised = 1;
  }

  update(p: Player, { time, dt, stride, drift, pitch }: Motion): void {
    this.hold = p.charge > 0 ? 0.5 : this.hold - dt;
    this.raised += ((this.hold > 0 ? 1 : 0) - this.raised) * (1 - Math.exp(-dt * 9));

    const speed = Math.min(1, Math.hypot(drift.x, drift.z) / 7);
    const step = stride * 1.9;
    // She steps backwards when moving back, and floats a little when in the air.
    const forward = drift.z > 1 ? -1 : 1;
    for (const { hip, knee, side } of this.legs) {
      const swing = Math.sin(step + (side > 0 ? 0 : Math.PI)) * forward;
      const lift = Math.max(0, Math.cos(step + (side > 0 ? 0 : Math.PI)));
      if (p.grounded) {
        hip.rotation.x = swing * 0.62 * speed;
        knee.rotation.x = -(0.05 + lift * 1.05 * speed);
      } else {
        hip.rotation.x = side > 0 ? 0.55 : -0.1;
        knee.rotation.x = side > 0 ? -1 : -0.45;
      }
      hip.rotation.z = side * 0.015;
    }
    for (const { shoulder, elbow, side } of this.arms) {
      const swing = Math.sin(step + (side > 0 ? Math.PI : 0)) * 0.45 * speed * forward;
      const raise = side > 0 ? this.raised : 0;
      shoulder.rotation.x = THREE.MathUtils.lerp(swing - 0.05, Math.PI / 2 + pitch - speed * 0.12, raise);
      shoulder.rotation.z = side * THREE.MathUtils.lerp(0.2 + speed * 0.1, 0, raise);
      elbow.rotation.x = THREE.MathUtils.lerp(0.22 + speed * 0.5, 0.04, raise);
    }
    this.holdHand(p, dt);
    this.drape.follow(this.arms.map((arm) => arm.shoulder));
    const breath = Math.sin(time * 1.6) * 0.004;
    this.figure.position.y = breath + (p.grounded ? Math.abs(Math.sin(step)) * 0.035 * speed : 0);
    this.figure.rotation.x = -speed * 0.12 * forward;
    this.head.rotation.x = pitch * 0.45 + speed * 0.1;
    this.magic.material.color.set(SPELL_COLOURS[p.spell]);
    this.magic.material.opacity = 0.25 + this.raised * 0.75;
    this.magic.scale.setScalar(0.12 + this.raised * 0.12 + p.charge * 0.5);
    for (const cloth of this.cloths) cloth.update(time, drift);
  }

  /** Each spell has its own gesture, the same ones as in first person. */
  private holdHand(p: Player, dt: number): void {
    this.opened = Math.max(openHand(p.charge), this.opened * Math.exp(-dt * 6));
    const { lerp } = THREE.MathUtils;
    const { pose } = this;
    const open = p.spell === 'bolt' ? this.opened : 0;
    for (const part of POSE_PARTS) {
      const casting = lerp(HAND_POSES[p.spell][part], HAND_POSES.charged[part], open);
      pose[part] += (lerp(HAND_POSES.idle[part], casting, this.raised) - pose[part]) * (1 - Math.exp(-dt * 20));
    }
    this.casting.rotation.set(0, pose.roll, pose.wrist);
    this.fingers.forEach((finger, i) => {
      finger.rotation.z = -(i ? pose.curl : pose.index);
      finger.rotation.x = (1.5 - i) * 0.16 * open;
    });
    this.focus.position.set(lerp(0, -0.06, pose.palm), lerp(-0.155, -0.09, pose.palm), lerp(-0.021, 0, pose.palm));
  }
}

/** Her bird form: the same blue crest, white breast, violet train and gem. */
export class HeroBird implements Figure {
  readonly group = new THREE.Group();
  private bird = new THREE.Group();
  private wings: { inner: THREE.Group; outer: THREE.Group; side: number }[] = [];
  private train: Cloth[] = [];

  constructor() {
    this.group.add(this.bird);
    const blue = surface(HERO.hair, { roughness: 0.42, rim: 1.1 });
    const deep = surface(HERO.blue, { roughness: 0.45, rim: 1 });
    const light = surface(HERO.hairLight, { roughness: 0.4, rim: 1 });
    const violet = surface(HERO.violet, { roughness: 0.5, rim: 1.1 });
    const white = surface(HERO.white, { roughness: 0.55, rim: 0.8 });
    const gold = surface(HERO.gold, { metalness: 0.7, roughness: 0.35 });
    const lying = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2); // from upright to nose along -z

    // The trunk is modelled standing up: its front becomes the back of the bird once it lies down.
    this.bird.add(
      mesh(lying(body([[-0.42, 0.02, 0.02], [-0.3, 0.075, 0.06], [-0.1, 0.125, 0.11], [0.1, 0.13, 0.125], [0.24, 0.085, 0.09], [0.34, 0.072, 0.078], [0.42, 0.075, 0.078], [0.5, 0.04, 0.045], [0.52, 0, 0]], 24)), blue),
      mesh(lying(body([[-0.2, 0.03, 0.03, 0.045], [0, 0.078, 0.07, 0.056], [0.14, 0.082, 0.075, 0.056], [0.28, 0.045, 0.045, 0.045], [0.33, 0, 0, 0.04]].map(([y, w, d, f]) => [y!, w!, d!, -f!] as [number, number, number, number]), 20)), white),
      mesh(strand([[0, 0.01, -0.49], [0, 0, -0.55], [0, -0.03, -0.585], [0, -0.062, -0.58]], 0.02, 0.024, [1, 0, 0], 0.1, 0.9), gold),
      // The bright point of her fringe, and the crest that echoes her swept-back hair.
      mesh(strand([[0, 0.05, -0.32], [0, 0.082, -0.42], [0, 0.058, -0.485], [0, 0.02, -0.52]], 0.024, 0.01, [1, 0, 0]), light),
      mesh(strand([[-0.01, 0.06, -0.4], [-0.02, 0.1, -0.3], [-0.035, 0.13, -0.2], [-0.05, 0.19, -0.1]], 0.026, 0.014, [0, 1, 0.5]), blue),
      mesh(strand([[0.01, 0.05, -0.38], [0.025, 0.08, -0.28], [0.04, 0.1, -0.18], [0.055, 0.14, -0.09]], 0.024, 0.014, [0, 1, 0.5]), light),
      at(pendant(), 0, -0.135, -0.16, -Math.PI / 2 + 0.35, 0, Math.PI),
    );
    for (const side of [-1, 1]) {
      this.bird.add(
        at(mesh(new THREE.SphereGeometry(0.013, 10, 8), surface(0x8fd0ff, { glow: 1.2 })), side * 0.066, 0.022, -0.44),
        mesh(strand([[side * 0.055, 0.045, -0.49], [side * 0.072, 0.045, -0.44], [side * 0.075, 0.04, -0.38]], 0.012, 0.005, [0, 1, 0]), deep),
      );
    }

    for (const side of [-1, 1]) {
      const inner = at(new THREE.Group(), side * 0.09, 0.05, -0.1);
      const outer = at(new THREE.Group(), side * 0.42, 0, -0.06);
      const feather = (parent: THREE.Group, x: number, z: number, length: number, sweep: number, width: number, y: number, material: THREE.Material) =>
        parent.add(mesh(strand([[side * x, y, z], [side * (x + sweep * length * 0.5), y + 0.012, z + length * 0.5], [side * (x + sweep * length), y - 0.01, z + length * Math.sqrt(1 - sweep * sweep * 0.7)]], width, 0.006, [1, 0, -0.3 * side], 0.45, 0.7), material));
      inner.add(mesh(strand([[0, 0, 0], [side * 0.2, 0.01, -0.07], [side * 0.44, 0, -0.06]], 0.05, 0.028, [0, 0, 1], 0.3, 0.9), blue));
      outer.add(mesh(strand([[0, 0, 0], [side * 0.2, 0, 0.0], [side * 0.42, -0.01, 0.1]], 0.042, 0.02, [0, 0, 1], 0.1, 1), blue));
      for (let i = 0; i < 6; i++) feather(inner, 0.02 + i * 0.075, -0.02, 0.32, 0.05 + i * 0.03, 0.046, -0.012, i % 2 ? deep : violet);
      for (let i = 0; i < 6; i++) feather(inner, 0.03 + i * 0.075, -0.04, 0.17, 0.05 + i * 0.03, 0.042, 0.012, i % 2 ? white : light);
      for (let i = 0; i < 7; i++) feather(outer, 0.03 + i * 0.06, i * 0.012, 0.36 + i * 0.045, 0.2 + i * 0.105, 0.04, -0.01, i % 2 ? deep : violet);
      for (let i = 0; i < 5; i++) feather(outer, 0.03 + i * 0.065, i * 0.012, 0.18, 0.2 + i * 0.1, 0.036, 0.01, i % 2 ? white : light);
      inner.add(outer);
      this.bird.add(inner);
      this.wings.push({ inner, outer, side });
    }

    // Long ribbons for a tail, cut like the tails of her cape.
    [-1, 0, 1].forEach((side, i) => {
      const material = surface(0xffffff, { map: panelTexture(side ? HERO.violet : HERO.blue, side ? 0x7a3bd0 : HERO.violet, true), doubleSided: true, rim: 0.9 });
      const long = side ? 0.95 : 0.7;
      const ribbon = new Cloth(material, (u, v, out) => {
        const taper = v < 0.5 ? 0.6 + v * 0.8 : 1 - ((v - 0.5) / 0.5) ** 1.6;
        out.set(side * (0.03 + v * 0.2) + (u - 0.5) * 0.16 * taper, 0.01 - v * 0.05, 0.28 + v * long);
      }, 0.7, i * 2);
      this.train.push(ribbon);
      this.bird.add(ribbon.mesh);
    });
  }

  update(p: Player, { time, drift, pitch }: Motion): void {
    const rising = !p.grounded;
    const beat = Math.sin(time * (rising ? 17 : 5));
    for (const { inner, outer, side } of this.wings) {
      inner.rotation.z = side * (0.12 + beat * (rising ? 0.55 : 0.12));
      outer.rotation.z = side * (-0.1 + Math.sin(time * (rising ? 17 : 5) - 0.9) * (rising ? 0.5 : 0.12));
    }
    this.bird.position.y = 0.42 + Math.sin(time * 2.4) * 0.03;
    this.bird.rotation.x = p.grounded ? pitch * 0.15 : Math.max(-0.4, Math.min(0.5, drift.y * 0.05));
    const calm = drift.clone().multiplyScalar(0.25);
    for (const ribbon of this.train) ribbon.update(time, calm);
  }
}

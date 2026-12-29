import * as THREE from 'three';
import type { Body } from './body';
import { css, HERO, painted, rehue, surface } from './palette';
import { NECK } from './skin';

// Her face paint and eyes. Pictures are drawn as seen from the front and laid flat onto the head.

const { lerp, smoothstep } = THREE.MathUtils;

/** Half the width of the picture, in metres. */
const HALF = 0.09;
/** The unit the face is designed in. */
export const UNIT = 0.000972;

type Points = [number, number][];
/** The edges of the lids and the fold over the upper one, from the inner corner outwards. The first two match tools/sculpt-face.mjs. */
export const UPPER: Points = [[18.5, 7.4], [22, 4.3], [26, 1], [30, -1.7], [34.5, -3.6], [40, -4.6], [46, -4.9], [51, -4.8], [55.5, -4.3]];
export const LOWER: Points = [[18.5, 7.4], [22.5, 6.7], [28, 7.5], [35, 8.3], [41, 7.8], [46, 6.2], [50.5, 3], [53.5, -0.7], [55.5, -4.3]];
const FOLD: Points = [[21.5, -1.5], [24.5, -5.4], [29.5, -8.6], [35, -9.8], [42, -10.3], [51, -10.5], [62, -10.2]];
/** How far each iris is from the middle of her face. */
const IRIS = 36.5;

/** A smooth line through points, as the text of a path. */
function through(points: Points, start = 'M'): string {
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  return points.map(([x, y], i) => {
    if (!i) return `${start}${x} ${y}`;
    const before = at(i - 2), from = at(i - 1), after = at(i + 1);
    return `C${from[0] + (x - before[0]) / 6} ${from[1] + (y - before[1]) / 6} ${x - (after[0] - from[0]) / 6} ${y - (after[1] - from[1]) / 6} ${x} ${y}`;
  }).join(' ');
}

/** Lays a picture flat onto a shape from the front. */
function project(geometry: THREE.BufferGeometry, place: (x: number, y: number, z: number) => [number, number]): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) uv.set(place(position.getX(i), position.getY(i), position.getZ(i)), i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Lays her neck in the shade of her jaw, which rises from her chin to below her ears. All Kestrels share the shape. */
function shadeNeck(shape: THREE.BufferGeometry, eyes: number): void {
  if (shape.hasAttribute('color')) return;
  const position = shape.getAttribute('position'), colors = new Float32Array(position.count * 3), color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const back = position.getZ(i), jaw = eyes - lerp(0.084, 0.05, smoothstep(back, -0.095, -0.01));
    color.setRGB(1, 1, 1).lerp(NECK, smoothstep(jaw - position.getY(i), 0, 0.012) * smoothstep(back, -0.075, -0.045)).toArray(colors, i * 3);
  }
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Skin with make-up. Units are those of tools/sculpt-face.mjs, about a millimetre, from the point between the
 * eyes, but with y pointing down. The eyelid lines match the ones there.
 */
function faceTexture(cloth?: number): THREE.Texture {
  return painted(1024, 1024, (c) => {
    c.fillStyle = css(HERO.skin);
    c.fillRect(0, 0, 1024, 1024);
    c.scale((UNIT * 512) / HALF, (UNIT * 512) / HALF);
    c.translate(HALF / UNIT, HALF / UNIT);
    const soft = (x: number, y: number, r: number, color: string, stretch = 1) => {
      c.save();
      c.translate(x, y);
      c.scale(stretch, 1);
      const fade = c.createRadialGradient(0, 0, 0, 0, 0, r);
      fade.addColorStop(0, `rgb(${color})`);
      fade.addColorStop(1, `rgb(${color.split('/')[0]}/ 0)`);
      c.fillStyle = fade;
      c.fillRect(-r, -r, r * 2, r * 2);
      c.restore();
    };
    c.lineCap = c.lineJoin = 'round';
    soft(0, 39, 9, '222 124 112 / 0.1', 1.2); // the tip of the nose, and the light on it and under it
    soft(0, 36.5, 5.5, '255 232 220 / 0.55', 0.8);
    soft(0, 43.5, 6, '255 214 196 / 0.7', 1.2);
    soft(0, 86.5, 16, '222 140 126 / 0.14', 1.5); // the chin
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      soft(44, 27, 24, '230 122 104 / 0.17', 1.2); // cheeks
      soft(9, 38.5, 4.5, '206 140 122 / 0.4', 0.9); // the wings of the nose are no brighter than its tip
      soft(4.4, 43.8, 1.5, '150 74 62 / 0.4', 1.4); // nostrils
      // Warm brown under the brow and beside the bridge, and smoke at the outer corner.
      soft(17, -7, 17, '156 86 72 / 0.34', 0.8);
      soft(34, -12.5, 10, '150 80 66 / 0.5', 2.3);
      soft(60, -9, 11, '34 26 50 / 0.8', 1.1);
      soft(59, -1.5, 5.5, '44 28 46 / 0.75');
      soft(52, 9, 8, '120 62 72 / 0.25', 1.3);
      // The lid is a cool grey violet that darkens outwards, up to its fold.
      const lid = c.createLinearGradient(20, 0, 60, 0);
      lid.addColorStop(0, 'rgb(150 116 130 / 0)');
      lid.addColorStop(0.2, 'rgb(138 116 136 / 0.85)');
      lid.addColorStop(0.55, 'rgb(98 90 116 / 0.95)');
      lid.addColorStop(1, 'rgb(36 32 52 / 0.95)');
      c.fillStyle = lid;
      c.fill(new Path2D(`${through(FOLD)} L64 -4 L55.5 -4.3 ${through([...UPPER].reverse(), 'L')} Z`));
      const fold = c.createLinearGradient(21, 0, 62, 0);
      fold.addColorStop(0, 'rgb(110 60 62 / 0)');
      fold.addColorStop(0.2, 'rgb(104 56 62 / 0.9)');
      fold.addColorStop(0.7, 'rgb(70 40 54 / 0.8)');
      fold.addColorStop(1, 'rgb(40 28 46 / 0)');
      c.strokeStyle = fold;
      c.lineWidth = 0.65;
      c.stroke(new Path2D(through(FOLD)));
      c.fillStyle = 'rgb(158 98 86)'; // the inner edge of the lids
      c.fill(new Path2D(`${through(UPPER)} ${through([...LOWER].reverse(), 'L')} Z`));
      c.strokeStyle = 'rgb(20 16 34)';
      c.lineWidth = 0.9;
      c.stroke(new Path2D(through(UPPER)));
      c.strokeStyle = 'rgb(140 78 72 / 0.85)';
      c.lineWidth = 0.7;
      c.stroke(new Path2D(through(LOWER)));
      // The outer corner is dark all the way round, so that the eye is framed where the face turns away.
      c.fillStyle = 'rgb(56 30 38 / 0.92)';
      c.fill(new Path2D(`${through([[38, 8.3], [46.3, 6.8], [51.2, 3.4], [54.4, -0.4], [57, -4.6]])} L55 -4.2 ${through([[53, -0.9], [50, 2.8], [45.7, 5.8], [38, 8]], 'L')} Z`));
      // Slim arched brows the colour of her hair, deepest at the inner end and fine at the outer one.
      const hair = css(rehue(new THREE.Color(0x36578a), cloth).getHex());
      c.fillStyle = c.shadowColor = hair;
      c.shadowBlur = 1.5;
      c.fill(new Path2D(`${through([[18.4, -13.6], [19.6, -15.8], [23.6, -18.9], [28.5, -21], [34.5, -22.2], [42, -22.7], [51, -22.5], [61, -21.8]])} ${through([[61, -21.6], [52, -21.2], [45, -20.4], [38, -19], [31, -17.1], [25, -15.2], [20.6, -13.2], [18.4, -13.6]], 'L')} Z`));
      c.shadowBlur = 0;
      c.restore();
    }
    // Lips.
    c.translate(0, -1.9);
    c.shadowBlur = 3;
    c.fillStyle = c.shadowColor = '#f28a80';
    c.fill(new Path2D('M-16 61.7 Q-9 59.9 -3.4 58.3 Q0 59.6 3.4 58.3 Q9 59.9 16 61.7 Q0 64.4 -16 61.7 Z'));
    c.fillStyle = c.shadowColor = '#ed7977';
    c.fill(new Path2D('M-13.6 62.2 Q0 64.2 13.6 62.2 Q8.6 70.2 0 70.4 Q-8.6 70.2 -13.6 62.2 Z'));
    c.shadowBlur = 0;
    soft(0, 67, 4, '255 214 202 / 0.24', 1.5);
    c.strokeStyle = 'rgb(158 62 56 / 0.75)';
    c.lineWidth = 0.7;
    c.stroke(new Path2D('M-16.4 60.9 Q-7 63 0 62 Q7 63 16.4 60.9'));
  });
}

/** How much of the eye its picture covers from side to side. */
const EYE = 43;

/** The upper lid of her bird form, which opens its eyes wider. It matches tools/bird-eyes.mjs. */
const BIRD_UPPER: Points = [[18.5, 7.4], [22, 2.5], [26, -1.8], [30, -5], [34.5, -7], [40, -7.8], [46, -7.4], [51, -6.2], [55.5, -4.3]];

/** Both eyes, side by side, as seen from the front. The picture of each is centred on its iris, which can be larger than hers, and so can its pupil. */
function eyeTexture(upper: Points, large = 1, pupil = 2.2, width = 1024): THREE.Texture {
  return painted(width, width / 2, (c) => {
    c.scale(width / 1024, width / 1024);
    c.fillStyle = '#e6dad5';
    c.fillRect(0, 0, 1024, 512);
    for (const side of [-1, 1]) {
      c.save();
      c.beginPath();
      c.rect(side < 0 ? 0 : 512, 0, 512, 512);
      c.clip();
      c.translate(512 + side * 256, 256);
      c.scale(512 / EYE, 512 / EYE);
      const disc = (r: number, fill: string | CanvasGradient, x = 0, y = 0) => {
        c.fillStyle = fill;
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.fill();
      };
      const glow = (x: number, y: number, r: number, color: string) => {
        const fade = c.createRadialGradient(x, y, 0, x, y, r);
        fade.addColorStop(0, `rgb(${color})`);
        fade.addColorStop(1, `rgb(${color.split('/')[0]}/ 0)`);
        disc(r, fade, x, y);
      };
      glow(-side * 18, 7.4, 8, '206 120 108 / 0.95');
      glow(side * 19, -3, 7, '190 108 84 / 0.8');
      c.save();
      c.scale(large, large);
      const iris = c.createRadialGradient(0, 2.6, 1, 0, 0, 8.4);
      iris.addColorStop(0, '#a6e0fa');
      iris.addColorStop(0.5, '#62b2e8');
      iris.addColorStop(0.84, '#3a7dbd');
      iris.addColorStop(1, '#17305c');
      disc(8.4, iris);
      c.strokeStyle = 'rgb(214 242 255 / 0.2)';
      c.lineWidth = 0.18;
      for (let i = 0; i < 44; i++) {
        const a = (i / 44) * Math.PI * 2;
        c.beginPath();
        c.moveTo(Math.cos(a) * (pupil + 1), Math.sin(a) * (pupil + 1));
        c.lineTo(Math.cos(a) * (6 + (i % 3) * 0.5), Math.sin(a) * (6 + (i % 3) * 0.5));
        c.stroke();
      }
      glow(0, 0, pupil * 1.2 + 1.36, '14 34 74 / 0.9');
      disc(pupil, '#05070f');
      c.restore();
      // The upper lid and its lashes shade the eye.
      c.save();
      c.scale(side, 1);
      c.translate(-IRIS, 0);
      c.strokeStyle = 'rgb(16 18 44 / 0.055)';
      for (let i = 0; i < 20; i++) {
        c.lineWidth = 1 + i * 0.5;
        c.stroke(new Path2D(through(upper)));
      }
      c.restore();
      c.scale(large, large);
      disc(0.85, '#ffffff', 1.6, -1.8);
      disc(0.4, 'rgb(255 255 255 / 0.55)', -2.2, 2.8);
      c.restore();
    }
  });
}

/** Wet, and with a little light of their own to stay readable in the shade. */
function eyeLook(map: THREE.Texture): THREE.MeshStandardMaterial {
  const look = surface(0xffffff, { map, roughness: 0.12, rim: 0 });
  look.emissive.set(0xffffff);
  look.emissiveMap = map;
  look.emissiveIntensity = 0.3;
  return look;
}

/** Her eyes in her bird form, with the wide dark pupils of a real kestrel. */
export const birdEyeLook = () => eyeLook(eyeTexture(BIRD_UPPER, 1.18, 6, 512));

/** Puts on her face, and returns the parts of it that move with her expressions. */
export function wearFace(body: Body, cloth?: number): { face: THREE.Mesh; lashes: THREE.Mesh } {
  const { head, eyes } = body.size;
  const shape = body.geometry('head');
  // The back of her head takes its colour from the plain lower edge, so the face does not show there too.
  project(shape, (x, y, z) => [0.5 - x / (HALF * 2), z > 0 ? 0.01 : 0.5 + (y - head.eyes) / (HALF * 2)]);
  shadeNeck(shape, head.eyes);
  const skin = surface(0xffffff, { map: faceTexture(cloth), roughness: 0.66, rim: 0.12, coloured: true });
  // Hair shades the whole face, so give it a little light of its own to stay readable.
  skin.emissive.set(0xffffff);
  skin.emissiveMap = skin.map;
  skin.emissiveIntensity = 0.12;
  const face = body.wear(shape, skin);

  const balls = body.geometry('eyes');
  project(balls, (x, y) => {
    const [cx, cy] = eyes[x < 0 ? 0 : 1]!;
    return [(x < 0 ? 0.75 : 0.25) - (x - cx) / (EYE * UNIT * 2), 0.5 + (y - cy) / (EYE * UNIT)];
  });
  body.wear(balls, eyeLook(eyeTexture(UPPER)));
  const lashes = body.wear(body.geometry('lashes'), surface(0x0c0c1e, { doubleSided: true, rim: 0 }));
  return { face, lashes };
}

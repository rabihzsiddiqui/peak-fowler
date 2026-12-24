import * as THREE from 'three';
import type { Body } from './body';
import { css, HERO, painted, rehue, surface } from './palette';

// Her face paint and eyes. Pictures are drawn as seen from the front and laid flat onto the head.

/** Half the width of the picture, in metres. */
const HALF = 0.09;
/** The unit the face is designed in. */
const UNIT = 0.000972;

/** Lays a picture flat onto a shape from the front. */
function project(geometry: THREE.BufferGeometry, place: (x: number, y: number, z: number) => [number, number]): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) uv.set(place(position.getX(i), position.getY(i), position.getZ(i)), i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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
    soft(0, 39, 9, '222 124 112 / 0.22', 1.2); // the tip of the nose
    soft(0, 86.5, 16, '222 140 126 / 0.22', 1.5); // the chin
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      soft(44, 27, 24, '232 116 110 / 0.27', 1.2); // cheeks
      soft(4.6, 43.8, 1.6, '150 74 68 / 0.5', 1.4); // nostrils
      soft(16, -5, 11, '150 84 78 / 0.42', 0.8); // the shade between the bridge and the eye
      // Smoky blue on the lids, darkest at the outer corner.
      soft(39, -7, 11, '70 70 146 / 0.7', 2);
      soft(53, -7, 9, '26 26 86 / 0.85', 1.6);
      soft(59, -3, 6, '22 20 58 / 0.8');
      c.fillStyle = 'rgb(176 116 110)'; // the inner edge of the lids
      c.fill(new Path2D('M19 6.3 C25 -1.6 30.5 -5.5 39 -5.4 C47 -5.3 53 -4 57 -2 Q55.5 1.8 51 5.6 Q45 8.8 36 9.2 Q27 8.6 19 6.3 Z'));
      c.strokeStyle = 'rgb(92 62 110 / 0.5)'; // the fold of the lid
      c.lineWidth = 0.7;
      c.stroke(new Path2D('M23 -3 Q30 -10.8 41 -11.4 Q51 -11.2 60 -8.4'));
      c.strokeStyle = 'rgb(18 18 54)';
      c.lineWidth = 2.3;
      c.stroke(new Path2D('M21 3.6 C25 -1.6 30.5 -5.5 39 -6.2 C47 -6.3 53 -5.4 59.5 -3.9'));
      c.strokeStyle = 'rgb(128 56 66 / 0.8)';
      c.lineWidth = 0.9;
      c.stroke(new Path2D('M19 6.3 Q27 8.6 36 9.2 Q45 8.8 51 5.6 Q55.5 1.8 57 -2'));
      // The outer corner is dark all the way round, so that the eye is framed where the face turns away.
      c.fillStyle = 'rgb(48 26 44 / 0.9)';
      c.fill(new Path2D('M43 8.6 C49 7.8 55.6 5 59 -2.4 L56 -2.4 C54 2.2 50 5.6 43 8.2 Z'));
      // Slim brows the colour of her hair, thickest at the inner end.
      c.fillStyle = css(rehue(new THREE.Color(0x2f5ba8), cloth).getHex());
      c.fill(new Path2D('M17 -13.2 Q19 -16.8 24 -18.4 Q36 -21.8 59 -21 Q42 -19 31.5 -15.8 Q23.5 -13.8 17 -13.2 Z'));
      c.restore();
    }
    // Lips.
    c.translate(0, -1.9);
    c.fillStyle = '#d4626a';
    c.fill(new Path2D('M-17 61.6 Q-9 59.6 -3.2 58 Q0 59.6 3.2 58 Q9 59.6 17 61.6 Q0 64.4 -17 61.6 Z'));
    c.fillStyle = '#ea8885';
    c.fill(new Path2D('M-15 61.8 Q0 64.2 15 61.8 Q9 70.4 0 70.6 Q-9 70.4 -15 61.8 Z'));
    soft(0, 67, 4, '255 224 220 / 0.55', 1.5);
    c.strokeStyle = 'rgb(132 34 52 / 0.85)';
    c.lineWidth = 0.8;
    c.stroke(new Path2D('M-17 60.7 Q-7 63 0 62 Q7 63 17 60.7'));
  });
}

function eyeTexture(): THREE.Texture {
  return painted(256, 256, (c) => {
    c.fillStyle = '#f3f3fb';
    c.fillRect(0, 0, 256, 256);
    const disc = (r: number, fill: string | CanvasGradient, x = 128, y = 128) => {
      c.fillStyle = fill;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
    };
    const iris = c.createRadialGradient(128, 146, 8, 128, 128, 68);
    iris.addColorStop(0, '#b8f0ff');
    iris.addColorStop(0.5, '#56b4f4');
    iris.addColorStop(0.85, '#2f78d0');
    iris.addColorStop(1, '#0e2258');
    disc(68, iris);
    c.strokeStyle = 'rgb(200 240 255 / 0.35)';
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      c.beginPath();
      c.moveTo(128 + Math.cos(a) * 28, 128 + Math.sin(a) * 28);
      c.lineTo(128 + Math.cos(a) * 54, 128 + Math.sin(a) * 54);
      c.stroke();
    }
    disc(17, '#060a1e');
    // The upper lid shades the eye.
    const shade = c.createLinearGradient(0, 74, 0, 140);
    shade.addColorStop(0, 'rgb(20 20 60 / 0.75)');
    shade.addColorStop(1, 'rgb(20 20 60 / 0)');
    c.fillStyle = shade;
    c.fillRect(0, 0, 256, 140);
    disc(9, '#ffffff', 140, 112);
    disc(4, 'rgb(255 255 255 / 0.7)', 110, 152);
  });
}

export function wearFace(body: Body, cloth?: number): void {
  const { head, eyes } = body.size;
  const shape = body.geometry('head');
  // The back of her head takes its colour from the plain lower edge, so the face does not show there too.
  project(shape, (x, y, z) => [0.5 - x / (HALF * 2), z > 0 ? 0.01 : 0.5 + (y - head.eyes) / (HALF * 2)]);
  const skin = surface(0xffffff, { map: faceTexture(cloth), roughness: 0.62, rim: 0.2 });
  // Hair shades the whole face, so give it a little light of its own to stay readable.
  skin.emissive.set(0xffffff);
  skin.emissiveMap = skin.map;
  skin.emissiveIntensity = 0.12;
  body.wear(shape, skin);

  const balls = body.geometry('eyes');
  project(balls, (x, y) => {
    const [cx, cy] = eyes[x < 0 ? 0 : 1]!;
    return [0.5 - (x - cx) / 0.034, 0.5 + (y - cy) / 0.034];
  });
  const look = surface(0xffffff, { map: eyeTexture(), roughness: 0.12, rim: 0 });
  look.emissive.set(0xffffff);
  look.emissiveMap = look.map;
  look.emissiveIntensity = 0.3;
  body.wear(balls, look);
  body.wear(body.geometry('lashes'), surface(0x10143a, { doubleSided: true, rim: 0 }));
}

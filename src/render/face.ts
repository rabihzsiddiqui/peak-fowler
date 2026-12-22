import * as THREE from 'three';
import type { Body } from './body';
import { css, HERO, painted, surface } from './palette';

// Her face paint and eyes. Pictures are drawn as seen from the front and laid flat onto the head.

/** Half the width of the picture, in metres. */
const HALF = 0.09;

/** Lays a picture flat onto a shape from the front. */
function project(geometry: THREE.BufferGeometry, place: (x: number, y: number, z: number) => [number, number]): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) uv.set(place(position.getX(i), position.getY(i), position.getZ(i)), i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Skin with make-up. Units are millimetres from the middle of the face at eye level, with y pointing down. */
function faceTexture(mouth: number): THREE.Texture {
  return painted(1024, 1024, (c) => {
    c.fillStyle = css(HERO.skin);
    c.fillRect(0, 0, 1024, 1024);
    c.scale(1024 / (HALF * 2000), 1024 / (HALF * 2000));
    c.translate(HALF * 1000, HALF * 1000);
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
    soft(0, 34, 8, '214 120 110 / 0.28', 1.2); // the tip of the nose
    soft(0, 88, 14, '214 130 120 / 0.2', 1.4); // the chin
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      soft(42, 28, 24, '226 116 112 / 0.32', 1.25); // cheeks
      soft(38, -6, 17, '58 52 140 / 0.55', 1.45); // smoky violet-blue on the lids
      soft(50, -4, 11, '28 28 88 / 0.6', 1.3); // darkest at the outer corners
      // Eyeliner, drawn out into a wing.
      c.strokeStyle = 'rgb(20 20 58 / 0.95)';
      c.lineCap = 'round';
      c.lineWidth = 2.6;
      c.stroke(new Path2D('M22 0 Q27 -6 35 -6.4 Q46 -6.4 53 -1.5 L60 -6'));
      c.lineWidth = 0.7;
      c.strokeStyle = 'rgb(110 50 80 / 0.45)';
      c.stroke(new Path2D('M26 8 Q38 11.5 52 2'));
      // Slim blue brows, thickest at the inner end.
      c.fillStyle = '#2b56ac';
      c.fill(new Path2D('M12 -13.5 Q19 -17.6 30 -19.4 Q44 -21.2 60 -18 Q44 -18.9 31 -16.4 Q21 -14.2 13.5 -10.4 Z'));
      c.restore();
    }
    // Lips.
    c.translate(0, mouth);
    c.fillStyle = '#d8545e';
    c.fill(new Path2D('M-14 -0.4 Q-7 -3.8 -2.6 -4.8 Q0 -3.8 2.6 -4.8 Q7 -3.8 14 -0.4 Q0 2 -14 -0.4 Z'));
    c.fillStyle = '#ea7a7c';
    c.fill(new Path2D('M-15.5 -0.6 Q0 1.8 15.5 -0.6 Q13 8.6 0 9 Q-13 8.6 -15.5 -0.6 Z'));
    soft(0, 4, 5, '255 226 222 / 0.4', 1.3);
    c.strokeStyle = 'rgb(120 40 56 / 0.8)';
    c.lineWidth = 0.7;
    c.stroke(new Path2D('M-13.8 -0.3 Q0 1.8 13.8 -0.3'));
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
    const iris = c.createRadialGradient(128, 146, 8, 128, 128, 72);
    iris.addColorStop(0, '#b4ecff');
    iris.addColorStop(0.5, '#4aa6ee');
    iris.addColorStop(0.85, '#2160bc');
    iris.addColorStop(1, '#0e2258');
    disc(72, iris);
    c.strokeStyle = 'rgb(200 240 255 / 0.35)';
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      c.beginPath();
      c.moveTo(128 + Math.cos(a) * 28, 128 + Math.sin(a) * 28);
      c.lineTo(128 + Math.cos(a) * 54, 128 + Math.sin(a) * 54);
      c.stroke();
    }
    disc(24, '#060a1e');
    // The upper lid shades the eye.
    const shade = c.createLinearGradient(0, 56, 0, 130);
    shade.addColorStop(0, 'rgb(20 20 60 / 0.75)');
    shade.addColorStop(1, 'rgb(20 20 60 / 0)');
    c.fillStyle = shade;
    c.fillRect(0, 0, 256, 130);
    disc(12, '#ffffff', 106, 104);
    disc(5, 'rgb(255 255 255 / 0.8)', 152, 154);
  });
}

export function wearFace(body: Body): void {
  const { head, eyes } = body.size;
  const shape = body.geometry('head');
  // The back of her head takes its colour from the plain lower edge, so the face does not show there too.
  project(shape, (x, y, z) => [0.5 - x / (HALF * 2), z > 0 ? 0.01 : 0.5 + (y - head.eyes) / (HALF * 2)]);
  const skin = surface(0xffffff, { map: faceTexture((head.eyes - head.mouth) * 1000), roughness: 0.62, rim: 0.4 });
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

import * as THREE from 'three';
import type { Body } from './body';
import { css, HERO, painted, surface } from './palette';

// Her face paint and eyes. Pictures are drawn as seen from the front and laid flat onto the head.

/** Half the width of the picture, in metres. */
const HALF = 0.09;

/** Lays a picture flat onto a shape from the front. */
function project(geometry: THREE.BufferGeometry, place: (x: number, y: number) => [number, number]): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) uv.set(place(position.getX(i), position.getY(i)), i * 2);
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
      soft(42, 28, 24, '226 116 112 / 0.36', 1.25); // cheeks
      soft(35, -5, 20, '92 84 178 / 0.5', 1.35); // blue-violet shadow on the lids
      soft(38, 10, 13, '190 110 130 / 0.3', 1.6);
      // Eyeliner, drawn out into a wing.
      c.strokeStyle = 'rgb(24 24 66 / 0.9)';
      c.lineCap = 'round';
      c.lineWidth = 2.4;
      c.stroke(new Path2D('M17.5 5 Q22 -7 34 -8.6 Q46 -8.5 52 -1 L59 -6'));
      c.lineWidth = 0.9;
      c.strokeStyle = 'rgb(60 40 90 / 0.6)';
      c.stroke(new Path2D('M20 7.5 Q34 13 50 3'));
      // Slim blue brows.
      c.fillStyle = '#2c52b0';
      c.fill(new Path2D('M11 -16.5 Q30 -28 60 -20 Q34 -22.5 12.5 -12 Z'));
      c.restore();
    }
    // Lips.
    c.translate(0, mouth);
    c.fillStyle = '#d4606a';
    c.fill(new Path2D('M-17 0.4 Q-9 -4.4 -3 -5.4 Q0 -4.2 3 -5.4 Q9 -4.4 17 0.4 Q0 2 -17 0.4 Z'));
    c.fillStyle = '#e88288';
    c.fill(new Path2D('M-16.5 0.6 Q0 2 16.5 0.6 Q12 10 0 10.6 Q-12 10 -16.5 0.6 Z'));
    soft(0, 5, 6, '255 230 226 / 0.4', 1.3);
    c.strokeStyle = 'rgb(120 40 56 / 0.8)';
    c.lineWidth = 0.7;
    c.stroke(new Path2D('M-16.5 0.4 Q0 2 16.5 0.4'));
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
    const iris = c.createRadialGradient(128, 146, 8, 128, 128, 66);
    iris.addColorStop(0, '#b4ecff');
    iris.addColorStop(0.5, '#4aa6ee');
    iris.addColorStop(0.85, '#2160bc');
    iris.addColorStop(1, '#0e2258');
    disc(66, iris);
    c.strokeStyle = 'rgb(200 240 255 / 0.35)';
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      c.beginPath();
      c.moveTo(128 + Math.cos(a) * 28, 128 + Math.sin(a) * 28);
      c.lineTo(128 + Math.cos(a) * 54, 128 + Math.sin(a) * 54);
      c.stroke();
    }
    disc(25, '#060a1e');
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
  project(shape, (x, y) => [0.5 - x / (HALF * 2), 0.5 + (y - head.eyes) / (HALF * 2)]);
  const skin = surface(0xffffff, { map: faceTexture((head.eyes - head.mouth) * 1000), roughness: 0.52, rim: 0.4 });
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

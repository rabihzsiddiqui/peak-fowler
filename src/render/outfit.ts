import * as THREE from 'three';
import type { Body } from './body';
import { makeCape } from './cape';
import type { Sheet } from './fabric';
import { ARM, type Cloth, deep, garbCloth, onBodice, onSleeve, REACH, trimmings, type Trimming } from './garb';
import { cutStone, FRAME, gemstone, worn } from './gem';
import { Gilding } from './gilding';
import { jewels } from './jewels';
import { divide, type Point, ribbon } from './needlework';
import { glowSprite, HERO, shaded, surface, type Dyes } from './palette';
import { makeSkirt } from './skirt';

// Her clothes, fitted around the body: her gem, all of her gold, and what the rest is made of. The bodice's and the sleeves'
// picture is in garb.ts, the skirt in skirt.ts and the cape in cape.ts. Heights are in metres from the ground, and angles run from
// the front (0) towards her right. The skirt's panels are all sewn onto one sheet and the cape's tails onto another, so no piece can
// pass through the next (see fabric.ts).

const { degToRad } = THREE.MathUtils;

/** Where the middle of the gem is on her chest. */
const SET = 1.3766;
/** The gold around it as lines on the bodice, for the shade along them. */
const frameOn = (body: Body): Trimming[] => FRAME.map(({ points, width, height, open }) => ({
  on: 'bodice', width, height, closed: !open,
  points: divide(open ? points : [...points, points[0]!], 0.004).map(([x, y]): Point => [Math.atan2(x, body.girth(0, SET + y)), SET + y]),
}));

interface Finery {
  gold: THREE.BufferGeometry;
  gems: THREE.BufferGeometry;
  /** Where the light of the gem on her chest is. */
  heart: THREE.Vector3;
}
/** Every Kestrel wears the same, so it is made once. */
let finery: Finery | undefined;

/** Her gems, and everything on her that is made of gold, but for her skirt's. The gem on her chest lies on the cloth all over, and bends and moves with it. */
function makeFinery(body: Body): Finery {
  const gold = new Gilding(body), gems = new Gilding(body), heart = new THREE.Vector3();
  const chest = body.front('bodice', new THREE.Box2(new THREE.Vector2(-0.055, SET - 0.12), new THREE.Vector2(0.055, SET + 0.08)));
  chest(0, SET, 0.02, heart);
  const bones: number[] = [], shares: number[] = [];
  const main = gemstone(([x, y, lift], out) => {
    const holds = chest(x, SET + y, lift, out);
    bones.push(...holds.bones), shares.push(...holds.shares);
  });
  // The gold's points come first, in the order they were placed.
  const count = main.gold.getAttribute('position').count * 4;
  gold.add(main.gold, bones.slice(0, count), shares.slice(0, count));
  gems.add(main.gem, bones.slice(count), shares.slice(count));

  for (const side of [1, -1]) {
    const cloth = body.onPicture('bodice', side);
    for (const { on, points, ...look } of trimmings(body)) {
      const sleeve = on === 'sleeve', width = sleeve ? ARM : 0.09;
      // On a pattern, a step up is a metre.
      const flat = sleeve ? points.map(([a, s]): Point => [degToRad(a), -s * REACH]) : points.map(([a, y]): Point => [a * side, y]);
      const line = divide(look.closed ? [...flat, flat[0]!] : flat, 0.006, () => width);
      gold.lay(ribbon(look.closed ? line.slice(0, -1) : line, look, () => width), ([x, y, lift], out) => cloth(...(sleeve ? onSleeve(body, x, -y / REACH) : onBodice(body, x, y)), lift, out));
    }
  }
  gold.take('gilt');
  jewels(body, gold, gems);
  return { gold: gold.geometry(), gems: gems.geometry(true), heart };
}

export interface Outfit {
  /** What the skirt hangs from. */
  hips: THREE.Group;
  skirt: Sheet;
  cape: Sheet;
}

/** The cloth of her sleeves, for the arm that she sees in front of her. */
export const sleeveCloth = (body: Body, dyes: Dyes): Cloth => ({ material: garbCloth(body, dyes, frameOn(body)), place: (angle, down) => onSleeve(body, angle, down) });

export function dress(body: Body, dyes: Dyes): Outfit {
  finery ??= makeFinery(body);
  shaded(body.wear(body.geometry('bodice'), garbCloth(body, dyes, frameOn(body), { lies: 'under' })));
  // Shoes: pointed toes and heel cups with straps across, on slim heels.
  shaded(body.wear(body.geometry('shoes'), surface(deep(dyes), { roughness: 0.38, rim: 0.08, doubleSided: true, grain: { strength: 0.12, scale: [560, 560, 560] } })));
  // Gold is too thin to cast a shadow that shows.
  body.wear(finery.gold, worn(0.3, 0.05)).receiveShadow = true;
  body.wear(finery.gems, cutStone()).receiveShadow = true;

  const chest = body.anchor('spine_03'), glow = glowSprite(HERO.gem, 0.13, 0.14);
  glow.position.copy(finery.heart);
  chest.add(glow);
  const hips = body.anchor('pelvis'), skirt = makeSkirt(body, dyes, worn(0.34), hips);
  return { hips, skirt, cape: makeCape(body, dyes, chest) };
}

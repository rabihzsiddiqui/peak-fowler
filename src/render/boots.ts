import * as THREE from 'three';
import type { Body, Holds } from './body';
import { Brush, dusk } from './brush';
import { deep, hose, SILVER } from './garb';
import type { Gilding } from './gilding';
import { curve, divide, Needlework, type Point, type Ribbon, type Spot } from './needlework';
import { css, HERO, keep, surface, type Dyes } from './palette';
import { scatter } from './scatter';

/*
 * The picture of her boots, and the gold that lies on them. Their shape comes from tools/make-boots.mjs, which also says where each
 * part lies on the picture. A place on the boot is the way round it, from the front (0) past her outer side to the back (1) or past
 * her inner side (-1), and a height in metres. On the foot, heights are shares of the way up from the edge of the sole.
 */

const { lerp } = THREE.MathUtils;

/** A box on the picture, from 0 to 1 across and up. */
interface Box {
  left: number;
  right: number;
  low: number;
  high: number;
}
/** Where everything lies on the picture. */
export interface BootPlaces {
  /** The foot goes from the edge of the sole (low) to the ankle, and the shaft from there to the top, which are the heights `from` and `to`. */
  boot: Box & { ankle: number; from: number; to: number };
  /** The guard over her knee, and its upper edge from the point in front round to one side. */
  guard: Box;
  rim: Point[];
  /** The wings beside it, the outer one first, and what the emblem lies on. */
  wings: Box[];
  emblem: Box;
  /** Plain spots for the rest. */
  heel: Point;
  sole: Point;
  welt: Point;
  gold: Point;
}

const inside = ({ left, right, low, high }: Box, [x, y]: Point): Point => [lerp(left, right, x), lerp(low, high, y)];
function onBoot({ boot: { left, right, low, ankle, high, from, to } }: BootPlaces, [round, y]: Point): Point {
  return [lerp(left, right, 0.5 + round / 2), y < from ? lerp(low, ankle, y / from) : lerp(ankle, high, (y - from) / (to - from))];
}

const SPAN = () => 0.15;
/** The gold round the top of the boot, from under the guard on one side to the back. Above it the boot is as dark as her leggings. */
const TOP = curve([[0.2, 0.5405], [0.262, 0.5305], [0.305, 0.5095], [0.38, 0.5015], [0.66, 0.489], [1, 0.482]], 0.012, SPAN);
/** The gold down the edge of the ivory, over her foot to the sole, and along the heel to the back. The first part is as far round as LINE in tools/make-boots.mjs. */
const SIDE = [...divide([[0.3, 0.5095], [0.3, 0.205]], 0.024, SPAN), ...curve([[0.3, 0.205], [0.268, 0.182], [0.24, 0.163], [0.238, 0.143], [0.258, 0.12], [0.285, 0.092], [0.3, 0.05], [0.302, 0.004]], 0.013, SPAN).slice(1)], HEEL = divide([[0.302, 0.004], [1, 0.0045]], 0.0095, SPAN).slice(1);
/** Where the ivory ends over her foot, from the gold down its side to a notch in front. */
const NOTCH: Point[] = [[0.236, 0.143], [0.203, 0.15], [0.152, 0.16], [0.09, 0.1705], [0, 0.181]];
/** The middle of the emblem, which is a little below that of what it lies on. */
const MIDDLE: Point = [0.5, 0.5];

const mirror = ([x, y]: Point): Point => [-x, y];
/** A line that ends in front, and goes on along her other side. */
const across = (half: readonly Point[]) => [...half, ...half.slice(0, -1).reverse().map(mirror)];

/** Lays all of the gold on both boots. */
export function gildBoots(body: Body, gold: Gilding): void {
  const places = body.size.boots, { rim, guard } = places;
  for (const side of [1, -1]) {
    const cloth = body.onPicture('boots', side);
    const spot = (place: Point): Spot & { holds: Holds } => {
      const at = new THREE.Vector3(), out = new THREE.Vector3(), holds = cloth(...place, 0, at);
      return cloth(...place, 1, out), { at, out: out.sub(at), holds };
    };
    /** Gold through places on the picture. With `aside` it lies on the inside of an edge, so much of its width off it. */
    const lay = (points: Point[], look: Ribbon) => gold.trace(points.map(spot), { lying: true, ...look, aside: (look.aside ?? 0) * side });

    for (const turn of [(at: Point) => at, mirror]) {
      lay([...SIDE, ...HEEL].map((at) => onBoot(places, turn(at))), { width: 0.0052, height: 0.0024 });
      lay(TOP.map((at) => onBoot(places, turn(at))), { width: 0.0054, height: 0.0026, shape: [0.1, 0.9, ...Array.from({ length: TOP.length - 2 }, () => 1)] });
    }
    lay(across(NOTCH).map((at) => onBoot(places, at)), { width: 0.0046, height: 0.0022 });

    // The edge of the guard, and those of the wings. An outer wing's back edge is a wide strap.
    const flip = ([u, v]: Point): Point => [guard.left + guard.right - u, v];
    lay([...rim.slice(1).reverse().map(flip), ...rim], { width: 0.0063, height: 0.0028, aside: 0.4 });
    places.wings.forEach((wing, i) => {
      const edge = [i ? 0.36 : 0.27, 0.5, 0.68, 0.85, 1].map((t): Point => [0, t]), back = [0.84, 0.65, 0.45, 0.25, 0.05].map((t): Point => [1, t]);
      lay([...edge, ...back].map((at) => inside(wing, at)), i ? { width: 0.0042, height: 0.0022, aside: -0.4, shape: [0.6, 1, 1, 1, 0.45, 1, 1, 1, 1, 1] } : { width: 0.0125, height: 0.003, aside: 0.4, shape: [0.2, 0.36, 0.36, 0.36, 0.2, 0.45, 0.75, 1, 1, 1] });
    });

    // The emblem: a broad frame, and a small star that stands up from its middle.
    const { emblem } = places, middle = spot(inside(emblem, MIDDLE)), ahead = spot(inside(emblem, [0.499, 0.5])).out.add(spot(inside(emblem, [0.501, 0.5])).out).normalize();
    const plate = (at: Point) => { const it = spot(inside(emblem, at)); return at[0] === 0.5 ? { ...it, out: ahead } : it; };
    gold.trace(([[0.5, 1], [1, 0.502], [0.5, 0], [0, 0.502]] as Point[]).map(plate), { width: 0.0108, height: 0.0042, closed: true, lying: true, aside: 0.5 * side });
    const tips = [[0, 0.17], [0.066, 0.066], [0.17, 0], [0.066, -0.066], [0, -0.17], [-0.066, -0.066], [-0.17, 0], [-0.066, 0.066]].map(([x, y]) => plate([MIDDLE[0] + x!, MIDDLE[1] + y!]).at), peak = middle.at.clone().addScaledVector(ahead, 0.0075);
    const star = new THREE.BufferGeometry().setFromPoints(tips.flatMap((tip, i) => [tip, tips[(i + 1) % tips.length]!, peak]));
    star.computeVertexNormals();
    gold.add(star, Array.from({ length: tips.length * 3 }, () => middle.holds.bones).flat(), Array.from({ length: tips.length * 3 }, () => middle.holds.shares).flat());
  }
}

const W = 640, H = 768;
/** Dots to a millimetre, near enough everywhere on the boot. */
const MM = 1.6;

function paint(art: Needlework, places: BootPlaces, dyes: Dyes): void {
  const dots = ([u, v]: Point): Point => [u * W, (1 - v) * H], brush = new Brush(art, (at) => dots(onBoot(places, at)), MM), flat = new Brush(art, dots, MM), random = scatter(71);
  const { boot: { right, to }, guard, emblem, wings, rim } = places, blue = css(new THREE.Color(deep(dyes)).lerp(new THREE.Color(dyes.navy), 0.22).getHex()), split = ((right + guard.left) / 2) * W;
  const bow = (points: Point[]) => curve(points, 0.01, SPAN);

  brush.within(0, split, () => {
    brush.fill([[-1.1, -0.1], [1.1, -0.1], [1.1, to + 0.1], [-1.1, to + 0.1]], blue);
    brush.threads(150, random, () => {
      const at = random() * 2 - 1, y = random() * to, long = 0.03 + random() * 0.12;
      return brush.path([[at, y], [at + (random() - 0.5) * 0.05, y + long]]);
    });
    for (const flip of [(at: Point) => at, mirror]) {
      const path = (points: Point[], closed?: boolean) => brush.path(points.map(flip), closed);
      // Creases where the leather bends, over the heel.
      for (const [x, y, wide, lean] of [[0.86, 0.204, 0.3, 0.012], [0.7, 0.192, 0.34, 0.017], [0.82, 0.18, 0.32, 0.013], [0.62, 0.171, 0.28, 0.019], [0.8, 0.163, 0.24, 0.011]] as const) {
        const crease = path(bow([[x - wide / 2, y - lean], [x, y - 0.002], [x + wide / 2, y + lean]]));
        brush.shade(undefined, crease, 'rgb(3 3 32 / 0.3)', 9, 5);
        art.height.strokeStyle = 'rgb(96 96 96 / 0.12)', art.height.lineCap = 'round';
        for (const width of [15, 12, 9, 6, 3]) art.height.lineWidth = width, art.height.stroke(crease);
      }
      // The seams round the heel's cup, and up the back.
      art.seam(path(bow([[1, 0.142], [0.86, 0.127], [0.71, 0.086], [0.61, 0.036], [0.575, 0]])), 0.75, 1.6);
      art.seam(path([[1, 0.48], [1, 0.142]]), 0.8, 2.4);
      // Dark cloth above the gold, with a thin edge.
      brush.fill(path([...TOP, [1, to + 0.02], [TOP[0]![0], to + 0.02]], true), css(hose(dyes)));
      art.piping(path([[0.3, 0.5395], [0.36, 0.5362], [0.52, 0.5256], [0.64, 0.5182], [0.75, 0.5153], [1, 0.5153]]), css(HERO.gold), 2.4);
      brush.under(TOP.map(flip), 0.0034);
    }

    // The ivory down the front, with a notch at its foot.
    const low = SIDE.findIndex(([, y]) => y < NOTCH[0]![1]), edge = SIDE.slice(0, low), foot = across(NOTCH);
    const shin = brush.fill([[-0.3, to + 0.02], [0.3, to + 0.02], ...edge, ...foot, ...edge.map(mirror).reverse()], css(HERO.ivory));
    for (const flip of [(at: Point) => at, mirror]) {
      brush.shade(shin, brush.path(edge.map(flip)), dusk(0.42), 14, 7);
      for (const [x, y, wide, drop] of [[0.2, 0.47, 0.14, 0.03], [0.17, 0.43, 0.15, 0.036], [0.2, 0.395, 0.13, 0.028]] as const) brush.shade(shin, brush.path(bow([[x - wide / 2, y - drop / 2], [x, y + 0.004], [x + wide / 2, y + drop / 2]]).map(flip)), dusk(0.3), 8, 4);
      brush.under(edge.map(flip), 0.0034);
      // The picture is drawn out wide over the foot.
      brush.under([...SIDE.slice(low - 1), ...HEEL].map(flip), 0.0016);
    }
    brush.shade(shin, brush.path([[-0.3, to + 0.004], [0.3, to + 0.004]]), dusk(0.75), 26, 20);
    brush.shade(shin, brush.path(foot), dusk(0.45), 9, 5);
    brush.under(foot, 0.0022);
  });

  flat.within(split, W - split, () => {
    flat.fill([[0, 0], [1, 0], [1, 1], [0, 1]], blue);
    // The guard and the wings are darker below, where they go into the boot, and along their gold.
    const middle = (guard.left + guard.right) / 2;
    flat.shade(undefined, flat.path([[guard.left, guard.low], [guard.right, guard.low]]), 'rgb(4 4 34 / 0.8)', 40, 24);
    flat.shade(undefined, flat.path([[middle, guard.low], [middle, guard.high]]), 'rgb(84 104 235 / 0.3)', 16, 6);
    flat.under([...rim.slice(1).reverse().map(([u, v]): Point => [guard.left + guard.right - u, v]), ...rim], 0.0034);
    for (const wing of wings) {
      flat.shade(undefined, flat.path([[wing.left, wing.low], [wing.right, wing.low]]), 'rgb(4 4 34 / 0.75)', 30, 20);
      flat.under(([[0, 0], [0, 1], [1, 1], [1, 0]] as Point[]).map((at) => inside(wing, at)), 0.0026);
    }
    // What the emblem lies on is a little brighter, and darker along its frame and round the star.
    const plate = flat.fill(([[0.5, 1], [1, 0.5], [0.5, 0], [0, 0.5]] as Point[]).map((at) => inside(emblem, at)), css(new THREE.Color(deep(dyes)).lerp(new THREE.Color(dyes.blue), 0.6).getHex()));
    flat.shade(plate, flat.path(([[0.5, 0.84], [0.84, 0.5], [0.5, 0.16], [0.16, 0.5]] as Point[]).map((at) => inside(emblem, at)), true), 'rgb(4 4 34 / 0.8)', 7, 4);
    const patch = ([u, v]: Point, color: string) => flat.fill([[u - 0.04, v - 0.04], [u + 0.04, v - 0.04], [u + 0.04, v + 0.04], [u - 0.04, v + 0.04]], color);
    patch(places.heel, css(new THREE.Color(deep(dyes)).lerp(new THREE.Color(SILVER), 0.04).getHex())), patch(places.sole, '#82828c'), patch(places.welt, '#4d4650'), patch(places.gold, css(HERO.gold));
  });
}

/** The same for every Kestrel, and one picture for each set of dyes. */
const pictures = new Map<number, THREE.Texture>();
let seams: THREE.Texture | undefined;
export function bootLeather(body: Body, dyes: Dyes): THREE.MeshStandardMaterial {
  let map = pictures.get(dyes.blue);
  if (!map) {
    const art = new Needlework(W, H);
    paint(art, body.size.boots, dyes);
    pictures.set(dyes.blue, (map = keep(art.picture())));
    seams ??= keep(art.facing(6));
  }
  return surface(0xffffff, { map, facing: seams, roughness: 0.5, rim: 0.1, doubleSided: true, outward: true, inside: 0.3 });
}

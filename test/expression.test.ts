import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import bodyData from '../src/assets/body/body.bin?inline';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { Expression, type LookId, type Mood } from '../src/render/expression';
import { UNIT } from '../src/render/face';
import { kestrelLooks, kestrelMouth } from '../src/render/kestrelLooks';
import type { Edges } from '../src/render/mouth';
import { Lids, tuskLooks, tuskMouth } from '../src/render/tuskLooks';

const body = new Body(new THREE.Group(), bodyData), { eyes: level, held } = body.size.head;

const LOOK_IDS: LookId[] = ['smirk', 'stare', 'wince', 'cry', 'blink', 'shout'];

function start() {
  const mouth = kestrelMouth(body), face = new THREE.Mesh(body.geometry('head')), lashes = new THREE.Mesh(body.geometry('lashes'));
  const expression = new Expression(kestrelLooks({ face, lashes, mouth }, { eyes: level, held }), mouth);
  /** Lets time pass, and returns how strongly each look was shown at most. They run about unless told otherwise, so they don't blink. */
  const seconds = (time: number, mood: Partial<Mood> = {}, straining = false, crying = 0, calling = 0) => {
    const most = { smirk: 0, stare: 0, wince: 0, cry: 0, blink: 0, shout: 0 };
    for (let t = 0; t < time; t += 1 / 60) {
      expression.update({ charge: 0, over: 0, health: 100, grounded: true, vel: { x: 0, z: 8 }, ...mood }, 1 / 60, { straining, crying, calling });
      for (const id of LOOK_IDS) most[id] = Math.max(most[id], shown(id));
    }
    return most;
  };
  const shown = (id: LookId) => face.morphTargetInfluences![face.morphTargetDictionary![id]!]!;
  return { expression, face, lashes, mouth, seconds, shown };
}
const STILL = { vel: { x: 0, z: 0 } };

/** Where a point is while a look is shown this strongly: her right, up and forwards. */
function place(geometry: THREE.BufferGeometry, i: number, look = 0, share = 0): [number, number, number] {
  const at = geometry.getAttribute('position'), by = geometry.morphAttributes.position![look]!;
  return [(at.getX(i) + share * by.getX(i)) / UNIT, (at.getY(i) + share * by.getY(i) - level) / UNIT, (held - at.getZ(i) - share * by.getZ(i)) / UNIT];
}

describe('what her face shows', () => {
  it('is nothing until something happens, and nothing again afterwards', () => {
    const { expression, seconds, shown } = start();
    seconds(1);
    expect(LOOK_IDS.map(shown)).toEqual([0, 0, 0, 0, 0, 0]);
    expression.fire(0, false);
    seconds(0.3, { health: 60 });
    seconds(0.5, { charge: 1, health: 60 });
    expression.fire(1, true);
    seconds(4, { health: 60 });
    expect(LOOK_IDS.map(shown)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('smirks after quick shots, and not after charged ones', () => {
    const { expression, seconds, shown } = start();
    seconds(0.1);
    expression.fire(0, false);
    seconds(0.15);
    expect(shown('smirk')).toBeGreaterThan(0.9);
    seconds(3);
    expression.fire(1, false);
    seconds(0.15);
    expect(shown('smirk')).toBe(0);
  });

  it('shouts with charged shots, wider the fuller they are, and longest with the strongest', () => {
    const [half, full, gold] = ([[0.5, false], [1, false], [1, true]] as const).map(([charge, strongest]) => {
      const { expression, mouth, seconds, shown } = start();
      seconds(0.1);
      expect(mouth.visible).toBe(false);
      expression.fire(charge, strongest);
      const { shout: wide } = seconds(0.12);
      expect(mouth.visible).toBe(true);
      let long = 0.12;
      while (shown('shout') > 0.3) long += (seconds(1 / 60), 1 / 60);
      seconds(2);
      expect(shown('shout')).toBe(0);
      expect(mouth.visible).toBe(false);
      return { wide, long };
    }) as [{ wide: number; long: number }, { wide: number; long: number }, { wide: number; long: number }];
    expect(half.wide).toBeGreaterThan(0.4);
    expect(full.wide).toBeGreaterThan(half.wide + 0.2);
    expect(gold.wide).toBeGreaterThan(0.95);
    expect(gold.long).toBeGreaterThan(full.long + 0.3);
    expect(gold.long).toBeLessThan(1);
  });

  it('parts her lips a little for as long as her voice strains, and no longer', () => {
    const { expression, mouth, seconds, shown } = start();
    seconds(0.5, { charge: 0.6 });
    expect(mouth.visible).toBe(false);
    const { shout: wide } = seconds(0.6, { charge: 0.8 }, true);
    expect(mouth.visible).toBe(true);
    expect(wide).toBeGreaterThan(0.25);
    expect(wide).toBeLessThan(0.35);
    // The stare goes on around it.
    expect(shown('stare')).toBeGreaterThan(0.3);
    seconds(0.8, { charge: 1 });
    expect(mouth.visible).toBe(false);
    // The shout at the end goes further, from wherever the strain has got to.
    seconds(0.2, { charge: 1 }, true);
    expression.fire(1, true);
    expect(seconds(0.12).shout).toBeGreaterThan(0.95);
  });

  it('opens her mouth for as long as she can be heard crying out, with her eyes shut', () => {
    const { mouth, seconds, shown } = start();
    seconds(0.2);
    // A hit that she makes no sound for leaves her mouth shut.
    seconds(0.2, { health: 80 });
    expect(mouth.visible).toBe(false);
    seconds(0.15, { health: 50 }, false, 0.8);
    expect(mouth.visible).toBe(true);
    expect(shown('cry')).toBeGreaterThan(0.75);
    // A long cry goes on after the wince would have ended.
    seconds(0.6, { health: 50 }, false, 0.5);
    expect(shown('cry') + shown('wince')).toBeGreaterThan(0.85);
    seconds(0.25, { health: 50 });
    expect(mouth.visible).toBe(false);
    // She is heard as she is beaten too.
    seconds(0.1, { health: 0 }, false, 1);
    expect(shown('cry')).toBeGreaterThan(0.9);
    seconds(0.5, { health: 0 });
    expect(mouth.visible).toBe(false);
    expect(shown('wince')).toBeGreaterThan(0.95);
  });

  it('opens her mouth as she jumps, with her eyes open, and shuts it right after', () => {
    const { mouth, seconds, shown } = start();
    seconds(0.2);
    const { shout: wide, cry, wince } = seconds(0.1, { grounded: false }, false, 0, 0.6);
    expect(mouth.visible).toBe(true);
    expect(wide).toBeGreaterThan(0.55);
    expect(wide).toBeLessThan(0.61);
    expect([cry, wince]).toEqual([0, 0]);
    seconds(0.2, { grounded: false });
    expect(shown('shout')).toBeLessThan(0.1);
    seconds(0.5, { grounded: false });
    expect(mouth.visible).toBe(false);
  });

  it('never shows more than one look in full', () => {
    const { expression, seconds, shown } = start();
    for (let i = 0; i < 200; i++) {
      if (i % 9 === 0) expression.fire((i % 4) / 3, i % 5 === 0);
      seconds(1 / 60, { charge: (i % 50) / 50, health: 100 - (i % 60) }, i % 70 < 30, i % 25 < 9 ? 0.9 : 0);
      expect(LOOK_IDS.reduce((sum, id) => sum + shown(id), 0)).toBeLessThanOrEqual(1.0001);
    }
  });

  it('stares harder the longer a charge builds, and hardest at gold', () => {
    const { seconds, shown } = start();
    seconds(0.6, { charge: 0.4 });
    const some = shown('stare');
    seconds(0.6, { charge: 1 });
    const full = shown('stare');
    seconds(0.8, { charge: 1, over: 1 });
    expect(some).toBeGreaterThan(0.05);
    expect(full).toBeGreaterThan(some + 0.2);
    expect(shown('stare')).toBeGreaterThan(full + 0.3);
  });

  it('winces when she is hurt, whatever else she does, and not when she is healed', () => {
    const { expression, seconds, shown } = start();
    seconds(1, { charge: 1, health: 50 });
    expression.fire(0, false);
    seconds(0.15, { charge: 1, health: 10 });
    expect(shown('wince')).toBeGreaterThan(0.9);
    expect(shown('stare') + shown('smirk')).toBeLessThan(0.1);
    seconds(3, { health: 10 });
    seconds(0.1, { health: 100 });
    expect(shown('wince')).toBe(0);
  });

  it('winces more at a hard hit than at a light one', () => {
    const light = start(), hard = start();
    for (const { seconds } of [light, hard]) seconds(0.1);
    light.seconds(0.12, { health: 97 });
    hard.seconds(0.12, { health: 50 });
    expect(hard.shown('wince')).toBeGreaterThan(light.shown('wince') + 0.2);
  });
});

describe('blinking', () => {
  it('happens every few seconds while standing still, and is over quickly', () => {
    const { seconds, shown } = start();
    let blinks = 0, shut = 0, before = 0;
    for (let i = 0; i < 60 * 60; i++) {
      seconds(1 / 120, STILL);
      if (shown('blink') > 0.5 && before <= 0.5) blinks++;
      if (shown('blink') > 0.5) shut++;
      before = shown('blink');
    }
    expect(blinks).toBeGreaterThan(8);
    expect(blinks).toBeLessThan(40);
    expect(shut / blinks).toBeLessThan(10);
  });

  it('does not happen on the move, in the air, while charging or while hurt', () => {
    for (const mood of [{}, { ...STILL, grounded: false }, { ...STILL, charge: 0.5 }, { ...STILL, health: 0 }]) expect(start().seconds(20, mood).blink).toBe(0);
  });

  it('shuts the eyes all the way', () => {
    const { face: { geometry } } = start(), blink = LOOK_IDS.indexOf('blink');
    // The middle of the upper and of the lower edge of her right eye.
    const [upper, lower] = [4.6, -8].map((height) => {
      let best = Infinity, found = 0;
      for (let i = 0; i < geometry.getAttribute('position').count; i++) {
        const [x, y, z] = place(geometry, i), d = Math.hypot(x - 40, y - height);
        if (z > 118 && d < best) [best, found] = [d, i];
      }
      return place(geometry, found, blink, 1)[1];
    });
    expect(Math.abs(upper! - lower!)).toBeLessThan(1);
  });
});

describe("Tusk's face", () => {
  const tusk = new Body(new THREE.Group(), tuskData), mouth = tuskMouth(tusk);
  const worn = new Map(['flesh', 'fur', 'horn'].map((name) => [name, new THREE.Mesh(tusk.geometry(name))]));
  const parts = tuskLooks(worn, mouth), flesh = parts[0]!;

  it('moves nothing below his neck', () => {
    for (const { geometry } of parts) for (const by of geometry.morphAttributes.position!) for (let i = 0; i < by.count; i++) {
      if (geometry.getAttribute('position').getY(i) < 1.42) expect(Math.hypot(by.getX(i), by.getY(i), by.getZ(i))).toBe(0);
    }
  });

  it('lays his ears back when he is hurt, and leaves his earring where it hangs', () => {
    const at = flesh.geometry.getAttribute('position'), by = flesh.geometry.morphAttributes.position![flesh.morphTargetDictionary!.wince!]!;
    let tip = 0;
    for (let i = 0; i < at.count; i++) if (at.getY(i) > at.getY(tip)) tip = i;
    expect(by.getZ(tip)).toBeGreaterThan(0.03);
    expect(by.getY(tip)).toBeLessThan(-0.05);
    for (let i = 0; i < at.count; i++) if (Math.hypot(at.getX(i) + 0.13, at.getY(i) - 1.73, at.getZ(i) + 0.1) < 0.012) expect(Math.hypot(by.getX(i), by.getY(i), by.getZ(i))).toBeLessThan(0.012);
  });

  it('turns his lids down over his eyes', () => {
    const lids = new Lids(flesh), look = { smirk: 0, stare: 0, wince: 0, blink: 0, shout: 0 };
    const edge = () => lids.mesh.rotation.x;
    const open = edge();
    lids.show({ ...look, stare: 1 });
    const stare = edge();
    lids.show({ ...look, blink: 1 });
    expect(open).toBeGreaterThan(stare);
    expect(stare).toBeGreaterThan(0);
    expect(edge()).toBeLessThan(-0.4);
  });
});

describe('mouths', () => {
  const hunters = {
    kestrel: () => start().face,
    tusk: () => {
      const tusk = new Body(new THREE.Group(), tuskData), mouth = tuskMouth(tusk);
      const worn = new Map(['flesh', 'fur', 'horn'].map((name) => [name, new THREE.Mesh(tusk.geometry(name))]));
      return tuskLooks(worn, mouth)[0]!;
    },
  };
  for (const [name, make] of Object.entries(hunters)) {
    const face = make(), { geometry } = face, { seam } = geometry.userData.edges as Edges, at = geometry.getAttribute('position');
    /** How far a look moves the two lips apart at a place along them, in metres. */
    const apart = (look: LookId, [upper, lower]: [number, number]) => {
      const by = geometry.morphAttributes.position![face.morphTargetDictionary![look]!]!;
      return Math.hypot(by.getX(upper) - by.getX(lower), by.getY(upper) - by.getY(lower), by.getZ(upper) - by.getZ(lower));
    };

    it(`of ${name} are cut from corner to corner, and closed at rest and in every look but a shout or a cry`, () => {
      expect(seam.length).toBeGreaterThan(30);
      expect(at.getX(seam[0]![0])).toBeCloseTo(-at.getX(seam.at(-1)![0]), 2);
      for (const pair of seam) {
        for (const shape of ['position', 'normal']) {
          const all = geometry.getAttribute(shape);
          for (let k = 0; k < 3; k++) expect(all.getComponent(pair[0], k)).toBe(all.getComponent(pair[1], k));
        }
        for (const look of Object.keys(face.morphTargetDictionary!) as LookId[]) if (look !== 'shout' && look !== 'cry') expect(apart(look, pair)).toBe(0);
      }
    });

    it(`of ${name} open in the middle and stay shut at the corners`, () => {
      const middle = seam.reduce((a, b) => (Math.abs(at.getX(b[0])) < Math.abs(at.getX(a[0])) ? b : a)), wide = Math.abs(at.getX(seam[0]![0])) * 2;
      expect(apart('shout', middle)).toBeGreaterThan(wide * 0.2);
      for (const pair of [seam[0]!, seam.at(-1)!]) expect(apart('shout', pair)).toBe(0);
    });
  }
});

describe('the shapes of the looks', () => {
  const { face, lashes } = start(), eyes = body.geometry('eyes').getAttribute('position');
  /** How far forward the eye is at a place, taken from its nearest point. */
  const eyeAt = (x: number, y: number) => {
    let best = Infinity, forward = 0;
    for (let i = 0; i < eyes.count; i++) {
      const d = (eyes.getX(i) / UNIT - x) ** 2 + ((eyes.getY(i) - level) / UNIT - y) ** 2;
      if (d < best) [best, forward] = [d, (held - eyes.getZ(i)) / UNIT];
    }
    return best < 2 ? forward : -Infinity;
  };

  it('leave the back of her head and her neck alone', () => {
    const { geometry } = face;
    LOOK_IDS.forEach((id, look) => {
      const by = geometry.morphAttributes.position![look]!;
      for (let i = 0; i < by.count; i++) {
        const [, y, z] = place(geometry, i);
        // Her jaw reaches back to her ears, and pulls at the skin under it.
        if (y > 62 || (id === 'shout' || id === 'cry' ? z < 4 || y < -118 : z < 50)) expect(by.getX(i) ** 2 + by.getY(i) ** 2 + by.getZ(i) ** 2).toBe(0);
      }
    });
  });

  it('swing her whole jaw down from below her ears for a shout, and not only her chin', () => {
    const shout = LOOK_IDS.indexOf('shout'), { geometry } = face;
    const points = Array.from({ length: geometry.getAttribute('position').count }, (_, i) => new THREE.Vector3(...place(geometry, i))), corners = geometry.getIndex()!.array;
    /** The place on her skin that is nearest to another, at rest and with her mouth open. It can lie anywhere on a triangle. */
    const both = (x: number, y: number, z: number) => {
      const aim = new THREE.Vector3(x, y, z), triangle = new THREE.Triangle(), at = new THREE.Vector3(), found = new THREE.Vector3(), share = new THREE.Vector3();
      let best = Infinity, first = 0;
      for (let i = 0; i < corners.length; i += 3) {
        triangle.set(points[corners[i]!]!, points[corners[i + 1]!]!, points[corners[i + 2]!]!).closestPointToPoint(aim, at);
        const d = at.distanceTo(aim);
        if (d >= best) continue;
        [best, first] = [d, i];
        triangle.getBarycoord(found.copy(at), share);
      }
      expect(best).toBeLessThan(5);
      const open = [0, 1, 2].map((k) => place(geometry, corners[first + k]!, shout, 1)), [u, v, w] = share.toArray();
      return [found.toArray(), [0, 1, 2].map((k) => open[0]![k]! * u + open[1]![k]! * v + open[2]![k]! * w)] as const;
    };
    const chin = both(0, -88, 122), side = both(36, -74, 72), corner = both(42, -64, 40), cheek = both(62, -14, 72);
    const [front, half, back, still] = [chin, side, corner, cheek].map(([rest, open]) => rest[1] - open[1]!) as [number, number, number, number];
    expect(front).toBeGreaterThan(12);
    expect(half).toBeGreaterThan(front * 0.4);
    expect(half).toBeLessThan(front * 0.7);
    expect(back).toBeGreaterThan(2);
    expect(Math.abs(still)).toBeLessThan(0.5);
    // Bone keeps its length.
    const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
    for (const place of [side, corner]) expect(Math.abs(apart(chin[0], place[0]) - apart(chin[1], place[1]))).toBeLessThan(1.5);
  });

  it('keep the lids in front of the eyes, also halfway', () => {
    const { geometry } = face, count = geometry.getAttribute('position').count;
    // Points of the lids, without the rim that runs back behind their edge.
    const lids = Array.from({ length: count }, (_, i) => i).filter((i) => {
      const [x, y, z] = place(geometry, i);
      return Math.abs(x) > 19 && Math.abs(x) < 55 && Math.abs(y) < 12 && z > eyeAt(x, y);
    });
    expect(lids.length).toBeGreaterThan(200);
    let least = Infinity;
    LOOK_IDS.forEach((_, look) => {
      for (const share of [0.5, 1]) for (const i of lids) {
        const [x, y, z] = place(geometry, i, look, share);
        least = Math.min(least, z - eyeAt(x, y));
      }
    });
    expect(least).toBeGreaterThan(0);
  });

  it('move the line on the lid along with the edge of the lid', () => {
    const wince = LOOK_IDS.indexOf('wince'), { geometry } = face;
    // The middle of the upper edge, on the lid and in the line painted along it.
    const middle = (shape: THREE.BufferGeometry) => {
      let best = Infinity, found = 0;
      for (let i = 0; i < shape.getAttribute('position').count; i++) {
        const [x, y, z] = place(shape, i), d = Math.hypot(x - 40, y - 4.6);
        if (z > 118 && d < best) [best, found] = [d, i];
      }
      return found;
    };
    const lid = middle(geometry), line = middle(lashes.geometry);
    const down = place(geometry, lid)[1] - place(geometry, lid, wince, 1)[1];
    expect(down).toBeGreaterThan(4);
    expect(place(lashes.geometry, line)[1] - place(lashes.geometry, line, wince, 1)[1]).toBeCloseTo(down, 0);
  });
});

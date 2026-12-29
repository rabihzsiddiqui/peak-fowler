import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import kestrelData from '../src/assets/body/body.bin?inline';
import tuskData from '../src/assets/tusk/tusk.bin?inline';
import { Body } from '../src/render/body';
import { hang, Sheet } from '../src/render/fabric';
import { looksDown, OwnView } from '../src/render/ownView';
import { reveal, Sight, LAYERS } from '../src/render/sight';
import { arena, mews } from '../src/sim/room';

function wear(data: string, parts: string[]) {
  const group = new THREE.Group(), body = new Body(group, data);
  const worn = Object.fromEntries(parts.map((name) => [name, body.wear(body.geometry(name), new THREE.MeshBasicMaterial())]));
  return { group, body, worn };
}
const HUNTERS = [['Kestrel', kestrelData, ['head', 'eyes', 'lashes'], ['skin', 'bodice', 'boots']], ['Tusk', tuskData, ['eyes'], ['flesh', 'fur', 'gold', 'horn', 'leather']]] as const;

describe('your own body', () => {
  it.each(HUNTERS)('leaves out what would be in the way of %s, and nothing else', (_, data, away, kept) => {
    const { group, body, worn } = wear(data, [...away, ...kept]);
    const hat = new THREE.Mesh(), ring = new THREE.Mesh(), belt = new THREE.Mesh();
    body.bones.get('head')!.add(hat);
    body.bones.get('hand_r')!.add(ring);
    body.bones.get('pelvis')!.add(belt);
    const own = new OwnView(body, group);
    for (const name of away) expect(own.hides(worn[name]!)).toBe(true);
    for (const name of kept) expect(own.hides(worn[name]!)).toBe(false);
    expect([hat, ring, belt].map((part) => own.hides(part))).toEqual([true, true, false]);
  });

  it.each(HUNTERS)('folds away the head and the casting arm of %s, down to the fingertips', (_, data) => {
    const { group, body } = wear(data, []), { uFolded, uHead } = new OwnView(body, group).uniforms;
    const folded = [...body.bones.keys()].filter((name) => {
      const i = body.number(name), { x, y } = uFolded.value;
      return Math.floor((i < 32 ? x : y) / 2 ** (i % 32)) % 2 === 1;
    });
    expect(folded).toContain('head');
    expect(folded).toContain('index_03_r');
    expect(uHead.value).toBe(body.number('head'));
    // The free arm, the chest and both legs stay.
    for (const name of folded) expect(name === 'head' || (name.endsWith('_r') && !/clavicle|thigh|calf|foot|ball|mantle/.test(name))).toBe(true);
    expect(folded.length).toBe(1 + [...body.bones.keys()].filter((name) => /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky).*_r$/.test(name)).length);
  });

  it('leaves cloth whole, which hangs from threads and not from bones', () => {
    const { group, body, worn } = wear(kestrelData, ['bodice']), own = new OwnView(body, group);
    const sheet = new Sheet({
      columns: 20, rows: 12, closed: true, air: 0.7, lift: 0.3, body: () => 0,
      surface: (column, row, out) => out.set(Math.sin(column), 1 - row * 0.05, Math.cos(column)),
      outwards: (column, out) => out.set(Math.sin(column), 0, Math.cos(column)),
    });
    const skirt = own.drawing(hang(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), sheet.threads)), bodice = own.drawing(worn.bodice!);
    expect(bodice.uFolded.value.length()).toBeGreaterThan(0);
    expect(skirt.uFolded.value.length()).toBe(0);
    // A surface can be shared with something that doesn't bend, such as Tusk's hide with his eyelids. It still has to fold.
    expect(own.drawing(new THREE.Mesh()).uFolded.value.length()).toBeGreaterThan(0);
    // Both come into view together all the same.
    own.look(80);
    expect([skirt.uOwn.value, skirt.uOwnEdge.value]).toEqual([bodice.uOwn.value, bodice.uOwnEdge.value]);
    expect(skirt.uOwn.value).toBe(1);
  });

  it.each(HUNTERS)('gives both hands of %s, and only those, another colour where it is asked to', (_, data, away, kept) => {
    const { group, body, worn } = wear(data, [...away, ...kept]), own = new OwnView(body, group), [bare, other] = kept.map((name) => worn[name]!);
    own.tintHands(bare!, new THREE.Color(0.5, 0.4, 0.3));
    expect(own.drawing(bare!).uHandTint.value.toArray()).toEqual([0.5, 0.4, 0.3]);
    expect(own.drawing(other!).uHandTint.value.toArray()).toEqual([1, 1, 1]);
    const { x, y } = own.uniforms.uHands.value, hands = [...body.bones.keys()].filter((name) => Math.floor((body.number(name) < 32 ? x : y) / 2 ** (body.number(name) % 32)) % 2 === 1);
    expect(hands.sort()).toEqual([...body.bones.keys()].filter((name) => /^(hand|thumb|index|middle|ring|pinky)/.test(name)).sort());
  });

  it('comes into view from the ground up as you look further down', () => {
    const { group, body } = wear(kestrelData, []), own = new OwnView(body, group), { uOwn, uOwnEdge } = own.uniforms;
    // Looking straight ahead, a view of 68 degrees reaches 34 below the horizon, and 42.5 on an upright phone.
    for (const hunter of ['kestrel', 'tusk'] as const) expect([34, 42.5, 80].map((reach) => looksDown(reach, hunter))).toEqual([false, false, true]);
    const edges = [55, 65, 75, 90, 110].map((reach) => (own.look(reach), THREE.MathUtils.radToDeg(uOwnEdge.value)));
    edges.slice(1).forEach((edge, i) => expect(edge).toBeLessThan(edges[i]!));
    // The first of it is at the lower edge of the picture, so nothing pops up in the middle.
    expect(edges[0]).toBeGreaterThan(35);
    expect(uOwn.value).toBe(1);
    own.look();
    expect(uOwn.value).toBe(0);
  });

  it('keeps the shadow of what is left out, unless you stand in the shade', () => {
    const { group, body, worn } = wear(kestrelData, ['head', 'bodice', 'eyes']), own = new OwnView(body, group);
    worn.head!.castShadow = worn.bodice!.castShadow = true;
    const layers = () => ['head', 'bodice', 'eyes'].map((name) => Object.keys(LAYERS).find((key) => worn[name]!.layers.isEnabled(LAYERS[key as keyof typeof LAYERS])));
    reveal(group, 'seen', own);
    expect(layers()).toEqual(['shade', 'seen', 'none']);
    reveal(group, 'bare', own);
    expect(layers()).toEqual(['none', 'bare', 'none']);
    reveal(group, 'seen');
    expect(layers()).toEqual(['seen', 'seen', 'seen']);
  });
});

describe('your own shadow', () => {
  const NIGHT = new THREE.Vector3(9, 11, -13).normalize(), DUSK = new THREE.Vector3(6, 8, -14).normalize();
  const looking = (sight: Sight, { x, y, z }: { x: number; y: number; z: number }, yaw: number, pitch: number) => {
    const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 400);
    camera.position.set(x, y + 1.6, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    sight.look(camera);
    return sight.shaded({ x, y, z });
  };
  /** The way you look with the light behind you. */
  const away = Math.atan2(NIGHT.x, NIGHT.z);

  it('is there with the moon behind you, and not with the moon ahead', () => {
    const sight = new Sight(arena, NIGHT), here = { x: 5, y: 0, z: 14 };
    expect(looking(sight, here, away, -0.6)).toBe(true);
    expect(looking(sight, here, away + Math.PI, -0.1)).toBe(false);
  });

  it('is not there in the shade of a wall', () => {
    const sight = new Sight(mews, DUSK), { max } = mews.solids[0]!;
    const deep = { x: 0, y: 0, z: 0 };
    let found = 0;
    for (deep.x = -max.x + 2; deep.x < max.x - 2; deep.x += 1.5) {
      for (deep.z = -max.z + 2; deep.z < max.z - 2; deep.z += 1.5) {
        looking(sight, deep, 0, -1.2);
        if (sight.lit(deep)) continue;
        found++;
        for (const yaw of [0, 1.6, 3.1, 4.7]) expect(looking(sight, deep, yaw, -1.2)).toBe(false);
      }
    }
    expect(found).toBeGreaterThan(20);
  });
});

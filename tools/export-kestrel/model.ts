import * as THREE from 'three';
import type { Body } from '../../src/render/body';
import type { Sheet } from '../../src/render/fabric';
import { gemstone } from '../../src/render/gem';
import { Hero } from '../../src/render/hero';
import { HOLDERS } from '../../src/render/skirt';

/*
 * Kestrel as she stands at rest, in plain meshes on one skeleton. In the game her hair hangs from a bone, her skirt and cape
 * bend with simulated cloth, and her head is drawn larger than it is stored. Here all of that is worked into the points, so that
 * nothing depends on the game any more.
 *
 * The game has her facing -z. Files of this kind have people facing +z, so everything is turned half way round.
 */

const { smoothstep, lerp } = THREE.MathUtils;

/** Turns a place or a direction half way round. */
export const about = (v: THREE.Vector3) => v.set(-v.x, v.y, -v.z);

type Weights = [bone: string, share: number][];

/** How a point gets to where it is at rest, and which bones it goes with from there. The place is in the game's space. */
type Skinning = (point: number) => { matrix: THREE.Matrix4; weights: (at: THREE.Vector3) => Weights };


/** The skirt hangs from her hips, and goes along with the thighs further down. */
function skirtWeights({ x, y }: THREE.Vector3): Weights {
  const thigh = 0.8 * smoothstep(1 - y, 0.02, 0.3), right = smoothstep(x, -0.1, 0.1);
  return [['pelvis', 1 - thigh], ['thigh_l', thigh * (1 - right)], ['thigh_r', thigh * right]];
}

/** Points that are moved by several matrices at once, as a graphics card does it. */
function blended(geometry: THREE.BufferGeometry, matrixOf: (bone: number, out: THREE.Matrix4) => THREE.Matrix4) {
  const bones = geometry.getAttribute('skinIndex'), shares = geometry.getAttribute('skinWeight'), one = new THREE.Matrix4();
  return (point: number) => {
    const sum = new THREE.Matrix4().multiplyScalar(0), list: [bone: number, share: number][] = [];
    for (let k = 0; k < 4; k++) {
      const bone = bones.getComponent(point, k), share = shares.getComponent(point, k);
      if (!share) continue;
      matrixOf(bone, one).elements.forEach((e, i) => (sum.elements[i]! += e * share));
      list.push([bone, share]);
    }
    return { matrix: sum, list };
  };
}

/** Groups of points that hang together. Pieces that were merged into one mesh come apart again, in the order they were made. */
function pieces(geometry: THREE.BufferGeometry): number[][] {
  const parent = Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i), index = geometry.getIndex()!;
  const top = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const join = (a: number, b: number) => {
    const [low, high] = [top(a), top(b)].sort((x, y) => x - y) as [number, number];
    parent[high] = low;
  };
  for (let i = 0; i < index.count; i += 3) join(index.getX(i), index.getX(i + 1)), join(index.getX(i), index.getX(i + 2));
  const groups = new Map<number, number[]>();
  parent.forEach((_, i) => groups.set(top(i), [...(groups.get(top(i)) ?? []), i]));
  return [...groups.values()];
}

/** Pieces whose numbers lie between each other's were cut from one panel, and stay together. */
function panelsOf(geometry: THREE.BufferGeometry): number[][] {
  const panels: number[][] = [];
  let last = -1;
  for (const points of pieces(geometry)) {
    if (points[0]! < last) panels.at(-1)!.push(...points);
    else panels.push(points);
    last = Math.max(last, points.at(-1)!);
  }
  return panels;
}

/** A copy of some of a shape's points and the triangles between them. */
function only(geometry: THREE.BufferGeometry, points: number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), place = new Map(points.map((point, i) => [point, i])), index = geometry.getIndex()!;
  const take = (from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    const size = from.itemSize, values = new Float32Array(points.length * size);
    points.forEach((point, i) => { for (let k = 0; k < size; k++) values[i * size + k] = from.getComponent(point, k); });
    return Object.assign(new THREE.BufferAttribute(values, size), { name: from.name });
  };
  for (const [name, attribute] of Object.entries(geometry.attributes)) out.setAttribute(name, take(attribute));
  for (const [name, list] of Object.entries(geometry.morphAttributes)) out.morphAttributes[name as 'position'] = list!.map(take) as THREE.BufferAttribute[];
  out.morphTargetsRelative = geometry.morphTargetsRelative;
  out.setIndex(Array.from(index.array).map((i) => place.get(i)).filter((i) => i !== undefined));
  return out;
}

// ---- Cloth as bones, for games that don't simulate any ----

/** Which points of the moving cloth become bones, in steps across and up. Those between them would hardly be missed. */
const KEPT = {
  skirt: { hangs: 'pelvis', columns: Array.from({ length: 12 }, (_, i) => i * 2), rows: [0, 1, 2, 3, 5, 7] },
  cape: { hangs: 'spine_03', columns: [0, 1, 3, 4, 6, 7], rows: [0, 2, 3, 4, 6, 8] },
};
type Garment = keyof typeof KEPT;

/** One point of the cloth as a bone. */
export interface Thread {
  bone: string;
  garment: Garment;
  /** Its number in the game's cloth. */
  point: number;
  /** Where it is at rest and which way it is turned there, in the game's space. */
  rest: THREE.Matrix4;
  /** From the bone it hangs from to there. */
  hangs: THREE.Matrix4;
}
const HALF_TURN = new THREE.Matrix4().makeRotationY(Math.PI);
/** The same matrix after everything was turned half way round. */
const aboutAll = (m: THREE.Matrix4) => m.premultiply(HALF_TURN).multiply(HALF_TURN);
/** Where a thread is now, seen from the bone it hangs from. */
export const threadNow = ({ garment, point, rest, hangs }: Thread, hero: Hero) => aboutAll(new THREE.Matrix4().fromArray(hero['outfit'][garment].threads.boneMatrices!, point * 16).premultiply(hangs).multiply(rest));

function threadsOf(body: Body, garment: Garment, sheet: Sheet): Thread[] {
  const { hangs, columns, rows } = KEPT[garment], { columns: all } = sheet.cut;
  return rows.flatMap((row) => columns.map((column) => {
    const point = row * all + column, frame = sheet['frames'].subarray(point * 9, point * 9 + 9), way = (k: number) => new THREE.Vector3().fromArray(frame, k * 3);
    return {
      bone: `${garment}_${String(column + 1).padStart(2, '0')}_${row + 1}`, garment, point,
      rest: new THREE.Matrix4().makeBasis(way(0), way(1), way(2)).setPosition(new THREE.Vector3().fromArray(sheet['rest'], point * 3)),
      hangs: new THREE.Matrix4().makeTranslation(body.rest.get(hangs)!.start.clone().negate()),
    };
  }));
}
/** What the kept points around it take over from a point of the cloth. */
function takenOver(garment: Garment, { cut: { columns: all, closed } }: Sheet, point: number): Weights {
  const { columns, rows } = KEPT[garment], column = point % all, row = (point - column) / all;
  const around = (kept: number[], at: number, wraps: boolean): [number, number][] => {
    const next = kept.findIndex((x) => x >= at), to = next < 0 ? kept[0]! + all : kept[next]!, from = next < 0 ? kept.at(-1)! : to === at ? at : kept[next - 1] ?? kept.at(-1)! - all;
    if (from === to) return [[at, 1]];
    const t = (at - from) / (to - from), inside = (x: number) => (wraps ? (x + all) % all : x);
    return [[inside(from), 1 - t], [inside(to), t]];
  };
  return around(rows, row, false).flatMap(([y, a]) => around(columns, column, closed).map(([x, b]): Weights[number] => [`${garment}_${String(x + 1).padStart(2, '0')}_${y + 1}`, a * b]));
}

/** With `moving` her skirt and cape get bones of their own, which the game's cloth can be written down in. Without, they go along with her body. */
export function buildModel(moving = false): { model: THREE.Group; meshes: THREE.SkinnedMesh[]; bones: THREE.Bone[]; threads: Thread[] } {
  const hero = new Hero();
  const body: Body = hero['body'], outfit = hero['outfit'], figure = hero['figure'];

  // Her clothes settle over her body as it stands at rest.
  const stillness = new THREE.Vector3();
  for (let i = 0; i < 300; i++) {
    hero['still'] = 1 / 60;
    hero['sway'](stillness, 0);
  }
  hero.group.updateMatrixWorld(true);

  // ---- Her skeleton ----
  const root = new THREE.Bone(), bones = [root], number = new Map<string, number>();
  root.name = 'root';
  for (const [name, { start }] of body.rest) {
    const bone = new THREE.Bone(), parent = body.bones.get(name)!.parent!.name;
    bone.name = name;
    bone.position.copy(start);
    if (number.has(parent)) bone.position.sub(body.rest.get(parent)!.start);
    about(bone.position);
    bones[number.get(parent) ?? 0]!.add(bone);
    number.set(name, bones.push(bone) - 1);
  }
  const model = new THREE.Group();
  model.name = 'Kestrel';
  model.add(root);
  model.updateMatrixWorld(true);
  const threads = moving ? (['skirt', 'cape'] as const).flatMap((garment) => threadsOf(body, garment, outfit[garment])) : [];
  for (const { bone: name, garment, rest, hangs } of threads) {
    const bone = new THREE.Bone();
    bone.name = name;
    aboutAll(hangs.clone().multiply(rest)).decompose(bone.position, bone.quaternion, bone.scale);
    bones[number.get(KEPT[garment].hangs)!]!.add(bone);
    number.set(name, bones.push(bone) - 1);
  }
  model.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  // ---- Materials ----
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  /** What a file can say about one of the game's materials. The rest is worked out by the game's own shaders. */
  const plain = (name: string, from: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    const known = materials.get(name);
    if (known) return known;
    const upright = (texture: THREE.Texture | null) => {
      if (!texture) return null;
      const copy = texture.clone();
      copy.flipY = false;
      return copy;
    };
    const { color, roughness, metalness, side, emissive, emissiveIntensity, vertexColors } = from;
    const map = upright(from.map);
    const material = new THREE.MeshStandardMaterial({
      name, color, roughness, metalness, side, vertexColors, map,
      emissive: emissive.clone().multiplyScalar(emissiveIntensity), emissiveMap: from.emissiveMap ? map : null,
      normalMap: from.bumpMap ? normals(from.bumpMap.image as HTMLCanvasElement) : upright(from.normalMap),
    });
    materials.set(name, material);
    return material;
  };

  // ---- Meshes ----
  const meshes: THREE.SkinnedMesh[] = [];
  const at = new THREE.Vector3(), moved = new THREE.Vector3(), linear = new THREE.Matrix3();
  /** Adds one of her meshes, or some that become one, with every point where it is at rest. */
  const add = (name: string, look: string, parts: { geometry: THREE.BufferGeometry; skinning: Skinning }[], from: THREE.MeshStandardMaterial) => {
    const lists = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], skinIndex: [] as number[], skinWeight: [] as number[] }, index: number[] = [];
    const targets: { name: string; position: number[]; normal: number[] }[] = [];
    for (const { geometry: given, skinning } of parts) {
      // Facets need corners of their own.
      const geometry = from.flatShading && given.getIndex() ? given.toNonIndexed() : given;
      if (from.flatShading) geometry.computeVertexNormals();
      const { position, normal, uv, color } = geometry.attributes, first = lists.position.length / 3;
      const shapes = geometry.morphAttributes.position ?? [];
      shapes.forEach((shape, i) => (targets[i] ??= { name: shape.name, position: [], normal: [] }));
      for (let i = 0; i < position!.count; i++) {
        const { matrix, weights } = skinning(i);
        linear.setFromMatrix4(matrix);
        at.fromBufferAttribute(position!, i).applyMatrix4(matrix);
        const holds = weights(at).filter(([, share]) => share > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 4), total = holds.reduce((sum, [, share]) => sum + share, 0);
        for (let k = 0; k < 4; k++) lists.skinIndex.push(holds[k] ? number.get(holds[k]![0])! : 0), lists.skinWeight.push(holds[k] ? holds[k]![1] / total : 0);
        lists.position.push(...about(at));
        const straight = new THREE.Vector3().fromBufferAttribute(normal!, i), shaded = about(turned(straight.clone(), matrix));
        lists.normal.push(...shaded);
        // Pictures are kept the right way up, with v counted from the top.
        if (uv) lists.uv.push(uv.getX(i), 1 - uv.getY(i));
        if (color) lists.color.push(color.getX(i), color.getY(i), color.getZ(i));
        shapes.forEach((shape, k) => {
          targets[k]!.position.push(...about(moved.fromBufferAttribute(shape, i).applyMatrix3(linear)));
          moved.fromBufferAttribute(geometry.morphAttributes.normal![k]!, i);
          targets[k]!.normal.push(...(moved.lengthSq() ? about(turned(moved.add(straight), matrix)).sub(shaded) : moved));
        });
      }
      const corners = geometry.getIndex()?.array ?? Array.from({ length: position!.count }, (_, i) => i);
      for (const i of corners) index.push(first + i);
    }
    const shape = new THREE.BufferGeometry();
    for (const [key, values] of Object.entries(lists)) {
      if (!values.length) continue;
      shape.setAttribute(key, key === 'skinIndex' ? new THREE.Uint16BufferAttribute(values, 4) : new THREE.Float32BufferAttribute(values, { position: 3, normal: 3, uv: 2, color: 3, skinWeight: 4 }[key as 'uv']));
    }
    // Some shapes have a place on a picture that is the same for every point, which is of no use to anyone.
    if (lists.uv.every((x, i) => x === lists.uv[i % 2])) shape.deleteAttribute('uv');
    shape.setIndex(index);
    if (targets.length) {
      shape.morphTargetsRelative = true;
      shape.morphAttributes.position = targets.map((target) => Object.assign(new THREE.Float32BufferAttribute(target.position, 3), { name: target.name }));
      shape.morphAttributes.normal = targets.map((target) => new THREE.Float32BufferAttribute(target.normal, 3));
    }
    const material = plain(look, from);
    if (shape.hasAttribute('color')) settleColours(shape, material, from.color);
    const mesh = new THREE.SkinnedMesh(shape, material);
    mesh.name = name;
    mesh.bind(skeleton, new THREE.Matrix4());
    model.add(mesh);
    meshes.push(mesh);
  };

  const all: THREE.Mesh[] = [];
  figure.traverse((object) => { if ((object as THREE.Mesh).isMesh && !(object as THREE.InstancedMesh).isInstancedMesh) all.push(object as THREE.Mesh); });
  const standard = (mesh: THREE.Mesh) => mesh.material as THREE.MeshStandardMaterial;

  // What bends with her body.
  const names = [...body.bones.keys()];
  const worn = (geometry: THREE.BufferGeometry): Skinning => {
    const blend = blended(geometry, (bone, out) => out.makeTranslation(body.rest.get(names[bone]!)!.start.clone().negate()).premultiply(body.bones.get(names[bone]!)!.matrixWorld));
    return (i) => {
      const { matrix, list } = blend(i);
      return { matrix, weights: () => list.map(([bone, share]) => [names[bone]!, share]) };
    };
  };
  const bent = (mesh: THREE.Mesh, name: string, look: string, points?: number[]) => {
    const geometry = points ? only(mesh.geometry, points) : mesh.geometry;
    add(name, look, [{ geometry, skinning: worn(geometry) }], standard(mesh));
  };
  const part = (name: string) => all.find(({ geometry }) => geometry === body.geometry(name))!;
  const wear = (name: string, as: string, look: string) => bent(part(name), as, look);
  /** Which bone holds most of some points, and which side they are on. */
  const holder = (geometry: THREE.BufferGeometry, points: number[]): { bone: string; side: string } => {
    const bones = geometry.getAttribute('skinIndex'), shares = geometry.getAttribute('skinWeight'), place = geometry.getAttribute('position'), sums = new Map<string, number>();
    let x = 0;
    for (const i of points) {
      x += place.getX(i);
      for (let k = 0; k < 4; k++) sums.set(names[bones.getComponent(i, k)]!, (sums.get(names[bones.getComponent(i, k)]!) ?? 0) + shares.getComponent(i, k));
    }
    return { bone: [...sums].sort((a, b) => b[1] - a[1])[0]![0], side: x > 0 ? 'R' : 'L' };
  };
  /** One mesh as several, each made of the pieces that get the same name. */
  const parted = (mesh: THREE.Mesh, look: string | ((name: string) => string), call: (held: { bone: string; side: string }, points: number[]) => string) => {
    const lists = new Map<string, number[]>();
    for (const points of pieces(mesh.geometry)) {
      const name = call(holder(mesh.geometry, points), points);
      lists.set(name, [...(lists.get(name) ?? []), ...points]);
    }
    for (const [name, points] of lists) bent(mesh, name, typeof look === 'string' ? look : look(name), points.sort((a, b) => a - b));
  };
  // Clothes cover the rest of her, so there is no skin under them.
  wear('skin', 'Hands', 'M_Skin');
  wear('head', 'Head', 'M_Face');
  wear('eyes', 'Eyes', 'M_Eyes');
  wear('lashes', 'Lashes', 'M_Lashes');
  const mouth = hero['expression']['mouth'] as THREE.SkinnedMesh;
  pieces(mouth.geometry).forEach((points, i) => {
    const [name, look] = ([['Mouth_Lining', 'M_Mouth'], ['Teeth_Upper', 'M_Teeth'], ['Teeth_Lower', 'M_Teeth'], ['Tongue', 'M_Tongue']] as const)[i]!, geometry = only(mouth.geometry, points);
    add(name, look, [{ geometry, skinning: worn(geometry) }], standard(mouth));
  });

  // Her hair hangs from a bone.
  const [hair] = all.filter((mesh) => mesh.parent!.parent === body.bones.get('head')) as [THREE.Mesh];
  add('Hair', 'M_Hair', [{ geometry: hair.geometry, skinning: () => ({ matrix: hair.matrixWorld, weights: () => [['head', 1]] }) }], standard(hair));
  // Her leggings are one piece with the bodice.
  parted(part('bodice'), 'M_Bodice', ({ bone, side }) => (bone.includes('arm') ? `Sleeve_${side}` : 'Bodice'));
  parted(part('boots'), 'M_Boots', ({ side }) => `Boot_${side}`);
  // Her gold and her gems lie on all of that and bend with it. They are all that her body wears without being a part of its file.
  const parts = new Set(['skin', 'head', 'eyes', 'lashes', 'bodice', 'boots'].map((name) => body.geometry(name)));
  const [gilt, gems] = all.filter((mesh) => body.moves(mesh) && mesh !== mouth && !parts.has(mesh.geometry)) as [THREE.Mesh, THREE.Mesh];
  if (!standard(gems).map || standard(gilt).metalness < 0.5) throw new Error('Her gold and her gems were made in another order');
  // The gold around the gem on her chest was made first.
  const setting = gemstone((_, out) => out.set(0, 0, 0)).gold.getAttribute('position').count;
  parted(gilt, 'M_Gold', ({ bone, side }, points) => {
    if (points[0]! < setting) return 'Chest_Gem_Setting';
    if (bone.startsWith('ring')) return `Ring_${side}`;
    // The chains are tubes, and the gold around the gem between them is flat.
    if (bone.startsWith('hand')) return points.length > 40 ? `Hand_Chains_${side}` : `Hand_Gem_Setting_${side}`;
    if (bone.startsWith('lowerarm')) return `Bangle_${side}`;
    if (/^(thigh|calf|foot)/.test(bone)) return `Boot_Gold_Trim_${side}`;
    return bone.startsWith('upperarm') ? `Sleeve_Gold_Trim_${side}` : 'Bodice_Gold_Trim';
  });
  parted(gems, 'M_Gem', ({ bone, side }) => (bone.startsWith('hand') ? `Hand_Gem_${side}` : 'Chest_Gem'));

  /** Cloth with bones of its own stays as it was cut, and is held by the points around it. */
  const threaded = (mesh: THREE.SkinnedMesh, points: number[] | undefined, name: string, look: string) => {
    const geometry = points ? only(mesh.geometry, points) : mesh.geometry, garment = mesh.skeleton === outfit.skirt.threads ? 'skirt' : 'cape', sheet = outfit[garment], as = new THREE.Matrix4();
    const bones = geometry.getAttribute('skinIndex'), shares = geometry.getAttribute('skinWeight');
    const skinning: Skinning = (i) => {
      const holds = new Map<string, number>();
      for (let k = 0; k < 4; k++) {
        const point = bones.getComponent(i, k), share = shares.getComponent(i, k);
        const list: Weights = point < sheet.spare ? takenOver(garment, sheet, point) : [[HOLDERS[point - sheet.spare]!, 1]];
        for (const [bone, part] of list) holds.set(bone, (holds.get(bone) ?? 0) + share * part);
      }
      return { matrix: as, weights: () => [...holds] };
    };
    add(name, look, [{ geometry, skinning }], standard(mesh));
  };
  // Her clothes, each piece on its own.
  const cloth = (mesh: THREE.SkinnedMesh, points: number[] | undefined, name: string, look: string, weights: (at: THREE.Vector3, list: [bone: number, share: number][]) => Weights) => {
    if (moving) return threaded(mesh, points, name, look);
    const geometry = points ? only(mesh.geometry, points) : mesh.geometry, held = mesh.skeleton.boneMatrices!;
    const blend = blended(geometry, (bone, out) => out.fromArray(held, bone * 16).premultiply(mesh.matrixWorld));
    const skinning: Skinning = (i) => {
      const { matrix, list } = blend(i);
      return { matrix, weights: (place) => weights(place, list) };
    };
    add(name, look, [{ geometry, skinning }], standard(mesh));
  };
  const on = ({ threads }: { threads: THREE.Skeleton }) => all.filter((mesh) => (mesh as THREE.SkinnedMesh).skeleton === threads) as THREE.SkinnedMesh[];
  const [panels, gold] = on(outfit.skirt) as [THREE.SkinnedMesh, THREE.SkinnedMesh], [tails] = on(outfit.cape) as [THREE.SkinnedMesh];
  // The top of the skirt is held by her own bones, and the rest by the moving sheet.
  const held = (at: THREE.Vector3, list: [bone: number, share: number][]): Weights => {
    const shares = new Map<string, number>(), { spare } = outfit.skirt;
    for (const [bone, share] of list) for (const [name, part] of bone < spare ? skirtWeights(at) : [[HOLDERS[bone - spare]!, 1] as const]) shares.set(name, (shares.get(name) ?? 0) + share * part);
    return [...shares];
  };
  // In the order of the pattern in skirt.ts. Of a pair, her right side comes first.
  const sewn = ['Back_Tail_R', 'Back_Tail_L', 'Back_Ivory_R', 'Back_Ivory_L', 'Front_Blue_R', 'Front_Blue_L', 'Back_Middle_R', 'Back_Middle_L', 'Side_Ivory_R', 'Side_Ivory_L', 'Hip_Shield_R', 'Hip_Shield_L', 'Front_Ivory_Middle', 'Front_Blue_Middle'];
  const cutOut = panelsOf(panels.geometry);
  if (cutOut.length !== sewn.length) throw new Error(`The skirt has ${cutOut.length} panels, and there are names for ${sewn.length}`);
  cutOut.forEach((points, i) => cloth(panels, points, `Skirt_${sewn[i]}`, 'M_Skirt', held));
  cloth(gold, undefined, 'Skirt_Gold_Trim', 'M_Skirt_Gold', held);
  // The cape is sewn onto her shoulders, and hangs from her chest below them.
  const hung = (at: THREE.Vector3): Weights => {
    const shoulder = smoothstep(at.y, 1.32, 1.42), near = shoulder ? body.near('bodice', at).holds : [];
    const chest = near.find(([bone]) => bone === 'spine_03')?.[1] ?? 0;
    return [['spine_03', 1 - shoulder + chest * shoulder], ...near.filter(([bone]) => bone !== 'spine_03').map(([bone, share]): Weights[number] => [bone, share * shoulder])];
  };
  pieces(tails.geometry).forEach((points, k) => cloth(tails, points, `Cape_Tail_${k ? 'R' : 'L'}`, 'M_Cape', hung));

  return { model, meshes, bones, threads };
}

/** Turns a normal with a matrix that turns and resizes evenly. */
function turned(normal: THREE.Vector3, matrix: THREE.Matrix4): THREE.Vector3 {
  normal.applyMatrix3(new THREE.Matrix3().getNormalMatrix(matrix)).normalize();
  // A few points at the very tips of things have none.
  return normal.lengthSq() ? normal : normal.set(0, 1, 0);
}

/**
 * Moves the main colour out of the points and into the material. Programs that ignore colours stored in points then still show
 * blue hair and white teeth, and those that use them show exactly what the game does.
 */
function settleColours(shape: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, dye: THREE.Color): void {
  const colors = shape.getAttribute('color') as THREE.BufferAttribute, most = [0, 1, 2].map((k) => {
    let top = 0;
    for (let i = 0; i < colors.count; i++) top = Math.max(top, colors.getComponent(i, k));
    return Math.min(1, top);
  });
  for (let i = 0; i < colors.count; i++) for (let k = 0; k < 3; k++) colors.setComponent(i, k, Math.min(1, colors.getComponent(i, k) / most[k]!));
  // Meshes that share a material have the same colours, as both rows of teeth do.
  material.color.setRGB(most[0]!, most[1]!, most[2]!).multiply(dye);
}

/** Turns a picture of heights into one of slopes, which every program understands. */
function normals(heights: HTMLCanvasElement): THREE.Texture {
  const { width: w, height: h } = heights, from = heights.getContext('2d')!.getImageData(0, 0, w, h).data;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!, to = c.createImageData(w, h), STEEP = 1.5, slope = new THREE.Vector3();
  const height = (x: number, y: number) => from[(THREE.MathUtils.clamp(y, 0, h - 1) * w + ((x + w) % w)) * 4]! / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      slope.set((height(x - 1, y) - height(x + 1, y)) * STEEP, (height(x, y + 1) - height(x, y - 1)) * STEEP, 1).normalize();
      to.data.set([slope.x, slope.y, slope.z].map((v) => Math.round(lerp(0, 255, v / 2 + 0.5))), (y * w + x) * 4);
      to.data[(y * w + x) * 4 + 3] = 255;
    }
  }
  c.putImageData(to, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

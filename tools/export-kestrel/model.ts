import * as THREE from 'three';
import type { Body } from '../../src/render/body';
import { Hero } from '../../src/render/hero';
import { HOLDERS } from '../../src/render/skirt';

/*
 * Kestrel as she stands at rest, in plain meshes on one skeleton. In the game her hair, jewellery and heels hang from bones,
 * her clothes bend with simulated cloth, and her head is drawn 1.2 times as large as it is stored. Here all of that is worked
 * into the points, so that nothing depends on the game any more.
 *
 * The game has her facing -z. Files of this kind have people facing +z, so everything is turned half way round.
 */

const { smoothstep, lerp } = THREE.MathUtils;

/** Turns a place or a direction half way round. */
export const about = (v: THREE.Vector3) => v.set(-v.x, v.y, -v.z);

type Weights = [bone: string, share: number][];

/** How a point gets to where it is at rest, and which bones it goes with from there. The place is in the game's space. */
type Skinning = (point: number) => { matrix: THREE.Matrix4; weights: (at: THREE.Vector3) => Weights };

const FLAT = { chest: 'spine_03', hips: 'pelvis' };
const sideOf = (x: number) => (x > 0 ? 'r' : 'l');

/** The skirt hangs from her hips, and goes along with the thighs further down. */
function skirtWeights({ x, y }: THREE.Vector3): Weights {
  const thigh = 0.8 * smoothstep(1 - y, 0.02, 0.3), right = smoothstep(x, -0.1, 0.1);
  return [[FLAT.hips, 1 - thigh], ['thigh_l', thigh * (1 - right)], ['thigh_r', thigh * right]];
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

export function buildModel(): { model: THREE.Group; meshes: THREE.SkinnedMesh[]; bones: THREE.Bone[] } {
  const hero = new Hero();
  const body: Body = hero['body'], outfit = hero['outfit'], figure = hero['figure'];

  // Her clothes settle over her body as it stands at rest. Her arms are measured from hanging straight down.
  for (const arm of hero['arms']) arm.swing.copy(arm['hang'].upper).invert();
  const stillness = new THREE.Vector3();
  for (let i = 0; i < 300; i++) {
    hero['still'] = 1 / 60;
    hero['sway'](stillness);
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
  const under = (bone: string) => {
    const anchors = body.bones.get(bone)!.children.filter((child) => !(child as THREE.Bone).isBone);
    return all.filter((mesh) => !(mesh as THREE.SkinnedMesh).isSkinnedMesh && anchors.some((anchor) => { let up: THREE.Object3D | null = mesh; while (up && up !== anchor) up = up.parent; return !!up; }));
  };

  // What bends with her body.
  const names = [...body.bones.keys()];
  const worn = (geometry: THREE.BufferGeometry): Skinning => {
    const blend = blended(geometry, (bone, out) => out.makeTranslation(body.rest.get(names[bone]!)!.start.clone().negate()).premultiply(body.bones.get(names[bone]!)!.matrixWorld));
    return (i) => {
      const { matrix, list } = blend(i);
      return { matrix, weights: () => list.map(([bone, share]) => [names[bone]!, share]) };
    };
  };
  const bent = (mesh: THREE.Mesh, name: string, look: string) => add(name, look, [{ geometry: mesh.geometry, skinning: worn(mesh.geometry) }], standard(mesh));
  const wear = (part: string, name: string, look: string) => bent(all.find(({ geometry }) => geometry === body.geometry(part))!, name, look);
  wear('skin', 'Body', 'M_Skin');
  wear('head', 'Head', 'M_Face');
  wear('eyes', 'Eyes', 'M_Eyes');
  wear('lashes', 'Lashes', 'M_Lashes');
  const mouth = hero['expression']['mouth'] as THREE.SkinnedMesh;
  pieces(mouth.geometry).forEach((points, i) => {
    const [name, look] = ([['Mouth_Lining', 'M_Mouth'], ['Teeth_Upper', 'M_Teeth'], ['Teeth_Lower', 'M_Teeth'], ['Tongue', 'M_Tongue']] as const)[i]!, geometry = only(mouth.geometry, points);
    add(name, look, [{ geometry, skinning: worn(geometry) }], standard(mouth));
  });

  // What hangs from a bone.
  const hung = (name: string, look: string, held: [bone: string, meshes: THREE.Mesh[]][]) => {
    const parts = held.flatMap(([bone, list]) => list.map((mesh) => ({ geometry: mesh.geometry, skinning: () => ({ matrix: mesh.matrixWorld, weights: () => [[bone, 1]] as Weights }) })));
    add(name, look, parts, standard(held[0]![1][0]!));
  };
  hung('Hair', 'M_Hair', [['head', under('head')]]);
  wear('bodice', 'Bodice', 'M_Bodice');
  wear('piping', 'Bodice_Piping', 'M_Piping');
  // The jewel lies on the bodice and bends with it. It is all that her body wears without being a part of its file.
  const parts = new Set(['skin', 'head', 'eyes', 'lashes', 'bodice', 'piping', 'shoes', 'straps'].map((part) => body.geometry(part)));
  const [setting, gem] = all.filter((mesh) => (mesh as THREE.SkinnedMesh).skeleton === mouth.skeleton && mesh !== mouth && !parts.has(mesh.geometry)) as [THREE.Mesh, THREE.Mesh];
  bent(gem, 'Chest_Gem', 'M_Chest_Gem');
  bent(setting, 'Chest_Gem_Setting', 'M_Chest_Gold');
  wear('shoes', 'Shoes', 'M_Shoes');
  wear('straps', 'Shoe_Straps', 'M_Shoes');
  ([['Shoe_Heels', 'M_Shoes'], ['Shoe_Heel_Tips', 'M_Shoe_Gold']] as const).forEach(([name, look], i) => hung(name, look, ['foot_l', 'foot_r'].map((foot) => [foot, [under(foot)[i]!]])));
  for (const s of ['l', 'r']) {
    const S = s.toUpperCase(), hand = `hand_${s}`, [gem, rim, ...chains] = under(hand) as [THREE.Mesh, THREE.Mesh, ...THREE.Mesh[]];
    hung(`Bangle_${S}`, 'M_Hand_Gold', [[`lowerarm_${s}`, under(`lowerarm_${s}`)]]);
    hung(`Hand_Gem_${S}`, 'M_Hand_Gem', [[hand, [gem]]]);
    hung(`Hand_Gem_Setting_${S}`, 'M_Hand_Gold', [[hand, [rim]]]);
    hung(`Hand_Chains_${S}`, 'M_Hand_Gold', [[hand, chains]]);
    hung(`Ring_${S}`, 'M_Hand_Gold', [[`ring_01_${s}`, under(`ring_01_${s}`)]]);
  }

  // Her clothes, each piece on its own.
  const cloth = (mesh: THREE.SkinnedMesh, points: number[] | undefined, name: string, look: string, weights: (at: THREE.Vector3, list: [bone: number, share: number][]) => Weights) => {
    const geometry = points ? only(mesh.geometry, points) : mesh.geometry, held = mesh.skeleton.boneMatrices!;
    const blend = blended(geometry, (bone, out) => out.fromArray(held, bone * 16).premultiply(mesh.matrixWorld));
    const skinning: Skinning = (i) => {
      const { matrix, list } = blend(i);
      return { matrix, weights: (place) => weights(place, list) };
    };
    add(name, look, [{ geometry, skinning }], standard(mesh));
  };
  const [panels, gold] = outfit.hips.children.filter((child): child is THREE.SkinnedMesh => (child as THREE.SkinnedMesh).isSkinnedMesh) as [THREE.SkinnedMesh, THREE.SkinnedMesh];
  // The top of the skirt is held by her own bones, and the rest by the moving sheet.
  const held = (at: THREE.Vector3, list: [bone: number, share: number][]): Weights => {
    const shares = new Map<string, number>(), { spare } = outfit.skirt;
    for (const [bone, share] of list) for (const [name, part] of bone < spare ? skirtWeights(at) : [[HOLDERS[bone - spare]!, 1] as const]) shares.set(name, (shares.get(name) ?? 0) + share * part);
    return [...shares];
  };
  // In the order of the pattern in skirt.ts, where her right side comes first.
  const sewn = [...['Back_Blue', 'Back_Tail', 'Side_Violet', 'Side_Blue', 'Front_Ivory', 'Back_Ivory', 'Hip_Shield'].flatMap((name) => [`${name}_R`, `${name}_L`]), 'Front_Blue_R', 'Front_Blue_L', 'Front_Ivory_Middle', 'Front_Blue_Middle'];
  const cutOut = pieces(panels.geometry);
  if (cutOut.length !== sewn.length) throw new Error(`The skirt has ${cutOut.length} panels, and there are names for ${sewn.length}`);
  cutOut.forEach((points, i) => cloth(panels, points, `Skirt_${sewn[i]}`, 'M_Skirt', held));
  cloth(gold, undefined, 'Skirt_Gold_Trim', 'M_Skirt_Gold', held);
  const { drape, cape } = outfit, chest = drape.mesh.parent!, tails = chest.children.find((child) => child !== drape.mesh && (child as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
  cloth(drape.mesh as THREE.SkinnedMesh, undefined, 'Cape_Drape', 'M_Cape', ({ x }, list) => {
    // Its spare bones are the chest, and for each arm one that turns with it and one that turns 60% as far.
    let arm = 0;
    for (const [bone, share] of list) if (bone > cape.spare) arm += share * ((bone - cape.spare) % 2 ? 1 : 0.6);
    return [[FLAT.chest, 1 - arm], [`upperarm_${sideOf(x)}`, arm]];
  });
  pieces(tails.geometry).forEach((points, k) => cloth(tails, points, `Cape_Tail_${k ? 'R' : 'L'}`, 'M_Cape', () => [[FLAT.chest, 1]]));

  return { model, meshes, bones };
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

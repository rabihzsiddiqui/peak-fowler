import * as THREE from 'three';
import bodyData from '../assets/body/body.bin?inline';

// The main character's body: bare skin and the bodice over it, sharing one skeleton. Made by
// tools/bake-body.mjs. At rest she faces -z with her feet on the ground and her arms half lowered.

interface BoneData {
  name: string;
  parent: number;
  position: [number, number, number];
  end: [number, number, number];
}

interface Header {
  scale: number;
  eyes: [number, number, number][];
  bones: BoneData[];
  /** Distance from the middle of the torso to its surface, by height and then by direction. */
  torso: { bottom: number; top: number; rows: number; columns: number; middles: number[]; radii: number[][] };
  /** The underside of each heel. */
  heels: [number, number, number][];
  head: { chin: number; eyes: number; crown: number; front: number; back: number; half: number; mouth: number };
  parts: { name: PartName; vertices: number; indices: number; pictured: boolean }[];
}

type PartName = 'skin' | 'head' | 'eyes' | 'lashes' | 'bodice' | 'piping' | 'shoes' | 'straps';

let model: { header: Header; parts: Map<PartName, THREE.BufferGeometry> } | undefined;

function read() {
  const bytes = Uint8Array.from(atob(bodyData.slice(bodyData.indexOf(',') + 1)), (c) => c.charCodeAt(0)).buffer;
  const textLength = new DataView(bytes).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, textLength))) as Header;
  let offset = 4 + textLength;
  const next = <T extends THREE.TypedArray>(type: new (buffer: ArrayBuffer, offset: number, length: number) => T, length: number): T => {
    const array = new type(bytes, offset, length);
    offset += Math.ceil(array.byteLength / 4) * 4;
    return array;
  };
  const parts = new Map<PartName, THREE.BufferGeometry>();
  for (const { name, vertices: n, indices, pictured } of header.parts) {
    const packed = next(Int16Array, n * 4);
    const position = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) position[i] = packed[Math.floor(i / 3) * 4 + (i % 3)]! * header.scale;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(next(Int8Array, n * 4), 4, true));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4, true));
    if (pictured) geometry.setAttribute('uv', new THREE.BufferAttribute(next(Uint16Array, n * 2), 2, true));
    geometry.setIndex(new THREE.BufferAttribute(n > 65535 ? next(Uint32Array, indices) : next(Uint16Array, indices), 1));
    parts.set(name, geometry);
  }
  return { header, parts };
}

export class Body {
  /** Bones by name. None is turned at rest, so every rotation is measured in her own space. */
  readonly bones = new Map<string, THREE.Bone>();
  /** Where each bone starts and ends at rest. */
  readonly rest = new Map<string, { start: THREE.Vector3; end: THREE.Vector3 }>();
  private skeleton: THREE.Skeleton;

  constructor(readonly root: THREE.Object3D) {
    const { header } = (model ??= read());
    const list = header.bones.map(({ name, parent, position, end }) => {
      const bone = new THREE.Bone();
      const start = new THREE.Vector3(...position);
      bone.position.copy(start);
      if (parent >= 0) bone.position.sub(new THREE.Vector3(...header.bones[parent]!.position));
      this.bones.set(name, bone);
      this.rest.set(name, { start, end: new THREE.Vector3(...end) });
      return bone;
    });
    header.bones.forEach(({ parent }, i) => (parent < 0 ? root : list[parent]!).add(list[i]!));
    // Bones are only moved, never turned, at rest.
    this.skeleton = new THREE.Skeleton(list, header.bones.map(({ position }) => new THREE.Matrix4().makeTranslation(...position).invert()));
  }

  /** Measurements for fitting things to her. */
  get size(): Pick<Header, 'heels' | 'head' | 'eyes'> & { torsoTop: number; torsoBottom: number } {
    const { heels, head, eyes, torso } = model!.header;
    return { heels, head, eyes, torsoTop: torso.top, torsoBottom: torso.bottom };
  }

  /** Distance from the middle of her torso to its surface. Angle 0 is the front, positive is her right. */
  girth(angle: number, y: number): number {
    const { bottom, top, rows, columns, radii } = model!.header.torso;
    const row = THREE.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1) * (rows - 1);
    const column = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * columns;
    const r = Math.min(rows - 2, Math.floor(row)), c = Math.floor(column);
    const at = (i: number, j: number) => radii[i]![j % columns]!;
    const { lerp } = THREE.MathUtils;
    return lerp(lerp(at(r, c), at(r, c + 1), column - c), lerp(at(r + 1, c), at(r + 1, c + 1), column - c), row - r);
  }

  /** A point on the torso, raised by lift. */
  onTorso(angle: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    const { bottom, top, rows, middles } = model!.header.torso;
    const row = Math.round(THREE.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1) * (rows - 1));
    const reach = this.girth(angle, y) + lift;
    return out.set(Math.sin(angle) * reach, y, middles[row]! - Math.cos(angle) * reach);
  }

  /** A group that moves with a bone, for things placed in her own space. */
  anchor(name: string): THREE.Group {
    const group = new THREE.Group();
    group.position.copy(this.rest.get(name)!.start).negate();
    this.bones.get(name)!.add(group);
    return group;
  }

  geometry(name: PartName): THREE.BufferGeometry {
    return model!.parts.get(name)!;
  }

  /** Makes a mesh that bends with her. Its geometry needs bone weights. */
  wear(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.SkinnedMesh {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(this.skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }
}

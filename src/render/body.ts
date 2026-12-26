import * as THREE from 'three';

// A character's body: meshes that share one skeleton, made by the tools/bake-*.mjs scripts. At rest a hunter
// faces -z with their feet on the ground and their arms half lowered.

interface BoneData {
  name: string;
  parent: number;
  position: [number, number, number];
  end: [number, number, number];
}

interface Header {
  scale: number;
  bones: BoneData[];
  parts: { name: string; vertices: number; indices: number; pictured: boolean; coloured: boolean }[];
}

/** The main character's measurements, for fitting her clothes. */
interface Measures {
  eyes: [number, number, number][];
  /** Distance from the middle of the torso to its surface, by height and then by direction. */
  torso: { bottom: number; top: number; rows: number; columns: number; middles: number[]; radii: number[][] };
  /** The underside of each heel. */
  heels: [number, number, number][];
  head: { chin: number; eyes: number; crown: number; front: number; back: number; half: number; mouth: number };
}

interface Model {
  header: Header & Measures;
  parts: Map<string, THREE.BufferGeometry>;
}

const models = new Map<string, Model>();

/** The bytes of a data address. */
export function toBytes(data: string): ArrayBuffer {
  const text = atob(data.slice(data.indexOf(',') + 1)), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}

/** Leaves out the empty fourth number that pads each point in a file. */
export function threes(packed: ArrayLike<number>, value: (x: number) => number): Float32Array {
  const out = new Float32Array((packed.length / 4) * 3);
  for (let from = 0, to = 0; from < packed.length; from += 4) {
    out[to++] = value(packed[from]!);
    out[to++] = value(packed[from + 1]!);
    out[to++] = value(packed[from + 2]!);
  }
  return out;
}

/** Unpacks a model file, given as a data address. Each file is read once. */
function read(data: string): Model {
  const known = models.get(data);
  if (known) return known;
  const bytes = toBytes(data);
  const textLength = new DataView(bytes).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, textLength))) as Model['header'];
  let offset = 4 + textLength;
  const next = <T extends THREE.TypedArray>(type: new (buffer: ArrayBuffer, offset: number, length: number) => T, length: number): T => {
    const array = new type(bytes, offset, length);
    offset += Math.ceil(array.byteLength / 4) * 4;
    return array;
  };
  const parts: Model['parts'] = new Map();
  for (const { name, vertices: n, indices, pictured, coloured } of header.parts) {
    const position = threes(next(Int16Array, n * 4), (x) => x * header.scale);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(next(Int8Array, n * 4), 4, true));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(next(Uint8Array, n * 4), 4, true));
    if (pictured) geometry.setAttribute('uv', new THREE.BufferAttribute(next(Uint16Array, n * 2), 2, true));
    if (coloured) {
      // Stored as they look on a screen, and turned into amounts of light here.
      geometry.setAttribute('color', new THREE.BufferAttribute(threes(next(Uint8Array, n * 4), (x) => LIGHT[x]!), 3));
    }
    geometry.setIndex(new THREE.BufferAttribute(n > 65535 ? next(Uint32Array, indices) : next(Uint16Array, indices), 1));
    parts.set(name, geometry);
  }
  const model = { header, parts };
  models.set(data, model);
  return model;
}

const LIGHT = Array.from({ length: 256 }, (_, i) => new THREE.Color().setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r);

/** How far away points of a surface still count when it is smoothed, in metres. */
const BLEND = 0.0075;

export class Body {
  /** Bones by name. None is turned at rest, so every rotation is measured in her own space. */
  readonly bones = new Map<string, THREE.Bone>();
  /** Where each bone starts and ends at rest. */
  readonly rest = new Map<string, { start: THREE.Vector3; end: THREE.Vector3 }>();
  private skeleton: THREE.Skeleton;
  private model: Model;

  constructor(readonly root: THREE.Object3D, data: string) {
    this.model = read(data);
    const { header } = this.model;
    const list = header.bones.map(({ name, parent, position, end }) => {
      const bone = new THREE.Bone();
      bone.name = name;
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

  /** Anything else the model's file says about it. */
  get facts(): unknown {
    return this.model.header;
  }

  /** Measurements for fitting things to her. */
  get size(): Pick<Measures, 'heels' | 'head' | 'eyes'> & { torsoTop: number; torsoBottom: number } {
    const { heels, head, eyes, torso } = this.model.header;
    return { heels, head, eyes, torsoTop: torso.top, torsoBottom: torso.bottom };
  }

  /** Distance from the middle of her torso to its surface. Angle 0 is the front, positive is her right. */
  girth(angle: number, y: number): number {
    const { bottom, top, rows, columns, radii } = this.model.header.torso;
    const row = THREE.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1) * (rows - 1);
    const column = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * columns;
    const r = Math.min(rows - 2, Math.floor(row)), c = Math.floor(column);
    const at = (i: number, j: number) => radii[i]![j % columns]!;
    const { lerp } = THREE.MathUtils;
    return lerp(lerp(at(r, c), at(r, c + 1), column - c), lerp(at(r + 1, c), at(r + 1, c + 1), column - c), row - r);
  }

  /** A point on the torso, raised by lift. */
  onTorso(angle: number, y: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    const { bottom, top, rows, middles } = this.model.header.torso;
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

  geometry(name: string): THREE.BufferGeometry {
    return this.model.parts.get(name)!;
  }

  /** The point of a part that is nearest to a place: which way it faces, and the bones that hold it with how much each one does. */
  near(name: string, place: THREE.Vector3): { out: THREE.Vector3; holds: [bone: string, share: number][] } {
    const { position, normal, skinIndex, skinWeight } = this.geometry(name).attributes as Record<string, THREE.BufferAttribute>;
    const at = position!.array;
    let near = 0, least = Infinity;
    for (let i = 0; i < at.length; i += 3) {
      const away = (at[i]! - place.x) ** 2 + (at[i + 1]! - place.y) ** 2 + (at[i + 2]! - place.z) ** 2;
      if (away < least) least = away, near = i / 3;
    }
    const holds = [0, 1, 2, 3].map((k): [string, number] => [this.skeleton.bones[skinIndex!.getComponent(near, k)]!.name, skinWeight!.getComponent(near, k)]);
    return { out: new THREE.Vector3().fromBufferAttribute(normal!, near), holds: holds.filter(([, share]) => share > 0.01) };
  }

  /**
   * The front of a part as a smooth surface, for things that lie on it. It gives the place at a distance across and a height,
   * raised by lift, and the bones that hold the part there.
   */
  front(name: string, area: THREE.Box2): (x: number, y: number, lift: number, out: THREE.Vector3) => { bones: number[]; shares: number[] } {
    const { position, normal, skinIndex, skinWeight } = this.geometry(name).attributes as Record<string, THREE.BufferAttribute>;
    const at = new THREE.Vector3(), way = new THREE.Vector3(), out = new THREE.Vector3(), flat = new THREE.Vector2(), room = area.clone().expandByScalar(BLEND * 2.5);
    const known = Array.from({ length: position!.count }, (_, i) => i).filter((i) => room.containsPoint(flat.fromBufferAttribute(position!, i)) && normal!.getZ(i) < -0.2);
    return (x, y, lift, place) => {
      const holds = new Map<number, number>();
      let z = 0, all = 0;
      out.set(0, 0, 0);
      for (const i of known) {
        at.fromBufferAttribute(position!, i), way.fromBufferAttribute(normal!, i);
        const dx = x - at.x, dy = y - at.y, share = Math.exp(-(dx * dx + dy * dy) / (2 * BLEND * BLEND));
        // Each point around it says where the surface would be if it went on straight from there.
        z += share * (at.z - (way.x * dx + way.y * dy) / way.z), all += share;
        out.addScaledVector(way, share);
        for (let k = 0; k < 4; k++) holds.set(skinIndex!.getComponent(i, k), (holds.get(skinIndex!.getComponent(i, k)) ?? 0) + share * skinWeight!.getComponent(i, k));
      }
      place.set(x, y, z / all).addScaledVector(out.normalize(), lift);
      const most = [...holds].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = most.reduce((total, [, share]) => total + share, 0);
      return { bones: [0, 1, 2, 3].map((k) => most[k]?.[0] ?? 0), shares: [0, 1, 2, 3].map((k) => (most[k]?.[1] ?? 0) / sum) };
    };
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

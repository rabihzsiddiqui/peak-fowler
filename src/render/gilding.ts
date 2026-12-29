import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Body, Holds } from './body';
import { type Raised, ribbon, trims } from './needlework';

/**
 * Gathers small things that lie on a body, or go along with one of its bones, into a single shape that bends with it. All of
 * Kestrel's gold is one shape, so it is drawn in one go.
 */
export class Gilding {
  private parts: THREE.BufferGeometry[] = [];

  constructor(private body: Body) {}

  /** Raised ribbons. `place` puts a point of their pattern on the body, and says which bones hold it there. */
  lay(ribbons: ReturnType<typeof ribbon>, place: (at: Raised, out: THREE.Vector3) => Holds): this {
    const bones: number[] = [], shares: number[] = [];
    return this.add(trims(ribbons, (at, out) => {
      const holds = place(at, out);
      bones.push(...holds.bones), shares.push(...holds.shares);
    }), bones, shares);
  }

  /** A shape in the body's own space that is fixed to a bone. */
  hang(shape: THREE.BufferGeometry, bone: string): this {
    const count = shape.getAttribute('position').count, number = this.body.number(bone);
    return this.add(shape, Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : number)), Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)));
  }

  /** A part of the body's own model. */
  take(name: string): this {
    const { skinIndex, skinWeight, position, normal } = this.body.geometry(name).attributes as Record<string, THREE.BufferAttribute>, shape = new THREE.BufferGeometry();
    const plain = (from: THREE.BufferAttribute, size: number) => Array.from({ length: from.count * size }, (_, i) => from.getComponent(Math.floor(i / size), i % size));
    shape.setAttribute('position', new THREE.Float32BufferAttribute(plain(position!, 3), 3));
    shape.setAttribute('normal', new THREE.Float32BufferAttribute(plain(normal!, 3), 3));
    shape.setIndex([...this.body.geometry(name).getIndex()!.array]);
    return this.add(shape, plain(skinIndex!, 4), plain(skinWeight!, 4));
  }

  /** Any shape, with four bones for each of its points. */
  add(shape: THREE.BufferGeometry, bones: number[], shares: number[]): this {
    shape.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
    shape.setAttribute('skinWeight', new THREE.Float32BufferAttribute(shares, 4));
    this.parts.push(shape);
    return this;
  }

  /** All of it. With `pictured` it keeps the places on its picture. */
  geometry(pictured = false): THREE.BufferGeometry {
    for (const part of this.parts) {
      if (!pictured) part.deleteAttribute('uv');
      if (!part.getIndex()) part.setIndex(Array.from({ length: part.getAttribute('position').count }, (_, i) => i));
    }
    return mergeGeometries(this.parts);
  }
}

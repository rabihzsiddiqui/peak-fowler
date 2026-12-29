import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Body, Holds } from './body';
import { band, type Raised, type Ribbon, type Spot, type Strips, trims } from './needlework';

/**
 * Gathers small things that lie on a body, or go along with one of its bones, into a single shape that bends with it. All of
 * Kestrel's gold is one shape, so it is drawn in one go.
 */
export class Gilding {
  private parts: THREE.BufferGeometry[] = [];

  constructor(private body: Body) {}

  /** Raised ribbons. `place` puts a point of their pattern on the body, and says which bones hold it there. */
  lay<T = Raised>(ribbons: Strips<T>, place: (at: T, out: THREE.Vector3) => Holds): this {
    const bones: number[] = [], shares: number[] = [];
    return this.add(trims(ribbons, (at, out) => {
      const holds = place(at, out);
      bones.push(...holds.bones), shares.push(...holds.shares);
    }), bones, shares);
  }

  /** A raised ribbon through places on the body, each with the bones that hold it. */
  trace(line: readonly (Spot & { holds: Holds })[], look: Ribbon): this {
    return this.lay(band(line, look), ({ at, holds }, out) => (out.copy(at), holds));
  }

  /** A shape in the body's own space that is fixed to a bone. */
  hang(shape: THREE.BufferGeometry, bone: string): this {
    const count = shape.getAttribute('position').count, number = this.body.number(bone);
    return this.add(shape, Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : number)), Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)));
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

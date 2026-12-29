import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Fixtures, IRON, placed } from '../src/render/fixtures';

const post = () => new Fixtures().add(new THREE.BoxGeometry(0.2, 1, 0.2), IRON);
/** Middles of all the triangles that would be drawn now. */
const drawn = ({ geometry }: THREE.Mesh) => {
  const at = geometry.getAttribute('position'), { start, count } = geometry.drawRange;
  return Array.from({ length: Math.min(at.count, count) / 3 }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, start + i * 3));
};
const shadow = (mesh: THREE.Mesh, when: 'onBeforeShadow' | 'onAfterShadow') => (mesh[when] as unknown as () => void)();

describe('fixed ornaments', () => {
  const PLACES = [-3, 2, -1, 4];
  const set = () => PLACES.reduce((all, x) => all.put(post(), placed(x, 0, 0)), new Fixtures());

  it('throw a shadow only where light reaches them, and are always seen', () => {
    const mesh = set().build((box) => box.max.x < 0);
    expect(drawn(mesh)).toHaveLength(4 * 12);
    shadow(mesh, 'onBeforeShadow');
    expect(drawn(mesh)).toHaveLength(2 * 12);
    expect(drawn(mesh).every(({ x }) => x < 0)).toBe(true);
    shadow(mesh, 'onAfterShadow');
    expect(drawn(mesh)).toHaveLength(4 * 12);
  });

  it('throw all of their shadow when nothing says otherwise', () => {
    const mesh = set().build();
    shadow(mesh, 'onBeforeShadow');
    expect(drawn(mesh)).toHaveLength(4 * 12);
  });
});

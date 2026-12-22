import * as THREE from 'three';
import type { Solid } from '../sim/room';

/** Box geometry for a solid, with its top corners lowered to form the slope of a ramp. */
export function solidGeometry(s: Solid): THREE.BufferGeometry {
  const size = new THREE.Vector3(s.max.x - s.min.x, s.max.y - s.min.y, s.max.z - s.min.z);
  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
  geometry.translate(s.min.x + size.x / 2, s.min.y + size.y / 2, s.min.z + size.z / 2);
  if (!s.rise) return geometry;

  const axis = s.rise[1] as 'x' | 'z';
  const lowSide = s.rise[0] === '+' ? s.min[axis] : s.max[axis];
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const along = axis === 'x' ? pos.getX(i) : pos.getZ(i);
    if (Math.abs(along - lowSide) < 1e-4) pos.setY(i, s.min.y);
  }
  geometry.computeVertexNormals();
  return geometry;
}

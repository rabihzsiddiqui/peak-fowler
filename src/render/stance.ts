import { MathUtils } from 'three';

/**
 * A pose from the hips up, in radians and metres. Each arm: swung forwards, splayed outwards, turned inwards, elbow bent.
 * The body: hips turned left, chest turned left, chest leaning forwards, and how low the hips sink.
 */
export interface Stance {
  right: [number, number, number, number];
  left: [number, number, number, number];
  body: [number, number, number, number];
}

/** A pose part of the way from one to another. */
export const mix = (a: Stance, b: Stance, t: number): Stance => {
  const blend = (key: keyof Stance) => a[key].map((v, i) => MathUtils.lerp(v, b[key][i]!, t)) as [number, number, number, number];
  return { right: blend('right'), left: blend('left'), body: blend('body') };
};

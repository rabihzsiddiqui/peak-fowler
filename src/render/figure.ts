import type * as THREE from 'three';
import type { Player } from '../sim/game';

/** What a moving figure needs to know to pose itself for a frame. */
export interface Motion {
  time: number;
  dt: number;
  /** Distance walked, for the rhythm of steps. */
  stride: number;
  /** Velocity in the figure's own space: -z is forward. */
  drift: THREE.Vector3;
  pitch: number;
}

/** A hunter or animal in the world, standing on y = 0 and facing -z. */
export interface Figure {
  group: THREE.Group;
  /** Where spells leave from. */
  focus?: THREE.Object3D;
  /** Called when the player casts, so the arm can come up. */
  cast?(): void;
  update(p: Player, motion: Motion): void;
}

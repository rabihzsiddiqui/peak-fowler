import type * as THREE from 'three';
import type { Space } from '../sim/collision';
import { SPELLS, type SpellId } from '../sim/arsenal';
import type { Player } from '../sim/game';
import type { Change, Shine } from './change';
import type { Heard } from './expression';
import type { Flame } from './flame';
import type { Force } from './flick';
import type { Cloth } from './garb';
import type { Morph } from './morph';
import type { OwnView } from './ownView';
import type { Climb } from './treads';

/** What a moving figure needs to know to pose itself for a frame. */
export interface Motion {
  time: number;
  dt: number;
  /** Distance walked, for the rhythm of steps. */
  stride: number;
  /** Velocity in the figure's own space: -z is forward. */
  drift: THREE.Vector3;
  pitch: number;
  /** How far they are between hunter and animal. */
  change: Change;
  /** Free space around an animal, for the parts that reach further than its body. */
  space: Space;
  /** How many metres fit on the screen from top to bottom where they stand. Lights that have to be seen from afar grow with it. */
  span: number;
  /** Whether loose cloth is worth moving this frame. It rests while out of view, and moves every other frame far away. */
  billow: boolean;
  /** What can be heard from them. Only Kestrel's mouth follows it. */
  heard?: Heard;
  /** The stairs below them, if any, for their feet to land on. */
  climb?: Climb;
  /** How far they are seen through their own eyes, from 0 to 1. */
  within?: number;
}

/** A hunter or animal in the world, standing on y = 0 and facing -z. */
export interface Figure {
  group: THREE.Group;
  /** Where spells leave from. */
  focus?: THREE.Object3D;
  /** The fire in its hand, while it is hot enough to bend the light behind it. */
  flame?: Flame;
  /** How much there is of the light in its hand, around 1. */
  glow?: number;
  /** Between a hunter's eyes, for your view to leave from and return to. */
  eyes?: THREE.Object3D;
  /** A hunter as they see themselves. */
  own?: OwnView;
  /** Where their legs are in two steps, in radians: at 0 the right knee is furthest ahead, at half a turn the left one. */
  inStep?: number;
  /** What a long sleeve is made of, for the arm that is seen in first person. */
  sleeve?(): Cloth;
  /** Called when the player casts, so the arm can strike. `force` is how hard a Bolt is thrown. */
  cast?(spell: SpellId, charge: number, force?: Force): void;
  update(p: Player, motion: Motion): void;
  /** The parts of its body, for growing into its other form. */
  morph: Morph;
  /** Makes it glow and crumble away. */
  shine: Shine;
  /** Called after the two forms have been drawn together, for what has to follow its limbs. */
  settle?(change: Change): void;
}

/** How far Ray has gathered its light again since the last cast, from 0 to 1. The other spells always count as ready. */
export const gathered = (p: Player) => (p.spell === 'ray' ? Math.max(0, 1 - p.cooldown / SPELLS.ray.interval) : 1);

/** How far the hand has opened for a charge, from 0 to 1. A quick tap barely moves it. */
export function openHand(charge: number): number {
  const t = Math.min(1, Math.max(0, (charge - 0.06) / 0.6));
  return t * t * (3 - 2 * t);
}

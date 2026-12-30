import * as THREE from 'three';

/**
 * Holds all there is in an arena. Most of it is hidden most of the time, such as the animals of hunters who stand upright and
 * the shots nobody has fired yet, and as long as it is, nobody has to work out where its parts are.
 */
export class World extends THREE.Group {
  override updateMatrixWorld(force?: boolean): void {
    for (const thing of this.children) if (thing.visible) thing.updateMatrixWorld(force);
  }
}

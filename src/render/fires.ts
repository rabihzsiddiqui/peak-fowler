import * as THREE from 'three';
import { carved, glowSprite } from './palette';

/** A place for a brazier on a wall. `turn` faces it away from the wall. */
export interface Fire {
  pos: THREE.Vector3;
  turn: number;
  /** Whether it lights its surroundings. Real lights are costly, so most fires only glow. */
  lit: boolean;
}

export interface FireColour {
  glow: number;
  tongue: number;
}

export const BLUE_FIRE: FireColour = { glow: 0x5b8bff, tongue: 0xc4d8ff };
export const AMBER_FIRE: FireColour = { glow: 0xff9440, tongue: 0xffe0a8 };

/** Iron baskets of fire on the walls. */
export function braziers(fires: Fire[], colour: FireColour) {
  const group = new THREE.Group();
  const flames = fires.map(({ pos, turn, lit }, i) => {
    const basket = carved(new THREE.CylinderGeometry(0.34, 0.14, 0.4, 6), 0x23222c, { metalness: 0.5 });
    const bracket = carved(new THREE.BoxGeometry(0.1, 0.1, 0.5), 0x23222c, { metalness: 0.5 });
    bracket.position.set(0, -0.12, -0.25);
    const tongue = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.75, 7).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: colour.tongue, fog: false }));
    const glow = glowSprite(colour.glow, 3.4, 0.75);
    glow.position.set(0, 0.45, 0.1);
    const fire = new THREE.Group();
    fire.add(basket, bracket, tongue, glow);
    fire.position.copy(pos);
    fire.rotation.y = turn;
    group.add(fire);
    let light: THREE.PointLight | undefined;
    if (lit) {
      light = new THREE.PointLight(colour.glow, 1, 24, 1.5);
      light.position.set(0, 0.8, 0.9);
      fire.add(light);
    }
    return { light, glow, tongue, phase: i * 1.7 };
  });
  return {
    group,
    update(time: number) {
      for (const { light, glow, tongue, phase } of flames) {
        const flicker = 1 + Math.sin(time * 11 + phase) * 0.1 + Math.sin(time * 17.3 + phase * 2) * 0.07;
        if (light) light.intensity = 38 * flicker;
        glow.scale.setScalar(3.4 * flicker);
        tongue.scale.set(1, 0.8 + (flicker - 0.8) * 1.4, 1);
        tongue.rotation.y = time * 3 + phase;
      }
    },
  };
}

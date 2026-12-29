import * as THREE from 'three';
import { firstSolidHit } from '../sim/collision';
import type { Solid } from '../sim/room';
import { clamp } from '../sim/vec';

const SWING_SPEED = 0.005;
const START = { tilt: 0.12, distance: 3.2 };

/** A camera outside your own body, for checking how the character looks: from behind, then from the front, then off. */
export class DebugCamera {
  private view = 0; // 0 is off, 1 starts behind the character and 2 in front
  private turn = 0;
  private tilt = START.tilt;
  private distance = START.distance;

  get on(): boolean {
    return this.view > 0;
  }

  next(): void {
    this.view = (this.view + 1) % 3;
    this.turn = this.view === 2 ? Math.PI : 0;
    this.tilt = START.tilt;
    this.distance = START.distance;
  }

  off(): void {
    this.view = 0;
  }

  /** Circles the character without turning them. */
  swing(dx: number, dy: number): void {
    this.turn -= dx * SWING_SPEED;
    this.tilt = clamp(this.tilt + dy * SWING_SPEED, -0.35, 1.3);
  }

  zoom(amount: number): void {
    this.distance = clamp(this.distance * Math.exp(amount * 0.001), 0.7, 7);
  }

  place(camera: THREE.Camera, pos: THREE.Vector3, height: number, yaw: number, solids: Solid[]): void {
    // Close up, look at the face rather than the waist.
    const near = clamp((2.6 - this.distance) / 1.6, 0, 1);
    const pivot = new THREE.Vector3(pos.x, pos.y + height * (0.56 + near * 0.32), pos.z);
    const angle = yaw + this.turn;
    const flat = Math.cos(this.tilt) * this.distance;
    const wanted = new THREE.Vector3(Math.sin(angle) * flat, Math.sin(this.tilt) * this.distance, Math.cos(angle) * flat).add(pivot);
    const clear = Math.max(0.1, (firstSolidHit(pivot, wanted, solids, 'steps') ?? 1) - 0.05);
    camera.position.lerpVectors(pivot, wanted, clear);
    camera.lookAt(pivot);
  }
}

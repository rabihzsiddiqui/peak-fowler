import { clamp } from '../sim/vec';
import type { Settings } from '../settings';

const MAX_PITCH = 1.5;

/** Shared state that touch, mouse and keyboard all write to, so the game sees one set of actions. */
export class Controls {
  yaw = 0;
  pitch = 0;
  moveX = 0;
  moveY = 0;
  /** Multiplier for touch aiming, lowered while the crosshair is over a target. */
  touchSlowdown = 1;

  private held = { jump: new Set<string>(), fire: new Set<string>() };
  // Remembers a press until a tick has seen it, so a very quick tap is never lost.
  private tapped = { jump: false, fire: false };

  constructor(readonly settings: Settings) {}

  press(action: 'jump' | 'fire', source: string): void {
    this.held[action].add(source);
    this.tapped[action] = true;
  }

  release(action: 'jump' | 'fire', source: string): void {
    this.held[action].delete(source);
  }

  look(dx: number, dy: number, radiansPerPixel: number): void {
    const scale = radiansPerPixel * this.settings.sensitivity;
    this.yaw -= dx * scale;
    this.pitch = clamp(this.pitch - dy * scale, -MAX_PITCH, MAX_PITCH);
  }

  /** The command for the next tick. */
  take() {
    const command = {
      moveX: this.moveX,
      moveY: this.moveY,
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.held.jump.size > 0 || this.tapped.jump,
      fire: this.held.fire.size > 0 || this.tapped.fire,
    };
    this.tapped = { jump: false, fire: false };
    return command;
  }

  reset(): void {
    this.moveX = this.moveY = 0;
    this.held.jump.clear();
    this.held.fire.clear();
    this.tapped = { jump: false, fire: false };
  }
}

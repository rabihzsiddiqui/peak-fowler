import type { WeaponId } from '../sim/arsenal';
import type { Command } from '../sim/game';
import { clamp } from '../sim/vec';
import type { Settings } from '../settings';

const MAX_PITCH = 1.5;

export type Action = 'jump' | 'fire' | 'charge' | 'form';
const ACTIONS: Action[] = ['jump', 'fire', 'charge', 'form'];

/** Shared state that touch, mouse and keyboard all write to, so the game sees one set of actions. */
export class Controls {
  yaw = 0;
  pitch = 0;
  moveX = 0;
  moveY = 0;
  /** Multiplier for touch aiming, lowered while the crosshair is over a target. */
  touchSlowdown = 1;

  select: WeaponId | null = null;
  cycle = 0;

  private held = new Map<Action, Set<string>>(ACTIONS.map((a) => [a, new Set<string>()]));
  // Remembers a press until a tick has seen it, so a very quick tap is never lost.
  private tapped = new Set<Action>();

  constructor(readonly settings: Settings) {}

  press(action: Action, source: string): void {
    this.held.get(action)!.add(source);
    this.tapped.add(action);
  }

  release(action: Action, source: string): void {
    this.held.get(action)!.delete(source);
  }

  look(dx: number, dy: number, radiansPerPixel: number): void {
    const scale = radiansPerPixel * this.settings.sensitivity;
    this.yaw -= dx * scale;
    this.pitch = clamp(this.pitch - dy * scale, -MAX_PITCH, MAX_PITCH);
  }

  /** The command for the next tick. */
  take(): Command {
    const active = (action: Action) => this.held.get(action)!.size > 0 || this.tapped.has(action);
    const command: Command = {
      moveX: this.moveX,
      moveY: this.moveY,
      yaw: this.yaw,
      pitch: this.pitch,
      jump: active('jump'),
      fire: active('fire'),
      charge: active('charge'),
      form: active('form'),
      select: this.select,
      cycle: this.cycle,
    };
    this.forget();
    return command;
  }

  reset(): void {
    this.moveX = this.moveY = 0;
    for (const sources of this.held.values()) sources.clear();
    this.forget();
  }

  private forget(): void {
    this.tapped.clear();
    this.select = null;
    this.cycle = 0;
  }
}

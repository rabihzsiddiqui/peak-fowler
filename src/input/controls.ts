import { SPELL_ORDER, type SpellId } from '../sim/arsenal';
import type { Thumbs } from './aimHelp';
import type { Command } from '../sim/game';
import { clamp } from '../sim/vec';
import type { Settings } from '../settings';
import { ACTIONS, type Action } from './bindings';

export type { Action } from './bindings';

const MAX_PITCH = 1.5;
const AIM_TICKS = 12;

/** Shared state that touch, mouse, keyboard and controller all write to, so the game sees one set of actions. */
export class Controls {
  yaw = 0;
  pitch = 0;
  /** Where the stick on a touchscreen is. */
  moveX = 0;
  moveY = 0;
  /** Where the controller's stick for moving is. */
  readonly tilt = { x: 0, y: 0 };
  /** Multiplier for aiming with thumbs, lowered while the crosshair is over a target. */
  slowdown = 1;
  /** Hears every press of what isn't part of a command, such as the menu. */
  pressed?: (action: Action) => void;

  /** Ticks left in which a thumb still counts as aiming after it last moved. */
  private aimed = 0;

  select: SpellId | null = null;
  cycle = 0;

  private held = new Map<Action, Set<string>>((Object.keys(ACTIONS) as Action[]).map((a) => [a, new Set<string>()]));
  // Remembers a press until a tick has seen it, so a very quick tap is never lost.
  private tapped = new Set<Action>();

  constructor(readonly settings: Settings) {}

  /** `source` tells keys, buttons and fingers apart, as several can hold the same action. */
  press(action: Action, source: string): void {
    this.held.get(action)!.add(source);
    this.tapped.add(action);
    if (action === 'next' || action === 'previous') this.cycle = action === 'next' ? 1 : -1;
    const spell = SPELL_ORDER.find((id) => id === action);
    if (spell) this.select = spell;
    this.pressed?.(action);
  }

  release(action: Action, source: string): void {
    this.held.get(action)!.delete(source);
  }

  holds(action: Action): boolean {
    return this.held.get(action)!.size > 0;
  }

  look(dx: number, dy: number, radiansPerPixel: number): void {
    const scale = radiansPerPixel * this.settings.sensitivity;
    this.turn(-dx * scale, -dy * scale);
  }

  /** Turns the view by angles in radians. */
  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, -MAX_PITCH, MAX_PITCH);
  }

  /** Notes that a thumb is aiming, not a mouse. */
  aimedByThumb(): void {
    this.aimed = AIM_TICKS;
  }

  /** What the thumbs are up to in this tick. */
  thumbs(): Thumbs {
    const { x, y } = this.way();
    return { aiming: this.aimed > 0, firing: this.holds('fire'), moving: Math.hypot(x, y) > 0.1 };
  }

  /** The command for the next tick. */
  take(): Command {
    const active = (action: Action) => this.holds(action) || this.tapped.has(action);
    const { x, y } = this.way();
    const command: Command = {
      moveX: x,
      moveY: y,
      yaw: this.yaw,
      pitch: this.pitch,
      jump: active('jump'),
      fire: active('fire'),
      charge: false,
      form: active('form'),
      select: this.select,
      cycle: this.cycle,
    };
    this.forget();
    return command;
  }

  reset(): void {
    this.moveX = this.moveY = this.tilt.x = this.tilt.y = 0;
    for (const sources of this.held.values()) sources.clear();
    this.forget();
  }

  /** The way to go, from all of the sticks and keys. */
  private way(): { x: number; y: number } {
    const axis = (minus: Action, plus: Action) => Number(this.holds(plus)) - Number(this.holds(minus));
    return { x: clamp(this.moveX + this.tilt.x + axis('left', 'right'), -1, 1), y: clamp(this.moveY + this.tilt.y + axis('back', 'forward'), -1, 1) };
  }

  private forget(): void {
    this.aimed = Math.max(0, this.aimed - 1);
    this.tapped.clear();
    this.select = null;
    this.cycle = 0;
  }
}

import type { GameEvent, Player } from './sim/game';

/*
 * When Kestrel speaks, and what. The lines are the `voice-` files in src/assets/sounds. Tusk has none yet.
 * Quick shots and burning stay silent: a voice on everything that happens many times a second soon grates.
 */

/** `jump` is a breath, `leap` a jump in the air, `cast` a charged shot and `overcast` a gold one. */
export type Line = 'jump' | 'leap' | 'cast' | 'overcast' | 'light' | 'heavy' | 'death';

/** A hit that takes this much health hurts badly: a charged Bolt, Ray, a direct Ember, the bird's seed or a boar. */
const HEAVY_HIT = 30;
/** Shots with at least this much charge get a shout. Those below sound like ordinary ones. */
const HEAVY_CHARGE = 0.5;

/** What matters more cuts short what matters less. `gap` is how many seconds must pass before the same is said again. */
const LINES: Record<Line, { rank: number; gap: number }> = {
  jump: { rank: 0, gap: 2 },
  leap: { rank: 1, gap: 1 },
  cast: { rank: 2, gap: 2 },
  overcast: { rank: 3, gap: 0 },
  light: { rank: 4, gap: 1.2 },
  heavy: { rank: 5, gap: 0.6 },
  death: { rank: 6, gap: 0 },
};

/** Who has something to say about an event, and what. */
export function lineFor(e: GameEvent, players: Player[]): { by: Player; line: Line } | undefined {
  const said = (id: number | undefined, line: Line) => {
    const by = id === undefined ? undefined : players[id];
    // The bird has no human voice, but a defeat is always heard.
    return by?.hunter === 'kestrel' && (!by.inForm || line === 'death') ? { by, line } : undefined;
  };
  switch (e.type) {
    // Only your own jumps can be heard, as with the sound of the jump itself.
    case 'jump': return e.by === 0 ? said(e.by, e.air ? 'leap' : 'jump') : undefined;
    case 'fire': return e.over ? said(e.by, 'overcast') : e.charge >= HEAVY_CHARGE ? said(e.by, 'cast') : undefined;
    case 'hit': return said(e.victim, e.damage >= HEAVY_HIT ? 'heavy' : 'light');
    case 'destroyed': return said(e.victim, 'death');
    default: return undefined;
  }
}

/** One player's voice, which says one thing at a time. */
export class Voice {
  private line: Line = 'jump';
  private until = 0;
  private last = new Map<Line, number>();

  /** Whether to say something now, by a clock in seconds. */
  wants(line: Line, now: number): boolean {
    const { rank, gap } = LINES[line];
    return now - (this.last.get(line) ?? -Infinity) >= gap && (now >= this.until || rank > LINES[this.line].rank);
  }

  speak(line: Line, now: number, seconds: number): void {
    this.line = line;
    this.until = now + seconds;
    this.last.set(line, now);
  }
}

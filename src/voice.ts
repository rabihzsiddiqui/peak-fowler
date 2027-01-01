import type { HunterId } from './sim/arsenal';
import type { GameEvent, Player } from './sim/game';

/*
 * When the hunters use their voice, and what for. The lines are the `voice-` files in src/assets/sounds: Kestrel's are
 * recordings, and Tusk's grunts, growls and roars, `voice-tusk-`, are hers made many times bigger. tools/cut-voice.mjs does both.
 * Quick shots and burning stay silent: a voice on everything that happens many times a second soon grates.
 */

/** `jump` is a breath, `leap` a jump in the air, `change` turning into the animal, `return` turning back, `strain` holding a charge,
 * `ram` the boar setting off on a charge, `cast` a charged shot and `overcast` one at its strongest, which is gold for Kestrel. */
export type Line = 'jump' | 'leap' | 'change' | 'return' | 'strain' | 'cast' | 'overcast' | 'ram' | 'light' | 'heavy' | 'death';

/** What a hunter's takes of a line are called. */
export const voiceName = (hunter: HunterId, line: Line) => (hunter === 'tusk' ? `voice-tusk-${line}` : `voice-${line}`);

/** A hit that takes this much health hurts badly: a charged Bolt, Ray, a direct Ember, the bird's seed or a boar. */
const HEAVY_HIT = 30;
/** Shots with at least this much charge get a shout. Those below sound like ordinary ones. */
const HEAVY_CHARGE = 0.5;

/**
 * Now and then they can be heard straining as they charge: from this much charge, in this share of charges. It ends about
 * when the shot is at its strongest.
 */
export const STRAIN = { from: 0.45, chance: 0.4 };

/** What matters more cuts short what matters less. `gap` is how many seconds must pass before the same is said again. */
const LINES: Record<Line, { rank: number; gap: number }> = {
  jump: { rank: 0, gap: 2 },
  leap: { rank: 1, gap: 1 },
  change: { rank: 2, gap: 1.5 },
  return: { rank: 2, gap: 1.5 },
  strain: { rank: 2, gap: 4 },
  cast: { rank: 3, gap: 2 },
  // Often he charges the moment he is a boar, and again as soon as he can. The first may cut in, the second is left out.
  ram: { rank: 3, gap: 2 },
  overcast: { rank: 4, gap: 0 },
  light: { rank: 5, gap: 1.2 },
  heavy: { rank: 6, gap: 0.6 },
  death: { rank: 7, gap: 0 },
};

/** How wide a mouth opens for the cries of pain, and for the calls of a jump: a breath from the ground, and a shout in the air. */
const CRIES: Partial<Record<Line, number>> = { light: 0.55, heavy: 0.85, death: 1 };
const CALLS: Partial<Record<Line, number>> = { jump: 0.32, leap: 0.6 };
/** Seconds between two measurements of how loud a line is, and how far ahead of the sound the mouth moves. */
const MEASURE = 0.02, AHEAD = 0.035;

/** How loud a recording is as it goes along, from 0 to 1, measured every fiftieth of a second. A mouth that follows it opens and shuts with the voice. */
export function loudnessOf(samples: Float32Array, rate: number): number[] {
  const size = Math.round(rate * MEASURE), loud: number[] = [];
  for (let from = 0; from < samples.length; from += size) {
    let sum = 0;
    const part = samples.subarray(from, from + size);
    for (const v of part) sum += v * v;
    loud.push(Math.sqrt(sum / part.length));
  }
  const most = Math.max(...loud) || 1;
  // A mouth is open wide long before the voice is at its loudest.
  return loud.map((v) => Math.min(1, (v / most) * 1.6) ** 0.7);
}

/** How far open a mouth is, some seconds into a recording. */
export function openAt(loud: number[], seconds: number): number {
  const at = (seconds + AHEAD) / MEASURE - 0.5, i = Math.floor(at), of = (k: number) => loud[Math.max(0, k)] ?? 0;
  return of(i) + (of(i + 1) - of(i)) * (at - i);
}

/** Who has something to say about an event, and what. */
export function lineFor(e: GameEvent, players: Player[]): { by: Player; line: Line } | undefined {
  const said = (id: number | undefined, line: Line) => {
    const by = id === undefined ? undefined : players[id];
    if (!by) return undefined;
    // The bird has no human voice. Kestrel is still heard on her way into it, and when she is defeated. Tusk is as much a beast as his boar.
    return by.hunter === 'tusk' || !by.inForm || line === 'change' || line === 'death' ? { by, line } : undefined;
  };
  switch (e.type) {
    // Only your own jumps can be heard, as with the sound of the jump itself.
    case 'jump': return e.by === 0 ? said(e.by, e.air ? 'leap' : 'jump') : undefined;
    case 'form': return said(e.by, players[e.by]!.inForm ? 'change' : 'return');
    case 'ram': return said(e.by, 'ram');
    case 'fire':
      if (e.charge < HEAVY_CHARGE) return undefined;
      // Tusk's Ember has nothing beyond a full charge.
      return said(e.by, e.over || (e.spell === 'ember' && e.charge >= 1) ? 'overcast' : 'cast');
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

  /** Whether they are straining at the moment. */
  straining(now: number): boolean {
    return this.line === 'strain' && now < this.until;
  }

  /** How wide the mouth goes for what can be heard at the moment, if that is a cry of pain or the call of a jump. */
  wide(now: number): { crying: number; calling: number } {
    const line = now < this.until ? this.line : undefined;
    return { crying: (line && CRIES[line]) ?? 0, calling: (line && CALLS[line]) ?? 0 };
  }

  /** Breaks off what is being said. */
  stop(): void {
    this.until = 0;
  }

  speak(line: Line, now: number, seconds: number): void {
    this.line = line;
    this.until = now + seconds;
    this.last.set(line, now);
  }
}

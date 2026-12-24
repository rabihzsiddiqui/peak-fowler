import { BOLT } from './sim/arsenal';
import type { Game, Player } from './sim/game';

/** Every sound file by name. Most come from `tools/bake-sounds.mjs`. A number at the end marks one of several takes. */
const FILES = import.meta.glob<string>('./assets/sounds/*.wav', { query: '?no-inline', import: 'default', eager: true });

/** Set so that each recording is about as loud to the ear, over its whole length, as the baked sounds around it. */
const VOLUMES: Record<string, number> = { 'ember-charged': 0.72, 'bolt-overcharge': 0.98, 'bolt-release': 0.56, takedown: 0.56 };
/** Ember and Bolt sound charged from here. Below it, a cast sounds like an ordinary one, only deeper. */
const HEAVY = 0.5;
/** A held Bolt is heard from this much charge, so that quick taps stay clean. */
const GATHERING = 0.15;
/** How long `bolt-charge` rises, in seconds, which is how long Bolt takes to fill. The rest of it repeats while Bolt is held. */
const RISE = BOLT.chargeTime;
/** The part that repeats, in seconds, up to the end of the sound. */
const HOLD = 1;
/** Gain at full volume. */
const LOUDEST = 0.25;

/** A sound that can still be cut short. */
interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const arriving = new Map<string, Promise<ArrayBuffer>>();

/**
 * Downloads a sound once, however often it is asked for. Sound stays out of the page itself, so that nobody has to wait
 * for it to get into the game.
 */
export function download(address: string): Promise<ArrayBuffer> {
  let bytes = arriving.get(address);
  if (!bytes) {
    bytes = fetch(address).then((answer) => {
      if (!answer.ok) throw new Error(`${address}: ${answer.status}`);
      return answer.arrayBuffer();
    });
    // After a failure, the next one to ask tries again.
    bytes.catch(() => arriving.delete(address));
    arriving.set(address, bytes);
  }
  return bytes;
}

/** The sounds of spells, hits and movement. */
export class Sound {
  private context?: AudioContext;
  private out?: GainNode;
  private loudness = 1; // of the event being played
  private takes = new Map<string, AudioBuffer[]>();
  private loaded?: Promise<void>;
  /** Each player's ready signal while it plays, so that letting go can cut it short. */
  private signals = new Map<number, Playing>();
  /** Each player's last quick Bolt. Its rumble is long, so the next one fades it out, or rapid fire would blur into a roar. */
  private bolts = new Map<number, Playing>();
  /** Each player's Bolt while it fills. */
  private charges = new Map<number, Playing>();
  /** From 0 to 1. */
  private volume = 1;

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.out) this.out.gain.value = this.level;
  }

  // Steps in volume sound larger when quiet, so square it to make the slider feel even.
  private get level(): number {
    return LOUDEST * this.volume ** 2;
  }

  /** Downloads every sound ahead of time. */
  prepare(): void {
    for (const address of Object.values(FILES)) download(address).catch(() => {});
  }

  /** Browsers only allow sound after a click or tap, so call this from one. */
  start(): void {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.out = this.context.createGain();
        this.out.gain.value = this.level;
        this.out.connect(this.context.destination);
        this.loaded = this.load(this.context);
      }
      void this.context.resume().catch(() => {});
    } catch {
      // The game plays fine in silence.
    }
  }

  private async load(context: AudioContext): Promise<void> {
    await Promise.all(Object.entries(FILES).map(async ([path, address]) => {
      const name = path.replace(/^.*\/|(-\d)?\.wav$/g, '');
      try {
        // Unpacking uses up what it is given, and nothing else needs it.
        const sound = await context.decodeAudioData(await download(address));
        this.takes.set(name, [...(this.takes.get(name) ?? []), sound]);
      } catch {
        // The game plays fine without one of its sounds.
      }
    }));
  }

  /** A full Bolt, to judge the volume by. Call it from a click or tap. */
  async sample(): Promise<void> {
    this.start();
    await this.loaded;
    this.loudness = 1;
    this.play('bolt-full');
  }

  /** Plays the latest tick's events as player 0 hears them: quieter with distance. */
  handle(game: Game): void {
    if (!this.volume || this.context?.state !== 'running') return;
    const ears = game.players[0]!.pos;
    const near = (from: Player['pos']) => Math.max(0, 1 - Math.hypot(from.x - ears.x, from.y - ears.y, from.z - ears.z) / 32) ** 2 * 0.7;
    for (const p of game.players) this.gather(p, p.id === 0 ? 1 : near(p.pos));
    for (const e of game.events) {
      const from = 'pos' in e ? e.pos : game.players[e.by]!.pos;
      const yours = e.by === 0;
      this.loudness = yours ? 1 : near(from);
      if (this.loudness < 0.02) continue;
      // Tusk is heavier, so his body sounds deeper.
      const kestrel = game.players[e.by]!.hunter === 'kestrel';
      const weight = kestrel ? 1 : 0.8;
      switch (e.type) {
        case 'fire':
          if (e.over) {
            this.fade(this.signals, e.by, 0.02);
            this.play('bolt-release');
          } else if (e.spell === 'ray') this.play('ray');
          else if (e.charge >= HEAVY) this.play(e.spell === 'ember' ? 'ember-charged' : 'bolt-full');
          else if (e.spell === 'bolt') {
            this.fade(this.bolts, e.by, 0.04);
            this.keep(this.bolts, e.by, this.play('bolt', 1 - 0.4 * e.charge));
          } else this.play(e.spell, 1 - 0.4 * e.charge);
          break;
        case 'charged':
          if (e.spell === 'bolt') this.keep(this.signals, e.by, this.play('bolt-overcharge'));
          else this.play('ember-ready');
          break;
        case 'burst': this.play('burst'); break;
        case 'burn': this.play('burn'); break;
        case 'hit':
          if (e.victim === 0) {
            this.loudness = 1;
            this.play('hurt');
          } else if (yours) this.play(e.victim === undefined ? 'chip' : 'hit');
          break;
        case 'destroyed':
          // Your own defeat is as loud as a takedown, whoever caused it.
          if (e.victim === 0) this.loudness = 1;
          this.play('takedown');
          break;
        case 'blast': this.play(e.seed ? 'bloom' : e.burning ? 'blast-burning' : 'blast'); break;
        case 'pad': this.play('pad'); break;
        case 'jump': if (yours) this.play('jump', weight); break;
        case 'land': if (yours) this.play('land', weight); break;
        case 'form': this.play(kestrel ? 'bird' : 'boar'); break;
        case 'ram': this.play('ram'); break;
        case 'mine': this.play('mine'); break;
        case 'pickup': if (yours) this.play('pickup'); break;
        case 'switch': if (yours) this.play('switch'); break;
      }
    }
  }

  /** Starts, follows and ends the build-up of one player's Bolt. Past a full charge, the ready signal takes over. */
  private gather(p: Player, loudness: number): void {
    const filling = p.spell === 'bolt' && p.charge > GATHERING && p.over < 1 && p.health > 0;
    const playing = this.charges.get(p.id);
    if (!filling) return this.fade(this.charges, p.id, 0.015);
    if (playing) return void playing.gain.gain.setTargetAtTime(loudness, this.context!.currentTime, 0.05);
    const sound = this.takes.get('bolt-charge')?.[0];
    if (!sound) return;
    const source = this.context!.createBufferSource(), gain = this.context!.createGain();
    source.buffer = sound;
    source.loop = true;
    source.loopStart = sound.duration - HOLD;
    source.loopEnd = sound.duration;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(loudness, this.context!.currentTime, 0.04);
    source.connect(gain).connect(this.out!);
    source.start(0, p.charge * RISE);
    this.charges.set(p.id, { source, gain });
  }

  /** Ends the sounds that would otherwise go on while the game stands still. */
  pause(): void {
    for (const player of [...this.charges.keys()]) this.fade(this.charges, player, 0.015);
  }

  /** Plays one take of a sound. A lower `pitch` is deeper and slower. */
  private play(name: string, pitch = 1): Playing | undefined {
    const takes = this.takes.get(name);
    if (!takes) return undefined;
    // The take just played goes to the back, and only the ones before it are in the running.
    const [take] = takes.splice(Math.floor(Math.random() * Math.max(1, takes.length - 1)), 1);
    takes.push(take!);
    const source = this.context!.createBufferSource(), gain = this.context!.createGain();
    source.buffer = take!;
    // Repeats vary a little, as real ones do. The recordings stay as they were made.
    source.playbackRate.value = name in VOLUMES ? 1 : pitch * (0.96 + 0.08 * Math.random());
    gain.gain.value = (VOLUMES[name] ?? 1) * this.loudness;
    source.connect(gain).connect(this.out!);
    source.start();
    return { source, gain };
  }

  /** Remembers a player's sound, so that it can be cut short. */
  private keep(sounds: Map<number, Playing>, player: number, playing?: Playing): void {
    if (playing) sounds.set(player, playing);
  }

  /** Fades a player's sound out: to about a third in `seconds`, and gone soon after. */
  private fade(sounds: Map<number, Playing>, player: number, seconds: number): void {
    const playing = sounds.get(player);
    if (!playing) return;
    sounds.delete(player);
    const now = this.context!.currentTime;
    playing.gain.gain.setTargetAtTime(0, now, seconds);
    playing.source.stop(now + seconds * 8);
  }
}

import type { Game } from './sim/game';

/** Every sound file by name. Most come from `tools/bake-sounds.mjs`. A number at the end marks one of several takes. */
const FILES = import.meta.glob<string>('./assets/sounds/*.wav', { query: '?inline', import: 'default', eager: true });

/** Set so that each recording is about as loud to the ear, over its whole length, as the baked sounds around it. */
const VOLUMES: Record<string, number> = { 'ember-charged': 0.72, 'bolt-overcharge': 0.98, 'bolt-release': 0.56, takedown: 0.56 };
/** Ember and Bolt sound charged from here. Below it, a cast sounds like an ordinary one, only deeper. */
const HEAVY = 0.5;
/** Gain at full volume. */
const LOUDEST = 0.25;

/** Decodes a sound that ships inside the page as a data address. */
export function decode(context: AudioContext, address: string): Promise<AudioBuffer> {
  const text = atob(address.slice(address.indexOf(',') + 1));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return context.decodeAudioData(bytes.buffer);
}

/** The sounds of spells, hits and movement. */
export class Sound {
  private context?: AudioContext;
  private out?: GainNode;
  private loudness = 1; // of the event being played
  private takes = new Map<string, AudioBuffer[]>();
  private loaded?: Promise<void>;
  /** Each player's ready signal while it plays, so that letting go can cut it short. */
  private signals = new Map<number, { source: AudioBufferSourceNode; gain: GainNode }>();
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

  /** Browsers only allow sound after a click or tap, so call this from one. */
  start(): void {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.out = this.context.createGain();
        this.out.gain.value = this.level;
        this.out.connect(this.context.destination);
        this.loaded = this.load(this.context).catch(() => {});
      }
      void this.context.resume().catch(() => {});
    } catch {
      // The game plays fine in silence.
    }
  }

  private async load(context: AudioContext): Promise<void> {
    await Promise.all(Object.entries(FILES).map(async ([path, address]) => {
      const name = path.replace(/^.*\/|(-\d)?\.wav$/g, '');
      const sound = await decode(context, address);
      this.takes.set(name, [...(this.takes.get(name) ?? []), sound]);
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
    for (const e of game.events) {
      const from = 'pos' in e ? e.pos : game.players[e.by]!.pos;
      const away = Math.hypot(from.x - ears.x, from.y - ears.y, from.z - ears.z);
      const yours = e.by === 0;
      this.loudness = yours ? 1 : Math.max(0, 1 - away / 32) ** 2 * 0.7;
      if (this.loudness < 0.02) continue;
      // Tusk is heavier, so his body sounds deeper.
      const kestrel = game.players[e.by]!.hunter === 'kestrel';
      const weight = kestrel ? 1 : 0.8;
      switch (e.type) {
        case 'fire':
          if (e.over) {
            this.hush(e.by);
            this.play('bolt-release');
          } else if (e.spell === 'ray') this.play('ray');
          else if (e.charge >= HEAVY) this.play(e.spell === 'ember' ? 'ember-charged' : 'bolt-full');
          else this.play(e.spell, 1 - 0.4 * e.charge);
          break;
        case 'charged':
          if (e.spell === 'bolt') this.play('bolt-overcharge', 1, e.by);
          else this.play('ember-ready');
          break;
        case 'burst': this.play('burst'); break;
        case 'burn': this.play('burn'); break;
        case 'hit':
          if (e.victim === 0) {
            this.loudness = 1;
            this.play('hurt');
          } else if (yours) this.play('hit');
          break;
        case 'destroyed':
          // Your own defeat is as loud as a takedown, whoever caused it.
          if (e.victim === 0) this.loudness = 1;
          this.play('takedown');
          break;
        case 'blast': this.play(e.burning ? 'blast-burning' : 'blast'); break;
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

  /** Plays one take of a sound. A lower `pitch` is deeper and slower. `signal` names the player whose ready signal this is. */
  private play(name: string, pitch = 1, signal?: number): void {
    const takes = this.takes.get(name);
    if (!takes) return;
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
    if (signal !== undefined) this.signals.set(signal, { source, gain });
  }

  /** Fades a player's ready signal out quickly. */
  private hush(player: number): void {
    const signal = this.signals.get(player);
    if (!signal) return;
    this.signals.delete(player);
    signal.gain.gain.setTargetAtTime(0, this.context!.currentTime, 0.02);
    signal.source.stop(this.context!.currentTime + 0.15);
  }
}

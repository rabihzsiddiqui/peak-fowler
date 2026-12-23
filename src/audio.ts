import boltOvercharge from './assets/sounds/bolt-overcharge.wav?inline';
import boltRelease from './assets/sounds/bolt-release.wav?inline';
import emberCharged from './assets/sounds/ember-charged.wav?inline';
import takedown from './assets/sounds/takedown.wav?inline';
import type { Game } from './sim/game';

const RECORDINGS = { emberCharged, boltOvercharge, boltRelease, takedown };

/** Set so that each recording is about as loud to the ear, over its whole length, as the synthesised sounds around it. */
const VOLUMES: Record<keyof typeof RECORDINGS, number> = { emberCharged: 0.72, boltOvercharge: 0.98, boltRelease: 0.56, takedown: 0.56 };
/** Ember counts as charged from here. Below it, a cast sounds like an ordinary one. */
const HEAVY_EMBER = 0.5;

/** Gain at full volume. */
const LOUDEST = 0.25;

/** Decodes a sound that ships inside the page as a data address. */
export function decode(context: AudioContext, address: string): Promise<AudioBuffer> {
  const text = atob(address.slice(address.indexOf(',') + 1));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return context.decodeAudioData(bytes.buffer);
}

/** Four recordings for the big moments, and small synthesised sounds for the rest. */
export class Sound {
  private context?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private loudness = 1; // of the event being played
  private recordings = new Map<string, AudioBuffer>();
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
        const { sampleRate } = this.context;
        this.noise = this.context.createBuffer(1, sampleRate, sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        void this.load(this.context).catch(() => {});
      }
      void this.context.resume().catch(() => {});
    } catch {
      // The game plays fine in silence.
    }
  }

  private async load(context: AudioContext): Promise<void> {
    for (const [name, address] of Object.entries(RECORDINGS)) {
      this.recordings.set(name, await decode(context, address));
    }
  }

  /** A full Bolt, to judge the volume by. Call it from a click or tap. */
  sample(): void {
    this.start();
    if (!this.context) return;
    this.loudness = 1;
    this.tone('triangle', 700, 420, 0.3, 0.6);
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
      switch (e.type) {
        case 'fire':
          if (e.over) {
            this.hush(e.by);
            this.play('boltRelease');
          } else if (e.spell === 'ray') this.tone('triangle', 1700, 420, 0.4, 0.9);
          else if (e.spell === 'ember' && e.charge >= HEAVY_EMBER) this.play('emberCharged');
          else if (e.spell === 'ember') this.tone('sine', 190 - 60 * e.charge, 60 - 20 * e.charge, 0.22 + 0.2 * e.charge, 1);
          else this.tone('triangle', 1300 - 600 * e.charge, 420, 0.1 + 0.2 * e.charge, 0.3 + 0.3 * e.charge);
          break;
        case 'charged':
          if (e.spell === 'bolt') this.play('boltOvercharge', e.by);
          else {
            this.tone('sawtooth', 62, 125, 0.4, 0.4);
            this.hiss(0.45, 900, 0.6);
          }
          break;
        case 'burst':
          this.hiss(0.35, 2600, 0.8);
          this.tone('triangle', 1400, 180, 0.3, 0.6);
          break;
        case 'burn': this.hiss(0.14, 1900, e.victim === 0 ? 0.6 : 0.35); break;
        case 'hit':
          if (yours && e.victim !== 0) this.tone('triangle', 1250, 1000, 0.05, 0.6);
          if (e.victim === 0) {
            this.loudness = 1;
            this.tone('sine', 170, 80, 0.12, 0.9);
          }
          break;
        case 'destroyed':
          // Your own defeat is as loud as a takedown, whoever caused it.
          if (e.victim === 0) this.loudness = 1;
          this.play('takedown');
          break;
        case 'blast':
          this.hiss(e.burning ? 0.75 : 0.45, 700, 1.4);
          if (e.burning) this.tone('sine', 95, 38, 0.5, 1);
          break;
        case 'pad': this.tone('sine', 240, 900, 0.35, 0.5); break;
        case 'jump': if (yours) this.tone('sine', 260, 460, 0.1, 0.35); break;
        case 'land': if (yours) this.hiss(0.06, 400, 0.4); break;
        case 'form':
          // A rush of wings for the bird, a grunt and a thud for the boar.
          if (game.players[e.by]!.hunter === 'kestrel') {
            this.hiss(0.4, 1500, 0.45);
            this.tone('triangle', 240, 760, 0.34, 0.3);
          } else {
            this.hiss(0.35, 380, 0.8);
            this.tone('sawtooth', 150, 62, 0.36, 0.35);
          }
          break;
        case 'ram': this.hiss(0.3, 1300, 0.9); break;
        case 'mine': this.tone('sine', 520, 340, 0.08, 0.5); break;
        case 'pickup': if (yours) this.tone('triangle', 520, 1040, 0.18, 0.7); break;
        case 'switch': if (yours) this.tone('square', 340, 420, 0.04, 0.2); break;
      }
    }
  }

  /** Plays a recording. `signal` names the player whose ready signal this is. */
  private play(name: keyof typeof RECORDINGS, signal?: number): void {
    const buffer = this.recordings.get(name);
    if (!buffer) return;
    const source = this.context!.createBufferSource(), gain = this.context!.createGain();
    source.buffer = buffer;
    gain.gain.value = VOLUMES[name] * this.loudness;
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

  private envelope(seconds: number, volume: number): GainNode {
    const gain = this.context!.createGain();
    const now = this.context!.currentTime;
    gain.gain.setValueAtTime(volume * this.loudness, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    gain.connect(this.out!);
    return gain;
  }

  private tone(type: OscillatorType, from: number, to: number, seconds: number, volume: number): void {
    const now = this.context!.currentTime;
    const oscillator = this.context!.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
    oscillator.connect(this.envelope(seconds, volume));
    oscillator.start(now);
    oscillator.stop(now + seconds);
  }

  private hiss(seconds: number, cutoff: number, volume: number): void {
    const source = this.context!.createBufferSource();
    source.buffer = this.noise!;
    const filter = this.context!.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    source.connect(filter).connect(this.envelope(seconds, volume));
    source.start();
    source.stop(this.context!.currentTime + seconds);
  }
}

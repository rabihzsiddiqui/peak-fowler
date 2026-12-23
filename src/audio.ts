import type { Game } from './sim/game';

/** Small synthesised sounds, so there is nothing to download. */
export class Sound {
  private context?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private loudness = 1; // of the event being played
  on = true;

  /** Browsers only allow sound after a click or tap, so call this from one. */
  start(): void {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.out = this.context.createGain();
        this.out.gain.value = 0.25;
        this.out.connect(this.context.destination);
        const { sampleRate } = this.context;
        this.noise = this.context.createBuffer(1, sampleRate, sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      void this.context.resume().catch(() => {});
    } catch {
      // The game plays fine in silence.
    }
  }

  /** Plays the latest tick's events as player 0 hears them: quieter with distance. */
  handle(game: Game): void {
    if (!this.on || this.context?.state !== 'running') return;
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
            this.tone('sawtooth', 900, 110, 0.38, 0.45);
            this.tone('triangle', 1500, 300, 0.3, 0.7);
          } else if (e.spell === 'ray') this.tone('triangle', 1700, 420, 0.4, 0.9);
          else if (e.spell === 'ember') this.tone('sine', 190 - 60 * e.charge, 60 - 20 * e.charge, 0.22 + 0.2 * e.charge, 1);
          else this.tone('triangle', 1300 - 600 * e.charge, 420, 0.1 + 0.2 * e.charge, 0.3 + 0.3 * e.charge);
          break;
        case 'charged':
          if (e.spell === 'bolt') {
            // Three quick rising notes, like a struck glass.
            [880, 1175, 1760].forEach((note, i) => this.tone('sine', note, note * 1.01, 0.16 + i * 0.12, 0.55, i * 0.055));
          } else {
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
          this.tone('triangle', 620, 1500, 0.16, 0.8);
          this.hiss(0.25, 2400, 0.5);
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

  private envelope(seconds: number, volume: number, delay = 0): GainNode {
    const gain = this.context!.createGain();
    const now = this.context!.currentTime + delay;
    gain.gain.setValueAtTime(volume * this.loudness, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    gain.connect(this.out!);
    return gain;
  }

  private tone(type: OscillatorType, from: number, to: number, seconds: number, volume: number, delay = 0): void {
    const now = this.context!.currentTime + delay;
    const oscillator = this.context!.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
    oscillator.connect(this.envelope(seconds, volume, delay));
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

import type { GameEvent } from './sim/game';

/** Small synthesised sounds, so there is nothing to download. */
export class Sound {
  private context?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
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

  handle(events: GameEvent[]): void {
    if (!this.on || this.context?.state !== 'running') return;
    for (const e of events) {
      switch (e.type) {
        case 'fire':
          if (e.weapon === 'beam') this.tone('sawtooth', 1400, 180, 0.35, 0.5);
          else if (e.weapon === 'lob') this.tone('sine', 190, 60, 0.22, 1);
          else this.tone('square', 880 - 500 * e.charge, 180, 0.09 + 0.2 * e.charge, 0.3 + 0.3 * e.charge);
          break;
        case 'hit': this.tone('triangle', 1250, 1000, 0.05, 0.6); break;
        case 'destroyed':
          this.tone('triangle', 620, 1500, 0.16, 0.8);
          this.hiss(0.25, 2400, 0.5);
          break;
        case 'blast': this.hiss(0.45, 700, 1.4); break;
        case 'jump': this.tone('sine', 260, 460, 0.1, 0.35); break;
        case 'land': this.hiss(0.06, 400, 0.4); break;
        case 'form': this.tone('sawtooth', 130, 420, 0.14, 0.35); break;
        case 'ram': this.hiss(0.3, 1300, 0.9); break;
        case 'mine': this.tone('sine', 520, 340, 0.08, 0.5); break;
        case 'pickup': this.tone('triangle', 520, 1040, 0.18, 0.7); break;
        case 'switch': this.tone('square', 340, 420, 0.04, 0.2); break;
      }
    }
  }

  private envelope(seconds: number, volume: number): GainNode {
    const gain = this.context!.createGain();
    const now = this.context!.currentTime;
    gain.gain.setValueAtTime(volume, now);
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
    oscillator.start();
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

import track from './assets/music/match.m4a?inline';
import { decode } from './audio';

/**
 * Where the track repeats, in seconds. The file ends with its own opening mixed under its last notes,
 * so both of these are the same moment of music and the jump back can't be heard.
 */
const LOOP_START = 1.9556;
const LOOP_END = 242.9;
/** How long the end blends into the start, to hide the small differences that compression leaves. */
const BLEND = 0.02;
/** Gain at full volume. The track is mastered far louder than the game's sounds. */
const LOUDEST = 0.5;
const FADE = 0.4;

/** The match music. It has its own audio context, so that pausing it keeps its place. */
export class Music {
  private context?: AudioContext;
  private out?: GainNode;
  private buffer?: AudioBuffer;
  private source?: AudioBufferSourceNode;
  private playing = false;
  private timer = 0;
  /** From 0 to 1. */
  private volume = 1;

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.playing) this.fadeTo(this.level);
  }

  /** Plays from where it was paused. Call it from a click or tap. With `seconds`, it pauses again after that long. */
  play(seconds?: number): void {
    if (!this.volume) return this.pause();
    clearTimeout(this.timer);
    this.playing = true;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.out = this.context.createGain();
        this.out.gain.value = 0;
        this.out.connect(this.context.destination);
        void this.load(this.context).catch(() => {});
      }
      void this.context.resume().catch(() => {});
      this.begin();
      this.fadeTo(this.level);
    } catch {
      // The game plays fine without music.
    }
    if (seconds) this.timer = window.setTimeout(() => this.pause(), seconds * 1000);
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.timer);
    this.fadeTo(0);
    this.timer = window.setTimeout(() => void this.context?.suspend().catch(() => {}), FADE * 1000);
  }

  /** Goes back to the beginning. */
  rewind(): void {
    this.source?.stop();
    this.source?.disconnect();
    this.source = undefined;
    if (this.playing) this.begin();
  }

  // Steps in volume sound larger when quiet, so square it to make the slider feel even.
  private get level(): number {
    return LOUDEST * this.volume ** 2;
  }

  private fadeTo(level: number): void {
    this.out?.gain.setTargetAtTime(level, this.context!.currentTime, FADE / 5);
  }

  private begin(): void {
    if (this.source || !this.buffer) return;
    this.source = this.context!.createBufferSource();
    Object.assign(this.source, { buffer: this.buffer, loop: true, loopStart: LOOP_START, loopEnd: LOOP_END });
    this.source.connect(this.out!);
    this.source.start();
  }

  private async load(context: AudioContext): Promise<void> {
    const buffer = await decode(context, track);
    const start = Math.round(LOOP_START * buffer.sampleRate);
    const end = Math.round(LOOP_END * buffer.sampleRate);
    const blend = Math.round(BLEND * buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = -blend; i < 0; i++) data[end + i]! += (data[start + i]! - data[end + i]!) * (1 + i / blend);
    }
    this.buffer = buffer;
    if (this.playing) this.begin();
  }
}

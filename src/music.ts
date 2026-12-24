import match from './assets/music/match.mp3?no-inline';
import menu from './assets/music/menu.mp3?no-inline';
import { download } from './audio';

/**
 * Each track and where it repeats, in seconds. The files end with their own opening mixed under the last notes,
 * so both of these are the same moment of music and the jump back can't be heard.
 */
const TRACKS = {
  match: { file: match, start: 1.9556, end: 242.9 },
  menu: { file: menu, start: 0.37, end: 201.46 },
};
type Track = keyof typeof TRACKS;

/** How long the end blends into the start, to hide the small differences that compression leaves. */
const BLEND = 0.02;
/** Gain at full volume. The tracks are mastered far louder than the game's sounds. */
const LOUDEST = 0.5;
const FADE = 0.4;

/**
 * Plays one track at a time. It has its own audio context, so that pausing keeps the place.
 * Only the current track stays unpacked, as each takes about 90 MB of memory.
 */
export class Music {
  private context?: AudioContext;
  private out?: GainNode;
  private track?: Track;
  private buffer?: AudioBuffer;
  private source?: AudioBufferSourceNode;
  private voice?: GainNode; // of the source, so one track can fade out as another starts
  private playing = false;
  private timer = 0;
  /** From 0 to 1. */
  private volume = 1;

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.playing) this.fadeTo(this.level);
  }

  /** Downloads a track ahead of time, so that it can start at once. */
  async prepare(track: Track): Promise<void> {
    if (this.volume) await download(TRACKS[track].file).catch(() => {});
  }

  /**
   * Plays a track from where it was paused, or from the beginning after another one. With `seconds`, it pauses again
   * after that long. Browsers stay silent until this is called from a click or tap.
   */
  play(track: Track, seconds?: number): void {
    if (!this.volume) return this.pause();
    clearTimeout(this.timer);
    this.playing = true;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.out = this.context.createGain();
        this.out.gain.value = 0;
        this.out.connect(this.context.destination);
      }
      if (track !== this.track) {
        this.stop();
        this.track = track;
        void this.load(track).catch(() => {
          // Forget the track, so that the next call tries again.
          if (this.track === track) this.track = undefined;
        });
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

  /** Fades the track out and forgets its place. */
  stop(): void {
    if (this.source) {
      const now = this.context!.currentTime;
      if (this.context!.state === 'running') this.voice!.gain.setTargetAtTime(0, now, FADE / 5);
      else this.voice!.disconnect();
      this.source.stop(now + FADE);
    }
    this.track = this.buffer = this.source = undefined;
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
    const { start, end } = TRACKS[this.track!];
    this.voice = this.context!.createGain();
    this.voice.connect(this.out!);
    this.source = this.context!.createBufferSource();
    Object.assign(this.source, { buffer: this.buffer, loop: true, loopStart: start, loopEnd: end });
    this.source.connect(this.voice);
    this.source.start();
  }

  private async load(track: Track): Promise<void> {
    const buffer = await this.context!.decodeAudioData((await download(TRACKS[track].file)).slice(0));
    if (this.track !== track) return;
    const start = Math.round(TRACKS[track].start * buffer.sampleRate);
    const end = Math.round(TRACKS[track].end * buffer.sampleRate);
    const blend = Math.round(BLEND * buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = -blend; i < 0; i++) data[end + i]! += (data[start + i]! - data[end + i]!) * (1 + i / blend);
    }
    this.buffer = buffer;
    if (this.playing) this.begin();
  }
}

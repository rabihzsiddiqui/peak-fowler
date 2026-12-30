import { buildupOf, Pulse } from './buildups';
import { chargeable, type Game, type Player } from './sim/game';
import { jumpTimes } from './render/change';
import type { Heard } from './render/expression';
import { lineFor, loudnessOf, openAt, STRAIN, Voice, voiceName, type Line } from './voice';

/** Every sound file by name. Most come from `tools/bake-sounds.mjs`, and the voices from `tools/cut-voice.mjs`. A number at the end marks one of several takes. */
const FILES = import.meta.glob<string>('./assets/sounds/*.wav', { query: '?no-inline', import: 'default', eager: true });

/** Set so that each recording is about as loud to the ear, over its whole length, as the baked sounds around it. */
const VOLUMES: Record<string, number> = { 'ember-charged': 0.72, 'bolt-overcharge': 0.98, 'bolt-release': 0.56, takedown: 0.56 };
/** Ember and Bolt sound charged from here. Below it, a cast sounds like an ordinary one, only deeper. */
const HEAVY = 0.5;
/** Seconds into the recording of the boar at which his weight comes down. */
const BLOW = 0.26;
/** Hawk and Ivory are as good as twins of Kestrel and Tusk, so a slightly deeper voice tells them apart. */
const TWIN = 0.93;
/** The sounds of the menu's buttons. */
const MENU = /\/(press|start)(-\d+)?\.wav$/;
/** Gain at full volume. */
const LOUDEST = 0.25;

/** A sound that can still be cut short. */
interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** When it began, by the clock of the sound. */
  from: number;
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
  private voiceOut?: GainNode;
  private loudness = 1; // of the event being played
  private takes = new Map<string, AudioBuffer[]>();
  private loaded?: Promise<void>;
  /** Each player's ready signal while it plays, so that letting go can cut it short. */
  private signals = new Map<number, Playing>();
  /** Each player's last quick Bolt. Its rumble is long, so the next one fades it out, or rapid fire would blur into a roar. */
  private bolts = new Map<number, Playing>();
  private pulses = new Map<string, Pulse>();
  /** Each player's spell while it charges, and which of the build-ups it is. */
  private charges = new Map<number, Playing & { name: string }>();
  /** What each player is saying, and when they may speak again. */
  private voices = new Map<number, Voice>();
  private words = new Map<number, Playing>();
  /** How loud a recording is as it goes along, for those that move a mouth. */
  private measured = new Map<AudioBuffer, number[]>();
  /** Who has had their chance to strain in this charge, and the shout that finishes what they began. */
  private strained = new Set<number>();
  private finish = new Map<number, AudioBuffer>();
  /** Every sound by the name of its file. */
  private files = new Map<string, AudioBuffer>();
  /** From 0 to 1, for everything but the voices, and for the voices. */
  private volume = 1;
  private voiceVolume = 1;

  setVolume(volume: number, voices: number): void {
    this.volume = volume;
    this.voiceVolume = voices;
    this.level();
  }

  private level(): void {
    if (!this.out || !this.voiceOut) return;
    // Steps in volume sound larger when quiet, so square it to make the slider feel even.
    this.out.gain.value = LOUDEST * this.volume ** 2;
    this.voiceOut.gain.value = LOUDEST * this.voiceVolume ** 2;
  }

  /** Downloads every sound ahead of time. */
  prepare(): void {
    for (const address of Object.values(FILES)) download(address).catch(() => {});
    // The click that lets sound begin is on a button that should be heard, so those are unpacked before there is any sound.
    try {
      void this.unpack(new OfflineAudioContext(1, 1, 48000), (path) => MENU.test(path));
    } catch {
      // The buttons stay silent.
    }
  }

  /** Browsers only allow sound after a click or tap, so call this from one. */
  start(): void {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.out = this.context.createGain();
        this.out.connect(this.context.destination);
        this.voiceOut = this.context.createGain();
        this.voiceOut.connect(this.context.destination);
        this.level();
        this.loaded = this.unpack(this.context, (path) => !MENU.test(path));
      }
      void this.context.resume().catch(() => {});
    } catch {
      // The game plays fine in silence.
    }
  }

  /** Whether the browser still waits for the player to touch the page before it lets any sound out. */
  get silenced(): boolean {
    return this.context?.state === 'suspended';
  }

  private async unpack(context: BaseAudioContext, wanted: (path: string) => boolean): Promise<void> {
    await Promise.all(Object.entries(FILES).filter(([path]) => wanted(path)).map(async ([path, address]) => {
      const name = path.replace(/^.*\/|(-\d+)?\.wav$/g, '');
      try {
        // Unpacking uses up what it is given, and nothing else needs it.
        const sound = await context.decodeAudioData(await download(address));
        this.files.set(path.replace(/^.*\/|\.wav$/g, ''), sound);
        this.takes.set(name, [...(this.takes.get(name) ?? []), sound]);
      } catch {
        // The game plays fine without one of its sounds.
      }
    }));
  }

  /** Plays one sound to judge the volume by. Call it from a click or tap. */
  async sample(name: string): Promise<void> {
    this.start();
    await this.loaded;
    this.loudness = 1;
    this.play(name);
  }

  /** The sound of a button in the menu: `start` for one that leads into the game. Call it from a click or tap. */
  press(name: 'press' | 'start'): void {
    this.start();
    if (!this.volume || !this.out) return;
    this.loudness = 1;
    this.play(name);
  }

  /** Plays the latest tick's events as player 0 hears them: quieter with distance. */
  handle(game: Game): void {
    if (!(this.volume || this.voiceVolume) || this.context?.state !== 'running') return;
    const ears = game.players[0]!.pos;
    const near = (from: Player['pos']) => Math.max(0, 1 - Math.hypot(from.x - ears.x, from.y - ears.y, from.z - ears.z) / 32) ** 2 * 0.7;
    for (const p of game.players) this.gather(p, p.id === 0 ? 1 : near(p.pos));
    for (const e of game.events) {
      const said = lineFor(e, game.players);
      if (said) this.say(said.by, said.line, said.by.id === 0 ? 1 : near(said.by.pos));
    }
    // A charged Bolt has its own blow to the body, instead of the smack of a quick one.
    const slammed = game.events.some((e) => e.type === 'burst' && e.by === 0 && e.body && e.charge >= HEAVY);
    // So does the boar, for both of you.
    const rammed = game.events.some((e) => e.type === 'slam' && e.by === 0);
    const trampled = game.events.some((e) => e.type === 'slam' && e.victim === 0);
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
          if (e.over) this.play('bolt-release');
          else if (e.spell === 'ray') this.play('ray');
          else if (e.charge >= HEAVY) {
            this.play(e.spell === 'ember' ? 'ember-charged' : 'bolt-full');
            if (e.spell === 'ember' && e.charge >= 1) this.play('ember-heave');
          } else if (e.spell === 'bolt') {
            this.fade(this.bolts, e.by, 0.04);
            this.keep(this.bolts, e.by, this.play('bolt', 1 - 0.4 * e.charge));
          } else this.play(e.spell, 1 - 0.4 * e.charge);
          break;
        case 'charged':
          this.keep(this.signals, e.by, this.play(e.spell === 'bolt' ? 'bolt-overcharge' : 'ember-ready'));
          break;
        case 'burst':
          if (e.charge < HEAVY) break;
          this.play(e.over ? 'burst' : 'bolt-land');
          if (yours && e.body) this.play('slam');
          break;
        case 'burn': this.play('burn'); break;
        case 'hit':
          if (e.victim === 0) {
            this.loudness = 1;
            if (!trampled) this.play('hurt');
          } else if (yours && e.victim === undefined) this.play('chip');
          else if (yours && !slammed && !rammed) this.play('hit');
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
        case 'form':
          if (kestrel) this.play('bird');
          else this.pounce(game.players[e.by]!, yours);
          break;
        case 'ram': this.play('ram'); break;
        case 'slam':
          if (e.victim === 0) this.loudness = 1;
          this.play('thud');
          break;
        case 'shock':
          this.loudness *= 0.65 + 0.35 * e.force;
          this.play('shock', 1.12 - 0.22 * e.force);
          break;
        case 'mine': this.play('mine'); break;
        case 'pickup': if (yours) this.play('pickup'); break;
        case 'switch': if (yours) this.play('switch'); break;
      }
    }
  }

  /**
   * Starts, follows and ends the build-up of one player's spell. Kestrel's settles into a
   * hum under her ready signal, for as long as she holds the gold Bolt. Tusk's fire goes on roaring under his.
   */
  private gather(p: Player, loudness: number): void {
    const held = chargeable(p) && p.charge > 0 && p.health > 0;
    // Whatever ends a charge cuts its ready signal short.
    if (!held) this.fade(this.signals, p.id, 0.02);
    this.strain(p, held, loudness);
    const buildup = buildupOf(p);
    if (!buildup) return this.fade(this.charges, p.id, 0.015);
    const { name, rise, hold, ease } = buildup;
    const playing = this.charges.get(p.id);
    if (playing?.name === name) return void playing.gain.gain.setTargetAtTime(loudness, this.context!.currentTime, Math.max(ease, 0.05));
    // One flows into the other.
    this.fade(this.charges, p.id, 0.1);
    const sound = this.takes.get(name)?.[0];
    if (!sound) return;
    const source = this.context!.createBufferSource(), gain = this.context!.createGain();
    source.buffer = sound;
    source.loop = true;
    source.loopStart = sound.duration - hold;
    source.loopEnd = sound.duration;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(loudness, this.context!.currentTime, ease);
    source.connect(gain).connect(this.out!);
    source.start(0, p.charge * rise);
    this.charges.set(p.id, { source, gain, from: this.context!.currentTime - p.charge * rise, name });
  }

  /** How long a player's build-up has been playing, from the start of its recording, if it is this one that can be heard. */
  playedFor(player: number, name: string): number | undefined {
    const playing = this.charges.get(player);
    return this.volume && this.context?.state === 'running' && playing?.name === name ? this.context.currentTime - playing.from : undefined;
  }

  /** How a sound swells and fades, once it is there. */
  pulseOf(name: string): Pulse | undefined {
    const sound = this.takes.get(name)?.[0];
    if (!sound) return undefined;
    let pulse = this.pulses.get(name);
    if (!pulse) this.pulses.set(name, (pulse = new Pulse(sound.getChannelData(0), sound.sampleRate)));
    return pulse;
  }

  /** Has a player say something, unless they are busy saying something that matters more, or said it a moment ago. */
  private say(p: Player, line: Line, loudness: number): void {
    const name = voiceName(p.hunter, line), takes = this.takes.get(name);
    if (loudness < 0.02 || !takes) return;
    let voice = this.voices.get(p.id);
    if (!voice) this.voices.set(p.id, (voice = new Voice()));
    const now = this.context!.currentTime;
    if (!voice.wants(line, now)) return;
    this.fade(this.words, p.id, 0.015);
    this.loudness = loudness;
    const said = this.play(name, p.alternate ? TWIN : 1, line === 'overcast' ? this.finish.get(p.id) : undefined)!;
    if (line === 'strain') {
      const [file] = [...this.files].find(([, sound]) => sound === said.source.buffer)!;
      const shout = this.files.get(file.replace('strain', 'overcast'));
      if (shout) this.finish.set(p.id, shout);
    }
    voice.speak(line, now, said.source.buffer!.duration / said.source.playbackRate.value);
    this.keep(this.words, p.id, said);
  }

  /** Now and then has a hunter strain as they charge. Their strongest shot then gets the shout from the same recording. */
  private strain(p: Player, held: boolean, loudness: number): void {
    if (!held) {
      this.strained.delete(p.id);
      const voice = this.voices.get(p.id);
      if (voice?.straining(this.context!.currentTime)) {
        voice.stop();
        this.fade(this.words, p.id, 0.03);
      }
    } else if (p.charge >= STRAIN.from && !this.strained.has(p.id)) {
      this.strained.add(p.id);
      this.finish.delete(p.id);
      if (Math.random() < STRAIN.chance) this.say(p, 'strain', loudness);
    }
  }

  /** What can be heard from a player right now that moves their face. Their mouth follows how loud the voice is. */
  heard(player: number): Heard {
    const voice = this.voices.get(player), said = this.words.get(player), now = this.context?.currentTime ?? 0;
    if (!voice || !said) return {};
    const { crying, calling } = voice.wide(now), straining = voice.straining(now);
    if (!crying && !calling) return { straining };
    const { buffer, playbackRate } = said.source, take = buffer!;
    let loud = this.measured.get(take);
    if (!loud) this.measured.set(take, (loud = loudnessOf(take.getChannelData(0), take.sampleRate)));
    const open = openAt(loud, (now - said.from) * playbackRate.value);
    return { straining, crying: crying * open, calling: calling * open };
  }

  /** Ends the sounds that would otherwise go on while the game stands still. */
  pause(): void {
    for (const player of [...this.charges.keys()]) this.fade(this.charges, player, 0.015);
  }

  /** Tusk jumps into his boar and out of it, and the blow is heard as he lands. In the air there is nothing to wait for. */
  private pounce(p: Player, yours: boolean): void {
    const { off, down } = p.grounded ? jumpTimes(p.inForm) : { off: 0, down: 0 };
    if (off && yours) this.play('jump', 0.8, undefined, off);
    this.play('boar', 1, undefined, Math.max(0, down - BLOW));
  }

  /** Plays one take of a sound after `wait` seconds, any take unless `wanted` says which. A lower `pitch` is deeper and slower. */
  private play(name: string, pitch = 1, wanted?: AudioBuffer, wait = 0): Playing | undefined {
    const takes = this.takes.get(name);
    if (!takes) return undefined;
    // The take just played goes to the back, and only the ones before it are in the running.
    const at = wanted ? takes.indexOf(wanted) : Math.floor(Math.random() * Math.max(1, takes.length - 1));
    const [take] = takes.splice(at, 1);
    takes.push(take!);
    const source = this.context!.createBufferSource(), gain = this.context!.createGain();
    source.buffer = take!;
    // Repeats vary a little, as real ones do. The recordings stay as they were made.
    source.playbackRate.value = name in VOLUMES ? 1 : pitch * (0.96 + 0.08 * Math.random());
    gain.gain.value = (VOLUMES[name] ?? 1) * this.loudness;
    source.connect(gain).connect(name.startsWith('voice-') ? this.voiceOut! : this.out!);
    source.start(wait && this.context!.currentTime + wait);
    return { source, gain, from: this.context!.currentTime + wait };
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

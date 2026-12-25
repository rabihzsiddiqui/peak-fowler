// Cuts Kestrel's voice out of Rabih's recordings: node tools/cut-voice.mjs <folder with the MP3s>. Needs ffmpeg.
// Every take is as loud to the ear as the others of its kind, measured where it is loudest, because takes differ in length.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 32000;
const OUT = new URL('../src/assets/sounds/', import.meta.url);
/** Seconds that a take needs to come in and to go out, so that a cut never clicks. */
const IN = 0.004, OUT_FADE = 0.05;
/** The loudness of a take is that of its loudest stretch of this many seconds. */
const STRETCH = 0.2;
/** A take ends once it has stayed this many decibels below its loudest for good, because the rest only takes up space. */
const FAINT = 26;

/** What she says, how loud in decibels, and each take as [recording, start, end]. The cuts begin where the voice does, so it is on time. */
const LINES = {
  // Breaths, for a jump from the ground.
  'voice-jump': [-30, ['JumpKestrel', 0.84, 1.08], ['JumpKestrel', 1.44, 1.68], ['JumpKestrel', 2.14, 2.42]],
  // For a jump in the air.
  'voice-leap': [-22, ['JumpKestrel', 0.105, 0.25], ['JumpKestrel', 2.92, 3.06], ['JumpKestrel', 3.54, 3.7],
    ['DoubleJumpKestrel', 0.13, 0.35], ['DoubleJumpKestrel', 0.8, 1.18], ['DoubleJumpKestrel', 1.77, 2.04], ['DoubleJumpKestrel', 2.63, 2.86],
    ['DoubleJumpKestrel', 3.225, 3.55], ['DoubleJumpKestrel', 3.99, 4.26]],
  // Turning into the bird, and back.
  'voice-change': [-25, ['TransformKestrel1', 0.7, 1.22], ['TransformKestrel1', 1.755, 1.95], ['TransformKestrel1', 2.275, 2.8],
    ['TransformKestrel2', 0.155, 0.54], ['TransformKestrel2', 1.035, 1.74], ['TransformKestrel2', 2.285, 2.98]],
  'voice-return': [-26, ['TransformBackKestrel1', 0.105, 0.36], ['TransformBackKestrel1', 0.735, 1.04], ['TransformBackKestrel1', 1.94, 2.26],
    ['TransformBackKestrel1', 2.875, 3.2], ['TransformBackKestrel1', 3.63, 3.98], ['TransformBackKestrel2', 0.095, 0.42],
    ['TransformBackKestrel2', 0.955, 1.1], ['TransformBackKestrel2', 1.52, 1.88], ['TransformBackKestrel2', 2.61, 2.9], ['TransformBackKestrel2', 3.63, 3.94]],
  'voice-light': [-20, ['lightpainkestrel', 0.13, 0.5], ['lightpainkestrel', 0.965, 1.24], ['lightpainkestrel', 1.91, 2.11],
    ['lightpainkestrel', 2.6, 2.86], ['lightpainkestrel', 3.3, 3.72]],
  'voice-heavy': [-17.5, ['heavykestrel', 0.135, 0.66], ['heavykestrel', 1.37, 2.05], ['heavykestrel', 2.43, 2.77],
    ['heavykestrel', 3.02, 3.41], ['heavykestrel', 4.155, 4.54]],
  'voice-cast': [-19.5, ['ChargeKestrel', 0.15, 0.6], ['ChargeKestrel', 2.62, 2.95], ['ChargeKestrel2', 2.97, 3.32]],
  // The first half of the long charges, for while she holds one. The second half is the shout of the same number below.
  'voice-strain': [-19.5, ['ChargeKestrel3Long', 0.4, 1.28], ['ChargeKestrel4Long', 0.34, 0.97]],
  'voice-overcast': [-18, ['ChargeKestrel3Long', 1.59, 2.56], ['ChargeKestrel4Long', 1.38, 2.42],
    ['ChargeKestrel', 1.2, 2.1], ['ChargeKestrel2', 0.19, 1.13], ['ChargeKestrel2', 1.6, 2.6]],
  'voice-death': [-15.5, ['DeathKestrel1', 0.2, 1], ['DeathKestrel2', 0.34, 1.13]],
};

const folder = process.argv[2];
if (!folder) throw new Error('Say where the recordings are: node tools/cut-voice.mjs <folder>');
const recordings = new Map();
function recording(name) {
  if (!recordings.has(name)) {
    const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', join(folder, `${name}.mp3`), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e8 });
    recordings.set(name, new Float32Array(new Uint8Array(bytes).buffer));
  }
  return recordings.get(name);
}

/** How loud the loudest stretch is to an ear, which hears low notes less (A-weighting, as four filters in a row). */
function loudness(sound) {
  let heard = Float64Array.from(sound);
  for (const [cut, times] of [[20.6, 2], [107.7, 1], [737.9, 1]]) {
    const keep = Math.exp((-2 * Math.PI * cut) / RATE);
    for (let n = 0; n < times; n++) {
      let before = 0, out = 0;
      heard = heard.map((v) => {
        out = keep * (out + v - before);
        before = v;
        return out;
      });
    }
  }
  const size = Math.min(heard.length, Math.round(STRETCH * RATE));
  let energy = 0, most = 0;
  heard.forEach((v, i) => {
    energy += v * v - (i >= size ? heard[i - size] ** 2 : 0);
    most = Math.max(most, energy);
  });
  // The filters take 2 dB from a note at 1 kHz, which should count in full.
  return 10 * Math.log10(most / size) + 2;
}

/** Leaves out the end that is too faint to be heard in a match. */
function trim(sound) {
  const step = Math.round(0.01 * RATE), levels = [];
  for (let i = 0; i < sound.length; i += step) levels.push(Math.sqrt(sound.slice(i, i + step).reduce((sum, v) => sum + v * v, 0) / step));
  const last = levels.findLastIndex((v) => v > Math.max(...levels) * 10 ** (-FAINT / 20));
  return sound.slice(0, (last + 1) * step + Math.round(OUT_FADE * RATE));
}

/** Brings the quiet parts of a take closer to its loudest. She starts to strain so softly that her spell drowns it out. */
function level(sound) {
  const fall = Math.exp(-1 / (0.06 * RATE));
  let power = 0;
  const heard = sound.map((v) => Math.sqrt((power = fall * power + (1 - fall) * v * v)));
  const most = heard.reduce((a, b) => Math.max(a, b), 0);
  return sound.map((v, i) => v * (most / Math.max(heard[i], most * 0.1)) ** 0.55);
}

function save(name, sound, target) {
  let gain = 0;
  // Round off the highest peaks rather than cutting them, then bring the loudness back.
  for (let round = 0; round < 12; round++) {
    gain = 10 ** ((target - loudness(sound)) / 20);
    if (gain * sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0) < 0.98) break;
    sound = sound.map((v) => Math.tanh(v * gain * 0.9));
  }
  const bytes = Buffer.alloc(44 + sound.length * 2);
  let peak = 0;
  sound.forEach((v, i) => {
    const value = v * gain * Math.min(1, i / (IN * RATE), (sound.length - i) / (OUT_FADE * RATE));
    peak = Math.max(peak, Math.abs(value));
    bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2);
  });
  bytes.write('RIFF', 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(RATE, 24);
  bytes.writeUInt32LE(RATE * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(sound.length * 2, 40);
  writeFileSync(new URL(`${name}.wav`, OUT), bytes);
  console.log(name.padEnd(18), `${(sound.length / RATE).toFixed(2)} s, peak ${peak.toFixed(2)}`);
}

for (const [name, [target, ...takes]] of Object.entries(LINES)) {
  takes.forEach(([from, start, end], i) => {
    const take = trim(recording(from).slice(Math.round(start * RATE), Math.round(end * RATE)));
    save(`${name}-${i + 1}`, name === 'voice-strain' ? level(take) : take, target);
  });
}

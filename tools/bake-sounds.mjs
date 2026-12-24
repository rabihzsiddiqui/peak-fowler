// Builds the spell and movement sounds: node tools/bake-sounds.mjs, or only some of them: node tools/bake-sounds.mjs bolt hit
// Each one is layered from filtered noise, rough tones, struck stone, and a short echo, because bare tones sound like beeps.
// The four recordings (bolt-overcharge, bolt-release, ember-charged, takedown) are not made here.
import { readFileSync, writeFileSync } from 'node:fs';

const RATE = 32000;
const OUT = new URL('../src/assets/sounds/', import.meta.url);
/** The game plays effects at this gain, and the loudness targets below are for what is heard. */
const GAME_GAIN = 0.25;

let seed = 1;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a, b) => a + (b - a) * random();
/** Slides from a to b, evenly to the ear. */
const slide = (a, b) => (u) => a * (b / a) ** Math.min(1, u);

const silence = (seconds) => new Float64Array(Math.round(seconds * RATE));
const make = (seconds, at) => silence(seconds).map((_, i) => at(i / RATE, i / RATE / seconds));
/** Adds layers together, each as [sound, volume, delay in seconds]. */
function mix(seconds, ...layers) {
  const out = silence(seconds);
  for (const [sound, volume = 1, delay = 0] of layers) {
    const from = Math.round(delay * RATE);
    for (let i = 0; i < sound.length && from + i < out.length; i++) out[from + i] += sound[i] * volume;
  }
  return out;
}

/** Rises over `attack` seconds, then dies away, falling to a thousandth after `decay` more. */
const swell = (attack, decay) => (t) => (t < attack ? Math.sin((t / attack) * (Math.PI / 2)) ** 2 : 10 ** ((-3 * (t - attack)) / decay));

/** Noise through a filter whose centre moves over the sound. `kind` is low, band or high. */
function air(seconds, kind, centre, sharpness, shape) {
  let low = 0, band = 0;
  return make(seconds, (t, u) => {
    // Twice per sample keeps the filter steady at high notes.
    const f = 2 * Math.sin((Math.PI * Math.min(centre(u), RATE / 5)) / (RATE * 2));
    const input = random() * 2 - 1;
    let high = 0;
    for (let k = 0; k < 2; k++) {
      low += f * band;
      high = input - low - band / sharpness;
      band += f * high;
    }
    return { low, band, high }[kind] * shape(t);
  });
}

/** Slow random wavering between 0 and 1, for flames. */
function flicker(seconds, speed) {
  const points = Array.from({ length: Math.ceil(seconds * speed) + 2 }, random);
  return (t) => {
    const i = Math.floor(t * speed), f = t * speed - i;
    return points[i] + (points[i + 1] - points[i]) * f * f * (3 - 2 * f);
  };
}
const flame = (seconds, centre, shape, speed = 26) => {
  const waver = flicker(seconds, speed);
  return air(seconds, 'low', centre, 0.8, (t) => shape(t) * (0.35 + 0.65 * waver(t)));
};

/** A flame that burns evenly, for endings: strong wavering there gurgles, and pops ring like dripping water. */
const roar = (seconds, centre, shape) => {
  const waver = flicker(seconds, 7);
  return air(seconds, 'low', centre, 0.7, (t) => shape(t) * (0.8 + 0.2 * waver(t)));
};

/** Something struck: a set of ringing notes, each [pitch, seconds to fade, volume]. */
function struck(seconds, notes, soften = 0.001) {
  const parts = notes.map(([pitch, fade, volume]) => [pitch * between(0.985, 1.015) * 2 * Math.PI, fade * between(0.8, 1.2), volume, between(0, 6)]);
  return make(seconds, (t) => {
    let sum = 0;
    for (const [w, fade, volume, phase] of parts) sum += Math.sin(w * t + phase) * volume * 10 ** ((-3 * t) / fade);
    return sum * Math.min(1, t / soften);
  });
}
/** A deep push of air, dropping in pitch. */
function thud(seconds, from, to, drop) {
  let phase = 0;
  const shape = swell(0.003, seconds);
  return make(seconds, (t) => {
    phase += (to + (from - to) * Math.exp(-t / drop)) / RATE;
    return Math.tanh(1.6 * Math.sin(phase * 2 * Math.PI)) * shape(t);
  });
}

/** A voice of raw energy: several rough tones that drift around one pitch, too ragged to sound like a beep. */
function surge(seconds, pitch, voices, shape) {
  const parts = Array.from({ length: voices }, () => ({ off: between(0.94, 1.06), phase: random(), drift: flicker(seconds, 45), at: 0 }));
  let warm = 0;
  return make(seconds, (t, u) => {
    let sum = 0;
    for (const part of parts) {
      part.at += (pitch(u) * part.off * (0.88 + 0.24 * part.drift(t))) / RATE;
      sum += 2 * ((part.at + part.phase) % 1) - 1;
    }
    // Only the lower part of each tone is kept, or it buzzes.
    warm += Math.min(0.9, (2 * Math.PI * pitch(u) * 4) / RATE) * (Math.tanh((sum / Math.sqrt(voices)) * 1.5) - warm);
    return warm * shape(t);
  });
}

/** Something soft and wet giving way: a few smacks of noise whose pitch darts about. */
function wet(seconds, low, high) {
  const dart = flicker(seconds, 70), grip = flicker(seconds, 95);
  return air(seconds, 'band', (u) => low * (high / low) ** (dart(u * seconds) * (1 - 0.5 * u)), 3, (t) => swell(0.004, seconds)(t) * grip(t) ** 2);
}

/** A charge that rises for `rise` seconds and then holds. The last `hold` seconds repeat without a seam. */
function gather(rise, hold) {
  const blend = 0.25, total = rise + blend + hold;
  const climb = (from, to) => (u) => from * (to / from) ** Math.min(1, (u * total) / rise) ** 1.3;
  const grow = (t) => 0.12 + 0.88 * Math.min(1, t / rise) ** 1.6;
  // The throb quickens as it fills and is steady by the time it repeats.
  let turns = 0;
  const throb = make(total, (t) => 0.72 + 0.28 * Math.sin((turns += (5 + 9 * Math.min(1, t / rise)) / RATE) * 2 * Math.PI));
  const sound = mix(total,
    [surge(total, climb(58, 116), 7, grow), 0.8],
    [surge(total, climb(116, 233), 4, grow), 0.3],
    [air(total, 'band', climb(260, 1150), 2.2, grow), 0.8],
    [air(total, 'band', climb(700, 2600), 1.4, (t) => grow(t) ** 2), 0.18]).map((v, i) => v * throb[i] * Math.min(1, i / RATE / 0.05));
  const loop = Math.round(hold * RATE), last = Math.round(blend * RATE);
  const out = sound.slice(0, sound.length);
  for (let i = 0; i < last; i++) {
    const k = i / last, end = out.length - last + i;
    out[end] = sound[end] * Math.cos((k * Math.PI) / 2) + sound[end - loop] * Math.sin((k * Math.PI) / 2);
  }
  return out;
}

/** Hits hard for `first` seconds, then leaves a tail at `rest` of that strength, so that quick shots stay apart. */
const blow = (first, tail, rest) => (t) => (1 - rest) * swell(0.0015, first)(t) + rest * swell(0.0015, tail)(t);

/** Falls from a to b fast and then slowly, as something shooting away does. `bend` below 1 falls faster at first. */
const tear = (a, b, bend) => (u) => a * (b / a) ** (Math.min(1, u) ** bend);

/** Pushes a sound against its limit, which thickens it and holds its body up behind the first hit. */
function drive(sound, amount) {
  const top = sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  return sound.map((v) => Math.tanh((v / top) * amount * 2.2));
}

/** A piece of one of Rabih's recordings, the gold Bolt unless told otherwise, from `start` seconds in, played at another speed. */
function grain(start, seconds, speed, shape, recording = 'bolt-release') {
  const file = readFileSync(new URL(`${recording}.wav`, OUT)), rate = file.readUInt32LE(24);
  const at = file.indexOf('data') + 8, step = (rate / RATE) * speed;
  return make(seconds, (t) => {
    const x = start * rate + t * RATE * step, i = Math.floor(x), f = x - i;
    if (at + i * 2 + 3 >= file.length) return 0;
    return ((file.readInt16LE(at + i * 2) * (1 - f) + file.readInt16LE(at + i * 2 + 2) * f) / 32768) * shape(t);
  });
}

/** Scattered pops, like burning wood, falling grit or splintering glass. */
function crackle(seconds, count, low, high, fade, spread = 1.7) {
  const out = silence(seconds);
  for (let k = 0; k < count; k++) {
    const from = Math.floor(random() ** spread * seconds * 0.85 * RATE), w = (between(low, high) * 2 * Math.PI) / RATE;
    const volume = between(0.15, 1) ** 2 * (1 - from / out.length), last = between(0.4, 1.6) * fade;
    for (let i = 0; i < last * RATE && from + i < out.length; i++) out[from + i] += Math.sin(w * i + (random() - 0.5) * 0.9) * volume * 10 ** ((-3 * i) / (last * RATE));
  }
  return out;
}

/** The echo of a stone courtyard: eight crossing delays that lose their brightness first. Low notes stay out, or it hums. */
function echo(sound, amount, seconds, brightness = 0.55) {
  const lengths = [607, 743, 881, 1013, 1163, 1301, 1481, 1667].map((n) => Math.round((n * RATE) / 32000));
  const lines = lengths.map((n) => new Float64Array(n)), dull = new Float64Array(8);
  let rumble = 0;
  return sound.map((dry, i) => {
    rumble += 0.09 * (dry - rumble);
    const outs = lines.map((line, k) => (dull[k] += brightness * (line[i % lengths[k]] - dull[k])));
    const sum = outs.reduce((a, b) => a + b) / 4;
    lines.forEach((line, k) => (line[i % lengths[k]] = dry - rumble + (outs[k] - sum) * 10 ** ((-3 * lengths[k]) / (seconds * RATE))));
    return dry + (amount * (outs[0] - outs[1] + outs[2] - outs[3] + outs[4] - outs[5] + outs[6] - outs[7])) / 2.8;
  });
}

/**
 * Open air instead of a courtyard: thousands of faint, scattered reflections that dull as they fade. `echo` repeats a
 * sound every few hundredths of a second, which makes something small and quick sound like it is inside a box.
 */
function open(sound, amount, seconds) {
  const count = Math.round(seconds * RATE), out = Float64Array.from(sound), every = 14;
  let dull = 0;
  const bright = sound.map((v) => v - (dull += 0.06 * (v - dull)));
  for (let at = 0.004 * RATE; at < count; at += every) {
    const from = Math.floor(at + random() * every), u = from / count;
    const volume = (random() < 0.5 ? -1 : 1) * amount * 10 ** (-2.4 * u) * Math.sqrt(every / count) * 2;
    for (let i = 0; i + from < out.length; i++) out[i + from] += bright[i] * volume;
  }
  return out;
}

/** Breath with a pitch: noise ringing at the notes of a chord. It sings without ever turning into a beep. */
function chant(seconds, notes, glide, sharpness, shape) {
  return mix(seconds, ...notes.map(([pitch, volume]) => [air(seconds, 'band', (u) => pitch * glide(u), sharpness, shape), volume / Math.sqrt(sharpness)]));
}

/** Loudness as an ear hears it (A-weighted), over the whole sound. */
function loudness(sound) {
  const size = 2 ** Math.ceil(Math.log2(sound.length)), re = new Float64Array(size), im = new Float64Array(size);
  re.set(sound);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let n = 2; n <= size; n *= 2) {
    for (let k = 0; k < n / 2; k++) {
      const c = Math.cos((2 * Math.PI * k) / n), s = -Math.sin((2 * Math.PI * k) / n);
      for (let a = k; a < size; a += n) {
        const b = a + n / 2, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
  let energy = 0;
  for (let k = 1; k < size / 2; k++) {
    const f2 = ((k * RATE) / size) ** 2;
    const weight = (1.2589 * 12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
    energy += 2 * (re[k] ** 2 + im[k] ** 2) * weight ** 2;
  }
  return 10 * Math.log10(energy / size / RATE);
}

function save(name, sound, target) {
  const repeats = name === 'bolt-charge';
  // Round off the highest peaks rather than cutting them, then bring the loudness back.
  let gain = 0;
  for (let round = 0; round < 12; round++) {
    gain = 10 ** ((target - loudness(sound)) / 20) / GAME_GAIN;
    const top = gain * sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    if (top < 0.98) break;
    sound = sound.map((v) => Math.tanh(v * gain * 0.9));
  }
  const fade = 0.03 * RATE;
  let peak = 0;
  const bytes = Buffer.alloc(44 + sound.length * 2);
  sound.forEach((v, i) => {
    const value = v * gain * (repeats ? 1 : Math.min(1, (sound.length - i) / fade));
    peak = Math.max(peak, Math.abs(value));
    bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2);
  });
  bytes.write('RIFF', 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(RATE, 24);
  bytes.writeUInt32LE(RATE * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(sound.length * 2, 40);
  writeFileSync(new URL(`${name}.wav`, OUT), bytes);
  console.log(name.padEnd(18), `${(sound.length / RATE).toFixed(2)} s, peak ${peak.toFixed(2)}${peak > 1 ? '  TOO LOUD, clipped' : ''}`);
}

/** Name, how many takes, loudness to the ear, and the recipe. Sounds heard often get more takes. */
const SOUNDS = [
  // Bolt: a small dart of magic, thrown with a flick. The hand whips through the air, the palm snaps open, and the dart
  // shoots off, spinning and singing, with the gold Bolt's recording played fast inside it. Hardly any bass, because a
  // falling thump is a drum, and no courtyard.
  ['bolt', 5, -40.5, () => {
    const root = between(0.96, 1.05), spin = between(52, 62), leave = 0.026;
    const whirl = (t) => 0.68 + 0.32 * Math.sin(2 * Math.PI * (spin * t - 55 * t * t));
    const fly = blow(0.3, 0.62, 0.4);
    return open(drive(mix(0.7,
      [air(0.05, 'band', slide(900, 5200), 1.3, (t) => Math.min(1, t / 0.03) ** 2 * Math.min(1, (0.05 - t) / 0.014)), 0.9],
      [air(0.009, 'high', () => 3600, 0.7, swell(0.0003, 0.009)), 1.5, leave],
      [air(0.04, 'band', slide(2600, 1200), 0.9, swell(0.0006, 0.04)), 1.5, leave],
      [thud(0.1, 185, 95, 0.02), 0.62, leave],
      [air(0.5, 'band', tear(5600 * root, 1300, 0.55), 1.5, (t) => fly(t) * whirl(t)), 1.4, leave],
      [chant(0.6, [[698, 0.8], [1047, 1], [1397, 0.9], [2093, 0.8], [3136, 0.5]], tear(1.42 * root, 0.9 * root, 0.4), 34, (t) => fly(t) * whirl(t + 0.01)), 4.2, leave],
      [grain(between(0.09, 0.13), 0.5, 1.4 * root, fly), 4.2, leave]), 0.7), 0.5, 0.42);
  }],
  // The full charge let go: the same blast with far more behind it, and a roar that rolls away.
  ['bolt-full', 2, -35.5, () => echo(drive(mix(1.7,
    [air(0.025, 'high', () => 1200, 0.7, swell(0.0004, 0.025)), 1.4],
    [thud(0.8, 210, 42, 0.05), 1.3],
    [thud(0.4, 95, 38, 0.06), 0.7, 0.07],
    [surge(0.9, tear(900, 55, 0.3), 9, swell(0.003, 1)), 0.8],
    [air(1, 'band', tear(5600, 420, 0.45), 0.8, swell(0.003, 1.1)), 1.4],
    [grain(0.04, 1.2, 0.72, swell(0.006, 1.4)), 3.8],
    [flame(1.5, slide(2200, 220), swell(0.05, 1.7), 20), 1.1]), 1.5), 0.55, 1.5, 0.45)],
  // Bolt gathering in the palm: 0.9 s of rising, then a second that repeats while it is held.
  ['bolt-charge', 1, -35, () => gather(0.9, 1)],
  // Lightning: a crack, a tear through the air and a roll of thunder.
  ['ray', 2, -34, () => echo(mix(1.5,
    [air(0.03, 'high', () => 2500, 0.8, swell(0.0005, 0.03)), 1.6],
    [air(0.6, 'band', slide(6400, 700), 2.2, (t) => swell(0.002, 0.7)(t) * (0.5 + 0.5 * Math.sign(Math.sin(t * 2 * Math.PI * (150 - 120 * t))))), 1.1],
    [crackle(0.5, 40, 1800, 6500, 0.012, 2.4), 0.6],
    [thud(0.6, 150, 46, 0.04), 0.45],
    [flame(1.1, slide(1500, 260), swell(0.05, 1.5), 14), 1.3]), 0.75, 1.8)],
  // A ball of fire thrown from the hand. All of Ember's fires fade as smoothly as Rabih's recording of the charged one.
  ['ember', 3, -41, () => echo(mix(1,
    [flame(0.3, slide(2300, 900), swell(0.03, 0.4)), 0.9],
    [roar(0.95, slide(2000, 260), swell(0.04, 1.15)), 1.1],
    [air(0.3, 'band', slide(500, 1500), 1.1, swell(0.09, 0.22)), 0.5],
    [grain(0.12, 0.9, between(1.1, 1.2), swell(0.03, 1), 'ember-charged'), 1.6],
    [thud(0.3, 130, 60, 0.05), 0.35]), 0.4, 0.9, 0.4)],
  // Fire gathering in Tusk's fist until it catches.
  ['ember-ready', 1, -38, () => echo(mix(1.3,
    [flame(0.5, slide(200, 1600), (t) => (t / 0.5) ** 2, 34), 1.4],
    [roar(0.8, slide(2600, 300), swell(0.01, 0.8)), 1.3, 0.46],
    [thud(0.4, 110, 50, 0.06), 0.5, 0.46]), 0.4, 0.9)],
  ['blast', 3, -39, () => echo(mix(1.5,
    [air(0.06, 'low', slide(5000, 1200), 0.8, swell(0.001, 0.06)), 1.2],
    [roar(1.4, slide(2100, 150), swell(0.005, 1.5)), 1.5],
    [grain(0.1, 1.3, between(0.88, 0.96), swell(0.01, 1.5), 'ember-charged'), 2],
    [thud(0.6, 120, 44, 0.06), 0.7]), 0.4, 1.1, 0.35)],
  ['blast-burning', 2, -35, () => echo(mix(2.2,
    [air(0.09, 'low', slide(6000, 900), 0.8, swell(0.001, 0.09)), 1.4],
    [roar(2.1, slide(2600, 140), swell(0.008, 2.4)), 1.8],
    [grain(0.1, 1.9, 0.78, swell(0.01, 2.3), 'ember-charged'), 2.4],
    [thud(1, 105, 36, 0.1), 0.9],
    [thud(0.4, 70, 34, 0.08), 0.5, 0.11]), 0.45, 1.5, 0.35)],
  // The strongest Bolt going off: the air is punched in, then roars back out.
  ['burst', 2, -35, () => echo(mix(1.4,
    [air(0.05, 'band', () => 1700, 0.7, swell(0.0006, 0.05)), 1.5],
    [surge(0.8, slide(420, 48), 8, swell(0.004, 0.8)), 0.8],
    [air(0.7, 'band', slide(3200, 240), 1, swell(0.004, 0.75)), 1.1],
    [thud(0.8, 190, 38, 0.06), 1],
    [flame(1.2, slide(1700, 200), swell(0.03, 1.5), 24), 1.4]), 0.55, 1.4, 0.4)],
  // Still alight: a short lick of flame.
  ['burn', 3, -49, () => mix(0.45,
    [roar(0.43, slide(between(1900, 2300), 600), swell(0.06, 0.4)), 1],
    [air(0.4, 'band', slide(2600, 1300), 0.8, swell(0.05, 0.34)), 0.35])],
  // Magic striking a body: a dull, heavy smack, something wet under it, and the spell bursting on the skin.
  ['hit', 4, -41, () => echo(mix(0.4,
    [air(0.05, 'low', slide(between(2200, 2700), 420), 0.8, swell(0.0008, 0.05)), 1.5],
    [thud(0.17, between(175, 195), 62, 0.02), 1],
    [wet(0.26, 420, 1700), 2, 0.015],
    [air(0.2, 'band', slide(2400, 420), 1.1, swell(0.012, 0.2)), 0.45, 0.01],
    [surge(0.16, slide(240, 85), 5, swell(0.003, 0.15)), 0.35]), 0.15, 0.25, 0.3)],
  // A practice orb is stone and glass, so it still chips.
  ['chip', 3, -43, () => echo(mix(0.3,
    [air(0.012, 'high', () => 1800, 0.8, swell(0.0005, 0.012)), 1],
    [struck(0.2, [[1340, 0.07, 1], [2170, 0.06, 0.8], [3525, 0.09, 0.5], [5291, 0.07, 0.3]], 0.0005), 0.45],
    [thud(0.08, 260, 140, 0.012), 0.45]), 0.25, 0.3)],
  ['hurt', 3, -39, () => echo(mix(0.5,
    [air(0.12, 'low', slide(1700, 260), 0.9, swell(0.002, 0.12)), 1.6],
    [thud(0.36, 150, 62, 0.03), 0.8],
    [struck(0.2, [[410, 0.1, 1], [655, 0.08, 0.6]]), 0.2]), 0.25, 0.4)],
  // A bell heard from inside a chapel.
  ['pickup', 1, -41, () => echo(mix(1.5,
    [struck(1.3, [[523, 1.1, 0.8], [622, 0.9, 0.5], [1046, 0.8, 0.5], [1571, 0.5, 0.3], [2093, 0.4, 0.15]], 0.012), 0.35],
    [struck(1.2, [[784, 1, 0.8], [1568, 0.6, 0.35], [2359, 0.4, 0.15]], 0.012), 0.35, 0.09],
    [air(0.7, 'band', slide(1400, 4200), 1.5, swell(0.25, 0.4)), 0.16]), 0.7, 1.4)],
  ['switch', 2, -50, () => echo(mix(0.28,
    [struck(0.1, [[880, 0.035, 1], [1490, 0.03, 0.7], [2710, 0.025, 0.4]], 0.0008), 0.5],
    [air(0.18, 'band', slide(900, 2600), 1.3, swell(0.05, 0.12)), 0.35]), 0.3, 0.3)],
  ['jump', 3, -48, () => mix(0.35,
    [air(0.3, 'band', slide(420, 1300), 0.9, swell(0.05, 0.22)), 1],
    [air(0.07, 'low', slide(900, 300), 0.8, swell(0.002, 0.06)), 0.8])],
  ['land', 3, -47, () => echo(mix(0.35,
    [thud(0.14, 120, 65, 0.02), 0.5],
    [air(0.12, 'low', slide(1700, 400), 0.8, swell(0.002, 0.08)), 1],
    [crackle(0.2, 14, 1200, 4200, 0.005, 1.4), 0.3, 0.015]), 0.25, 0.3)],
  // A jump pad: stone shifts, then the wind takes you.
  ['pad', 1, -41, () => echo(mix(1.2,
    [thud(0.35, 95, 42, 0.05), 1.2],
    [crackle(0.35, 22, 500, 1900, 0.008), 0.5],
    [air(1, 'band', slide(300, 2300), 1.6, swell(0.28, 0.65)), 1.3]), 0.4, 0.9)],
  // Wings opening: beats of air that quicken.
  ['bird', 2, -40, () => echo(mix(1,
    ...[0, 0.15, 0.275, 0.38, 0.47].map((at, i) => [air(0.17, 'band', slide(between(850, 1100), 380), 0.8, swell(0.035, 0.12)), 1.3 - i * 0.16, at]),
    [air(0.7, 'band', slide(900, 3400), 1.2, swell(0.3, 0.38)), 0.35]), 0.3, 0.6)],
  // The boar: a snort from deep in the chest, and weight hitting the ground.
  ['boar', 2, -39, () => {
    const rough = flicker(0.5, 75), snort = air(0.5, 'band', slide(520, 230), 2.2, (t) => swell(0.05, 0.42)(t) * (0.15 + rough(t)));
    return echo(mix(1.1, [snort, 1.8], [flame(0.5, slide(1100, 260), swell(0.06, 0.42), 60), 0.8],
      [thud(0.4, 100, 38, 0.05), 0.9, 0.33], [crackle(0.5, 26, 500, 2400, 0.008), 0.6, 0.34]), 0.35, 0.7);
  }],
  ['ram', 2, -39, () => echo(mix(0.9,
    [air(0.6, 'band', slide(300, 1100), 0.9, swell(0.12, 0.42)), 1.3],
    ...[0, 0.11, 0.21, 0.3].map((at) => [thud(0.13, 130, 66, 0.02), 0.6, at]),
    [crackle(0.6, 30, 500, 2200, 0.007, 1), 0.45]), 0.3, 0.6)],
  // The bird's seed: a breath of magic let go, which starts to wind itself up.
  ['mine', 2, -45, () => echo(mix(0.7,
    [thud(0.14, between(140, 155), 70, 0.03), 0.5],
    [air(0.22, 'band', slide(1500, 500), 1, swell(0.02, 0.2)), 0.7],
    [air(0.6, 'band', slide(420, between(1700, 2000)), 2.4, (t) => (t / 0.45) ** 2 * swell(0.45, 0.14)(t) * (0.6 + 0.4 * Math.sin(t * t * 190))), 1.1],
    [surge(0.6, slide(98, 196), 6, (t) => swell(0.42, 0.16)(t)), 0.35]), 0.45, 0.7, 0.4)],
  // The seed bursting open: a push of air, a chord of rough magic that swells and sinks, and light swirling away.
  ['bloom', 3, -38, () => {
    const root = between(0.97, 1.03), whirl = (t) => 0.55 + 0.45 * Math.sin(2 * Math.PI * (15 * t - 5 * t * t));
    return echo(mix(1.6,
      [air(0.03, 'band', () => 1500, 0.7, swell(0.0008, 0.03)), 0.9],
      [thud(0.6, 175 * root, 44, 0.05), 1.1],
      [surge(0.5, tear(760 * root, 98, 0.35), 7, swell(0.004, 0.55)), 0.75],
      ...[147, 220, 294, 440].map((pitch, i) => [surge(1.3, slide(pitch * root * 1.5, pitch * root), 5, swell(0.05 + i * 0.03, 1.2 - i * 0.12)), 0.42 - i * 0.07, 0.015]),
      [air(1.1, 'band', slide(700, 3600), 1.8, (t) => swell(0.09, 1.3)(t) * whirl(t)), 2],
      [air(1.2, 'band', slide(5200, 2600), 1.2, (t) => swell(0.14, 1.4)(t) * whirl(t + 0.03)), 1],
      // The ring of the gold Bolt's recording, higher and softer, because it is the same hunter's magic.
      [grain(0.25, 1.4, 1.22 * root, swell(0.03, 1.8)), 2.2]), 0.7, 1.6, 0.6);
  }],
];

for (const [name, takes, target, recipe] of SOUNDS) {
  if (process.argv.length > 2 && !process.argv.includes(name)) continue;
  // Each sound has its own seed, so changing one leaves the others alone.
  seed = [...name].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 7);
  for (let take = 1; take <= takes; take++) save(takes > 1 ? `${name}-${take}` : name, recipe(), target);
}

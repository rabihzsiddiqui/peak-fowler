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
  return seamless(sound, hold, blend);
}

/**
 * Tusk's fire feeding on itself: a growl that climbs from the ground up as the flame grows, then a furnace held in the
 * fist, heaving like a slow heart. The last `hold` seconds repeat without a seam, so `hold` must fit whole beats.
 */
function stoke(rise, hold) {
  const blend = 0.35, total = rise + blend + hold, beats = 2;
  const full = (t) => Math.min(1, t / rise);
  const climb = (from, to) => (u) => from * (to / from) ** full(u * total) ** 1.4;
  const grow = (t) => 0.14 + 0.86 * full(t) ** 1.6;
  const sound = mix(total,
    [surge(total, climb(36, 73), 9, grow), 1.1],
    [surge(total, climb(73, 147), 7, grow), 0.8],
    [surge(total, climb(110, 220), 5, (t) => grow(t) ** 1.5), 0.35],
    [roar(total, climb(260, 1500), grow), 1.5],
    [air(total, 'band', climb(500, 2600), 0.8, (t) => grow(t) ** 2), 0.3]);
  // The heaving only sets in as the fire fills, and each beat pushes up quickly and sinks slowly.
  const beat = (t) => { const x = (((t - rise) * beats) % 1 + 1) % 1; return x < 0.18 ? Math.sin((x / 0.18) * (Math.PI / 2)) ** 2 : 0.5 + 0.5 * Math.cos(((x - 0.18) / 0.82) * Math.PI); };
  return seamless(drive(sound, 0.8).map((v, i) => {
    const t = i / RATE;
    return v * grow(t) ** 0.3 * (1 - 0.45 * full(t) ** 4 * (1 - beat(t))) * Math.min(1, t / 0.05);
  }), hold, blend);
}

/** Blends the end of a sound into what comes before its last `hold` seconds, so that those can repeat. */
function seamless(sound, hold, blend) {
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

/**
 * Holds a sound at the level that `shape` asks for, whatever its layers add up to at that moment. That is what makes a
 * blast feel full: it starts at its loudest and stays there.
 */
function press(sound, shape) {
  const quick = 1 - Math.exp(-1 / (0.018 * RATE)), ahead = Math.round(0.006 * RATE);
  let power = 0;
  const level = sound.map((v) => (power += quick * (v * v - power)));
  // Looking a little ahead keeps the first instant from jumping out.
  return sound.map((v, i) => Math.tanh((v / (Math.sqrt(level[Math.min(level.length - 1, i + ahead)]) + 1e-4)) * 0.75) * shape(i / RATE));
}

/** Takes out what is too low to hear, below about 30 Hz, which would otherwise use up the room for the rest. */
function clear(sound) {
  const step = 1 - Math.exp((-2 * Math.PI * 30) / RATE);
  let first = 0, second = 0;
  return sound.map((v) => {
    first += step * (v - first);
    second += step * (v - first - second);
    return v - first - second;
  });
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

/** Moves smoothly through [place, value] points, evenly to the ear. Places go from 0 to 1 over the sound. */
const path = (points) => (u) => {
  let i = 1;
  while (i < points.length - 1 && u > points[i][0]) i++;
  const [from, a] = points[i - 1], [to, b] = points[i], k = Math.min(1, Math.max(0, (u - from) / (to - from)));
  return a * (b / a) ** (k * k * (3 - 2 * k));
};

/** The notes that a big throat and muzzle ring at, for each way he holds his mouth: shut, and more and more open. `snarl` bares the teeth. */
const MOUTH = {
  shut: [220, 640, 1650, 2350, 3200],
  oo: [310, 690, 1700, 2400, 3300],
  oh: [430, 780, 1750, 2450, 3300],
  ah: [610, 980, 1850, 2600, 3450],
  snarl: [520, 1330, 2050, 2750, 3600],
};
const WIDTH = [80, 100, 150, 210, 280];

/**
 * Tusk's voice, made as a throat makes one: folds that snap shut `pitch` times a second, and a mouth that rings and changes
 * shape as it opens. No two beats of the folds are alike, and every other one is weaker, which is what turns a voice
 * into a growl. `rough` is how much of that there is, `breath` how much air escapes, and `force` how hard he
 * pushes. A voice that is pushed gets sharper as well as louder.
 */
function beast(seconds, { pitch, mouth, shape, rough = 0.5, breath = 0.2, force = 1 }) {
  const wander = flicker(seconds, 9), shake = flicker(seconds, 38), flutter = flicker(seconds, 27);
  const size = between(0.96, 1.04), notes = WIDTH.map((_, k) => path(mouth.map(([at, how]) => [at, MOUTH[how][k] * size])));
  const last = WIDTH.map(() => [0, 0]);
  const edges = [[1500, 7 * force ** 2], [2400, 5]].map(([from, gain]) => ({ step: 1 - Math.exp((-2 * Math.PI * from) / RATE), gain, dull: 0 }));
  let phase = 0, beat = 0, strength = 1, soft = 0, before = 0;
  return drive(clear(make(seconds, (t, u) => {
    phase += (pitch(u) * (0.94 + 0.12 * wander(t)) * (1 + 0.22 * rough * (shake(t) - 0.5))) / RATE;
    if (phase >= 1) {
      phase -= 1;
      beat++;
      strength = (beat % 2 ? 1 : 1 - 0.65 * rough) * between(1 - 0.45 * rough, 1);
    }
    // The folds let air through more and more, then snap shut.
    const open = phase / 0.62, pulse = open < 1 ? 2 * open - 3 * open * open : 0;
    soft += 0.8 * (pulse * strength - soft);
    const noise = random() * 2 - 1, hiss = noise - 0.6 * before;
    before = noise;
    let sound = (soft + hiss * breath * (open < 1 ? 1 : 0.35)) * (1 - 0.5 * rough * flutter(t)) * shape(t);
    for (let k = 0; k < WIDTH.length; k++) {
      const narrow = Math.exp((-Math.PI * WIDTH[k]) / RATE), c = -narrow * narrow, b = 2 * narrow * Math.cos((2 * Math.PI * notes[k](u)) / RATE);
      const out = (1 - b - c) * sound + b * last[k][0] + c * last[k][1];
      last[k] = [out, last[k][0]];
      sound = out;
    }
    for (const edge of edges) {
      edge.dull += edge.step * (sound - edge.dull);
      sound = edge.dull + (sound - edge.dull) * edge.gain;
    }
    // Air torn by the growl itself, which is most of what tells a roar from a hum.
    return sound + noise * Math.max(0, pulse) * strength * shape(t) * rough * force * 4;
  })), force);
}

/** Air driven through his snout, which flutters. */
function snort(seconds, from, to, shape) {
  const rough = flicker(seconds, 75);
  return air(seconds, 'band', slide(from, to), 1.8, (t) => shape(t) * (0.15 + rough(t)));
}

/** Comes in over `attack` seconds, holds until `until`, and then dies away over the rest of `seconds`. */
const hold = (attack, until, seconds) => (t) => Math.min(1, t / attack) ** 1.5 * (t < until ? 1 : Math.cos((Math.min(1, (t - until) / (seconds - until)) * Math.PI) / 2) ** 1.6);

/** The loudest fifth of a second. Voices are measured by it, as in `cut-voice.mjs`, because their lines differ in length. */
function loudest(sound) {
  const size = Math.min(sound.length, 0.2 * RATE);
  let energy = 0, most = 0, end = size;
  for (let i = 0; i < sound.length; i++) {
    energy += sound[i] ** 2 - (i >= size ? sound[i - size] ** 2 : 0);
    if (energy > most) [most, end] = [energy, i + 1];
  }
  return sound.slice(Math.max(0, end - size), end);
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
  const repeats = name.endsWith('-charge'), voice = name.startsWith('voice-');
  const measured = (s) => loudness(voice ? loudest(s) : s);
  // Round off the highest peaks rather than cutting them, then bring the loudness back.
  let gain = 0;
  for (let round = 0; round < 12; round++) {
    gain = 10 ** ((target - measured(sound)) / 20) / GAME_GAIN;
    const top = gain * sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    if (top < 0.98) break;
    sound = sound.map((v) => Math.tanh(v * gain * 0.9));
  }
  const fade = 0.03 * RATE;
  if (!repeats) {
    // An echo goes on long after it can be heard, and that would only take up space.
    const faint = sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0) * 0.002;
    sound = sound.slice(0, sound.findLastIndex((v) => Math.abs(v) > faint) + Math.round(fade));
  }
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
  // Bolt: a blast of magic let out of the palm. A hot rush of air at full strength from the first instant, two rough tones
  // that fall away together as it flies off, a deep swell of pressure just behind it, and a long rumble in the open air.
  ['bolt', 5, -38, () => {
    const root = between(0.93, 1.07), fall = (from) => (u) => from * root * (240 / 2100) ** (u ** 1.25);
    const crack = swell(0.0005, 0.12), rush = swell(0.001, 0.8), far = swell(0.03, 1.9);
    return press(mix(1.25,
      [air(0.014, 'high', () => 1800, 0.7, swell(0.0003, 0.014)), 1.1],
      [air(0.2, 'band', slide(400 * root, 200), 1, crack), 4],
      [surge(0.3, tear(300 * root, 90, 0.5), 9, swell(0.002, 0.3)), 0.9],
      [air(0.42, 'band', fall(2100), 9, (t) => rush(t) * Math.min(1, (0.42 - t) / 0.1)), 0.9],
      [air(0.42, 'band', fall(3150), 12, (t) => rush(t) * Math.min(1, (0.42 - t) / 0.2)), 0.4],
      [air(0.9, 'band', tear(4600, 1300, 0.6), 0.55, rush), 1.25],
      [air(1.25, 'low', tear(1300, 170, 0.6), 0.75, far), 2.6],
      [grain(0.1, 0.5, 1.15 * root, swell(0.001, 0.5)), 2.2],
      [air(1.25, 'low', slide(84, 46), 1.3, (t) => 0.45 * swell(0.002, 1.7)(t) + Math.sin(Math.PI * Math.min(1, t / 0.34) ** 0.8)), 5]),
      // Full strength for a quarter of a second, then down to a rumble.
      (t) => t < 0.24 ? 1 : 0.2 + 0.8 / (1 + ((t - 0.24) / 0.13) ** 2) - 0.2 * Math.min(1, (t - 0.24) / 1.0));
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
  // Fire gathering in Tusk's fist: 1 s of rising, then two seconds that repeat while it is held.
  ['ember-charge', 1, -35.5, () => stoke(1, 2)],
  // It catches: one deep blow like a war drum, with the fire bursting up and a growl that sinks away.
  ['ember-ready', 1, -33, () => echo(drive(mix(1.75,
    [air(0.08, 'low', slide(3000, 500), 0.8, swell(0.001, 0.08)), 1.2],
    [thud(1.1, 170, 40, 0.09), 1.5],
    [surge(1.5, tear(330, 73, 0.4), 9, swell(0.004, 1.7)), 1],
    [surge(1.4, tear(495, 110, 0.4), 6, swell(0.004, 1.4)), 0.5],
    [roar(1.7, slide(3400, 260), swell(0.02, 1.9)), 1.7],
    [grain(0.05, 1.6, 0.6, swell(0.02, 1.9), 'ember-charged'), 2]), 0.9), 0.5, 1.5, 0.35)],
  // The weight behind a full charge as it leaves his hand. It plays under Rabih's recording, which carries the fire itself.
  ['ember-heave', 1, -34, () => echo(drive(mix(1.2,
    [air(0.04, 'low', slide(3200, 600), 0.8, swell(0.0008, 0.04)), 1.1],
    [thud(1, 190, 38, 0.08), 1.4],
    [surge(0.8, tear(390, 62, 0.4), 8, swell(0.004, 0.9)), 0.9],
    [roar(1.1, slide(2400, 200), swell(0.01, 1.2)), 0.9]), 0.9), 0.4, 1.1, 0.35)],
  ['blast', 3, -39, () => echo(mix(1.5,
    [air(0.06, 'low', slide(5000, 1200), 0.8, swell(0.001, 0.06)), 1.2],
    [roar(1.4, slide(2100, 150), swell(0.005, 1.5)), 1.5],
    [grain(0.1, 1.3, between(0.88, 0.96), swell(0.01, 1.5), 'ember-charged'), 2],
    [thud(0.6, 120, 44, 0.06), 0.7]), 0.4, 1.1, 0.35)],
  // Tusk's full charge going off: one blow of rumbling air and fire. `press` keeps its body full, as for a charged Bolt.
  ['blast-burning', 2, -33.5, () => {
    const root = between(0.94, 1.06);
    return press(clear(mix(2.2,
      [air(0.05, 'high', () => 900, 0.7, swell(0.0005, 0.05)), 0.8],
      [air(0.5, 'low', slide(3000 * root, 200), 0.6, swell(0.001, 0.5)), 3.4],
      [air(2.2, 'low', slide(105 * root, 42), 0.7, swell(0.003, 2.7)), 12],
      [roar(2.2, slide(2800 * root, 150), swell(0.006, 2.7)), 4],
      [grain(0.1, 1.8, 0.78 * root, swell(0.004, 2.3), 'ember-charged'), 5])),
      (t) => t < 0.2 ? 1 + 0.8 * Math.exp(-t / 0.04) : 0.24 * Math.max(0, 1 - (t - 0.2) / 2) + 0.76 / (1 + ((t - 0.2) / 0.2) ** 2) - 0.0076);
  }],
  // Charged Bolts landing. A clean low note that drops, or a short echo, sounds like knocking on an empty tube, so the
  // weight here is all rumbling air, and `press` keeps the body full instead of letting it die behind the first knock.
  // The full charge: it slams in, splits open and hisses away.
  ['bolt-land', 3, -35.5, () => {
    const root = between(0.92, 1.08);
    return press(clear(mix(1.3,
      [air(0.02, 'high', () => 1500, 0.7, swell(0.0003, 0.02)), 1.3],
      [air(0.3, 'low', slide(2600 * root, 260), 0.6, swell(0.0008, 0.3)), 3.2],
      [air(1.2, 'low', slide(150 * root, 60), 0.7, swell(0.004, 1.5)), 9],
      [air(0.7, 'band', tear(3000 * root, 700, 0.6), 0.7, swell(0.002, 0.8)), 1.3],
      [grain(0.06, 0.7, 0.8 * root, swell(0.002, 0.8)), 2.6],
      [air(1.2, 'band', slide(5200, 2400), 0.8, swell(0.02, 1.3)), 0.22],
      [roar(1.3, slide(900, 160), swell(0.03, 1.7)), 2])),
      (t) => t < 0.13 ? 1 + 0.7 * Math.exp(-t / 0.03) : 0.16 * Math.max(0, 1 - (t - 0.13) / 1.17) + 0.84 / (1 + ((t - 0.13) / 0.11) ** 2) - 0.0075);
  }],
  // The gold one: a single blow, wider and deeper, that rolls away.
  ['burst', 3, -32.5, () => {
    const root = between(0.93, 1.07);
    return press(clear(mix(2,
      [air(0.05, 'high', () => 900, 0.7, swell(0.0005, 0.05)), 1],
      [air(0.6, 'low', slide(3400 * root, 180), 0.6, swell(0.001, 0.6)), 3.4],
      [air(2, 'low', slide(115 * root, 48), 0.7, swell(0.003, 2.5)), 10],
      [surge(0.6, tear(240 * root, 60, 0.5), 11, swell(0.003, 0.6)), 0.5],
      [air(1.2, 'band', tear(4600 * root, 700, 0.6), 0.5, swell(0.002, 1.3)), 1.3],
      [grain(0.04, 1.4, 0.62 * root, swell(0.003, 1.6)), 4],
      [air(1.7, 'band', slide(7000, 2800), 0.6, swell(0.05, 1.9)), 0.4],
      [roar(2, slide(1100, 130), swell(0.06, 2.6)), 2.6])),
      (t) => t < 0.235 ? 1 + 0.7 * Math.exp(-t / 0.035) : 0.22 * Math.max(0, 1 - (t - 0.235) / 1.765) + 0.78 / (1 + ((t - 0.235) / 0.17) ** 2) - 0.007);
  }],
  // What a charged Bolt does to a body: a dense blow with no ring to it, and something giving way.
  ['slam', 3, -37, () => press(clear(mix(0.5,
    [air(0.12, 'low', slide(between(1900, 2300), 380), 0.6, swell(0.0008, 0.13)), 3.2],
    [air(0.45, 'low', slide(190, 75), 0.7, swell(0.002, 0.45)), 8],
    [wet(0.34, 260, between(1200, 1500)), 3.2, 0.012],
    [air(0.3, 'band', slide(1700, 380), 0.6, swell(0.008, 0.3)), 0.8])),
    (t) => t < 0.05 ? 1 : 1.02 / (1 + ((t - 0.05) / 0.06) ** 2) - 0.02)],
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

  // Tusk's voice, line by line as in `src/voice.ts`. Each one is as loud as Kestrel's.
  // A huff through the snout as he heaves himself off the ground.
  ['voice-tusk-jump', 3, -49, () => mix(0.26,
    [snort(0.24, between(900, 1100), 420, swell(0.03, 0.22)), 1],
    [beast(0.2, { pitch: path([[0, 88], [1, 66]]), mouth: [[0, 'shut'], [1, 'shut']], shape: hold(0.03, 0.06, 0.2), breath: 0.5 }), 0.35])],
  ['voice-tusk-leap', 4, -41, () => {
    const p = between(0.92, 1.1);
    return beast(0.24, { pitch: path([[0, 95 * p], [0.35, 135 * p], [1, 84 * p]]), mouth: [[0, 'shut'], [0.35, 'oh'], [1, 'oo']], shape: hold(0.02, 0.1, 0.24), rough: 0.4, breath: 0.25, force: 0.8 });
  }],
  // Turning into the boar: a snarl that sinks into a snort.
  ['voice-tusk-change', 3, -44, () => {
    const p = between(0.92, 1.08);
    return mix(0.68,
      [beast(0.5, { pitch: path([[0, 82 * p], [0.4, 118 * p], [1, 62 * p]]), mouth: [[0, 'oo'], [0.4, 'snarl'], [1, 'shut']], shape: hold(0.05, 0.25, 0.5), rough: 0.85, breath: 0.3 }), 1],
      [snort(0.26, 850, 380, swell(0.03, 0.23)), 0.55, 0.42]);
  }],
  // And back: a breath let out, and a low hum of effort.
  ['voice-tusk-return', 3, -45, () => {
    const p = between(0.92, 1.08);
    return mix(0.5,
      [snort(0.2, 700, 420, swell(0.02, 0.18)), 0.5],
      [beast(0.4, { pitch: path([[0, 74 * p], [0.3, 92 * p], [1, 64 * p]]), mouth: [[0, 'shut'], [0.4, 'oh'], [1, 'shut']], shape: hold(0.05, 0.16, 0.4), rough: 0.5, breath: 0.3, force: 0.8 }), 1, 0.08]);
  }],
  // A growl behind his teeth that builds while he holds the fire.
  ['voice-tusk-strain', 2, -41.5, () => {
    const p = between(0.95, 1.08);
    return beast(0.85, { pitch: path([[0, 58 * p], [0.85, 88 * p], [1, 84 * p]]), mouth: [[0, 'shut'], [0.6, 'oo'], [1, 'snarl']], shape: (t) => hold(0.08, 0.75, 0.85)(t) * (0.55 + 0.45 * Math.min(1, t / 0.7)), rough: 0.9, breath: 0.2 });
  }],
  // A bark for a charged shot, and a full roar for one at its strongest.
  ['voice-tusk-cast', 4, -38.5, () => {
    const p = between(0.93, 1.1);
    return beast(0.42, { pitch: path([[0, 105 * p], [0.25, 158 * p], [1, 88 * p]]), mouth: [[0, 'oh'], [0.2, 'ah'], [1, 'oh']], shape: hold(0.012, 0.18, 0.42), rough: 0.6, breath: 0.25, force: 1.3 });
  }],
  ['voice-tusk-overcast', 4, -37, () => {
    const p = between(0.93, 1.08);
    return beast(0.95, { pitch: path([[0, 100 * p], [0.15, 165 * p], [0.55, 142 * p], [1, 70 * p]]), mouth: [[0, 'oh'], [0.12, 'ah'], [0.6, 'snarl'], [1, 'oo']], shape: hold(0.015, 0.55, 0.95), rough: 0.85, breath: 0.35, force: 1.5 });
  }],
  ['voice-tusk-light', 5, -39, () => {
    const p = between(0.9, 1.14), how = ['oh', 'ah', 'snarl'][Math.floor(random() * 3)];
    return beast(between(0.24, 0.34), { pitch: path([[0, 128 * p], [0.2, 140 * p], [1, 78 * p]]), mouth: [[0, how], [0.45, 'oh'], [1, 'shut']], shape: hold(0.008, 0.09, 0.24), rough: 0.55, breath: 0.25 });
  }],
  // Pain with a squeal of the boar at the front of it.
  ['voice-tusk-heavy', 4, -36.5, () => {
    const p = between(0.92, 1.1);
    return mix(0.6,
      [beast(0.58, { pitch: path([[0, 150 * p], [0.15, 190 * p], [0.5, 128 * p], [1, 68 * p]]), mouth: [[0, 'snarl'], [0.3, 'ah'], [1, 'oo']], shape: hold(0.008, 0.25, 0.58), rough: 0.75, breath: 0.35, force: 1.3 }), 1],
      [beast(0.2, { pitch: path([[0, 420 * p], [0.3, 560 * p], [1, 300 * p]]), mouth: [[0, 'snarl'], [1, 'ah']], shape: hold(0.01, 0.06, 0.2), rough: 0.8, breath: 0.3 }), 0.22]);
  }],
  // A bellow that breaks, sinks and rattles out.
  ['voice-tusk-death', 2, -34.5, () => {
    const p = between(0.94, 1.06);
    return beast(1.35, { pitch: path([[0, 135 * p], [0.12, 188 * p], [0.45, 132 * p], [0.8, 62 * p], [1, 34 * p]]), mouth: [[0, 'oh'], [0.1, 'ah'], [0.45, 'snarl'], [0.8, 'oh'], [1, 'shut']], shape: hold(0.01, 0.6, 1.35), rough: 0.9, breath: 0.4, force: 1.5 });
  }],
];

for (const [name, takes, target, recipe] of SOUNDS) {
  if (process.argv.length > 2 && !process.argv.includes(name)) continue;
  // Each sound has its own seed, so changing one leaves the others alone.
  seed = [...name].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 7);
  for (let take = 1; take <= takes; take++) save(takes > 1 ? `${name}-${take}` : name, recipe(), target);
}

// Builds the spell and movement sounds: node tools/bake-sounds.mjs
// Each one is layered from filtered noise, struck glass and stone, and a short echo, because bare tones sound like beeps.
// The four recordings (bolt-overcharge, bolt-release, ember-charged, takedown) are not made here.
import { writeFileSync } from 'node:fs';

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

/** Something struck: a set of ringing notes, each [pitch, seconds to fade, volume]. */
function struck(seconds, notes, soften = 0.001) {
  const parts = notes.map(([pitch, fade, volume]) => [pitch * between(0.985, 1.015) * 2 * Math.PI, fade * between(0.8, 1.2), volume, between(0, 6)]);
  return make(seconds, (t) => {
    let sum = 0;
    for (const [w, fade, volume, phase] of parts) sum += Math.sin(w * t + phase) * volume * 10 ** ((-3 * t) / fade);
    return sum * Math.min(1, t / soften);
  });
}
/** Glass notes at the pitches that ring in the Bolt recordings, so that the taps belong with them. */
const glass = (fade, dark = 0) => [2500, 3525, 3610, 4866, 5291, 6100, 7008].map((pitch, i) => [pitch, fade * (1 - i * 0.08), 1 / (1 + i * (0.25 + dark))]);

/** A deep push of air, dropping in pitch. */
function thud(seconds, from, to, drop) {
  let phase = 0;
  const shape = swell(0.003, seconds);
  return make(seconds, (t) => {
    phase += (to + (from - to) * Math.exp(-t / drop)) / RATE;
    return Math.tanh(1.6 * Math.sin(phase * 2 * Math.PI)) * shape(t);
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
    const value = v * gain * Math.min(1, (sound.length - i) / fade);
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
  // A flick of cold light: a breath of air, a chip of glass and a small push behind it.
  ['bolt', 4, -45, () => echo(mix(0.5,
    [air(0.16, 'band', slide(between(4200, 5000), 1100), 1.4, swell(0.004, 0.2)), 1],
    [struck(0.45, glass(0.3)), 0.12],
    [thud(0.16, 210, 95, 0.02), 0.3]), 0.5, 0.7)],
  ['bolt-full', 2, -38, () => echo(mix(1.2,
    [air(0.8, 'band', slide(5200, 600), 1.2, swell(0.006, 0.8)), 1],
    [air(1.1, 'high', slide(5000, 7000), 0.8, swell(0.03, 1.1)), 0.1],
    [struck(1, glass(1.2)), 0.13],
    [crackle(0.6, 26, 2400, 7000, 0.03), 0.3],
    [thud(0.5, 170, 55, 0.05), 0.5]), 0.7, 1.3)],
  // Lightning: a crack, a tear through the air and a roll of thunder.
  ['ray', 2, -34, () => echo(mix(1.5,
    [air(0.03, 'high', () => 2500, 0.8, swell(0.0005, 0.03)), 1.6],
    [air(0.6, 'band', slide(6400, 700), 2.2, (t) => swell(0.002, 0.7)(t) * (0.5 + 0.5 * Math.sign(Math.sin(t * 2 * Math.PI * (150 - 120 * t))))), 1.1],
    [crackle(0.5, 40, 1800, 6500, 0.012, 2.4), 0.6],
    [thud(0.6, 150, 46, 0.04), 0.45],
    [flame(1.1, slide(1500, 260), swell(0.05, 1.5), 14), 1.3]), 0.75, 1.8)],
  // A ball of fire thrown from the hand.
  ['ember', 3, -41, () => echo(mix(0.9,
    [flame(0.7, slide(2300, 480), swell(0.035, 0.95)), 1.6],
    [air(0.3, 'band', slide(500, 1500), 1.1, swell(0.09, 0.22)), 0.5],
    [crackle(0.6, 16, 1300, 4200, 0.014), 0.3],
    [thud(0.3, 130, 60, 0.05), 0.35]), 0.5, 1)],
  // Fire gathering in Tusk's fist until it catches.
  ['ember-ready', 1, -38, () => echo(mix(1.3,
    [flame(0.5, slide(200, 1600), (t) => (t / 0.5) ** 2, 34), 1.4],
    [flame(0.8, slide(2600, 300), swell(0.01, 0.75), 30), 1.6, 0.46],
    [crackle(0.9, 34, 1100, 5000, 0.014, 1.2), 0.4, 0.3],
    [thud(0.4, 110, 50, 0.06), 0.5, 0.46]), 0.4, 0.9)],
  ['blast', 3, -39, () => echo(mix(1.3,
    [air(0.06, 'low', slide(5000, 1200), 0.8, swell(0.001, 0.06)), 1.2],
    [flame(0.9, slide(2100, 220), swell(0.005, 1.3), 20), 2.2],
    [thud(0.6, 120, 44, 0.06), 0.7],
    [crackle(0.9, 30, 700, 3200, 0.012), 0.35]), 0.5, 1.1)],
  ['blast-burning', 2, -35, () => echo(mix(2,
    [air(0.09, 'low', slide(6000, 900), 0.8, swell(0.001, 0.09)), 1.4],
    [flame(1.6, slide(2600, 220), swell(0.008, 2.2), 22), 2.6],
    [thud(1, 105, 36, 0.1), 0.9],
    [thud(0.4, 70, 34, 0.08), 0.5, 0.11],
    [crackle(1.6, 80, 700, 4200, 0.014), 0.45]), 0.55, 1.5)],
  // The strongest Bolt breaking like a window.
  ['burst', 2, -35, () => echo(mix(1.4,
    [air(0.05, 'high', () => 2000, 0.8, swell(0.0005, 0.05)), 1.3],
    [struck(1.1, [...glass(1.3), [1810, 1, 0.8], [2130, 0.8, 0.7], [8200, 0.4, 0.3]]), 0.14],
    [crackle(1.1, 90, 2200, 9000, 0.045, 2.2), 0.45],
    [thud(0.5, 160, 50, 0.05), 0.55]), 0.7, 1.5)],
  ['burn', 3, -49, () => mix(0.35,
    [air(0.33, 'band', slide(3600, 1900), 0.8, swell(0.02, 0.3)), 0.5],
    [crackle(0.33, 12, 1800, 5600, 0.01, 1.1), 0.8])],
  // Landing a hit has to be easy to tell apart: a hard, dry chip of stone and glass.
  ['hit', 3, -43, () => echo(mix(0.3,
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
  // A seed pressed into the ground.
  ['mine', 2, -47, () => echo(mix(0.45,
    [struck(0.3, [[610, 0.12, 1], [1380, 0.09, 0.5], [2500, 0.16, 0.25]], 0.002), 0.4],
    [thud(0.1, 170, 80, 0.02), 0.7]), 0.4, 0.5)],
];

for (const [name, takes, target, recipe] of SOUNDS) {
  // Each sound has its own seed, so changing one leaves the others alone.
  seed = [...name].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 7);
  for (let take = 1; take <= takes; take++) save(takes > 1 ? `${name}-${take}` : name, recipe(), target);
}

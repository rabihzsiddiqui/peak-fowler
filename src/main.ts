import { Sound } from './audio';
import { voiceName } from './voice';
import { AimHelp, padHelp, TOUCH_HELP } from './input/aimHelp';
import { AutoFire } from './input/autoFire';
import { actionOf, FIXED, spellKeys } from './input/bindings';
import { Controls } from './input/controls';
import { setupDesktop } from './input/desktop';
import { followGamepads, Gamepads } from './input/gamepads';
import { learnKeyboard, MAKES, markOf } from './input/keycaps';
import { ChargeFeel, Rumble, shakeOf } from './input/rumble';
import { StickAim } from './input/stickAim';
import { setupTouch } from './input/touch';
import { $ } from './dom';
import { Hud } from './hud';
import { installed, keepOnDevice } from './install';
import { LayoutEditor } from './layoutEditor';
import { enter, finishLoading, showLoading } from './loading';
import { Music } from './music';
import { inProgress, setupAssist, setupChoices, setupGraphics, setupPages, showHelp, showMenu, turnPage } from './menu';
import { PadMenu } from './padMenu';
import { Remap } from './remap';
import { DebugCamera } from './render/debugCamera';
import { loadHand } from './render/hand';
import { loadSkies } from './render/sky';
import { loadTuskHand } from './render/tuskHand';
import { loadStone } from './render/stonework';
import { View } from './render/view';
import { followFingers, phone } from './screen';
import { loadSettings, saveSettings } from './settings';
import { Bot } from './sim/bots';
import { createGame, IDLE, lineUp, stepGame, TICK, type Game } from './sim/game';
import { ARENAS, testRoom } from './sim/room';
import type { Vec3 } from './sim/vec';

const PREVIEW = 4; // seconds of music after moving its slider in a paused game
const RESULT_DELAY = 1.5; // seconds to take in the final blow before the results
const PATIENCE = 2500; // milliseconds that the loading screen waits for drawing to become smooth
const NUDGE = 4; // how far the mouse has to move at once to take over from a controller
const CAMERA_TURN = 480; // how far a controller's stick turns the view from outside in a second, as pixels of dragging
const NOTICE = 4000; // milliseconds

const canvas = $<HTMLCanvasElement>('view');
const settings = loadSettings(matchMedia('(pointer: coarse)').matches);
const controls = new Controls(settings);
const sound = new Sound();
const music = new Music();
const debugCamera = new DebugCamera();
const stickAim = new StickAim();
const rumble = new Rumble();
const chargeFeel = new ChargeFeel(sound);
let playing = false;
/** Whether a finger was used last, and not a mouse. */
let touching = matchMedia('(pointer: coarse)').matches;
/** Whether a controller was used after that. */
let onPad = false;
/** Whether the player has been told that their controller works. */
let greeted = false;
/** Whether everything below is there. Until then, only the loading screen listens to a controller. */
let ready = false;
let noticing = 0;

// Controllers work from the loading screen on.
const padMenu = new PadMenu({
  back() {
    if (!ready) return;
    if (editor.active) editor.close();
    else if (remap.active) remap.close();
    else if (inProgress(game)) void play();
  },
  tab(step) {
    if (!ready || editor.active) return;
    if (remap.active) remap.turn(step);
    else turnPage(step);
  },
  start() {
    if (!ready) return $('enter').click();
    if (!editor.active && !remap.active) $('play').click();
  },
  clear: (item) => ready && remap.clear(item),
});
const pads = new Gamepads((code, down) => {
  if (down) usePad(true);
  if (playing) {
    const action = code === FIXED.pad ? undefined : actionOf(settings.bindings.pad, code);
    if (down && code === FIXED.pad) pause();
    else if (action && down) controls.press(action, code);
    else if (action) controls.release(action, code);
  } else if (!(ready && down && remap.button(code))) padMenu.press(code, down, pads.make);
}, () => {
  if (!onPad) return;
  usePad(false);
  notify('Controller disconnected');
  pause();
});
followGamepads((all, dt) => {
  const { make, connected } = pads;
  pads.read(all, settings.pad.deadZone);
  if (pads.make !== make || pads.connected !== connected) {
    if (ready) remap.controller(pads.make, pads.connected);
    labelKeys();
  }
  const [aim, move] = settings.pad.swap ? [pads.left, pads.right] : [pads.right, pads.left];
  if (!onPad && Math.hypot(pads.left.x, pads.left.y, pads.right.x, pads.right.y) > 0.4) usePad(true);
  if (!onPad) return;
  if (!playing) return padMenu.update(dt, pads.left, pads.right);
  Object.assign(controls.tilt, move);
  const up = settings.pad.invert ? -aim.y : aim.y;
  if (debugCamera.on && controls.holds('turn')) return debugCamera.swing(aim.x * CAMERA_TURN * dt, -up * CAMERA_TURN * dt);
  const { yaw, pitch } = stickAim.turn({ x: aim.x, y: up }, dt, settings.pad.speed, controls.slowdown);
  controls.turn(yaw, pitch);
  if (aim.x || aim.y) controls.aimedByThumb();
});
await showLoading(0);
// None of the sound holds up the way in. The menu's music comes first, as it is heard first.
sound.prepare();
void music.prepare('menu').then(() => music.prepare('match'));
const stone = loadStone();
await Promise.all([loadHand(), loadTuskHand(), loadSkies()]);
await showLoading(0.2);
const view = new View(canvas, debugCamera, settings.graphics);
view.heard = (player) => sound.heard(player);
const thumbHelp = new AimHelp();
const autoFire = new AutoFire();
const hud = new Hud();

let game: Game;
let bots: Bot[];
let previous: Vec3[];
let behind = 0;
let overFor = 0;

function newGame(): void {
  const count = settings.opponents === 'none' ? 0 : Number(settings.opponents);
  const [you, ...rivals] = lineUp(settings.hunter, count);
  game = createGame(count ? ARENAS[settings.arena] : testRoom, [you!, ...rivals], count > 0);
  bots = rivals.map((_, i) => new Bot(game, i + 1, settings.skill, 1 + Math.floor(Math.random() * 1e9)));
  previous = game.players.map((p) => ({ ...p.pos }));
  behind = overFor = 0;
  controls.yaw = game.players[0]!.yaw;
  controls.pitch = 0;
  view.load(game);
  hud.clear(settings.hunter);
  showMenu(game);
}

controls.pressed = (action) => {
  if (action === 'view') debugCamera.next();
  if (action === 'menu') pause();
};
const touch = setupTouch($('touch'), controls, debugCamera);
const desktop = setupDesktop(canvas, controls, debugCamera, () => playing);

// Laptops with touchscreens can switch at any time.
const useTouch = (on: boolean) => {
  touching = on;
  document.body.classList.toggle('touch', on);
};
useTouch(touching);
window.addEventListener('pointerdown', (e) => {
  usePad(false);
  useTouch(e.pointerType !== 'mouse');
}, true);
window.addEventListener('keydown', () => usePad(false), true);
window.addEventListener('pointermove', (e) => {
  if (onPad && e.pointerType === 'mouse' && Math.hypot(e.movementX, e.movementY) > NUDGE) usePad(false);
}, true);

/** Switches between a controller and whatever else the player has. Everything that names keys or buttons follows. */
function usePad(on: boolean): void {
  if (on === onPad) return;
  onPad = on;
  document.body.classList.toggle('pad', on);
  // Nothing may stay pressed on what was just put down.
  controls.reset();
  stickAim.reset();
  rumble.stop();
  if (on && !greeted) notify(`${MAKES[pads.make]} connected`);
  greeted ||= on;
  labelKeys();
  // Some browsers don't take a controller's button for a sign that sound is welcome, so try again with the first key or click.
  if (on || !ready) return;
  sound.start();
  if (!playing) menuMusic();
  else if (game.match) music.play('match');
}

function notify(text: string): void {
  $('notice').textContent = text;
  clearTimeout(noticing);
  noticing = window.setTimeout(() => ($('notice').textContent = ''), NOTICE);
}

/** Names the keys or buttons that the player has chosen, on the HUD and in the help. */
function labelKeys(): void {
  if (!ready) return;
  const kit = onPad ? 'pad' : 'keys';
  hud.label(spellKeys(settings.bindings[kit]).map((code) => markOf(code, pads.make)));
  showHelp(kit, settings, pads.make);
  showSpeed();
}

/** With a controller in hand, the first slider under Controls is about its sticks. */
function showSpeed(): void {
  const speed = onPad ? settings.pad.speed : settings.sensitivity;
  $<HTMLInputElement>('sensitivity').value = String(speed);
  $('sensitivity-value').textContent = speed.toFixed(1);
}

// Every button and switch can be heard. This comes before what the button does, as starting a game holds up the page.
window.addEventListener('click', (e) => {
  const pressed = (e.target as Element).closest('button, input[type=checkbox]');
  if (pressed) sound.press(pressed.matches('#enter, #play, #restart') ? 'start' : 'press');
}, true);

/** Gets everything ready that would otherwise be loaded in the middle of a match. */
async function optimize(): Promise<void> {
  if (view.rehearsed) return;
  // This holds up the page, so let what was just clicked be drawn first.
  await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
  view.rehearse();
  draw();
}

async function play(): Promise<void> {
  if (game.match?.over) newGame();
  if (settings.optimize && !view.rehearsed) {
    const button = $<HTMLButtonElement>('play'), label = button.textContent;
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'Optimizing';
    await optimize();
    button.disabled = false;
    button.textContent = label;
  }
  playing = true;
  sound.start();
  if (!inProgress(game)) music.stop();
  if (game.match) music.play('match');
  else music.pause();
  document.body.classList.remove('paused');
  (document.activeElement as HTMLElement | null)?.blur();
  if (!touching) return onPad ? undefined : desktop.lock();
  // iPhones may refuse fullscreen, and never let a page turn the screen. Without either, the page lies on its side (screen.ts).
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await turnPhone();
  } catch {}
}

/** Turns the phone's screen the way the player wants it. This fails wherever the browser doesn't let a page do that. */
async function turnPhone(): Promise<void> {
  const orientation = screen.orientation as unknown as { lock(o: string): Promise<void> };
  if (settings.sideways) await orientation.lock('landscape');
  else if (installed) await orientation.lock('any'); // as the manifest holds it sideways
}

/** The menu has its own track, but a paused match or practice stays quiet. */
function menuMusic(): void {
  if (inProgress(game)) music.pause();
  else music.play('menu');
}

function pause(): void {
  if (!playing) return;
  playing = false;
  document.body.classList.add('paused');
  sound.pause();
  menuMusic();
  controls.reset();
  touch.reset();
  rumble.stop();
  showMenu(game);
  if (onPad) padMenu.open();
  if (document.pointerLockElement) document.exitPointerLock();
}

$('play').addEventListener('click', () => void play());
$('restart').addEventListener('click', () => {
  newGame();
  void play();
});
$('menu-button').addEventListener('click', pause);
window.addEventListener('blur', pause);
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  editor.close();
  pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
    music.pause();
  } else if (!playing && !document.body.classList.contains('loading')) menuMusic();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && !touching) pause();
});
// The page lies the same way on the phone before and after, so a match goes on. Only the thumbs have to land again.
phone.addEventListener('change', (e) => {
  if (!touching) return;
  if (e.matches && !settings.sideways) pause();
  else touch.reset();
});

const editor = new LayoutEditor(settings.layouts, () => {
  saveSettings(settings);
  $('arrange-open').focus();
});
$('arrange-open').addEventListener('click', () => editor.start());

const remap = new Remap(settings.bindings, () => {
  saveSettings(settings);
  labelKeys();
}, () => $('remap-open').focus());
$('remap-open').addEventListener('click', () => remap.open(onPad || touching ? 'pad' : 'keys'));

setupPages((stage) => view.makeRoom(stage));
followFingers($('pages'), $('menu'), $('remap-list'), $('remap-aim'));
setupChoices(settings, (key) => {
  saveSettings(settings);
  newGame();
  menuMusic();
  if (key === 'hunter') view.introduce();
});

setupGraphics(settings.graphics, () => {
  saveSettings(settings);
  view.adjust(settings.graphics);
  draw();
});

setupAssist(settings.pad, () => {
  applySettings();
  saveSettings(settings);
});

const sensitivity = $<HTMLInputElement>('sensitivity');
const invertMouse = $<HTMLInputElement>('invert-mouse');
const padSpeed = $<HTMLInputElement>('pad-speed');
const deadZone = $<HTMLInputElement>('dead-zone');
const PAD_SWITCHES = ['slow', 'follow', 'pull', 'rumble', 'invert', 'swap'] as const;
const padSwitches = PAD_SWITCHES.map((key) => $<HTMLInputElement>(`pad-${key}`));
const aimHelp = $<HTMLInputElement>('aim-help');
const autoFiring = $<HTMLInputElement>('auto-fire');
const optimizeAlways = $<HTMLInputElement>('optimize-always');
const killText = $<HTMLInputElement>('kill-text');
const sideways = $<HTMLInputElement>('sideways');
const debugViews = $<HTMLInputElement>('debug-views');
const musicVolume = $<HTMLInputElement>('music');
const effectsVolume = $<HTMLInputElement>('effects');
const voicesVolume = $<HTMLInputElement>('voices');
sensitivity.value = String(settings.sensitivity);
invertMouse.checked = settings.invertMouse;
padSpeed.value = String(settings.pad.speed);
deadZone.value = String(settings.pad.deadZone);
PAD_SWITCHES.forEach((key, i) => (padSwitches[i]!.checked = settings.pad[key]));
aimHelp.checked = settings.aimHelp;
autoFiring.checked = settings.autoCast;
optimizeAlways.checked = settings.optimize;
killText.checked = settings.killText;
sideways.checked = settings.sideways;
debugViews.checked = settings.debugViews;
musicVolume.value = String(settings.music);
effectsVolume.value = String(settings.effects);
voicesVolume.value = String(settings.voices);
function applySettings(): void {
  if (!onPad) settings.sensitivity = Number(sensitivity.value);
  settings.invertMouse = invertMouse.checked;
  settings.pad.speed = Number(padSpeed.value);
  settings.pad.deadZone = Number(deadZone.value);
  PAD_SWITCHES.forEach((key, i) => {
    settings.pad[key] = padSwitches[i]!.checked;
    // Without aim assist there are no kinds of it to choose from.
    if (i < 3) padSwitches[i]!.disabled = settings.pad.assist === 'off';
  });
  settings.aimHelp = aimHelp.checked;
  settings.autoCast = autoFiring.checked;
  $('auto-note').hidden = !settings.autoCast;
  settings.optimize = optimizeAlways.checked;
  settings.killText = killText.checked;
  settings.sideways = sideways.checked;
  document.documentElement.classList.toggle('upright', !settings.sideways);
  settings.debugViews = debugViews.checked;
  $('camera').hidden = $('debug-note').hidden = !settings.debugViews;
  settings.music = Number(musicVolume.value);
  settings.effects = Number(effectsVolume.value);
  settings.voices = Number(voicesVolume.value);
  music.setVolume(settings.music);
  sound.setVolume(settings.effects, settings.voices);
  showSpeed();
  $('pad-speed-value').textContent = settings.pad.speed.toFixed(1);
  $('dead-zone-value').textContent = settings.pad.deadZone ? `${Math.round(settings.pad.deadZone * 100)}%` : 'Off';
  for (const key of ['music', 'effects', 'voices'] as const) $(`${key}-value`).textContent = settings[key] ? `${Math.round(settings[key] * 100)}%` : 'Off';
}
applySettings();
sensitivity.addEventListener('input', () => {
  if (onPad) padSpeed.value = sensitivity.value;
});
for (const input of [sensitivity, invertMouse, padSpeed, deadZone, ...padSwitches, aimHelp, autoFiring, optimizeAlways, killText, sideways, debugViews, musicVolume, effectsVolume, voicesVolume]) {
  input.addEventListener('input', () => {
    applySettings();
    saveSettings(settings);
    if (padSwitches.includes(input)) labelKeys();
  });
}
// To everything that follows the size of the screen, this is a phone being turned.
sideways.addEventListener('input', () => {
  window.dispatchEvent(new Event('resize'));
  if (installed) turnPhone().catch(() => {});
});
if (installed && !settings.sideways) turnPhone().catch(() => {});
// Start with the view from behind, so that turning it on shows something right away.
debugViews.addEventListener('input', () => {
  debugCamera.off();
  if (settings.debugViews) debugCamera.next();
});
// Let the new volume be heard. Browsers may only allow it once the slider is let go.
for (const when of ['input', 'change']) {
  musicVolume.addEventListener(when, () => {
    if (inProgress(game)) music.play(game.match ? 'match' : 'menu', PREVIEW);
    else music.play('menu');
  });
}
effectsVolume.addEventListener('change', () => void sound.sample('bolt-full'));
voicesVolume.addEventListener('change', () => void sound.sample(voiceName(settings.hunter, 'cast')));

function tick(): void {
  previous = game.players.map((p) => ({ ...p.pos }));
  const help = onPad ? padHelp(settings.pad) : touching && settings.aimHelp ? TOUCH_HELP : undefined;
  if (help && !game.players[0]!.inForm && game.players[0]!.health > 0) thumbHelp.guide(game, controls, controls.thumbs(), game.players[0]!.spell, help);
  else thumbHelp.reset();
  controls.slowdown = thumbHelp.slowdown;
  const command = controls.take();
  if (touching && !onPad && settings.autoCast) autoFire.guide(game, command);
  else autoFire.onEnemy = false;
  const respawning = game.players[0]!.health <= 0;
  stepGame(game, [respawning ? IDLE : command, ...bots.map((bot) => bot.think(game))]);
  // A new life starts somewhere else, so jump there and face the way the spawn point does.
  for (const e of game.events) {
    if (e.type !== 'spawn') continue;
    previous[e.by] = { ...game.players[e.by]!.pos };
    if (e.by === 0) {
      controls.yaw = game.players[0]!.yaw;
      controls.pitch = 0;
      thumbHelp.reset();
    }
  }
  view.handle(game);
  sound.handle(game);
  hud.handle(game, settings.killText);
  const shaking = onPad && settings.pad.rumble, shake = shaking ? shakeOf(game) : undefined;
  if (shake) rumble.play(shake);
  rumble.hold(shaking ? chargeFeel.feel(game.players[0]!) : undefined);
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (playing) {
    touch.turnCamera(dt);
    behind += dt;
    while (behind >= TICK) {
      behind -= TICK;
      tick();
    }
    if (game.match?.over && (overFor += dt) > RESULT_DELAY) pause();
  }
  // Between games the menu shows off your hunter. A paused game stays in sight.
  view.showcase = !playing && !editor.active && !inProgress(game);
  view.render(game, previous, behind / TICK, controls.yaw, controls.pitch, dt, playing);
  $('crosshair').hidden = debugCamera.on;
  hud.update(game, controls.yaw, view, autoFire.onEnemy, playing ? dt : 0);
  requestAnimationFrame(frame);
}

await showLoading(0.4);
await stone;
newGame();
await showLoading(0.7);
await warmUp();
// Players who always optimize get it when they press Play, so that it never holds up the way in.
await enter(settings.optimize ? undefined : async () => {
  await optimize();
  optimizeAlways.checked = true;
  applySettings();
  saveSettings(settings);
});
ready = true;
remap.controller(pads.make, pads.connected);
labelKeys();
void learnKeyboard().then(labelKeys);
sound.start();
menuMusic();
finishLoading();
if (onPad) {
  padMenu.open();
  notify(`${MAKES[pads.make]} connected`);
  setTimeout(() => sound.silenced && notify('Press a key or click once to turn on the sound'), 800);
}
last = performance.now();
requestAnimationFrame(frame);
keepOnDevice();

function draw(): void {
  view.render(game, previous, 0, controls.yaw, controls.pitch, 0, false);
}

/** Draws the menu's scene behind the loading screen until it no longer stutters, as the first frames take the longest. */
async function warmUp(): Promise<void> {
  view.showcase = true;
  draw();
  await showLoading(1);
  // Your hunter arrives out of their animal form as the screen fades, so get that ready too.
  view.introduce();
  const start = performance.now();
  for (let before = start, smooth = 0; smooth < 3 && before - start < PATIENCE; ) {
    draw();
    const now = await new Promise(requestAnimationFrame);
    smooth = now - before < 50 ? smooth + 1 : 0;
    before = now;
  }
}

// Lets browser tests read the state. Not part of the built game.
if (import.meta.env.DEV) {
  Object.assign(window, { peakFowler: { get game() { return game; }, controls, debugCamera } });
}

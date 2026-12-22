import { aimSlowdown } from './input/aimHelp';
import { Controls } from './input/controls';
import { setupDesktop } from './input/desktop';
import { setupTouch } from './input/touch';
import { View } from './render/view';
import { loadSettings, saveSettings } from './settings';
import { createGame, stepGame, TICK } from './sim/game';
import { testRoom } from './sim/room';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('view');
const settings = loadSettings();
const controls = new Controls(settings);
const game = createGame(testRoom);
const view = new View(canvas, game);
controls.yaw = game.player.yaw;

let playing = false;
let touching = matchMedia('(pointer: coarse)').matches;
const touch = setupTouch($('touch'), controls);
const desktop = setupDesktop(canvas, controls, () => playing);

// Laptops with touchscreens can switch at any time.
const useTouch = (on: boolean) => {
  touching = on;
  document.body.classList.toggle('touch', on);
};
useTouch(touching);
window.addEventListener('pointerdown', (e) => useTouch(e.pointerType !== 'mouse'), true);

async function play(): Promise<void> {
  playing = true;
  document.body.classList.remove('paused');
  $('play').blur();
  if (!touching) return desktop.lock();
  // iPhones may refuse fullscreen and cannot lock the orientation. The game works without either.
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape');
  } catch {}
}

function pause(): void {
  playing = false;
  document.body.classList.add('paused');
  controls.reset();
  touch.reset();
  desktop.reset();
  if (document.pointerLockElement) document.exitPointerLock();
}

$('play').addEventListener('click', () => void play());
$('menu-button').addEventListener('click', pause);
window.addEventListener('blur', pause);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && playing) pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && playing && !touching) pause();
});
matchMedia('(orientation: portrait)').addEventListener('change', (e) => {
  if (e.matches && touching) pause();
});

const sensitivity = $<HTMLInputElement>('sensitivity');
const aimHelp = $<HTMLInputElement>('aim-help');
sensitivity.value = String(settings.sensitivity);
aimHelp.checked = settings.aimHelp;
function applySettings(): void {
  settings.sensitivity = Number(sensitivity.value);
  settings.aimHelp = aimHelp.checked;
  $('sensitivity-value').textContent = settings.sensitivity.toFixed(1);
}
applySettings();
for (const input of [sensitivity, aimHelp]) {
  input.addEventListener('input', () => {
    applySettings();
    saveSettings(settings);
  });
}

let hitFlash = 0;
let hudTimer = 0;
function updateHud(dt: number): void {
  hitFlash -= dt;
  $('crosshair').classList.toggle('hit', hitFlash > 0);
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.2;
  const { shots, hits, destroyed } = game.stats;
  const accuracy = shots ? Math.round((hits / shots) * 100) : 0;
  $('stats').textContent = `Targets ${destroyed} · Accuracy ${accuracy}%`;
  $('fps').textContent = `${view.fps} fps`;
}

let last = performance.now();
let behind = 0;
let previous = { ...game.player.pos };

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (playing) {
    behind += dt;
    while (behind >= TICK) {
      behind -= TICK;
      previous = { ...game.player.pos };
      stepGame(game, controls.take());
      view.handle(game.events);
      if (game.events.some((e) => e.type === 'hit' || e.type === 'destroyed')) hitFlash = 0.1;
    }
    controls.touchSlowdown = settings.aimHelp ? aimSlowdown(game, controls.yaw, controls.pitch) : 1;
  }
  view.render(game, previous, behind / TICK, controls.yaw, controls.pitch, dt, playing);
  updateHud(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Lets browser tests read the state. Not part of the built game.
if (import.meta.env.DEV) Object.assign(window, { peakFowler: { game, controls } });

import { Reticle } from './reticle';
import { HUNTERS, SPELL_ORDER, SPELLS } from './sim/arsenal';
import { carries, KILLS_TO_WIN, MATCH_SECONDS, MAX_HEALTH, ranking, type Game } from './sim/game';
import { CHOICES, type Settings } from './settings';

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const LABELS: Record<string, string> = {
  '1': '1 bot', '2': '2 bots', '3': '3 bots', none: 'Practice', easy: 'Easy', medium: 'Medium', hard: 'Hard',
};

function element(tag: string, text = '', className = ''): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

/** Fills the menu's option groups and reports each change. */
export function setupChoices(settings: Settings, changed: () => void): void {
  for (const key of ['hunter', 'opponents', 'skill'] as const) {
    const buttons = CHOICES[key].map((value) => {
      const button = element('button') as HTMLButtonElement;
      button.type = 'button';
      button.setAttribute('role', 'radio');
      if (key === 'hunter') {
        const hunter = HUNTERS[value as keyof typeof HUNTERS];
        button.append(element('strong', hunter.name), hunter.summary);
      } else {
        button.textContent = LABELS[value]!;
      }
      button.addEventListener('click', () => {
        if (settings[key] === value) return;
        Object.assign(settings, { [key]: value });
        show();
        changed();
      });
      $(key).append(button);
      return { value, button };
    });
    const show = () => {
      for (const { value, button } of buttons) button.setAttribute('aria-checked', String(settings[key] === value));
      if (key === 'opponents') $('skill').hidden = settings.opponents === 'none';
    };
    show();
  }
}

export function showMenu(game: Game): void {
  const { match } = game;
  const order = ranking(game);
  const started = match ? match.timeLeft < MATCH_SECONDS : game.players[0]!.shots > 0;
  const best = order[0]!, second = order[1];
  const draw = second !== undefined && second.kills === best.kills && second.deaths === best.deaths;
  $('title').textContent = !match?.over ? 'Peak Fowler' : draw ? 'A draw' : best.id === 0 ? 'You win!' : `${best.name} wins`;
  $('intro').textContent = match
    ? `First to ${KILLS_TO_WIN} takedowns wins, or the most after ${MATCH_SECONDS / 60} minutes. Find the other spells, and take animal form to get through the tunnels.`
    : 'Practice on still targets. Find the other spells, and take animal form to get through the tunnel.';
  $('play').textContent = match?.over ? 'Play again' : started ? 'Resume' : 'Play';
  $('restart').hidden = !started || !!match?.over;

  const table = $('ranking');
  table.replaceChildren();
  table.hidden = !match || !started;
  if (table.hidden) return;
  const row = (tag: string, cells: (string | number)[], className = '') => {
    const tr = element('tr', '', className);
    tr.append(...cells.map((c) => element(tag, String(c))));
    table.append(tr);
  };
  row('th', ['', 'Takedowns', 'Defeated', 'Accuracy']);
  for (const p of order) {
    const accuracy = p.shots ? `${Math.round((p.hits / p.shots) * 100)}%` : '0%';
    row('td', [p.name, p.kills, p.deaths, accuracy], p.id === 0 ? 'you' : '');
  }
}

export class Hud {
  private slots = SPELL_ORDER.map((id, i) => {
    const slot = element('div');
    $('spells').append(slot);
    return { id, slot, key: i + 1 };
  });
  private reticle = new Reticle($('crosshair'));
  private formSlot = element('div');
  private hitFlash = 0;
  private hurtFlash = 0;
  private attacker = 0;
  private slowTimer = 0;

  constructor() {
    $('spells').append(this.formSlot);
  }

  handle(game: Game): void {
    for (const e of game.events) {
      if (e.type !== 'hit' && e.type !== 'destroyed') continue;
      if (e.by === 0) this.hitFlash = 0.1;
      if (e.victim === 0) {
        this.hurtFlash = 0.8;
        this.attacker = e.by;
      }
      if (e.type === 'destroyed' && e.victim !== undefined) {
        const line = element('div', `${game.players[e.by]!.name} defeated ${game.players[e.victim]!.name}`);
        if (e.by === 0 || e.victim === 0) line.className = 'mine';
        $('feed').append(line);
        while ($('feed').children.length > 4) $('feed').firstChild!.remove();
        setTimeout(() => line.remove(), 5000);
      }
    }
  }

  update(game: Game, yaw: number, focal: number, fps: number, dt: number): void {
    const p = game.players[0]!;
    this.hitFlash -= dt;
    this.hurtFlash -= dt;
    this.reticle.update(p.spell, p.charge, this.hitFlash > 0, focal, dt);
    $('hurt').style.opacity = String(Math.max(0, this.hurtFlash) * 0.8);

    const from = game.players[this.attacker]!.pos;
    const angle = yaw - Math.atan2(p.pos.x - from.x, p.pos.z - from.z);
    $('hurt-from').style.opacity = this.attacker ? String(Math.max(0, this.hurtFlash) * 1.2) : '0';
    $('hurt-from').style.transform = `rotate(${angle}rad)`;

    const { form, spell } = HUNTERS[p.hunter];
    for (const { id, slot, key } of this.slots) {
      slot.textContent = `${key} ${SPELLS[id].name}${id === spell ? '' : ` ${p.ammo[id] ?? 0}`}`;
      slot.className = !p.inForm && id === p.spell ? 'current' : carries(p, id) ? '' : 'missing';
    }
    this.formSlot.textContent = form.name;
    this.formSlot.className = p.inForm ? 'current' : '';

    $('message').textContent =
      p.health <= 0 ? `Defeated by ${game.players[this.attacker]!.name}. Back in ${Math.ceil(p.respawn)}` : '';

    this.slowTimer -= dt;
    if (this.slowTimer > 0) return;
    this.slowTimer = 0.1;
    $('fps').textContent = `${fps} fps`;
    const health = Math.ceil(p.health);
    $('health').hidden = !game.match;
    $('health-value').textContent = String(health);
    $('health-bar').style.transform = `scaleX(${health / MAX_HEALTH})`;
    $('health').classList.toggle('low', health <= 30);
    if (game.match) {
      const seconds = Math.ceil(game.match.timeLeft);
      const rival = ranking(game).find((o) => o.id !== 0)!;
      const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      $('score').textContent = `You ${p.kills} · ${clock} · ${rival.name} ${rival.kills}`;
    } else {
      const accuracy = p.shots ? Math.round((p.hits / p.shots) * 100) : 0;
      $('score').textContent = `Targets ${game.destroyed} · Accuracy ${accuracy}%`;
    }
  }

  clear(): void {
    this.hitFlash = this.hurtFlash = this.attacker = 0;
    $('feed').replaceChildren();
  }
}

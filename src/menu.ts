import { $, element } from './dom';
import { glyphIcon } from './glyphs';
import { HUNTERS, SPELLS, type HunterId } from './sim/arsenal';
import { KILLS_TO_WIN, MATCH_SECONDS, ranking, type Game } from './sim/game';
import { CHOICES, GRAPHICS, PRESETS, type Graphics, type Settings } from './settings';
import { VERSION } from './version';

const LABELS: Record<string, string> = {
  '1': '1 bot', '2': '2 bots', '3': '3 bots', none: 'Practice', castle: 'The Castle', mews: 'The Mews', easy: 'Easy', medium: 'Medium', hard: 'Hard',
};
const PAGES = ['standings', 'match', 'controls', 'graphics', 'settings'];

/** Fills the menu's option groups and reports each change. */
export function setupChoices(settings: Settings, changed: (key: keyof typeof CHOICES) => void): void {
  for (const key of ['hunter', 'opponents', 'arena', 'skill'] as const) {
    const buttons = CHOICES[key].map((value) => {
      const button = element('button') as HTMLButtonElement;
      button.type = 'button';
      button.setAttribute('role', 'radio');
      if (key === 'hunter') {
        const { name, spell, form } = HUNTERS[value as HunterId];
        const casts = element('span');
        casts.append(glyphIcon(spell), `${SPELLS[spell].name}, ${form.name.toLowerCase()}`);
        button.append(glyphIcon(value as HunterId), element('strong', name), casts);
      } else {
        button.textContent = LABELS[value]!;
      }
      button.addEventListener('click', () => {
        if (settings[key] === value) return;
        Object.assign(settings, { [key]: value });
        show();
        changed(key);
      });
      $(key).append(button);
      return { value, button };
    });
    const show = () => {
      for (const { value, button } of buttons) button.setAttribute('aria-checked', String(settings[key] === value));
      if (key === 'hunter') $('hunter-summary').textContent = HUNTERS[settings.hunter].summary;
      if (key === 'opponents') $('arena-group').hidden = $('skill-group').hidden = settings.opponents === 'none';
    };
    show();
  }
}

const GRAPHICS_NAMES: Record<keyof Graphics, string> = {
  resolution: 'Resolution', shadows: 'Shadows', surfaces: 'Stone and wood', mist: 'Ground fog', castle: 'Castles in the distance', reflections: 'Reflections', spellLight: 'Light from spells', shimmer: 'Heat distortion',
};

/** Fills the graphics page: a row of presets, then a row for each part of the picture. Small screens show one choice of a row at a time, between two arrows. */
export function setupGraphics(graphics: Graphics, changed: () => void): void {
  const rows: (() => void)[] = [];
  const row = (id: string, name: string, values: readonly string[], chosen: (value: string) => boolean, pick: (value: string) => void) => {
    const label = element('h2', name), group = element('div', '', 'choices row');
    label.id = `${id}-label`;
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-labelledby', label.id);
    for (const value of values) {
      const button = element('button', value[0]!.toUpperCase() + value.slice(1)) as HTMLButtonElement;
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.addEventListener('click', () => {
        if (chosen(value)) return;
        pick(value);
        for (const show of rows) show();
        changed();
      });
      rows.push(() => button.setAttribute('aria-checked', String(chosen(value))));
      group.append(button);
    }
    const arrow = (step: 1 | -1) => {
      const button = element('button', step > 0 ? '›' : '‹', 'arrow') as HTMLButtonElement;
      const beside = () => values[values.findIndex(chosen) + step];
      button.type = 'button';
      button.setAttribute('aria-label', `${name}, ${step > 0 ? 'next' : 'previous'}`);
      button.addEventListener('click', () => {
        pick(beside()!);
        for (const show of rows) show();
        changed();
      });
      rows.push(() => (button.disabled = !beside()));
      return button;
    };
    const setting = element('div', '', 'setting');
    setting.append(label, arrow(-1), group, arrow(1));
    $('graphics-page').append(setting);
  };
  const keys = Object.keys(GRAPHICS) as (keyof Graphics)[];
  const preset = (name: string) => PRESETS[name as keyof typeof PRESETS];
  row('preset', 'Quality', Object.keys(PRESETS), (name) => keys.every((key) => graphics[key] === preset(name)[key]), (name) => Object.assign(graphics, preset(name)));
  for (const key of keys) row(key, GRAPHICS_NAMES[key], GRAPHICS[key], (value) => graphics[key] === value, (value) => Object.assign(graphics, { [key]: value }));
  for (const show of rows) show();
}

/** Shows one page of the menu. */
function open(page: string): void {
  $('menu').dataset.page = page;
  for (const id of PAGES) {
    const chosen = id === page;
    $(`${id}-page`).hidden = !chosen;
    $(`${id}-tab`).setAttribute('aria-selected', String(chosen));
    $(`${id}-tab`).tabIndex = chosen ? 0 : -1;
  }
  $('pages').scrollTop = 0;
}

/**
 * The tabs that switch between the menu's pages, which the arrow keys move between, and the version by the title.
 * `arranged` hears where the menu leaves room for your hunter, each time that changes. Large screens leave it open.
 */
export function setupPages(arranged: (stage?: DOMRect) => void): void {
  for (const id of PAGES) {
    $(`${id}-tab`).addEventListener('click', () => open(id));
    $(`${id}-tab`).addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const shown = PAGES.filter((page) => !$(`${page}-tab`).hidden);
      const next = shown[(shown.indexOf(id) + step + shown.length) % shown.length]!;
      open(next);
      $(`${next}-tab`).focus();
    });
  }
  open('match');
  $('version').textContent = `Version ${VERSION}`;

  // The lower edge fades while there is more below it, as phones show no scroll bar until you scroll.
  const pages = $('pages');
  const fade = () => pages.classList.toggle('more', pages.scrollHeight - pages.clientHeight - pages.scrollTop > 8);
  pages.addEventListener('scroll', fade, { passive: true });
  const stages = [...document.querySelectorAll('#menu .stage')];
  const watch = new ResizeObserver(() => {
    if (!$('menu').getClientRects().length) return;
    fade();
    const stage = stages.map((stage) => stage.getBoundingClientRect()).find(({ width, height }) => width && height);
    // Behind a page without room for them, your hunter stays where they were.
    if (stage || stages.every((stage) => getComputedStyle(stage).display === 'none')) arranged(stage);
  });
  for (const part of [$('menu'), pages, ...pages.children, ...stages]) watch.observe(part);
}

/** Whether a game is under way, so that leaving it would lose something. */
export function inProgress({ match, players }: Game): boolean {
  return match ? !match.over && match.timeLeft < MATCH_SECONDS : players[0]!.shots > 0;
}

export function showMenu(game: Game): void {
  const { match } = game;
  const order = ranking(game);
  const started = inProgress(game);
  const best = order[0]!, second = order[1];
  const draw = second !== undefined && second.kills === best.kills && second.deaths === best.deaths;
  $('title').textContent = started ? 'Paused' : !match?.over ? 'Peak Fowler' : draw ? 'A draw' : best.id === 0 ? 'You win!' : `${best.name} wins`;
  $('intro').textContent = started
    ? 'Changing any of these starts a new match.'
    : match
      ? `First to ${KILLS_TO_WIN} takedowns wins, or the most after ${MATCH_SECONDS / 60} minutes.`
      : 'Practice on still targets, with every spell to try.';
  $('play').textContent = match?.over ? 'Play again' : started ? 'Resume' : 'Play';
  $('restart').hidden = !started;

  // The standings open by themselves, unless you were changing something when you last looked.
  const page = $('menu').dataset.page, standings = !!match && (started || match.over);
  $('standings-tab').hidden = !standings;
  if (match?.over || (standings && page === 'match')) open('standings');
  else if (!standings && page === 'standings') open('match');
  if (!standings) return;
  const table = $('ranking');
  table.replaceChildren();
  const row = (tag: string, cells: (string | number)[], className = '') => {
    const tr = element('tr', '', className);
    tr.append(...cells.map((c) => element(tag, String(c))));
    table.append(tr);
  };
  row('th', ['', 'Takedowns', 'Defeated', 'Accuracy']);
  for (const p of order) {
    const accuracy = p.shots ? `${Math.round((p.hits / p.shots) * 100)}%` : '0%';
    row('td', [p.id === 0 ? `${HUNTERS[p.hunter].name} (you)` : p.name, p.kills, p.deaths, accuracy], p.id === 0 ? 'you' : '');
  }
}

import { element, $ } from './dom';
import { LifeBar } from './lifeBar';
import { Reticle, type Mark } from './reticle';
import type { HunterId } from './sim/arsenal';
import { MAX_HEALTH, ranking, type Game } from './sim/game';
import { SpellWheel } from './spellWheel';
import { TouchButtons } from './touchButtons';

/** What the HUD needs to know about the view that it is drawn over. */
interface Sight {
  focalLength: number;
  /** How far you have turned into your animal, from 0 to 1. */
  beast: number;
  /** How much you are looking through your hunter's own eyes, from 0 to 1. */
  within: number;
  /** How much the view is passing through your eyes, from 0 to 1. */
  passing: number;
  fps: number;
}

/** Milliseconds that the line about an elimination stays, as long as its animation in style.css, and how many there can be. */
const ELIMINATED = { lasts: 2600, most: 3 };

/** Everything drawn over the game while playing. */
export class Hud {
  private reticle = new Reticle($('crosshair'));
  private life!: LifeBar;
  private spells?: SpellWheel;
  private buttons!: TouchButtons;
  private hunter?: HunterId;
  private hurtFlash = 0;
  private attacker = 0;
  private slowTimer = 0;
  private marks: { text?: string; shape?: string }[] = [];

  /** Shows which key or button brings each spell. */
  label(marks: { text?: string; shape?: string }[]): void {
    this.marks = marks;
    this.spells?.label(marks);
  }

  /** `killText` is whether to name whoever you eliminate under the crosshair. */
  handle(game: Game, killText: boolean): void {
    let mark: Mark | undefined;
    for (const e of game.events) {
      if (e.type === 'burn' && e.victim === 0) this.hurtFlash = Math.max(this.hurtFlash, 0.4);
      if (e.type !== 'hit' && e.type !== 'destroyed') continue;
      // One spell can hit several at once, and a kill among them counts for more.
      if (e.by === 0 && e.victim !== 0 && mark !== 'kill') mark = e.type === 'hit' ? 'hit' : 'kill';
      if (e.victim === 0) {
        this.hurtFlash = 0.8;
        this.attacker = e.by;
      }
      if (e.type === 'destroyed' && e.victim !== undefined) {
        const [by, victim] = [game.players[e.by]!.name, game.players[e.victim]!.name];
        const own = e.victim === 0 ? 'You were caught in your own blast' : `${victim} was caught in their own blast`;
        const line = element('div', e.by === e.victim ? own : `${by} defeated ${victim}`);
        if (e.by === 0 || e.victim === 0) line.className = 'mine';
        $('feed').append(line);
        while ($('feed').children.length > 4) $('feed').firstChild!.remove();
        setTimeout(() => line.remove(), 5000);
        if (killText && e.by === 0 && e.victim !== 0) this.eliminated(victim);
      }
    }
    if (mark) this.reticle.mark(mark, game.players[0]!.hunter);
  }

  /** Names someone you have just eliminated, the latest closest to the crosshair. */
  private eliminated(name: string): void {
    const line = element('div', 'Eliminated '), all = $('eliminated');
    line.append(element('strong', name));
    all.prepend(line);
    while (all.children.length > ELIMINATED.most) all.lastChild!.remove();
    setTimeout(() => line.remove(), ELIMINATED.lasts);
  }

  /** `onEnemy` is whether auto fire has someone in the crosshair. */
  update(game: Game, yaw: number, { focalLength, beast, within, passing, fps }: Sight, onEnemy: boolean, dt: number): void {
    const p = game.players[0]!;
    this.hurtFlash -= dt;
    this.reticle.update(p, game.mines, focalLength, beast, onEnemy, dt);
    this.life.update(Math.max(0, p.health) / MAX_HEALTH, beast, dt);
    $('health').classList.toggle('burning', !!p.burn);
    this.spells!.update(p, beast > 0.5);
    this.buttons.update(p, beast > 0.5, game.mines.filter((mine) => mine.owner === p.id).length);
    $('eyes').style.opacity = within.toFixed(2);
    $('sight').style.opacity = passing.toFixed(2);
    $('hurt').style.opacity = String(Math.max(0, this.hurtFlash) * 0.8);

    const from = game.players[this.attacker]!.pos;
    const angle = yaw - Math.atan2(p.pos.x - from.x, p.pos.z - from.z);
    $('hurt-from').style.opacity = this.attacker ? String(Math.max(0, this.hurtFlash) * 1.2) : '0';
    $('hurt-from').style.transform = `rotate(${angle}rad)`;

    this.slowTimer -= dt;
    if (this.slowTimer > 0) return;
    this.slowTimer = 0.1;
    $('message').hidden = p.health > 0;
    $('defeated-by').textContent = `Defeated by ${this.attacker ? game.players[this.attacker]!.name : 'your own spell'}`;
    $('back-in').textContent = `Back in ${Math.ceil(p.respawn)}`;
    $('fps').textContent = `${fps} fps`;
    if (game.match) {
      const seconds = Math.ceil(game.match.timeLeft);
      const rival = ranking(game).find((o) => o.id !== 0)!;
      this.score(['You', p.kills], `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`, [rival.name, rival.kills]);
    } else {
      this.score(['Targets', game.destroyed], '', ['Accuracy', `${p.shots ? Math.round((p.hits / p.shots) * 100) : 0}%`]);
    }
  }

  private score(left: [string, number], middle: string, right: [string, number | string]): void {
    const texts = [left[0], left[1], middle, right[1], right[0]];
    ['score-you', 'score-yours', 'clock', 'score-theirs', 'score-rival'].forEach((id, i) => ($(id).textContent = String(texts[i])));
  }

  /** Starts afresh for a new game, in the style of your hunter. */
  clear(hunter: HunterId): void {
    if (this.hunter !== hunter) {
      this.hunter = document.body.dataset.hunter = hunter;
      this.life = new LifeBar($('health'), hunter);
      this.spells = new SpellWheel($('spells'), hunter);
      this.spells.label(this.marks);
      this.buttons = new TouchButtons($('touch'), hunter);
    }
    this.hurtFlash = this.attacker = this.slowTimer = 0;
    this.life.reset();
    $('feed').replaceChildren();
    $('eliminated').replaceChildren();
  }
}

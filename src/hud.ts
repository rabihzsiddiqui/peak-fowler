import { element, $ } from './dom';
import { LifeBar } from './lifeBar';
import { Reticle } from './reticle';
import type { HunterId } from './sim/arsenal';
import { MAX_HEALTH, ranking, type Game } from './sim/game';
import { SpellWheel } from './spellWheel';

/** Everything drawn over the game while playing. */
export class Hud {
  private reticle = new Reticle($('crosshair'));
  private life!: LifeBar;
  private spells!: SpellWheel;
  private hunter?: HunterId;
  private hitFlash = 0;
  private hurtFlash = 0;
  private attacker = 0;
  private slowTimer = 0;

  handle(game: Game): void {
    for (const e of game.events) {
      if (e.type === 'burn' && e.victim === 0) this.hurtFlash = Math.max(this.hurtFlash, 0.4);
      if (e.type !== 'hit' && e.type !== 'destroyed') continue;
      if (e.by === 0 && e.victim !== 0) this.hitFlash = 0.1;
      if (e.victim === 0) {
        this.hurtFlash = 0.8;
        this.attacker = e.by;
      }
      if (e.type === 'destroyed' && e.victim !== undefined) {
        if (e.by === 0 && e.victim !== 0) this.reticle.takedown(game.players[0]!.hunter);
        const [by, victim] = [game.players[e.by]!.name, game.players[e.victim]!.name];
        const own = e.victim === 0 ? 'You were caught in your own blast' : `${victim} was caught in their own blast`;
        const line = element('div', e.by === e.victim ? own : `${by} defeated ${victim}`);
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
    this.reticle.update(p, this.hitFlash > 0, focal, dt);
    this.life.update(Math.max(0, p.health) / MAX_HEALTH, dt);
    $('health').classList.toggle('burning', !!p.burn);
    this.spells.update(p);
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
    }
    this.hitFlash = this.hurtFlash = this.attacker = this.slowTimer = 0;
    this.life.reset();
    $('feed').replaceChildren();
  }
}

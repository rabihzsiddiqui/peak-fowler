import { element, $ } from './dom';
import { LifeBar } from './lifeBar';
import { Reticle } from './reticle';
import { MAX_HEALTH, ranking, type Game } from './sim/game';
import { SpellWheel } from './spellWheel';

/** Everything drawn over the game while playing. */
export class Hud {
  private reticle = new Reticle($('crosshair'));
  private life = new LifeBar($('health'));
  private spells = new SpellWheel($('spells'));
  private hitFlash = 0;
  private hurtFlash = 0;
  private attacker = 0;
  private slowTimer = 0;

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
    this.life.update(Math.max(0, p.health) / MAX_HEALTH, dt);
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

  clear(): void {
    this.hitFlash = this.hurtFlash = this.attacker = this.slowTimer = 0;
    this.life.reset();
    $('feed').replaceChildren();
  }
}

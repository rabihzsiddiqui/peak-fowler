import { HUNTERS, EMBER, BOLT, POUND, SPELLS, type SpellId } from './arsenal';
import { firstSolidHit } from './collision';
import { carries, centreOf, eyeOf, IDLE, TICK, wants, type Command, type Game, type Player } from './game';
import { findPath, navFor, type Nav, type Step } from './nav';
import { clamp, type Vec3 } from './vec';

export type Skill = 'easy' | 'medium' | 'hard';

interface SkillNumbers {
  reaction: number; // seconds between seeing someone and shooting
  turn: number; // radians per second
  wobble: number; // radians of aiming error
  settle: number; // how much worse the aim is, as a share, when someone has only just come into view
  delay: number; // seconds by which their aim trails what the target does
  lead: number; // 0 to 1, how well they aim ahead of a moving target
  trigger: number; // share of the time they keep shooting
  charge: number; // share of the time they would rather charge a spell than tap it
}

const TAP_TIME = 0.15; // seconds between a bot's quick casts

const SKILLS: Record<Skill, SkillNumbers> = {
  easy: { reaction: 1.1, turn: 2, wobble: 0.3, settle: 1.5, delay: 0.4, lead: 0.1, trigger: 0.4, charge: 0.06 },
  medium: { reaction: 0.7, turn: 3, wobble: 0.16, settle: 1, delay: 0.24, lead: 0.5, trigger: 0.6, charge: 0.18 },
  hard: { reaction: 0.35, turn: 5, wobble: 0.08, settle: 0.6, delay: 0.12, lead: 0.9, trigger: 0.85, charge: 0.3 },
};

/** Seconds in which the aim settles on someone new, nearly all the way. */
const SETTLE_TIME = 1.6;
const FIELD_OF_VIEW = 1.9; // radians to either side
const MEMORY = 4; // seconds a bot keeps chasing someone it lost sight of

/** Plays one player. It only sees what a person could and acts through the same commands. */
export class Bot {
  private nav: Nav;
  private skill: SkillNumbers;
  private yaw = 0;
  private pitch = 0;
  private alive = false;

  private enemy: Player | null = null;
  private seenFor = 0;
  private lostFor = Infinity;
  private lastSeen: Vec3 | null = null;
  /** Where the enemy was and how they moved over the last moments, newest last. The aim works from the oldest. */
  private trail: { pos: Vec3; vel: Vec3 }[] = [];

  private path: Step[] = [];
  private goalTimer = 0;
  private stuckFor = 0;
  private wobble = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, timer: 0 };
  private sinceTap = 0;
  private burst = { firing: true, charging: false, timer: 0 };
  private holding = false; // a charge, until there is a good moment to let go
  private strafe = { side: 1, timer: 0 };
  private wantsForm = false;
  private formTimer = 0;
  private pounces = false; // jumps to dive at someone instead of charging along the ground

  constructor(game: Game, private id: number, skill: Skill, private seed: number) {
    this.nav = navFor(game.room);
    this.skill = SKILLS[skill];
  }

  /** The bot's command for the next tick. */
  think(game: Game): Command {
    const me = game.players[this.id]!;
    if (me.health <= 0) {
      this.alive = false;
      return IDLE;
    }
    if (!this.alive) this.reset(me);

    this.look(game, me);
    this.updateTimers();
    const visible = this.enemy !== null && this.lostFor === 0;
    const range = this.enemy ? flat(me.pos, this.enemy.pos) : Infinity;

    this.goalTimer -= TICK;
    if (this.goalTimer <= 0 || !this.path.length) this.chooseGoal(game, me, visible, range);
    const travel = this.follow(me);

    const cmd: Command = { ...IDLE };
    let move = travel.dir;
    cmd.jump = travel.jump;

    // Close enough to fight: circle instead of walking straight in, unless going for health.
    if (visible && !travel.low && !me.inForm && range < 13 && me.health > 35) {
      const to = direction(me.pos, this.enemy!.pos);
      const ideal = me.spell === 'ember' ? 9 : 7;
      const closer = clamp((range - ideal) / 3, -0.7, 0.7);
      move = { x: to.x * closer - to.z * this.strafe.side, z: to.z * closer + to.x * this.strafe.side };
      cmd.jump = this.random() < 0.012 || (!me.grounded && this.random() < 0.03);
    }

    this.chooseForm(me, visible, range, travel.low);
    // The form switch reacts to a press, so let go in between.
    cmd.form = this.wantsForm !== me.inForm && !me.formHeld;

    const aim = visible ? this.aimPoint(me, this.enemy!) : travel.look;
    if (aim) this.turnTowards(me, aim, visible);
    cmd.yaw = this.yaw;
    cmd.pitch = this.pitch;

    if (me.inForm) this.holding = false;
    if (visible && this.seenFor > this.skill.reaction) this.attack(me, cmd, range, aim!);
    else cmd.fire = this.holding;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    cmd.moveX = move.x * cos - move.z * sin;
    cmd.moveY = -move.x * sin - move.z * cos;
    return cmd;
  }

  private reset(me: Player): void {
    this.alive = true;
    this.yaw = me.yaw;
    this.pitch = 0;
    this.enemy = null;
    this.lastSeen = null;
    this.lostFor = Infinity;
    this.path = [];
    this.wantsForm = false;
    this.holding = false;
  }

  private look(game: Game, me: Player): void {
    const eye = eyeOf(me);
    let best: Player | null = null, bestRange = Infinity;
    for (const other of game.players) {
      if (other === me || other.health <= 0) continue;
      const range = flat(me.pos, other.pos);
      const angle = Math.abs(wrap(yawTo(eye, other.pos) - this.yaw));
      // Close footsteps give someone away from any direction.
      if ((angle > FIELD_OF_VIEW && range > 6) || firstSolidHit(eye, centreOf(other), game.room.solids) !== null) continue;
      // Stay on the current opponent unless another is clearly closer.
      const score = other === this.enemy ? range * 0.6 : range;
      if (score < bestRange) {
        best = other;
        bestRange = score;
      }
    }

    // Being shot tells a bot roughly where to look.
    for (const e of game.events) {
      if (e.type === 'hit' && e.victim === this.id && e.by !== this.id && !best && this.lostFor > 0.5) {
        this.lastSeen = { ...game.players[e.by]!.pos };
        this.lostFor = 0.5;
        this.goalTimer = 0;
      }
    }

    if (best) {
      this.seenFor = best === this.enemy ? this.seenFor + TICK : 0;
      if (best !== this.enemy) this.trail = [];
      this.trail.push({ pos: centreOf(best), vel: { ...best.vel } });
      if (this.trail.length > 1 + Math.round(this.skill.delay / TICK)) this.trail.shift();
      if (this.lostFor > 0) this.goalTimer = 0;
      this.enemy = best;
      this.lostFor = 0;
      this.lastSeen = { ...best.pos };
    } else {
      this.lostFor += TICK;
      this.trail = [];
      this.seenFor = Math.max(0, this.seenFor - TICK);
      if (this.enemy && (this.enemy.health <= 0 || this.lostFor > MEMORY)) {
        this.enemy = null;
        this.lastSeen = null;
      }
    }
  }

  private updateTimers(): void {
    const { wobble, burst, strafe, skill } = this;
    if ((wobble.timer -= TICK) <= 0) {
      wobble.timer = 0.2 + this.random() * 0.4;
      wobble.toYaw = (this.random() + this.random() - 1) * skill.wobble;
      wobble.toPitch = (this.random() + this.random() - 1) * skill.wobble * 0.7;
    }
    wobble.yaw += (wobble.toYaw - wobble.yaw) * 0.1;
    wobble.pitch += (wobble.toPitch - wobble.pitch) * 0.1;
    if ((burst.timer -= TICK) <= 0) {
      burst.firing = this.random() < skill.trigger;
      burst.charging = this.random() < skill.charge;
      burst.timer = 0.25 + this.random() * 0.4;
    }
    if ((strafe.timer -= TICK) <= 0) {
      strafe.side = this.random() < 0.5 ? -1 : 1;
      strafe.timer = 0.5 + this.random() * 1.2;
    }
    this.formTimer -= TICK;
  }

  private chooseGoal(game: Game, me: Player, visible: boolean, range: number): void {
    this.goalTimer = visible ? 0.6 : 1.5 + this.random();
    const start = this.nav.nearest(me.pos);
    const go = (pos: Vec3) => {
      const path = findPath(this.nav, start, this.nav.nearest(pos));
      if (path) this.path = path;
      return !!path?.length;
    };
    const closest = (kinds: string[], within: number) =>
      game.pickups
        .filter((p) => p.respawn <= 1 && kinds.includes(p.kind) && wants(me, p.kind) && flat(me.pos, p.pos) < within)
        .sort((a, b) => flat(me.pos, a.pos) - flat(me.pos, b.pos))[0];

    const health = me.health < 45 ? closest(['health'], 40) : me.health < 80 && !visible ? closest(['health'], 12) : undefined;
    if (health && go(health.pos)) return;
    const spell = visible && range < 14 ? undefined : closest(['ray', 'ember', 'bolt'], this.lastSeen ? 8 : 22);
    if (spell && go(spell.pos)) return;
    if (this.lastSeen && flat(me.pos, this.lastSeen) > 1.5 && go(this.lastSeen)) return;
    if (this.path.length && !visible) return;

    // Nothing to do: wander towards someone's part of the arena, so matches keep moving.
    const others = game.players.filter((p) => p !== me && p.health > 0);
    const near = others[Math.floor(this.random() * others.length)]?.pos ?? me.pos;
    for (let tries = 0; tries < 5; tries++) {
      const node = this.nav.nodes[Math.floor(this.random() * this.nav.nodes.length)]!;
      if (flat(node.pos, near) < 14 && go(node.pos)) return;
    }
  }

  /** Where to walk, whether to jump, and what to look at along the current path. */
  private follow(me: Player): { dir: { x: number; z: number }; jump: boolean; low: boolean; look: Vec3 | null } {
    const { nodes } = this.nav;
    while (this.path.length) {
      const step = this.path[0]!;
      const { pos } = nodes[step.node]!;
      if (flat(me.pos, pos) > 0.45 || Math.abs(me.pos.y - pos.y) > 0.8) break;
      this.path.shift();
      this.stuckFor = 0;
    }
    const step = this.path[0];
    if (!step) return { dir: { x: 0, z: 0 }, jump: false, low: false, look: null };

    this.stuckFor += TICK;
    if (this.stuckFor > 1.5) {
      this.path = [];
      this.stuckFor = 0;
      this.goalTimer = 0;
      return { dir: { x: 0, z: 0 }, jump: true, low: false, look: null };
    }
    const node = nodes[step.node]!;
    const ahead = nodes[this.path[Math.min(5, this.path.length - 1)]!.node]!;
    const low = this.path.slice(0, 3).some((s) => nodes[s.node]!.low) || nodes[this.nav.nearest(me.pos)]?.low === true;
    const rise = node.pos.y - me.pos.y;
    // The second press waits until the first jump has nearly run out.
    const jump = step.move === 'jump' && rise > 0.3 && (me.grounded || (me.vel.y < 1.5 && !me.airJumps)) && !me.jumpHeld;
    return {
      dir: direction(me.pos, node.pos),
      jump,
      low,
      look: { x: ahead.pos.x, y: ahead.pos.y + 1.4, z: ahead.pos.z },
    };
  }

  private chooseForm(me: Player, visible: boolean, range: number, low: boolean): void {
    if (low) {
      this.wantsForm = true;
      this.formTimer = 0.3;
      return;
    }
    if (this.formTimer > 0) return;
    this.formTimer = 0.5;
    const { attack } = HUNTERS[me.hunter].form;
    const jumping = this.path.slice(0, 6).some((s) => s.move === 'jump');
    if (attack === 'ram') {
      // A short charge at someone close by, then back to shooting.
      const charge = visible && range < 6 && me.ramCooldown <= 0 && this.random() < this.skill.trigger * 0.45;
      this.wantsForm = charge;
      if (charge) this.formTimer = 0.9;
      this.pounces = charge && range < 3.5 && this.random() < 0.4;
    } else {
      // Skim over long distances, and past anyone who gets very close.
      this.wantsForm = !jumping && ((!visible && this.path.length > 9) || (visible && range < 3 && this.random() < 0.4));
      if (this.wantsForm) this.formTimer = 1;
    }
  }

  private aimPoint(me: Player, enemy: Player): Vec3 {
    const eye = eyeOf(me);
    const { pos, vel } = this.trail[0]!;
    const point = { ...pos };
    const range = Math.hypot(point.x - eye.x, point.y - eye.y, point.z - eye.z);
    if (me.inForm || me.spell === 'ray') return point;
    const speed = me.spell === 'ember' ? EMBER.speed : BOLT.speed;
    const time = range / speed;
    point.x += vel.x * time * this.skill.lead;
    point.z += vel.z * time * this.skill.lead;
    // Embers drop on the way, and work best at the feet.
    if (me.spell === 'ember') point.y += 0.5 * EMBER.gravity * time * time - EMBER.lift * time - enemy.height * 0.3;
    return point;
  }

  private turnTowards(me: Player, point: Vec3, fighting: boolean): void {
    const eye = eyeOf(me);
    // A slow spell that falls as it flies is harder to place than a quick, straight one.
    const shaky = fighting ? (1 + this.skill.settle * Math.exp((-3 * this.seenFor) / SETTLE_TIME)) * (me.spell === 'ember' ? 2.2 : 1) : 0;
    const yaw = wrap(yawTo(eye, point) + this.wobble.yaw * shaky - this.yaw);
    const pitch = Math.atan2(point.y - eye.y, flat(eye, point)) + this.wobble.pitch * shaky - this.pitch;
    const most = this.skill.turn * TICK;
    this.yaw += clamp(yaw * 0.25, -most, most);
    this.pitch = clamp(this.pitch + clamp(pitch * 0.25, -most, most), -1.4, 1.4);
  }

  private attack(me: Player, cmd: Command, range: number, aim: Vec3): void {
    const off = Math.abs(wrap(yawTo(eyeOf(me), aim) - this.yaw));
    if (me.inForm && HUNTERS[me.hunter].form.attack === 'ram') {
      const high = me.pos.y - this.enemy!.pos.y;
      if (me.grounded && this.pounces && me.ramCooldown <= 0) {
        cmd.jump = true;
        return;
      }
      if (!me.grounded && high > 0.9 && me.vel.y < 1.5 && range < high / Math.tan(POUND.aim) + POUND.least.radius) {
        this.pounces = false;
        cmd.pitch = -Math.max(POUND.aim + 0.02, Math.atan2(high, range));
        cmd.fire = off < 0.5;
        return;
      }
    }
    if (me.inForm) {
      cmd.fire = HUNTERS[me.hunter].form.attack === 'ram' ? range < 7 && off < 0.25 : range < 2.5;
      return;
    }
    const spell: SpellId =
      carries(me, 'ray') && range > 9 ? 'ray' : carries(me, 'ember') && range > 3 && range < 16 ? 'ember' : carries(me, 'bolt') ? 'bolt' : me.spell;
    if (spell !== me.spell) cmd.select = spell;
    // Slow spells deserve a careful shot.
    const careful = SPELLS[me.spell].interval > 0.5 ? 0.12 : 0.25;
    const aimed = off < Math.max(careful, 0.6 / Math.max(range, 1));
    const own = me.spell === HUNTERS[me.hunter].spell;
    const chargeable = me.spell === 'bolt' || (me.spell === 'ember' && own);
    if (this.holding && chargeable) {
      // Let go at full strength with a clear aim, but not of a big blast at arm's length.
      const full = me.spell === 'bolt' && own ? me.over >= 1 : me.charge >= 1;
      cmd.fire = !(full && aimed && (me.spell === 'bolt' || range > EMBER.chargedRadius));
      this.holding = cmd.fire;
      return;
    }
    this.holding = false;
    this.sinceTap += TICK;
    const tap = !chargeable || (this.sinceTap >= TAP_TIME && (me.spell === 'bolt' || me.cooldown <= 0));
    cmd.fire = tap && this.burst.firing && aimed;
    if (!cmd.fire) return;
    this.sinceTap = 0;
    this.holding = chargeable && this.burst.charging && range > 5 && range < 18;
  }

  /** Repeatable random numbers, so matches can be replayed in tests. */
  private random(): number {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }
}

const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from: Vec3, to: Vec3) => Math.atan2(from.x - to.x, from.z - to.z);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

function direction(from: Vec3, to: Vec3): { x: number; z: number } {
  const length = flat(from, to) || 1;
  return { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
}

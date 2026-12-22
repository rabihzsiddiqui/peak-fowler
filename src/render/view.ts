import * as THREE from 'three';
import { firstSolidHit } from '../sim/collision';
import { bodySpheres, EYE_HEIGHT, TARGET_RADIUS, TICK, type Game, type Player } from '../sim/game';
import { lookDirection, vec, type Vec3 } from '../sim/vec';
import { CastingArm } from './arm';
import { GOLD, inked, PLAYER_COLOURS, SPELL_COLOURS } from './palette';
import { buildForm, buildHunter, buildPad, buildPickup } from './props';
import { buildScenery } from './scenery';

const VERTICAL_FOV = 68;
const SHOT_POOL = 48;
const SEED_POOL = 12;
const RAY_POOL = 4;
const PUFF_POOL = 24;
const PUFF_TIME = 0.24;
const RAY_TIME = 0.2;
const FORM_SWITCH_TIME = 0.15;
const FORM_CAMERA_DISTANCE = 4.2;
const HAND = new THREE.Vector3(0.22, -0.16, -0.7);
const HAND_BLEND = 0.12; // seconds for a spell to drift from the hand onto its true path

const SLOW_FRAME = 1 / 50;
const SCALES = [1, 0.8, 0.65, 0.5];

interface Avatar {
  hunter: THREE.Group;
  form: THREE.Group;
  shield: THREE.Mesh;
  stride: number;
}

type Glow = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/** Draws the game as seen by player 0. */
export class View {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private world = new THREE.Group();
  private camera = new THREE.PerspectiveCamera(VERTICAL_FOV, 1, 0.05, 400);
  // The arm is drawn in a second pass, so it never pokes through walls.
  private armScene = new THREE.Scene();
  private armCamera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
  private arm = new CastingArm('kestrel');

  private avatars: Avatar[] = [];
  private targets: THREE.Mesh[] = [];
  private pickups: THREE.Group[] = [];
  private pads: THREE.Group[] = [];
  private shots: Glow[] = [];
  private seeds: THREE.Mesh[] = [];
  private rays: { mesh: Glow; age: number }[] = [];
  private puffs: { mesh: Glow; age: number }[] = [];
  private shotOffsets = new Map<number, { offset: THREE.Vector3; age: number }>();

  private formBlend = 0; // 0 in first person, 1 behind the animal form
  private stride = 0;
  private lastPos = vec();
  private time = 0;
  private scale = 0;
  private frameTime = 1 / 60;
  private sinceScale = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    for (const scene of [this.scene, this.armScene]) {
      scene.add(new THREE.HemisphereLight(0xfff1dc, 0x6a5a86, 2));
      const sun = new THREE.DirectionalLight(0xffe6bd, 2);
      sun.position.set(6, 10, 7);
      scene.add(sun);
    }
    this.scene.add(this.world);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Builds everything needed to show a new game. */
  load(game: Game): void {
    this.world.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return;
      object.geometry.dispose();
      object.material.map?.dispose();
      object.material.dispose();
    });
    this.world.clear();
    this.world.add(buildScenery(game.room));

    const add = <T extends THREE.Object3D>(object: T): T => {
      this.world.add(object);
      return object;
    };
    const pool = (size: number, make: () => THREE.Mesh) =>
      Array.from({ length: size }, () => {
        const mesh = add(make());
        mesh.visible = false;
        return mesh as Glow;
      });
    const glow = (geometry: THREE.BufferGeometry) =>
      new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));

    this.avatars = game.players.map((p, i) => {
      const shield = add(glow(new THREE.IcosahedronGeometry(1.1, 1)));
      shield.material.color.set(0xfff6cf);
      shield.material.opacity = 0.3;
      return {
        hunter: add(buildHunter(p.hunter, PLAYER_COLOURS[i]!)),
        form: add(buildForm(p.hunter, PLAYER_COLOURS[i]!)),
        shield,
        stride: 0,
      };
    });
    this.targets = game.targets.map((target) => {
      const mesh = add(inked(new THREE.IcosahedronGeometry(TARGET_RADIUS, 1), 0xb8443f));
      mesh.add(inked(new THREE.TorusGeometry(TARGET_RADIUS * 1.02, 0.05, 5, 16).rotateX(Math.PI / 2), GOLD));
      mesh.position.copy(target.pos);
      return mesh;
    });
    const at = <T extends THREE.Object3D>(object: T, pos: Vec3) => {
      object.position.copy(pos);
      return add(object);
    };
    this.pickups = game.pickups.map((p) => at(buildPickup(p.kind), p.pos));
    this.pads = game.room.pads.map((p) => at(buildPad(), p.pos));

    const ball = new THREE.IcosahedronGeometry(0.1, 1);
    const puff = new THREE.IcosahedronGeometry(0.16, 1);
    const line = new THREE.CylinderGeometry(0.045, 0.045, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.shots = pool(SHOT_POOL, () => glow(ball));
    this.seeds = pool(SEED_POOL, () => inked(new THREE.IcosahedronGeometry(0.18, 0).scale(0.8, 1.2, 0.8), 0x9fcf5a));
    this.rays = pool(RAY_POOL, () => glow(line)).map((mesh) => ({ mesh, age: Infinity }));
    this.puffs = pool(PUFF_POOL, () => glow(puff)).map((mesh) => ({ mesh, age: Infinity }));
    this.shotOffsets.clear();

    this.armScene.remove(this.arm.group);
    this.arm = new CastingArm(game.players[0]!.hunter);
    this.armScene.add(this.arm.group);
    this.formBlend = 0;
    this.lastPos = { ...game.players[0]!.pos };
  }

  resize(): void {
    const width = window.innerWidth, height = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * SCALES[this.scale]!);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = this.armCamera.aspect = width / height;
    // Upright phones would otherwise see a very narrow slice of the arena.
    this.camera.fov = width < height ? 85 : VERTICAL_FOV;
    this.camera.updateProjectionMatrix();
    this.armCamera.updateProjectionMatrix();
  }

  /** Lowers the resolution when frames stay slow, because smooth aiming matters more than sharpness. */
  private adaptResolution(dt: number): void {
    this.frameTime += (dt - this.frameTime) * 0.05;
    this.sinceScale += dt;
    if (this.sinceScale > 2 && this.frameTime > SLOW_FRAME && this.scale < SCALES.length - 1) {
      this.scale++;
      this.sinceScale = 0;
      this.resize();
    }
  }

  get fps(): number {
    return Math.round(1 / this.frameTime);
  }

  /** Shows what happened in a tick. */
  handle(game: Game): void {
    for (const e of game.events) {
      if (e.type === 'fire' && e.by === 0) this.arm.cast(e.spell === 'bolt' ? 0.5 + e.charge * 0.5 : 1);
      if (e.type === 'ray') this.showRay(this.handOf(game.players[e.by]!), e.to);
      if (e.type === 'impact' || e.type === 'hit') this.puff(e.pos, 1, 0xfff3d0);
      if (e.type === 'destroyed') this.puff(e.pos, 6, e.victim === undefined ? GOLD : PLAYER_COLOURS[e.victim]!);
      if (e.type === 'blast') this.puff(e.pos, e.radius / 0.24, SPELL_COLOURS.ember);
      if (e.type === 'form' || e.type === 'spawn') {
        // Your own puff would fill the screen in first person.
        const p = game.players[e.by]!;
        if (e.by !== 0 || p.inForm) this.puff({ ...p.pos, y: p.pos.y + 0.7 }, 5, 0xffffff);
      }
    }
  }

  /** Roughly where a player's casting hand is. Spells start at the eye, and only look as if they leave the hand. */
  private handOf(p: Player): THREE.Vector3 {
    const eye = new THREE.Vector3(p.pos.x, p.pos.y + EYE_HEIGHT, p.pos.z);
    return eye.add(HAND.clone().applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')));
  }

  private showRay(from: THREE.Vector3, to: Vec3): void {
    const ray = this.rays.reduce((a, b) => (b.age > a.age ? b : a));
    const end = new THREE.Vector3().copy(to);
    ray.age = 0;
    ray.mesh.material.color.set(SPELL_COLOURS.ray);
    ray.mesh.position.copy(from);
    ray.mesh.lookAt(end);
    ray.mesh.scale.set(1, 1, from.distanceTo(end));
  }

  private puff(pos: Vec3, size: number, color: number): void {
    const oldest = this.puffs.reduce((a, b) => (b.age > a.age ? b : a));
    oldest.age = 0;
    oldest.mesh.position.copy(pos);
    oldest.mesh.userData.size = size;
    oldest.mesh.material.color.set(color);
  }

  /** Draws the game `alpha` of the way from the previous tick's positions to the latest ones. */
  render(game: Game, previous: Vec3[], alpha: number, yaw: number, pitch: number, dt: number, playing: boolean): void {
    if (playing) this.adaptResolution(dt);
    const step = playing ? dt : 0;
    this.time += step;
    const at = game.players.map((p, i) => new THREE.Vector3().copy(previous[i]!).lerp(new THREE.Vector3().copy(p.pos), alpha));
    const you = game.players[0]!;
    this.placeCamera(game, at[0]!, yaw, pitch, step);
    game.players.forEach((p, i) => this.updateAvatar(p, at[i]!, i === 0 ? yaw : p.yaw, step));

    game.targets.forEach((target, i) => {
      this.targets[i]!.visible = target.health > 0;
      this.targets[i]!.rotation.y += step * 0.6;
    });
    game.pickups.forEach((pickup, i) => {
      const item = this.pickups[i]!.children[0]!;
      item.visible = pickup.respawn <= 0;
      item.rotation.y = this.time * 2;
      item.position.y = 0.62 + Math.sin(this.time * 2.5 + i) * 0.05;
    });
    for (const pad of this.pads) pad.children[1]!.rotation.y = -this.time * 5;
    this.seeds.forEach((mesh, i) => {
      const seed = game.mines[i];
      mesh.visible = !!seed;
      if (!seed) return;
      mesh.position.copy(seed.pos);
      mesh.scale.setScalar(1 + 0.25 * Math.sin(20 / (seed.fuse + 0.3)));
    });
    this.updateShots(game, alpha, step);
    for (const ray of this.rays) {
      ray.age += step;
      ray.mesh.visible = ray.age < RAY_TIME;
      ray.mesh.material.opacity = 1 - ray.age / RAY_TIME;
    }
    for (const puff of this.puffs) {
      puff.age += step;
      puff.mesh.visible = puff.age < PUFF_TIME;
      const t = puff.age / PUFF_TIME;
      puff.mesh.scale.setScalar((0.5 + t) * (puff.mesh.userData.size ?? 1));
      puff.mesh.material.opacity = 0.85 * (1 - t);
    }

    if (you.grounded) this.stride += Math.hypot(at[0]!.x - this.lastPos.x, at[0]!.z - this.lastPos.z);
    this.lastPos = at[0]!;
    this.arm.update(you, this.stride, this.camera.aspect, step);

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (this.formBlend < 0.5 && you.health > 0) {
      this.renderer.clearDepth();
      this.renderer.render(this.armScene, this.armCamera);
    }
  }

  /** First person as a hunter, swinging out behind the body as an animal, and rising above it when defeated. */
  private placeCamera(game: Game, pos: THREE.Vector3, yaw: number, pitch: number, dt: number): void {
    const p = game.players[0]!;
    const outside = p.inForm || p.health <= 0;
    const change = dt / FORM_SWITCH_TIME;
    this.formBlend = Math.min(1, Math.max(0, this.formBlend + (outside ? change : -change)));

    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z);
    if (this.formBlend > 0) {
      const pivot = { x: pos.x, y: pos.y + p.height * 0.8, z: pos.z };
      const dir = lookDirection(yaw, pitch);
      const far = {
        x: pivot.x - dir.x * FORM_CAMERA_DISTANCE,
        y: pivot.y - dir.y * FORM_CAMERA_DISTANCE + 0.9,
        z: pivot.z - dir.z * FORM_CAMERA_DISTANCE,
      };
      const clear = Math.max(0, (firstSolidHit(pivot, far, game.room.solids) ?? 1) - 0.06);
      const behind = new THREE.Vector3().copy(pivot).lerp(new THREE.Vector3().copy(far), clear);
      this.camera.position.lerp(behind, this.formBlend);
    }
    this.camera.updateMatrixWorld();
  }

  private updateAvatar(p: Player, pos: THREE.Vector3, yaw: number, dt: number): void {
    const { hunter, form, shield } = this.avatars[p.id]!;
    const avatar = this.avatars[p.id]!;
    const alive = p.health > 0;
    const you = p.id === 0;
    hunter.visible = alive && !p.inForm && !you;
    form.visible = alive && p.inForm && (!you || this.formBlend > 0.4);
    shield.visible = alive && p.shield > 0 && !you;

    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (p.grounded) avatar.stride += speed * dt;
    const bob = Math.abs(Math.sin(avatar.stride * 1.6)) * 0.07 * Math.min(1, speed / 4);
    if (hunter.visible) {
      hunter.position.copy(pos);
      hunter.position.y += bob;
      hunter.rotation.y = yaw;
      hunter.getObjectByName('arm')!.rotation.x = p.pitch;
      const magic = hunter.getObjectByName('magic') as Glow;
      magic.material.color.set(SPELL_COLOURS[p.spell]);
      magic.scale.setScalar(1 + p.charge * 1.2 + Math.sin(this.time * 20) * 0.08);
    }
    if (form.visible) {
      form.position.copy(pos);
      const sideways = p.vel.x * Math.cos(yaw) - p.vel.z * Math.sin(yaw);
      form.rotation.set(0, yaw, -sideways * 0.04, 'YXZ');
      const flap = Math.sin(this.time * (p.grounded ? 9 : 22)) * (p.grounded ? 0.12 : 0.6);
      const left = form.getObjectByName('left-wing'), right = form.getObjectByName('right-wing');
      if (left && right) {
        left.rotation.z = -flap;
        right.rotation.z = flap;
      } else {
        form.position.y += bob * 1.5;
      }
    }
    if (shield.visible) {
      const spheres = bodySpheres(p);
      shield.position.set(pos.x, pos.y + (spheres.length > 1 ? 0.95 : 0.4), pos.z);
    }
  }

  private updateShots(game: Game, alpha: number, dt: number): void {
    const alive = new Set(game.shots.map((shot) => shot.id));
    for (const id of this.shotOffsets.keys()) if (!alive.has(id)) this.shotOffsets.delete(id);

    this.shots.forEach((mesh, i) => {
      const shot = game.shots[i];
      mesh.visible = !!shot;
      if (!shot) return;
      let start = this.shotOffsets.get(shot.id);
      if (!start) {
        const caster = game.players[shot.owner]!;
        const offset = HAND.clone().applyEuler(new THREE.Euler(caster.pitch, caster.yaw, 0, 'YXZ'));
        this.shotOffsets.set(shot.id, (start = { offset, age: 0 }));
      }
      start.age += dt;
      const velocity = new THREE.Vector3().copy(shot.vel);
      mesh.position
        .copy(shot.pos)
        .addScaledVector(velocity, -TICK * (1 - alpha))
        .addScaledVector(start.offset, Math.max(0, 1 - start.age / HAND_BLEND));
      mesh.lookAt(velocity.add(mesh.position));
      mesh.material.color.set(SPELL_COLOURS[shot.kind]);
      if (shot.kind === 'ember') mesh.scale.setScalar(2.2 + Math.sin(this.time * 40 + i) * 0.3);
      else mesh.scale.set(0.9 + shot.size * 6, 0.9 + shot.size * 6, 3.5 + shot.size * 6);
    });
  }
}

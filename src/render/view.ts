import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HunterId, WeaponId } from '../sim/arsenal';
import { firstSolidHit } from '../sim/collision';
import { EYE_HEIGHT, TARGET_RADIUS, TICK, type Game, type GameEvent, type Player } from '../sim/game';
import type { SolidStyle } from '../sim/room';
import { lookDirection, vec, type Vec3 } from '../sim/vec';
import { solidGeometry } from './geometry';
import { buildCannon, buildForms, buildPickup, HOT, inked, INK, WEAPON_COLOURS } from './models';

const COLOURS: Record<SolidStyle, number> = {
  floor: 0xbfe3cf,
  wall: 0x2f7f86,
  platform: 0xf4e9c9,
  crate: 0xe9b949,
};
const SKY = 0xffd9b8;

const VERTICAL_FOV = 65;
const SHOT_POOL = 24;
const MINE_POOL = 3;
const BEAM_TIME = 0.18;
const FORM_SWITCH_TIME = 0.15;
const FORM_CAMERA_DISTANCE = 4.2;
const SPARK_POOL = 12;
const SPARK_TIME = 0.22;
const MUZZLE = new THREE.Vector3(0.24, -0.2, -0.7);
const MUZZLE_BLEND = 0.12; // seconds for a pulse to drift from the cannon onto its true path

const SLOW_FRAME = 1 / 50;
const SCALES = [1, 0.8, 0.65, 0.5];

export class View {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(VERTICAL_FOV, 1, 0.05, 120);
  // The cannon is drawn in a second pass, so it never pokes through walls.
  private cannonScene = new THREE.Scene();
  private cannonCamera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
  private cannon = buildCannon();
  private forms = buildForms();
  private formBlend = 0; // 0 in first person, 1 behind the movement form

  private targets: THREE.Mesh[] = [];
  private pickups: THREE.Group[] = [];
  private shots: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private mines: THREE.Mesh[] = [];
  private beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    new THREE.MeshBasicMaterial({ color: WEAPON_COLOURS.beam, transparent: true }),
  );
  private beamAge = Infinity;
  private shotOffsets = new Map<number, { offset: THREE.Vector3; age: number }>();
  private sparks: { mesh: THREE.Mesh; age: number }[] = [];

  private recoil = 0;
  private stride = 0;
  private lastPos = vec();
  private scale = 0;
  private frameTime = 1 / 60;
  private sinceScale = 0;

  constructor(canvas: HTMLCanvasElement, game: Game) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(SKY);
    this.camera.rotation.order = 'YXZ';
    this.lastPos = { ...game.player.pos };

    for (const scene of [this.scene, this.cannonScene]) {
      scene.add(new THREE.HemisphereLight(0xfff4e2, 0x3d7f86, 2));
      const sun = new THREE.DirectionalLight(0xffffff, 1.8);
      sun.position.set(4, 10, 7);
      scene.add(sun);
    }
    this.buildRoom(game);
    this.cannon.group.scale.setScalar(0.55);
    this.cannonScene.add(this.cannon.group);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private buildRoom(game: Game): void {
    const { solids } = game.room;
    for (const style of Object.keys(COLOURS) as SolidStyle[]) {
      const parts = solids.filter((s) => s.style === style).map(solidGeometry);
      if (!parts.length) continue;
      const material = new THREE.MeshLambertMaterial({
        color: COLOURS[style],
        polygonOffset: true, // keeps outlines crisp in front of the faces they sit on
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      this.scene.add(new THREE.Mesh(mergeGeometries(parts), material));
    }

    const lines = solids.map((s) => new THREE.EdgesGeometry(solidGeometry(s)));
    this.scene.add(new THREE.LineSegments(mergeGeometries(lines), new THREE.LineBasicMaterial({ color: INK })));

    // Faint floor lines make speed and distance readable.
    const floor = solids.find((s) => s.style === 'floor')!;
    const grid: number[] = [];
    for (let x = floor.min.x + 1; x < floor.max.x; x += 2) grid.push(x, 0.01, floor.min.z, x, 0.01, floor.max.z);
    for (let z = floor.min.z + 1; z < floor.max.z; z += 2) grid.push(floor.min.x, 0.01, z, floor.max.x, 0.01, z);
    const gridGeometry = new THREE.BufferGeometry();
    gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
    this.scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: 0x8cc4ad })));

    const ball = new THREE.IcosahedronGeometry(TARGET_RADIUS, 1);
    for (const target of game.targets) {
      const mesh = inked(ball, HOT);
      mesh.position.copy(target.pos);
      this.targets.push(mesh);
      this.scene.add(mesh);
    }
    for (const pickup of game.pickups) {
      const group = buildPickup(pickup.weapon);
      group.position.copy(pickup.pos);
      this.pickups.push(group);
      this.scene.add(group);
    }
    this.beam.visible = false;
    this.scene.add(this.beam, this.forms.kestrel, this.forms.tusk);

    const ballShot = new THREE.IcosahedronGeometry(0.1, 1);
    for (let i = 0; i < SHOT_POOL; i++) {
      const mesh = new THREE.Mesh(ballShot, new THREE.MeshBasicMaterial());
      this.shots.push(mesh);
      this.scene.add(mesh);
    }
    for (let i = 0; i < MINE_POOL; i++) {
      const mesh = inked(new THREE.OctahedronGeometry(0.2, 0), HOT);
      this.mines.push(mesh);
      this.scene.add(mesh);
    }
    const spark = new THREE.IcosahedronGeometry(0.16, 1);
    for (let i = 0; i < SPARK_POOL; i++) {
      const mesh = new THREE.Mesh(spark, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      mesh.visible = false;
      this.sparks.push({ mesh, age: Infinity });
      this.scene.add(mesh);
    }
  }

  resize(): void {
    const width = window.innerWidth, height = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * SCALES[this.scale]!);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = this.cannonCamera.aspect = width / height;
    // Upright phones would otherwise see a very narrow slice of the room.
    this.camera.fov = width < height ? 85 : VERTICAL_FOV;
    this.camera.updateProjectionMatrix();
    this.cannonCamera.updateProjectionMatrix();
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
  handle(events: GameEvent[]): void {
    for (const event of events) {
      if (event.type === 'fire') this.recoil = event.weapon === 'pulse' ? 1 + event.charge : 2.2;
      if (event.type === 'beam') this.showBeam(event.from, event.to);
      if (event.type === 'blast') this.spark(event.pos, event.radius / 0.24);
      if (event.type === 'impact' || event.type === 'hit') this.spark(event.pos, 1);
      if (event.type === 'destroyed') this.spark(event.pos, 5);
    }
  }

  private showBeam(from: Vec3, to: Vec3): void {
    const start = new THREE.Vector3().copy(from).add(MUZZLE.clone().applyQuaternion(this.camera.quaternion));
    this.beam.position.copy(start);
    this.beam.lookAt(new THREE.Vector3().copy(to));
    this.beam.scale.set(1, 1, start.distanceTo(new THREE.Vector3().copy(to)));
    this.beamAge = 0;
  }

  private spark(pos: Vec3, size: number): void {
    const oldest = this.sparks.reduce((a, b) => (b.age > a.age ? b : a));
    oldest.age = 0;
    oldest.mesh.position.copy(pos);
    oldest.mesh.userData.size = size;
    (oldest.mesh.material as THREE.MeshBasicMaterial).color.set(size > 1 ? HOT : 0xfff3b0);
  }

  /** Draws the game `alpha` of the way from the previous tick to the latest one. */
  render(game: Game, previous: Vec3, alpha: number, yaw: number, pitch: number, dt: number, playing: boolean): void {
    if (playing) this.adaptResolution(dt);
    const p = game.player;
    const pos = new THREE.Vector3().copy(previous).lerp(new THREE.Vector3().copy(p.pos), alpha);
    this.placeCamera(game, pos, yaw, pitch, dt);

    game.targets.forEach((target, i) => {
      const mesh = this.targets[i]!;
      mesh.visible = target.health > 0;
      mesh.rotation.y += dt * 0.6;
    });
    game.pickups.forEach((pickup, i) => {
      const gem = this.pickups[i]!.children[0]!;
      gem.visible = pickup.respawn <= 0;
      gem.rotation.y += dt * 2;
    });
    this.mines.forEach((mesh, i) => {
      const mine = game.mines[i];
      mesh.visible = !!mine;
      if (!mine) return;
      mesh.position.copy(mine.pos);
      mesh.scale.setScalar(1 + 0.25 * Math.sin(20 / (mine.fuse + 0.3)));
    });
    this.updateShots(game, alpha, dt);
    this.beamAge += dt;
    this.beam.visible = this.beamAge < BEAM_TIME;
    this.beam.material.opacity = 1 - this.beamAge / BEAM_TIME;
    for (const s of this.sparks) {
      s.age += dt;
      s.mesh.visible = s.age < SPARK_TIME;
      const t = s.age / SPARK_TIME;
      s.mesh.scale.setScalar((0.5 + t) * (s.mesh.userData.size ?? 1));
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }

    this.updateCannon(p, pos, dt);

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    if (this.formBlend < 0.5) this.renderer.render(this.cannonScene, this.cannonCamera);
  }

  /** First person as a hunter, swinging out behind the body in a movement form. */
  private placeCamera(game: Game, pos: THREE.Vector3, yaw: number, pitch: number, dt: number): void {
    const p = game.player;
    const change = dt / FORM_SWITCH_TIME;
    this.formBlend = Math.min(1, Math.max(0, this.formBlend + (p.inForm ? change : -change)));

    this.camera.rotation.set(pitch, yaw, 0);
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

    for (const id of Object.keys(this.forms) as HunterId[]) {
      const form = this.forms[id];
      form.visible = id === p.hunter && this.formBlend > 0.4;
      if (!form.visible) continue;
      form.position.copy(pos);
      const sideways = p.vel.x * Math.cos(yaw) - p.vel.z * Math.sin(yaw);
      form.rotation.set(0, yaw, -sideways * 0.04, 'YXZ');
    }
  }

  private updateCannon(p: Player, pos: THREE.Vector3, dt: number): void {
    if (p.grounded) this.stride += Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z);
    this.lastPos = pos;
    this.recoil *= Math.exp(-dt * 14);
    const { group, barrels, arms } = this.cannon;
    for (const id of Object.keys(barrels) as WeaponId[]) barrels[id].visible = id === p.weapon;
    for (const id of Object.keys(arms) as HunterId[]) arms[id].visible = id === p.hunter;
    const shake = p.charge * 0.004;
    group.position.set(
      0.24 * Math.min(1, this.camera.aspect) + Math.sin(this.stride * 1.3) * 0.006 + (Math.random() - 0.5) * shake,
      -0.2 - Math.abs(Math.cos(this.stride * 1.3)) * 0.008 + (Math.random() - 0.5) * shake,
      -0.55 + this.recoil * 0.05 + p.charge * 0.05,
    );
    group.rotation.set(0.05 + this.recoil * 0.05, 0.1, 0);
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
        // Shots really leave from the eye, so they land on the crosshair. Only their look starts at the cannon.
        start = { offset: MUZZLE.clone().applyQuaternion(this.camera.quaternion), age: 0 };
        this.shotOffsets.set(shot.id, start);
      }
      start.age += dt;
      const velocity = new THREE.Vector3().copy(shot.vel);
      mesh.position
        .copy(shot.pos)
        .addScaledVector(velocity, -TICK * (1 - alpha))
        .addScaledVector(start.offset, Math.max(0, 1 - start.age / MUZZLE_BLEND));
      mesh.lookAt(velocity.add(mesh.position));
      mesh.material.color.set(WEAPON_COLOURS[shot.kind]);
      if (shot.kind === 'lob') mesh.scale.setScalar(2);
      else mesh.scale.set(0.9 + shot.size * 6, 0.9 + shot.size * 6, 3.5 + shot.size * 6);
    });
  }
}

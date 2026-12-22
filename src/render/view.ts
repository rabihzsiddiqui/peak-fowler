import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EYE_HEIGHT, TARGET_RADIUS, TICK, type Game, type GameEvent } from '../sim/game';
import type { SolidStyle } from '../sim/room';
import { vec, type Vec3 } from '../sim/vec';
import { solidGeometry } from './geometry';

const COLOURS: Record<SolidStyle, number> = {
  floor: 0xbfe3cf,
  wall: 0x2f7f86,
  platform: 0xf4e9c9,
  crate: 0xe9b949,
};
const INK = 0x0c2a2f;
const HOT = 0xff7043;
const SKY = 0xffd9b8;

const VERTICAL_FOV = 65;
const PULSE_POOL = 16;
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
  private cannon = new THREE.Group();

  private targets: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = [];
  private pulses: THREE.Mesh[] = [];
  private pulseOffsets = new Map<number, { offset: THREE.Vector3; age: number }>();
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
    this.buildCannon();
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
    const ballEdges = new THREE.EdgesGeometry(ball);
    for (const target of game.targets) {
      const mesh = new THREE.Mesh(ball, new THREE.MeshLambertMaterial({ color: HOT, flatShading: true }));
      mesh.position.copy(target.pos);
      mesh.add(new THREE.LineSegments(ballEdges, new THREE.LineBasicMaterial({ color: INK })));
      this.targets.push(mesh);
      this.scene.add(mesh);
    }

    const pulse = new THREE.SphereGeometry(0.09, 8, 6);
    const spark = new THREE.IcosahedronGeometry(0.16, 0);
    for (let i = 0; i < PULSE_POOL; i++) {
      const mesh = new THREE.Mesh(pulse, new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
      mesh.scale.z = 4;
      this.pulses.push(mesh);
      this.scene.add(mesh);
    }
    for (let i = 0; i < SPARK_POOL; i++) {
      const mesh = new THREE.Mesh(spark, new THREE.MeshBasicMaterial({ transparent: true }));
      mesh.visible = false;
      this.sparks.push({ mesh, age: Infinity });
      this.scene.add(mesh);
    }
  }

  private buildCannon(): void {
    const part = (radius: number, end: number, length: number, z: number, color: number) => {
      const geometry = new THREE.CylinderGeometry(end, radius, length, 8).rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
      mesh.position.z = z;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 20), new THREE.LineBasicMaterial({ color: INK })));
      this.cannon.add(mesh);
    };
    part(0.13, 0.12, 0.5, -0.15, 0x2f7f86);
    part(0.14, 0.14, 0.09, -0.42, HOT);
    part(0.11, 0.07, 0.24, -0.58, 0xf4e9c9);
    this.cannon.scale.setScalar(0.55);
    this.cannonScene.add(this.cannon);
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
      if (event.type === 'fire') this.recoil = 1;
      if (event.type === 'impact' || event.type === 'hit') this.spark(event.pos, 1);
      if (event.type === 'destroyed') this.spark(event.pos, 5);
    }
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
    this.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z);
    this.camera.rotation.set(pitch, yaw, 0);
    this.camera.updateMatrixWorld();

    game.targets.forEach((target, i) => {
      const mesh = this.targets[i]!;
      mesh.visible = target.health > 0;
      mesh.rotation.y += dt * 0.6;
    });
    this.updatePulses(game, alpha, dt);
    for (const s of this.sparks) {
      s.age += dt;
      s.mesh.visible = s.age < SPARK_TIME;
      const t = s.age / SPARK_TIME;
      s.mesh.scale.setScalar((0.5 + t) * (s.mesh.userData.size ?? 1));
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }

    if (p.grounded) this.stride += Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z);
    this.lastPos = pos;
    this.recoil *= Math.exp(-dt * 18);
    this.cannon.position.set(
      0.24 * Math.min(1, this.camera.aspect) + Math.sin(this.stride * 1.3) * 0.006,
      -0.2 - Math.abs(Math.cos(this.stride * 1.3)) * 0.008,
      -0.55 + this.recoil * 0.06,
    );
    this.cannon.rotation.set(0.05 + this.recoil * 0.05, 0.1, 0);

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.cannonScene, this.cannonCamera);
  }

  private updatePulses(game: Game, alpha: number, dt: number): void {
    const alive = new Set(game.pulses.map((pulse) => pulse.id));
    for (const id of this.pulseOffsets.keys()) if (!alive.has(id)) this.pulseOffsets.delete(id);

    this.pulses.forEach((mesh, i) => {
      const pulse = game.pulses[i];
      mesh.visible = !!pulse;
      if (!pulse) return;
      let start = this.pulseOffsets.get(pulse.id);
      if (!start) {
        // Pulses really leave from the eye, so shots land on the crosshair. Only their look starts at the cannon.
        start = { offset: MUZZLE.clone().applyQuaternion(this.camera.quaternion), age: 0 };
        this.pulseOffsets.set(pulse.id, start);
      }
      start.age += dt;
      const velocity = new THREE.Vector3().copy(pulse.vel);
      mesh.position
        .copy(pulse.pos)
        .addScaledVector(velocity, -TICK * (1 - alpha))
        .addScaledVector(start.offset, Math.max(0, 1 - start.age / MUZZLE_BLEND));
      mesh.lookAt(velocity.add(mesh.position));
    });
  }
}

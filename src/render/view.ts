import * as THREE from 'three';
import { EMBER, HUNTERS, MINE, RAM, type HunterId } from '../sim/arsenal';
import { firstSolidHit, spaceAround } from '../sim/collision';
import { bodySpheres, eyeOf, EYE_HEIGHT, MAX_HEALTH, STAND_HEIGHT, TARGET_RADIUS, TICK, type Game, type GameEvent, type Player, type Shot } from '../sim/game';
import { lookDirection, vec, type Vec3 } from '../sim/vec';
import type { Solid, Theme } from '../sim/room';
import { screenSize } from '../screen';
import type { Graphics } from '../settings';
import { CastingArm } from './arm';
import { Beam } from './beam';
import { Bolts } from './bolts';
import { Blooms } from './bloom';
import { Carry } from './carry';
import { advance, animalShows, ease, hunterShows, newChange, untilHunter, type Change } from './change';
import { CREEPING } from './crackleBeam';
import { CRACKLING } from './crackleBolts';
import type { DebugCamera } from './debugCamera';
import { discard } from './discard';
import { CRUMBLE, Downfalls, Fall, GOLD_LIGHT, SHAFT_AT } from './downfall';
import type { Heard } from './expression';
import { type Figure, openHand } from './figure';
import { Dust } from './dust';
import { groundOf, Shockwaves } from './shockwave';
import { Eruptions, faceNear } from './eruption';
import { Fireballs } from './fireball';
import type { Reached } from './fixtures';
import { Flurry } from './flurry';
import { Bird } from './bird';
import { Boar } from './boar';
import { Hero } from './hero';
import { FIRELIGHT, GOLD, magicColour, OVERCHARGED, RIM, skinOf, SPELL_COLOURS } from './palette';
import { forceOf, RELEASE, releaseOf } from './flick';
import { LOB } from './lob';
import { NightAir } from './mist';
import { growTogether } from './morph';
import { looksDown } from './ownView';
import { buildPickup, buildTarget } from './props';
import { buildScenery, type Scenery } from './scenery';
import { buildStands, type Stands } from './stands';
import { Shimmer } from './shimmer';
import { LAYERS, reveal, Sight, watch } from './sight';
import { reflections, SKIES } from './sky';
import { Sparks, type Spray } from './sparks';
import { castShade, heldBy } from './silhouette';
import { chargeLight, flightLight, heldLight, landingLight, RAY_LIGHT, seedBurst, seedLight, type Shine, SpellLights, YOURS } from './spellLight';
import { Splashes } from './splash';
import { Stirring } from './stirring';
import { stairsBy } from './treads';
import { Tusk } from './tusk';
import { nextGust, Wind } from './wind';
import { WARD_LIGHT, wardOf } from './ward';
import { World } from './world';

const VERTICAL_FOV = 68;
const TALLEST_FOV = 85; // on narrow screens, which get it to see 90 degrees from side to side for as long as they can
const RAY_POOL = 4;
const PUFF_POOL = 24;
const PUFF_TIME = 0.24;
/**
 * The way between your eyes and the place behind your animal: the least seconds it takes out and back, how far the change
 * back has to be before the view sets off, how long after it the view arrives, and how much wider it gets, in degrees.
 */
const FLIGHT = { out: 0.42, back: 0.34, from: 0.55, after: 0.07, wide: 17 };
/** Metres behind the eyes where the back of the head is. Any closer, and the view is inside it. */
const HEAD: Record<HunterId, number> = { kestrel: 0.3, tusk: 0.38 };
/** Metres that your body keeps behind your eyes when you look down at it, so that the neck stays out of view. */
const BACK: Record<HunterId, number> = { kestrel: 0.14, tusk: 0.17 };
const FORM_CAMERA_DISTANCE = 4.2;
const HAND_DEPTH = 0.62; // how far in front of the eye spells appear in first person, in metres
const JOIN_DISTANCE = 9; // metres for a spell to drift from the hand onto its true path
const PORTRAIT_FOV = 34;
const PORTRAIT_DISTANCE = 3.9;
const PORTRAIT_TURN = 0.35; // a little to one side, in radians
const PORTRAIT_MIDDLE = 0.54; // the height the camera looks at, as a share of theirs
const PORTRAIT_WIDTH = 0.62; // how wide they stand, compared to their height
const PORTRAIT_FILL = 0.94; // share of the room in the menu that they take up
const LEAST_PORTRAIT = 300; // pixels

const FIRE = 0xff8422; // Ember's colour, deeper so that it stays warm where flames overlap
const GLITTER: Spray = { color: OVERCHARGED, spread: 0.16, speed: 1.1, life: 0.45, size: 0.06, weight: 1 };
/** What a charged one of Tusk's spits out on its way. */
const CRACKS: Spray = { color: SPELL_COLOURS.bolt, spread: 0.12, speed: 2.6, life: 0.4, size: 0.055, weight: 5 };
const BURST: Spray = { color: OVERCHARGED, spread: 0.2, speed: 9, life: 0.6, size: 0.2, weight: 5 };
const FLAME: Spray = { color: FIRE, spread: 0.5, speed: 0.4, life: 0.5, size: 0.27, weight: -6 };
/** Embers that fly off as the fire in Tusk's hand is ready. The ones that it spits all the while are part of the flame. */
const CINDER: Spray = { color: FIRE, spread: 0.06, speed: 3, life: 0.6, size: 0.04, weight: 3 };
const FIREBALL: Spray = { color: FIRE, spread: 1.4, speed: 7, life: 0.8, size: 0.42, weight: -2 };
/** Where a Bolt or a Ray lands: how far its light flies in metres for a quick one on a wall and on a hunter, from no charge to a full one and for a gold one, and for a Ray, and the motes it leaves. */
const SPLASH = { quick: 0.36, struck: 0.24, least: 0.35, full: 1.15, gold: 1.6, ray: 0.7 };
const SPRINKLE: Spray = { color: SPELL_COLOURS.bolt, spread: 0.1, speed: 6, life: 0.75, size: 0.13, weight: 3 };
/** Light thrown back from where Ray strikes. */
const GLINT: Spray = { color: SPELL_COLOURS.ray, spread: 0.05, speed: 4.5, life: 0.4, size: 0.12, weight: 2 };
/** Motes that hang in the air after one of the bird's seeds bursts. */
const STARDUST: Spray = { color: 0xffffff, spread: 0.3, speed: 6.5, life: 1.2, size: 0.13, weight: -0.7 };
/** Pieces of a defeated body, rising as light. */
const ASH: Spray = { color: 0xffffff, spread: 0.34, speed: 0.8, life: 1.1, size: 0.12, weight: -2.6 };
/** Light that a jump in the air leaves behind, falling away under the feet. */
const KICKED: Spray = { color: 0xffffff, spread: 0.3, speed: 1.8, life: 0.5, size: 0.16, weight: 5 };
/** Motes that rise from someone who can't be hurt yet, and what flies off as they give that up. */
const WARDED: Spray = { color: WARD_LIGHT, spread: 0.36, speed: 0.4, life: 0.7, size: 0.1, weight: -2.4 };
const SHED: Spray = { color: WARD_LIGHT, spread: 0.35, speed: 3.4, life: 0.4, size: 0.13, weight: 0 };
/** One big light that is gone in a moment. */
const FLASH: Spray = { color: 0xffffff, spread: 0, speed: 0, life: 0.3, size: 5, weight: 0 };

/** How far a blast shakes the view, as a multiple of its size, and by how much: metres, radians and how fast it settles. */
const QUAKE = { reach: 3.2, shift: 0.035, tilt: 0.022, fade: 6 };

/** The boar's blow shakes the view harder, for him and for whoever he hits. Others feel it up to this many metres away. */
const THUD = { shake: 1.7, others: 0.8, reach: 9 };
/** His shockwave: how much a weak one and a strong one shake his own view, and how far away others feel it, as a multiple of its reach. */
const SHOCK = { weak: 0.8, strong: 1.7, reach: 2.6 };
/** What flies off where the boar hits, besides dust and earth: a glint that is gone at once, and grit thrown on ahead of him. */
const JOLT: Spray = { color: 0xffc890, spread: 0, speed: 0, life: 0.13, size: 1.5, weight: 0 };
const GRIT: Spray = { color: 0xffb066, spread: 0.3, speed: 7, life: 0.45, size: 0.1, weight: 9 };
/** The boar's dash: degrees that the view widens by, and how fast that comes and goes. The wind is gone well before the view has settled. */
const DASH = { wide: 11, rise: 26, fall: 5.5 };

const SLOW_FRAME = 1 / 50;
const SCALES = [1, 0.8, 0.65, 0.5];
/** The share of the screen's own resolution that each setting starts from. */
const SHARPNESS: Record<Graphics['resolution'], number> = { low: 0.6, medium: 0.8, high: 1 };
const MIST: Record<Graphics['mist'], number> = { off: 0, light: 0.13, full: 0.26, interactive: 0.8 };

interface Avatar {
  hunter: Figure;
  form: Figure;
  /** Seconds left of the light that keeps them from harm, as it was in the last frame. */
  shield: number;
  stride: number;
  /** Seconds since they threw Ember. */
  lobbed: number;
  /** A charged Bolt that has been cast but is still in the hand, as it winds up. `left` is in seconds. */
  loosing: { left: number; charge: number; over: number };
  change: Change;
  /** The light that the spell in their hand casts on the arena, how much of it your own hand gets, and how far it is charged. It follows the spell a moment late, so it never jumps. */
  gleam: { light: Required<Shine>; hand: number; charge: number; color: THREE.Color };
  /** Set from the final blow until they come back. */
  fall?: Fall;
}

type Glow = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/** Draws the game as seen by player 0. */
export class View {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private world = new World();
  private camera = new THREE.PerspectiveCamera(VERTICAL_FOV, 1, 0.05, 400);
  // The arm is drawn in a second pass, so it never pokes through walls.
  private armScene = new THREE.Scene();
  private armCamera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
  private arm!: CastingArm;

  private avatars: Avatar[] = [];
  private targets: THREE.Mesh[] = [];
  private pickups: THREE.Group[] = [];
  private stands!: Stands;
  /** The sun or the moon, for the world and for your own arm. Only the first casts shadows. */
  private sunlight: THREE.DirectionalLight[] = [];
  private skyGlow: THREE.HemisphereLight[] = [];
  private fill = new THREE.DirectionalLight();
  private air = new NightAir();
  private stirring = new Stirring();
  private spellLights = new SpellLights();
  private shimmer = new Shimmer();
  private theme: Theme = 'castle';
  private reflections = new Map<Theme, THREE.Texture>();
  private scenery!: Scenery;
  private blooms!: Blooms;
  private eruptions!: Eruptions;
  private bolts!: Record<HunterId, Bolts>;
  private fireballs!: Fireballs;
  private splashes!: Splashes;
  private downfalls!: Downfalls;
  private rays!: Record<HunterId, Beam[]>;
  private puffs: { mesh: Glow; age: number }[] = [];
  private flurry!: Flurry;
  private sparks!: Sparks;
  private dust!: Dust;
  private shockwaves!: Shockwaves;
  /** Where each shot in the air left its caster's hand, where it really was then, and the seconds until it is let go, which are less than 0 from then on. */
  private launches = new Map<number, { hand: THREE.Vector3; start: THREE.Vector3; held: number }>();
  /** `struck` is what a Ray has hit, if anything: someone, or something else. */
  private rayCasts: { by: number; to: Vec3; struck?: 'body' | 'thing' }[] = [];

  /** Shows your hunter standing still, facing the camera, in place of the game. For the menu. */
  showcase = false;
  /** Where the menu leaves room for them, if it says so. */
  private stage?: DOMRect;
  /** What can be heard from a player right now that moves their mouth. */
  heard: (player: number) => Heard = () => ({});
  /** Whether everything in this game has been drawn once. */
  rehearsed = false;
  private posing = false; // whether the last frame was drawn that way
  private sight!: Sight;
  /** Every flight of stairs in the arena. */
  private flights: Solid[] = [];
  private frame = 0;
  private outside = false; // whether your own hunter is in view
  private downcast = false; // whether you see your own body, looking down at it
  private fov = VERTICAL_FOV;
  private formBlend = 0; // 0 in first person, 1 behind the animal form
  private landing = FLIGHT.back; // seconds for the way back into your eyes
  private away = 0; // metres from your eyes to the view
  private inside = true; // whether the view is inside your hunter's head
  private through = 0; // how much the view is passing through your eyes
  private lowered = 0; // how far the hand has sunk out of view, from 0 to 1
  private carry!: Carry; // how your body carries the hand and the view along
  private time = 0;
  private quake = 0; // how hard the ground shakes, from 0 to 1
  private wind = new Wind();
  private rush = 0; // how much your boar's dash widens the view, from 0 to 1
  private gust = 0; // how hard its wind blows, from 0 to 1
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private scale = 0;
  private frameTime = 1 / 60;
  private sinceScale = 0;

  constructor(canvas: HTMLCanvasElement, private debug: DebugCamera, private graphics: Graphics) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.fog = this.air;
    for (const scene of [this.scene, this.armScene]) {
      scene.environmentIntensity = 0.8;
      const glow = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight();
      this.skyGlow.push(glow);
      this.sunlight.push(sun);
      scene.add(glow, sun);
    }
    const { shadow } = this.sunlight[0]!;
    shadow.bias = -0.0006;
    shadow.normalBias = 0.03;
    Object.assign(shadow.camera, { near: 10, far: 110 });
    shadow.camera.layers.enable(LAYERS.shade);
    watch(this.camera);
    this.fill.position.set(-8, 5, 12);
    this.scene.add(this.fill);
    // A little warmth keeps skin and gold from going grey.
    const armWarmth = new THREE.DirectionalLight(0xffd9c4, 1.5);
    armWarmth.position.set(-3, 5, 6);
    this.armScene.add(armWarmth);
    this.scene.add(this.world, this.wind.mesh, this.shimmer.mesh);
    // By then everyone's limbs are in place for this frame.
    this.scene.onBeforeRender = () => this.shade();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Follows a change of the graphics settings, also in the middle of a game. */
  adjust(graphics: Graphics): void {
    this.graphics = graphics;
    this.rehearsed = false;
    this.scale = 0;
    this.sinceScale = 0;
    this.applyLight();
    this.scenery.adjust(graphics);
    this.stirring.adjust(graphics);
    this.resize();
  }

  /** Sets the time of day, as far as the graphics settings allow. */
  private applyLight(): void {
    const { shadows, mist, reflections: mirrored } = this.graphics;
    const { from, light, glow, fill, haze, rim } = SKIES[this.theme];
    RIM.value.setRGB(...rim);
    this.air.color.set(haze.color);
    this.air.haze = haze.thickness;
    this.air.mist = MIST[mist];
    this.spellLights.on = this.graphics.spellLight === 'on';
    this.shimmer.on = this.graphics.shimmer === 'on';
    if (mirrored === 'on' && !this.reflections.has(this.theme)) this.reflections.set(this.theme, reflections(this.renderer, this.theme));
    for (const scene of [this.scene, this.armScene]) scene.environment = mirrored === 'on' ? this.reflections.get(this.theme)! : null;
    for (const sky of this.skyGlow) {
      sky.color.set(glow.above);
      sky.groundColor.set(glow.below);
      // Without reflections their share of the light has to come from somewhere else.
      sky.intensity = mirrored === 'on' ? glow.strength : glow.alone;
    }
    for (const sun of this.sunlight) {
      sun.color.set(light.color);
      sun.intensity = light.strength;
      sun.position.copy(from).setLength(60);
    }
    this.fill.color.set(fill.color);
    this.fill.intensity = fill.strength;
    const sun = this.sunlight[0]!, { shadow } = sun;
    const size = shadows === 'sharp' ? 2048 : 1024;
    sun.castShadow = shadows !== 'off';
    if (shadow.mapSize.x === size) return;
    shadow.mapSize.set(size, size);
    shadow.map?.dispose();
    shadow.map = null;
  }

  /** Builds everything needed to show a new game. */
  load(game: Game): void {
    const old = this.world.children.slice();
    this.world.clear();
    this.rehearsed = false;
    this.theme = game.room.theme;
    this.applyLight();
    this.sight = new Sight(game.room, SKIES[this.theme].from.clone().normalize());
    const reached: Reached = (box) => this.sight.reaches(box);
    this.scenery = buildScenery(game.room, reached);
    this.scenery.adjust(this.graphics);
    this.world.add(this.scenery.group);
    this.stirring.enter(game.room);
    this.stirring.adjust(this.graphics);
    this.flights = game.room.solids.filter((s) => s.rise);
    // Anything outside the shadows' reach would be lit through the walls.
    const { max } = game.room.solids.find((s) => s.style === 'floor')!;
    const reach = Math.hypot(max.x, max.z) + 1;
    const { camera } = this.sunlight[0]!.shadow;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    camera.updateProjectionMatrix();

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
      new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));

    // Clear in the middle and bright around the edge, so a blast never hides what it hits.
    const bubble = (geometry: THREE.BufferGeometry) => {
      const mesh = glow(geometry);
      mesh.material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vFacing;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvFacing = abs(dot(normalize(normalMatrix * normal), normalize(mvPosition.xyz)));');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vFacing;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= mix(1.0, 0.25, smoothstep(0.05, 0.75, vFacing));');
      };
      return mesh;
    };

    this.avatars = game.players.map((p) => {
      const skin = skinOf(p);
      const [hunter, form]: [Figure, Figure] = p.hunter === 'tusk' ? [new Tusk(skin), new Boar(skin)] : [new Hero(skin.dye), new Bird(skin.dye)];
      add(hunter.group);
      add(form.group);
      return { hunter, form, shield: 0, stride: 0, lobbed: Infinity, loosing: { left: 0, charge: 0, over: 0 }, gleam: { light: { strength: 0, reach: 1, soft: 1 }, hand: 0, charge: 0, color: new THREE.Color() }, change: { ...newChange(), amount: p.inForm ? 1 : 0 } };
    });
    this.targets = game.targets.map((target) => {
      const mesh = add(buildTarget(TARGET_RADIUS));
      mesh.position.copy(target.pos);
      return mesh;
    });
    const at = <T extends THREE.Object3D>(object: T, pos: Vec3) => {
      object.position.copy(pos);
      return add(object);
    };
    this.pickups = game.pickups.map((p) => at(buildPickup(p.kind), p.pos));
    this.stands = buildStands(game.room.theme, game.pickups, game.room.pads, reached);
    add(this.stands.group);

    const puff = new THREE.SphereGeometry(0.16, 28, 18);
    this.bolts = { kestrel: new Bolts(JOIN_DISTANCE), tusk: new Bolts(JOIN_DISTANCE, CRACKLING) };
    for (const { mesh } of Object.values(this.bolts)) add(mesh);
    this.blooms = new Blooms(game.players.map(skinOf));
    add(this.blooms.group);
    this.eruptions = new Eruptions(game.room.solids);
    add(this.eruptions.group);
    this.fireballs = new Fireballs(EMBER.gravity, JOIN_DISTANCE);
    add(this.fireballs.mesh);
    this.splashes = new Splashes(game.room.solids);
    add(this.splashes.group);
    this.downfalls = new Downfalls();
    add(this.downfalls.group);
    this.rays = { kestrel: Array.from({ length: RAY_POOL }, () => new Beam()), tusk: Array.from({ length: RAY_POOL }, () => new Beam(CREEPING)) };
    for (const ray of Object.values(this.rays).flat()) add(ray.mesh);
    this.puffs = pool(PUFF_POOL, () => bubble(puff)).map((mesh) => ({ mesh, age: Infinity }));
    this.flurry = new Flurry();
    add(this.flurry.mesh);
    this.sparks = new Sparks();
    add(this.sparks.points);
    this.dust = new Dust();
    add(this.dust.points);
    this.shockwaves = new Shockwaves(game.room.solids);
    add(this.shockwaves.group);
    this.launches.clear();
    this.spellLights.clear();
    this.rayCasts = [];

    if (this.arm) this.armScene.remove(this.arm.group);
    this.arm = new CastingArm(game.players[0]!.hunter, this.avatars[0]!.hunter.sleeve?.());
    this.armScene.add(this.arm.group);
    this.formBlend = this.through = this.lowered = this.rush = this.gust = this.quake = 0;
    this.carry = new Carry(game.players[0]!.hunter);
    // Otherwise the game would pause for a moment whenever something is first seen.
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(this.armScene, this.armCamera);
    // Cleared away last, so that the new game can go on using the same shaders.
    for (const part of old) discard(part);
  }

  /**
   * Draws everything the game can show once, seen or not, so that the graphics card has it all before the match. It is
   * drawn into a corner of the screen, so draw the game again right after.
   */
  rehearse(): void {
    if (this.rehearsed) return;
    this.rehearsed = true;
    const { renderer } = this;
    const size = renderer.getViewport(new THREE.Vector4()), { layers } = this.sunlight[0]!.shadow.camera, shades = layers.mask;
    renderer.setViewport(0, 0, 4, 4);
    layers.enableAll();
    for (const [scene, camera] of [[this.scene, this.camera], [this.armScene, this.armCamera]] as const) {
      const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
      scene.traverse((object) => {
        // A different number of lights would call for different shaders.
        if (!object.visible && !(object instanceof THREE.Light)) hidden.push(object);
        if (object.frustumCulled) culled.push(object);
      });
      for (const object of hidden) object.visible = true;
      for (const object of culled) object.frustumCulled = false;
      camera.layers.enableAll();
      renderer.render(scene, camera);
      watch(camera);
      for (const object of hidden) object.visible = false;
      for (const object of culled) object.frustumCulled = true;
    }
    // Reading a pixel back waits until the graphics card is really done.
    const gl = renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    renderer.setViewport(size);
    layers.mask = shades;
  }

  resize(): void {
    const { width, height } = screenSize();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * SHARPNESS[this.graphics.resolution] * SCALES[this.scale]!);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = this.armCamera.aspect = width / height;
    // Square foldables and upright phones would otherwise see a narrow slice of the arena.
    const wide = 2 * THREE.MathUtils.radToDeg(Math.atan(height / width));
    this.fov = this.camera.fov = this.posing ? PORTRAIT_FOV : THREE.MathUtils.clamp(wide, VERTICAL_FOV, TALLEST_FOV);
    this.compose();
    this.camera.updateProjectionMatrix();
    this.armCamera.updateProjectionMatrix();
  }

  /** Says where the menu leaves room for your hunter, in pixels. Without it, that is the right side of the screen. */
  makeRoom(stage?: DOMRect): void {
    this.stage = stage;
    if (this.posing) this.compose();
  }

  /** Moves the picture so that your hunter stands clear of the menu. */
  private compose(): void {
    const { width, height } = screenSize(), { stage } = this;
    if (!this.posing) this.camera.clearViewOffset();
    else if (!stage) this.camera.setViewOffset(width, height, width < height ? 0 : -width * 0.2, width < height ? height * 0.2 : 0, width, height);
    else {
      // As tall as the room, if that is wide enough. In a low one they are cut off at the hips instead of getting tiny.
      const tall = Math.max(LEAST_PORTRAIT, Math.min(stage.height, stage.width / PORTRAIT_WIDTH)) * PORTRAIT_FILL;
      const scale = tall / (height * STAND_HEIGHT / (2 * PORTRAIT_DISTANCE * Math.tan(THREE.MathUtils.degToRad(PORTRAIT_FOV / 2))));
      const left = stage.x + stage.width / 2, top = stage.y + Math.max(0, stage.height - tall) / 2;
      this.camera.setViewOffset(width * scale, height * scale, (width * scale) / 2 - left, (height * scale) / 2 - top - tall * (1 - PORTRAIT_MIDDLE), width, height);
    }
  }

  /** How far your view has gone over to your animal, from 0 to 1. The HUD changes with it. */
  get beast(): number {
    return ease(this.avatars[0]?.change.amount ?? 0, 0.1, 0.6);
  }

  /** From 0 to 1, how much you are looking through your hunter's own eyes. */
  get within(): number {
    return this.outside ? 0 : 1 - ease(this.away, 0.3, 2.4);
  }

  /** From 0 to 1, how much your view is passing through your eyes, on its way out or back in. */
  get passing(): number {
    return this.outside ? 0 : this.through;
  }

  /** Turns a slope away from the aim into pixels on the screen. */
  get focalLength(): number {
    return screenSize().height / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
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
    this.stirring.handle(game);
    /** Where quick Bolts landed, and what Rays struck. One that strikes you is too close to your eyes for that much light, and only leaves a puff. */
    const clear = (pos: Vec3) => this.outside || new THREE.Vector3().copy(pos).distanceTo(this.camera.position) > 1;
    const quick = new Set(game.events.flatMap((e) => (e.type === 'burst' && !e.charge && clear(e.pos) ? [e.pos] : [])));
    const struck = new Map<Vec3, 'body' | 'thing'>();
    for (const e of game.events) {
      if (e.type !== 'ray' || !clear(e.to)) continue;
      for (const mark of game.events) {
        if (mark.type === 'impact' && mark.pos === e.to) struck.set(e.to, 'thing');
        if (mark.type === 'hit' && mark.pos === e.to) struck.set(e.to, mark.victim === undefined ? 'thing' : 'body');
      }
    }
    for (const e of game.events) {
      if (e.type === 'fire') {
        const avatar = this.avatars[e.by]!, force = e.spell === 'bolt' ? forceOf(e.charge, e.over) : 'quick';
        if (e.by === 0) this.arm.cast(e.spell, e.spell === 'bolt' ? 0.45 + e.charge * 0.55 : 1, force);
        avatar.hunter.cast?.(e.spell, e.charge, force);
        avatar.loosing = { left: force === 'quick' ? 0 : releaseOf(force), charge: e.charge, over: e.over ? 1 : 0 };
        if (e.spell === 'ember') avatar.lobbed = 0;
      }
      if (e.type === 'jump') this.kickAir(game.players[e.by]!);
      // Drawn once this frame's hands are in place.
      if (e.type === 'ray') this.rayCasts.push({ by: e.by, to: e.to, struck: struck.get(e.to) });
      if ((e.type === 'impact' || (e.type === 'hit' && e.victim !== e.by)) && !quick.has(e.pos) && !struck.has(e.pos)) this.puff(e.pos, 1, 0xbfd2ff);
      if (e.type === 'destroyed' && e.victim === undefined) this.puff(e.pos, 6, GOLD);
      else if (e.type === 'destroyed') this.defeat(game.players[e.victim!]!, game.players[e.by]!, new THREE.Vector3().copy(e.pos));
      if (e.type === 'blast' && e.seed) {
        const { deep, light } = skinOf(game.players[e.by]!);
        this.blooms.burst(e.pos, e.radius, e.by);
        this.spellLights.flash(this.clearOf(e.pos, game), deep.clone().lerp(light, 0.5), seedBurst(e.radius));
        this.sparks.spray(1, e.pos, { ...FLASH, color: light.getHex(), size: 3.2 });
        this.sparks.spray(16, e.pos, { ...STARDUST, color: light.getHex() });
        this.sparks.spray(14, e.pos, { ...STARDUST, color: deep.getHex(), size: 0.2 });
      } else if (e.type === 'blast') {
        this.eruptions.burst(e.pos, e.radius, e.burning);
        this.sparks.spray(1, e.pos, { ...FLASH, color: FIRE, size: e.radius * 2.6 });
        if (e.burning) this.sparks.spray(50, e.pos, FIREBALL);
        const away = new THREE.Vector3().copy(e.pos).distanceTo(this.camera.position) / (e.radius * QUAKE.reach);
        this.quake = Math.max(this.quake, Math.max(0, 1 - away) * (e.burning ? 1 : 0.7));
      }
      if (e.type === 'slam') this.slam(e, game);
      if (e.type === 'shock') this.shock(e, game);
      // What sends out his shockwave has stopped him dead, and the wind with him.
      if (e.type === 'shock' && e.by === 0) this.gust = 0;
      // From outside, a flash tells everyone that Tusk's fire is ready. It goes along with him, so that he never runs through it.
      if (e.type === 'charged' && e.spell === 'ember' && (e.by !== 0 || this.outside)) {
        const hand = this.avatars[e.by]!.hunter.focus!.getWorldPosition(new THREE.Vector3()), along = game.players[e.by]!.vel;
        this.sparks.spray(1, hand, { ...FLASH, color: FIRE, size: 1.6, along });
        this.sparks.spray(24, hand, { ...CINDER, along });
      }
      if (e.type === 'burst') this.bolts[game.players[e.by]!.hunter].land(e.pos);
      if (e.type === 'burst') this.spellLights.flash(e.body ? e.pos : this.clearOf(e.pos, game, eyeOf(game.players[e.by]!)), e.over ? OVERCHARGED : SPELL_COLOURS.bolt, landingLight(e));
      if (e.type === 'burst' && quick.has(e.pos)) {
        this.splashes.burst(e.pos, eyeOf(game.players[e.by]!), e.body ? SPLASH.struck : SPLASH.quick, SPELL_COLOURS.bolt, e.body, { quick: true, wild: game.players[e.by]!.hunter === 'tusk' });
        this.sparks.spray(3, e.pos, { ...SPRINKLE, speed: 2.4, life: 0.4, size: 0.09 });
      } else if (e.type === 'burst' && e.charge) {
        const color = e.over ? OVERCHARGED : SPELL_COLOURS.bolt, size = e.over ? SPLASH.gold : THREE.MathUtils.lerp(SPLASH.least, SPLASH.full, e.charge);
        this.splashes.burst(e.pos, eyeOf(game.players[e.by]!), size, color, e.body, { wild: game.players[e.by]!.hunter === 'tusk' });
        if (!e.over) this.sparks.spray(Math.round(6 + 16 * e.charge), e.pos, { ...SPRINKLE, speed: 3 + 3 * e.charge });
      }
      if (e.type === 'burst' && e.over) {
        this.puff(e.pos, 5, OVERCHARGED);
        this.sparks.spray(45, e.pos, BURST);
        this.sparks.spray(1, e.pos, { ...FLASH, color: OVERCHARGED });
      }
      if (e.type === 'spawn') {
        // Your own flash would fill the screen in first person.
        const p = game.players[e.by]!, avatar = this.avatars[e.by]!;
        avatar.fall = undefined;
        avatar.change = newChange();
        if (e.by !== 0 || this.outside) this.sparks.spray(1, { ...p.pos, y: p.pos.y + 0.9 }, { ...FLASH, color: WARD_LIGHT, size: 3.4 });
      }
    }
  }

  /**
   * A player as their hands show them. The last Ember is thrown to the end before the hand turns to the next spell, and
   * a charged Bolt glows in the hand until it lets go.
   */
  private seenAs(p: Player): Player {
    const { left, charge, over } = this.avatars[p.id]!.loosing;
    if (left > 0 && p.spell === 'bolt') return { ...p, charge, over };
    return p.spell !== 'ember' && this.avatars[p.id]!.lobbed < LOB.through ? { ...p, spell: 'ember', charge: 0, over: 0 } : p;
  }

  /** Begins someone's fall, from the place where the final blow landed. */
  private defeat(p: Player, by: Player, wound: THREE.Vector3): void {
    const push = new THREE.Vector3().subVectors(p.pos, by.pos).setY(0);
    this.avatars[p.id]!.fall = new Fall(wound, push.normalize());
    const color = lightOf(p), yours = by.id === 0 && p.id !== 0;
    this.downfalls.show(new THREE.Vector3().copy(p.pos), wound, yours, color);
    this.sparks.spray(1, wound, { ...FLASH, color: yours ? GOLD_LIGHT : color, size: 4 });
    this.sparks.spray(18, wound, { ...BURST, color: yours ? GOLD_LIGHT : color, size: 0.14 });
  }

  /** Light rises from a falling body, and as the last of it goes, feathers or earth fly from where it stood. */
  private scatterFall(p: Player, fall: Fall, dt: number): void {
    const before = fall.age, color = lightOf(p);
    fall.age += dt;
    if (before < CRUMBLE) {
      for (const { pos } of bodySpheres(p)) {
        this.sparks.spray(often(38, dt), pos, { ...ASH, color });
        this.sparks.spray(often(14, dt), pos, { ...ASH, size: 0.08 });
      }
    }
    if (before >= SHAFT_AT || fall.age < SHAFT_AT) return;
    const middle = new THREE.Vector3().copy(p.pos);
    middle.y += 0.9;
    this.sparks.spray(1, middle, { ...FLASH, color, size: 3.4 });
    this.flurry.burst(middle, p.hunter, new THREE.Vector3(0, 2, 0), skinOf(p).dye);
  }

  /** Where a player's spells appear to come from. The rules start every spell at the eye. */
  private handOf(p: Player): THREE.Vector3 {
    const hand = new THREE.Vector3();
    if (p.id !== 0 || this.outside) return this.avatars[p.id]!.hunter.focus!.getWorldPosition(hand);
    // The arm has its own camera, so find the point in the world that covers the same spot on the screen.
    this.arm.focus(hand).project(this.armCamera).unproject(this.camera);
    return hand.sub(this.camera.position).setLength(HAND_DEPTH).add(this.camera.position);
  }

  /**
   * A place a little off the surface that something landed on, as a light right on a wall would only graze it. It also
   * moves back the way the spell came, which is always clear, even where the surface is hard to tell.
   */
  private clearOf(pos: Vec3, game: Game, cameFrom?: Vec3): THREE.Vector3 {
    const place = new THREE.Vector3().copy(pos), back = new THREE.Vector3();
    if (cameFrom) back.copy(cameFrom).sub(place).setLength(0.35);
    return place.addScaledVector(faceNear(pos, game.room.solids)?.normal ?? UP, 0.45).add(back);
  }

  private showRay(game: Game, by: Player, to: Vec3, struck?: 'body' | 'thing'): void {
    const from = this.handOf(by), mark = this.clearOf(to, game, from);
    this.spellLights.flash(from, SPELL_COLOURS.ray, RAY_LIGHT.beam, mark);
    this.spellLights.flash(mark, SPELL_COLOURS.ray, RAY_LIGHT.mark);
    this.rays[by.hunter].reduce((a, b) => (b.idle > a.idle ? b : a)).show(from, new THREE.Vector3().copy(to), !by.id && !this.outside);
    // Where the light lands, it scatters.
    if (struck) this.splashes.burst(to, from, SPLASH.ray, SPELL_COLOURS.ray, struck === 'body', { spills: false, wild: by.hunter === 'tusk' });
    else this.sparks.spray(1, to, { ...FLASH, color: SPELL_COLOURS.ray, size: 1.6 });
    this.sparks.spray(12, to, GLINT);
  }

  /** A hunter's second jump pushes off from a burst of their light. */
  private kickAir(p: Player): void {
    if (!p.airJumps || p.inForm || (p.id === 0 && !this.outside)) return;
    const color = lightOf(p), feet = { ...p.pos, y: p.pos.y + 0.12 };
    this.sparks.spray(1, feet, { ...FLASH, color, size: 1.5, life: 0.22 });
    this.sparks.spray(14, feet, { ...KICKED, color });
  }

  /** The boar's weight lands on someone: dust bursts open around the blow, earth and grit fly on ahead of him, and the view shakes. */
  private slam({ by, victim, pos, dir }: Extract<GameEvent, { type: 'slam' }>, game: Game): void {
    const at = new THREE.Vector3().copy(pos), ahead = new THREE.Vector3().copy(dir);
    this.dust.burst(pos, dir, game.players[by]!.pos.y);
    this.sparks.spray(1, pos, JOLT);
    this.sparks.spray(22, pos, GRIT, ahead.clone().multiplyScalar(0.8));
    this.flurry.burst(new THREE.Vector3(pos.x, game.players[by]!.pos.y + 0.25, pos.z), 'tusk', ahead.multiplyScalar(14));
    const near = Math.max(0, 1 - at.distanceTo(this.camera.position) / THUD.reach);
    this.quake = Math.max(this.quake, by === 0 || victim === 0 ? THUD.shake : THUD.others * near);
  }

  /** The boar has struck a wall or the ground: it cracks, and a wave of dust runs out from there with earth and grit flying up. */
  private shock({ by, pos, normal, radius, force }: Extract<GameEvent, { type: 'shock' }>, game: Game): void {
    const { solids } = game.room, away = new THREE.Vector3().copy(normal);
    this.shockwaves.burst(pos, normal, radius);
    this.dust.roll(pos, normal, groundOf(pos, normal, solids)?.at.y ?? pos.y, radius, solids);
    const place = new THREE.Vector3().copy(pos).addScaledVector(away, 0.25);
    this.sparks.spray(Math.round(14 + 20 * force), place, GRIT, away.clone().multiplyScalar(0.5));
    for (let i = 0; i < (force > 0.6 ? 2 : 1); i++) this.flurry.burst(place, 'tusk', away.clone().multiplyScalar(8 + 6 * force));
    const strength = THREE.MathUtils.lerp(SHOCK.weak, SHOCK.strong, force);
    const near = Math.max(0, 1 - place.distanceTo(new THREE.Vector3().copy(game.players[0]!.pos)) / (radius * SHOCK.reach));
    this.quake = Math.max(this.quake, strength * (by === 0 ? 1 : near));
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
    const step = playing || this.showcase ? dt : 0;
    this.time += step;
    if (this.posing !== this.showcase) {
      this.posing = this.showcase;
      this.avatars[0]!.change.amount = 0;
      this.formBlend = this.through = this.lowered = 0;
      this.resize();
    }
    const at = game.players.map((p, i) => new THREE.Vector3().copy(previous[i]!).lerp(new THREE.Vector3().copy(p.pos), alpha));
    const you = game.players[0]!;
    this.frame++;
    // Against a wall, or once he has hit someone, there is less wind or none.
    const dashing = !this.showcase && you.inForm && you.health > 0 && you.ramTime > 0 ? Math.min(1, Math.hypot(you.vel.x, you.dive === null ? 0 : you.vel.y, you.vel.z) / RAM.speed) : 0;
    this.rush += (dashing - this.rush) * (1 - Math.exp(-step * (dashing > this.rush ? DASH.rise : DASH.fall)));
    this.gust = nextGust(this.gust, you.ramTime > 0 ? dashing : null, step);
    this.placeCamera(game, at[0]!, yaw, pitch, step);
    this.carry.update({ vel: you.vel, yaw, pitch, grounded: you.grounded, inStep: this.downcast ? this.avatars[0]!.hunter.inStep : undefined }, (this.still.matches ? 0.35 : 1) * (1 - 0.5 * openHand(you.charge)), step);
    if (this.inside && !this.showcase && !this.still.matches) this.sway();
    if (playing && !this.still.matches) this.shake(step);
    this.sight.look(this.camera);
    this.wind.blow(this.showcase ? 0 : this.gust * (this.still.matches ? 0.4 : 1), this.camera.aspect, step);
    if (this.showcase) this.pose(game, you, step);
    else game.players.forEach((p, i) => this.updateAvatar(game, p, at[i]!, i === 0 ? yaw : p.yaw, i === 0 ? pitch : p.pitch, step));

    game.targets.forEach((target, i) => {
      this.targets[i]!.visible = target.health > 0;
      this.targets[i]!.rotation.y += step * 0.6;
    });
    game.pickups.forEach((pickup, i) => {
      const item = this.pickups[i]!;
      item.visible = pickup.respawn <= 0;
      this.stands.light(i, item.visible);
      item.rotation.y = this.time * 2;
      item.position.y = pickup.pos.y + 0.62 + Math.sin(this.time * 2.5 + i) * 0.05;
    });
    this.stands.update(this.time);
    this.blooms.update(step, game.mines, MINE.fuse);
    for (const { owner, pos, fuse } of game.mines) {
      const { deep, light } = skinOf(game.players[owner]!);
      this.spellLights.shine({ ...pos, y: pos.y + 0.45 }, deep.clone().lerp(light, 0.4), seedLight(1 - Math.max(0, fuse) / MINE.fuse));
    }
    this.eruptions.update(step);
    this.shockwaves.update(step);
    this.splashes.update(step);
    this.downfalls.update(step);
    for (const avatar of this.avatars) {
      avatar.lobbed += step;
      avatar.loosing.left -= step;
    }
    this.arm.update(this.seenAs(you), this.carry.now, this.camera.aspect, step);
    // Back in your eyes, the hand comes up into view.
    this.lowered = this.inside ? this.lowered * Math.exp(-step * 13) : 1;
    this.arm.group.position.x += this.lowered * 0.1;
    this.arm.group.position.y -= this.lowered * 0.3;
    for (const { by, to, struck } of this.rayCasts.splice(0)) this.showRay(game, game.players[by]!, to, struck);
    this.updateShots(game, alpha, step);
    if (!this.showcase) for (const p of game.players) this.gleam(game, p, p.id ? p.yaw : yaw, p.id ? p.pitch : pitch, step);
    for (const target of game.targets) if (target.burn) this.sparks.spray(often(50, step), target.pos, FLAME);
    const focal = this.focalLength * this.renderer.getPixelRatio();
    this.sparks.update(step, focal);
    this.dust.update(step, focal);
    this.scenery.update(this.time, this.camera.position);
    this.flurry.update(step, this.camera.position);
    this.stirring.update(game, at, step);
    for (const ray of Object.values(this.rays).flat()) ray.update(step);
    for (const puff of this.puffs) {
      puff.age += step;
      puff.mesh.visible = puff.age < PUFF_TIME;
      const t = puff.age / PUFF_TIME;
      puff.mesh.scale.setScalar((0.5 + t) * (puff.mesh.userData.size ?? 1));
      puff.mesh.material.opacity = 0.85 * (1 - t);
    }

    this.spellLights.update(this.camera, step, game.room.solids);

    const handed = !this.outside && this.inside && you.health > 0;
    this.waver(handed);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (handed) {
      this.spellLights.onHand();
      this.renderer.clearDepth();
      this.renderer.render(this.armScene, this.armCamera);
    }
  }

  /** Has every fire in view bend the light behind it. `handed` is whether your own hand is drawn over the arena. */
  private waver(handed: boolean): void {
    const { shimmer, camera } = this;
    shimmer.strength = this.still.matches ? 0.4 : 1;
    if (handed) this.arm.flame.waver(shimmer, this.armCamera, true);
    for (const { hunter } of this.avatars) if (hunter.group.visible) hunter.flame?.waver(shimmer, camera);
    this.fireballs.waver(shimmer, camera);
    this.eruptions.waver(shimmer, camera);
    shimmer.update(this.time);
  }

  /** Leans the view into a strafe and sinks it on a landing. The middle of the screen stays exactly on your aim. */
  private sway(): void {
    const { camera } = this, { lean, sink } = this.carry.now, much = 1 - this.formBlend;
    camera.position.y += sink * much;
    camera.rotateZ(lean * much);
    camera.updateMatrixWorld();
  }

  /** Rocks the view after a blast close by. It only tilts and shifts, so the middle of the screen stays exactly on your aim. */
  private shake(dt: number): void {
    this.quake *= Math.exp(-dt * QUAKE.fade);
    if (this.quake < 0.01) return;
    const { camera, time } = this, amount = this.quake ** 1.5;
    camera.position.add(new THREE.Vector3(Math.sin(time * 71), Math.sin(time * 83 + 2), 0).multiplyScalar(amount * QUAKE.shift).applyQuaternion(camera.quaternion));
    camera.rotateZ(Math.sin(time * 57) * amount * QUAKE.tilt);
    camera.updateMatrixWorld();
  }

  /** Has your hunter arrive in the menu by changing out of their animal form. */
  introduce(): void {
    this.posing = this.showcase = true;
    this.avatars[0]!.change.amount = 1;
    this.resize();
  }

  /** Stands your hunter on the room's stage, facing the moon and a camera that leaves room for the menu. */
  private pose(game: Game, you: Player, dt: number): void {
    const pos = game.room.stage;
    const height = STAND_HEIGHT * PORTRAIT_MIDDLE;
    // From knee height, so they stand tall against the walls and the sky.
    this.camera.position.set(pos.x, pos.y + 0.45, pos.z - PORTRAIT_DISTANCE);
    this.camera.lookAt(pos.x, pos.y + height, pos.z);
    this.camera.updateMatrixWorld();
    this.outside = true;
    for (const { hunter, form } of this.avatars) hunter.group.visible = form.group.visible = false;
    const still: Player = { ...you, pos, vel: vec(), health: MAX_HEALTH, shield: 0, inForm: false, grounded: true, charge: 0, over: 0, burn: null, spell: HUNTERS[you.hunter].spell };
    this.updateAvatar(game, still, new THREE.Vector3().copy(pos), PORTRAIT_TURN, 0, dt);
    this.gleam(game, still, PORTRAIT_TURN, 0, dt);
  }

  /** First person as a hunter, swinging out behind the body as an animal, and rising above it when defeated. */
  private placeCamera(game: Game, pos: THREE.Vector3, yaw: number, pitch: number, dt: number): void {
    const p = game.players[0]!;
    // Changing back, the camera waits for the hunter to take shape, and gets to their eyes just after they stand there.
    const { change } = this.avatars[0]!, outside = p.inForm || p.health <= 0 || change.amount > FLIGHT.from;
    if (outside) this.landing = Math.max(FLIGHT.back, untilHunter(change, p.hunter) + FLIGHT.after);
    this.formBlend = THREE.MathUtils.clamp(this.formBlend + (outside ? dt / FLIGHT.out : -dt / this.landing), 0, 1);
    // It bursts out of your eyes and settles behind the animal, then falls back into them faster and faster.
    const pulled = 1 - (1 - this.formBlend) ** 2;
    const wider = this.still.matches || this.posing ? 0 : FLIGHT.wide * Math.sin(Math.PI * Math.sqrt(this.formBlend)) + DASH.wide * this.rush;
    if (Math.abs(this.camera.fov - this.fov - wider) > 0.01) {
      this.camera.fov = this.fov + wider;
      this.camera.updateProjectionMatrix();
    }

    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    const eyes = this.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z).clone();
    // Follows the height of the body as it changes, so the view never jumps.
    const height = THREE.MathUtils.lerp(STAND_HEIGHT, HUNTERS[p.hunter].form.height, change.amount);
    this.outside = this.debug.on;
    if (this.debug.on) {
      this.debug.place(this.camera, pos, height, yaw, game.room.solids);
    } else if (this.formBlend > 0) {
      const pivot = { x: pos.x, y: pos.y + height * 0.8, z: pos.z };
      const dir = lookDirection(yaw, pitch);
      const far = {
        x: pivot.x - dir.x * FORM_CAMERA_DISTANCE,
        y: pivot.y - dir.y * FORM_CAMERA_DISTANCE + 0.9,
        z: pivot.z - dir.z * FORM_CAMERA_DISTANCE,
      };
      const clear = Math.max(0, (firstSolidHit(pivot, far, game.room.solids, 'steps') ?? 1) - 0.06);
      const behind = new THREE.Vector3().copy(pivot).lerp(new THREE.Vector3().copy(far), clear);
      // From above the animal, the way back levels out into a straight line through the head, along your gaze.
      const line = new THREE.Vector3().copy(dir).multiplyScalar(-Math.max(0, eyes.clone().sub(behind).dot(dir)));
      this.camera.position.copy(eyes).addScaledVector(line, pulled).addScaledVector(behind.sub(eyes).sub(line), pulled ** 2);
    }
    this.away = this.camera.position.distanceTo(eyes);
    this.inside = this.formBlend < 0.5 && this.away < HEAD[p.hunter];
    const passing = this.formBlend > 0 && this.formBlend < 1 ? 1 - ease(this.away, 0.5, 2) : 0;
    this.through = Math.max(this.through * Math.exp(-dt * 12), Math.min(passing, this.through + dt * 18));
    this.camera.updateMatrixWorld();
  }

  private updateAvatar(game: Game, p: Player, pos: THREE.Vector3, yaw: number, pitch: number, dt: number): void {
    const avatar = this.avatars[p.id]!;
    const { hunter, form, change } = avatar;
    const alive = p.health > 0, { fall } = avatar, stairs = stairsBy(this.flights, pos);
    if (fall) this.scatterFall(p, fall, dt);
    // The body stays as it was at the final blow while it crumbles.
    const shown = alive || (!!fall && !fall.over);
    const drift = new THREE.Vector3().copy(p.vel).applyAxisAngle(UP, -yaw);
    const space = spaceAround(game.room.solids, pos, p.vel, yaw);
    if (alive && advance(change, p.hunter, p.inForm, p.grounded, drift, space, dt)) this.flurry.burst(new THREE.Vector3(pos.x, pos.y + (p.hunter === 'tusk' && p.grounded ? 0.2 : 0.7), pos.z), p.hunter, new THREE.Vector3().copy(p.vel), skinOf(p).dye);
    // You see your own hunter for as long as the camera is outside their head. An animal has to be further from it, and a
    // wall close behind can stop the camera from ever getting that far.
    const own = p.id === 0 && !this.outside, clear = !own || this.camera.position.distanceTo(pos) > 1.2;
    // From inside it, you see the rest of your body as you look down, and your shadow wherever it falls into view.
    const reach = this.camera.fov / 2 - THREE.MathUtils.radToDeg(pitch), inside = own && alive && this.inside, within = inside && looksDown(reach);
    if (p.id === 0) this.downcast = within;
    const shade = inside && !within && this.graphics.shadows !== 'off' && this.sight.shaded(pos);
    hunter.group.visible = shown && (!own || (alive ? !this.inside || within || shade : clear && this.away > 1.1)) && hunterShows(change);
    hunter.own?.look(within ? reach : undefined);
    form.group.visible = shown && clear && animalShows(change);

    // In first person your own flames would hide everything, so the life bar burns instead.
    if (alive && p.burn && (p.id !== 0 || this.outside)) {
      for (const { pos: middle } of bodySpheres(p)) this.sparks.spray(often(60, dt), middle, FLAME);
    }

    const seen = this.sight.of(pos);
    reveal(hunter.group, shade ? 'shade' : seen, within ? hunter.own : undefined);
    reveal(form.group, seen);
    const far = this.camera.position.distanceTo(pos), span = 2 * far * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), near = far < 12 && !shade;
    const billow = (seen === 'seen' || seen === 'bare') && (near || (this.frame + p.id) % 2 === 0);

    if (alive && p.grounded) avatar.stride += Math.hypot(p.vel.x, p.vel.z) * dt;
    const changing = change.amount > 0 && change.amount < 1 && (hunter.group.visible || form.group.visible || own);
    for (const figure of [hunter, form]) {
      // During a change both are posed, because each takes its proportions partly from the other.
      if (!figure.group.visible && !changing) continue;
      figure.group.position.copy(pos);
      // The boar leans by himself.
      figure.group.rotation.set(0, yaw, p.hunter === 'tusk' ? 0 : -drift.x * 0.04 * change.amount, 'YXZ');
      figure.update(alive ? this.seenAs(p) : { ...p, charge: 0, over: 0 }, { time: this.time, dt, stride: avatar.stride, drift, pitch, change, space, span, billow: billow && figure.group.visible, heard: this.heard(p.id), climb: stairs && { stairs, pos, yaw }, within: own && alive ? 1 - ease(this.away, 0.05, 1) : 0 });
      if (!fall) continue;
      fall.carry(figure.group);
      figure.shine.set(fall.shine, fall.gone, new THREE.Vector3().copy(fall.wound).applyMatrix4(this.camera.matrixWorldInverse));
    }
    if (hunter.group.visible || form.group.visible) {
      growTogether(hunter.morph, form.morph, change);
      hunter.settle?.(change);
    }
    if (own && alive && hunter.group.visible) {
      // Fighting stances are lower than your view, and heads bob. Near the camera the body shifts a little, so that it
      // leaves from right between the eyes and goes back in there.
      const gap = EYES.copy(pos).setY(pos.y + EYE_HEIGHT).sub(hunter.eyes!.getWorldPosition(new THREE.Vector3())).clampLength(0, 0.6);
      // Seen from inside, the feet stay on the ground, and the body a little further back.
      const deep = 1 - ease(this.away, 0, HEAD[p.hunter]);
      gap.y *= 1 - deep;
      gap.x += Math.sin(yaw) * BACK[p.hunter] * deep;
      gap.z += Math.cos(yaw) * BACK[p.hunter] * deep;
      hunter.group.position.addScaledVector(gap, (1 - ease(this.away, 0.8, 3)) * (1 - ease(change.amount, 0.1, 0.4)));
    }
    this.ward(p, avatar, pos, dt, inside);
  }

  /** Someone who has just come back is made of light until they can be hurt. */
  private ward(p: Player, avatar: Avatar, pos: THREE.Vector3, dt: number, inside: boolean): void {
    const { hunter, form, change } = avatar, left = p.health > 0 ? p.shield : 0, before = avatar.shield;
    avatar.shield = left;
    const tall = THREE.MathUtils.lerp(STAND_HEIGHT, HUNTERS[p.hunter].form.height, change.amount);
    const feet = pos.clone().applyMatrix4(this.camera.matrixWorldInverse), top = pos.clone().setY(pos.y + tall).applyMatrix4(this.camera.matrixWorldInverse);
    for (const { shine } of [hunter, form]) shine.guard(left, this.time, feet, top);
    if (inside || (!hunter.group.visible && !form.group.visible)) return;
    if (left > 0) {
      // Motes rise from wherever the light still is.
      const { front } = wardOf(left), at = { x: pos.x, y: pos.y + tall * THREE.MathUtils.lerp(front, 1, Math.random()), z: pos.z };
      this.sparks.spray(often(45, dt), at, WARDED);
    } else if (before > 0.05 && p.health > 0) {
      // Attacking gives it up early, and it flies off.
      for (const { pos: middle } of bodySpheres(p)) this.sparks.spray(9, middle, SHED);
    }
  }

  /** Has every body in the arena keep the light of spells off what is behind it. */
  private shade(): void {
    castShade(this.avatars.map(({ hunter, form, change, fall }) => {
      const now = change.amount < 0.5 ? hunter : form;
      return { body: now.morph, solid: now.group.visible ? 1 - (fall?.gone ?? 0) : 0 };
    }), this.spellLights.shown);
  }

  /** The spell in a hand lights up the place around it: a little while it waits there, and much more as it is charged. */
  private gleam(game: Game, p: Player, yaw: number, pitch: number, dt: number): void {
    const { gleam, hunter } = this.avatars[p.id]!, { light, color } = gleam, seen = this.seenAs(p), lit = p.health > 0 && !p.inForm;
    // Through your own eyes it is the spell in your own hand that you see, and not the one in the hand of your body.
    const own = !p.id && this.inside && !this.outside, glow = lit ? (own ? this.arm.glow * (1 - this.lowered) * YOURS : hunter.glow ?? 0) : 0;
    const { strength, reach, soft } = heldLight(seen), soon = 1 - Math.exp(-dt * 14), before = light.strength;
    light.strength += (strength * glow * SKIES[this.theme].spells - before) * soon;
    light.reach += (reach - light.reach) * soon;
    light.soft += (soft - light.soft) * soon;
    gleam.hand += (chargeLight(seen) * Math.min(1, glow) - gleam.hand) * soon;
    gleam.charge += ((seen.spell === 'ray' ? 0 : seen.charge) - gleam.charge) * soon;
    color.lerp(seen.spell === 'ember' ? GLEAM.set(FIRELIGHT) : magicColour(seen, GLEAM), before < 0.1 ? 1 : soon);
    if (light.strength < 0.1) return;

    const hand = own ? this.handOf(p) : hunter.focus!.getWorldPosition(new THREE.Vector3());
    // Someone who stands right in front of a wall can have their hand in it, but the light has to stay out.
    const from = own ? this.camera.position : hunter.group.position.clone().setY(hand.y), wall = firstSolidHit(from, hand, game.room.solids);
    if (wall !== null) hand.lerpVectors(from, hand, Math.max(0, wall - 0.2 / from.distanceTo(hand)));
    // Fire and all of Tusk's magic are restless, and so is any charge. Kestrel's only breathes as it waits.
    const { time } = this, restless = this.still.matches ? 0 : seen.spell === 'ember' || p.hunter === 'tusk' ? 1 : seen.charge;
    const alive = 1 + restless * (0.07 * Math.sin(time * 19 + p.id * 2) + 0.05 * Math.sin(time * 31 + p.id)) + (1 - restless) * 0.05 * Math.sin(time * 2.3 + p.id);
    this.spellLights.shine(hand, color, { ...light, strength: light.strength * alive }, heldBy(yaw, pitch, gleam.charge), own ? gleam.hand * alive : undefined);
  }

  /** Seconds that a shot stays out of sight at first, because the hand hasn't let go of it yet. */
  private holds(shot: Shot): number {
    if (shot.kind === 'ember') return LOB.release;
    const force = forceOf(shot.charge, shot.over);
    return force !== 'quick' ? releaseOf(force) : shot.owner === 0 && !this.outside ? RELEASE : 0;
  }

  private updateShots(game: Game, alpha: number, dt: number): void {
    const flying = new Set(game.shots.map((shot) => shot.id));
    for (const id of this.launches.keys()) if (!flying.has(id)) this.launches.delete(id);

    for (const shot of game.shots) {
      const velocity = new THREE.Vector3().copy(shot.vel);
      const place = new THREE.Vector3().copy(shot.pos).addScaledVector(velocity, -TICK * (1 - alpha));
      let launch = this.launches.get(shot.id);
      if (!launch) this.launches.set(shot.id, (launch = { hand: this.handOf(game.players[shot.owner]!), start: place.clone(), held: this.holds(shot) }));
      const holding = launch.held > 0;
      launch.held -= dt;
      if (holding) {
        launch.hand = this.handOf(game.players[shot.owner]!);
        launch.start = place.clone();
        if (launch.held > 0) continue;
      }

      // Leave from the hand, then join the true path further on.
      const joined = Math.min(1, place.distanceTo(launch.start) / JOIN_DISTANCE);
      // Your own hand would be bleached by a spell that has only just left it.
      const { strength, reach } = flightLight(shot), lit = { strength: strength * (0.35 + 0.65 * Math.min(1, joined * 3)), reach };
      if (shot.kind === 'ember') {
        // It keeps its own curve all the way, so it leaves along the swing of the arm. The rules move it in steps, and this is its speed in between.
        const speed = velocity.setY(velocity.y + EMBER.gravity * TICK * (0.5 - alpha)), aside = launch.hand.clone().sub(launch.start);
        const radius = 0.06 * (0.8 + (1.4 * shot.size) / EMBER.size) * (0.45 + 0.55 * joined);
        this.spellLights.shine(this.fireballs.show(shot.id, { place, speed, start: launch.start, aside, age: -launch.held, radius, heat: shot.burn ? shot.charge : 0, wild: game.players[shot.owner]?.hunter === 'tusk' }), SPELL_COLOURS.ember, lit);
        continue;
      }
      const flown = velocity.clone().multiplyScalar(-TICK * joined), { hunter } = game.players[shot.owner]!;
      const seen = this.bolts[hunter].show(shot.id, { place, start: launch.start, hand: launch.hand, velocity, size: 0.6 + shot.size * 7, charge: shot.charge, over: shot.over, yours: !shot.owner && !this.outside });
      // Right before the eye, motes would be large blobs.
      if (shot.over && joined > 0.3) this.sparks.spray(often(240, dt), seen, GLITTER, flown);
      if (hunter === 'tusk' && shot.charge && joined > 0.3) this.sparks.spray(often(90 * shot.charge, dt), seen, CRACKS, flown);
      this.spellLights.shine(seen, shot.over ? OVERCHARGED : SPELL_COLOURS.bolt, lit);
    }
    for (const bolts of Object.values(this.bolts)) bolts.update(dt);
    this.fireballs.update(dt);
  }
}

/** The light that a defeated body turns into. */
const lightOf = (p: Player) => skinOf(p).light.getHex();

/** How many of something to add this frame, for so many a second. */
const often = (rate: number, dt: number) => Math.floor(rate * dt + Math.random());

const UP = new THREE.Vector3(0, 1, 0);
const EYES = new THREE.Vector3();
const GLEAM = new THREE.Color();

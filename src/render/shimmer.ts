import * as THREE from 'three';
import { noise } from './fire';

/*
 * Hot air bends the light that passes through it, so whatever is behind a fire wavers. Once the arena has been drawn, the
 * parts of the picture around the fires are copied and drawn right back over themselves, a little out of place.
 *
 * Most games do this with a pass over the whole screen in every frame. Here it is only the pixels around each fire, all of
 * them drawn in one go. With no fire in view, or only far away, nothing happens at all.
 */

/** The most hot places at once. Any beyond that go without. */
const MOST = 24;
/** The furthest that anything looks out of place, and the least that is worth drawing, as shares of half the screen's height. */
const FURTHEST = 0.035, LEAST = 0.0015;
/** Nothing closer to the eye than this, in metres, bends what is behind it. */
const CLOSEST = 0.12;

const VERTEX = /* glsl */ `
attribute vec4 line, form; // see Shimmer.add
attribute vec2 own;
uniform float aspect;
varying vec2 at, spot;
varying vec4 push;
void main() {
  vec2 along = line.zw - line.xy;
  float far = length(along), wide = form.x;
  vec2 way = far > 1e-4 ? along / far : vec2(0.0, 1.0);
  vec2 place = mix(line.xy, line.zw, step(0.0, position.y)) + (way * position.y + vec2(way.y, -way.x) * position.x) * wide;
  at = position.xy;
  // The waves are as large as the fire is wide, and go along it.
  spot = vec2(position.x, position.y + step(0.0, position.y) * far / wide);
  push = vec4(form.zw, own);
  gl_Position = vec4(place.x / aspect, place.y, form.y, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D stir, picture;
uniform vec2 pixel;
uniform float clock, tall;
varying vec2 at, spot;
varying vec4 push; // how far the waves reach, how far the ring reaches, how wide the ring is by now, and a number of its own
void main() {
  vec3 slow = texture2D(stir, vec2(spot.x * 0.2 + push.w, spot.y * 0.15 - clock * 0.45)).rgb;
  vec3 fast = texture2D(stir, vec2(spot.x * 0.5 + slow.r * 0.1, spot.y * 0.34 - clock * 1.1 + push.w)).rgb;
  float side = 1.0 - at.x * at.x, r = length(at);
  vec2 off = (slow.rg * 0.8 + fast.gr - 0.9) * push.x * side * side * smoothstep(1.0, 0.35, abs(at.y));
  // The wave of a blast bends it like the edge of a lens.
  off -= at / max(r, 0.01) * push.y * smoothstep(0.2, 0.0, abs(r - push.z));
  gl_FragColor = vec4(texture2D(picture, (gl_FragCoord.xy + off * tall) * pixel).rgb, 1.0);
}`;

/** A part of the screen, from -1 to 1 both ways: left, bottom, right and top. */
export type Box = [number, number, number, number];
const area = ([left, low, right, high]: Box) => (right - left) * (high - low);

/** Puts boxes together where that leaves hardly more to copy than each by itself would. */
export function together(boxes: Box[]): Box[] {
  const out: Box[] = [];
  for (let box of boxes) {
    for (let i = 0; i < out.length; i++) {
      const [a, b, c, d] = out[i]!, both: Box = [Math.min(a, box[0]), Math.min(b, box[1]), Math.max(c, box[2]), Math.max(d, box[3])];
      if (area(both) > (area(out[i]!) + area(box)) * 1.25) continue;
      box = both;
      out.splice(i, 1);
      i = -1;
    }
    out.push(box);
  }
  return out;
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), SIZE = new THREE.Vector2();

export class Shimmer {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Whether the graphics settings ask for it. */
  on = true;
  /** How strong all of it is. */
  strength = 1;
  /** The parts of the screen that waver in this frame. */
  boxes: Box[] = [];
  private adding: Box[] = [];
  private rows: Record<'line' | 'form' | 'own', THREE.InstancedBufferAttribute>;
  private picture?: THREE.FramebufferTexture;

  constructor() {
    const shape = new THREE.InstancedBufferGeometry(), square = new THREE.PlaneGeometry(2, 2);
    shape.setAttribute('position', square.getAttribute('position'));
    shape.setIndex(square.getIndex());
    const row = (name: string, size: number) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(THREE.DynamicDrawUsage);
      shape.setAttribute(name, attribute);
      return attribute;
    };
    this.rows = { line: row('line', 4), form: row('form', 4), own: row('own', 2) };
    shape.instanceCount = 1;
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      uniforms: { stir: { value: noise() }, picture: { value: null }, clock: { value: 0 }, aspect: { value: 1 }, tall: { value: 1 }, pixel: { value: new THREE.Vector2(1, 1) } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, blending: THREE.NoBlending, depthWrite: false,
    }));
    this.mesh.frustumCulled = this.mesh.visible = false;
    // After the arena and the marks on it, and before the fire itself, so that flames keep their clear edges.
    this.mesh.renderOrder = 2.4;
    this.mesh.onBeforeRender = (renderer) => this.copy(renderer);
  }

  /**
   * Hot air from one place to another, for this frame. Sizes are in metres: `wide` is how far it reaches to each side, and
   * `strong` how far out of place things look at most. `ring` adds the wave of a blast, as how far out it is, from 0 to 1,
   * and how strong. `over` is for what is drawn over the arena, as your own hand is.
   */
  add(camera: THREE.PerspectiveCamera, from: THREE.Vector3, to: THREE.Vector3, wide: number, strong: number, { ring, over = false, own = 0 }: { ring?: [out: number, strong: number]; over?: boolean; own?: number } = {}): void {
    if (!this.on || this.adding.length >= MOST) return;
    A.copy(from).applyMatrix4(camera.matrixWorldInverse);
    B.copy(to).applyMatrix4(camera.matrixWorldInverse);
    if (A.z > -CLOSEST && B.z > -CLOSEST) return;
    if (A.z > -CLOSEST) A.lerp(B, (A.z + CLOSEST) / (A.z - B.z));
    if (B.z > -CLOSEST) B.lerp(A, (B.z + CLOSEST) / (B.z - A.z));
    const { elements: e } = camera.projectionMatrix, scale = (e[5]! * -2) / (A.z + B.z), aspect = e[5]! / e[0]!;
    const push = (metres: number) => Math.min(FURTHEST, metres * scale * this.strength);
    const waves = push(strong), wave = ring ? push(ring[1]) : 0;
    if (Math.max(waves, wave) < LEAST) return;
    // Places on the screen, counted in halves of its height.
    const x = (v: THREE.Vector3) => ((e[0]! * v.x + e[8]! * v.z) / -v.z) * aspect, y = (v: THREE.Vector3) => (e[5]! * v.y + e[9]! * v.z) / -v.z;
    const ends = [x(A), y(A), x(B), y(B)] as const, half = Math.min(1.5, wide * scale), long = Math.hypot(ends[2] - ends[0], ends[3] - ends[1]);
    // What is drawn is a rectangle that may be tilted, and its corners reach the furthest.
    const reach = half * (long > 1e-4 ? (Math.abs(ends[2] - ends[0]) + Math.abs(ends[3] - ends[1])) / long : 1) + waves + wave;
    const box: Box = [(Math.min(ends[0], ends[2]) - reach) / aspect, Math.min(ends[1], ends[3]) - reach, (Math.max(ends[0], ends[2]) + reach) / aspect, Math.max(ends[1], ends[3]) + reach];
    if (box[0] > 1 || box[1] > 1 || box[2] < -1 || box[3] < -1) return;
    // As near as its near side, so that the wall behind it doesn't cut it off.
    const near = Math.max(CLOSEST, -A.z - wide), at = this.adding.length;
    this.rows.line.setXYZW(at, ...ends);
    this.rows.form.setXYZW(at, half, over ? -1 : (e[10]! * -near + e[14]!) / near, waves, wave);
    this.rows.own.setXY(at, ring?.[0] ?? 0, own);
    this.mesh.material.uniforms.aspect!.value = aspect;
    this.adding.push(box.map((edge) => THREE.MathUtils.clamp(edge, -1, 1)) as Box);
  }

  /** Call once everything hot has been added, right before drawing. */
  update(time: number): void {
    const { mesh, rows, adding } = this;
    this.boxes = together(adding);
    mesh.visible = adding.length > 0;
    if (!mesh.visible) return;
    mesh.geometry.instanceCount = adding.length;
    for (const attribute of Object.values(rows)) attribute.needsUpdate = true;
    mesh.material.uniforms.clock!.value = time;
    this.adding = [];
  }

  /** Copies the parts of the picture that it needs, as it has been drawn so far. */
  private copy(renderer: THREE.WebGLRenderer): void {
    const { uniforms } = this.mesh.material, { x: width, y: height } = renderer.getDrawingBufferSize(SIZE);
    if (this.picture?.image.width !== width || this.picture.image.height !== height) {
      this.picture?.dispose();
      this.picture = new THREE.FramebufferTexture(width, height);
      this.picture.minFilter = this.picture.magFilter = THREE.LinearFilter;
      uniforms.picture!.value = this.picture;
      renderer.initTexture(this.picture);
    }
    uniforms.tall!.value = height / 2;
    (uniforms.pixel!.value as THREE.Vector2).set(1 / width, 1 / height);
    const gl = renderer.getContext(), { __webglTexture } = renderer.properties.get(this.picture) as { __webglTexture: WebGLTexture };
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D, __webglTexture);
    for (const [left, low, right, high] of this.boxes) {
      const x = Math.max(0, Math.floor((left * 0.5 + 0.5) * width) - 1), y = Math.max(0, Math.floor((low * 0.5 + 0.5) * height) - 1);
      const w = Math.min(width, Math.ceil((right * 0.5 + 0.5) * width) + 1) - x, h = Math.min(height, Math.ceil((high * 0.5 + 0.5) * height) + 1) - y;
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, y, x, y, w, h);
    }
    renderer.state.unbindTexture();
  }
}

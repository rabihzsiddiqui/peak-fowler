import * as THREE from 'three';

/*
 * The wind that streams past as your boar dashes. Pale streaks rush from the middle of the screen out over its edges,
 * and the middle stays clear for aiming. They belong to the screen like the HUD, so they stay in place however the view turns.
 * It is one plane over the whole picture, drawn only while it blows.
 */

/** How fast the streaks rush by, and how bright they get. */
const PACE = 2.6, BRIGHT = 0.28;
const COLOUR = new THREE.Color(0xd5e4ff);

const VERTEX = `
  varying vec2 at;
  void main() {
    at = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;
const FRAGMENT = `
  uniform float strength, clock, aspect;
  uniform vec3 color;
  varying vec2 at;
  float luck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  /** Streaks that each keep to their own narrow slice of the circle, 'count' slices in all. */
  float streaks(float turn, float far, float count, float pace, float layer) {
    float slice = turn * count, own = floor(slice), side = fract(slice) - 0.5;
    float seed = luck(vec2(own, layer)), other = luck(vec2(own, layer + 7.0));
    // Even steps in the logarithm grow with the distance, as things do that come towards you.
    float along = far * mix(0.55, 0.95, other) - clock * pace * mix(0.7, 1.3, seed) + seed * 17.0;
    float cell = floor(along), way = fract(along), shown = step(0.76, luck(vec2(own + cell * 13.0, layer + 3.0)));
    // A sharp head in front with a long tail behind it, and never quite straight.
    float body = smoothstep(0.0, 0.75, way) * smoothstep(1.0, 0.9, way);
    float drift = (seed - 0.5) * 0.4 + 0.12 * sin(far * 5.0 + seed * 40.0);
    float width = mix(0.035, 0.085, other) * (0.35 + 0.65 * way);
    return shown * body * smoothstep(width, width * 0.15, abs(side - drift)) * mix(0.45, 1.0, seed);
  }
  void main() {
    vec2 out2 = at * vec2(aspect, 1.0);
    float turn = atan(out2.y, out2.x) / 6.2831853 + 0.5, far = log(max(length(out2), 0.02)) * 2.2;
    float light = streaks(turn, far, 46.0, ${PACE.toFixed(2)}, 1.0) + 0.7 * streaks(turn, far, 83.0, ${(PACE * 1.5).toFixed(2)}, 2.0);
    // Only around the edges: the hunter, the crosshair and whoever is ahead stay in the clear.
    float edge = smoothstep(0.5, 1.2, length(at * vec2(1.0, 0.92)));
    gl_FragColor = vec4(color * light * edge * strength, 1.0);
    #include <colorspace_fragment>
  }`;

/** Seconds of easing in and out, as rates: the wind picks up fast, and dies down almost as fast once a dash runs out. */
const RISE = 26, FALL = 18;
/** Below this share of his full speed something has stopped him, though the dash itself isn't over. */
const STOPPED = 0.25;

/** How hard it blows next, from 0 to 1. `speed` is his share of a full dash, or null when he isn't dashing. Once he is stopped, it is gone at once. */
export function nextGust(gust: number, speed: number | null, dt: number): number {
  if (speed !== null && speed < STOPPED) return 0;
  const goal = speed ?? 0;
  return gust + (goal - gust) * (1 - Math.exp(-dt * (goal > gust ? RISE : FALL)));
}

export class Wind {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor() {
    const uniforms = { strength: { value: 0 }, clock: { value: 0 }, aspect: { value: 1 }, color: { value: COLOUR } };
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1000;
    this.mesh.visible = false;
  }

  /** `strength` is from 0 to 1, and `aspect` how much wider than high the screen is. */
  blow(strength: number, aspect: number, dt: number): void {
    this.mesh.visible = strength > 0.02;
    if (!this.mesh.visible) return;
    const { uniforms } = this.mesh.material;
    uniforms.strength!.value = strength * BRIGHT;
    uniforms.clock!.value += dt;
    uniforms.aspect!.value = aspect;
  }
}

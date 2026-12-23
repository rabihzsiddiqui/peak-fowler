import * as THREE from 'three';

/** A living flame that always faces the viewer and burns upwards. It stands on its own position. */
export class Flame {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, heat: { value: 0 }, size: { value: new THREE.Vector2() } },
      vertexShader: `
        uniform vec2 size;
        varying vec2 at;
        void main() {
          at = vec2(position.x * 2.0, position.y);
          vec4 seen = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec2 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy + vec2(0.0, 0.001));
          seen.xy += up * (position.y - 0.16) * size.y + vec2(up.y, -up.x) * position.x * size.x;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform float time;
        uniform float heat;
        varying vec2 at;
        float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cloud(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float y = at.y;
          // The higher up, the more it sways and the more it is torn into tongues.
          float sway = (cloud(vec2(at.x * 1.2, y * 2.2 - time * 2.6)) - 0.5) * 0.9 * y;
          float torn = cloud(vec2(at.x * 4.5, y * 3.0 - time * 4.2)) * 0.65 + cloud(vec2(at.x * 9.0 + 7.0, y * 6.0 - time * 6.5)) * 0.35;
          float wide = 0.8 * sqrt(min(1.0, y * 5.0)) * (1.0 - y * 0.85);
          float inside = 1.0 - abs(at.x + sway) / max(0.01, wide);
          float fire = clamp(inside * 1.5 - torn * (0.35 + y * 1.5), 0.0, 1.0) * smoothstep(1.0, 0.75, y) * smoothstep(0.0, 0.1, y);
          // Red at the edges, then orange, then yellow, and white only in the hottest heart.
          vec3 color = vec3(1.0, 0.1, 0.01) * smoothstep(0.0, 0.3, fire)
            + vec3(0.1, 0.24, 0.01) * smoothstep(0.2, 0.7, fire)
            + vec3(0.1, 0.34, 0.12) * smoothstep(0.6, 1.0, fire) * (0.3 + heat * 0.7);
          gl_FragColor = vec4(color * (0.8 + heat * 0.35), 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Sizes are in metres. `heat` runs from 0 to 1 and brings out the yellow and the white. */
  update(time: number, width: number, height: number, heat: number): void {
    const { uniforms } = this.mesh.material;
    this.mesh.visible = height > 0.001;
    uniforms.time!.value = time;
    uniforms.heat!.value = heat;
    (uniforms.size!.value as THREE.Vector2).set(width, height);
  }
}

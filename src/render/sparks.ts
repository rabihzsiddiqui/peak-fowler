import * as THREE from 'three';

const COUNT = 360;

interface Spark {
  place: THREE.Vector3;
  speed: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  /** How fast it falls. Below zero it rises, as flames do. */
  weight: number;
  color: THREE.Color;
}

export interface Spray {
  color: number;
  /** The furthest from the middle that they start, and how fast they fly out, in metres. */
  spread: number;
  speed: number;
  life: number;
  size: number;
  weight: number;
  /** How fast whoever they come from is moving, in metres per second. They start out with that, or they would be left behind. */
  along?: { x: number; y: number; z: number };
}

/** Points of light: the trail and burst of an overcharged Bolt, and the flames of a charged Ember. */
export class Sparks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private sparks: Spark[] = Array.from({ length: COUNT }, () => ({
    place: new THREE.Vector3(), speed: new THREE.Vector3(), age: 1, life: 1, size: 0, weight: 0, color: new THREE.Color(),
  }));
  private next = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['color', 3], ['size', 1]] as const) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(COUNT * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { focal: { value: 500 } },
      vertexShader: `
        attribute vec3 color;
        attribute float size;
        uniform float focal;
        varying vec3 vColor;
        void main() {
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          // Big ones are drawn a little nearer, so that walls and floors don't cut them in half.
          gl_Position = projectionMatrix * (seen + vec4(0.0, 0.0, min(size * 0.35, -seen.z * 0.5), 0.0));
          gl_Position.xy = (projectionMatrix * seen).xy / max(0.1, -seen.z) * gl_Position.w;
          // Up close they fade out, so that none fills the view.
          vColor = color * smoothstep(0.35, 1.3, -seen.z);
          gl_PointSize = size * focal / max(0.1, -seen.z);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float light = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0);
          gl_FragColor = vec4(vColor * (light * light + 2.0 * pow(light, 6.0)), 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  /** Adds sparks around a point, or anywhere between it and the point `trail` away. */
  spray(count: number, from: { x: number; y: number; z: number }, { color, spread, speed, life, size, weight, along }: Spray, trail?: THREE.Vector3): void {
    const out = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const spark = this.sparks[this.next]!;
      this.next = (this.next + 1) % COUNT;
      out.randomDirection();
      spark.place.copy(from).addScaledVector(out, spread * (0.5 + Math.random() * 0.5));
      if (trail) spark.place.addScaledVector(trail, Math.random());
      spark.speed.copy(out).multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      if (along) spark.speed.add(along);
      spark.age = 0;
      spark.life = life * (0.6 + Math.random() * 0.4);
      spark.size = size * (0.6 + Math.random() * 0.4);
      spark.weight = weight;
      spark.color.set(color);
    }
  }

  /** `focal` turns metres into pixels on the screen. */
  update(dt: number, focal: number): void {
    const { position, color, size } = this.points.geometry.attributes as Record<string, THREE.BufferAttribute>;
    this.points.material.uniforms.focal!.value = focal;
    this.sparks.forEach((spark, i) => {
      spark.age += dt;
      const left = Math.max(0, 1 - spark.age / spark.life);
      if (left > 0) {
        spark.speed.multiplyScalar(Math.exp(-dt * 2.5));
        spark.speed.y -= spark.weight * dt;
        spark.place.addScaledVector(spark.speed, dt);
      }
      position!.setXYZ(i, spark.place.x, spark.place.y, spark.place.z);
      color!.setXYZ(i, spark.color.r * left, spark.color.g * left, spark.color.b * left);
      size!.setX(i, spark.size * Math.sqrt(left));
    });
    for (const attribute of [position!, color!, size!]) attribute.needsUpdate = true;
  }
}

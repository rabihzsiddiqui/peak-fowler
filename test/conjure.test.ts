import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CastingArm } from '../src/render/arm';
import { STILL } from '../src/render/carry';
import { Conjured, type Conjuring } from '../src/render/conjure';
import { loadHand } from '../src/render/hand';
import { Streak } from '../src/render/streak';
import { loadTuskHand } from '../src/render/tuskHand';
import type { HunterId, SpellId } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

const DT = 1 / 60;
const LIGHT: Conjuring = { held: true, color: new THREE.Color(0x5fa8ff), ball: 0.015, reach: 0.06, behind: 0.1, lit: 1, charge: 0, heat: 0, burst: 0, gold: 0, gather: 1 };

/** Seconds until something is so. */
function until(done: () => boolean, step: (dt: number) => void, fps = 60): number {
  let time = 0;
  for (; !done() && time < 5; time += 1 / fps) step(1 / fps);
  return time;
}

describe('the light of Bolt and Ray in the hand', () => {
  it('comes up when its spell is taken up, and goes out faster when it is put away, at any frame rate', () => {
    for (const fps of [30, 60, 144]) {
      const light = new Conjured(false);
      light.update({ ...LIGHT, held: false }, 0);
      expect(light.mesh.visible).toBe(false);
      const up = until(() => light.glow >= 1, (dt) => light.update(LIGHT, dt), fps);
      expect(up).toBeGreaterThan(0.15);
      expect(up).toBeLessThan(0.35);
      const out = until(() => !light.mesh.visible, (dt) => light.update({ ...LIGHT, held: false }, dt), fps);
      expect(out).toBeGreaterThan(0.05);
      expect(out).toBeLessThan(0.16);
    }
  });

  it("is one thing to draw, however far it is charged, and so is Tusk's", () => {
    for (const wild of [false, true]) {
      const light = new Conjured(false, wild);
      light.update({ ...LIGHT, charge: 1, heat: 1, gold: 1 }, DT);
      let meshes = 0;
      light.mesh.traverse(() => meshes++);
      expect(meshes).toBe(1);
      expect(light.mesh.geometry.index!.count / 3).toBeLessThan(1500);
    }
  });
});

describe('where the light of a spell is on the hand', () => {
  beforeAll(async () => {
    // The hand is the real one. Only its pictures can't be drawn here.
    const brush: unknown = new Proxy(() => brush, { get: (_, name) => (name === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : brush), set: () => true });
    vi.stubGlobal('Image', class { decode = () => Promise.resolve(); });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => brush }) });
    await Promise.all([loadHand(), loadTuskHand()]);
  });

  const player = (hunter: HunterId, spell: SpellId) => ({ hunter, spell, charge: 0, over: 0, cooldown: 0, shield: 0, health: 100, inForm: false, grounded: true, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 }) as unknown as Player;

  /** Switches from one spell to another. Gives every frame's places of Bolt's light, in the palm's space, and of Ray's, as far as it is from the fingertip. */
  function change(hunter: HunterId, from: SpellId, to: SpellId) {
    const arm = new CastingArm(hunter), p = player(hunter, from), { bolt, ray, hand } = arm as unknown as { bolt: Conjured; ray: Conjured; hand: { tip: THREE.Object3D } };
    const at = (object: THREE.Object3D) => object.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < 60; i++) arm.update(p, STILL, 16 / 9, DT);
    p.spell = to;
    const frames: { bolt?: THREE.Vector3; ray?: number; focus: THREE.Vector3; tip: THREE.Vector3 }[] = [];
    for (let i = 0; i < 40; i++) {
      arm.update(p, STILL, 16 / 9, DT);
      const focus = arm.focus(new THREE.Vector3()), tip = at(hand.tip);
      frames.push({ bolt: bolt.mesh.visible ? bolt.mesh.position.clone() : undefined, ray: ray.mesh.visible ? at(ray.mesh).distanceTo(tip) : undefined, focus, tip });
    }
    return frames;
  }

  it.each(['kestrel', 'tusk'] as const)("stays in its own place when %s switches: Bolt's in the palm, Ray's at the fingertip", (hunter) => {
    for (const [from, to] of [['bolt', 'ray'], ['ray', 'bolt']] as const) {
      const frames = change(hunter, from, to), palm = frames.map((f) => f.bolt).filter((place) => !!place), finger = frames.map((f) => f.ray).filter((far) => far !== undefined);
      expect(palm.length).toBeGreaterThan(3);
      expect(finger.length).toBeGreaterThan(3);
      for (const place of palm) expect(place.distanceTo(palm[0]!)).toBeLessThan(0.001);
      for (const far of finger) expect(far).toBeLessThan(0.015);
      // The new one is there from the first frame, and the old one is gone after a moment.
      expect(frames[0]![to]).toBeDefined();
      expect(frames[12]![from]).toBeUndefined();
    }
  });

  it('leaves for Ray from the fingertip, and for Bolt from the palm, as soon as the spell is in hand', () => {
    const [ray] = change('kestrel', 'bolt', 'ray'), [bolt] = change('kestrel', 'ray', 'bolt');
    expect(ray!.focus.distanceTo(ray!.tip)).toBeLessThan(0.015);
    expect(bolt!.focus.distanceTo(bolt!.tip)).toBeGreaterThan(0.03);
  });

  /** Holds a spell for some seconds, and looks at its light in every frame. */
  function holds(hunter: HunterId, spell: 'bolt' | 'ray', charge: number, look: (light: Conjured, bones: THREE.Object3D[]) => void) {
    const arm = new CastingArm(hunter), p = player(hunter, spell), parts = arm as unknown as { bolt: Conjured; ray: Conjured; hand: { bones: THREE.Object3D[] } };
    p.charge = charge;
    for (let i = 0; i < 400; i++) {
      arm.update(p, STILL, 16 / 9, DT);
      if (i > 60) look(parts[spell], parts.hand.bones);
    }
  }

  it("is steady for Kestrel, while Tusk's lashes out, harder the more he holds", () => {
    const wild = (hunter: HunterId, charge: number) => {
      let lash = 0, least = 9, most = 0;
      holds(hunter, 'bolt', charge, (light) => ([lash, least, most] = [Math.max(lash, light.lash), Math.min(least, light.surge), Math.max(most, light.surge)]));
      return { lash, sways: most - least };
    };
    expect(wild('kestrel', 1)).toEqual({ lash: 0, sways: 0 });
    const rest = wild('tusk', 0), full = wild('tusk', 1);
    expect(rest.sways).toBeGreaterThan(0.1);
    expect(rest.lash).toBeLessThan(0.15);
    expect(full.lash).toBeGreaterThan(0.4);
    // As much of the view as it fills by then, it must not flash.
    expect(full.sways).toBeLessThan(0.8);
  });

  it("leaps to each of Tusk's claws from Bolt, and to his thumb and along the finger from Ray", () => {
    for (const [spell, joints] of [['bolt', [3, 6, 9, 12, 15]], ['ray', [3, 6, 5, 4, 8]]] as const) {
      holds('tusk', spell, 0, ({ mesh, ends }, bones) => joints.forEach((joint, i) => {
        const far = mesh.localToWorld(ends[i]!.clone()).distanceTo(bones[joint]!.getWorldPosition(new THREE.Vector3()));
        expect(far).toBeGreaterThan(0.004);
        // As far as the last joint of his thumb and its long claw reach.
        expect(far).toBeLessThan(0.09);
      }));
    }
  });
});

describe("Tusk's light for those who asked for less motion", () => {
  it('keeps its brightness and crackles more slowly', async () => {
    const run = async (matches: boolean) => {
      vi.resetModules();
      vi.stubGlobal('matchMedia', () => ({ matches }));
      const { Conjured } = await import('../src/render/conjure'), light = new Conjured(false, true);
      let sways = 0;
      light.lash = 1;
      for (let i = 0; i < 120; i++) {
        light.update(LIGHT, DT);
        sways = Math.max(sways, Math.abs(light.surge - 1));
      }
      return { sways, clock: light.mesh.material.uniforms.clock!.value as number };
    };
    const calm = await run(true), wild = await run(false);
    expect(calm.sways).toBe(0);
    expect(wild.sways).toBeGreaterThan(0.1);
    expect(calm.clock).toBeLessThan(wild.clock * 0.5);
  });
});

describe('the line that an idle finger draws', () => {
  const color = new THREE.Color(0xffee44);
  /** Where the middle of the line is at its newest end, and so many points further on. */
  const middle = (streak: Streak, i: number) => {
    const { position } = streak.mesh.geometry.attributes as { position: THREE.BufferAttribute };
    return new THREE.Vector3().fromBufferAttribute(position, i * 2).add(new THREE.Vector3().fromBufferAttribute(position, i * 2 + 1)).multiplyScalar(0.5);
  };

  it('is not there until something is drawn, stays where it was drawn, and fades', () => {
    const streak = new Streak(), at = new THREE.Vector3(0, 0, -0.4);
    streak.update(at, 0, color, 0.01, DT);
    expect(streak.mesh.visible).toBe(false);
    for (let i = 0; i < 20; i++) streak.update(at.setX(i * 0.01), 1, color, 0.01, DT);
    expect(streak.mesh.visible).toBe(true);
    expect(middle(streak, 0).x).toBeCloseTo(0.19);
    expect(middle(streak, 5).x).toBeLessThan(0.17);
    // The hand goes elsewhere without drawing.
    const before = middle(streak, 5);
    streak.update(at.set(0.5, 0.2, -0.4), 0, color, 0.01, DT);
    expect(middle(streak, 5).distanceTo(before)).toBeLessThan(0.001);
    expect(until(() => !streak.mesh.visible, (dt) => streak.update(at, 0, color, 0.01, dt))).toBeLessThan(1);
  });
});

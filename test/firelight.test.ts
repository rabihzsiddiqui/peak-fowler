import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Shine } from '../src/render/change';
import { Firelight } from '../src/render/firelight';
import { surface } from '../src/render/palette';
import type { SpellId } from '../src/sim/arsenal';

const PALM = new THREE.Vector3(0.1, -0.1, -0.4);

/** Everything that a hand's surface is told as it is drawn, with the source that reads it. */
function hand(light: (group: THREE.Group) => void) {
  const material = surface(0xffffff), { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  light(new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), material)));
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return shader;
}

/** A hand that a fire can shine on. */
function lit() {
  let light!: Firelight;
  const { uniforms, fragmentShader } = hand((group) => (light = new Firelight(group)));
  return {
    fragmentShader,
    burn(seconds: number, burning: number, from = PALM, fps = 60, spell: SpellId = 'ember') {
      for (let i = 0; i < Math.round(seconds * fps); i++) light.update(1 / fps, spell, burning, from, 0.12, 1);
    },
    color: () => (uniforms.fireColor!.value as THREE.Vector3).clone(),
    fire: () => (uniforms.fire!.value as THREE.Vector4).clone(),
    others: () => uniforms.others!.value as number,
  };
}

describe('the light of a fire on the hand', () => {
  it('finds its place in the shader', () => {
    expect(lit().fragmentShader).toContain('reflectedLight.directDiffuse *= others');
  });

  it('leaves a hand without a fire as it is', () => {
    const { burn, fire, others } = lit();
    burn(0.5, 0);
    expect(fire().w).toBe(0);
    expect(others()).toBe(1);
  });

  it('takes over from the other lights while the fire burns, and gives the hand back to them afterwards', () => {
    const { burn, fire, others } = lit();
    burn(0.5, 1);
    const bright = fire().w;
    expect(bright).toBeGreaterThan(3);
    expect(others()).toBeLessThan(0.2);
    // It fades for a moment, as the ball flies off.
    burn(0.1, 0);
    expect(fire().w).toBeGreaterThan(bright * 0.3);
    expect(others()).toBeLessThan(0.6);
    burn(1, 0);
    expect(fire().w).toBe(0);
    expect(others()).toBe(1);
  });

  it('goes out where it burned, not where the hand has gone', () => {
    const { burn, fire } = lit();
    burn(0.5, 1);
    burn(0.1, 0, new THREE.Vector3(0.5, 0, 0));
    const { x, y, z } = fire();
    expect(new THREE.Vector3(x, y, z).distanceTo(PALM)).toBeCloseTo(0);
  });

  it('follows the fire the same at any frame rate', () => {
    const [slow, fast] = [30, 144].map((fps) => {
      const { burn, fire } = lit();
      burn(0.1, 1, PALM, fps);
      burn(0.1, 0, PALM, fps);
      return fire().w;
    });
    expect(slow).toBeCloseTo(fast!, 1);
  });
});

describe('the light of Bolt and Ray on the hand', () => {
  it.each(['bolt', 'ray'] as const)("is there for %s, but less than Ember's, and leaves most of the other lights", (spell) => {
    const mine = lit(), ember = lit();
    mine.burn(1, 1, PALM, 60, spell);
    ember.burn(1, 1);
    expect(mine.fire().w).toBeGreaterThan(0.5);
    expect(mine.fire().w).toBeLessThan(ember.fire().w * 0.5);
    expect(mine.others()).toBeGreaterThan(0.6);
  });

  it('never slides from one spell to the next: the old light goes out where it was before the new one comes up', () => {
    const { burn, fire, color } = lit(), tip = new THREE.Vector3(0, 0.1, -0.6);
    burn(1, 1, PALM, 60, 'bolt');
    const blue = color(), bright = fire().w;
    let last = bright, turned = 0;
    for (let i = 0; i < 40; i++) {
      burn(1 / 60, 1, tip, 60, 'ray');
      const { x, y, z, w } = fire(), old = color().distanceTo(blue) < 0.01;
      expect(new THREE.Vector3(x, y, z).distanceTo(old ? PALM : tip)).toBeCloseTo(0);
      if (old) expect(w).toBeLessThan(last);
      else turned ||= i;
      last = w;
    }
    // That takes no longer than the hand needs to change.
    expect(turned).toBeGreaterThan(2);
    expect(turned).toBeLessThan(12);
    expect(fire().w).toBeGreaterThan(bright * 0.8);
  });
});

describe('the lamp of something that a hunter holds', () => {
  it('is dark until they hold it, or their own hand would always be lit from the eye', () => {
    const { uniforms } = hand((group) => new Shine(group, 0xffffff));
    expect((uniforms.uLamp!.value as THREE.Vector4).w).toBe(0);
  });
});

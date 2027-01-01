import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newChange, type Shine } from '../src/render/change';
import type { Motion } from '../src/render/figure';
import { Gathering } from '../src/render/gathering';
import { Held, type Hold, visible } from '../src/render/held';
import { SPELL_COLOURS } from '../src/render/palette';
import { SPELLS, type SpellId } from '../src/sim/arsenal';
import type { Player } from '../src/sim/game';

/** How many metres fit on the screen from top to bottom: up close, ten metres away as in most fights, and across the longest view. */
const NEAR = 3, FIGHT = 15, FAR = 48;
const player = (spell: SpellId, more: Partial<Player> = {}) => ({ hunter: 'kestrel', spell, health: 100, charge: 0, over: 0, cooldown: 0, pos: { x: 0, y: 0, z: 0 }, ...more }) as Player;

/** A hand, Tusk's if it is `wild`, and the light that it shines on its owner. */
function hand(wild = false) {
  const lamp = { color: new THREE.Color(), strength: 0 };
  const shine = { lamp: (_: THREE.Object3D, color: THREE.Color, strength: number) => void (lamp.color.copy(color), (lamp.strength = strength)) } as unknown as Shine;
  const held = new Held(shine, 1, wild), gathering = new Gathering('air');
  const [light, flame] = held.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  const read = (mesh: typeof light, name: string) => mesh!.material.uniforms[name]!.value;
  return {
    held, gathering, lamp, light: light!, flame: flame!,
    of: (name: string) => read(light, name) as number,
    tall: () => (read(flame, 'size') as THREE.Vector2).y,
    hold(p: Player, seconds = 0.5, span = NEAR, more: Partial<Hold> = {}) {
      const motion: Motion = { time: 0, dt: 1 / 60, stride: 0, drift: new THREE.Vector3(), pitch: 0, change: newChange(), space: { left: 9, right: 9 } as Motion['space'], span, billow: true };
      for (let i = 0; i < Math.max(1, Math.round(seconds * 60)); i++) held.update(p, { lit: 1, hug: 0, flash: 0, gilt: 0, gathering, ...more }, motion);
    },
  };
}

describe('how large a spell in the hand looks from afar', () => {
  it('fits in the hand while nothing feeds it, also as far away as most fights are', () => {
    for (const span of [NEAR, FIGHT]) {
      for (const spell of ['bolt', 'ray'] as const) {
        const { hold, of } = hand();
        hold(player(spell), 0.5, span);
        // This is how far its glow reaches. The ball in it takes up a third of that, and the sun half.
        expect(of('size')).toBeLessThan(0.18);
      }
      const { hold, tall } = hand();
      hold(player('ember'), 0.5, span);
      expect(tall()).toBeLessThan(0.22);
    }
  });

  it('gets smaller on the screen with every step away, and stops where it could no longer be seen', () => {
    const shares = [3, 6, 12, 24, 48, 96].map((span) => visible(0.1, 0.009, span) / span);
    expect(visible(0.1, 0.009, 0)).toBeCloseTo(0.1);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    expect(shares.at(-1)).toBeCloseTo(0.009, 3);
  });

  it('takes up enough of the screen across the longest view for its colour to show', () => {
    for (const spell of ['bolt', 'ray'] as const) {
      const { hold, of } = hand();
      hold(player(spell), 0.5, FAR);
      // How far it reaches, as a share of the screen's height: about 10 pixels out of 1080.
      expect(of('size') / FAR).toBeGreaterThan(0.0085);
      // It must not hide who holds it either.
      expect(of('size')).toBeLessThan(0.5);
      expect(of('pale')).toBeLessThan(0.5);
    }
    const { hold, tall } = hand();
    hold(player('ember'), 0.5, FAR);
    expect(tall() / FAR).toBeGreaterThan(0.009);
    expect(tall()).toBeLessThan(0.5);
  });

  it.each([NEAR, FIGHT, FAR])('grows with a charge, with %d metres on the screen', (span) => {
    const bolt = hand(), ember = hand(true);
    bolt.hold(player('bolt'), 0.5, span), ember.hold(player('ember', { hunter: 'tusk' }), 0.5, span);
    const [ball, flame] = [bolt.of('size'), ember.tall()];
    bolt.hold(player('bolt', { charge: 1 }), 0, span, { hug: 1 }), ember.hold(player('ember', { hunter: 'tusk', charge: 1 }), 0, span, { fed: 1, blaze: 1 });
    expect(bolt.of('size')).toBeGreaterThan(ball * 1.7);
    expect(ember.tall()).toBeGreaterThan(flame * (span === FAR ? 1.15 : 1.6));
    // As he sees it himself, it is no more than about twice as tall as his hand is wide, or it would hide him.
    if (span === NEAR) expect(ember.tall()).toBeLessThan(0.75);
  });
});

describe('the spell in the hand of a hunter seen from outside', () => {
  it('has a shape of its own for each spell, and only one thing to draw', () => {
    const bolt = hand(), ember = hand(), ray = hand();
    bolt.hold(player('bolt')), ember.hold(player('ember')), ray.hold(player('ray'));
    expect([bolt.of('ball'), bolt.of('sun')]).toEqual([1, 0]);
    expect([ray.of('ball'), ray.of('sun')]).toEqual([0, 1]);
    expect([bolt, ember, ray].map(({ light, flame }) => [light.visible, flame.visible])).toEqual([[true, false], [false, true], [true, false]]);
  });

  it('shines on whoever holds it, in its own colour', () => {
    for (const spell of ['bolt', 'ember', 'ray'] as const) {
      const { hold, lamp } = hand();
      hold(player(spell));
      expect(lamp.strength).toBeGreaterThan(0.3);
      expect(lamp.color.getHex()).toBe(SPELL_COLOURS[spell]);
    }
  });

  it('comes up in the hand when they switch, and is there at once when they appear', () => {
    const { hold, of, light } = hand();
    hold(player('bolt'), 0);
    const whole = of('size');
    expect(of('lit')).toBeCloseTo(1);
    hold(player('ray'), 0);
    expect(of('lit')).toBeLessThan(0.1);
    hold(player('ray'));
    expect(light.visible).toBe(true);
    expect(of('size')).toBeCloseTo(whole);
  });

  it('leaves with a throw, and goes out at a final blow', () => {
    const thrown = hand();
    thrown.hold(player('ember'));
    thrown.hold(player('ember'), 0, NEAR, { lit: 0 });
    expect([thrown.light.visible, thrown.flame.visible, thrown.lamp.strength]).toEqual([false, false, 0]);
    for (const spell of ['bolt', 'ember', 'ray'] as const) {
      const { hold, light, flame, lamp } = hand();
      hold(player(spell));
      hold(player(spell, { health: 0 }), 0.3);
      expect([light.visible, flame.visible, lamp.strength]).toEqual([false, false, 0]);
    }
  });

  it('sinks after a shot of Ray, but never so far that the spell can no longer be told', () => {
    const { hold, of } = hand();
    hold(player('ray'));
    const [size, lit] = [of('size'), of('lit')];
    hold(player('ray', { cooldown: SPELLS.ray.interval }), 0);
    expect(of('size')).toBeLessThan(size * 0.8);
    expect(of('size')).toBeGreaterThan(size * 0.5);
    expect(of('lit')).toBeGreaterThan(lit * 0.7);
  });

  it('gives way to the light that they gather for a charged Bolt', () => {
    const { hold, of, lamp, gathering } = hand();
    hold(player('bolt'));
    const [rest, size] = [lamp.strength, of('size')];
    gathering.light = 1;
    gathering.color.value.setRGB(0.1, 0.2, 0.3);
    hold(player('bolt', { charge: 1 }), 0, NEAR, { hug: 1 });
    expect(lamp.strength).toBe(1);
    expect(lamp.color.g).toBeCloseTo(0.2);
    expect(lamp.strength).toBeGreaterThan(rest);
    expect(of('ball')).toBe(0);
    // From afar it is the glow around it that tells of the charge.
    expect(of('size')).toBeGreaterThan(size * 1.5);
  });

  it('turns gold with an overcharged Bolt, without a ball that could be taken for Ray', () => {
    const { hold, of } = hand();
    hold(player('bolt', { charge: 1, over: 1 }), 0, NEAR, { hug: 1 });
    expect([of('ball'), of('sun')]).toEqual([0, 0]);
    hold(player('bolt'), 0, NEAR, { flash: 1, gilt: 1 });
    expect([of('ball'), of('sun')]).toEqual([0, 0]);
  });

  it('is only hot enough to bend the light behind it while Tusk feeds it', () => {
    const { hold, held, tall } = hand(true);
    hold(player('ember', { hunter: 'tusk' }));
    expect(held.hot).toBeUndefined();
    const low = tall();
    hold(player('ember', { hunter: 'tusk', charge: 1 }), 0, NEAR, { fed: 1, blaze: 1 });
    expect(held.hot).toBe(held.flame);
    expect(tall()).toBeGreaterThan(low * 1.8);
    hold(player('bolt', { hunter: 'tusk' }));
    expect(held.hot).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { actionOf, ACTIONS, actionsOf, bind, FIXED, keyCode, plainBinds, plainBindings, readBinds, refusal, type Kit } from '../src/input/bindings';

const KITS: Kit[] = ['keys', 'pad'];

describe('bindings', () => {
  it('start with something on every action, and nothing on two at once', () => {
    for (const kit of KITS) {
      const binds = plainBinds(kit), all = Object.values(binds).flat().filter(Boolean);
      expect(new Set(all).size).toBe(all.length);
      for (const action of actionsOf(kit)) expect(binds[action].some(Boolean)).toBe(true);
      for (const action of actionsOf(kit)) for (const code of binds[action]) if (code) expect(refusal(kit, action, code)).toBeUndefined();
    }
  });

  it('find what a key does, with both Shift keys as one', () => {
    const { keys, pad } = plainBindings();
    expect(actionOf(keys, 'KeyW')).toBe('forward');
    expect(actionOf(keys, keyCode('ShiftRight'))).toBe('form');
    expect(actionOf(pad, 'Pad7')).toBe('fire');
    expect(actionOf(keys, '')).toBeUndefined();
    expect(actionOf(keys, 'KeyQ')).toBeUndefined();
  });

  it('let two actions trade places, and leave the defaults alone', () => {
    const before = plainBinds('keys'), { binds, lost, got } = bind(before, 'jump', 0, 'KeyF');
    expect(binds.jump).toEqual(['KeyF', '']);
    expect(binds.form).toEqual(['Shift', 'Space']);
    expect([lost, got]).toEqual(['form', 'Space']);
    expect(before).toEqual(plainBinds('keys'));
    expect(ACTIONS.form.keys).toEqual(['Shift', 'KeyF']);
  });

  it('take a key away from another action when there is nothing to trade', () => {
    const { binds, lost, got } = bind(plainBinds('keys'), 'fire', 1, 'Space');
    expect(binds.fire).toEqual(['Mouse0', 'Space']);
    expect(binds.jump).toEqual(['', '']);
    expect([lost, got]).toEqual(['jump', '']);
  });

  it('never trade the wheel to something that has to be held', () => {
    const { binds, lost, got } = bind(plainBinds('keys'), 'next', 0, 'KeyW');
    expect(binds.next).toEqual(['KeyW', '']);
    expect(binds.forward).toEqual(['', 'ArrowUp']);
    expect([lost, got]).toEqual(['forward', '']);
  });

  it('move a key within one action, clear one, and change nothing for the same one', () => {
    const plain = plainBinds('pad');
    expect(bind(plain, 'jump', 0, 'Pad4').binds.jump).toEqual(['Pad4', 'Pad0']);
    expect(bind(plain, 'jump', 1, '').binds.jump).toEqual(['Pad0', '']);
    expect(bind(plain, 'jump', 0, 'Pad0')).toEqual({ binds: plain });
  });

  it('refuse what the browser needs, and the wheel for what is held', () => {
    for (const code of ['ControlLeft', 'AltRight', 'MetaLeft', 'F5', '']) expect(refusal('keys', 'jump', code)).toBeTruthy();
    expect(refusal('keys', 'forward', 'WheelUp')).toContain('wheel');
    expect(refusal('keys', 'fire', 'WheelUp')).toBeUndefined();
    expect(refusal('keys', 'fire', 'Mouse4')).toBeUndefined();
    expect(refusal('pad', 'fire', 'KeyA')).toBeTruthy();
  });
});

describe('saved bindings', () => {
  it('come back as they were', () => {
    for (const kit of KITS) {
      const mine = bind(plainBinds(kit), 'fire', 1, kit === 'keys' ? 'KeyQ' : 'Pad10').binds;
      expect(readBinds(kit, JSON.parse(JSON.stringify(mine)))).toEqual(mine);
    }
  });

  it('keep an action empty that the player emptied', () => {
    const mine = bind(plainBinds('keys'), 'view', 0, '').binds;
    expect(readBinds('keys', mine).view).toEqual(['', '']);
  });

  it('fall back to the defaults for nonsense', () => {
    for (const saved of [undefined, null, 7, 'x', [], { jump: 'KeyJ' }]) expect(readBinds('keys', saved)).toEqual(plainBinds('keys'));
    expect(readBinds('keys', { jump: [3, 'ControlLeft', 'KeyJ'] }).jump).toEqual(['', '']);
  });

  it('give a key only once, and new actions no key that is in use', () => {
    const read = readBinds('keys', { jump: ['KeyV', ''], fire: ['KeyV', 'Mouse0'] });
    expect(read.fire).toEqual(['KeyV', 'Mouse0']);
    expect(read.jump).toEqual(['', '']);
    expect(read.view).toEqual(['', '']);
  });

  it('always lead back to the menu', () => {
    for (const kit of KITS) {
      const read = readBinds(kit, { menu: ['', ''], jump: [FIXED[kit], ''] });
      expect(read.menu[0]).toBe(FIXED[kit]);
      expect(read.jump[0]).toBe('');
    }
  });
});

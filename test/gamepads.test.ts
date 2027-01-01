import { describe, expect, it } from 'vitest';
import { ahead, type Box } from '../src/ahead';
import { Gamepads, readStick, type Reading } from '../src/input/gamepads';
import { makeOf, nameOf } from '../src/input/keycaps';
import { StickAim } from '../src/input/stickAim';

const pad = (index = 0, id = 'Xbox Wireless Controller'): Reading & { buttons: { pressed: boolean; value: number }[]; axes: number[] } => ({
  index, id, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
});

function setup() {
  const heard: string[] = [];
  let gone = 0;
  const pads = new Gamepads((code, down) => heard.push(`${code} ${down ? 'down' : 'up'}`), () => gone++);
  return { pads, heard, get gone() { return gone; } };
}

describe('controllers', () => {
  it('say once when a button goes down and once when it comes up', () => {
    const { pads, heard } = setup(), it = pad();
    pads.read([it], 0.1);
    it.buttons[0] = { pressed: true, value: 1 };
    pads.read([it], 0.1);
    pads.read([it], 0.1);
    it.buttons[0] = { pressed: false, value: 0 };
    pads.read([it], 0.1);
    expect(heard).toEqual(['Pad0 down', 'Pad0 up']);
  });

  it('do not flicker while a trigger hovers around the point where it counts', () => {
    const { pads, heard } = setup(), it = pad();
    for (const value of [0.1, 0.3, 0.4, 0.33, 0.3, 0.36, 0.25, 0.1]) {
      it.buttons[7] = { pressed: value > 0.12, value };
      pads.read([it], 0.1);
    }
    expect(heard).toEqual(['Pad7 down', 'Pad7 up']);
  });

  it('let go of everything when they are unplugged', () => {
    const test = setup(), it = pad();
    it.buttons[7] = { pressed: true, value: 1 };
    it.axes = [0, 0, 0, 0];
    test.pads.read([it], 0.1);
    it.axes = [1, 0, 0, 0];
    test.pads.read([it], 0.1);
    expect(test.pads.left.x).toBe(1);
    test.pads.read([null], 0.1);
    expect(test.heard).toEqual(['Pad7 down', 'Pad7 up']);
    expect(test.pads.left.x).toBe(0);
    expect(test.pads.connected).toBe(false);
    expect(test.gone).toBe(1);
  });

  it('follow the one that was used last', () => {
    const { pads, heard } = setup(), one = pad(0), two = pad(1, 'DualSense Wireless Controller');
    one.buttons[1] = { pressed: true, value: 1 };
    pads.read([one, two], 0.1);
    expect(pads.make).toBe('xbox');
    two.buttons[2] = { pressed: true, value: 1 };
    pads.read([one, two], 0.1);
    expect(pads.make).toBe('playstation');
    expect(heard).toEqual(['Pad1 down', 'Pad1 up', 'Pad2 down']);
  });

  it('leave out an axis that has never been in the middle, and things that are no controllers', () => {
    const { pads } = setup(), odd = pad();
    odd.axes = [-1, 0, 0, 0];
    pads.read([odd], 0.1);
    expect(pads.left.x).toBe(0);
    const { pads: none } = setup();
    none.read([{ ...pad(), buttons: [] }], 0.1);
    expect(none.connected).toBe(false);
  });

  it('are told apart by what is printed on them', () => {
    expect(makeOf('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', true)).toBe('playstation');
    expect(makeOf('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', true)).toBe('nintendo');
    expect(makeOf('Xbox Wireless Controller', true)).toBe('xbox');
    expect(makeOf('USB Gamepad', false)).toBe('other');
    expect([nameOf('Pad0', 'xbox'), nameOf('Pad0', 'playstation'), nameOf('Pad0', 'nintendo'), nameOf('Pad0', 'other')]).toEqual(['A', 'Cross', 'B', 'Button 1']);
    expect([nameOf('KeyW'), nameOf('Digit3'), nameOf('Mouse3'), nameOf('Numpad4'), nameOf('Tab')]).toEqual(['W', '3', 'Mouse 4', 'Num 4', 'Tab']);
  });
});

describe('sticks', () => {
  it('start from nothing at the edge of the dead zone and are full just before the rim', () => {
    expect(readStick(0.1, 0.05, 0.12)).toEqual({ x: 0, y: 0 });
    expect(readStick(0.13, 0, 0.12).x).toBeLessThan(0.02);
    expect(readStick(0.96, 0, 0.12).x).toBeCloseTo(1);
    const corner = readStick(1, -1, 0.12);
    expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(1);
    expect(corner.y).toBeGreaterThan(0);
  });

  it('aim finely with a small push and quickly with a full one', () => {
    const turn = (x: number) => -new StickAim().turn({ x, y: 0 }, 1 / 60, 1, 1).yaw;
    expect(turn(1)).toBeGreaterThan(turn(0.5) * 3);
    expect(turn(0.5)).toBeGreaterThan(0);
    expect(new StickAim().turn({ x: 0, y: 0 }, 1 / 60, 1, 1)).toEqual({ yaw: 0, pitch: 0 });
    expect(new StickAim().turn({ x: 0, y: 1 }, 1 / 60, 1, 1).pitch).toBeGreaterThan(0);
  });

  it('turn faster after a moment at the rim, but not on a target', () => {
    const rate = (slowdown: number) => {
      const aim = new StickAim();
      let yaw = 0;
      for (let i = 0; i < 60; i++) yaw = aim.turn({ x: 1, y: 0 }, 1 / 60, 1, slowdown).yaw;
      return yaw / new StickAim().turn({ x: 1, y: 0 }, 1 / 60, 1, slowdown).yaw;
    };
    expect(rate(1)).toBeCloseTo(1.6);
    expect(rate(0.6)).toBeCloseTo(1);
  });

  it('turn as far in a second at any frame rate', () => {
    const second = (fps: number) => {
      const aim = new StickAim();
      let yaw = 0;
      for (let i = 0; i < fps; i++) yaw += aim.turn({ x: 0.7, y: 0 }, 1 / fps, 1, 1).yaw;
      return yaw;
    };
    expect(second(30)).toBeCloseTo(second(144));
  });
});

describe('moving through a menu', () => {
  const box = (left: number, top: number, width = 40, height = 20): Box => ({ left, top, right: left + width, bottom: top + height });
  // Two rows of three, and a wide button below them.
  const grid = [box(0, 0), box(50, 0), box(100, 0), box(0, 30), box(50, 30), box(100, 30), box(0, 80, 140)];
  const go = (from: number, way: 'up' | 'down' | 'left' | 'right') => {
    const others = grid.filter((_, i) => i !== from), to = ahead(grid[from]!, others, way);
    return to < 0 ? -1 : grid.indexOf(others[to]!);
  };

  it('goes to what lies straight ahead', () => {
    expect(go(0, 'right')).toBe(1);
    expect(go(1, 'down')).toBe(4);
    expect(go(5, 'left')).toBe(4);
    expect(go(4, 'down')).toBe(6);
    expect(go(6, 'up')).toBe(4);
  });

  it('stays where it is at the edge', () => {
    expect(go(2, 'right')).toBe(-1);
    expect(go(0, 'up')).toBe(-1);
    expect(go(6, 'left')).toBe(-1);
  });
});

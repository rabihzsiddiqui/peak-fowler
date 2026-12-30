import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, PRESETS } from '../src/settings';

const stored = (value: unknown) => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(value) });

describe('auto fire', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('is on until the player turns it off, also for saves from when it started off', () => {
    stored({ autoFire: false });
    expect(loadSettings(true).autoCast).toBe(true);
    stored({ autoCast: false });
    expect(loadSettings(true).autoCast).toBe(false);
  });
});

describe('elimination text', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('shows until the player turns it off', () => {
    stored({});
    expect(loadSettings(false).killText).toBe(true);
    stored({ killText: false });
    expect(loadSettings(false).killText).toBe(false);
  });
});

describe('always sideways', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('is on until the player turns it off', () => {
    stored({});
    expect(loadSettings(true).sideways).toBe(true);
    stored({ sideways: false });
    expect(loadSettings(true).sideways).toBe(false);
  });
});

describe('voices volume', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('starts where the effects were, because voices used to be among them', () => {
    stored({ effects: 0.4 });
    expect(loadSettings(false).voices).toBe(0.4);
    stored({ effects: 0.4, voices: 0.9 });
    expect(loadSettings(false)).toMatchObject({ effects: 0.4, voices: 0.9 });
    stored({});
    expect(loadSettings(false).voices).toBe(1);
  });
});

describe('graphics settings', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('keeps the surfaces light for saves from before they could be chosen, if the graphics were turned down', () => {
    stored({ graphics: { shadows: 'off' } });
    expect(loadSettings(false).graphics.surfaces).toBe('simple');
    stored({ graphics: { shadows: 'sharp' } });
    expect(loadSettings(false).graphics.surfaces).toBe('deep');
  });

  it('leaves the heat distortion off for saves from before it could be chosen, if the graphics were turned down', () => {
    stored({ graphics: { shadows: 'off' } });
    expect(loadSettings(false).graphics.shimmer).toBe('off');
    stored({ graphics: { shadows: 'sharp' } });
    expect(loadSettings(false).graphics.shimmer).toBe('on');
    stored({ graphics: { shadows: 'off', shimmer: 'on' } });
    expect(loadSettings(false).graphics.shimmer).toBe('on');
  });

  it('starts lighter on a phone', () => {
    stored({});
    expect(loadSettings(false).graphics).toEqual(PRESETS.high);
    expect(loadSettings(true).graphics).toEqual(PRESETS.medium);
  });

  it('keeps what the player chose, and ignores what it does not know', () => {
    stored({ graphics: { mist: 'off', castle: 'enormous' } });
    expect(loadSettings(false).graphics).toEqual({ ...PRESETS.high, mist: 'off' });
  });

  it('never changes a preset', () => {
    stored({ graphics: { shadows: 'off' } });
    loadSettings(false);
    expect(PRESETS.high.shadows).toBe('sharp');
  });
});

describe('interactive ground fog', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('is only on for players who chose it', () => {
    expect(Object.values(PRESETS).map((preset) => preset.mist)).not.toContain('interactive');
    stored({ graphics: { mist: 'interactive' } });
    expect(loadSettings(false).graphics.mist).toBe('interactive');
  });
});

describe('controller settings', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('start with a medium aim assist and every kind of it', () => {
    stored({});
    expect(loadSettings(false).pad).toMatchObject({ assist: 'medium', slow: true, follow: true, pull: true, invert: false, swap: false, rumble: true });
  });

  it('keep what the player chose, and ignore what makes no sense', () => {
    stored({ pad: { speed: 1.7, deadZone: 9, assist: 'off', follow: false, rumble: 'yes' }, invertMouse: true });
    expect(loadSettings(false)).toMatchObject({ invertMouse: true, pad: { speed: 1.7, deadZone: 0.12, assist: 'off', follow: false, rumble: true } });
  });

  it('never change the defaults', () => {
    stored({});
    const first = loadSettings(false);
    first.pad.assist = 'off';
    first.bindings.keys.jump[0] = 'KeyJ';
    expect(loadSettings(false)).toMatchObject({ pad: { assist: 'medium' }, bindings: { keys: { jump: ['Space', ''] } } });
  });
});

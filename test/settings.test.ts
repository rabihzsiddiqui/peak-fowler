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

describe('graphics settings', () => {
  afterEach(() => void vi.unstubAllGlobals());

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

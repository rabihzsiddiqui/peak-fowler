const KEY = 'peak-fowler-settings';

export interface Settings {
  sensitivity: number;
  aimHelp: boolean;
}

export function loadSettings(): Settings {
  const settings: Settings = { sensitivity: 1, aimHelp: true };
  // Storage can be missing or blocked, for example in a private window.
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (saved.sensitivity >= 0.3 && saved.sensitivity <= 2.5) settings.sensitivity = saved.sensitivity;
    if (typeof saved.aimHelp === 'boolean') settings.aimHelp = saved.aimHelp;
  } catch {}
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {}
}

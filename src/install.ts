// Lets the game be installed as an app, together with public/manifest.webmanifest and keeper.worker.ts.

/** Whether the game was opened as an installed app. It has the whole screen then, and a phone shows it sideways from the start. */
export const installed = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;

/**
 * Keeps the game on the device, so that it also starts without a connection. Call this once everything has loaded.
 * It does nothing without the manifest, which the copy on claude.ai leaves out, because pages there can't be installed.
 */
export function keepOnDevice(): void {
  if (!import.meta.env.PROD || !document.querySelector('link[rel=manifest]') || !('serviceWorker' in navigator)) return;
  // Without it, the game works as before, but only online.
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

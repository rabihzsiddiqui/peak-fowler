import { $ } from './dom';

/** The share of the loading screen that the download fills. The script in index.html draws that part. */
const DOWNLOADED = 0.7;

/** Fills the wing on the loading screen. `ready` runs from 0, when the code has arrived, to 1. */
export async function showLoading(ready: number): Promise<void> {
  const screen = $('loading');
  screen.dataset.running = '';
  screen.style.setProperty('--loaded', String(DOWNLOADED + (1 - DOWNLOADED) * ready));
  // Building the game holds up the page, so let this be drawn first.
  await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
}

/** Fades the loading screen away and shows the menu. */
export function finishLoading(): void {
  const screen = $('loading');
  document.body.classList.remove('loading');
  screen.classList.add('done');
  setTimeout(() => screen.remove(), 1000);
}

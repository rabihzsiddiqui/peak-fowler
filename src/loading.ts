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

/**
 * Offers the way into the game and waits for a click on it. Browsers only allow sound after a click, so this is where
 * the music can begin. `optimize` gets everything ready first, if the player asks for that. Leave it out if it is done.
 */
export function enter(optimize?: () => Promise<void>): Promise<void> {
  const screen = $('loading'), button = $<HTMLButtonElement>('enter'), first = $<HTMLButtonElement>('optimize');
  const offer = (state: string, more: boolean) => {
    screen.querySelector('.state')!.textContent = state;
    screen.classList.add('ready');
    screen.classList.toggle('optional', more);
    button.disabled = false;
    first.disabled = !more;
    button.focus({ preventScroll: true });
  };
  offer(optimize ? 'Ready' : 'Ready and optimized', !!optimize);
  first.addEventListener('click', async () => {
    screen.classList.remove('ready');
    screen.querySelector('.state')!.textContent = 'Optimizing';
    button.disabled = first.disabled = true;
    await optimize!();
    offer('Ready and optimized', false);
  });
  return new Promise((entered) => button.addEventListener('click', () => entered(), { once: true }));
}

/** Fades the loading screen away and shows the menu. */
export function finishLoading(): void {
  const screen = $('loading');
  document.body.classList.remove('loading');
  screen.classList.add('done');
  setTimeout(() => screen.remove(), 1000);
}

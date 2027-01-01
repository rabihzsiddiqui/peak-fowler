// Draws the icons of the installed game into public/icons, from the wing and the ring of the loading screen in index.html.
// Run: node tools/bake-icons.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const OUT = new URL('../public/icons/', import.meta.url);
const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const [, feathers] = page.match(/class="wing"[^>]*><path[^>]* d="([^"]+)"/);
const [, points] = page.match(/class="marks"[^>]*\/><path d="([^"]+)"/);

/** `size` is how much of the width the ring takes up, and `corner` how round the corners are, as a share of the width. */
const draw = (size, corner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 120 120">
  <defs>
    <radialGradient id="night" cy=".45" r=".7"><stop stop-color="#27306b"/><stop offset=".6" stop-color="#10142e"/><stop offset="1" stop-color="#070812"/></radialGradient>
    <linearGradient id="gold" x2=".4" y2="1"><stop stop-color="#fff0bf"/><stop offset=".45" stop-color="#d3a24f"/><stop offset="1" stop-color="#7a4c1c"/></linearGradient>
    <linearGradient id="light" x1=".8" y1="0" x2=".2" y2="1"><stop stop-color="#e6eeff"/><stop offset=".45" stop-color="#6f9bff"/><stop offset="1" stop-color="#2f52d8"/></linearGradient>
    <radialGradient id="glow"><stop stop-color="#6f9bff" stop-opacity=".55"/><stop offset="1" stop-color="#6f9bff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect x="-60" y="-60" width="120" height="120" rx="${corner * 120}" fill="url(#night)"/>
  <g transform="scale(${size})">
    <circle r="46" fill="url(#glow)"/>
    <circle r="50" fill="none" stroke="url(#gold)" stroke-width="3.5"/>
    <path fill="url(#gold)" transform="scale(1.02)" d="${points}"/>
    <path fill="url(#light)" fill-rule="evenodd" transform="translate(.5 1) scale(2.8)" d="${feathers}"/>
  </g>
</svg>`;

// Phones cut maskable icons to a shape of their own, and keep what is within 80% of the width.
// An iPhone rounds the corners itself, and shows anything see-through as black.
const icons = { 'icon-192': [192, 0.9, 0.2], 'icon-512': [512, 0.9, 0.2], 'maskable-512': [512, 0.68, 0], 'apple-touch-icon': [180, 0.82, 0] };
await mkdir(OUT, { recursive: true });
for (const [name, [width, size, corner]] of Object.entries(icons)) {
  const picture = sharp(Buffer.from(draw(size, corner)), { density: (72 * width) / 120 * 2 }).resize(width, width);
  await (corner ? picture : picture.flatten()).png({ compressionLevel: 9 }).toFile(new URL(`${name}.png`, OUT).pathname);
}
await writeFile(new URL('icon.svg', OUT), draw(0.94, 0.2).replace(/\n\s*/g, ''));

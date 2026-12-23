import { defineConfig } from 'vite';

// Relative asset paths, so the build works from any folder on any static host.
// Fonts go into the stylesheet, so text never appears in another typeface first.
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.bin'],
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? true : undefined) },
});

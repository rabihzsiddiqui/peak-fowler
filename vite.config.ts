import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';

/** Builds the service worker as sw.js, and tells it which files there are. It has to stay beside index.html. */
const keeper = (): Plugin => ({
  name: 'keeper',
  apply: 'build',
  buildStart() {
    this.emitFile({ type: 'chunk', id: 'src/keeper.worker.ts', fileName: 'sw.js' });
  },
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const sw = bundle['sw.js'], page = bundle['index.html'];
      if (sw?.type !== 'chunk' || page?.type !== 'asset') throw new Error('The service worker needs index.html and sw.js');
      if (sw.imports.length || sw.exports.length) throw new Error('The service worker has to be one plain file');
      const files = Object.keys(bundle).filter((name) => name.startsWith('assets/')).sort();
      // The names change with what is in the files. Only those of the page and of this worker don't.
      const build = createHash('sha256').update([...files, page.source, sw.code].join('\n')).digest('hex').slice(0, 12);
      sw.code = `const FILES=${JSON.stringify(files)},BUILD=${JSON.stringify(build)};\n${sw.code}`;
    },
  },
});

// Relative asset paths, so the build works from any folder on any static host.
// Fonts go into the stylesheet, so text never appears in another typeface first.
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.bin'],
  plugins: [keeper()],
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? true : undefined) },
});

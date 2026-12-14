import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ocrFiles = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'chi_sim.traineddata.gz': '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
  'LICENSE.txt': 'tesseract.js-core/LICENSE',
};

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        // Keep the framework cacheable across updates to the journal.
        manualChunks(id) {
          if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) return 'react';
        },
      },
    },
  },
  plugins: [{
    name: 'journal-pwa',
    enforce: 'post',
    async generateBundle(options, bundle) {
      const shell = ['/', '/manifest.webmanifest', '/journal-192.png', '/journal-512.png',
        ...Object.keys(bundle).filter(name => name.startsWith('assets/')).sort().map(name => '/' + name)];
      const template = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8');
      // The shell is served cache-first, so the icon bytes take part in the cache name.
      const icon = await readFile(new URL('./public/journal-192.png', import.meta.url));
      const html = bundle['index.html'];
      const version = createHash('sha256').update(template).update(JSON.stringify(shell)).update(icon).update(html.source).digest('hex').slice(0, 16);
      html.source = html.source.replace('</head>', `  <meta name="journal-version" content="${version}">\n</head>`);
      this.emitFile({ type:'asset', fileName:'version.json', source:JSON.stringify({ version }) });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source:
        `const CACHE = ${JSON.stringify('fittwin-journal-' + version)};\nconst SHELL = ${JSON.stringify(shell)};\n${template}`,
      });
      for (const [name, module] of Object.entries(ocrFiles)) {
        const source = await readFile(require.resolve(module));
        this.emitFile({ type: 'asset', fileName: 'ocr/' + name, source });
      }
    },
  }],
});

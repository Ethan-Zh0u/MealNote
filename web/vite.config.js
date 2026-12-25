import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { injectManifest } from 'workbox-build';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const ocrFiles = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'chi_sim.traineddata.gz': '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz',
  'LICENSE.txt': 'tesseract.js-core/LICENSE',
};
let outputDir;
let serviceWorker;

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
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outputDir = config.build.outDir;
    },
    async generateBundle(options, bundle) {
      const worker = await build({
        entryPoints: ['service-worker.js'], bundle: true, write: false, minify: true,
        define: { 'process.env.NODE_ENV': '"production"' },
      });
      const template = worker.outputFiles[0].text;
      const html = bundle['index.html'];
      const hash = createHash('sha256').update(template).update(html.source);
      for (const name of Object.keys(bundle).sort()) hash.update(name);
      for (const name of ['manifest.webmanifest', 'journal-192.png', 'journal-512.png', 'journal-icon-rounded.png']) {
        hash.update(await readFile(new URL('./public/' + name, import.meta.url)));
      }
      for (const [name, module] of Object.entries(ocrFiles)) {
        const source = await readFile(require.resolve(module));
        hash.update(source);
        this.emitFile({ type: 'asset', fileName: 'ocr/' + name, source });
      }
      const version = hash.digest('hex').slice(0, 16);
      html.source = html.source.replace('</head>', `  <meta name="journal-version" content="${version}">\n</head>`);
      this.emitFile({ type:'asset', fileName:'version.json', source:JSON.stringify({ version }) });
      serviceWorker = template.replace('__JOURNAL_VERSION__', version);
    },
    async writeBundle() {
      const bundlePath = join(outputDir, '.journal-sw-bundle.js');
      await writeFile(bundlePath, serviceWorker);
      try {
        await injectManifest({
          swSrc: bundlePath,
          swDest: join(outputDir, 'sw.js'),
          globDirectory: outputDir,
          globPatterns: ['**/*.{css,gz,html,js,json,png,txt,wasm,webmanifest,woff2}'],
          modifyURLPrefix: { 'index.html': '/' },
          // version.json stays network-fetched so an old worker can detect a release.
          globIgnores: ['sw.js', 'version.json', '.journal-sw-bundle.js'],
          maximumFileSizeToCacheInBytes: 25 * 1024 * 1024,
        });
      } finally {
        await rm(bundlePath, { force: true });
      }
    },
  }],
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves this site from /<repo-name>/; the deploy workflow passes
// that as BASE_PATH. Locally (npm run dev) it's served from /.
//
// The page shows Glassparency 2.0 from this repo's own source (library/v2), so
// it always demos what's in library/, released or not.
// GLASS_PKG=/path/to/a/built/package npm run dev — use a built package instead
// (library/build after `npm run build` in library/, or any other build).
const local = process.env.GLASS_PKG;
const LIB = fileURLToPath(new URL('./library', import.meta.url));
const V2 = `${LIB}/v2`;
const VERSION = JSON.parse(readFileSync(`${LIB}/npm/package.template.json`, 'utf8')).version;

export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
  // (the library's version string, as the package build fills it in)
  define: local ? {} : { __LIQUID_GLASS_VERSION__: JSON.stringify(`${VERSION}+source`) },
  resolve: {
    // (the subpath entries first: an alias to a folder can't follow the package's "exports")
    alias: local
      ? [
          { find: /^glassparency\/devtools$/, replacement: `${local}/dist/devtools.js` },
          { find: /^glassparency\/glass\.config\.json$/, replacement: `${local}/dist/glass.config.json` },
          { find: /^glassparency$/, replacement: local },
        ]
      : [
          { find: /^glassparency\/devtools$/, replacement: `${V2}/devtools.js` },
          { find: /^glassparency\/glass\.config\.json$/, replacement: `${V2}/glass.config.json` },
          { find: /^glassparency$/, replacement: `${V2}/index.js` },
        ],
    dedupe: ['react', 'react-dom', '@zumer/snapdom'],
  },
  build: {
    chunkSizeWarningLimit: 1100,
    // bench.html: the fixed benchmark page (src/bench/), published next to the demo
    rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), bench: fileURLToPath(new URL('./bench.html', import.meta.url)) } },
  },
});

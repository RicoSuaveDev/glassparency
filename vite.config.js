import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

// Dev only: POST /__report saves a test page's JSON result (capture.html ?report=1), so headless
// browsers and the iOS simulator can be tested from the command line. CAPTURE_REPORT_DIR picks the
// folder (default node_modules/.capture-reports).
const reports = {
  name: 'glassparency-test-reports',
  configureServer(server) {
    server.middlewares.use('/__report', (req, res) => {
      // (local test runs only: not through a tunnel such as ngrok)
      if (req.method !== 'POST' || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) {
        res.statusCode = 404;
        return res.end();
      }
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const dir = process.env.CAPTURE_REPORT_DIR || fileURLToPath(new URL('./node_modules/.capture-reports', import.meta.url));
        mkdirSync(dir, { recursive: true });
        const ua = (JSON.parse(body || '{}').ua || 'unknown').replace(/[^a-z0-9]+/gi, '-').slice(0, 80);
        writeFileSync(`${dir}/${Date.now()}-${ua}.json`, body);
        res.end('ok');
      });
    });
  },
};

export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react(), reports],
  // ngrok tunnels (test the dev server on a phone): their hostnames are allowed
  server: { allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.dev', '.ngrok.io'] },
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
    dedupe: ['react', 'react-dom'],
  },
  build: {
    chunkSizeWarningLimit: 1100,
    // bench.html: the fixed benchmark page (src/bench/), published next to the demo
    rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), bench: fileURLToPath(new URL('./bench.html', import.meta.url)), capture: fileURLToPath(new URL('./capture.html', import.meta.url)) } },
  },
});

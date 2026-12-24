import { defineConfig, transformWithOxc } from 'vite';
import react from '@vitejs/plugin-react';
import { earlyHighlightsScript } from './src/ratings/client.js';
import fs from 'node:fs';
import path from 'node:path';

// Dev-only endpoint serving local *.live_rating.json sidecars exported by hbra-ai.
// Strictly `apply: 'serve'` so nothing touches production `vite build`.
function auditLiveRatingDevServer() {
  return {
    name: 'hbra:audit-live-rating',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__audit_live_rating__', (req, res) => {
        try {
          const reqUrl = new URL(req.url || '', 'http://localhost');
          const rawName = (reqUrl.searchParams.get('name') || '').trim();
          const safeName = path.basename(rawName);
          if (!safeName || safeName !== rawName || !safeName.toLowerCase().endsWith('.hbr2')) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Invalid replay filename' }));
            return;
          }
          const sidecar = safeName + '.live_rating.json';
          const rootDir = server.config.root || process.cwd();
          const candidates = [];
          const envDir = (process.env.VITE_LIVE_RATING_DIR || '').trim();
          if (envDir) {
            candidates.push(path.join(envDir, sidecar));
          }
          const modelsRoot = path.resolve(rootDir, '../hbra-ai/models');
          if (fs.existsSync(modelsRoot)) {
            for (const entry of fs.readdirSync(modelsRoot, { withFileTypes: true })) {
              if (entry.isDirectory()) {
                candidates.push(path.join(modelsRoot, entry.name, 'validation_replays', sidecar));
              }
            }
          }
          const found = candidates.find((p) => fs.existsSync(p));
          if (!found) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Not found' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(fs.readFileSync(found, 'utf-8'));
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Internal error' }));
        }
      });
    },
  };
}

// JSX jest w plikach .js (spadek po Create React App), a Vite 8 czyta JSX tylko
// w .jsx/.tsx. Ten plugin zamienia JSX w plikach .js z src/ na zwykły JS,
// zanim zajmie się nimi reszta Vite.
function jsxInJs() {
  let dev = true;
  return {
    name: 'hbra:jsx-w-js',
    enforce: 'pre',
    configResolved(config) {
      dev = config.command === 'serve';
    },
    transform: {
      filter: { id: /\/src\/.*\.js$/ },
      async handler(code, id) {
        if (!code.includes('<')) return null;
        const result = await transformWithOxc(code, id, {
          lang: 'jsx',
          jsx: { runtime: 'automatic', development: dev },
        });
        return { code: result.code, map: result.map };
      },
    },
  };
}

// B-62: zapytanie o klipy „Highlights” już z index.html, równolegle z plikiem strony. Adres z tych samych zmiennych
// VITE_HBRA_*, co w kodzie strony; bez serwera (`npm start`) skryptu nie ma. Na początku <head>, bo skrypt
// za arkuszami stylów czekałby na ich pobranie.
function earlyHighlights() {
  let env = {};
  return {
    name: 'hbra:wczesne-highlights',
    configResolved(config) {
      env = config.env;
    },
    transformIndexHtml() {
      const script = earlyHighlightsScript(env);
      return script === null ? [] : [{ tag: 'script', children: script, injectTo: 'head-prepend' }];
    },
  };
}

// Build idzie do build/, jak w CRA, żeby `npm run deploy` (gh-pages -d build) się nie zmienił.
export default defineConfig({
  plugins: [auditLiveRatingDevServer(), jsxInJs(), react(), earlyHighlights()],
  // Stare hacki CSS dla IE (np. *vertical-align) Lightning CSS odrzuca; przeglądarki i tak je pomijają.
  css: { lightningcss: { errorRecovery: true } },
  // Serwer deweloperski przed startem skanuje źródła w poszukiwaniu zależności.
  // Skaner nie używa pluginów z `plugins`, więc JSX w .js trzeba mu wskazać osobno.
  optimizeDeps: { rolldownOptions: { moduleTypes: { '.js': 'jsx' } } },
  build: { outDir: 'build' },
  server: { port: 3005, strictPort: true },
  preview: { port: 3005, strictPort: true },
});

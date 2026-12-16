import { defineConfig, transformWithOxc } from 'vite';
import react from '@vitejs/plugin-react';
import { earlyHighlightsScript } from './src/ratings/client.js';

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
  plugins: [jsxInJs(), react(), earlyHighlights()],
  // Stare hacki CSS dla IE (np. *vertical-align) Lightning CSS odrzuca; przeglądarki i tak je pomijają.
  css: { lightningcss: { errorRecovery: true } },
  // Serwer deweloperski przed startem skanuje źródła w poszukiwaniu zależności.
  // Skaner nie używa pluginów z `plugins`, więc JSX w .js trzeba mu wskazać osobno.
  optimizeDeps: { rolldownOptions: { moduleTypes: { '.js': 'jsx' } } },
  build: { outDir: 'build' },
  server: { port: 3005, strictPort: true },
  preview: { port: 3005, strictPort: true },
});

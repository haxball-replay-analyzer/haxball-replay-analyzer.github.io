import ReactDOM from 'react-dom/client';
import App from './App';
import store from './store';
import { Provider } from 'react-redux';
import { startApp } from './game2.js';
import { startAnalytics } from './urlParams.js';

startAnalytics();

// Interfejs odtwarzacza HaxBall startuje przed Reactem, tak jak dawniej przy imporcie game2.js.
startApp();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <Provider store={store}>
    <App />
  </Provider>
);

// B-36, TD-033: Service Worker (public/sw.js) tylko w buildzie produkcyjnym; `npm start` bez niego, żeby
// pamięć podręczna nie podmieniała plików w czasie pracy. Po rejestracji SW dostaje listę plików wczytanych
// przed jego startem (pierwsze wejście), żeby następne otwarcie działało bez sieci.
function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL || '/';
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(base + 'sw.js', { scope: base })
      .then(() => navigator.serviceWorker.ready)
      .then(registration => {
        const urls = performance.getEntriesByType('resource').map(e => e.name)
          .concat([window.location.origin + window.location.pathname]);
        if (registration.active) registration.active.postMessage({ type: 'cache-urls', urls });
      })
      .catch(err => console.warn('HBRA: service worker not registered', err));
  });
}

registerServiceWorker();

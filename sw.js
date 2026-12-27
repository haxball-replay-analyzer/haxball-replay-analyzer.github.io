// Service Worker HBRA (B-36, TD-033). Kod HBRA, MIT. Bez zależności.
//
// Cel: strona otwiera się i analizuje pliki z dysku bez internetu, gdy była już raz otwarta online.
// - Nawigacja (index.html): najpierw sieć (nowa wersja po wdrożeniu), bez sieci kopia z pamięci podręcznej.
// - Pliki z /assets/ (nazwy z hashem, niezmienne): najpierw pamięć podręczna.
// - Inne pliki strony, czcionki Google, zasoby gry z GitHub Pages (`res.dat`, obrazki) i kafle boisk
//   z raw.githubusercontent.com: kopia od razu, odświeżenie w tle (stale-while-revalidate).
// - Nigdy z pamięci: WebSocket i API serwera, thehax.pl, Google Analytics, zapytania inne niż GET.
// `res.dat` (zasoby klienta HaxBall) nie leży w repo (licencja, decyzja 1); SW trzyma tylko kopię pobraną
// z GitHub Pages. Bez sieci i bez kopii odtwarzacz pokazuje dawny komunikat o zasobach gry (game2.js).
// Strona po rejestracji wysyła listę już wczytanych plików ({ type: 'cache-urls', urls }), bo pierwsze
// wejście odbywa się przed przejęciem strony przez SW.

const VERSION = 'v1';
const SHELL_CACHE = 'hbra-shell-' + VERSION;
const ASSET_CACHE = 'hbra-assets-' + VERSION;
const EXTERNAL_CACHE = 'hbra-external-' + VERSION;
const KNOWN_CACHES = [SHELL_CACHE, ASSET_CACHE, EXTERNAL_CACHE];

const RES_DAT_URL = 'https://kpias760.github.io/haxball-replay-analyzer.github.io/pliki/res.dat';
const SCOPE = self.registration.scope; // np. https://haxball-replay-analyzer.com/
const SHELL_URLS = ['./', 'manifest.json', 'hax.ico', 'icon-192.png', 'icon-512.png'].map(u => new URL(u, SCOPE).href);

// Zewnętrzne źródła, które warto mieć offline (tylko GET, tylko te hosty i ścieżki).
function isCachedExternal(url) {
  if (url.hostname === 'kpias760.github.io') return url.pathname.startsWith('/haxball-replay-analyzer.github.io/');
  if (url.hostname === 'raw.githubusercontent.com') return url.pathname.startsWith('/haxball-stadium-editor/');
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_URLS.map(u => shell.add(u).catch(() => null)));
    // Pliki z index.html (skrypt i style z hashem), żeby drugie wejście działało bez sieci.
    try {
      const res = await fetch(new URL('./', SCOPE).href, { cache: 'no-cache' });
      if (res.ok) {
        const html = await res.clone().text();
        await shell.put(new URL('./', SCOPE).href, res);
        const assets = await caches.open(ASSET_CACHE);
        const urls = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), m => new URL(m[1], SCOPE))
          .filter(u => u.origin === self.location.origin && u.pathname.includes('/assets/'))
          .map(u => u.href);
        await Promise.all(urls.map(u => assets.add(u).catch(() => null)));
      }
    } catch {
      // bez sieci przy instalacji: pliki dojdą przy następnych wejściach
    }
    // TD-033: zasoby gry od razu, bez czekania na pierwszą powtórkę.
    try {
      const external = await caches.open(EXTERNAL_CACHE);
      const res = await fetch(RES_DAT_URL, { mode: 'cors' });
      if (res.ok) await external.put(RES_DAT_URL, res);
    } catch {
      // bez sieci: kopia powstanie przy pierwszym udanym pobraniu
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('hbra-') && !KNOWN_CACHES.includes(n)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

// Nawigacja: każda strona aplikacji to ten sam index.html (parametry w `?…`), więc jedna kopia pod './'.
// Zapis tylko odpowiedzi HTML (np. otwarty w karcie openapi.yaml nie może zastąpić strony).
async function navigationNetworkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const shellUrl = new URL('./', SCOPE).href;
  try {
    const res = await fetch(request);
    const type = res.headers.get('content-type') || '';
    if (res.ok && type.includes('text/html') && new URL(request.url).pathname === new URL(shellUrl).pathname) {
      await cache.put(shellUrl, res.clone());
    }
    return res;
  } catch (err) {
    const cached = (await cache.match(request, { ignoreSearch: true })) || (await cache.match(shellUrl));
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(event, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);
  const refresh = fetch(event.request).then(res => {
    // odpowiedź „opaque” (czcionki bez CORS) ma status 0; zapisujemy ją, inne tylko gdy ok
    if (res.ok || res.type === 'opaque') return cache.put(event.request, res.clone()).then(() => res);
    return res;
  });
  if (cached) {
    event.waitUntil(refresh.catch(() => null));
    return cached;
  }
  return refresh;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(navigationNetworkFirst(request));
    } else if (url.pathname.includes('/assets/')) {
      event.respondWith(cacheFirst(request, ASSET_CACHE));
    } else {
      event.respondWith(staleWhileRevalidate(event, SHELL_CACHE));
    }
    return;
  }
  if (isCachedExternal(url)) event.respondWith(staleWhileRevalidate(event, EXTERNAL_CACHE));
});

// Strona: { type: 'cache-urls', urls: [...] } — pliki wczytane przed przejęciem strony przez SW.
self.addEventListener('message', event => {
  const data = event.data;
  if (!data || data.type !== 'cache-urls' || !Array.isArray(data.urls)) return;
  event.waitUntil((async () => {
    for (const raw of data.urls.slice(0, 200)) {
      let url;
      try {
        url = new URL(raw);
      } catch {
        continue;
      }
      const same = url.origin === self.location.origin;
      if (!same && !isCachedExternal(url)) continue;
      const cacheName = same ? (url.pathname.includes('/assets/') ? ASSET_CACHE : SHELL_CACHE) : EXTERNAL_CACHE;
      const cache = await caches.open(cacheName);
      if (await cache.match(url.href)) continue;
      try {
        const res = await fetch(url.href, same ? {} : { mode: url.hostname.startsWith('fonts.') ? 'no-cors' : 'cors' });
        if (res.ok || res.type === 'opaque') await cache.put(url.href, res);
      } catch {
        // pominięte: spróbuje przy następnym wejściu
      }
    }
  })());
});

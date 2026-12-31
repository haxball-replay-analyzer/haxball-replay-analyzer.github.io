// Parametry widoku w adresie strony (B-03, B-04; umowa U1 sesji 4.0.0). Kod HBRA, MIT.
//
//   parseReplayUrlParams(search) → { follow: string|null, t: { tick } | { seconds } | null, embed: boolean }
//     follow  nick gracza, za którym jedzie kamera (`?follow=<nick>`)
//     t       moment startu: `12345` (tick powtórki) albo `m:ss` / `mm:ss` / `h:mm:ss` (sekundy od początku)
//     embed   zarezerwowane (B-02), dziś bez działania
//   tickOf(t)              → tick dla seekToTick (sekundy × 60) albo null
//   startAnalytics, trackEvent, trackPage, trackFeature, setAddress: Google Analytics bez nicków (na końcu pliku)
//   viewParamsQuery(search) → `&follow=…&t=…` do doklejenia do linku `?replayId=` (pusty napis, gdy brak)
//
// Bez DOM (poza częścią GA): test w test/urlParams.test.js.

export const TICKS_PER_SECOND = 60;
const MAX_NICK_LENGTH = 100; // nick w HaxBallu ma do 25 znaków; zapas na „nick (2)” i spacje
const MAX_TICK = 1e9; // ok. 4600 h gry, dużo więcej niż limit analizy (12 h)

const TICK_RE = /^\d{1,10}$/;
const CLOCK_RE = /^(?:(\d{1,3}):)?(\d{1,4}):([0-5]\d)$/;

// `t` z adresu: tick (same cyfry) albo zegar. Zegar z godzinami wymaga minut 0–59.
export function parseTimeParam(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (s === '') return null;
  if (TICK_RE.test(s)) {
    const tick = Number(s);
    return tick <= MAX_TICK ? { tick } : null;
  }
  const m = CLOCK_RE.exec(s);
  if (!m) return null;
  const hours = m[1] === undefined ? 0 : Number(m[1]);
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  if (m[1] !== undefined && minutes > 59) return null;
  const total = hours * 3600 + minutes * 60 + seconds;
  return total * TICKS_PER_SECOND <= MAX_TICK ? { seconds: total } : null;
}

export function tickOf(t) {
  if (!t) return null;
  if (typeof t.tick === 'number') return t.tick;
  if (typeof t.seconds === 'number') return t.seconds * TICKS_PER_SECOND;
  return null;
}

function parseFollow(value) {
  if (typeof value !== 'string') return null;
  const nick = value.trim();
  if (nick === '' || nick.length > MAX_NICK_LENGTH) return null;
  return nick;
}

function parseEmbed(params) {
  if (!params.has('embed')) return false;
  const v = params.get('embed').trim().toLowerCase();
  return v !== '0' && v !== 'false' && v !== 'no';
}

export function parseReplayUrlParams(search) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  return {
    follow: parseFollow(params.get('follow')),
    t: parseTimeParam(params.get('t')),
    embed: parseEmbed(params)
  };
}

export function hasViewParams(parsed) {
  return Boolean(parsed && (parsed.follow !== null || parsed.t !== null));
}

// Link do powtórki z serwera zachowuje parametry widoku z bieżącego adresu (wspólny adres z U1).
export function viewParamsQuery(search) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  const out = new URLSearchParams();
  for (const key of ['follow', 't', 'embed']) {
    if (params.has(key)) out.set(key, params.get(key));
  }
  const s = out.toString();
  return s === '' ? '' : '&' + s;
}

// Adres po wczytaniu pliku z dysku: bez `replayId` / `thehax` poprzedniej powtórki, parametry widoku zostają.
export function searchWithoutReplay(search) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  params.delete('replayId');
  params.delete('thehax');
  const s = params.toString();
  return s === '' ? '' : '?' + s;
}

// B-14 (pole „…or paste a replay link”): link albo sam identyfikator → adres `?replayId=` / `?thehax=`.
// Przyjmuje link HBRA (`?replayId=<UUID|liczba>`), link replay.thehax.pl (UUID albo 32 znaki hex), sam UUID (HBRA) i samą liczbę
// (archiwum HBRA). Parametry widoku z wklejonego linku (`follow`, `t`) zostają. Inaczej null.
const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Identyfikator powtórki na replay.thehax.pl: UUID v4 albo 32 znaki hex bez myślników. Tej drugiej postaci
// nie wolno zamieniać na UUID: adres z dopisanymi myślnikami daje na thehax.pl 404.
const THEHAX_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9a-f]{32})$/i;
const THEHAX_HEX_IN_PATH = /\/([0-9a-f]{32})(?:\/|$)/i;

export function isThehaxId(id) {
  return typeof id === 'string' && THEHAX_ID.test(id);
}

export function replaySearchFromLink(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (s === '' || s.length > 2000) return null;
  if (/^\d{1,15}$/.test(s)) return '?replayId=' + s;
  let url;
  try {
    url = new URL(s);
  } catch {
    url = null;
  }
  if (url) {
    const view = viewParamsQuery(url.search);
    if (url.searchParams.has('replayId')) return '?replayId=' + encodeURIComponent(url.searchParams.get('replayId').trim()) + view;
    if (url.searchParams.has('thehax')) return '?thehax=' + encodeURIComponent(url.searchParams.get('thehax').trim()) + view;
    const id = UUID_IN_TEXT.exec(url.pathname)?.[0] || THEHAX_HEX_IN_PATH.exec(url.pathname)?.[1];
    if (id && /(^|\.)thehax\.pl$/i.test(url.hostname)) return '?thehax=' + id.toLowerCase() + view;
    return null;
  }
  const uuid = UUID_IN_TEXT.exec(s);
  return uuid && uuid[0].length === s.length ? '?replayId=' + uuid[0].toLowerCase() : null;
}

// B-41: adres otwarcia rekordu okrążenia („Watch lap”): ?replayId=<id>&t=<tick>&follow=<nick>
// Domyślnie start 2 s (120 ticków) przed linią mety, żeby było widać dojazd i start okrążenia.
export function watchReplayUrl(publicId, { lapStartTick, nick, leadTicks = 120 } = {}) {
  const id = publicId == null ? '' : String(publicId).trim();
  if (id === '') return null;
  const params = new URLSearchParams();
  params.set('replayId', id);
  if (Number.isSafeInteger(lapStartTick) && lapStartTick >= 0) {
    params.set('t', String(Math.max(0, lapStartTick - leadTicks)));
  }
  if (typeof nick === 'string' && nick.trim() !== '') {
    params.set('follow', nick.trim());
  }
  return '?' + params.toString();
}

// B-14 (D1/R1): adres otwarcia klipu Highlights („Watch full replay”): ?replayId=<id>&t=<startTick>&follow=<focusNick>
// Dla powtórek thehax otwieramy bezpośrednio `?thehax=<externalId>`.
export function highlightWatchSearch(item) {
  if (!item || (item.id == null && !item.externalId)) return '';
  const params = new URLSearchParams();
  if (item.source === 'thehax' && typeof item.externalId === 'string' && item.externalId.trim() !== '') {
    params.set('thehax', item.externalId.trim().toLowerCase());
  } else {
    params.set('replayId', String(item.id));
  }
  if (Number.isSafeInteger(item.startTick) && item.startTick > 0) {
    params.set('t', String(item.startTick));
  }
  if (typeof item.focusNick === 'string' && item.focusNick.trim() !== '') {
    params.set('follow', item.focusNick.trim());
  }
  return '?' + params.toString();
}

// ---- Strony z menu (decyzja 67) ----

export const PAGES = ['replays', 'racing', 'api', 'discord', 'changelog', 'ratings', 'privacy'];

// Kotwica adresu → tryb: `#api` → 'api', brak kotwicy albo nieznana → 'home'.
export function modeFromHash(hash) {
  const name = String(hash || '').replace(/^#/, '').toLowerCase();
  return PAGES.includes(name) ? name : 'home';
}

// ---- Adres strony a Google Analytics (B-43, B-66, TD-087) ----
// Adres ma nick (`follow`) i link powtórki (`replayId`, `thehax`), a Google Analytics bierze go sam do każdego
// zdarzenia. Dlatego: adres dla GA jest zawsze czyszczony (startAnalytics, trackPage), a adres strony zmienia tylko
// setAddress. Zdarzenia bez nicków, nazw plików, nazw drużyn, identyfikatorów powtórek i wpisanego tekstu.

const ANALYTICS_ID = 'UA-167792567-1'; // przekazuje dane do GA4 (Connected Site Tag)
const ANALYTICS_HOSTS = ['haxball-replay-analyzer.com', 'www.haxball-replay-analyzer.com']; // nie z localhost
let analyticsOn = false;
let trackedPage = '/';
const trackedFeatures = new Set(); // funkcje użyte przy bieżącej powtórce

// Widok strony → ścieżka w GA; odtwarzacz i „Game Stats” to strona główna (mają własne zdarzenia).
export function analyticsPath(page) {
  return PAGES.includes(page) ? '/' + page : '/';
}

// Adres dla GA: podstrona z kotwicy (`#racing` → `/racing`), z parametrów tylko kampania (`utm_*`, `gclid`).
export function analyticsUrl(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return '';
  }
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (/^utm_[a-z_]+$/.test(key) || key === 'gclid') kept.append(key, value);
  }
  const page = analyticsPath(url.hash.slice(1).toLowerCase());
  const query = kept.toString();
  return url.origin + (page === '/' ? url.pathname : page) + (query === '' ? '' : '?' + query);
}

// Raz, przed startem aplikacji. Skrypt Google wczytujemy dopiero po `set`: po wczytaniu sam wysyła page_view.
// `set` działa na wszystkie zdarzenia; parametry w `config` nie dochodzą do GA4 (sprawdzone 2026-12-24).
export function startAnalytics() {
  // „Wstecz”, „Dalej” i ręczna zmiana kotwicy: obsługuje je Home.js, a tag Google ich nie widzi (wysłałby pełny adres).
  // Ten nasłuch musi być pierwszy, więc jest tu, przed skryptem Google, na każdym adresie (także localhost).
  window.addEventListener('popstate', ev => { ev.stopImmediatePropagation(); navigationHandler(); });
  window.addEventListener('hashchange', ev => ev.stopImmediatePropagation());
  if (!ANALYTICS_HOSTS.includes(window.location.hostname)) return;
  analyticsOn = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); }; // tag Google czyta obiekt `arguments`, nie tablicę
  trackedPage = analyticsPath(window.location.hash.slice(1).toLowerCase());
  const page = { page_location: analyticsUrl(window.location.href) };
  if (document.referrer) page.page_referrer = analyticsUrl(document.referrer);
  window.gtag('set', page);
  window.gtag('js', new Date());
  window.gtag('config', ANALYTICS_ID);
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ANALYTICS_ID;
  document.head.appendChild(script);
}

// Jedyna droga zmiany adresu strony. Tag Google podmienia `history.pushState` i `replaceState`, żeby wysyłać
// page_view z pełnym adresem; metody z prototypu go omijają.
// Wpis historii pamięta, która powtórka była wtedy otwarta (`replay`, 0 = żadna): po „Wstecz” Home.js wie, czy
// odtwarzacz zostaje. Potrzebne dla plików z dysku, które nie mają adresu.
let openReplay = 0;
let navigationHandler = function () { };

export function setAddress(url, { push = false } = {}) {
  const method = push ? 'pushState' : 'replaceState';
  window.History.prototype[method].call(window.history, { replay: openReplay }, '', url);
}

export function setOpenReplay(id) {
  openReplay = id;
}

export function getOpenReplay() {
  return openReplay;
}

export function setNavigationHandler(fn) {
  navigationHandler = fn;
}

// Klik w link strony; Ctrl, Shift i Cmd zostają przeglądarce (nowa karta, nowe okno).
export function onPlainClick(action) {
  return function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    action();
  };
}

export function trackEvent(name, params) {
  if (analyticsOn) window.gtag('event', name, params);
}

export function trackPage(page) {
  const path = analyticsPath(page);
  if (!analyticsOn || path === trackedPage) return;
  trackedPage = path;
  window.gtag('set', { page_location: window.location.origin + path });
  window.gtag('event', 'page_view');
}

// `feature_used`: każda funkcja najwyżej raz na powtórkę; `resetFeatures` przy otwarciu nowej.
export function trackFeature(feature) {
  if (trackedFeatures.has(feature)) return;
  trackedFeatures.add(feature);
  trackEvent('feature_used', { feature });
}

export function resetFeatures() {
  trackedFeatures.clear();
}

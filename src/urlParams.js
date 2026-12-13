// Parametry widoku w adresie strony (B-03, B-04; umowa U1 sesji 4.0.0). Kod HBRA, MIT.
//
//   parseReplayUrlParams(search) → { follow: string|null, t: { tick } | { seconds } | null, embed: boolean }
//     follow  nick gracza, za którym jedzie kamera (`?follow=<nick>`)
//     t       moment startu: `12345` (tick powtórki) albo `m:ss` / `mm:ss` / `h:mm:ss` (sekundy od początku)
//     embed   zarezerwowane (B-02), dziś bez działania
//   tickOf(t)              → tick dla seekToTick (sekundy × 60) albo null
//   viewParamsQuery(search) → `&follow=…&t=…` do doklejenia do linku `?replayId=` (pusty napis, gdy brak)
//
// Bez DOM: test w test/urlParams.test.js.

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
// Przyjmuje link HBRA (`?replayId=<UUID|liczba>`), link replay.thehax.pl z UUID, sam UUID (HBRA) i samą liczbę
// (archiwum HBRA). Parametry widoku z wklejonego linku (`follow`, `t`) zostają. Inaczej null.
const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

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
    const uuid = UUID_IN_TEXT.exec(url.pathname);
    if (uuid && /(^|\.)thehax\.pl$/i.test(url.hostname)) return '?thehax=' + uuid[0].toLowerCase() + view;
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
export function highlightWatchSearch(item) {
  if (!item || item.id == null) return '';
  const params = new URLSearchParams();
  params.set('replayId', String(item.id));
  if (Number.isSafeInteger(item.startTick) && item.startTick > 0) {
    params.set('t', String(item.startTick));
  }
  if (typeof item.focusNick === 'string' && item.focusNick.trim() !== '') {
    params.set('follow', item.focusNick.trim());
  }
  return '?' + params.toString();
}

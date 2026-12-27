import { createSlice } from '@reduxjs/toolkit'

// B-15 / B-46: filtry listy powtórek. Pole „Search in” wybiera jeden rodzaj tekstu; nicki (`players`)
// to osobne etykiety, wszystkie muszą być w jednej powtórce (serwer: replayListQuery.js, `players`).
// `stadium`: cała nazwa mapy z przycisku przy powtórce („Other replays on this map”).
export const SEARCH_IN = ['player', 'goal', 'team', 'replay', 'stadium'];
export const MAX_PLAYERS = 5;

// Tryby gry w filtrze (grupy rodzin stadionu; serwer: replayListQuery.js MODE_FAMILIES). Kolejność = przyciski.
export const MODES = [
  ['football', 'Football'],
  ['futsal', 'Futsal'],
  ['rs', 'Real Soccer'],
  ['hockey', 'Hockey'],
  ['space', 'SpaceBounce'],
  ['race', 'Racing'],
  ['other', 'Other'],
];

export const RATING_FILTERS = [
  ['any', 'All rated'],
  ['3v3_big', '3v3 Big'],
  ['3v3_futsal_eu', '3v3 Futsal (EU)'],
  ['3v3_futsal_latam', '3v3 Futsal (LatAm)'],
  ['4v4_futsal_eu', '4v4 Futsal (EU)'],
  ['4v4_futsal_latam', '4v4 Futsal (LatAm)'],
  ['5v5_futsal_latam', '5v5 Futsal (LatAm)'],
];

export const SOURCES = [
  ['hbra', 'HBRA'],
  ['thehax', 'thehax.pl'],
];

export const initialFilters = {
  searchIn: 'player',
  searchText: '',
  players: [], // [{ text, exact }]: exact = cały nick (klik w nick), inaczej fragment
  stadium: null,
  modes: [], // klucze z MODES; pusto = wszystkie tryby
  ratingProfile: null,
  source: null, // 'hbra' | 'thehax' | null (wszystkie)
  period: 'week',
  startDate: null,
  endDate: null,
};

// Komunikat listy dla serwera z bieżących filtrów (`top10 filtered` albo `next10 filtered`).
// Pola filterX zostają dla zgodności z protokołem (TD-022); w trybie „player” tekst idzie w `players`.
export function listMessage(filters, replaysType, header = 'top10 filtered', alreadyLoaded) {
  const mode = filters.searchIn;
  const msg = {
    header,
    replaysType,
    period: filters.period,
    searchText: mode === 'player' ? '' : filters.searchText,
    filterPlayer: mode === 'player',
    filterGoal: mode === 'goal',
    filterTeam: mode === 'team',
    filterReplay: mode === 'replay',
    filterStadium: mode === 'stadium',
    filterSpaceMode: false, // dawne pola „Only SpaceMode / Only Real Soccer”: teraz tryby `space` i `rs`
    filterRealSoccer: false,
    modes: filters.modes,
    ratingProfile: filters.ratingProfile,
    source: filters.source,
    players: filters.players,
    stadium: filters.stadium,
    startDate: filters.startDate,
    endDate: filters.endDate,
  };
  if (alreadyLoaded !== undefined) msg.alreadyLoaded = alreadyLoaded;
  return msg;
}

// B-41 (umowa U3): zakładka „Racing”, tory i rekordy okrążeń z serwera (wiadomości WS `tracks` i `trackRecords`).
// Funkcje niżej sprawdzają odpowiedź serwera (złe pola odpadają) i nie importują niczego poza Redux Toolkit,
// więc test w Node może wczytać ten plik tak jak test/ratings.test.js.
export const TRACK_RECORDS_LIMIT = 50; // ile rekordów prosimy (serwer: limit ≤ 100, domyślnie 50)
export const TRACK_RECORDS_SHOWN = 10; // ilu kierowców widać od razu (BACKLOG B-41: 10 najszybszych)
export const RACING_TIMEOUT_MS = 10000; // brak odpowiedzi w tym czasie: stan „serwer nie odpowiada”
export const TRACKS_FRESH_MS = 5 * 60 * 1000; // ponowne otwarcie zakładki w tym czasie: bez nowego zapytania

const MAX_OUTLINE_POINTS = 256;
const COUNTRY_RE = /^[a-z]{2,3}$/;
const PUBLIC_ID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[1-9][0-9]{0,14})$/i;

function text(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function lapTime(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

// Link do powtórki: UUID (`PublicId`) albo numer z archiwum; inne wartości odpadają.
export function replayTarget(value) {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  return PUBLIC_ID_RE.test(s) ? s.toLowerCase() : null;
}

function countryOf(value) {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return COUNTRY_RE.test(s) ? s : null;
}

// Zarys toru (B-56, umowa U2): `[[x, y], …]` albo `{ v: 1, points: [[x, y], …] }`. Zostają punkty
// ze skończonymi liczbami; mniej niż 3 punkty = brak zarysu (null).
export function parseOutline(value) {
  const points = Array.isArray(value) ? value : value && typeof value === 'object' && Array.isArray(value.points) ? value.points : null;
  if (points === null) return null;
  const out = [];
  for (const p of points) {
    if (out.length >= MAX_OUTLINE_POINTS) break;
    if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) out.push([p[0], p[1]]);
  }
  return out.length >= 3 ? out : null;
}

export function parseTrack(t) {
  if (t === null || typeof t !== 'object' || typeof t.trackHash !== 'string' || t.trackHash.trim() === '') return null;
  const b = t.bestLap !== null && typeof t.bestLap === 'object' ? t.bestLap : null;
  const ms = b ? lapTime(b.ms) : null;
  return {
    trackHash: t.trackHash.trim().slice(0, 128),
    name: text(t.name, 100).trim() || 'Unnamed track',
    country: countryOf(t.country),
    races: count(t.races),
    drivers: count(t.drivers),
    versions: count(t.versions),
    bestLap: ms === null ? null : {
      ms,
      nick: text(b.nick, 30),
      country: countryOf(b.country),
      replayPublicId: replayTarget(b.replayPublicId),
      date: text(b.date, 30) || null
    },
    outline: parseOutline(t.outline)
  };
}

// Odpowiedź `{ header: 'tracks', tracks: [...] }`: tory z poprawnym `trackHash`, każdy raz.
export function parseTracksMessage(x) {
  const list = x && Array.isArray(x.tracks) ? x.tracks : [];
  const seen = new Set();
  const tracks = [];
  for (const raw of list) {
    const t = parseTrack(raw);
    if (t === null || seen.has(t.trackHash)) continue;
    seen.add(t.trackHash);
    tracks.push(t);
  }
  return tracks;
}

export function parseRecord(r) {
  if (r === null || typeof r !== 'object') return null;
  const lapMs = lapTime(r.lapMs);
  const nick = text(r.nick, 30);
  if (lapMs === null || nick === '') return null;
  return {
    rank: Number.isSafeInteger(r.rank) && r.rank > 0 ? r.rank : null,
    nick,
    country: countryOf(r.country),
    lapMs,
    lapStartTick: Number.isSafeInteger(r.lapStartTick) && r.lapStartTick >= 0 ? r.lapStartTick : null,
    clean: r.clean === undefined ? true : Boolean(r.clean),
    replayPublicId: replayTarget(r.replayPublicId),
    date: text(r.date, 30) || null
  };
}

// Rekordy od najszybszego; przy tym samym czasie wcześniejszy wynik wyżej (potem nick). Jeden wynik na nick
// (serwer już tak wysyła). Miejsce liczone tutaj: ten sam czas = to samo miejsce („1, 1, 3”).
export function sortRecords(records) {
  const time = (d) => {
    const ms = d ? Date.parse(d) : NaN;
    return Number.isFinite(ms) ? ms : Infinity;
  };
  const sorted = records
    .filter(Boolean)
    .slice()
    .sort((a, b) => a.lapMs - b.lapMs || time(a.date) - time(b.date) || (a.nick < b.nick ? -1 : a.nick > b.nick ? 1 : 0));
  const seen = new Set();
  const out = [];
  for (const r of sorted) {
    if (seen.has(r.nick)) continue;
    seen.add(r.nick);
    const prev = out[out.length - 1];
    out.push({ ...r, rank: prev && prev.lapMs === r.lapMs ? prev.rank : out.length + 1 });
  }
  return out;
}

// Odpowiedź `{ header: 'trackRecords', trackHash, track, records }`; null bez `trackHash`.
export function parseTrackRecordsMessage(x) {
  if (!x || typeof x.trackHash !== 'string' || x.trackHash.trim() === '') return null;
  const trackHash = x.trackHash.trim().slice(0, 128);
  const track = x.track && typeof x.track === 'object' ? parseTrack({ ...x.track, trackHash }) : null;
  const records = sortRecords((Array.isArray(x.records) ? x.records : []).map(parseRecord));
  return { trackHash, track, records };
}

// B-69: kierowcy do szukania po nicku. Odpowiedź `{ header: 'drivers', drivers: [{ nick, country, tracks, records }] }`.
function parseDriver(d) {
  if (d === null || typeof d !== 'object' || text(d.nick, 30) === '') return null;
  return { nick: text(d.nick, 30), country: countryOf(d.country), tracks: count(d.tracks), records: count(d.records) };
}

export function parseDriversMessage(x) {
  return (x && Array.isArray(x.drivers) ? x.drivers : []).map(parseDriver).filter(Boolean);
}

// Odpowiedź `{ header: 'driverRecords', nick, driver, records }`: tory kierowcy w kolejności serwera (od najlepszego
// miejsca); null bez nicku.
export function parseDriverRecordsMessage(x) {
  if (!x || text(x.nick, 30) === '') return null;
  const records = (Array.isArray(x.records) ? x.records : []).map((raw) => {
    const r = parseRecord(raw);
    if (r === null || r.rank === null || typeof raw.trackHash !== 'string' || raw.trackHash === '') return null;
    return {
      ...r,
      trackHash: raw.trackHash.slice(0, 128),
      trackName: text(raw.trackName, 100).trim() || 'Unnamed track',
      trackCountry: countryOf(raw.trackCountry),
      drivers: count(raw.drivers),
      gapMs: count(raw.gapMs)
    };
  }).filter(Boolean);
  return { nick: text(x.nick, 30), driver: parseDriver(x.driver ?? null), records };
}

// Klucz w `racing.driverRecords`; przedrostek, bo nick może być dowolnym napisem (też `__proto__`).
export const driverKey = (nick) => 'n:' + nick.slice(0, 30);

// Kolejność listy torów (przyciski nad listą).
export const TRACK_SORTS = [
  ['races', 'Most raced'],
  ['drivers', 'Most drivers'],
  ['recent', 'Newest record'],
  ['name', 'Name'],
];

// `reverse`: odwrotna kolejność (drugi klik w nagłówek kolumny); tory bez rekordu zostają na końcu.
export function sortTracks(tracks, key, reverse = false) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.trackHash < b.trackHash ? -1 : a.trackHash > b.trackHash ? 1 : 0);
  const recordDate = (t) => {
    const ms = t.bestLap && t.bestLap.date ? Date.parse(t.bestLap.date) : NaN;
    return Number.isFinite(ms) ? ms : -Infinity;
  };
  const cmp = {
    races: (a, b) => b.races - a.races || byName(a, b),
    drivers: (a, b) => b.drivers - a.drivers || byName(a, b),
    recent: (a, b) => (recordDate(b) === recordDate(a) ? 0 : recordDate(b) > recordDate(a) ? 1 : -1) || byName(a, b),
    holder: (a, b) => (a.bestLap && b.bestLap ? a.bestLap.nick.localeCompare(b.bestLap.nick, 'en', { sensitivity: 'base' }) : 0) || byName(a, b),
    name: byName
  }[key] || byName;
  const emptyLast = key === 'recent' || key === 'holder' ? (a, b) => (a.bestLap ? 0 : 1) - (b.bestLap ? 0 : 1) : () => 0;
  return tracks.slice().sort((a, b) => emptyLast(a, b) || (reverse ? cmp(b, a) : cmp(a, b)));
}

// Porównanie w polu szukania: bez wielkości liter i ogonków.
function folded(value) {
  return typeof value === 'string' ? value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() : '';
}

// Pole „Find a track or driver”: fragment nazwy toru albo nicku rekordzisty.
export function filterTracks(tracks, query) {
  const q = folded(query);
  return q === '' ? tracks : tracks.filter((t) => folded(t.name).includes(q) || (t.bestLap !== null && folded(t.bestLap.nick).includes(q)));
}

export const DRIVER_QUERY_MIN = 2; // od ilu znaków szukamy kierowców

// Kierowcy z fragmentem nicku: najpierw nick równy, potem od początku, potem reszta (w grupie kolejność serwera).
export function findDrivers(drivers, query) {
  const q = folded(query);
  if (q.length < DRIVER_QUERY_MIN) return [];
  const place = (nick) => (nick === q ? 0 : nick.startsWith(q) ? 1 : nick.includes(q) ? 2 : 3);
  return drivers.map((d) => [place(folded(d.nick)), d]).filter(([p]) => p < 3).sort((a, b) => a[0] - b[0]).map(([, d]) => d);
}

const initialRacing = {
  tracks: [],
  tracksStatus: 'idle', // idle | loading | ready | timeout
  tracksLoadedAt: null,
  // Otwarte widoki, ostatni na ekranie: { track: trackHash } albo { driver: nick }; pusto = lista torów
  trail: [],
  drivers: [],
  driversStatus: 'idle', // idle | loading | ready | timeout
  driverRecords: {}, // driverKey(nick) → { status, driver, records }
  records: {} // trackHash → { status: 'loading' | 'ready' | 'timeout', track, records }
};

export const replaysSlice = createSlice({
  name: 'replays',
  initialState: {
    replays: { replays: [], matches: [], goals: [], players: [], teams: [], ratings: [], replayId: [] },
    type: 'mostViewed',
    loaded: false,
    filters: initialFilters,
    loadingMore: false,
    allReplaysLoaded: false,
    listTimedOut: false,
    listError: false,
    racing: initialRacing
  },
  reducers: {
    // B-46: kolejne 10 bez nowych powtórek (Home nie woła wtedy addMoreReplays): koniec listy.
    setAllReplaysLoaded: (state, action) => {
      state.allReplaysLoaded = Boolean(action.payload)
    },
    requestTracks: (state) => {
      state.racing.tracksStatus = 'loading'
    },
    receiveTracks: (state, action) => {
      state.racing.tracks = action.payload
      state.racing.tracksStatus = 'ready'
      state.racing.tracksLoadedAt = Date.now()
    },
    tracksTimedOut: (state) => {
      if (state.racing.tracksStatus === 'loading') state.racing.tracksStatus = 'timeout'
    },
    selectTrack: (state, action) => {
      state.racing.trail = action.payload ? [{ track: action.payload }] : []
    },
    // Tor z widoku kierowcy albo kierowca z tabeli toru: „Back” wraca do poprzedniego widoku.
    openRacingView: (state, action) => {
      state.racing.trail = state.racing.trail.concat(action.payload).slice(-20)
    },
    racingBack: (state) => {
      state.racing.trail.pop()
    },
    requestDrivers: (state) => {
      state.racing.driversStatus = 'loading'
    },
    receiveDrivers: (state, action) => {
      state.racing.drivers = action.payload
      state.racing.driversStatus = 'ready'
    },
    driversTimedOut: (state) => {
      if (state.racing.driversStatus === 'loading') state.racing.driversStatus = 'timeout'
    },
    requestDriverRecords: (state, action) => {
      const key = driverKey(action.payload);
      const old = state.racing.driverRecords[key];
      state.racing.driverRecords[key] = { status: 'loading', driver: old ? old.driver : null, records: old ? old.records : [] }
    },
    receiveDriverRecords: (state, action) => {
      const { nick, driver, records } = action.payload;
      state.racing.driverRecords[driverKey(nick)] = { status: 'ready', driver, records }
    },
    driverRecordsTimedOut: (state, action) => {
      const r = state.racing.driverRecords[driverKey(action.payload)];
      if (r && r.status === 'loading') r.status = 'timeout'
    },
    requestTrackRecords: (state, action) => {
      const old = state.racing.records[action.payload];
      state.racing.records[action.payload] = { status: 'loading', track: old ? old.track : null, records: old ? old.records : [] }
    },
    receiveTrackRecords: (state, action) => {
      const { trackHash, track, records } = action.payload;
      state.racing.records[trackHash] = { status: 'ready', track, records }
    },
    trackRecordsTimedOut: (state, action) => {
      const r = state.racing.records[action.payload];
      if (r && r.status === 'loading') r.status = 'timeout'
    },
    setReplays: (state, action) => {
      state.replays = action.payload
      state.allReplaysLoaded = action.payload.replays.length < 10
      state.listError = false
    },
    addMoreReplays: (state, action) => {
      if (!state.allReplaysLoaded) {
        state.replays = {
          goals: state.replays.goals.concat(action.payload.goals),
          matches: state.replays.matches.concat(action.payload.matches),
          players: state.replays.players.concat(action.payload.players),
          replayId: state.replays.replayId.concat(action.payload.replayId),
          replays: state.replays.replays.concat(action.payload.replays),
          teams: state.replays.teams.concat(action.payload.teams),
          ratings: (state.replays.ratings || []).concat(action.payload.ratings || [])
        }
        state.allReplaysLoaded = action.payload.replays.length < 10
      }
    },
    setReplaysType: (state, action) => {
      state.type = action.payload
    },
    setReplaysLoaded: (state, action) => {
      state.loaded = action.payload
      state.listTimedOut = false
      if (action.payload) state.listError = false
    },
    // B-15: serwer nie odpowiedział na listę w czasie (ReplaysList); nowe zapytanie (setReplaysLoaded) czyści.
    listTimedOut: (state) => {
      if (!state.loaded) state.listTimedOut = true
    },
    listFailed: (state) => {
      state.listError = true
      state.loaded = false
      state.listTimedOut = false
    },
    moreListFailed: (state) => {
      state.listError = true
      state.loadingMore = false
    },
    setSearchIn: (state, action) => {
      if (SEARCH_IN.includes(action.payload)) state.filters.searchIn = action.payload
    },
    setSearchText: (state, action) => {
      state.filters.searchText = action.payload
    },
    // Etykieta nicku z pola wyszukiwania (fragment); powtórzony nick i ponad MAX_PLAYERS pomijane.
    addPlayer: (state, action) => {
      const text = String(action.payload.text || '').trim().slice(0, 30);
      const exact = action.payload.exact === true;
      if (text === '' || state.filters.players.length >= MAX_PLAYERS) return;
      if (state.filters.players.some((p) => p.text.toLowerCase() === text.toLowerCase())) return;
      state.filters.players.push({ text, exact });
    },
    removePlayer: (state, action) => {
      state.filters.players.splice(action.payload, 1)
    },
    setStadium: (state, action) => {
      state.filters.stadium = action.payload || null
    },
    // Klik w nick albo w mapę na karcie: tylko ten jeden filtr (rodzaj listy i okres zostają).
    showOnly: (state, action) => {
      const { period } = state.filters;
      state.filters = { ...initialFilters, period, ...action.payload };
    },
    resetFilters: (state) => {
      state.filters = initialFilters
    },
    // Przycisk trybu włącza / wyłącza tryb; pusta lista = wszystkie (przycisk „All”).
    setModes: (state, action) => {
      state.filters.modes = action.payload
    },
    setRatingProfile: (state, action) => {
      state.filters.ratingProfile = action.payload || null
    },
    setSource: (state, action) => {
      state.filters.source = action.payload === 'hbra' || action.payload === 'thehax' ? action.payload : null
    },
    setStartDate: (state, action) => {
      state.filters.startDate = action.payload
    },
    setEndDate: (state, action) => {
      state.filters.endDate = action.payload
    },
    setPeriodState: (state, action) => {
      state.filters.period = action.payload
    },
    setLoadingMore: (state, action) => {
      state.loadingMore = action.payload
    },
  },
})

export const {
  setReplays, addMoreReplays, setReplaysType, setReplaysLoaded, setSearchIn, setSearchText, addPlayer, removePlayer,
  setStadium, showOnly, resetFilters, setModes, setRatingProfile, setSource, setStartDate, setEndDate, setPeriodState,
  setLoadingMore, setAllReplaysLoaded, listTimedOut, listFailed, moreListFailed, requestTracks, receiveTracks, tracksTimedOut, selectTrack, requestTrackRecords,
  receiveTrackRecords, trackRecordsTimedOut, openRacingView, racingBack, requestDrivers, receiveDrivers, driversTimedOut,
  requestDriverRecords, receiveDriverRecords, driverRecordsTimedOut
} = replaysSlice.actions

// B-41: wiadomość z serwera dla zakładki „Racing” → akcja Redux albo null (inne nagłówki).
// Home.js (receiveMessage) woła: `const a = racingMessageAction(x); if (a) dispatch(a);`
export function racingMessageAction(x) {
  if (!x || typeof x !== 'object') return null;
  if (x.header === 'tracks') return receiveTracks(parseTracksMessage(x));
  if (x.header === 'drivers') return receiveDrivers(parseDriversMessage(x));
  if (x.header === 'driverRecords') {
    const parsed = parseDriverRecordsMessage(x);
    return parsed === null ? null : receiveDriverRecords(parsed);
  }
  if (x.header === 'trackRecords') {
    const parsed = parseTrackRecordsMessage(x);
    return parsed === null ? null : receiveTrackRecords(parsed);
  }
  return null;
}

export default replaysSlice.reducer

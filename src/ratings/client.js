export const PRODUCTION_API_URL = 'https://api.haxball-replay-analyzer.com';
export const PRODUCTION_SOCKET_URL = 'wss://api.haxball-replay-analyzer.com/ws';
export const BIG_3V3_PHYSICS_SHA256 = '18390683bb001741ba1742b976fc8258a3d56f20979034a23f0e60e5ca254c33';
export const MIN_PLAYER_RATING_MINUTES = 0.5;

export const SUPPORTED_RATING_PROFILES = Object.freeze({
  '3v3_big': Object.freeze({
    profileKey: '3v3_big',
    label: '3v3 Big',
    physicsSha256: BIG_3V3_PHYSICS_SHA256
  }),
  '3v3_futsal_eu': Object.freeze({
    profileKey: '3v3_futsal_eu',
    label: '3v3 Futsal (EU)',
    physicsSha256: null
  }),
  '3v3_futsal_latam': Object.freeze({
    profileKey: '3v3_futsal_latam',
    label: '3v3 Futsal (LatAm)',
    physicsSha256: null
  }),
  '4v4_futsal_eu': Object.freeze({
    profileKey: '4v4_futsal_eu',
    label: '4v4 Futsal (EU)',
    physicsSha256: null
  }),
  '4v4_futsal_latam': Object.freeze({
    profileKey: '4v4_futsal_latam',
    label: '4v4 Futsal (LatAm)',
    physicsSha256: null
  }),
  '5v5_futsal_latam': Object.freeze({
    profileKey: '5v5_futsal_latam',
    label: '5v5 Futsal (LatAm)',
    physicsSha256: null
  })
});

export const PROFILE_LABELS = Object.freeze({
  '3v3_big': '3v3 Big',
  '3v3_futsal_eu': '3v3 Futsal (EU)',
  '3v3_futsal_latam': '3v3 Futsal (LatAm)',
  '4v4_futsal_eu': '4v4 Futsal (EU)',
  '4v4_futsal_latam': '4v4 Futsal (LatAm)',
  '5v5_futsal_latam': '5v5 Futsal (LatAm)'
});

const PROFILE_BY_PHYSICS = new Map(
  Object.values(SUPPORTED_RATING_PROFILES)
    .filter((p) => typeof p.physicsSha256 === 'string' && p.physicsSha256)
    .map((p) => [p.physicsSha256, p])
);

export const RATING_COMPONENTS = Object.freeze([
  Object.freeze({ key: 'attack', label: 'Attack' }),
  Object.freeze({ key: 'defense', label: 'Defense' }),
  Object.freeze({ key: 'duels5050', label: '50/50 Duels' }),
  Object.freeze({ key: 'offBall', label: 'Off-ball' }),
  Object.freeze({ key: 'errors', label: 'Errors' })
]);

export const INELIGIBLE_REASON_LABELS = Object.freeze({
  wrong_profile: 'Ratings are not available for this map or mode.',
  too_short: 'Not rated — match was too short.',
  afk: 'Not rated — an inactive player was detected.',
  roster_churn: 'Not rated — uneven teams or excessive lineup changes.',
  long_pause: 'Not rated — match had a long pause.',
  troll_own_goals: 'Not rated — match had repeated own goals.',
  low_activity: 'Not rated — very low ball activity.',
  no_playing_ticks: 'Not rated — no active play ticks.'
});

export function resolveApiBaseUrl(env = import.meta.env) {
  const fromEnv = typeof env?.VITE_HBRA_API_URL === 'string' ? env.VITE_HBRA_API_URL.trim() : '';
  const url = fromEnv !== '' ? fromEnv : env?.PROD ? PRODUCTION_API_URL : 'off';
  if (!url || url === 'off') return null;
  return url.replace(/\/+$/, '');
}

// Adres serwera powtórek (TD-012, TD-021). VITE_HBRA_SOCKET_URL: adres ws:// albo wss://, albo `off` (bez serwera).
// Domyślnie: build (`npm run build`, `npm run deploy`) łączy się z serwerem produkcyjnym,
// `npm start` nie łączy się z żadnym (połączona strona wysyła wczytane pliki na serwer).
export function resolveSocketUrl(env = import.meta.env) {
  const fromEnv = typeof env?.VITE_HBRA_SOCKET_URL === 'string' ? env.VITE_HBRA_SOCKET_URL.trim() : '';
  const url = fromEnv !== '' ? fromEnv : env?.PROD ? PRODUCTION_SOCKET_URL : 'off';
  return url === 'off' ? null : url;
}

// TD-091: wysyłka plików i ich statystyk. Serwer nie pisze w odpowiedzi, którego pliku dotyczy, więc następny plik
// czeka, aż serwer odpowie na poprzedni. Statystyki należą do swojego pliku i idą dopiero z jego numerem,
// niezależnie od tego, co było pierwsze: koniec analizy czy odpowiedź serwera.
// sendFile(upload, bytes): wysyła plik; sendStats(upload, message): wysyła `setStats` z numerem powtórki.
export function createUploads({ sendFile, sendStats }) {
  let waiting = []; // { upload, bytes }
  let inFlight = null; // plik wysłany, bez odpowiedzi serwera

  function sendNext() {
    if (inFlight !== null || waiting.length === 0) return;
    const { upload, bytes } = waiting.shift();
    inFlight = upload;
    sendFile(upload, bytes);
  }

  // Odpowiedź serwera na wysłany plik; null, gdy żaden nie czeka.
  function answered() {
    const upload = inFlight;
    inFlight = null;
    return upload;
  }

  function flush(upload) {
    if (upload.id === null || upload.stats === null) return;
    const message = { ...upload.stats, replayId: upload.id };
    upload.stats = null;
    upload.id = null; // serwer przyjmuje statystyki raz na powtórkę
    sendStats(upload, message);
  }

  return {
    create: (name, lastModified) => ({ name, lastModified, id: null, publicId: null, stats: null }),
    add(upload, bytes) {
      waiting.push({ upload, bytes });
      sendNext();
    },
    setStats(upload, message) {
      upload.stats = message;
      flush(upload);
    },
    // `insertedReplayId`: serwer zapisał plik
    inserted(id, publicId) {
      const upload = answered();
      if (upload !== null) {
        upload.id = id;
        upload.publicId = publicId || null;
        flush(upload);
      }
      sendNext();
      return upload;
    },
    // `uploadRejected`, `alreadyUploaded`: plik nie dostał numeru, statystyki nie idą
    refused() {
      const upload = answered();
      sendNext();
      return upload;
    },
    // Zerwane połączenie: serwer nie przyjmie już statystyk plików z tego połączenia
    reset() {
      waiting = [];
      inFlight = null;
    }
  };
}

// B-62: klipy „Highlights” na stronę główną (`GET /v1/highlights`).
// Pierwsze zapytanie wysyła skrypt wstawiony do index.html (vite.config.mjs), równolegle z plikiem strony;
// Home.js odbiera odpowiedź z `window.hbraHighlights` (Promise: treść odpowiedzi albo null przy błędzie).
// Link do powtórki i podstrony (#racing, #api…) nie pokazują klipów od razu, więc tam zapytanie wysyła dopiero Home.js.
export function earlyHighlightsScript(env) {
  const base = resolveApiBaseUrl(env);
  if (base === null || resolveSocketUrl(env) === null) return null;
  const url = JSON.stringify(`${base}/v1/highlights`).replace(/</g, '\\u003c');
  return `if(!location.hash&&!/[?&](replayId|thehax)=/.test(location.search))window.hbraHighlights=fetch(${url}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})`;
}

// Lista klipów z odpowiedzi serwera; null, gdy odpowiedź nie ma listy (błąd, starszy serwer).
export function highlightClipsOf(body) {
  if (!Array.isArray(body?.items)) return null;
  return body.items.filter((it) => it && typeof it.key === 'string' && typeof it.clip === 'string');
}

export function fetchHighlights(apiBaseUrl, fetchImpl = globalThis.fetch) {
  return fetchImpl(`${apiBaseUrl}/v1/highlights`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}

// Klipy z ostatniej wizyty: widać je od razu, zanim odpowie serwer. Limit wieku, bo powtórka mogła w tym czasie
// zniknąć z publicznej listy, a przy wyłączonym serwerze nic by jej nie podmieniło.
const CLIPS_KEY = 'hbra.highlights.v1';
export const CLIPS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function loadClips(storage, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(CLIPS_KEY));
    const age = now - saved.savedAt;
    const clips = age >= 0 && age <= CLIPS_MAX_AGE_MS ? highlightClipsOf(saved) : null;
    return clips !== null && clips.length > 0 ? clips : null;
  } catch {
    return null;
  }
}

// Pusta lista usuwa zapamiętane klipy.
export function saveClips(storage, clips, now = Date.now()) {
  try {
    if (clips.length > 0) storage.setItem(CLIPS_KEY, JSON.stringify({ savedAt: now, items: clips }));
    else storage.removeItem(CLIPS_KEY);
  } catch {
    // brak miejsca albo zablokowane localStorage: następna wizyta poczeka na serwer
  }
}

// B-64: listy ze strony głównej z ostatniej wizyty („Public replays” → Latest, „For you” → futsal, football
// i 4 tory wyścigowe). Widać je od razu, a odpowiedź serwera podmienia je w tym samym miejscu (stała wysokość
// wierszy, bez skoku). Ten sam limit wieku co klipy; każda lista ma własny czas zapisu.
const HOME_LISTS_KEY = 'hbra.homeLists.v1';
export const HOME_LIST_NAMES = Object.freeze(['latest', 'futsal', 'football', 'racing']);

function homeListItems(name, items) {
  if (!Array.isArray(items)) return null;
  const id = name === 'racing' ? 'trackHash' : 'key';
  const valid = items.filter((it) => it && typeof it[id] === 'string');
  return valid.length > 0 ? valid : null;
}

// Zapisany obiekt list albo {} (brak, uszkodzony, zablokowane localStorage).
function readHomeLists(storage) {
  try {
    const saved = JSON.parse(storage.getItem(HOME_LISTS_KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

// Zwraca { latest, futsal, football, racing }: lista albo null (brak, za stara, uszkodzona).
export function loadHomeLists(storage, now = Date.now()) {
  const saved = readHomeLists(storage);
  const out = { latest: null, futsal: null, football: null, racing: null };
  for (const name of HOME_LIST_NAMES) {
    const entry = saved[name];
    const age = entry ? now - entry.savedAt : NaN;
    if (age >= 0 && age <= CLIPS_MAX_AGE_MS) out[name] = homeListItems(name, entry.items);
  }
  return out;
}

// Pusta lista usuwa zapamiętaną listę o tej nazwie (pozostałe zostają).
export function saveHomeList(storage, name, items, now = Date.now()) {
  if (!HOME_LIST_NAMES.includes(name)) return;
  try {
    const next = readHomeLists(storage);
    const valid = homeListItems(name, items);
    if (valid !== null) next[name] = { savedAt: now, items: valid };
    else delete next[name];
    storage.setItem(HOME_LISTS_KEY, JSON.stringify(next));
  } catch {
    // brak miejsca albo zablokowane localStorage: następna wizyta poczeka na serwer
  }
}

export function getMatchRatingProfile(match) {
  const sha = match?.stadiumSummary?.physicsSha256;
  if (typeof sha !== 'string' || !sha) return null;
  return PROFILE_BY_PHYSICS.get(sha) || null;
}

export function isSupportedRatingMatch(match) {
  if (!match || typeof match !== 'object' || match.spaceMode || match.realSoccerMode) return false;
  const s = match.stadiumSummary;
  if (!s || typeof s !== 'object') return false;
  if (s.physicsSha256 === BIG_3V3_PHYSICS_SHA256) return true;
  if (s.goalCount !== 2) return false;
  if (!Array.isArray(match.redTeam) || !Array.isArray(match.blueTeam)) return false;
  if (match.redTeam.length < 3 || match.blueTeam.length < 3) return false;
  if (!Number.isFinite(s.width) || s.width < 540 || s.width > 1250) return false;
  if (!Number.isFinite(s.height) || s.height < 230 || s.height > 620) return false;
  if (!Number.isFinite(s.ballRadius) || s.ballRadius < 5.0 || s.ballRadius > 7.2) return false;
  return true;
}

export function hasSupportedRatingMatch(matches) {
  return Array.isArray(matches) && matches.some((m) => isSupportedRatingMatch(m));
}

export function resolveMatchProfileLabel(matchRating, ratings) {
  if (typeof matchRating?.profileLabel === 'string' && matchRating.profileLabel.trim()) {
    return matchRating.profileLabel.trim();
  }
  const hasConflict = Boolean(
    matchRating?.profileKey && ratings?.profileKey && ratings.profileKey !== matchRating.profileKey
  );
  if (!hasConflict && typeof ratings?.profileLabel === 'string' && ratings.profileLabel.trim()) {
    return ratings.profileLabel.trim();
  }
  const key = matchRating?.profileKey || ratings?.profileKey;
  return (key && PROFILE_LABELS[key]) || null;
}

export function shouldShowIneligibleBanner(matchRating) {
  return Boolean(
    matchRating &&
    matchRating.status === 'ineligible' &&
    matchRating.ineligibleReason !== 'wrong_profile'
  );
}

export function buildRatingsUrl(apiBaseUrl, replayTarget, { profile } = {}) {
  const base = String(apiBaseUrl || '').replace(/\/+$/, '');
  const pathUrl = `${base}/v1/replays/${encodeURIComponent(String(replayTarget))}/ratings`;
  if (typeof profile === 'string' && profile.trim()) {
    return `${pathUrl}?profile=${encodeURIComponent(profile.trim())}`;
  }
  return pathUrl;
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(err) {
  return Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'));
}

export async function pollReplayRatings({
  apiBaseUrl,
  replayTarget,
  signal,
  onUpdate,
  fetchImpl = globalThis.fetch,
  sleepImpl = defaultSleep,
  nowImpl = Date.now,
  maxDurationMs = 30000,
  initialDelayMs = 0,
  retryTransientOnInitial = false
}) {
  if (!apiBaseUrl || !replayTarget) return null;
  if (typeof fetchImpl !== 'function') return null;

  const emit = (state) => {
    if (signal?.aborted) return state;
    if (typeof onUpdate === 'function') onUpdate(state);
    return state;
  };

  const url = buildRatingsUrl(apiBaseUrl, replayTarget);
  const startedAt = nowImpl();
  let transientRetries = 0;

  try {
    if (initialDelayMs > 0) {
      await sleepImpl(initialDelayMs, signal);
    }

    while (!signal?.aborted) {
      const response = await fetchImpl(url, {
        signal,
        headers: { Accept: 'application/json' }
      });

      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (signal?.aborted) return null;

      if (response.status === 200 && body?.status === 'ready') {
        return emit({
          status: 'ready',
          profileKey: body.profileKey || null,
          profileLabel: body.profileLabel || null,
          ratingVersion: body.ratingVersion ?? 1,
          position: null,
          matches: Array.isArray(body.matches) ? body.matches : [],
          error: null
        });
      }

      if (response.status === 202 && (body?.status === 'queued' || body?.status === 'processing')) {
        const state = emit({
          status: body.status,
          profileKey: body.profileKey || null,
          profileLabel: body.profileLabel || null,
          ratingVersion: body.ratingVersion ?? 1,
          position: Number.isFinite(body.position) ? body.position : null,
          matches: null,
          error: null
        });

        const rawDelay = Number(body.retryAfterMs);
        const delay = Math.max(1500, Math.min(2000, Number.isFinite(rawDelay) ? rawDelay : 1500));
        if (nowImpl() - startedAt + delay > maxDurationMs) {
          return emit({
            ...state,
            status: 'timeout'
          });
        }

        await sleepImpl(delay, signal);
        continue;
      }

      if (retryTransientOnInitial && (response.status === 404 || response.status >= 500) && transientRetries < 2) {
        transientRetries++;
        if (nowImpl() - startedAt + 1500 <= maxDurationMs) {
          await sleepImpl(1500, signal);
          continue;
        }
      }

      const errCode = body?.error?.code || body?.error?.message || `HTTP ${response.status}`;
      return emit({
        status: 'error',
        profileKey: null,
        profileLabel: null,
        ratingVersion: null,
        position: null,
        matches: null,
        error: String(errCode)
      });
    }
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) return null;
    return emit({
      status: 'error',
      profileKey: null,
      profileLabel: null,
      ratingVersion: null,
      position: null,
      matches: null,
      error: err?.message ? String(err.message) : 'Network error'
    });
  }

  return null;
}

export function findMatchRating(ratings, matchIndex) {
  const list = ratings?.matches;
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.find((m) => m.matchIndex === matchIndex) || list[matchIndex] || null;
}

function clipNick30(nick) {
  if (typeof nick !== 'string') return '';
  return nick.slice(0, 30);
}

export function matchPlayerRatings(matchPlayers, redTeam, blueTeam, ratedPlayers) {
  const result = new Map();
  if (!Array.isArray(matchPlayers) || !Array.isArray(ratedPlayers) || ratedPlayers.length === 0) {
    return result;
  }

  const eligiblePlayers = ratedPlayers.filter(
    (rp) => rp && (rp.minutesPlayed === undefined || rp.minutesPlayed === null || Number(rp.minutesPlayed) >= MIN_PLAYER_RATING_MINUTES)
  );
  if (eligiblePlayers.length === 0) return result;

  const redSet = new Set(Array.isArray(redTeam) ? redTeam : []);
  const blueSet = new Set(Array.isArray(blueTeam) ? blueTeam : []);
  const used = new Set();

  for (const player of matchPlayers) {
    if (!player || typeof player.nick !== 'string') continue;
    const team = redSet.has(player.nick) ? 'red' : blueSet.has(player.nick) ? 'blue' : null;
    if (!team) continue;

    const targetNick = clipNick30(player.nick);
    let idx = eligiblePlayers.findIndex(
      (rp, i) => !used.has(i) && rp.team === team && clipNick30(rp.nick) === targetNick
    );
    if (idx === -1) {
      idx = eligiblePlayers.findIndex(
        (rp, i) => !used.has(i) && clipNick30(rp.nick) === targetNick
      );
    }
    if (idx !== -1) {
      used.add(idx);
      result.set(player.nick, eligiblePlayers[idx]);
    }
  }

  return result;
}

export function matchCardPlayerRatings(players, teamColor, matchRatings) {
  const result = new Map();
  if (!Array.isArray(players) || !Array.isArray(matchRatings) || matchRatings.length === 0) {
    return result;
  }

  const used = new Set();
  for (const player of players) {
    if (!player || typeof player.nick !== 'string') continue;
    const targetNick = clipNick30(player.nick);
    let idx = matchRatings.findIndex(
      (r, i) => !used.has(i) && r.Team === teamColor && clipNick30(r.Nick) === targetNick
    );
    if (idx === -1) {
      idx = matchRatings.findIndex(
        (r, i) => !used.has(i) && clipNick30(r.Nick) === targetNick
      );
    }
    if (idx !== -1) {
      used.add(idx);
      result.set(player.nick, matchRatings[idx]);
    }
  }

  return result;
}

export function ineligibleReasonLabel(reason) {
  if (!reason) return 'Not rated for this match.';
  return INELIGIBLE_REASON_LABELS[reason] || 'Not rated for this match.';
}

export function formatRatingScore(score) {
  if (score === null || score === undefined || score === '') return '';
  const n = Number(score);
  if (!Number.isFinite(n)) return '';
  return n.toFixed(1);
}

export function ratingTier(score) {
  if (score === null || score === undefined || score === '') return 'average';
  const n = Number(score);
  if (!Number.isFinite(n)) return 'average';
  const rounded = Math.round(n * 10) / 10;
  if (rounded >= 8.0) return 'elite';
  if (rounded >= 7.0) return 'good';
  if (rounded >= 5.5) return 'average';
  if (rounded >= 4.0) return 'below';
  return 'low';
}

export function formatRoleWeights(roleWeights) {
  if (!roleWeights || typeof roleWeights !== 'object') return [];
  return Object.entries(roleWeights)
    .map(([role, weight]) => ({ role, pct: Math.round(Number(weight) * 100) }))
    .filter((entry) => Number.isFinite(entry.pct) && entry.pct >= 1)
    .sort((a, b) => b.pct - a.pct);
}

export function componentBarGeometry(zValue) {
  const raw = Number(zValue);
  if (!Number.isFinite(raw)) {
    return { side: 'neutral', widthPct: 0, formatted: '0.00' };
  }
  const rounded = Math.abs(raw) < 0.005 ? 0 : raw;
  const clamped = Math.max(-3, Math.min(3, rounded));
  const widthPct = Math.round((Math.abs(clamped) / 3) * 1000) / 10;
  const side = rounded > 0 ? 'positive' : rounded < 0 ? 'negative' : 'neutral';
  const formatted = (rounded > 0 ? '+' : '') + rounded.toFixed(2);
  return { side, widthPct, formatted };
}

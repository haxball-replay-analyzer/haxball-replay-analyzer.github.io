// B-44: strona główna wg trybu gracza. Kod HBRA, MIT. Bez DOM (test: test/playerMode.test.js).
//
// Tryb liczy przeglądarka (`localStorage`), nie serwer (decyzja 22: serwer nie zapisuje IP). Zasada z BACKLOG B-44:
// strona pamięta tryb ostatnich HISTORY_SIZE (50) wczytanych powtórek; tryb główny zmienia się dopiero, gdy inny
// tryb ma co najmniej SWITCH_SHARE (60%) z zapamiętanych i co najmniej MIN_REPLAYS (10) powtórek. Pierwszy tryb
// główny: ta sama zasada. Gracz z dwoma trybami po równo widzi oba segmenty (drugi tryb z udziałem co najmniej
// BOTH_SHARE, 40%, i MIN_REPLAYS). Tryb ustawiony ręcznie (`override`) wygrywa z wyliczeniem.
//
//   modeOfReplay({ isRace, stadiumNames }) → 'racing' | 'futsal' | 'football'
//   recordReplay(state, mode) → nowy stan          (stan: { v, history: [mode…], primary, override })
//   visibleModes(state) → [mode…]                  (pusta lista = brak segmentu)
//   loadState(storage) / saveState(storage, state)
//
// B-65: na końcu pliku druga rzecz zapamiętana w przeglądarce, opcja „Always open stats after loading a file”.

export const MODES = ['football', 'futsal', 'racing'];
export const HISTORY_SIZE = 50;
export const SWITCH_SHARE = 0.6;
export const BOTH_SHARE = 0.4;
export const MIN_REPLAYS = 10;
export const STORAGE_KEY = 'hbra.playerMode.v1';

export function emptyState() {
  return { v: 1, history: [], primary: null, override: null };
}

function isMode(m) {
  return MODES.indexOf(m) !== -1;
}

// Wyścig z kolektora wyścigu (B-09); futsal po nazwie stadionu albo hali z małą piłką; reszta to piłka.
export function modeOfReplay({ isRace, stadiumNames, bgTypes, ballRadii } = {}) {
  if (isRace) return 'racing';
  const names = Array.isArray(stadiumNames) ? stadiumNames : [];
  if (names.some(n => typeof n === 'string' && /futsal/i.test(n))) return 'futsal';
  const bgs = Array.isArray(bgTypes) ? bgTypes : [];
  const radii = Array.isArray(ballRadii) ? ballRadii : [];
  for (let i = 0; i < bgs.length; i++) {
    const name = typeof names[i] === 'string' ? names[i] : '';
    const r = radii[i];
    if (bgs[i] === 'hockey' && !/hockey|ice|puck/i.test(name) && typeof r === 'number' && r > 0 && r < 8) {
      return 'futsal';
    }
  }
  return 'football';
}

function counts(history) {
  const c = { football: 0, futsal: 0, racing: 0 };
  for (const m of history) if (isMode(m)) c[m] += 1;
  return c;
}

function qualifies(count, total, share) {
  return count >= MIN_REPLAYS && total > 0 && count / total >= share;
}

function computePrimary(history, current) {
  const c = counts(history);
  const total = history.length;
  for (const m of MODES) {
    if (m !== current && qualifies(c[m], total, SWITCH_SHARE)) return m;
  }
  return current;
}

export function recordReplay(state, mode) {
  const s = normalize(state);
  if (!isMode(mode)) return s;
  const history = s.history.concat([mode]).slice(-HISTORY_SIZE);
  return { ...s, history, primary: computePrimary(history, s.primary) };
}

export function setOverride(state, mode) {
  const s = normalize(state);
  return { ...s, override: isMode(mode) ? mode : null };
}

export function visibleModes(state) {
  const s = normalize(state);
  if (s.override) return [s.override];
  const c = counts(s.history);
  const total = s.history.length;
  if (!s.primary) {
    const tied = MODES.filter(m => qualifies(c[m], total, BOTH_SHARE));
    return tied.length >= 2 ? tied : [];
  }
  const out = [s.primary];
  for (const m of MODES) {
    if (m !== s.primary && qualifies(c[m], total, BOTH_SHARE)) out.push(m);
  }
  return out;
}

export function normalize(state) {
  if (!state || typeof state !== 'object' || state.v !== 1) return emptyState();
  const history = Array.isArray(state.history) ? state.history.filter(isMode).slice(-HISTORY_SIZE) : [];
  return {
    v: 1,
    history,
    primary: isMode(state.primary) ? state.primary : null,
    override: isMode(state.override) ? state.override : null
  };
}

// storage: obiekt z getItem/setItem (localStorage). Błędy (tryb prywatny, pełna pamięć) bez wyjątku.
export function loadState(storage) {
  try {
    const raw = storage && storage.getItem(STORAGE_KEY);
    return raw ? normalize(JSON.parse(raw)) : emptyState();
  } catch {
    return emptyState();
  }
}

export function saveState(storage, state) {
  try {
    if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(normalize(state)));
    return true;
  } catch {
    return false;
  }
}

// B-65, decyzja 65: „Always open stats after loading a file” (pole na dole okna statystyk), domyślnie wyłączone.
export const AUTO_STATS_KEY = 'hbra.autoStats.v1';

export function loadAutoStats(storage) {
  try {
    return Boolean(storage) && storage.getItem(AUTO_STATS_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAutoStats(storage, on) {
  try {
    if (storage) storage.setItem(AUTO_STATS_KEY, on ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

// Czy po otwarciu odtwarzacza od razu pokazać statystyki: tylko własny plik, w którym jest mecz albo wyścig
// (`replayMode` inny niż 'none'), bez wskazanej chwili ani gracza w adresie (`?t=`, `?follow=`) i tylko wtedy,
// gdy gość nie przeszedł w czasie analizy do innego widoku.
export function shouldAutoOpenStats({ enabled, origin, replayMode, viewParams, mainMode }) {
  return Boolean(enabled) && origin === 'file' && replayMode !== 'none' && !viewParams && mainMode === 'home';
}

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

export const initialFilters = {
  searchIn: 'player',
  searchText: '',
  players: [], // [{ text, exact }]: exact = cały nick (klik w nick), inaczej fragment
  stadium: null,
  modes: [], // klucze z MODES; pusto = wszystkie tryby
  ratingProfile: null,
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
    players: filters.players,
    stadium: filters.stadium,
    startDate: filters.startDate,
    endDate: filters.endDate,
  };
  if (alreadyLoaded !== undefined) msg.alreadyLoaded = alreadyLoaded;
  return msg;
}

export const replaysSlice = createSlice({
  name: 'replays',
  initialState: {
    replays: { replays: [], matches: [], goals: [], players: [], teams: [], ratings: [], replayId: [] },
    type: 'mostViewed',
    loaded: false,
    filters: initialFilters,
    loadingMore: false,
    allReplaysLoaded: false
  },
  reducers: {
    setReplays: (state, action) => {
      state.replays = action.payload
      state.allReplaysLoaded = action.payload.replays.length < 10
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
  setStadium, showOnly, resetFilters, setModes, setRatingProfile, setStartDate, setEndDate, setPeriodState,
  setLoadingMore
} = replaysSlice.actions

export default replaysSlice.reducer

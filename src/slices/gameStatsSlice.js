import { createSlice } from '@reduxjs/toolkit'

const INITIAL_RATINGS = {
  status: 'idle',
  profileKey: null,
  profileLabel: null,
  ratingVersion: null,
  position: null,
  matches: null,
  error: null
};

export const gameStatsSlice = createSlice({
  name: 'gameStats',
  initialState: {
    divStyle: {},
    matches: [],
    previousStats: [],
    playerPos: [],
    playerList: [],
    selectedMatch: 0,
    // B-31: klucz sortowania tabeli graczy ('team', 'goals', 'assists', 'kicks', 'passes', 'shots', 'bumps', 'touches', 'rating')
    selectedStat: 'team',
    selectedPlayer: -1,
    selectedHeatmap: 'Heatmap',
    connectHalves: false,
    connectedHalves: false,
    redTeamNames: [],
    blueTeamNames: [],
    race: null,
    statsMode: 'auto',
    selectedRaceSession: 0,
    selectedRaceDriver: null,
    ratings: { ...INITIAL_RATINGS },
    selectedRatingPlayer: null
  },
  reducers: {
    setDivStyle: (state, action) => {
      state.divStyle = action.payload
    },
    setStats: (state, action) => {
      // Mecze bez ani jednego ticku gry (gameTicks -1) odpadają; setPlayerPos usuwa te same indeksy (puste pozycje).
      // filter zamiast splice w pętli: splice pomijał element po usuniętym i zmieniał tablicę nadawcy (TD-011).
      var matches = action.payload.filter(match => !(match.gameTicks < 0));
      state.previousStats = state.matches;
      state.matches = matches;
      state.selectedMatch = 0;
      state.selectedPlayer = -1;
      state.selectedStat = 'team';
      state.selectedHeatmap = 'Heatmap';
      state.selectedRatingPlayer = null;
    },
    // Wybrany gracz mapy zostaje; widok bierze domyślnego, gdy nick nie grał w nowym meczu.
    showNextMatch: (state) => {
      if (state.selectedMatch < state.matches.length - 1) state.selectedMatch++;
      state.selectedRatingPlayer = null;
    },
    showPreviousMatch: (state) => {
      if (state.selectedMatch > 0) state.selectedMatch--;
      state.selectedRatingPlayer = null;
    },
    selectMatch: (state, action) => {
      state.selectedMatch = Number(action.payload);
      state.selectedRatingPlayer = null;
    },
    selectStat: (state, action) => {
      state.selectedStat = action.payload
    },
    selectPlayer: (state, action) => {
      state.selectedPlayer = action.payload
    },
    selectHeatmap: (state, action) => {
      state.selectedHeatmap = action.payload
    },
    setPlayerPos: (state, action) => {
      var x = action.payload.filter(pos => pos.length !== 0);
      // Zamrożenie z wierzchu: Immer pomija zamrożone wartości, więc nie przechodzi po wszystkich punktach
      // (wyścig 24 aut: 2,2 mln obiektów {x, y}, ok. 0,9 s blokady strony przy głębokim zamrażaniu).
      // Nikt nie zmienia playerPos poza tym reduktorem, a głęboko zamrożone było i tak tylko do odczytu.
      state.playerPos = Object.freeze(x);
    },
    setPlayerList: (state, action) => {
      state.playerList = action.payload
    },
    // Przed analizą nowej powtórki. Dawne przypisanie `state = {...}` nic nie zmieniało (TD-011).
    // Nazwy drużyn i connectHalves zostają: powtórka z serwera dostaje je przed analizą (`replaySent`).
    clearStats: (state) => {
      Object.assign(state, {
        divStyle: {},
        matches: [],
        previousStats: [],
        playerPos: [],
        playerList: [],
        selectedMatch: 0,
        selectedStat: 'team',
        selectedPlayer: -1,
        selectedHeatmap: 'Heatmap',
        race: null,
        statsMode: 'auto',
        selectedRaceSession: 0,
        selectedRaceDriver: null,
        ratings: { ...INITIAL_RATINGS },
        selectedRatingPlayer: null
      })
    },
    setRaceStats: (state, action) => {
      state.race = action.payload || null;
      state.statsMode = 'auto';
      state.selectedRaceSession = 0;
      state.selectedRaceDriver = null;
    },
    setStatsMode: (state, action) => {
      state.statsMode = action.payload;
    },
    selectRaceSession: (state, action) => {
      state.selectedRaceSession = Number(action.payload);
      state.selectedRaceDriver = null;
    },
    showNextRaceSession: (state) => {
      state.selectedRaceSession++;
      state.selectedRaceDriver = null;
    },
    showPreviousRaceSession: (state) => {
      state.selectedRaceSession--;
      state.selectedRaceDriver = null;
    },
    selectRaceDriver: (state, action) => {
      state.selectedRaceDriver = action.payload;
    },
    setConnectHalves: (state, action) => {
      state.connectHalves = action.payload
    },
    setRedTeamName: (state, action) => {
      state.redTeamNames[action.payload.mtc] = action.payload.name
    },
    setBlueTeamName: (state, action) => {
      state.blueTeamNames[action.payload.mtc] = action.payload.name
    },
    splitHalves: (state) => {
      state.matches = state.previousStats;
    },
    setConnectedHalves: (state, action) => {
      state.connectedHalves = action.payload;
    },
    setRatings: (state, action) => {
      state.ratings = { ...INITIAL_RATINGS, ...action.payload };
    },
    clearRatings: (state) => {
      state.ratings = { ...INITIAL_RATINGS };
      state.selectedRatingPlayer = null;
    },
    selectRatingPlayer: (state, action) => {
      state.selectedRatingPlayer = action.payload;
    }
  },
})

// Action creators are generated for each case reducer function
export const { testFunction, setDivStyle, setStats, showNextMatch, showPreviousMatch, selectMatch, selectStat, selectPlayer, selectHeatmap, setPlayerList, setPlayerPos, clearStats, setConnectHalves, setRedTeamName, setBlueTeamName, splitHalves, setConnectedHalves, setRaceStats, setStatsMode, selectRaceSession, showNextRaceSession, showPreviousRaceSession, selectRaceDriver, setRatings, clearRatings, selectRatingPlayer } = gameStatsSlice.actions

export default gameStatsSlice.reducer
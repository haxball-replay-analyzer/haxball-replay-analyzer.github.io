import { createSlice } from '@reduxjs/toolkit'

// Tryby główne (`value`): 'home' (strona główna i odtwarzacz), 'stats' (Game Stats), 'replays' (listy z serwera),
// 'racing' (tory i rekordy, B-41, U4), 'api' (podstrona API, B-16).
export const MAIN_MODES = ['home', 'stats', 'replays', 'racing', 'api'];

export const mainModeSlice = createSlice({
  name: 'mainMode',
  initialState: {
    value: 'home',
    version: '2.0.0',
    userUploaded: false,
    ratingsInfoOpen: false,
    privacyOpen: false // okno „Privacy” (decyzja 4): z górnego paska i z informacji przy wczytaniu pliku (B-13)
  },
  reducers: {
    setMainMode: (state, action) => {
      state.value = action.payload;
    },
    setVersion: (state, action) => {
      state.version = action.payload
    },
    setUserUploaded: (state, action) => {
      state.userUploaded = action.payload
    },
    setRatingsInfoOpen: (state, action) => {
      state.ratingsInfoOpen = Boolean(action.payload)
    },
    setPrivacyOpen: (state, action) => {
      state.privacyOpen = Boolean(action.payload)
    }
  },
})

// Action creators are generated for each case reducer function
export const { setMainMode, setVersion, setUserUploaded, setRatingsInfoOpen, setPrivacyOpen } = mainModeSlice.actions

export default mainModeSlice.reducer

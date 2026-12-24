import { createSlice } from '@reduxjs/toolkit'
import { modeFromHash } from '../urlParams'

// Tryby główne (`value`): 'home' (strona główna i odtwarzacz), 'stats' (okno Game Stats nad odtwarzaczem) i strony z menu (PAGES w urlParams.js).
// Zasada (decyzja 67): strona ma adres `#nazwa`, „Wstecz” i przejście `page-in`; okno jest tylko nad powtórką i zamyka je Esc.
export const mainModeSlice = createSlice({
  name: 'mainMode',
  initialState: {
    value: modeFromHash(typeof window !== 'undefined' ? window.location.hash : ''),
    version: '2.0.0',
    userUploaded: false,
    ratingsInfoOpen: false // okno „How ratings work” nad Game Stats; z menu to samo jest stroną `#ratings`
  },
  reducers: {
    setMainMode: (state, action) => {
      state.value = action.payload;
      if (action.payload !== 'stats') state.ratingsInfoOpen = false;
    },
    setVersion: (state, action) => {
      state.version = action.payload
    },
    setUserUploaded: (state, action) => {
      state.userUploaded = action.payload
    },
    setRatingsInfoOpen: (state, action) => {
      state.ratingsInfoOpen = Boolean(action.payload)
    }
  },
})

// Action creators are generated for each case reducer function
export const { setMainMode, setVersion, setUserUploaded, setRatingsInfoOpen } = mainModeSlice.actions

export default mainModeSlice.reducer

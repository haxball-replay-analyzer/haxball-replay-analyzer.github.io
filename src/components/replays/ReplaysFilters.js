import { useState } from "react";
import { search4Replays } from "../Home";
import { useSelector, useDispatch } from "react-redux";
import {
  setSearchIn, setSearchText, addPlayer, removePlayer, setStadium, setModes, setRatingProfile, setSource,
  setStartDate, setEndDate, listMessage, MAX_PLAYERS, MODES, RATING_FILTERS, SOURCES
} from "../../slices/replaysSlice";

// B-15 / B-46: pasek filtrów. W trybie „Player” Enter dodaje nick jako etykietę; kilka etykiet =
// powtórki, w których są wszyscy ci gracze. Inne tryby: jeden tekst jak dawniej.
const SEARCH_IN_LABELS = { player: 'Player', goal: 'Goal scorer', team: 'Team name', replay: 'Replay name', stadium: 'Stadium' };

// Ikona trybu „Racing”: flaga w szachownicę (drzewce + 4 × 3 pola).
const FLAG_SQUARES = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) if ((r + c) % 2 === 0) FLAG_SQUARES.push([4 + c * 2.5, 1.5 + r * 2.5]);
function CheckeredFlag() {
  return (
    <svg className="modeFlag" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 1v14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"></path>
      <rect x="4" y="1.5" width="10" height="7.5" fill="#fff" stroke="#111" strokeWidth="0.6"></rect>
      {FLAG_SQUARES.map(([x, y]) => <rect key={x + '-' + y} x={x} y={y} width="2.5" height="2.5" fill="#111"></rect>)}
    </svg>
  );
}

function toServerDate(date) {
  return date === null ? null : date.toISOString().slice(0, 19).replace('T', ' ');
}

// Odwrotność toServerDate (data UTC z Reduxa → Date dla pola daty).
function fromServerDate(value) {
  if (typeof value !== 'string' || value === '') return null;
  const d = new Date(value.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}

function shortDate(date) {
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Wartość pola <input type="date">: dzień w czasie lokalnym, RRRR-MM-DD.
function toInputDate(date) {
  if (date === null) return '';
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function DateField({ label, date, onChange }) {
  return (
    <label>{label}
      <input
        type="date"
        min="2023-05-01"
        max="2099-12-31"
        value={toInputDate(date)}
        onChange={(ev) => onChange(ev.target.value === '' ? null : new Date(ev.target.value + 'T00:00:00'))}
      />
    </label>
  );
}

function ReplaysFilters() {

  const filters = useSelector(state => state.replays.filters)
  const replaysType = useSelector(state => state.replays.type);
  // B-46: daty z Reduxa (dawniej osobny stan komponentu: po kliknięciu nicku albo mapy filtr dat znikał,
  // a przycisk dalej pokazywał stare daty).
  const startDateState = fromServerDate(filters.startDate)
  const endDateState = fromServerDate(filters.endDate)
  const [datesOpen, setDatesOpen] = useState(false)
  const dispatch = useDispatch();

  const playerMode = filters.searchIn === 'player';
  const playersFull = filters.players.length >= MAX_PLAYERS;

  // Filtry po zmianie (etykiety, przełączniki) od razu do serwera; tekst czeka na Enter / Search.
  function send(next) {
    search4Replays(listMessage(next, replaysType))
  }

  function pendingPlayer() {
    const text = filters.searchText.trim();
    if (!playerMode || text === '' || playersFull) return null;
    if (filters.players.some((p) => p.text.toLowerCase() === text.toLowerCase())) return null;
    return { text: text.slice(0, 30), exact: false };
  }

  function searchReplay() {
    const p = pendingPlayer();
    let next = filters;
    if (p) {
      dispatch(addPlayer(p));
      next = { ...filters, players: [...filters.players, p], searchText: '' };
    }
    if (playerMode) dispatch(setSearchText(''));
    send(next)
  }

  function dropPlayer(index) {
    dispatch(removePlayer(index));
    send({ ...filters, players: filters.players.filter((_, i) => i !== index) })
  }

  function dropStadium() {
    dispatch(setStadium(null));
    send({ ...filters, stadium: null })
  }

  // Tryby gry (B-15, rodziny stadionu z decyzji 30): kilka naraz; „All” czyści wybór.
  function toggleMode(key) {
    const modes = key === null ? [] : (filters.modes.includes(key) ? filters.modes.filter((m) => m !== key) : [...filters.modes, key]);
    dispatch(setModes(modes));
    send({ ...filters, modes })
  }

  function selectRatingProfile(key) {
    const ratingProfile = key === null || filters.ratingProfile === key ? null : key;
    dispatch(setRatingProfile(ratingProfile));
    send({ ...filters, ratingProfile });
  }

  function selectSource(key) {
    const source = key === null || filters.source === key ? null : key;
    dispatch(setSource(source));
    send({ ...filters, source });
  }

  function setStartDateAgr(date) {
    dispatch(setStartDate(toServerDate(date)))
  }
  function setEndDateAgr(date) {
    dispatch(setEndDate(toServerDate(date)))
  }

  const dateLabel = startDateState || endDateState
    ? (startDateState ? shortDate(startDateState) : '…') + ' – ' + (endDateState ? shortDate(endDateState) : '…')
    : 'Any date';

  return (
    <div className="replaysFilters">
      <div className="filtersRow">
        <div className="searchBox">
          <select aria-label="Search in" value={filters.searchIn} onChange={(ev) => dispatch(setSearchIn(ev.target.value))}>
            {Object.entries(SEARCH_IN_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <input
            type="search"
            aria-label="Search replays"
            placeholder={playerMode ? (playersFull ? 'Up to ' + MAX_PLAYERS + ' players' : 'Add a player nick') : 'Search replays'}
            value={filters.searchText}
            disabled={playerMode && playersFull}
            onChange={(ev) => dispatch(setSearchText(ev.target.value))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') searchReplay();
            }}
          />
        </div>
        <div className="datesBox">
          <button className="ghostButton" aria-expanded={datesOpen} onClick={() => setDatesOpen(!datesOpen)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M3 10h18M8 3v4M16 3v4"></path></svg>
            {dateLabel}
          </button>
          {datesOpen && (
            <div className="datesPopover">
              <DateField label="From" date={startDateState} onChange={setStartDateAgr} />
              <DateField label="To" date={endDateState} onChange={setEndDateAgr} />
              <button className="ghostButton" disabled={!startDateState && !endDateState} onClick={() => { setStartDateAgr(null); setEndDateAgr(null); }}>Clear dates</button>
            </div>
          )}
        </div>
        <button className="primaryButton searchReplay" onClick={searchReplay}>Search</button>
      </div>
      <div className="modesRow" role="group" aria-labelledby="modesLabel">
        <span id="modesLabel" className="modesLabel">Mode</span>
        <button className="modeButton" aria-pressed={filters.modes.length === 0} onClick={() => toggleMode(null)}>All</button>
        {MODES.map(([key, label]) => (
          <button key={key} className="modeButton" aria-pressed={filters.modes.includes(key)} onClick={() => toggleMode(key)}>
            {key === 'race' ? <CheckeredFlag /> : <span className={'modeSwatch modeSwatch--' + key} aria-hidden="true"></span>}{label}
          </button>
        ))}
      </div>
      <div className="modesRow" role="group" aria-labelledby="ratingsFilterLabel">
        <span id="ratingsFilterLabel" className="modesLabel">Ratings</span>
        <button className="modeButton" aria-pressed={filters.ratingProfile === null} onClick={() => selectRatingProfile(null)}>Any</button>
        {RATING_FILTERS.map(([key, label]) => (
          <button key={key} className="modeButton" aria-pressed={filters.ratingProfile === key} onClick={() => selectRatingProfile(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="modesRow" role="group" aria-labelledby="sourceFilterLabel">
        <span id="sourceFilterLabel" className="modesLabel">Source</span>
        <button className="modeButton" aria-pressed={filters.source === null} onClick={() => selectSource(null)}>All</button>
        {SOURCES.map(([key, label]) => (
          <button key={key} className="modeButton" aria-pressed={filters.source === key} onClick={() => selectSource(key)}>
            {label}
          </button>
        ))}
      </div>
      {(filters.players.length > 0 || filters.stadium) && (
        <ul className="filterChips" aria-label="Active filters">
          {filters.players.map((p, index) => (
            <li key={p.text}>
              <span>{p.exact ? 'Player' : 'Player contains'}: <strong>{p.text}</strong></span>
              <button aria-label={'Remove player ' + p.text} onClick={() => dropPlayer(index)}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
              </button>
            </li>
          ))}
          {filters.stadium && (
            <li>
              <span>Map: <strong>{filters.stadium}</strong></span>
              <button aria-label="Remove map filter" onClick={dropStadium}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
              </button>
            </li>
          )}
          {filters.players.length > 1 && <li className="chipHint">All of these players in one replay</li>}
        </ul>
      )}
    </div>
  )
}

export default ReplaysFilters;

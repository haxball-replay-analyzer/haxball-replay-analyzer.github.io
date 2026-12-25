import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { PageClose } from "../Header";
import {
  requestTracks, tracksTimedOut, sortTracks, filterTracks, TRACK_SORTS, RACING_TIMEOUT_MS, TRACKS_FRESH_MS,
  requestDrivers, driversTimedOut, findDrivers, openRacingView, racingBack, DRIVER_QUERY_MIN
} from "../../slices/replaysSlice";
import { sendMessageExp } from "../Home";
import ServerStatus, { useServerStatus, reportServerAnswer, reportServerNoAnswer } from "../replays/ServerStatus";
import RaceOutline from "../replays/RaceOutline";
import { formatRaceTime } from "../replays/MatchInfo";
import TrackRecords, { DriverRecords, Flag, formatRecordDate } from "./TrackRecords";

// B-41 (umowy U3, U4): zakładka „Racing”: katalog torów z rekordami okrążeń, klik w tor = 10 najszybszych
// kierowców. Dane przez to samo połączenie WebSocket co lista powtórek (Home.js: `sendMessageExp`, odpowiedź
// `tracks` / `trackRecords` trafia do Reduxa przez `racingMessageAction` z replaysSlice.js).
// Bez serwera (`npm start` bez VITE_HBRA_SOCKET_URL, serwer wyłączony, brak odpowiedzi): czytelny stan „offline”.
// B-69: pole szukania znajduje też kierowców (wiadomość `drivers`, cały spis naraz: wyniki od razu przy pisaniu).

const MAX_DRIVER_CHIPS = 30;

// Nagłówek kolumny z sortowaniem: pierwszy klik kolejność z TRACK_SORTS, drugi odwrotna.
function SortHeader({ sort, sortKey, first, onSort, className, children }) {
  const active = sort.key === sortKey;
  const direction = (first === 'ascending') !== sort.reverse ? 'ascending' : 'descending';
  return (
    <th scope="col" className={className} aria-sort={active ? direction : undefined}>
      <button className={'sortHeader' + (active ? ' sortHeader--' + direction : '')} onClick={() => onSort(sortKey)}>{children}</button>
    </th>
  );
}

// Wynik szukania kierowców: jedna linia o stałej wysokości (spis może przyjść później, tabela pod nią nie skacze).
function DriverMatches({ query, onOpen }) {
  const drivers = useSelector(state => state.replays.racing.drivers);
  const status = useSelector(state => state.replays.racing.driversStatus);
  const found = findDrivers(drivers, query);
  let content;
  if (status !== 'ready' && drivers.length === 0) content = <span className="driverMatchesNote">{status === 'timeout' ? 'No answer from the replay server.' : 'Searching…'}</span>;
  else if (found.length === 0) content = <span className="driverMatchesNote">No driver matches “{query.trim()}”.</span>;
  else {
    content = (
      <>
        {found.slice(0, MAX_DRIVER_CHIPS).map((d) => (
          <button key={d.nick} className="driverChip" onClick={() => onOpen(d.nick)}>
            <Flag country={d.country} />
            <span className="driverChipNick">{d.nick}</span>
            <span className="driverChipCount">{d.tracks} {d.tracks === 1 ? 'track' : 'tracks'}</span>
          </button>
        ))}
        {found.length > MAX_DRIVER_CHIPS && <span className="driverMatchesNote">and {found.length - MAX_DRIVER_CHIPS} more</span>}
      </>
    );
  }
  return (
    <div className="driverMatches" role="group" aria-label="Drivers">
      <span className="driverMatchesLabel">Drivers</span>
      {content}
    </div>
  );
}

function RacingPage() {
  const dispatch = useDispatch();
  const { status } = useServerStatus();
  const racing = useSelector(state => state.replays.racing);
  const [sort, setSort] = useState({ key: 'races', reverse: false });
  const [showEmpty, setShowEmpty] = useState(false);
  const [query, setQuery] = useState('');
  const serverOff = status === 'off';

  function loadTracks() {
    if (serverOff) return;
    dispatch(requestTracks());
    sendMessageExp({ header: 'tracks' });
    dispatch(requestDrivers());
    sendMessageExp({ header: 'drivers' });
  }

  // Tory przy wejściu, chyba że są świeże (ponowne otwarcie zakładki w ciągu TRACKS_FRESH_MS).
  useEffect(() => {
    const fresh = racing.tracksStatus === 'ready' && racing.tracksLoadedAt !== null && Date.now() - racing.tracksLoadedAt < TRACKS_FRESH_MS;
    if (!fresh) loadTracks();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (racing.tracksStatus !== 'loading') return undefined;
    const timer = setTimeout(() => {
      dispatch(tracksTimedOut());
      reportServerNoAnswer();
    }, RACING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [racing.tracksStatus, dispatch]);

  useEffect(() => {
    if (racing.driversStatus !== 'loading') return undefined;
    const timer = setTimeout(() => dispatch(driversTimedOut()), RACING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [racing.driversStatus, dispatch]);

  // Nowa odpowiedź (nie ta z pamięci przy wejściu): serwer działa.
  const loadedAtMount = useRef(racing.tracksLoadedAt);
  useEffect(() => {
    if (racing.tracksLoadedAt !== null && racing.tracksLoadedAt !== loadedAtMount.current) reportServerAnswer();
  }, [racing.tracksLoadedAt]);

  // Nowy widok zaczyna się od góry, „Back” wraca do miejsca, z którego był klik.
  const depth = racing.trail.length;
  const bodyRef = useRef(null);
  const scrolls = useRef([]);
  const shownDepth = useRef(depth);
  useLayoutEffect(() => {
    if (shownDepth.current === depth) return;
    bodyRef.current.scrollTop = depth < shownDepth.current ? scrolls.current[depth] || 0 : 0;
    shownDepth.current = depth;
  }, [depth]);

  function sortBy(key) {
    setSort({ key, reverse: sort.key === key && !sort.reverse });
  }
  const openTrack = (trackHash) => dispatch(openRacingView({ track: trackHash }));
  const openDriver = (nick) => dispatch(openRacingView({ driver: nick }));

  const view = racing.trail[depth - 1] || null;
  const searching = query.trim() !== '';
  // Tory bez okrążeń są schowane za przyciskiem pod tabelą; szukanie przegląda wszystkie.
  const emptyTracks = racing.tracks.filter((t) => t.bestLap === null).length;
  const listed = searching || showEmpty ? racing.tracks : racing.tracks.filter((t) => t.bestLap !== null);
  const tracks = sortTracks(filterTracks(listed, query), sort.key, sort.reverse);
  const tracksStatus = racing.tracksStatus;

  let body;
  if (view && view.track) {
    body = <TrackRecords key={view.track} trackHash={view.track} />;
  } else if (view) {
    body = <DriverRecords key={view.driver} nick={view.driver} />;
  } else if (serverOff) {
    body = (
      <>
        <ServerStatus />
        <div className="racingEmpty">Track records need the replay server.</div>
      </>
    );
  } else if (tracksStatus === 'timeout' || (tracksStatus !== 'ready' && status === 'offline')) {
    // Bez połączenia ten widok zastępuje kółko od razu, bez czekania na RACING_TIMEOUT_MS.
    body = (
      <>
        <ServerStatus onRetry={loadTracks} />
        <div className="racingEmpty">No answer from the replay server.</div>
      </>
    );
  } else if (tracksStatus !== 'ready') {
    // Bez paska „Connecting…”: znikał po połączeniu i przesuwał kółko (TD-081). Stan pokazuje etykieta w nagłówku.
    body = <div className="racingSpinner"><div className="loadingSpinner" role="progressbar" aria-label="Loading"></div></div>;
  } else {
    body = (
      <>
        <ServerStatus />
        <div className="racingToolbar">
          <input
            type="search"
            className="racingSearch"
            aria-label="Find a track or driver"
            placeholder="Find a track or driver"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <div className="segmented" role="group" aria-label="Sort tracks">
            {TRACK_SORTS.map(([key, label]) => (
              <button key={key} aria-pressed={sort.key === key && !sort.reverse} onClick={() => setSort({ key, reverse: false })}>{label}</button>
            ))}
          </div>
        </div>
        {query.trim().length >= DRIVER_QUERY_MIN && <DriverMatches query={query} onOpen={openDriver} />}
        {(searching ? racing.tracks : listed).length === 0 ? (
          <div className="racingEmpty">No tracks with valid laps yet.</div>
        ) : tracks.length === 0 ? (
          <div className="racingEmpty">No track name or record holder matches “{query.trim()}”.</div>
        ) : (
          <table className="tracksTable">
            <caption className="visuallyHidden">Tracks and lap records</caption>
            <thead>
              <tr>
                <SortHeader sort={sort} sortKey="name" first="ascending" onSort={sortBy}>Track</SortHeader>
                <SortHeader sort={sort} sortKey="races" first="descending" onSort={sortBy} className="trackCount">Races</SortHeader>
                <SortHeader sort={sort} sortKey="drivers" first="descending" onSort={sortBy} className="trackCount">Drivers</SortHeader>
                <th scope="col" className="trackRecordTime">Lap record</th>
                <SortHeader sort={sort} sortKey="holder" first="ascending" onSort={sortBy} className="trackHolder">Record holder</SortHeader>
                <SortHeader sort={sort} sortKey="recent" first="descending" onSort={sortBy} className="recordDate">Date</SortHeader>
              </tr>
            </thead>
            <tbody>
              {tracks.map((t) => (
                <tr key={t.trackHash} onClick={() => openTrack(t.trackHash)}>
                  <td>
                    <button className="trackOpen" onClick={(ev) => { ev.stopPropagation(); openTrack(t.trackHash); }} title={'Lap records on ' + t.name}>
                      <span className="trackThumb">{t.outline ? <RaceOutline outline={t.outline} variant="thumb" /> : null}</span>
                      <span className="trackTitle">
                        {t.country && <span className={'flagico playerFlag f-' + t.country} role="img" aria-label={t.country.toUpperCase()} title={t.country.toUpperCase()}></span>}
                        <span className="trackName">{t.name}</span>
                      </span>
                    </button>
                  </td>
                  <td className="trackCount">{t.races}</td>
                  <td className="trackCount">{t.drivers}</td>
                  <td className="trackRecordTime">{t.bestLap ? formatRaceTime(t.bestLap.ms) : '—'}</td>
                  <td className="trackHolder">
                    {t.bestLap ? (
                      <span className="trackHolderInner">
                        {t.bestLap.country && <span className={'flagico playerFlag f-' + t.bestLap.country} role="img" aria-label={t.bestLap.country.toUpperCase()} title={t.bestLap.country.toUpperCase()}></span>}
                        <span className="trackHolderNick">{t.bestLap.nick}</span>
                      </span>
                    ) : ''}
                  </td>
                  <td className="recordDate">{t.bestLap ? formatRecordDate(t.bestLap.date) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!searching && emptyTracks > 0 && (
          <div className="racingMore">
            <button className="ghostButton" onClick={() => setShowEmpty(!showEmpty)}>
              {showEmpty ? 'Hide tracks without laps' : 'Show ' + emptyTracks + ' tracks without laps'}
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <div id="RacingPage">
      <div className="racingHeader">
        {view && (
          <button className="ghostButton" onClick={() => dispatch(racingBack())}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>
            {depth > 1 ? 'Back' : 'All tracks'}
          </button>
        )}
        <h1>Racing</h1>
        <ServerStatus variant="badge" />
        <div style={{ flex: '1 1 0' }}></div>
        <PageClose />
      </div>
      <div className="racingBody" ref={bodyRef} onClickCapture={() => { scrolls.current[depth] = bodyRef.current.scrollTop; }}>{body}</div>
    </div>
  );
}

export default RacingPage;

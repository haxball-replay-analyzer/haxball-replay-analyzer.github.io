import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { setMainMode } from "../../slices/mainModeSlice";
import {
  requestTracks, tracksTimedOut, selectTrack, sortTracks, filterTracks, TRACK_SORTS, RACING_TIMEOUT_MS, TRACKS_FRESH_MS
} from "../../slices/replaysSlice";
import { sendMessageExp } from "../Home";
import ServerStatus, { useServerStatus, reportServerAnswer, reportServerNoAnswer } from "../replays/ServerStatus";
import RaceOutline from "../replays/RaceOutline";
import { formatRaceTime } from "../replays/MatchInfo";
import TrackRecords from "./TrackRecords";

// B-41 (umowy U3, U4): zakładka „Racing”: katalog torów z rekordami okrążeń, klik w tor = 10 najszybszych
// kierowców. Dane przez to samo połączenie WebSocket co lista powtórek (Home.js: `sendMessageExp`, odpowiedź
// `tracks` / `trackRecords` trafia do Reduxa przez `racingMessageAction` z replaysSlice.js).
// Bez serwera (`npm start` bez VITE_HBRA_SOCKET_URL, serwer wyłączony, brak odpowiedzi): czytelny stan „offline”.
function RacingPage() {
  const dispatch = useDispatch();
  const { status } = useServerStatus();
  const racing = useSelector(state => state.replays.racing);
  const [sort, setSort] = useState('races');
  const [query, setQuery] = useState('');
  const serverOff = status === 'off';

  function loadTracks() {
    if (serverOff) return;
    dispatch(requestTracks());
    sendMessageExp({ header: 'tracks' });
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

  // Nowa odpowiedź (nie ta z pamięci przy wejściu): serwer działa.
  const loadedAtMount = useRef(racing.tracksLoadedAt);
  useEffect(() => {
    if (racing.tracksLoadedAt !== null && racing.tracksLoadedAt !== loadedAtMount.current) reportServerAnswer();
  }, [racing.tracksLoadedAt]);

  function close() {
    dispatch(selectTrack(null));
    dispatch(setMainMode('home'));
  }

  const selected = racing.selectedTrack;
  const tracks = sortTracks(filterTracks(racing.tracks, query), sort);
  const tracksStatus = racing.tracksStatus;

  let body;
  if (selected) {
    body = <TrackRecords trackHash={selected} />;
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
            aria-label="Find a track"
            placeholder="Find a track"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <div className="segmented" role="group" aria-label="Sort tracks">
            {TRACK_SORTS.map(([key, label]) => (
              <button key={key} aria-pressed={sort === key} onClick={() => setSort(key)}>{label}</button>
            ))}
          </div>
        </div>
        {racing.tracks.length === 0 ? (
          <div className="racingEmpty">No tracks with valid laps yet.</div>
        ) : tracks.length === 0 ? (
          <div className="racingEmpty">No track matches “{query.trim()}”.</div>
        ) : (
          <table className="tracksTable">
            <caption className="visuallyHidden">Tracks and lap records</caption>
            <thead>
              <tr>
                <th scope="col">Track</th>
                <th scope="col" className="trackCount">Races</th>
                <th scope="col" className="trackCount">Drivers</th>
                <th scope="col" className="trackRecordTime">Lap record</th>
                <th scope="col" className="trackHolder">Record holder</th>
              </tr>
            </thead>
            <tbody>
              {tracks.map((t) => (
                <tr key={t.trackHash} onClick={() => dispatch(selectTrack(t.trackHash))}>
                  <td>
                    <button className="trackOpen" onClick={(ev) => { ev.stopPropagation(); dispatch(selectTrack(t.trackHash)); }} title={'Lap records on ' + t.name}>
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
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  }

  return (
    <div id="RacingPage">
      <div className="racingHeader">
        {selected && (
          <button className="ghostButton" onClick={() => dispatch(selectTrack(null))}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>
            All tracks
          </button>
        )}
        <h1>Racing</h1>
        <ServerStatus variant="badge" />
        <div style={{ flex: '1 1 0' }}></div>
        <button className="ghostButton" onClick={close}>
          Close
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
        </button>
      </div>
      <div className="racingBody">{body}</div>
    </div>
  );
}

export default RacingPage;

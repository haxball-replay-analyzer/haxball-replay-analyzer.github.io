import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  requestTrackRecords, trackRecordsTimedOut, showOnly, setReplaysType, listMessage, initialFilters,
  requestDriverRecords, driverRecordsTimedOut, openRacingView, driverKey, RACING_TIMEOUT_MS, TRACK_RECORDS_LIMIT, TRACK_RECORDS_SHOWN
} from "../../slices/replaysSlice";
import { setMainMode } from "../../slices/mainModeSlice";
import { sendMessageExp, checkParamsExp, search4Replays } from "../Home";
import { setAddress, watchReplayUrl } from "../../urlParams";
import ServerStatus, { reportServerAnswer, reportServerNoAnswer } from "../replays/ServerStatus";
import RaceOutline from "../replays/RaceOutline";
import { formatRaceTime, formatGap } from "../replays/MatchInfo";

// B-41: rekordy okrążeń jednego toru (umowa U3, wiadomość `trackRecords`): mapa toru, najszybsi kierowcy
// (jeden czas na gracza, tylko powtórki z listy publicznej, bez `suspectedBot`), „Watch lap” otwiera powtórkę.

// Data rekordu z serwera (`2026-12-05 18:02:11` albo ISO) → `2026-12-05`; nieznany zapis: pusto.
export function formatRecordDate(value) {
  if (typeof value !== 'string') return '';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  if (m) return m[1];
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

// Powtórka z rekordem w odtwarzaczu (jak „Watch” na liście powtórek: `?replayId=&t=&follow=` i Home.checkParams).
export function watchReplay(publicId, dispatch, opts) {
  const url = watchReplayUrl(publicId, opts);
  if (!url) return;
  setAddress(url, { push: true });
  dispatch(setMainMode('home'));
  checkParamsExp('track_record');
}

export function Flag({ country }) {
  if (!country) return <span className="playerDot playerDot--race" aria-hidden="true"></span>;
  return <span className={'flagico playerFlag f-' + country} role="img" aria-label={country.toUpperCase()} title={country.toUpperCase()}></span>;
}

function WatchLap({ record, label }) {
  const dispatch = useDispatch();
  if (!record.replayPublicId) return null;
  return (
    <button className="ghostButton watchLapButton" onClick={() => watchReplay(record.replayPublicId, dispatch, { lapStartTick: record.lapStartTick, nick: record.nick })} aria-label={label}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>
      <span className="watchLapText">Watch lap</span>
    </button>
  );
}

function TrackRecords({ trackHash }) {
  const dispatch = useDispatch();
  const entry = useSelector(state => state.replays.racing.records[trackHash]);
  const listTrack = useSelector(state => state.replays.racing.tracks.find(t => t.trackHash === trackHash));
  const [showAll, setShowAll] = useState(false);
  const status = entry ? entry.status : 'idle';
  const track = (entry && entry.track) || listTrack || null;
  const records = entry ? entry.records : [];

  function load() {
    dispatch(requestTrackRecords(trackHash));
    sendMessageExp({ header: 'trackRecords', trackHash, limit: TRACK_RECORDS_LIMIT });
  }

  // Przy wejściu na tor: zapytanie, chyba że rekordy już są (powrót z listy torów).
  useEffect(() => {
    if (!entry || entry.status !== 'ready') load();
  }, [trackHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== 'loading') return undefined;
    const timer = setTimeout(() => {
      dispatch(trackRecordsTimedOut(trackHash));
      reportServerNoAnswer();
    }, RACING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [status, trackHash, dispatch]);

  const wasLoading = useRef(false);
  useEffect(() => {
    if (status === 'loading') wasLoading.current = true;
    else if (status === 'ready' && wasLoading.current) {
      wasLoading.current = false;
      reportServerAnswer();
    }
  }, [status]);

  const shown = showAll ? records : records.slice(0, TRACK_RECORDS_SHOWN);
  const best = records.length > 0 ? records[0].lapMs : null;
  const name = track ? track.name : 'Track';

  return (
    <section className="trackRecords" aria-labelledby="trackRecordsTitle">
      <div className="trackRecordsHead">
        <div className="trackMap">
          {track && track.outline
            ? <RaceOutline outline={track.outline} variant="map" label={'Map of ' + name} />
            : <span className="trackMapEmpty">No track map</span>}
        </div>
        <div className="trackRecordsInfo">
          <h2 id="trackRecordsTitle" className="trackTitle">
            {track && track.country && (
              <span className={'flagico playerFlag f-' + track.country} role="img" aria-label={track.country.toUpperCase()} title={track.country.toUpperCase()}></span>
            )}
            <span>{name}</span>
          </h2>
          {track && (
            <p className="trackRecordsMeta">
              <span>{track.races} {track.races === 1 ? 'race' : 'races'}</span>
              <span>{track.drivers} {track.drivers === 1 ? 'driver' : 'drivers'}</span>
              {track.versions > 1 && <span>{track.versions} versions of the map</span>}
            </p>
          )}
          {track && track.bestLap && (
            <p className="trackRecordsBest">
              <span className="trackRecordsBestLabel">Lap record</span>
              <span className="trackRecordsBestTime">{formatRaceTime(track.bestLap.ms)}</span>
              {track.bestLap.nick && <span className="trackRecordsBestNick">{track.bestLap.nick}</span>}
            </p>
          )}
          <p className="racingNote">One best lap per driver, from public replays only. Not counted: laps of suspected bots, laps where the room script changed the car, and laps with other car physics than most races on the same version of the map. All versions of a map share one table.</p>
        </div>
      </div>

      {status === 'timeout' && <ServerStatus onRetry={load} />}
      {status === 'timeout' && records.length === 0 && <div className="racingEmpty">No answer from the replay server.</div>}
      {status === 'loading' && records.length === 0 && <div className="racingSpinner"><div className="loadingSpinner" role="progressbar" aria-label="Loading"></div></div>}
      {status === 'ready' && records.length === 0 && <div className="racingEmpty">No valid laps on this track yet.</div>}

      {records.length > 0 && (
        <>
          <table className="recordsTable">
            <caption className="visuallyHidden">Fastest laps on {name}</caption>
            <thead>
              <tr>
                <th scope="col" className="recordRank">#</th>
                <th scope="col">Driver</th>
                <th scope="col" className="recordTime">Lap</th>
                <th scope="col" className="recordGap">Gap</th>
                <th scope="col" className="recordDate">Date</th>
                <th scope="col" className="recordWatch"><span className="visuallyHidden">Replay</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.nick}>
                  <td className="recordRank"><span className={'racePos' + (r.rank <= 3 ? ' racePos--' + r.rank : '')}>{r.rank}</span></td>
                  <td className="recordDriver"><span className="recordDriverInner">
                    <Flag country={r.country} />
                    <button className="nickButton" onClick={() => dispatch(openRacingView({ driver: r.nick }))} title={'All tracks of ' + r.nick}>{r.nick}</button></span>
                  </td>
                  <td className="recordTime">{formatRaceTime(r.lapMs)}</td>
                  <td className="recordGap">{best !== null && r.lapMs > best ? formatGap(r.lapMs - best) : ''}</td>
                  <td className="recordDate">{formatRecordDate(r.date)}</td>
                  <td className="recordWatch">
                    <WatchLap record={r} label={'Watch lap of ' + r.nick} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {records.length > TRACK_RECORDS_SHOWN && (
            <div className="racingMore">
              <button className="ghostButton" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show top ' + TRACK_RECORDS_SHOWN : 'Show all ' + records.length + ' drivers'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// B-69: wszystkie tory jednego kierowcy (nicku) z miejscem i stratą do rekordu (wiadomość `driverRecords`).
export function DriverRecords({ nick }) {
  const dispatch = useDispatch();
  const entry = useSelector(state => state.replays.racing.driverRecords[driverKey(nick)]);
  const listDriver = useSelector(state => state.replays.racing.drivers.find(d => d.nick === nick));
  const tracks = useSelector(state => state.replays.racing.tracks);
  const status = entry ? entry.status : 'idle';
  const driver = (entry && entry.driver) || listDriver || null;
  const records = entry ? entry.records : [];
  const outlines = new Map(tracks.map((t) => [t.trackHash, t.outline]));
  const countries = new Map(tracks.map((t) => [t.trackHash, t.country]));
  const name = driver ? driver.nick : nick;

  function load() {
    dispatch(requestDriverRecords(nick));
    sendMessageExp({ header: 'driverRecords', nick });
  }

  useEffect(() => {
    if (status !== 'ready') load();
  }, [nick]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== 'loading') return undefined;
    const timer = setTimeout(() => {
      dispatch(driverRecordsTimedOut(nick));
      reportServerNoAnswer();
    }, RACING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [status, nick, dispatch]);

  // Lista powtórek z tym nickiem (B-46). Home przełącza widok na listę po odpowiedzi serwera.
  function showDriverReplays() {
    const players = [{ text: name, exact: true }];
    dispatch(showOnly({ players }));
    dispatch(setReplaysType('latest'));
    search4Replays(listMessage({ ...initialFilters, players }, 'latest'));
    dispatch(setMainMode('replays'));
  }

  return (
    <section className="driverRecords" aria-labelledby="driverRecordsTitle">
      <div className="trackRecordsHead">
        <div className="trackRecordsInfo">
          <h2 id="driverRecordsTitle" className="trackTitle">
            <Flag country={driver && driver.country} />
            <span>{name}</span>
          </h2>
          <p className="trackRecordsMeta">
            {driver ? (
              <>
                <span>{driver.tracks} {driver.tracks === 1 ? 'track' : 'tracks'}</span>
                <span>{driver.records} {driver.records === 1 ? 'lap record' : 'lap records'}</span>
              </>
            ) : <span>&nbsp;</span>}
          </p>
          <p className="racingNote">Best lap on each track, from public replays only. A driver here is a nick: one person can use many nicks, and many people can use the same nick.</p>
        </div>
        <button className="ghostButton" onClick={showDriverReplays}>Replays with this nick</button>
      </div>

      {status === 'timeout' && <ServerStatus onRetry={load} />}
      {status === 'timeout' && records.length === 0 && <div className="racingEmpty">No answer from the replay server.</div>}
      {status === 'loading' && records.length === 0 && <div className="racingSpinner"><div className="loadingSpinner" role="progressbar" aria-label="Loading"></div></div>}
      {status === 'ready' && records.length === 0 && <div className="racingEmpty">No valid laps of this driver yet.</div>}

      {records.length > 0 && (
        <table className="tracksTable">
          <caption className="visuallyHidden">Best laps of {name}</caption>
          <thead>
            <tr>
              <th scope="col">Track</th>
              <th scope="col" className="driverPlace">Place</th>
              <th scope="col" className="recordTime">Lap</th>
              <th scope="col" className="recordGap">Gap</th>
              <th scope="col" className="recordDate">Date</th>
              <th scope="col" className="recordWatch"><span className="visuallyHidden">Replay</span></th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => {
              const trackCountry = r.trackCountry || countries.get(r.trackHash) || null;
              return (
              <tr key={r.trackHash} onClick={() => dispatch(openRacingView({ track: r.trackHash }))}>
                <td>
                  <button className="trackOpen" onClick={(ev) => { ev.stopPropagation(); dispatch(openRacingView({ track: r.trackHash })); }} title={'Lap records on ' + r.trackName}>
                    <span className="trackThumb">{outlines.get(r.trackHash) ? <RaceOutline outline={outlines.get(r.trackHash)} variant="thumb" /> : null}</span>
                    <span className="trackTitle">
                      {trackCountry && <span className={'flagico playerFlag f-' + trackCountry} role="img" aria-label={trackCountry.toUpperCase()} title={trackCountry.toUpperCase()}></span>}
                      <span className="trackName">{r.trackName}</span>
                    </span>
                  </button>
                </td>
                <td className="driverPlace"><span className={'racePos' + (r.rank <= 3 ? ' racePos--' + r.rank : '')}>{r.rank}</span> <span className="driverPlaceOf">of {r.drivers}</span></td>
                <td className="recordTime">{formatRaceTime(r.lapMs)}</td>
                <td className="recordGap">{r.gapMs > 0 ? formatGap(r.gapMs) : ''}</td>
                <td className="recordDate">{formatRecordDate(r.date)}</td>
                <td className="recordWatch" onClick={(ev) => ev.stopPropagation()}><WatchLap record={r} label={'Watch lap on ' + r.trackName} /></td>
              </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default TrackRecords;

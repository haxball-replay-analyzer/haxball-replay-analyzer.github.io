import { useDispatch, useSelector } from 'react-redux';
import { selectRaceDriver, selectRaceSession } from '../../slices/gameStatsSlice';
import { seekToTick } from '../../game2';
import { LapTimeChart, PositionChart, formatDeltaMs, formatGapMs, formatLapMs } from './RaceCharts';
import RaceTrackPreview from './RaceTrackPreview';

const FINISH_SOURCE_LABEL = {
  catalog: 'Catalog',
  'hbs-heuristic': 'HBS heuristic',
  trackline: 'TrackLine'
};

function findMatchStadium(matches, trackName) {
  if (!Array.isArray(matches) || matches.length === 0) return null;
  if (trackName) {
    const byName = matches.find((m) => m && m.stadium && m.stadium.name === trackName);
    if (byName) return byName.stadium;
  }
  const withStadium = matches.find((m) => m && m.stadium);
  return withStadium ? withStadium.stadium : null;
}

function collectDriverPositions(playerPos, playerList, matches, trackName, driverKey) {
  if (!driverKey || !Array.isArray(playerPos) || !Array.isArray(playerList)) return [];
  const pIdx = playerList.indexOf(driverKey);
  if (pIdx < 0) return [];
  if (playerPos.length === 1) return playerPos[0][pIdx] || [];
  const merged = [];
  for (let i = 0; i < playerPos.length; i++) {
    const m = matches[i];
    if (trackName && m && m.stadium && m.stadium.name && m.stadium.name !== trackName) continue;
    const pts = playerPos[i] && playerPos[i][pIdx];
    if (pts && pts.length > 0) {
      for (let j = 0; j < pts.length; j++) merged.push(pts[j]);
    }
  }
  if (merged.length > 0) return merged;
  for (let i = 0; i < playerPos.length; i++) {
    const pts = playerPos[i] && playerPos[i][pIdx];
    if (pts && pts.length > 0) return pts;
  }
  return [];
}

function sessionLabel(session, index) {
  const typeLabel = session.type === 'race' ? 'Race' : (session.type === 'quali' ? 'Quali' : 'Solo');
  const driversCount = session.standings ? session.standings.length : 0;
  return `${index + 1}: ${typeLabel} (${driversCount} ${driversCount === 1 ? 'driver' : 'drivers'})`;
}

export default function RaceStats({ onClose, onSwitchToFootball, ErrorBoundary }) {
  const dispatch = useDispatch();
  const race = useSelector((state) => state.gameStats.race);
  const matches = useSelector((state) => state.gameStats.matches);
  const playerPos = useSelector((state) => state.gameStats.playerPos);
  const playerList = useSelector((state) => state.gameStats.playerList);
  const sesIdx = useSelector((state) => state.gameStats.selectedRaceSession);
  const selectedDriverState = useSelector((state) => state.gameStats.selectedRaceDriver);

  const track = race && race.track;
  const trackName = (track && track.name) || 'Unknown track';
  const finishLine = track && track.finishLine;
  const finishSource = finishLine && finishLine.source ? (FINISH_SOURCE_LABEL[finishLine.source] || finishLine.source) : 'Not detected';
  const sessions = (race && race.sessions) || [];
  const safeIdx = sessions.length > 0 ? Math.max(0, Math.min(sesIdx, sessions.length - 1)) : 0;
  const session = sessions[safeIdx] || null;
  const stadium = findMatchStadium(matches, track && track.name);

  function downloadMap() {
    if (!stadium || !stadium.canBeStored) return;
    const blob = new Blob([JSON.stringify(stadium, null, '\t')], { type: 'text' });
    const a = window.document.createElement('a');
    const url = window.URL.createObjectURL(blob);
    a.href = url;
    a.download = (stadium.name || trackName || 'track') + '.hbs';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }

  function handleWatchLap(tick, driverKey) {
    if (tick == null) return;
    // 2 s przed przekroczeniem linii: widać dojazd do mety i start okrążenia.
    seekToTick(tick, { followDriver: driverKey, play: true, leadMs: 2000 });
    onClose();
  }

  const standings = (session && session.standings) || [];
  const selectedDriver = (selectedDriverState && standings.some((s) => s.driverKey === selectedDriverState))
    ? selectedDriverState
    : (standings[0] ? standings[0].driverKey : null);
  const selectedStanding = standings.find((s) => s.driverKey === selectedDriver) || null;
  const driverLaps = session && selectedDriver
    ? (session.laps || []).filter((l) => l.driverKey === selectedDriver)
    : [];
  const driverPositions = collectDriverPositions(playerPos, playerList, matches, track && track.name, selectedDriver);

  const renderTrackPreview = () => {
    const content = (
      <RaceTrackPreview
        stadium={stadium}
        finishLine={finishLine}
        positions={driverPositions}
        driverKey={selectedDriver}
        trackName={trackName}
      />
    );
    if (!ErrorBoundary) return content;
    return (
      <ErrorBoundary
        key={safeIdx + '|' + (selectedDriver || '')}
        fallback={() => <p style={{ textAlign: 'center' }}>Track preview could not be drawn.</p>}
      >
        {content}
      </ErrorBoundary>
    );
  };

  if (!session) {
    return (
      <div className="race-stats-root">
        <div className="title race-stats-header">
          <div className="race-header-main">
            <span className="race-track-title">Race stats: {trackName}</span>
            <span className="race-badge">Finish line: {finishSource}</span>
          </div>
          <div className="race-header-actions">
            {stadium && stadium.canBeStored && (
              <button type="button" onClick={downloadMap}>Download map (.hbs)</button>
            )}
            <div className="stats-mode-switch" role="group" aria-label="Stats view mode">
              <button type="button" onClick={onSwitchToFootball}>Match</button>
              <button type="button" className="active" disabled>Racing</button>
            </div>
          </div>
        </div>
        <div className="race-stats-empty">
          <p>No racing sessions were detected in this replay.</p>
          <button type="button" onClick={onSwitchToFootball}>Switch to Match stats</button>
          {stadium && (
            <div style={{ maxWidth: 540, margin: '20px auto 0' }}>
              {renderTrackPreview()}
            </div>
          )}
        </div>
      </div>
    );
  }

  const p1 = standings[0];
  const isRace = session.type === 'race';
  const isSolo = session.type === 'solo';

  let overallFastest = null;
  if (!isSolo && standings.length >= 2) {
    for (const s of standings) {
      if (s.suspectedBot || s.bestLapMs == null) continue;
      if (
        !overallFastest ||
        s.bestLapMs < overallFastest.bestLapMs ||
        (s.bestLapMs === overallFastest.bestLapMs && (s.bestLapTick ?? Infinity) < (overallFastest.bestLapTick ?? Infinity))
      ) {
        overallFastest = s;
      }
    }
  }

  return (
    <div className="race-stats-root">
      <div className="title race-stats-header">
        <div className="race-header-main">
          <span className="race-track-title">{trackName}</span>
          <span className="race-badge">Line: {finishSource}</span>
          <select
            aria-label="Select race session"
            value={safeIdx}
            onChange={(e) => dispatch(selectRaceSession(e.target.value))}
          >
            {sessions.map((s, idx) => (
              <option key={idx} value={idx}>{sessionLabel(s, idx)}</option>
            ))}
          </select>
        </div>
        <div className="race-header-actions">
          {stadium && stadium.canBeStored && (
            <button type="button" onClick={downloadMap}>Download map (.hbs)</button>
          )}
          <div className="stats-mode-switch" role="group" aria-label="Stats view mode">
            <button type="button" onClick={onSwitchToFootball}>Match</button>
            <button type="button" className="active" disabled>Racing</button>
          </div>
        </div>
      </div>

      <div className="race-stats-body">
        <div className="race-stats-left">
          {isSolo ? (
            <>
              {selectedStanding && (
                <div className="race-solo-card">
                  <div className="race-solo-driver">
                    {selectedStanding.nation && <div className={'flagico f-' + selectedStanding.nation} />}
                    <span>{selectedStanding.driverKey}</span>
                    {selectedStanding.suspectedBot && (
                      <span className="race-tag suspected-bot" title="Input pattern resembles an automated client">
                        Suspected bot
                      </span>
                    )}
                  </div>
                  <div className="race-solo-metrics">
                    <div className="race-metric">
                      <span className="race-metric-label">Best Lap</span>
                      <span className="race-metric-value">
                        {formatLapMs(selectedStanding.bestLapMs)}
                        {selectedStanding.cleanBestLap === false && <span className="race-tag bot" title="Bot modified physics">Bot</span>}
                      </span>
                      {selectedStanding.bestLapTick != null && (
                        <button
                          type="button"
                          className="race-watch-btn"
                          onClick={() => handleWatchLap(selectedStanding.bestLapTick, selectedStanding.driverKey)}
                        >
                          ▶ Watch
                        </button>
                      )}
                    </div>
                    <div className="race-metric">
                      <span className="race-metric-label">Valid Laps</span>
                      <span className="race-metric-value">{selectedStanding.lapsCompleted} / {driverLaps.length}</span>
                    </div>
                    <div className="race-metric">
                      <span className="race-metric-label">Avg Lap</span>
                      <span className="race-metric-value">{formatLapMs(selectedStanding.avgLapMs)}</span>
                    </div>
                    <div className="race-metric">
                      <span className="race-metric-label">Consistency</span>
                      <span className="race-metric-value">
                        {selectedStanding.consistencyMs != null ? '±' + formatLapMs(selectedStanding.consistencyMs) : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <h2 className="race-section-title">Laps ({driverLaps.length})</h2>
              <table className="race-table">
                <thead>
                  <tr>
                    <th>Lap</th>
                    <th>Time</th>
                    <th>Delta</th>
                    <th>Status</th>
                    <th>Watch</th>
                  </tr>
                </thead>
                <tbody>
                  {driverLaps.map((lap) => {
                    const bestMs = selectedStanding && selectedStanding.bestLapMs;
                    const delta = lap.valid && bestMs != null ? lap.timeMs - bestMs : null;
                    const isBest = lap.valid && bestMs != null && lap.timeMs === bestMs;
                    return (
                      <tr key={lap.lapNumber} className={isBest ? 'best-lap-row' : (!lap.valid ? 'invalid-lap-row' : '')}>
                        <td>#{lap.lapNumber}</td>
                        <td className="num">{formatLapMs(lap.timeMs)}</td>
                        <td className="num">{formatDeltaMs(delta)}</td>
                        <td>
                          <div className="race-tags">
                            {isBest && <span className="race-tag best">Best</span>}
                            {lap.outLap && <span className="race-tag warn">Out-lap</span>}
                            {!lap.valid && <span className="race-tag invalid">Invalid</span>}
                            {lap.botModified && <span className="race-tag bot">Bot</span>}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="race-watch-btn"
                            onClick={() => handleWatchLap(lap.startTick, lap.driverKey)}
                          >
                            ▶ Watch lap
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {driverLaps.length === 0 && (
                    <tr><td colSpan={5} className="race-table-empty">No completed laps in this session.</td></tr>
                  )}
                </tbody>
              </table>
            </>
          ) : (
            <>
              <h2 className="race-section-title">Standings ({isRace ? 'Race' : 'Qualifying'})</h2>
              <table className="race-table race-standings-table">
                <thead>
                  <tr>
                    <th>Pos</th>
                    <th>Driver</th>
                    {isRace && <th>Grid</th>}
                    <th>Laps</th>
                    <th>{isRace ? 'Time / Gap' : 'Gap'}</th>
                    <th>Best Lap</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((s) => {
                    const isSelected = s.driverKey === selectedDriver;
                    let timeOrGap;
                    if (isRace) {
                      if (s.pos === 1) {
                        timeOrGap = s.totalTimeMs != null ? formatLapMs(s.totalTimeMs) : `${s.lapsCompleted} laps`;
                      } else if (p1 && s.lapsCompleted < p1.lapsCompleted) {
                        timeOrGap = formatGapMs(null, p1.lapsCompleted - s.lapsCompleted);
                      } else {
                        timeOrGap = formatGapMs(s.gapMs, 0);
                      }
                    } else {
                      timeOrGap = s.pos === 1 ? '—' : formatGapMs(s.gapMs, 0);
                    }
                    const isOverallFastest = Boolean(overallFastest && s.driverKey === overallFastest.driverKey);
                    return (
                      <tr
                        key={s.driverKey}
                        className={isSelected ? 'selected' : ''}
                        onClick={() => dispatch(selectRaceDriver(s.driverKey))}
                        style={{ cursor: 'pointer' }}
                      >
                        <td className="num">{s.pos}</td>
                        <td>
                          <div className="race-driver-cell">
                            {s.nation && <div className={'flagico f-' + s.nation} />}
                            <span>{s.driverKey}</span>
                            {s.suspectedBot && (
                              <span className="race-tag suspected-bot" title="Input pattern resembles an automated client">
                                Suspected bot
                              </span>
                            )}
                          </div>
                        </td>
                        {isRace && <td className="num">{s.gridPos != null ? s.gridPos : '—'}</td>}
                        <td className="num">{s.lapsCompleted}</td>
                        <td className="num">{timeOrGap}</td>
                        <td className="num">
                          <span className="race-best-cell">
                            {s.bestLapMs != null && s.bestLapTick != null ? (
                              <button
                                type="button"
                                className={'race-best-link' + (isOverallFastest ? ' overall-fastest' : '')}
                                title="Watch best lap"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleWatchLap(s.bestLapTick, s.driverKey);
                                }}
                              >
                                {formatLapMs(s.bestLapMs)}
                                {s.cleanBestLap === false ? ' *' : ''}
                              </button>
                            ) : formatLapMs(s.bestLapMs)}
                            {isOverallFastest && <span className="race-tag fastest" title="Fastest lap of the session">FL</span>}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <h2 className="race-section-title">Laps — {selectedDriver || '—'} ({driverLaps.length})</h2>
              <table className="race-table">
                <thead>
                  <tr>
                    <th>Lap</th>
                    <th>Time</th>
                    <th>Delta</th>
                    <th>Flags</th>
                    <th>Watch</th>
                  </tr>
                </thead>
                <tbody>
                  {driverLaps.map((lap) => {
                    const bestMs = selectedStanding && selectedStanding.bestLapMs;
                    const delta = lap.valid && bestMs != null ? lap.timeMs - bestMs : null;
                    const isBest = lap.valid && bestMs != null && lap.timeMs === bestMs;
                    const isSessionFastest = Boolean(
                      overallFastest &&
                      selectedDriver === overallFastest.driverKey &&
                      lap.valid &&
                      lap.timeMs === overallFastest.bestLapMs &&
                      (overallFastest.bestLapTick == null || lap.startTick === overallFastest.bestLapTick)
                    );
                    return (
                      <tr
                        key={lap.lapNumber}
                        className={isSessionFastest ? 'fastest-lap-row' : (isBest ? 'best-lap-row' : (!lap.valid ? 'invalid-lap-row' : ''))}
                      >
                        <td>#{lap.lapNumber}</td>
                        <td className="num">{formatLapMs(lap.timeMs)}</td>
                        <td className="num">{formatDeltaMs(delta)}</td>
                        <td>
                          <div className="race-tags">
                            {isSessionFastest && <span className="race-tag fastest" title="Fastest lap of the session">Fastest</span>}
                            {!isSessionFastest && isBest && <span className="race-tag best">Best</span>}
                            {lap.standingStart && <span className="race-tag info">Standing</span>}
                            {lap.outLap && <span className="race-tag warn">Out-lap</span>}
                            {!lap.valid && <span className="race-tag invalid">Invalid</span>}
                            {lap.botModified && <span className="race-tag bot">Bot</span>}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="race-watch-btn"
                            onClick={() => handleWatchLap(lap.startTick, lap.driverKey)}
                          >
                            ▶ Watch lap
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {driverLaps.length === 0 && (
                    <tr><td colSpan={5} className="race-table-empty">No completed laps for this driver.</td></tr>
                  )}
                </tbody>
              </table>
            </>
          )}
        </div>

        <div className="race-stats-right">
          {renderTrackPreview()}
          {isRace && (
            <PositionChart
              session={session}
              selectedDriver={selectedDriver}
              onSelectDriver={(key) => dispatch(selectRaceDriver(key))}
            />
          )}
          <LapTimeChart
            laps={session.laps}
            driverKey={selectedDriver}
            bestLapMs={selectedStanding && selectedStanding.bestLapMs}
            avgLapMs={selectedStanding && selectedStanding.avgLapMs}
            onWatchLap={handleWatchLap}
          />
        </div>
      </div>
    </div>
  );
}

// Lekkie wykresy SVG i formatery czasów dla widoku „Race Stats” (bez zewnętrznych bibliotek).

const PALETTE = [
  '#4cc9f0',
  '#f72585',
  '#ffd166',
  '#06d6a0',
  '#ff9f1c',
  '#a78bfa',
  '#fb7185',
  '#38bdf8',
  '#a3e635',
  '#f472b6',
  '#2dd4bf',
  '#facc15'
];

export function formatLapMs(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  const totalMs = Math.round(ms);
  const mins = Math.floor(totalMs / 60000);
  const remMs = totalMs % 60000;
  const secs = Math.floor(remMs / 1000);
  const millis = remMs % 1000;
  const millisStr = String(millis).padStart(3, '0');
  if (mins > 0) {
    return mins + ':' + String(secs).padStart(2, '0') + '.' + millisStr;
  }
  return secs + '.' + millisStr;
}

export function formatDeltaMs(deltaMs) {
  if (deltaMs == null || !Number.isFinite(deltaMs)) return '—';
  const rounded = Math.round(deltaMs);
  if (rounded === 0) return '0.000';
  const sign = rounded > 0 ? '+' : '-';
  return sign + formatLapMs(Math.abs(rounded));
}

export function formatGapMs(gapMs, lapsBehind = 0) {
  if (lapsBehind > 0) {
    return '+' + lapsBehind + (lapsBehind === 1 ? ' lap' : ' laps');
  }
  if (gapMs == null || !Number.isFinite(gapMs)) return '—';
  const rounded = Math.round(gapMs);
  if (rounded === 0) return '—';
  return '+' + formatLapMs(rounded);
}

export function PositionChart({ session, selectedDriver, onSelectDriver }) {
  if (!session || session.type !== 'race') return null;

  const standings = session.standings || [];
  const laps = session.laps || [];
  const maxLaps = Math.max(0, ...standings.map((s) => s.lapsCompleted || 0));
  if (standings.length < 2 || maxLaps === 0) {
    return (
      <div className="race-chart-card">
        <div className="race-chart-title">Position chart</div>
        <div className="race-chart-empty">Not enough completed laps to draw position progression.</div>
      </div>
    );
  }

  // Ograniczamy czytelność przy dużych stawkach do top 10 + wybrany kierowca.
  let visibleStandings = standings.slice(0, 10);
  if (selectedDriver && !visibleStandings.some((s) => s.driverKey === selectedDriver)) {
    const picked = standings.find((s) => s.driverKey === selectedDriver);
    if (picked) visibleStandings = visibleStandings.concat([picked]);
  }
  const hasMore = standings.length > visibleStandings.length;

  const validByDriver = new Map();
  for (const lap of laps) {
    if (!lap.valid || lap.posAtEnd == null) continue;
    let list = validByDriver.get(lap.driverKey);
    if (!list) {
      list = [];
      validByDriver.set(lap.driverKey, list);
    }
    list.push(lap);
  }

  const hasGrid = visibleStandings.some((s) => s.gridPos != null);
  const totalPos = standings.length;
  const W = 500;
  const H = 170;
  const padL = 32;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xMin = hasGrid ? 0 : 1;
  const xMax = Math.max(xMin + 1, maxLaps);
  const xToPx = (x) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const yToPx = (pos) => {
    if (totalPos <= 1) return padT + plotH / 2;
    return padT + ((pos - 1) / (totalPos - 1)) * plotH;
  };

  const series = visibleStandings.map((s, idx) => {
    const pts = [];
    if (hasGrid && s.gridPos != null) {
      pts.push({ x: 0, pos: s.gridPos, label: 'Grid P' + s.gridPos });
    }
    const dLaps = validByDriver.get(s.driverKey) || [];
    for (let i = 0; i < dLaps.length; i++) {
      pts.push({
        x: i + 1,
        pos: dLaps[i].posAtEnd,
        label: 'L' + (i + 1) + ' P' + dLaps[i].posAtEnd
      });
    }
    return {
      driverKey: s.driverKey,
      color: PALETTE[idx % PALETTE.length],
      pts,
      selected: s.driverKey === selectedDriver
    };
  });

  // Wybrany kierowca rysowany na końcu, żeby był na wierzchu.
  const orderedSeries = series.slice().sort((a, b) => (a.selected === b.selected ? 0 : a.selected ? 1 : -1));
  const yTicks = totalPos <= 6
    ? Array.from({ length: totalPos }, (_, i) => i + 1)
    : [1, Math.ceil(totalPos / 2), totalPos];

  const xTicks = [];
  if (hasGrid) xTicks.push({ x: 0, label: 'Start' });
  const step = maxLaps > 8 ? Math.ceil(maxLaps / 6) : 1;
  for (let l = 1; l <= maxLaps; l += step) {
    xTicks.push({ x: l, label: 'L' + l });
  }
  if (xTicks[xTicks.length - 1]?.x !== maxLaps) {
    xTicks.push({ x: maxLaps, label: 'L' + maxLaps });
  }

  return (
    <div className="race-chart-card">
      <div className="race-chart-header">
        <span className="race-chart-title">Position progression</span>
        {hasMore && <span className="race-chart-note">Top 10 + selected</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="race-chart-svg" role="img" aria-label="Position chart">
        {yTicks.map((pos) => (
          <g key={pos}>
            <line x1={padL} y1={yToPx(pos)} x2={W - padR} y2={yToPx(pos)} stroke="#2c373d" strokeDasharray="3 3" />
            <text x={padL - 6} y={yToPx(pos) + 4} textAnchor="end" fontSize="10" fill="#9fb0b9">
              P{pos}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t.x} x={xToPx(t.x)} y={H - 6} textAnchor="middle" fontSize="10" fill="#9fb0b9">
            {t.label}
          </text>
        ))}
        {orderedSeries.map((s) => {
          if (s.pts.length === 0) return null;
          const d = s.pts.map((p, i) => (i === 0 ? 'M' : 'L') + xToPx(p.x).toFixed(1) + ' ' + yToPx(p.pos).toFixed(1)).join(' ');
          return (
            <g
              key={s.driverKey}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectDriver && onSelectDriver(s.driverKey)}
            >
              <path
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={s.selected ? 2.6 : 1.3}
                strokeOpacity={selectedDriver && !s.selected ? 0.35 : 0.9}
              />
              {s.pts.map((p, idx) => (
                <circle
                  key={idx}
                  cx={xToPx(p.x)}
                  cy={yToPx(p.pos)}
                  r={s.selected ? 3.2 : 2}
                  fill={s.color}
                  fillOpacity={selectedDriver && !s.selected ? 0.45 : 1}
                >
                  <title>{`${s.driverKey}: ${p.label}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="race-chart-legend">
        {series.map((s) => (
          <button
            type="button"
            key={s.driverKey}
            className={'race-legend-item' + (s.selected ? ' active' : '')}
            onClick={() => onSelectDriver && onSelectDriver(s.driverKey)}
          >
            <span className="race-legend-dot" style={{ backgroundColor: s.color }} />
            <span>{s.driverKey}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function LapTimeChart({ laps, driverKey, bestLapMs, avgLapMs, onWatchLap }) {
  const validLaps = (laps || []).filter((l) => l.driverKey === driverKey && l.valid);
  if (validLaps.length === 0) {
    return (
      <div className="race-chart-card">
        <div className="race-chart-title">Lap times{driverKey ? ` — ${driverKey}` : ''}</div>
        <div className="race-chart-empty">No valid laps recorded for this driver.</div>
      </div>
    );
  }

  const times = validLaps.map((l) => l.timeMs);
  let minMs = Math.min(...times);
  let maxMs = Math.max(...times);
  if (maxMs - minMs < 200) {
    minMs = Math.max(0, minMs - 100);
    maxMs = maxMs + 100;
  } else {
    const pad = (maxMs - minMs) * 0.12;
    minMs = Math.max(0, minMs - pad);
    maxMs = maxMs + pad;
  }

  const W = 500;
  const H = 155;
  const padL = 54;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xToPx = (idx) => {
    if (validLaps.length === 1) return padL + plotW / 2;
    return padL + (idx / (validLaps.length - 1)) * plotW;
  };
  const yToPx = (ms) => padT + ((maxMs - ms) / (maxMs - minMs)) * plotH;

  const pathD = validLaps.length > 1
    ? validLaps.map((l, i) => (i === 0 ? 'M' : 'L') + xToPx(i).toFixed(1) + ' ' + yToPx(l.timeMs).toFixed(1)).join(' ')
    : '';

  const midMs = (minMs + maxMs) / 2;
  const yTicks = [maxMs, midMs, minMs];

  return (
    <div className="race-chart-card">
      <div className="race-chart-header">
        <span className="race-chart-title">Lap times — {driverKey}</span>
        <span className="race-chart-note">Click a point to watch lap</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="race-chart-svg" role="img" aria-label="Lap time chart">
        {yTicks.map((ms, idx) => (
          <g key={idx}>
            <line x1={padL} y1={yToPx(ms)} x2={W - padR} y2={yToPx(ms)} stroke="#2c373d" strokeDasharray="3 3" />
            <text x={padL - 6} y={yToPx(ms) + 4} textAnchor="end" fontSize="10" fill="#9fb0b9">
              {formatLapMs(ms)}
            </text>
          </g>
        ))}
        {avgLapMs != null && validLaps.length >= 2 && (
          <line
            x1={padL}
            y1={yToPx(avgLapMs)}
            x2={W - padR}
            y2={yToPx(avgLapMs)}
            stroke="#94a3b8"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        )}
        {bestLapMs != null && (
          <line
            x1={padL}
            y1={yToPx(bestLapMs)}
            x2={W - padR}
            y2={yToPx(bestLapMs)}
            stroke="#06d6a0"
            strokeWidth="1"
            strokeDasharray="2 3"
          />
        )}
        {validLaps.map((l, i) => {
          const showLabel = validLaps.length <= 12 || i === 0 || i === validLaps.length - 1 || i % Math.ceil(validLaps.length / 8) === 0;
          if (!showLabel) return null;
          return (
            <text key={l.lapNumber} x={xToPx(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#9fb0b9">
              L{l.lapNumber}
            </text>
          );
        })}
        {pathD && <path d={pathD} fill="none" stroke="#4cc9f0" strokeWidth="2" />}
        {validLaps.map((l, i) => {
          const isBest = bestLapMs != null && l.timeMs === bestLapMs;
          const fill = l.botModified ? '#f59e0b' : (isBest ? '#06d6a0' : '#4cc9f0');
          return (
            <circle
              key={l.lapNumber}
              cx={xToPx(i)}
              cy={yToPx(l.timeMs)}
              r={isBest ? 4.5 : 3.5}
              fill={fill}
              stroke="#1a2125"
              strokeWidth="1.2"
              style={{ cursor: onWatchLap ? 'pointer' : 'default' }}
              onClick={() => onWatchLap && onWatchLap(l.startTick, driverKey)}
            >
              <title>
                {`Lap ${l.lapNumber}: ${formatLapMs(l.timeMs)}${l.botModified ? ' (bot modified)' : ''}`}
              </title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

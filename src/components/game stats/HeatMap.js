import { useDispatch, useSelector } from 'react-redux';
import { useRef, useEffect, useMemo } from 'react';
import { drawDrivingTrace, drawStadium, stadiumSize, fitSize, useElementWidth, redAttacksRight } from './StadiumCanvas';
import { matchPlayers, playerCounts, resolveMapPlayer } from './PlayerStats';
import { selectHeatmap, selectPlayer } from '../../slices/gameStatsSlice';
import { classic } from '../../vendor/classic';
import { trackEvent, trackFeature } from '../../urlParams';
import { goalScorer, gridBounds, gridFromPositions, playerGridFrom, scaleMax, heatPixels, cellSeconds, heatGradientCss, usesDrivingTrace } from './heatmapScale';

// Limit płótna eksportu: przeglądarki mają ok. 32767 px na bok i 268 Mpx powierzchni.
const EXPORT_MAX_SIDE = 16384, EXPORT_MAX_AREA = 200e6;

// Warstwy mapy gracza: wartość w stanie (`selectedHeatmap`), etykieta, klucz liczby gracza, rzeczownik.
const LAYERS = [
  { id: 'Heatmap', label: 'Heatmap' },
  { id: 'Goals', label: 'Goals', key: 'goals', noun: ['goal', 'goals'] },
  { id: 'Assists', label: 'Assists', key: 'assists', noun: ['assist', 'assists'] },
  { id: 'Kicks', label: 'Kicks', key: 'kicks', noun: ['kick', 'kicks'] },
  { id: 'Passes', label: 'Passes', key: 'passes', noun: ['pass', 'passes'] },
  { id: 'Shots', label: 'Shots', key: 'shots', noun: ['shot on goal', 'shots on goal'] },
  // B-27: tylko gdy mecz ma obrony (statsVersion 4)
  { id: 'Saves', label: 'Saves', key: 'saves', noun: ['save', 'saves'], needs: (m) => Array.isArray(m.saves) }
];

export function mapLayers(m) {
  return LAYERS.filter((l) => !l.needs || l.needs(m));
}

const TEAM_COLORS = {
  red: { solid: '#ff6b62', rgb: '255, 92, 84' },
  blue: { solid: '#6d9eff', rgb: '96, 146, 255' }
};
const HALO = 'rgba(20, 27, 31, 0.6)';

function useHeatmapData() {
  const match = useSelector(state => state.gameStats.matches)
  const mtc = useSelector(state => state.gameStats.selectedMatch)
  const playerPos = useSelector(state => state.gameStats.playerPos)
  const playerList = useSelector(state => state.gameStats.playerList)
  const race = useSelector(state => state.gameStats.race)
  const selectedPlayer = useSelector(state => state.gameStats.selectedPlayer)
  const selectedHeatmap = useSelector(state => state.gameStats.selectedHeatmap)
  const m = match[mtc];
  const player = resolveMapPlayer(m, selectedPlayer);
  const team = (m.blueTeam || []).includes(player) && !(m.redTeam || []).includes(player) ? 'blue' : 'red';
  const layer = mapLayers(m).find((l) => l.id === selectedHeatmap) || LAYERS[0];
  return { match, mtc, playerPos, playerList, player, team, layer, trace: usesDrivingTrace(m, race) };
}

// B-23: siatka gracza z `heatmapGrid` (rdzeń, statsVersion 4); starsze dane: ta sama siatka z pozycji.
// B-35: skala jasności (`max`) z percentyla komórek.
function playerHeat(m, positions, player, team) {
  let grid = playerGridFrom(m.heatmapGrid, player, team), source = 'grid';
  if (!grid && Array.isArray(positions) && positions.length > 0) {
    grid = gridFromPositions(positions, gridBounds(m.stadium == false ? classic : m.stadium));
    source = 'positions';
  }
  if (!grid) return null;
  return { ...grid, max: scaleMax(grid.counts), source };
}

// Obraz siatki cols × rows (jedno płótno na siatkę; rysowane potem w skali boiska z wygładzaniem).
const heatImages = new WeakMap();
function heatImage(heat) {
  let img = heatImages.get(heat);
  if (!img) {
    img = document.createElement('canvas');
    img.width = heat.cols;
    img.height = heat.rows;
    const ctx = img.getContext('2d');
    const data = ctx.createImageData(heat.cols, heat.rows);
    data.data.set(heatPixels(heat.counts, heat.cols, heat.rows, heat.max));
    ctx.putImageData(data, 0, 0);
    heatImages.set(heat, img);
  }
  return img;
}

// Rysuje siatkę w układzie gry (po drawStadium).
function drawHeatGrid(ctx, heat) {
  if (!heat || !(heat.max > 0)) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(heatImage(heat), heat.xMin, heat.yMin, heat.xMax - heat.xMin, heat.yMax - heat.yMin);
  ctx.restore();
}

// Legenda skali heatmapy (B-35): od mało czasu do pełnej jasności (98. percentyl komórek, w sekundach gry).
function HeatLegend({ heat }) {
  if (!heat || !(heat.max > 0)) return null;
  const secs = cellSeconds(heat.max, heat.sampleEvery);
  const label = (secs >= 10 ? Math.round(secs) : secs.toFixed(1)) + ' s';
  return (
    <div className="v4s-heat-legend" role="img" aria-label={`Heatmap scale: from little time up to ${label} or more in one spot`}>
      <span className="v4s-muted">Less time</span>
      <span className="v4s-heat-bar" style={{ backgroundImage: heatGradientCss() }} />
      <span className="v4s-muted" title="Game time in one spot of the map (1/64 of its width)">{label}+ per spot</span>
    </div>
  );
}

function playerPositions({ playerPos, playerList, mtc, player }) {
  const idx = playerList.indexOf(player);
  if (idx < 0 || !playerPos[mtc]) return undefined;
  return playerPos[mtc][idx];
}

// Linia z ciemną obwódką: znaczniki w kolorze drużyny są widoczne na każdym tle mapy.
function strokeHalo(ctx, path, color, width) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  path();
  ctx.strokeStyle = HALO;
  ctx.lineWidth = width + 3;
  ctx.stroke();
  ctx.beginPath();
  path();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function dot(ctx, x, y, r, fill, ring) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = ring;
  ctx.stroke();
}

function arrowPath(ctx, from, to) {
  const headlen = 15; // długość grotu w jednostkach gry
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  return () => {
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.lineTo(to.x - headlen * Math.cos(angle - Math.PI / 6), to.y - headlen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headlen * Math.cos(angle + Math.PI / 6), to.y - headlen * Math.sin(angle + Math.PI / 6));
  };
}

// Rysuje mapę i warstwę gracza w skali `scale` (piksele płótna na jednostkę gry).
// Wszystkie rozmiary (linie, kółka, przezroczystość) są w jednostkach gry, więc obraz wygląda tak samo w każdej skali.
function drawHeatmap(ctx, scale, data) {
  const { match, mtc, player, team, layer } = data;
  const m = match[mtc];
  drawStadium(ctx, m.stadium, scale);
  if (player == null) return;
  const col = TEAM_COLORS[team];

  if (layer.id === 'Heatmap') {
    if (data.trace) drawDrivingTrace(ctx, playerPositions(data), col.rgb);
    else drawHeatGrid(ctx, data.heat);
  } else if (layer.id === 'Goals') {
    for (const goal of m.goals) {
      // w trybie „space” gol nie ma współrzędnych strzału
      if (goal.scorer === player && !goalScorer(goal).ownGoal && goal.shot && goal.ballCoord) {
        strokeHalo(ctx, () => { ctx.moveTo(goal.shot.x, goal.shot.y); ctx.lineTo(goal.ballCoord.x, goal.ballCoord.y); }, col.solid, 5);
        dot(ctx, goal.shot.x, goal.shot.y, 9, '#ffffff', col.solid);
      }
    }
  } else if (layer.id === 'Assists') {
    for (const goal of m.goals) {
      if (goal.assist?.player === player && goal.assist.player !== goal.scorer && goal.assist.shot && goal.shot && goal.ballCoord) {
        strokeHalo(ctx, () => {
          ctx.moveTo(goal.assist.shot.x, goal.assist.shot.y);
          ctx.lineTo(goal.shot.x, goal.shot.y);
          ctx.lineTo(goal.ballCoord.x, goal.ballCoord.y);
        }, col.solid, 5);
        dot(ctx, goal.assist.shot.x, goal.assist.shot.y, 9, '#ffffff', col.solid);
        dot(ctx, goal.shot.x, goal.shot.y, 7, col.solid, HALO);
      }
    }
  } else if (layer.id === 'Kicks') {
    for (const kick of m.kicks) {
      if (kick.player === player) dot(ctx, kick.x, kick.y, 6, col.solid, HALO);
    }
  } else if (layer.id === 'Passes') {
    for (const pass of m.passes) {
      // podanie bez początku (dawniej TD-044) pomijamy, zamiast rzucać wyjątek (TD-045)
      if (pass.player === player && pass.lastShot && pass.shot) {
        strokeHalo(ctx, arrowPath(ctx, pass.lastShot, pass.shot), col.solid, 4);
      }
    }
  } else if (layer.id === 'Shots') {
    for (const shot of m.shots) {
      if (shot.player === player && shot.from && shot.to) {
        strokeHalo(ctx, arrowPath(ctx, shot.from, shot.to), col.solid, 5);
      }
    }
  } else if (layer.id === 'Saves') {
    for (const save of m.saves || []) {
      if (save.player === player && Number.isFinite(save.x) && Number.isFinite(save.y)) {
        dot(ctx, save.x, save.y, 9, '#ffffff', col.solid);
      }
    }
  }
}

function downloadPng(data) {
  const { match, mtc, player, layer } = data;
  const size = stadiumSize(match[mtc].stadium);
  const scale = Math.min(1, EXPORT_MAX_SIDE / size.width, EXPORT_MAX_SIDE / size.height,
    Math.sqrt(EXPORT_MAX_AREA / (size.width * size.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(size.width * scale);
  canvas.height = Math.ceil(size.height * scale);
  // Znaki zabronione w nazwach plików, także sterujące \x00-\x1f.
  const name = [match[mtc].stadium ? match[mtc].stadium.name : 'Classic', layer.id, player]
    // eslint-disable-next-line no-control-regex
    .filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.png';
  try {
    drawHeatmap(canvas.getContext('2d'), scale, data);
    canvas.toBlob(blob => {
      if (!blob) { alert('The image is too large to export.'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      trackEvent('file_saved', { kind: 'heatmap_png' });
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  } catch (e) {
    alert('The image could not be exported: ' + e.message);
  }
}

function minutesOnPitch(m, player, team) {
  if (!Array.isArray(m.playerTime)) return null;
  let ticks = 0, found = false;
  for (const e of m.playerTime) {
    if (e && e.nick === player && e.team === team) { ticks += e.ticks || 0; found = true; }
  }
  return found ? ticks / 3600 : null;
}

// Płótno mapy w szerokości kolumny; `ErrorBoundary` (z GameStats) chroni resztę widoku przed błędem rysowania.
function MapCanvas({ data, label }) {
  const frameRef = useRef(null);
  const canvasRef = useRef(null);
  const stadium = data.match[data.mtc].stadium;
  const size = stadiumSize(stadium);
  const width = useElementWidth(frameRef);
  const css = width > 0 ? fitSize(stadium, width, Math.max(160, width * 0.8)) : null;
  const dpr = window.devicePixelRatio || 1;
  const pxW = css ? Math.max(1, Math.round(css.width * dpr)) : 0;
  const pxH = css ? Math.max(1, Math.round(css.height * dpr)) : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !pxW) return;
    drawHeatmap(canvas.getContext('2d'), pxW / size.width, data);
  });

  return (
    <div ref={frameRef} className="v4s-canvas-frame" style={css ? { height: css.height } : { aspectRatio: `${size.width} / ${size.height}` }}>
      {css && (
        <canvas ref={canvasRef} width={pxW} height={pxH} role="img" aria-label={label} style={{ width: css.width, height: css.height }} />
      )}
    </div>
  );
}

function PlayerMap({ ErrorBoundary }) {
  const dispatch = useDispatch();
  const base = useHeatmapData();
  const { match, mtc, player, team, layer, trace } = base;
  const m = match[mtc];
  const positions = playerPositions(base);
  const heat = useMemo(() => (player == null || trace ? null : playerHeat(m, positions, player, team)), [m, positions, player, team, trace]);
  const data = { ...base, heat };
  const players = matchPlayers(m);
  const layers = mapLayers(m);

  if (player == null) {
    return (
      <section id="v4s-map" className="v4s-card v4s-section" aria-labelledby="v4s-map-h">
        <h2 id="v4s-map-h" className="v4s-h2">Player map</h2>
        <p className="v4s-muted">No players in this match.</p>
      </section>
    );
  }

  const count = layer.key ? playerCounts(m).get(player)[layer.key] : null;
  let caption, emptyText = null;
  if (layer.id === 'Heatmap') {
    const min = minutesOnPitch(m, player, team);
    caption = `Heatmap of ${player}` + (min != null ? `, ${min.toFixed(1)} min on the pitch` : '');
    if (trace ? !(positions && positions.length > 0) : !heat || !(heat.max > 0)) emptyText = `No position data for ${player}`;
  } else {
    caption = `${count} ${count === 1 ? layer.noun[0] : layer.noun[1]} by ${player}`;
    if (count === 0) emptyText = `${player} had no ${layer.noun[1]} in this match`;
  }
  const rightward = redAttacksRight(m.stadium);
  const side = rightward == null ? null
    : team === 'red' ? `Red attacks to the ${rightward ? 'right' : 'left'}` : `Blue attacks to the ${rightward ? 'left' : 'right'}`;

  const canvas = <MapCanvas data={data} label={caption} />;

  return (
    <section id="v4s-map" className="v4s-card v4s-section" aria-labelledby="v4s-map-h">
      <div className="v4s-section-head">
        <h2 id="v4s-map-h" className="v4s-h2">Player map</h2>
        <button type="button" className="v4s-btn ghost small" onClick={() => downloadPng(data)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          Download PNG
        </button>
      </div>
      <div className="v4s-map-controls">
        <label className="v4s-sr" htmlFor="v4s-map-player">Player</label>
        <select id="v4s-map-player" className="v4s-select" value={player} onChange={(e) => { trackFeature('heatmap'); dispatch(selectPlayer(e.target.value)); }}>
          {players.map((p) => (
            <option key={p.team + '|' + p.nick} value={p.nick}>{p.nick} ({p.team === 'red' ? 'Red' : 'Blue'})</option>
          ))}
        </select>
        <div className="v4s-seg" role="group" aria-label="Map layer">
          {layers.map((l) => (
            <button key={l.id} type="button" className={l.id === layer.id ? 'on' : ''} aria-pressed={l.id === layer.id} onClick={() => { trackFeature('heatmap'); dispatch(selectHeatmap(l.id)); }}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="v4s-map-stage">
        {ErrorBoundary ? (
          <ErrorBoundary key={mtc + '|' + player + '|' + layer.id} fallback={() => <p className="v4s-muted">This map could not be drawn.</p>}>
            {canvas}
          </ErrorBoundary>
        ) : canvas}
        {emptyText && <div className="v4s-map-empty"><span>{emptyText}</span></div>}
      </div>
      {layer.id === 'Heatmap' && <HeatLegend heat={heat} />}
      <div className="v4s-map-caption">
        <span className="v4s-map-caption-main"><span className={'v4s-dot ' + team} aria-hidden="true" />{caption}</span>
        {side && <span className="v4s-muted">{side}</span>}
      </div>
    </section>
  );
}

export default PlayerMap;

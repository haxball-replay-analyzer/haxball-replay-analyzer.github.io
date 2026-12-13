// B-35: średnie pozycje graczy (formacja Red i Blue) na mapie meczu.
// Źródło: siatka heatmapy z rdzenia (`heatmapGrid`, statsVersion 4) albo, dla starszych danych, pozycje gracza.
import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { PitchView } from './StadiumCanvas';
import { matchPlayers } from './PlayerStats';
import { gridAverage, labelPositions, playerGridFrom, positionsAverage } from './heatmapScale';

export const TEAM_FILL = { red: '#ff6b62', blue: '#6d9eff' };

// Średnie pozycje graczy meczu: [{ nick, team, x, y, samples }] (gracze bez próbek pominięci).
export function useAveragePositions(match) {
  const mtc = useSelector((state) => state.gameStats.selectedMatch);
  const playerPos = useSelector((state) => state.gameStats.playerPos);
  const playerList = useSelector((state) => state.gameStats.playerList);
  const positions = match.heatmapGrid ? null : playerPos[mtc];
  return useMemo(() => {
    const out = [];
    for (const p of matchPlayers(match)) {
      let avg = gridAverage(playerGridFrom(match.heatmapGrid, p.nick, p.team));
      if (!avg && positions) avg = positionsAverage(positions[playerList.indexOf(p.nick)]);
      if (avg) out.push({ nick: p.nick, team: p.team, x: avg.x, y: avg.y, samples: avg.samples });
    }
    return out;
  }, [match, positions, playerList]);
}

// Krótka etykieta nicku na mapie (pełny nick w podpowiedzi).
export function shortNick(nick, max = 10) {
  const chars = Array.from(String(nick));
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
}

// Kropka gracza z podpisem; rozmiary w px CSS przeliczone na jednostki gry.
// labelDx, labelDy, labelAnchor, labelFar: pozycja podpisu (labelPositions); domyślnie pod kropką.
export const NODE_FONT_PX = 11;

export function PlayerNode({ x, y, r, scale, team, nick, title, faded, labelDx = 0, labelDy, labelAnchor = 'middle', labelFar = false }) {
  const fs = NODE_FONT_PX / scale;
  const dx = labelDx || 0;
  const dy = labelDy ?? r / scale + fs * 1.05;
  return (
    <g className={'v4s-node' + (faded ? ' faded' : '')}>
      <title>{title || nick}</title>
      {labelFar && (
        <line x1={x} y1={y} x2={x + dx} y2={y + dy - fs * 0.35} strokeWidth={1 / scale} className="v4s-node-leader" />
      )}
      <circle cx={x} cy={y} r={r / scale} fill={TEAM_FILL[team]} stroke="#10161a" strokeWidth={2 / scale} />
      <text x={x + dx} y={y + dy} fontSize={fs} textAnchor={labelAnchor} className="v4s-node-label" strokeWidth={3 / scale}>
        {shortNick(nick)}
      </text>
    </g>
  );
}

export default function AveragePositions({ match, redName, blueName }) {
  const avgs = useAveragePositions(match);
  const label = avgs.length === 0
    ? 'Average positions: no data'
    : 'Average positions: ' + avgs.map((a) => `${a.nick} (${a.team === 'red' ? redName : blueName})`).join(', ');
  return (
    <>
      <PitchView stadium={match.stadium} label={label}>
        {(scale, bounds) => {
          const pos = labelPositions(avgs.map((a) => ({ x: a.x, y: a.y, r: 7 / scale, nick: a.nick })), NODE_FONT_PX / scale, bounds);
          return avgs.map((a, i) => (
            <PlayerNode
              key={a.team + '|' + a.nick}
              x={a.x}
              y={a.y}
              r={7}
              scale={scale}
              team={a.team}
              nick={a.nick}
              labelDx={pos[i].dx}
              labelDy={pos[i].dy}
              labelAnchor={pos[i].anchor}
              labelFar={pos[i].far}
            />
          ));
        }}
      </PitchView>
      <p className="v4s-map-note v4s-muted">
        {avgs.length === 0 ? 'No position data in this match.' : 'Each dot is the average position of a player in this match.'}
      </p>
    </>
  );
}

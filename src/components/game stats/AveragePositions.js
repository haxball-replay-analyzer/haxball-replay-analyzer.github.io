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

const NODE_FONT_PX = 11;

// Kropki graczy z podpisami; rozmiary w px CSS przeliczone na jednostki gry.
// nodes: [{ x, y, r (px), team, nick, title, faded }]. Podpisy i linie są nad wszystkimi kropkami.
export function PlayerNodes({ nodes, scale, bounds }) {
  const fs = NODE_FONT_PX / scale;
  const pos = labelPositions(nodes.map((n) => ({ x: n.x, y: n.y, r: n.r / scale, nick: shortNick(n.nick) })), fs, bounds);
  const cls = (n) => 'v4s-node' + (n.faded ? ' faded' : '');
  return (
    <>
      {nodes.map((n) => (
        <g key={n.team + '|' + n.nick} className={cls(n)}>
          <title>{n.title || n.nick}</title>
          <circle cx={n.x} cy={n.y} r={n.r / scale} fill={TEAM_FILL[n.team]} stroke="#10161a" strokeWidth={2 / scale} />
        </g>
      ))}
      {nodes.map((n, i) => pos[i].leader && (
        <g key={n.team + '|' + n.nick} className={cls(n)}>
          <line {...pos[i].leader} strokeWidth={3.5 / scale} className="v4s-node-leader-edge" />
          <line {...pos[i].leader} strokeWidth={1.5 / scale} className="v4s-node-leader" />
        </g>
      ))}
      {nodes.map((n, i) => (
        <g key={n.team + '|' + n.nick} className={cls(n)}>
          <text x={n.x + pos[i].dx} y={n.y + pos[i].dy} fontSize={fs} textAnchor={pos[i].anchor} className="v4s-node-label" strokeWidth={3 / scale}>
            {shortNick(n.nick)}
          </text>
        </g>
      ))}
    </>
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
        {(scale, bounds) => <PlayerNodes nodes={avgs.map((a) => ({ ...a, r: 7 }))} scale={scale} bounds={bounds} />}
      </PitchView>
      <p className="v4s-map-note v4s-muted">
        {avgs.length === 0 ? 'No position data in this match.' : 'Each dot is the average position of a player in this match.'}
      </p>
    </>
  );
}

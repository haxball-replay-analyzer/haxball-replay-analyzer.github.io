// B-25: sieć podań drużyny. Węzły = średnie pozycje graczy (B-35), linie = podania między parą graczy
// w obie strony (grubość wg liczby). Dane: `match.passNetwork` (statsVersion 4) albo podania z odbiorcą.
// W `passes` są tylko podania, które doszły (odbiorca nigdy nie jest null); `intercepted` = po drodze
// piłki dotknął rywal.
import { useMemo } from 'react';
import { PitchView } from './StadiumCanvas';
import { useAveragePositions, PlayerNode, TEAM_FILL, NODE_FONT_PX } from './AveragePositions';
import { labelPositions, passPairs, teamPassLinks } from './heatmapScale';

const MAX_LIST = 5;

export default function PassNetwork({ match, team, teamName }) {
  const avgs = useAveragePositions(match);
  const links = useMemo(() => teamPassLinks(match, team), [match, team]);
  const pairs = useMemo(() => passPairs(links), [links]);
  const T = team === 'red' ? 'Red' : 'Blue';

  const nodes = new Map();
  for (const a of avgs) if (a.team === team) nodes.set(a.nick, a);
  const involvement = new Map();
  for (const l of links) {
    involvement.set(l.from, (involvement.get(l.from) || 0) + l.count);
    involvement.set(l.to, (involvement.get(l.to) || 0) + l.count);
  }
  const maxPair = pairs.length > 0 ? pairs[0].total : 0;
  const maxInv = Math.max(1, ...involvement.values());
  const total = links.reduce((s, l) => s + l.count, 0);
  let deflected = 0;
  for (const p of match.passes || []) if (p && p.team === T && p.receiver != null && p.intercepted) deflected++;
  const drawn = pairs.filter((p) => nodes.has(p.a) && nodes.has(p.b));
  // Dane sprzed statsVersion 4: podania bez pola odbiorcy.
  const noReceivers = !match.passNetwork && !(match.passes || []).some((p) => p && 'receiver' in p);

  const label = total === 0
    ? `Pass network of ${teamName}: no passes with a known receiver`
    : `Pass network of ${teamName}: ` + pairs.slice(0, MAX_LIST).map((p) => `${p.a} and ${p.b}, ${p.total} passes`).join('; ');

  return (
    <>
      <PitchView stadium={match.stadium} label={label}>
        {(scale, bounds) => (
          <>
            {drawn.map((p) => {
              const a = nodes.get(p.a), b = nodes.get(p.b);
              const w = (1.5 + 8.5 * (p.total / maxPair)) / scale;
              return (
                <line
                  key={p.a + '\u0000' + p.b}
                  x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                  stroke={TEAM_FILL[team]}
                  strokeOpacity={0.35 + 0.5 * (p.total / maxPair)}
                  strokeWidth={w}
                  strokeLinecap="round"
                >
                  <title>{`${p.a} → ${p.b}: ${p.ab}\n${p.b} → ${p.a}: ${p.ba}`}</title>
                </line>
              );
            })}
            {(() => {
              const list = [...nodes.values()];
              const radius = (n) => 5 + 7 * Math.sqrt((involvement.get(n.nick) || 0) / maxInv);
              const pos = labelPositions(list.map((n) => ({ x: n.x, y: n.y, r: radius(n) / scale, nick: n.nick })), NODE_FONT_PX / scale, bounds);
              return list.map((n, i) => {
                const inv = involvement.get(n.nick) || 0;
                return (
                  <PlayerNode
                    key={n.nick}
                    x={n.x} y={n.y}
                    r={radius(n)}
                    labelDx={pos[i].dx}
                    labelDy={pos[i].dy}
                    labelAnchor={pos[i].anchor}
                    labelFar={pos[i].far}
                    scale={scale}
                    team={team}
                    nick={n.nick}
                    faded={inv === 0}
                    title={`${n.nick}: ${inv} passes made or received`}
                  />
                );
              });
            })()}
          </>
        )}
      </PitchView>
      {total === 0 ? (
        <p className="v4s-map-note v4s-muted">
          {noReceivers ? 'Pass receivers are not available for this replay data.' : `No completed passes for ${teamName} in this match.`}
        </p>
      ) : (
        <>
          <p className="v4s-map-note v4s-muted">
            {total} completed {total === 1 ? 'pass' : 'passes'}
            {deflected > 0 ? `, ${deflected} after touching an opponent` : ''}. Thicker line = more passes between the two players.
          </p>
          <ol className="v4s-pairs">
            {pairs.slice(0, MAX_LIST).map((p) => (
              <li key={p.a + '\u0000' + p.b}>
                <span className="v4s-pair-names">{p.a} <span aria-hidden="true">⇄</span><span className="v4s-sr"> and </span> {p.b}</span>
                <span className="v4s-pair-count" title={`${p.a} → ${p.b}: ${p.ab}, ${p.b} → ${p.a}: ${p.ba}`}>
                  <strong>{p.total}</strong> <span className="v4s-muted">({p.ab} / {p.ba})</span>
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

// Mapa strzałów obu drużyn: kropka w miejscu strzału celnego, pierścień = gol (miejsce strzału strzelca).
// xG (pakiet XG, umowa U2): gdy strzały mają `xg`, wielkość kropki rośnie z xG i podpis pokazuje xG drużyn;
// bez xG wszystkie kropki są równe i nie ma żadnej wzmianki o xG.
import { PitchView } from './StadiumCanvas';
import { TEAM_FILL } from './AveragePositions';
import { goalScorer, hasXg, teamXg } from './heatmapScale';

function shotRadius(shot, withXg) {
  if (!withXg || typeof shot.xg !== 'number') return 5;
  return 4 + 14 * Math.sqrt(Math.max(0, Math.min(1, shot.xg)));
}

const teamOf = (t) => (t === 'Red' ? 'red' : t === 'Blue' ? 'blue' : null);

export default function ShotMap({ match, redName, blueName }) {
  const withXg = hasXg(match);
  const shots = (match.shots || []).filter((s) => s && s.from && Number.isFinite(s.from.x) && Number.isFinite(s.from.y));
  const goals = (match.goals || []).filter((g) => g && g.shot && Number.isFinite(g.shot.x) && !goalScorer(g).ownGoal);
  // Bez pola `team` (starsze dane) drużyna strzelca ze składu.
  const red = new Set(match.redTeam || []);
  const shotTeam = (s) => teamOf(s.team) || (red.has(s.player) ? 'red' : 'blue');
  // Duże kropki pod spodem, małe na wierzchu.
  const ordered = withXg ? shots.slice().sort((a, b) => (b.xg || 0) - (a.xg || 0)) : shots;

  const summary = ['red', 'blue'].map((team) => {
    const n = shots.filter((s) => shotTeam(s) === team).length;
    const xg = withXg ? teamXg(match, team) : null;
    return { team, name: team === 'red' ? redName : blueName, n, xg };
  });
  const label = 'Shots on goal: ' + summary.map((s) => `${s.name} ${s.n}` + (s.xg != null ? `, xG ${s.xg.toFixed(2)}` : '')).join('; ');

  return (
    <>
      <PitchView stadium={match.stadium} label={label}>
        {(scale) => (
          <>
            {ordered.map((s, i) => {
              const team = shotTeam(s);
              return (
                <circle
                  key={i}
                  cx={s.from.x} cy={s.from.y}
                  r={shotRadius(s, withXg) / scale}
                  fill={TEAM_FILL[team]}
                  fillOpacity={0.75}
                  stroke="#10161a"
                  strokeWidth={1.5 / scale}
                >
                  <title>{s.player + (withXg && typeof s.xg === 'number' ? `, xG ${s.xg.toFixed(2)}` : '')}</title>
                </circle>
              );
            })}
            {goals.map((g, i) => (
              <circle key={'g' + i} cx={g.shot.x} cy={g.shot.y} r={10 / scale} fill="none" stroke="#ffffff" strokeWidth={2.5 / scale}>
                <title>{'Goal: ' + goalScorer(g).name}</title>
              </circle>
            ))}
          </>
        )}
      </PitchView>
      <div className="v4s-shot-summary">
        {summary.map((s) => (
          <span key={s.team}>
            <span className={'v4s-dot ' + s.team} aria-hidden="true" />
            <strong>{s.name}</strong> {s.n} {s.n === 1 ? 'shot' : 'shots'}
            {s.xg != null ? <> · xG <strong>{s.xg.toFixed(2)}</strong></> : null}
          </span>
        ))}
      </div>
      <p className="v4s-map-note v4s-muted">
        Dot = shot on goal, white ring = goal.{withXg ? ' Bigger dot = higher chance of a goal (xG).' : ''}
        {withXg && match.xgModel ? <span className="v4s-faint"> Model {match.xgModel}.</span> : null}
      </p>
    </>
  );
}

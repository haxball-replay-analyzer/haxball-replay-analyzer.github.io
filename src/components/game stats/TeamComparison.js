// B-31: porównanie drużyn (posiadanie, kopnięcia, podania, strzały) jako liczby i paski.
// B-27: obrony, gdy mecz je ma (statsVersion 4); xG, gdy dane mają xG (pakiet XG, umowa U2).
import { hasXg, teamXg } from './heatmapScale';

function possessionPct(red, blue) {
  const total = red + blue;
  if (!(total > 0)) return [null, null];
  const r = Math.round(red / total * 1000) / 10;
  return [r, Math.round((100 - r) * 10) / 10];
}

export function teamComparisonRows(match) {
  const [possRed, possBlue] = possessionPct(match.possRed || 0, match.possBlue || 0);
  const rows = [
    { key: 'possession', label: 'Possession', red: possRed, blue: possBlue, unit: '%', decimals: 1 },
    { key: 'kicks', label: 'Kicks', red: match.kicksRed || 0, blue: match.kicksBlue || 0 },
    { key: 'passes', label: 'Passes', red: match.passesRed || 0, blue: match.passesBlue || 0 },
    { key: 'shots', label: 'Shots on goal', red: match.shotsRed || 0, blue: match.shotsBlue || 0 }
  ];
  if (typeof match.savesRed === 'number' || typeof match.savesBlue === 'number') {
    rows.push({ key: 'saves', label: 'Saves', red: match.savesRed || 0, blue: match.savesBlue || 0 });
  }
  if (hasXg(match)) {
    rows.push({ key: 'xg', label: 'Expected goals (xG)', red: teamXg(match, 'red') || 0, blue: teamXg(match, 'blue') || 0, decimals: 2 });
  }
  return rows;
}

function formatValue(v, row) {
  if (v == null) return '–';
  return (row.decimals ? v.toFixed(row.decimals) : String(v)) + (row.unit || '');
}

export default function TeamComparison({ match, redName, blueName }) {
  const rows = teamComparisonRows(match);
  return (
    <section className="v4s-section" aria-labelledby="v4s-team-h">
      <h2 id="v4s-team-h" className="v4s-h2">Team stats</h2>
      <div className="v4s-card v4s-compare">
        {rows.map((row) => {
          const red = row.red ?? 0, blue = row.blue ?? 0;
          const lead = red === blue ? '' : red > blue ? 'red' : 'blue';
          const empty = !(red + blue > 0);
          return (
            <div className="v4s-compare-row" key={row.key}>
              <div className="v4s-compare-nums">
                <span className={'v4s-compare-red' + (lead === 'red' ? ' lead' : '')}>
                  <span className="v4s-sr">{redName}: </span>{formatValue(row.red, row)}
                </span>
                <span className="v4s-compare-label">{row.label}</span>
                <span className={'v4s-compare-blue' + (lead === 'blue' ? ' lead' : '')}>
                  <span className="v4s-sr">{blueName}: </span>{formatValue(row.blue, row)}
                </span>
              </div>
              <div className={'v4s-compare-bar' + (empty ? ' empty' : '')} aria-hidden="true">
                <span className="red" style={{ flexGrow: empty ? 1 : red }} />
                <span className="blue" style={{ flexGrow: empty ? 1 : blue }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

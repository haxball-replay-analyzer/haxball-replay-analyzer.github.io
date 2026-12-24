import { useSelector, useDispatch } from "react-redux";
import { selectStat, selectPlayer, selectHeatmap, selectRatingPlayer } from "../../slices/gameStatsSlice";
import { setRatingsInfoOpen } from "../../slices/mainModeSlice";
import { trackFeature } from "../../urlParams";
import {
  RATING_COMPONENTS,
  componentBarGeometry,
  findMatchRating,
  formatRatingScore,
  formatRoleWeights,
  ineligibleReasonLabel,
  isSupportedRatingMatch,
  matchPlayerRatings,
  ratingTier,
  resolveMatchProfileLabel,
  shouldShowIneligibleBanner
} from "../../ratings/client";
import { goalScorer, hasXg, playerXg } from "./heatmapScale";

const ROLE_COLORS = {
  GK: '#f59e0b',
  DEF: '#38bdf8',
  MID: '#a78bfa',
  ATT: '#34d399'
};

// Kolumny liczb w tabeli; `layer` = warstwa mapy gracza po kliknięciu liczby.
const STAT_COLUMNS = [
  { key: 'goals', label: 'Goals', layer: 'Goals' },
  { key: 'assists', label: 'Assists', layer: 'Assists' },
  { key: 'kicks', label: 'Kicks', layer: 'Kicks' },
  { key: 'passes', label: 'Passes', layer: 'Passes' },
  { key: 'shots', label: 'On goal', title: 'Shots on goal', layer: 'Shots' }
];
// B-27: obrony (statsVersion 4); xG (pakiet XG, gdy dane go mają).
const SAVES_COLUMN = { key: 'saves', label: 'Saves', layer: 'Saves' };
const XG_COLUMN = { key: 'xg', label: 'xG', title: 'Expected goals', layer: 'Shots', decimals: 2 };
const SPACE_COLUMNS = [
  { key: 'bumps', label: 'Bumps' },
  { key: 'touches', label: 'Touches' }
];

// Gracze meczu w kolejności drużyn: najpierw Red, potem Blue (kolejność z `match.player`).
export function matchPlayers(match) {
  const out = [];
  const byNick = new Map((match.player || []).map((p) => [p.nick, p]));
  const seen = new Set();
  for (const team of ['red', 'blue']) {
    const list = team === 'red' ? match.redTeam || [] : match.blueTeam || [];
    const ordered = (match.player || []).filter((p) => list.includes(p.nick)).map((p) => p.nick);
    for (const nick of list) if (!ordered.includes(nick)) ordered.push(nick);
    for (const nick of ordered) {
      if (seen.has(nick)) continue;
      seen.add(nick);
      out.push({ nick, team, nation: byNick.get(nick)?.nation || null });
    }
  }
  return out;
}

// Liczby gracza z tablic meczu (jak dawny widok: asysta liczy się, gdy gracz nie jest strzelcem).
export function playerCounts(match) {
  const counts = new Map();
  const get = (nick) => {
    let c = counts.get(nick);
    if (!c) {
      c = { goals: 0, assists: 0, kicks: 0, passes: 0, shots: 0, saves: 0, xg: 0, bumps: 0, touches: 0 };
      counts.set(nick, c);
    }
    return c;
  };
  for (const g of match.goals || []) {
    // gol samobójczy nie jest golem strzelca (w danych: nick z przyrostkiem „ (own goal)”)
    if (g.scorer != null && !goalScorer(g).ownGoal) get(g.scorer).goals++;
    if (g.assist?.player != null && g.assist.player !== g.scorer) get(g.assist.player).assists++;
  }
  for (const k of match.kicks || []) get(k.player).kicks++;
  for (const p of match.passes || []) get(p.player).passes++;
  for (const s of match.shots || []) get(s.player).shots++;
  for (const s of match.saves || []) get(s.player).saves++;
  if (hasXg(match)) {
    for (const p of match.player || []) get(p.nick).xg = playerXg(match, p.nick) || 0;
  }
  if (match.spaceMode) {
    for (const nick of match.bumps || []) get(nick).bumps++;
    for (const nick of match.touches || []) get(nick).touches++;
  }
  return { get };
}

// Gracz mapy: wybrany, gdy grał w meczu; inaczej pierwszy gracz Red (albo Blue).
export function resolveMapPlayer(match, selectedPlayer) {
  const red = match.redTeam || [], blue = match.blueTeam || [];
  if (selectedPlayer !== -1 && (red.includes(selectedPlayer) || blue.includes(selectedPlayer))) return selectedPlayer;
  return red[0] ?? blue[0] ?? null;
}

function tierClass(score) {
  const t = ratingTier(score);
  if (t === 'elite' || t === 'good') return ' good';
  if (t === 'below' || t === 'low') return ' low';
  return '';
}

function sortRows(rows, sort) {
  if (sort === 'rating') {
    return rows.slice().sort((a, b) => {
      const sa = a.rating && Number.isFinite(a.rating.ratingOverall) ? a.rating.ratingOverall : -Infinity;
      const sb = b.rating && Number.isFinite(b.rating.ratingOverall) ? b.rating.ratingOverall : -Infinity;
      return sb - sa;
    });
  }
  if (typeof sort === 'string' && sort !== 'team') {
    return rows.slice().sort((a, b) => (b.counts[sort] || 0) - (a.counts[sort] || 0));
  }
  return rows;
}

function RatingBanners({ match, mtc, onRetry }) {
  const dispatch = useDispatch();
  const ratings = useSelector((state) => state.gameStats.ratings);
  const connectedHalves = useSelector((state) => state.gameStats.connectedHalves);
  const isCandidate = !connectedHalves && isSupportedRatingMatch(match);
  if (!isCandidate) return null;
  const matchRating = ratings?.status === 'ready' ? findMatchRating(ratings, mtc) : null;
  const infoLink = (
    <button type="button" className="v4s-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>How ratings work</button>
  );

  if (ratings?.status === 'loading' || ratings?.status === 'queued' || ratings?.status === 'processing') {
    return (
      <div className="v4s-banner pending" role="status">
        <span className="v4s-banner-text">
          <span className="rating-spinner" aria-hidden="true" />
          Calculating match ratings…
          {ratings.status === 'queued' && ratings.position > 1 ? ` (queue #${ratings.position})` : ''}
        </span>
        {infoLink}
      </div>
    );
  }
  if (ratings?.status === 'timeout') {
    return (
      <div className="v4s-banner muted">
        <span className="v4s-banner-text">Ratings are still calculating.</span>
        <span className="v4s-banner-text">
          {typeof onRetry === 'function' && (
            <button type="button" className="v4s-btn ghost small" onClick={onRetry}>Retry</button>
          )}
          {infoLink}
        </span>
      </div>
    );
  }
  if (ratings?.status === 'ready' && shouldShowIneligibleBanner(matchRating)) {
    return (
      <div className="v4s-banner muted">
        <span className="v4s-banner-text">{ineligibleReasonLabel(matchRating.ineligibleReason)}</span>
        {infoLink}
      </div>
    );
  }
  return null;
}

function RatingBreakdown({ row, isBest, profileLabel, version, onClose }) {
  const dispatch = useDispatch();
  const pr = row.rating;
  const roleMix = formatRoleWeights(pr.roleWeights);
  return (
    <div className="v4s-card v4s-breakdown" aria-label={'Rating breakdown of ' + row.nick}>
      <div className="v4s-breakdown-head">
        <div className="v4s-breakdown-title">
          <strong>{row.nick}</strong>
          <span className={'v4s-rate static' + tierClass(pr.ratingOverall) + (isBest ? ' best' : '')}>
            {isBest ? '★ ' : ''}{formatRatingScore(pr.ratingOverall)} / 10
          </span>
          {isBest && <span className="v4s-best-tag">Best in match</span>}
          {pr.isAnomaly && <span className="v4s-anomaly-tag">Unusual match profile</span>}
        </div>
        <div className="v4s-breakdown-meta">
          <span>
            {profileLabel ? profileLabel + ' · ' : ''}{Number(pr.minutesPlayed || 0).toFixed(1)} min · v{version}
          </span>
          <button type="button" className="v4s-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>How ratings work</button>
          <button type="button" className="v4s-ibtn small" aria-label="Close rating breakdown" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
      </div>
      <div className="v4s-comps">
        {RATING_COMPONENTS.map(({ key, label }) => {
          const bar = componentBarGeometry(pr.components ? pr.components[key] : 0);
          return (
            <div className="v4s-comp" key={key}>
              <span className="v4s-comp-label">{label}</span>
              <div className="v4s-comp-track" aria-hidden="true">
                <div className="neg">{bar.side === 'negative' && <span style={{ width: bar.widthPct + '%' }} />}</div>
                <span className="zero" />
                <div className="pos">{bar.side === 'positive' && <span style={{ width: bar.widthPct + '%' }} />}</div>
              </div>
              <span className={'v4s-comp-value ' + bar.side}>{bar.formatted}</span>
            </div>
          );
        })}
      </div>
      {roleMix.length > 0 && (
        <div className="v4s-mix">
          <span className="v4s-muted">Role mix: {roleMix.map((rm) => `${rm.role} ${rm.pct}%`).join(', ')}</span>
          <div className="v4s-mix-bar" aria-hidden="true">
            {roleMix.map((rm) => (
              <span key={rm.role} title={`${rm.role}: ${rm.pct}%`} style={{ flexGrow: rm.pct, backgroundColor: ROLE_COLORS[rm.role] || '#64748b' }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PlayerStats({ onRetryRatings }) {
  const match = useSelector((state) => state.gameStats.matches);
  const mtc = useSelector((state) => state.gameStats.selectedMatch);
  const sortState = useSelector((state) => state.gameStats.selectedStat);
  const ratings = useSelector((state) => state.gameStats.ratings);
  const connectedHalves = useSelector((state) => state.gameStats.connectedHalves);
  const selectedRatingPlayer = useSelector((state) => state.gameStats.selectedRatingPlayer);
  const selectedPlayer = useSelector((state) => state.gameStats.selectedPlayer);
  const selectedHeatmap = useSelector((state) => state.gameStats.selectedHeatmap);
  const dispatch = useDispatch();

  const currentMatch = match[mtc];
  const matchRating = !connectedHalves && ratings?.status === 'ready' ? findMatchRating(ratings, mtc) : null;
  const profileLabel = resolveMatchProfileLabel(matchRating, ratings);
  const ratedByNick =
    matchRating && matchRating.status === 'rated' && Array.isArray(matchRating.players) && matchRating.players.length > 0
      ? matchPlayerRatings(currentMatch.player, currentMatch.redTeam, currentMatch.blueTeam, matchRating.players)
      : new Map();
  const hasRatings = ratedByNick.size > 0;
  const ratingVersion = matchRating?.ratingVersion || ratings?.ratingVersion || 1;

  let bestRating = -Infinity;
  for (const pr of ratedByNick.values()) {
    if (Number.isFinite(pr.ratingOverall) && pr.ratingOverall > bestRating) bestRating = pr.ratingOverall;
  }
  const isBest = (pr) => Boolean(pr && Number.isFinite(bestRating) && Math.abs(pr.ratingOverall - bestRating) < 1e-9);

  const counts = playerCounts(currentMatch);
  const baseRows = matchPlayers(currentMatch).map((p) => ({
    ...p,
    counts: counts.get(p.nick),
    rating: ratedByNick.get(p.nick) || null
  }));
  const sort = typeof sortState === 'string' && (sortState !== 'rating' || hasRatings) && (sortState !== 'xg' || hasXg(currentMatch)) ? sortState : 'team';
  const rows = sortRows(baseRows, sort);
  const mapPlayer = resolveMapPlayer(currentMatch, selectedPlayer);
  const columns = [
    ...STAT_COLUMNS,
    ...(Array.isArray(currentMatch.saves) ? [SAVES_COLUMN] : []),
    ...(hasXg(currentMatch) ? [XG_COLUMN] : []),
    ...(currentMatch.spaceMode ? SPACE_COLUMNS : [])
  ];
  const breakdownRow = hasRatings ? rows.find((r) => r.nick === selectedRatingPlayer && r.rating) : null;

  function showOnMap(nick, layer) {
    trackFeature('heatmap');
    dispatch(selectPlayer(nick));
    dispatch(selectHeatmap(layer));
    // Na wąskim ekranie mapa jest pod tabelą: przewiń do niej, żeby było widać zmianę.
    if (window.matchMedia && window.matchMedia('(max-width: 899px)').matches) {
      const el = document.getElementById('v4s-map');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function header(key, label, title) {
    const on = sort === key;
    return (
      <button
        type="button"
        className={'v4s-sort' + (on ? ' on' : '') + (key === 'team' ? ' left' : '')}
        aria-pressed={on}
        title={title ? 'Sort by ' + title.toLowerCase() : key === 'team' ? 'Sort by team' : 'Sort by ' + label.toLowerCase()}
        onClick={() => dispatch(selectStat(key))}
      >
        {label}{on && key !== 'team' ? ' ▾' : ''}
      </button>
    );
  }

  return (
    <section className="v4s-section" aria-labelledby="v4s-players-h">
      <div className="v4s-section-head">
        <h2 id="v4s-players-h" className="v4s-h2">Players</h2>
        {hasRatings && (
          <span className="v4s-muted">
            {profileLabel ? `${profileLabel} ratings` : 'Match ratings'}, v{ratingVersion} ·{' '}
            <button type="button" className="v4s-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>How ratings work</button>
          </span>
        )}
      </div>
      <RatingBanners match={currentMatch} mtc={mtc} onRetry={onRetryRatings} />
      <p className="v4s-hint">
        Click a number to see it on the player map.{hasRatings ? ' Click a rating for its breakdown.' : ''} Click a column to sort.
      </p>
      <div className="v4s-card v4s-table-wrap">
        <table className={'v4s-table' + (hasRatings ? ' rated' : '')}>
          <thead>
            <tr>
              <th scope="col" className="v4s-col-player" aria-sort={sort === 'team' ? 'other' : 'none'}>{header('team', 'Player')}</th>
              {columns.map((c) => (
                <th scope="col" key={c.key} aria-sort={sort === c.key ? 'descending' : 'none'}>{header(c.key, c.label, c.title)}</th>
              ))}
              {hasRatings && <th scope="col"><span className="v4s-th-static">Role</span></th>}
              {hasRatings && <th scope="col" aria-sort={sort === 'rating' ? 'descending' : 'none'}>{header('rating', 'Rating', 'Match rating')}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const pr = row.rating;
              const best = isBest(pr);
              const open = Boolean(breakdownRow && breakdownRow.nick === row.nick);
              return (
                <tr key={row.team + '|' + row.nick}>
                  <th scope="row" className="v4s-col-player">
                    <span className="v4s-player">
                      <span className={'v4s-team-dot ' + row.team} aria-hidden="true" />
                      {row.nation ? <span className={'flagico f-' + row.nation} aria-hidden="true" /> : <span className="v4s-flag-empty" aria-hidden="true" />}
                      <button
                        type="button"
                        className={'v4s-nick' + (mapPlayer === row.nick && selectedHeatmap === 'Heatmap' ? ' on' : '')}
                        title={'Show heatmap of ' + row.nick}
                        onClick={() => showOnMap(row.nick, 'Heatmap')}
                      >
                        {row.nick}
                      </button>
                      <span className="v4s-sr">{row.team === 'red' ? 'Red team' : 'Blue team'}</span>
                    </span>
                  </th>
                  {columns.map((c) => {
                    const v = row.counts[c.key] || 0;
                    const shown = c.decimals ? v.toFixed(c.decimals) : v;
                    if (!c.layer) return <td key={c.key}><span className={'v4s-num' + (v === 0 ? ' zero' : '')}>{shown}</span></td>;
                    const on = mapPlayer === row.nick && selectedHeatmap === c.layer;
                    return (
                      <td key={c.key}>
                        <button
                          type="button"
                          className={'v4s-cell' + (v === 0 ? ' zero' : '') + (on ? ' on' : '')}
                          aria-pressed={on}
                          aria-label={`${shown} ${(c.title || c.label).toLowerCase()} by ${row.nick}, show on map`}
                          onClick={() => showOnMap(row.nick, c.layer)}
                        >
                          {shown}
                        </button>
                      </td>
                    );
                  })}
                  {hasRatings && (
                    <td>
                      {pr ? (
                        <span className={'v4s-role ' + String(pr.role || '').toLowerCase()}>{pr.role}</span>
                      ) : <span className="v4s-muted">—</span>}
                    </td>
                  )}
                  {hasRatings && (
                    <td>
                      {pr ? (
                        <button
                          type="button"
                          className={'v4s-rate' + tierClass(pr.ratingOverall) + (best ? ' best' : '') + (open ? ' open' : '')}
                          aria-expanded={open}
                          title="Show rating breakdown"
                          onClick={() => {
                            if (!open) trackFeature('rating_breakdown');
                            dispatch(selectRatingPlayer(open ? null : row.nick));
                          }}
                        >
                          {best ? '★ ' : ''}{formatRatingScore(pr.ratingOverall)}
                        </button>
                      ) : <span className="v4s-muted">—</span>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {breakdownRow && (
        <RatingBreakdown
          row={breakdownRow}
          isBest={isBest(breakdownRow.rating)}
          profileLabel={profileLabel}
          version={ratingVersion}
          onClose={() => dispatch(selectRatingPlayer(null))}
        />
      )}
    </section>
  );
}

export default PlayerStats;

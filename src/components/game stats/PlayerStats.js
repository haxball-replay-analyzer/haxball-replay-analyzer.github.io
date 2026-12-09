import { useSelector, useDispatch } from "react-redux";
import { selectStat, selectPlayer, selectHeatmap, selectRatingPlayer } from "../../slices/gameStatsSlice";
import { setRatingsInfoOpen } from "../../slices/mainModeSlice";
import React from "react";
import {
  RATING_COMPONENTS,
  componentBarGeometry,
  findMatchRating,
  formatRatingScore,
  formatRoleWeights,
  matchPlayerRatings,
  ratingTier,
  resolveMatchProfileLabel
} from "../../ratings/client";

const ROLE_COLORS = {
  GK: '#f59e0b',
  DEF: '#38bdf8',
  MID: '#a78bfa',
  ATT: '#34d399'
};

function PlayerStats() {

  const match = useSelector((state) => state.gameStats.matches);
  const mtc = useSelector((state) => state.gameStats.selectedMatch);
  const par = useSelector((state) => state.gameStats.selectedStat);
  const ratings = useSelector((state) => state.gameStats.ratings);
  const connectedHalves = useSelector((state) => state.gameStats.connectedHalves);
  const selectedRatingPlayer = useSelector((state) => state.gameStats.selectedRatingPlayer);
  const dispatch = useDispatch();

  const currentMatch = match[mtc];
  const matchRating = !connectedHalves && ratings?.status === 'ready' ? findMatchRating(ratings, mtc) : null;
  const profileLabel = resolveMatchProfileLabel(matchRating, ratings);
  const hasRatings = Boolean(matchRating && matchRating.status === 'rated' && Array.isArray(matchRating.players) && matchRating.players.length > 0);
  const ratedByNick = hasRatings
    ? matchPlayerRatings(currentMatch.player, currentMatch.redTeam, currentMatch.blueTeam, matchRating.players)
    : new Map();

  let bestRating = -Infinity;
  if (hasRatings) {
    for (const pr of ratedByNick.values()) {
      if (Number.isFinite(pr.ratingOverall) && pr.ratingOverall > bestRating) {
        bestRating = pr.ratingOverall;
      }
    }
  }

  let rows = [];
  for (let i = 0; i < currentMatch.player.length; i++) {
    const pr = currentMatch.player[i];
    let prGoals = 0, prAssists = 0, prKicks = 0, prPasses = 0, prShots = 0, prBumps = 0, prTouches = 0;
    for (let j = 0; j < currentMatch.goals.length; j++) {
      if (currentMatch.goals[j].scorer === pr.nick) prGoals++;
      else if (currentMatch.goals[j].assist?.player === pr.nick) prAssists++;
    }
    for (let j = 0; j < currentMatch.kicks.length; j++) if (currentMatch.kicks[j].player === pr.nick) prKicks++;
    for (let j = 0; j < currentMatch.passes.length; j++) if (currentMatch.passes[j].player === pr.nick) prPasses++;
    for (let j = 0; j < currentMatch.shots.length; j++) if (currentMatch.shots[j].player === pr.nick) prShots++;
    if (currentMatch.spaceMode) {
      for (let j = 0; j < currentMatch.bumps.length; j++) if (currentMatch.bumps[j] === pr.nick) prBumps++;
      for (let j = 0; j < currentMatch.touches.length; j++) if (currentMatch.touches[j] === pr.nick) prTouches++;
    }
    const cols = currentMatch.spaceMode
      ? [pr.nick, pr.nation, prGoals, prAssists, prKicks, prPasses, prShots, prBumps, prTouches]
      : [pr.nick, pr.nation, prGoals, prAssists, prKicks, prPasses, prShots];
    rows.push({
      nick: pr.nick,
      nation: pr.nation,
      cols,
      rating: ratedByNick.get(pr.nick) || null
    });
  }

  if (par === 'rating' && hasRatings) {
    rows = rows
      .filter((r) => currentMatch.redTeam.includes(r.nick) || currentMatch.blueTeam.includes(r.nick))
      .sort((a, b) => {
        const sa = a.rating ? a.rating.ratingOverall : -Infinity;
        const sb = b.rating ? b.rating.ratingOverall : -Infinity;
        return sb - sa;
      });
  } else if (typeof par === 'number' && par > 0) {
    const sorted = [];
    for (const r of rows) {
      if (!currentMatch.redTeam.includes(r.nick) && !currentMatch.blueTeam.includes(r.nick)) continue;
      const idx = sorted.findIndex((other) => r.cols[par] >= other.cols[par]);
      if (idx === -1) sorted.push(r);
      else sorted.splice(idx, 0, r);
    }
    rows = sorted;
  } else {
    const ordered = [];
    for (const r of rows) {
      if (currentMatch.redTeam.includes(r.nick)) ordered.splice(0, 0, r);
      else if (currentMatch.blueTeam.includes(r.nick)) ordered.push(r);
    }
    rows = ordered;
  }

  function handleHeaderSort(statKey) {
    dispatch(selectStat(statKey));
  }

  function handleMouseOver(e) {
    e.target.style.cursor = 'pointer';
    e.target.bgColor = 'darkgrey';
  }

  function handleMouseOut(e) {
    e.target.bgColor = '';
  }

  function showHeatMap(e) {
    e.target.style.cursor = 'pointer';
    e.target.bgColor = 'darkgrey';
    if (e.target.className === 'leftStat') {
      dispatch(selectHeatmap('Heatmap'));
      dispatch(selectPlayer(e.target.textContent.substring(1)));
    }
  }

  function changeHeatmap(e) {
    dispatch(selectPlayer(e.target.attributes.player.value));
    dispatch(selectHeatmap(e.target.attributes.stat.value));
  }

  function toggleBreakdown(nick) {
    dispatch(selectRatingPlayer(selectedRatingPlayer === nick ? null : nick));
  }

  const colCount = 6 + (currentMatch.spaceMode ? 2 : 0) + (hasRatings ? 2 : 0);

  return (
    <tbody>
      <tr style={{ height: 10 }}>
        <td> </td>
      </tr>
      <tr>
        <td className="leftStat" style={{ width: '25%' }} onClick={() => handleHeaderSort(0)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Players</td>
        <td className="centerStat" onClick={() => handleHeaderSort(2)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Goals</td>
        <td className="centerStat" onClick={() => handleHeaderSort(3)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Assists</td>
        <td className="centerStat" onClick={() => handleHeaderSort(4)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Kicks</td>
        <td className="centerStat" onClick={() => handleHeaderSort(5)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Passes</td>
        <td className="centerStat" onClick={() => handleHeaderSort(6)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Shots On Goal</td>
        {currentMatch.spaceMode && (
          <>
            <td className="centerStat" onClick={() => handleHeaderSort(7)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Bumps</td>
            <td className="centerStat" onClick={() => handleHeaderSort(8)} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut}>Touches</td>
          </>
        )}
        {hasRatings && (
          <>
            <td className="centerStat rating-header-role">Role</td>
            <td
              className={`centerStat rating-header-sort${par === 'rating' ? ' active' : ''}`}
              onClick={() => handleHeaderSort('rating')}
              onMouseOver={handleMouseOver}
              onMouseOut={handleMouseOut}
              title="Sort by match rating"
            >
              Rating{par === 'rating' ? ' ▼' : ''}
            </td>
          </>
        )}
      </tr>
      {rows.map((row, index) => {
        const stat = row.cols;
        const pr = row.rating;
        const isBest = pr && Number.isFinite(bestRating) && Math.abs(pr.ratingOverall - bestRating) < 1e-9;
        const isExpanded = Boolean(hasRatings && pr && selectedRatingPlayer === row.nick);
        const roleMix = pr ? formatRoleWeights(pr.roleWeights) : [];

        return (
          <React.Fragment key={row.nick + '-' + index}>
            <tr style={{ height: 5 }}></tr>
            <tr style={{ backgroundColor: currentMatch.redTeam.includes(row.nick) ? '#9c0603' : '#244a67' }}>
              <td className="leftStat" onMouseOver={showHeatMap} onMouseOut={handleMouseOut}>
                <div className={"flagico f-" + stat[1]} /> {stat[0]}
              </td>
              <td className="centerStat" onClick={changeHeatmap} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut} stat={"Goals"} player={stat[0]}>{stat[2]}</td>
              <td className="centerStat" onClick={changeHeatmap} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut} stat={"Assists"} player={stat[0]}>{stat[3]}</td>
              <td className="centerStat" onClick={changeHeatmap} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut} stat={"Kicks"} player={stat[0]}>{stat[4]}</td>
              <td className="centerStat" onClick={changeHeatmap} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut} stat={"Passes"} player={stat[0]}>{stat[5]}</td>
              <td className="centerStat" onClick={changeHeatmap} onMouseOver={handleMouseOver} onMouseOut={handleMouseOut} stat={"Shots"} player={stat[0]}>{stat[6]}</td>
              {currentMatch.spaceMode && (
                <>
                  <td className="centerStat">{stat[7]}</td>
                  <td className="centerStat">{stat[8]}</td>
                </>
              )}
              {hasRatings && (
                <>
                  <td className="centerStat">
                    {pr ? (
                      <span className={`rating-role-pill rating-role-pill--${String(pr.role || '').toLowerCase()}`}>
                        {pr.role}
                      </span>
                    ) : (
                      <span className="rating-empty-cell">—</span>
                    )}
                  </td>
                  <td className="centerStat">
                    {pr ? (
                      <button
                        type="button"
                        className={`rating-badge rating-badge--${ratingTier(pr.ratingOverall)}${isBest ? ' rating-badge--best' : ''}`}
                        aria-expanded={isExpanded}
                        onClick={() => toggleBreakdown(row.nick)}
                        title="Show rating breakdown"
                      >
                        {isBest ? '★ ' : ''}{formatRatingScore(pr.ratingOverall)}
                      </button>
                    ) : (
                      <span className="rating-empty-cell">—</span>
                    )}
                  </td>
                </>
              )}
            </tr>
            {isExpanded && (
              <tr className="rating-breakdown-row">
                <td colSpan={colCount}>
                  <div className="rating-breakdown">
                    <div className="rating-breakdown-header">
                      <div className="rating-breakdown-title">
                        <strong>{row.nick}</strong>
                        <span className={`rating-badge rating-badge--${ratingTier(pr.ratingOverall)}${isBest ? ' rating-badge--best' : ''}`}>
                          {isBest ? '★ ' : ''}{formatRatingScore(pr.ratingOverall)} / 10
                        </span>
                        {isBest && <span className="rating-mvp-tag">Best in match</span>}
                        {pr.isAnomaly && <span className="rating-anomaly-tag">Unusual match profile</span>}
                      </div>
                      <div className="rating-breakdown-meta">
                        {profileLabel && (
                          <>
                            <span>{profileLabel}</span>
                            <span>·</span>
                          </>
                        )}
                        <span>{Number(pr.minutesPlayed || 0).toFixed(1)} min</span>
                        <span>·</span>
                        <span>v{matchRating?.ratingVersion || ratings.ratingVersion || 1}</span>
                        <button
                          type="button"
                          className="rating-info-link"
                          onClick={() => dispatch(setRatingsInfoOpen(true))}
                        >
                          How ratings work
                        </button>
                      </div>
                    </div>

                    <div className="rating-comp-list">
                      {RATING_COMPONENTS.map(({ key, label }) => {
                        const val = pr.components ? pr.components[key] : 0;
                        const bar = componentBarGeometry(val);
                        return (
                          <div className="rating-comp-row" key={key}>
                            <span className="rating-comp-label">{label}</span>
                            <div className="rating-comp-track" aria-hidden="true">
                              <div className="rating-comp-half rating-comp-half--neg">
                                {bar.side === 'negative' && (
                                  <div className="rating-comp-fill rating-comp-fill--negative" style={{ width: `${bar.widthPct}%` }} />
                                )}
                              </div>
                              <div className="rating-comp-zero" />
                              <div className="rating-comp-half rating-comp-half--pos">
                                {bar.side === 'positive' && (
                                  <div className="rating-comp-fill rating-comp-fill--positive" style={{ width: `${bar.widthPct}%` }} />
                                )}
                              </div>
                            </div>
                            <span className={`rating-comp-value rating-comp-value--${bar.side}`}>
                              {bar.formatted}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {roleMix.length > 0 && (
                      <div className="rating-role-mix">
                        <div className="rating-role-mix-label">
                          Role mix:{' '}
                          {roleMix.map((rm) => `${rm.role} ${rm.pct}%`).join(' · ')}
                        </div>
                        <div className="rating-role-bar" aria-hidden="true">
                          {roleMix.map((rm) => (
                            <div
                              key={rm.role}
                              className="rating-role-segment"
                              style={{
                                width: `${rm.pct}%`,
                                backgroundColor: ROLE_COLORS[rm.role] || '#64748b'
                              }}
                              title={`${rm.role}: ${rm.pct}%`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </React.Fragment>
        );
      })}
    </tbody>
  );
}

export default PlayerStats;

import { useSelector, useDispatch } from "react-redux";
import { setMainMode, setRatingsInfoOpen } from "../../slices/mainModeSlice";
import { Component, useEffect } from "react";
import PlayerStats from "./PlayerStats";
import ThirdStats from "./ThirdStats";
import { watchGoal } from "../../game2";
import $ from 'jquery'
import { selectMatch, showNextMatch, showPreviousMatch, setStats, setConnectHalves, setRedTeamName, setBlueTeamName, setConnectedHalves, splitHalves, setStatsMode, showNextRaceSession, showPreviousRaceSession } from "../../slices/gameStatsSlice";
import HeatMap, { HeatMapDownload } from "./HeatMap";
import RaceStats from "./RaceStats";
import { changeTeamNames, sendMessageExp } from "../Home";
import { openModal } from "../Modal";
import {
  findMatchRating,
  ineligibleReasonLabel,
  isSupportedRatingMatch,
  resolveMatchProfileLabel,
  shouldShowIneligibleBanner
} from "../../ratings/client";

// Granica błędów (TD-045): wyjątek w widoku statystyk albo w heatmapie nie zdejmuje całej aplikacji.
class StatsErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Game stats:', error, info.componentStack);
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}

function GameStats(props) {

  const divStyle = useSelector((state) => state.gameStats.divStyle);
  const match = useSelector((state) => state.gameStats.matches)
  const mtc = useSelector((state) => state.gameStats.selectedMatch);
  const selectedPlayer = useSelector(state => state.gameStats.selectedPlayer)
  const selectedHeatmap = useSelector(state => state.gameStats.selectedHeatmap)
  const userUploaded = useSelector(state => state.mainMode.userUploaded)
  const doConnectHalves = useSelector(state => state.gameStats.connectHalves)
  const redTeamName = useSelector(state => state.gameStats.redTeamNames[mtc])
  const blueTeamName = useSelector(state => state.gameStats.blueTeamNames[mtc])
  const redTeamNames = useSelector(state => state.gameStats.redTeamNames)
  const blueTeamNames = useSelector(state => state.gameStats.blueTeamNames)
  const connectedHalves = useSelector(state => state.gameStats.connectedHalves)
  const race = useSelector(state => state.gameStats.race)
  const statsMode = useSelector(state => state.gameStats.statsMode)
  const selectedRaceSession = useSelector(state => state.gameStats.selectedRaceSession)
  const ratings = useSelector(state => state.gameStats.ratings)
  const replayId = props.replayId
  const onRetryRatings = props.onRetryRatings
  const dispatch = useDispatch();

  const currentMatch = match[mtc];
  const isCandidateMatch = !connectedHalves && isSupportedRatingMatch(currentMatch);
  const matchRating = !connectedHalves && ratings?.status === 'ready' ? findMatchRating(ratings, mtc) : null;
  const profileLabel = resolveMatchProfileLabel(matchRating, ratings);

  const isRaceDetected = race?.detection?.mode === 'racing';
  const isRacingMode = isRaceDetected && statsMode !== 'football';
  const raceSessions = race?.sessions || [];
  const navIndex = isRacingMode ? selectedRaceSession : mtc;
  const navTotal = isRacingMode ? raceSessions.length : match.length;

  var offset = {
    left: divStyle.offsetLeft,
    top: divStyle.offsetTop + divStyle.offsetParentTop
  }

  function completeFunction() {
    dispatch(setMainMode('home'))
  }

  function closeStats(e, completeF = null) {

    $("#prevMatch").css('display', 'none')
    $("#nextMatch").css('display', 'none')

    $('#game-stats').animate({
      left: offset.left,
      opacity: 0.5,
      top: offset.top,
      width: divStyle.clientWidth,
      height: divStyle.clientHeight
    }, { duration: 300, easing: 'swing', queue: false });

    $('#greyer').animate({
      opacity: 0
    }, { duration: 300, easing: 'swing', queue: false, complete: function () { completeF ? completeF() : completeFunction() } });

  }

  function downloadMap() {
    var blob = new Blob([JSON.stringify(match[mtc].stadium, null, "\t")], { type: 'text' });
    var a = window.document.createElement("a");
    a.href = window.URL.createObjectURL(blob);
    a.download = match[mtc].stadium.name + ".hbs";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function parseTime(par) {
    var gt = (par / 60).toFixed();
    var mins = Math.floor(gt / 60);
    gt -= mins * 60;
    if (gt < 10) gt = "0" + gt;
    return "" + mins + ":" + gt;
  }

  function showMatch(x) {
    if (x === 'next') {
      dispatch(showNextMatch())
    } else if (x === 'prev') {
      dispatch(showPreviousMatch())
    } else {
      dispatch(selectMatch(x.target.value))
    }
  }

  function nextMatch() {
    if (isRacingMode) {
      if (selectedRaceSession < raceSessions.length - 1) dispatch(showNextRaceSession());
    } else if (mtc < match.length - 1) {
      showMatch('next')
    }
  }
  function prevMatch() {
    if (isRacingMode) {
      if (selectedRaceSession > 0) dispatch(showPreviousRaceSession());
    } else if (mtc != 0) {
      showMatch('prev')
    }
  }

  function handleBlur() {
    if (userUploaded) {
      changeTeamNames([redTeamName, blueTeamName], mtc)
      openModal('Successfully changed team name', 'green', 3)
    }
  }

  function handleInput(x) {
    if (userUploaded) {
      if (x.target.id === 'redTeam') {
        dispatch(setRedTeamName({ mtc: mtc, name: x.target.value }))
      } else if (x.target.id === 'blueTeam') {
        dispatch(setBlueTeamName({ mtc: mtc, name: x.target.value }))
      }

      var l = x.target.value.length
      if (l > 6) {
        var size = 50 - 2 * l;
        if (size < 14) size = 14;
        x.target.style['font-size'] = '' + size + 'px';
      } else x.target.style['font-size'] = '40px';
    } else {
      openModal('You can\'t edit team names in this replay.', 'darkred', 4)
    }
  }

  function handleMouseOver(e) {
    if (e.target.className === match[mtc].goals[$(e.target).attr('goalindex')].for) {
      e.target.bgColor = '#244a67'
      e.target.style.cursor = 'pointer'
    } else e.target.style.cursor = 'default'
  }

  function handleMouseOut(e) {
    e.target.bgColor = ''
  }

  function watchGoal_(e) {
    if (e.target.className === match[mtc].goals[$(e.target).attr('goalindex')].for) {
      var goalindex = Number($(e.target).attr('goalindex'));
      for (var i = 0; i < mtc; i++) {
        goalindex = goalindex + match[i].goals.length;
      }
      closeStats(watchGoal(goalindex))
    }
  }

  function connectHalves() {
    dispatch(setConnectHalves(false))
    dispatch(setConnectedHalves(true))
    var newMatch = {
      gameTicks: match[0].gameTicks + match[1].gameTicks,
      goals: [...match[0].goals],
      kicks: match[0].kicks.concat(match[1].kicks),
      kicksRed: match[0].kicksRed + match[1].kicksBlue,
      kicksBlue: match[0].kicksBlue + match[1].kicksRed,
      passes: match[0].passes.concat(match[1].passes),
      passesRed: match[0].passesRed + match[1].passesBlue,
      passesBlue: match[0].passesBlue + match[1].passesRed,
      player: [...match[0].player],
      possRed: match[0].possRed + match[1].possBlue,
      possBlue: match[0].possBlue + match[1].possRed,
      scoreRed: match[0].scoreRed + match[1].scoreBlue,
      scoreBlue: match[0].scoreBlue + match[1].scoreRed,
      shots: match[0].shots.concat(match[1].shots),
      shotsRed: match[0].shotsRed + match[1].shotsBlue,
      shotsBlue: match[0].shotsBlue + match[1].shotsRed,
      spaceMode: match[0].spaceMode,
      stadium: match[0].stadium,
      thirds: [...match[0].thirds]
    }

    var newPlayers = [];
    for (let player of match[1].player) {
      if (!newMatch.player.includes(player)) newPlayers.push(player)
    }
    newMatch.player = match[0].player.concat(newPlayers);

    newMatch.redTeam = match[0].redTeam;
    var newRed = [];
    for (let player of match[1].blueTeam) {
      if (!newMatch.redTeam.includes(player)) newRed.push(player);
    }
    newMatch.redTeam = match[0].redTeam.concat(newRed)

    var newBlue = [];
    newMatch.blueTeam = match[0].blueTeam;
    for (let player of match[1].redTeam) {
      if (!newMatch.blueTeam.includes(player)) newBlue.push(player);
    }
    newMatch.blueTeam = match[0].blueTeam.concat(newBlue)

    for (let goal of match[1].goals) {
      var newGoal = JSON.parse(JSON.stringify(goal));
      newGoal.currentScore = [...newMatch.goals[newMatch.goals.length - 1].currentScore];
      if (newGoal.for === 'Red') {
        newGoal.for = 'Blue';
        newGoal.currentScore[1]++;
      } else {
        newGoal.for = 'Red';
        newGoal.currentScore[0]++;
      }
      newMatch.goals.push(newGoal)
    }

    newMatch.thirds[0] += match[1].thirds[2];
    newMatch.thirds[1] += match[1].thirds[1];
    newMatch.thirds[2] += match[1].thirds[0];

    dispatch(setStats([newMatch]))
    const toSend = {
      header: 'connectHalves',
      replayId: replayId
    }
    sendMessageExp(toSend)
  }

  function splitHalvesFn() {
    dispatch(setConnectedHalves(false))
    dispatch(splitHalves());
    const toSend = {
      header: 'splitHalves',
      replayId: replayId
    }
    sendMessageExp(toSend);
    openModal('Successfully splitted match back into 2 halves', 'green', 4)
  }

  function showButtons() {
    $('#prevMatch').css('display', navIndex <= 0 || navTotal <= 1 ? 'none' : 'block')
    $('#nextMatch').css('display', navIndex >= navTotal - 1 || navTotal <= 1 ? 'none' : 'block')

    const newLeft = $("#greyer").width() * 0.1 - 50;
    const newRight = $("#greyer").width() * 0.9 + 10;
    $('#prevMatch').animate({
      left: newLeft
    }, { duration: 1000, easing: 'swing', queue: false });

    $('#nextMatch').animate({
      left: newRight
    }, { duration: 1000, easing: 'swing', queue: false });
  }

  useEffect(() => {
    $("#prevMatch").css('display', navIndex <= 0 || navTotal <= 1 ? 'none' : 'block')
    $("#nextMatch").css('display', navIndex >= navTotal - 1 || navTotal <= 1 ? 'none' : 'block')
  }, [navIndex, navTotal])

  useEffect(() => {

    if (doConnectHalves) connectHalves();

    $("#prevMatch").css('display', 'none')
    $("#nextMatch").css('display', 'none')

    $('#game-stats').animate({
      left: '10vw',
      opacity: 1,
      top: '5vh',
      width: '80vw',
      height: '90vh'
    }, { duration: 300, easing: 'swing', queue: false, complete: function () { showButtons() } });

    $('#greyer').animate({
      opacity: 0.5
    }, { duration: 300, easing: 'swing', queue: false });

  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- animacja otwarcia tylko raz

  return (
    <>
      <button id='prevMatch' onClick={prevMatch} style={{ display: 'none', zIndex: 2, fontSize: 25, position: 'fixed', width: 40, height: 40, padding: '0 0 0 0', top: 'calc(50% - 20px)', left: '10vw' }}>◄
        <span className="tooltip-left">{isRacingMode ? 'Previous session' : 'Previous match'}</span>
      </button>
      <button id='nextMatch' onClick={nextMatch} style={{ display: 'none', zIndex: 2, fontSize: 25, position: 'fixed', width: 40, height: 40, padding: '0 0 0 0', top: 'calc(50% - 20px)', left: 'calc(90vw - 40px)' }}>►
        <span className="tooltip">{isRacingMode ? 'Next session' : 'Next match'}</span>
      </button>
      <div id='game-stats' className="dialog kick-player-view" style={{ zIndex: 2, opacity: 0.5, overflowY: 'hidden', position: 'absolute', left: offset.left, top: offset.top, width: divStyle.clientWidth, height: divStyle.clientHeight }}>
        <button onClick={closeStats} style={{ position: 'absolute', right: 20, zIndex: 3 }} >Close ❌</button>
        {isRacingMode ? (
          <RaceStats
            onClose={closeStats}
            onSwitchToFootball={() => dispatch(setStatsMode('football'))}
            ErrorBoundary={StatsErrorBoundary}
          />
        ) : !match[mtc] ? (
          <div className="race-stats-empty" style={{ paddingTop: 40 }}>
            <h1 className="title">Match stats</h1>
            <p>No match stats were recorded in this replay.</p>
            {isRaceDetected && (
              <button type="button" onClick={() => dispatch(setStatsMode('racing'))}>Switch to Racing stats</button>
            )}
          </div>
        ) : (
          <>
            <h1 id="title" className="title" style={{ paddingRight: 110 }}>
              Match stats{match[mtc].spaceMode && ' (space mode)'}:
              <select value={mtc} onChange={showMatch}>
                {match.map((m, index) => <option value={index} key={index} >
                  {index + 1}: {redTeamNames[index]} {match[index].scoreRed}:{match[index].scoreBlue} {blueTeamNames[index]}
                </option>)}
              </select>
              {(match.length === 2 && userUploaded) && <button onClick={connectHalves} style={{ margin: '0 10px 0 30px' }}>Connect 2 halves</button>}
              {(connectedHalves && userUploaded) && <button onClick={splitHalvesFn} style={{ margin: '0 10px 0 30px' }}>Split halves back</button>}
              {match[mtc].stadium.canBeStored && <button onClick={downloadMap} style={{ margin: '0 10px 0 30px' }}>Download map</button>}
              {isRaceDetected && (
                <span className="stats-mode-switch" role="group" aria-label="Stats view mode" style={{ marginLeft: 12 }}>
                  <button type="button" className="active" disabled>Match</button>
                  <button type="button" onClick={() => dispatch(setStatsMode('racing'))}>Racing</button>
                </span>
              )}
            </h1>
            <div id='leftHalf' style={{ overflowY: 'scroll', width: '50%', float: 'left', height: '100%' }}>
          <table style={{ width: '100%' }}><tbody>
            <tr id='trosso' style={{ textAlign: 'center' }}>
              <td style={{ fontSize: 40, color: 'red', width: '40%' }}>
                <input id='redTeam' type="text" value={redTeamName} onChange={handleInput} onBlur={handleBlur} style={{ fontSize: 40, textAlign: 'right', color: 'red', borderStyle: 'hidden', backgroundColor: '#1a2125', width: 200 }} />
              </td>
              <td style={{ fontSize: 60, width: '20%' }}>
                {match[mtc].scoreRed + ':' + match[mtc].scoreBlue}
              </td>
              <td style={{ fontSize: 40, color: 'red', width: '40%' }}>
                <input id='blueTeam' type="text" value={blueTeamName} onChange={handleInput} onBlur={handleBlur} style={{ fontSize: 40, textAlign: 'left', color: '#5688e5', borderStyle: 'hidden', backgroundColor: '#1a2125', width: 200 }} />
              </td>
            </tr>
            <tr>
              <td>
              </td>
              <td id='game-time' style={{ textAlign: 'center' }}>Game time: {parseTime(match[mtc].gameTicks)}</td>
              <td></td>
            </tr>
            <tr style={{ height: 15 }}><td> </td></tr>
            <tr style={{ fontSize: '20px', textAlign: 'center' }}>
              <td></td>
              <td>GOALS</td>
              <td></td>
            </tr>
            <tr style={{ height: 15 }}>
              <td> </td>
            </tr>
          </tbody></table>

          <table style={{ width: '100%' }}><tbody>

            {match[mtc].goals.map((goal, index) => {
              return (
                <tr key={index}>
                  <td className="Red" onClick={watchGoal_} goalindex={index} onMouseOverCapture={handleMouseOver} onMouseOutCapture={handleMouseOut} style={{ width: '45%', textAlign: 'right' }}>
                    {goal.for === 'Red' && (goal.scorer ?? 'unknown') + (goal.assist ? ' (' + goal.assist.player + ')' : '')}
                  </td>
                  <td style={{ width: '10%', textAlign: 'center', padding: 2 }}>
                    {goal.currentScore[0] + ':' + goal.currentScore[1]}
                  </td>
                  <td className="Blue" onClick={watchGoal_} goalindex={index} onMouseOverCapture={handleMouseOver} onMouseOutCapture={handleMouseOut} style={{ width: '45%', textAlign: 'left' }}>
                    {goal.for === 'Blue' && (goal.scorer ?? 'unknown') + (goal.assist ? ' (' + goal.assist.player + ')' : '')}
                  </td>
                </tr>
              )
            })}

          </tbody></table>

          <table style={{ width: '100%' }}><tbody>
            <tr style={{ height: 15 }}></tr>

            <tr style={{ fontSize: 20, textAlign: 'center' }}>
              <td style={{ width: '33%' }}></td>
              <td style={{ width: '34%' }}>STATS</td>
              <td style={{ width: '33%' }}></td>
            </tr>
            <tr style={{ height: 10 }}>
              <td> </td>
            </tr>

            <tr>
              <td className='redStats'>{(match[mtc].possRed / (match[mtc].possRed + match[mtc].possBlue) * 100).toFixed(1)}%</td>
              <td className="center">POSSESSION</td>
              <td className='blueStats'>{(match[mtc].possBlue / (match[mtc].possRed + match[mtc].possBlue) * 100).toFixed(1)}%</td>
            </tr>
            <tr>
              <td className="redStats">{match[mtc].kicksRed}</td>
              <td className="center">KICKS</td>
              <td className="blueStats">{match[mtc].kicksBlue}</td>
            </tr>
            <tr>
              <td className="redStats">{match[mtc].passesRed}</td>
              <td className="center">PASSES</td>
              <td className="blueStats">{match[mtc].passesBlue}</td>
            </tr>
            <tr>
              <td className="redStats">{match[mtc].shotsRed}</td>
              <td className="center">SHOTS ON GOAL</td>
              <td className="blueStats">{match[mtc].shotsBlue}</td>
            </tr>


            <tr style={{ height: 20 }}>
              <td> </td>
            </tr>

            <tr style={{ fontSize: 20, textAlign: 'center' }}>
              <td></td>
              <td>PLAYERS</td>
              <td></td>
            </tr>
          </tbody>
          </table>
          {isCandidateMatch && (ratings?.status === 'loading' || ratings?.status === 'queued' || ratings?.status === 'processing') && (
            <div className="rating-status-banner rating-status-banner--pending" role="status">
              <span className="rating-status-text">
                <span className="rating-spinner" aria-hidden="true" />
                Calculating match ratings…
                {ratings.status === 'queued' && ratings.position > 1 ? ` (queue #${ratings.position})` : ''}
              </span>
              <button type="button" className="rating-info-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>
                How ratings work
              </button>
            </div>
          )}
          {isCandidateMatch && ratings?.status === 'timeout' && (
            <div className="rating-status-banner rating-status-banner--muted">
              <span className="rating-status-text">Ratings are still calculating.</span>
              <span className="rating-status-actions">
                {typeof onRetryRatings === 'function' && (
                  <button type="button" className="rating-retry-btn" onClick={onRetryRatings}>Retry</button>
                )}
                <button type="button" className="rating-info-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>
                  How ratings work
                </button>
              </span>
            </div>
          )}
          {isCandidateMatch && ratings?.status === 'ready' && shouldShowIneligibleBanner(matchRating) && (
            <div className="rating-status-banner rating-status-banner--muted">
              <span className="rating-status-text">{ineligibleReasonLabel(matchRating.ineligibleReason)}</span>
              <button type="button" className="rating-info-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>
                How ratings work
              </button>
            </div>
          )}
          {!connectedHalves && ratings?.status === 'ready' && matchRating?.status === 'rated' && (
            <div className="rating-status-banner rating-status-banner--ready">
              <span className="rating-status-text">
                {profileLabel ? `${profileLabel} ratings` : 'Match ratings'} (v{matchRating.ratingVersion || ratings.ratingVersion || 1}) · Click a player&apos;s rating for breakdown
              </span>
              <button type="button" className="rating-info-link" onClick={() => dispatch(setRatingsInfoOpen(true))}>
                How ratings work
              </button>
            </div>
          )}
          <table id='div.tabela2' style={{ width: '100%' }}>
            <PlayerStats />
          </table>
        </div >
        <div id='rightHalf' style={{ position: 'absolute', left: '50%', top: '10%', overflowY: 'hidden', width: '50%', height: '90%' }}>
          <div style={{ height: '50%', overflow: 'hidden' }}>
            <ThirdStats />
          </div>
          <div style={{ height: '50%', overflow: 'hidden' }}>
            <p style={{ textAlign: 'center', fontSize: 18 }}>{selectedHeatmap.split(' ')[0]} of {selectedPlayer == -1 ? match[mtc].redTeam[0] : selectedPlayer}:{match[mtc].stadium ? <HeatMapDownload /> : null}</p>
            {match[mtc].stadium ? (
              <StatsErrorBoundary key={mtc + '|' + selectedPlayer + '|' + selectedHeatmap} fallback={() => <p style={{ textAlign: 'center' }}>This heatmap could not be drawn.</p>}>
                <HeatMap />
              </StatsErrorBoundary>
            ) : null}
          </div>
        </div >
          </>
        )}
      </div>
      <div id='greyer' onClick={closeStats} style={{ zIndex: 1, opacity: 0, backgroundColor: 'rgba(115, 136, 92)', position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh' }}></div>
    </>
  );
}

function SafeGameStats(props) {
  const dispatch = useDispatch();
  return (
    <StatsErrorBoundary fallback={(error) => (
      <div className="dialog" style={{ position: 'fixed', zIndex: 2, top: '40%', left: '50%', transform: 'translate(-50%, -50%)', padding: 20 }}>
        <p>Game stats could not be displayed: {String(error && error.message)}</p>
        <button onClick={() => dispatch(setMainMode('home'))}>Close ❌</button>
      </div>
    )}>
      <GameStats {...props} />
    </StatsErrorBoundary>
  );
}

export default SafeGameStats;
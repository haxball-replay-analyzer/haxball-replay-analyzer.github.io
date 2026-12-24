import { useSelector, useDispatch } from "react-redux";
import { setMainMode, setRatingsInfoOpen } from "../../slices/mainModeSlice";
import RatingsInfo from "../RatingsInfo";
import { Component, useCallback, useEffect, useRef, useState } from "react";
import PlayerStats from "./PlayerStats";
import ThirdStats from "./ThirdStats";
import TeamComparison from "./TeamComparison";
import { watchGoal } from "../../game2";
import { selectMatch, showNextMatch, showPreviousMatch, setStats, setConnectHalves, setRedTeamName, setBlueTeamName, setConnectedHalves, splitHalves, setStatsMode, showNextRaceSession, showPreviousRaceSession } from "../../slices/gameStatsSlice";
import PlayerMap from "./HeatMap";
import PassNetwork from "./PassNetwork";
import AveragePositions from "./AveragePositions";
import ShotMap from "./ShotMap";
import MatchCardButton from "./MatchCard";
import RaceStats from "./RaceStats";
import { changeTeamNames, sendMessageExp } from "../Home";
import { openModal } from "../Modal";
import { trackEvent, trackFeature } from "../../urlParams";
import { goalScorer, mergeHalvesGrid, swapEventTeams } from "./heatmapScale";

// Czas zamknięcia okna (ms); musi pasować do animacji `v4s-out` w v4-stats.scss.
const CLOSE_MS = 160;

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

function Icon({ d, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON_PREV = 'M15 6l-6 6 6 6';
const ICON_NEXT = 'M9 6l6 6-6 6';
const ICON_CLOSE = 'M6 6l12 12M18 6L6 18';
const ICON_DOWNLOAD = 'M12 4v11M7 10l5 5 5-5M5 20h14';
const ICON_EDIT = 'M4 20h4L19 9l-4-4L4 16v4z';
const ICON_PLAY = 'M7 4l13 8-13 8z';

// Przełącznik „Match / Racing” (gdy powtórka ma wyścig).
export function ModeSwitch({ mode, onMatch, onRacing }) {
  return (
    <div className="v4s-seg" role="group" aria-label="Stats view mode">
      <button type="button" className={mode === 'football' ? 'on' : ''} aria-pressed={mode === 'football'} onClick={mode === 'football' ? undefined : onMatch}>Match</button>
      <button type="button" className={mode === 'racing' ? 'on' : ''} aria-pressed={mode === 'racing'} onClick={mode === 'racing' ? undefined : onRacing}>Racing</button>
    </div>
  );
}

// Nagłówek okna statystyk: tytuł, strzałki i lista meczów (albo sesji wyścigu), akcje, zamknięcie.
// `nav`: { label, index, total, onPrev, onNext, select } (select = element <select>).
export function StatsHeader({ title, tag, nav, actions, onClose }) {
  return (
    <header className="v4s-header">
      <div className="v4s-header-main">
        <h1 id="v4s-title" className="v4s-h1">{title}</h1>
        {tag && <span className="v4s-tag">{tag}</span>}
        {nav && (
          <div className="v4s-nav" role="group" aria-label={'Choose ' + nav.label}>
            <button type="button" className="v4s-ibtn" aria-label={'Previous ' + nav.label} disabled={nav.index <= 0} onClick={nav.onPrev}>
              <Icon d={ICON_PREV} />
            </button>
            {nav.select}
            <button type="button" className="v4s-ibtn" aria-label={'Next ' + nav.label} disabled={nav.index >= nav.total - 1} onClick={nav.onNext}>
              <Icon d={ICON_NEXT} />
            </button>
          </div>
        )}
      </div>
      {actions && <div className="v4s-header-actions">{actions}</div>}
      <button type="button" className="v4s-ibtn v4s-close" aria-label="Close match stats" title="Close (Esc)" onClick={onClose}>
        <Icon d={ICON_CLOSE} size={22} />
      </button>
    </header>
  );
}

export function DownloadMapButton({ stadium, fallbackName }) {
  if (!stadium || !stadium.canBeStored) return null;
  function download() {
    const blob = new Blob([JSON.stringify(stadium, null, "\t")], { type: 'text' });
    const url = window.URL.createObjectURL(blob);
    const a = window.document.createElement("a");
    a.href = url;
    a.download = (stadium.name || fallbackName || 'map') + ".hbs";
    document.body.appendChild(a);
    a.click();
    trackEvent('file_saved', { kind: 'map_hbs' });
    document.body.removeChild(a);
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }
  return (
    <button type="button" className="v4s-btn" onClick={download} title="Download the map as a .hbs file">
      <Icon d={ICON_DOWNLOAD} size={16} />Download map
    </button>
  );
}

function parseTime(ticks) {
  const total = Math.round(ticks / 60);
  const mins = Math.floor(total / 60);
  const secs = total - mins * 60;
  return mins + ":" + (secs < 10 ? "0" + secs : secs);
}

// Rozmiar nazwy drużyny: długie nazwy maleją (dawniej skrypt w onChange zmieniał styl pola).
function nameScale(name) {
  const l = String(name || '').length;
  return l <= 8 ? 1 : Math.max(0.42, 1 - (l - 8) * 0.05);
}

function TeamName({ team, name, editable, mtc, onCommit }) {
  const dispatch = useDispatch();
  const style = { '--v4s-name-scale': nameScale(name) };
  if (!editable) {
    return <span className={'v4s-team-name ' + team} style={style} title={name}>{name}</span>;
  }
  function handleInput(e) {
    const action = team === 'red' ? setRedTeamName : setBlueTeamName;
    dispatch(action({ mtc, name: e.target.value }));
  }
  return (
    <span className={'v4s-team-edit ' + team}>
      {team === 'blue' ? null : <span className="v4s-edit-icon"><Icon d={ICON_EDIT} size={16} /></span>}
      <input
        className={'v4s-team-name ' + team}
        style={style}
        type="text"
        value={name ?? ''}
        aria-label={(team === 'red' ? 'Red' : 'Blue') + ' team name'}
        title="Click to rename the team"
        onChange={handleInput}
        onBlur={onCommit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      {team === 'blue' ? <span className="v4s-edit-icon"><Icon d={ICON_EDIT} size={16} /></span> : null}
    </span>
  );
}

function GoalsList({ match, redName, blueName, onWatch }) {
  const goals = match.goals || [];
  return (
    <section className="v4s-section" aria-labelledby="v4s-goals-h">
      <div className="v4s-section-head">
        <h2 id="v4s-goals-h" className="v4s-h2">Goals</h2>
        {goals.length > 0 && <span className="v4s-muted">Click a goal to watch it in the player</span>}
      </div>
      <div className="v4s-card v4s-goals">
        {goals.length === 0 && <p className="v4s-muted v4s-empty">No goals in this match.</p>}
        {goals.map((goal, index) => {
          const red = goal.for === 'Red';
          const { name, ownGoal } = goalScorer(goal);
          const scorer = name ?? 'Unknown';
          const assist = ownGoal ? null : goal.assist?.player;
          const score = goal.currentScore[0] + ':' + goal.currentScore[1];
          const time = goal.at?.time;
          const who = (
            <span className="v4s-goal-who">
              <strong>{scorer}</strong>
              {ownGoal ? <span className="v4s-og" title="Own goal">OG</span> : null}
              {assist ? <span className="v4s-muted"> assist {assist}</span> : null}
            </span>
          );
          return (
            <button
              type="button"
              key={index}
              className="v4s-goal"
              aria-label={`Watch goal ${score} for ${red ? redName : blueName} by ${scorer}${ownGoal ? ' (own goal)' : ''}${assist ? ', assist ' + assist : ''}${time ? ', at ' + time : ''}`}
              onClick={() => onWatch(index)}
            >
              <span className="v4s-goal-side red">{red ? who : null}</span>
              <span className="v4s-goal-mid">
                <span className={'v4s-chip ' + (red ? 'red' : 'blue')}><Icon d={ICON_PLAY} size={12} />{score}</span>
                {time && <span className="v4s-goal-time">{time}</span>}
              </span>
              <span className="v4s-goal-side blue">{red ? null : who}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// B-25, B-35, xG: mapy drużyn w jednej karcie (sieć podań, średnie pozycje, strzały).
const TEAM_VIEWS = [
  { id: 'passes', label: 'Pass network', feature: 'pass_network' },
  { id: 'positions', label: 'Positions', feature: 'average_positions' },
  { id: 'shots', label: 'Shots', feature: 'shot_map' }
];

function TeamMaps({ match, mtc, redName, blueName, ErrorBoundary }) {
  const [view, setView] = useState('passes');
  const [team, setTeam] = useState('red');
  let body;
  if (view === 'passes') body = <PassNetwork match={match} team={team} teamName={team === 'red' ? redName : blueName} />;
  else if (view === 'positions') body = <AveragePositions match={match} redName={redName} blueName={blueName} />;
  else body = <ShotMap match={match} redName={redName} blueName={blueName} />;
  return (
    <section id="v4s-team-maps" className="v4s-card v4s-section" aria-labelledby="v4s-team-maps-h">
      <div className="v4s-section-head">
        <h2 id="v4s-team-maps-h" className="v4s-h2">Team maps</h2>
      </div>
      <div className="v4s-map-controls">
        <div className="v4s-seg" role="group" aria-label="Team map">
          {TEAM_VIEWS.map((v) => (
            <button key={v.id} type="button" className={v.id === view ? 'on' : ''} aria-pressed={v.id === view} onClick={() => { trackFeature(v.feature); setView(v.id); }}>{v.label}</button>
          ))}
        </div>
        {view === 'passes' && (
          <div className="v4s-seg" role="group" aria-label="Team">
            {['red', 'blue'].map((t) => (
              <button key={t} type="button" className={(t === team ? 'on ' : '') + 'team-' + t} aria-pressed={t === team} onClick={() => setTeam(t)}>
                {t === 'red' ? redName : blueName}
              </button>
            ))}
          </div>
        )}
      </div>
      <ErrorBoundary key={mtc + '|' + view + '|' + team} fallback={() => <p className="v4s-muted">This map could not be drawn.</p>}>
        {body}
      </ErrorBoundary>
    </section>
  );
}

function GameStats(props) {

  const match = useSelector((state) => state.gameStats.matches)
  const mtc = useSelector((state) => state.gameStats.selectedMatch);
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
  const ratingsInfoOpen = useSelector(state => state.mainMode.ratingsInfoOpen)
  const replayId = props.replayId
  const onRetryRatings = props.onRetryRatings
  const dispatch = useDispatch();
  const dialogRef = useRef(null);
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);

  const isRaceDetected = race?.detection?.mode === 'racing';
  const isRacingMode = isRaceDetected && statsMode !== 'football';
  const raceSessions = race?.sessions || [];

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      dispatch(setMainMode('home'));
      return;
    }
    setClosing(true);
    setTimeout(() => dispatch(setMainMode('home')), CLOSE_MS);
  }, [dispatch]);

  function nextMatch() {
    if (isRacingMode) {
      if (selectedRaceSession < raceSessions.length - 1) dispatch(showNextRaceSession());
    } else if (mtc < match.length - 1) {
      dispatch(showNextMatch())
    }
  }
  function prevMatch() {
    if (isRacingMode) {
      if (selectedRaceSession > 0) dispatch(showPreviousRaceSession());
    } else if (mtc > 0) {
      dispatch(showPreviousMatch())
    }
  }

  function commitTeamNames() {
    if (userUploaded) {
      changeTeamNames([redTeamName, blueTeamName], mtc)
      openModal('Successfully changed team name', 'green', 3)
    }
  }

  function watchGoalAt(index) {
    var goalindex = index;
    for (var i = 0; i < mtc; i++) {
      goalindex = goalindex + match[i].goals.length;
    }
    watchGoal(goalindex);
    close();
  }

  function connectHalves() {
    dispatch(setConnectHalves(false))
    dispatch(setConnectedHalves(true))
    var newMatch = {
      gameTicks: match[0].gameTicks + match[1].gameTicks,
      goals: [...match[0].goals],
      kicks: match[0].kicks.concat(match[1].kicks),
      // statsVersion 4: zdarzenia drugiej połowy z zamienioną drużyną (sieć podań, mapa strzałów, obrony)
      kicksRed: match[0].kicksRed + match[1].kicksBlue,
      kicksBlue: match[0].kicksBlue + match[1].kicksRed,
      passes: match[0].passes.concat(swapEventTeams(match[1].passes)),
      passesRed: match[0].passesRed + match[1].passesBlue,
      passesBlue: match[0].passesBlue + match[1].passesRed,
      player: [...match[0].player],
      possRed: match[0].possRed + match[1].possBlue,
      possBlue: match[0].possBlue + match[1].possRed,
      scoreRed: match[0].scoreRed + match[1].scoreBlue,
      scoreBlue: match[0].scoreBlue + match[1].scoreRed,
      shots: match[0].shots.concat(swapEventTeams(match[1].shots)),
      shotsRed: match[0].shotsRed + match[1].shotsBlue,
      shotsBlue: match[0].shotsBlue + match[1].shotsRed,
      spaceMode: match[0].spaceMode,
      stadium: match[0].stadium,
      thirds: [...match[0].thirds]
    }
    if (Array.isArray(match[0].saves) && Array.isArray(match[1].saves)) {
      newMatch.saves = match[0].saves.concat(swapEventTeams(match[1].saves));
      newMatch.savesRed = (match[0].savesRed || 0) + (match[1].savesBlue || 0);
      newMatch.savesBlue = (match[0].savesBlue || 0) + (match[1].savesRed || 0);
    }
    if (typeof match[0].xgRed === 'number' && typeof match[1].xgRed === 'number') {
      newMatch.xgRed = match[0].xgRed + match[1].xgBlue;
      newMatch.xgBlue = match[0].xgBlue + match[1].xgRed;
      newMatch.xgModel = match[0].xgModel;
    }
    const grid = mergeHalvesGrid(match[0].heatmapGrid, match[1].heatmapGrid);
    if (grid) newMatch.heatmapGrid = grid;
    newMatch.stadiumSummary = match[0].stadiumSummary;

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
      // Gol z drugiej połowy przy pustej pierwszej: wynik liczymy od 0:0 (dawniej wyjątek).
      const last = newMatch.goals[newMatch.goals.length - 1];
      newGoal.currentScore = last ? [...last.currentScore] : [0, 0];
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

  useEffect(() => {
    if (doConnectHalves) connectHalves();
    // Fokus w oknie: klawiatura (Tab, Esc) działa od razu, czytnik ekranu ogłasza okno.
    if (dialogRef.current) dialogRef.current.focus({ preventScroll: true });
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- łączenie połów i fokus tylko raz

  // Esc zamyka okno; gdy nad nim jest okno „How ratings work”, Esc należy do niego.
  useEffect(() => {
    if (ratingsInfoOpen) return undefined;
    function onKey(e) {
      if (e.key === 'Escape') close();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, ratingsInfoOpen]);

  const modeSwitch = isRaceDetected ? (
    <ModeSwitch
      mode={isRacingMode ? 'racing' : 'football'}
      onMatch={() => dispatch(setStatsMode('football'))}
      onRacing={() => dispatch(setStatsMode('racing'))}
    />
  ) : null;

  const renderHeader = (props) => <StatsHeader onClose={close} {...props} />;
  const current = match[mtc];
  const redName = redTeamName ?? 'RED';
  const blueName = blueTeamName ?? 'BLUE';

  let content;
  if (isRacingMode) {
    content = (
      <RaceStats
        onClose={close}
        onSwitchToFootball={() => dispatch(setStatsMode('football'))}
        ErrorBoundary={StatsErrorBoundary}
        renderHeader={renderHeader}
        modeSwitch={modeSwitch}
        onPrevSession={prevMatch}
        onNextSession={nextMatch}
      />
    );
  } else if (!current) {
    content = (
      <>
        {renderHeader({ title: 'Match stats', actions: modeSwitch })}
        <div className="v4s-body">
          <div className="v4s-empty-view">
            <p>No match stats were recorded in this replay.</p>
            {isRaceDetected && (
              <button type="button" className="v4s-btn" onClick={() => dispatch(setStatsMode('racing'))}>Switch to Racing stats</button>
            )}
          </div>
        </div>
      </>
    );
  } else {
    const stadiumName = current.stadium ? current.stadium.name : 'Classic';
    const select = (
      <>
        <label className="v4s-sr" htmlFor="v4s-match-select">Match</label>
        <select id="v4s-match-select" className="v4s-select" value={mtc} onChange={(e) => dispatch(selectMatch(e.target.value))}>
          {match.map((m, index) => (
            <option value={index} key={index}>
              Match {index + 1} of {match.length} · {redTeamNames[index] ?? 'RED'} {m.scoreRed}:{m.scoreBlue} {blueTeamNames[index] ?? 'BLUE'}
            </option>
          ))}
        </select>
      </>
    );
    const actions = (
      <>
        {(match.length === 2 && userUploaded) && <button type="button" className="v4s-btn ghost" onClick={() => { trackFeature('connect_halves'); connectHalves(); }}>Connect 2 halves</button>}
        {(connectedHalves && userUploaded) && <button type="button" className="v4s-btn ghost" onClick={splitHalvesFn}>Split halves back</button>}
        <MatchCardButton match={current} redName={redName} blueName={blueName} />
        <DownloadMapButton stadium={current.stadium} />
        {modeSwitch}
      </>
    );
    content = (
      <>
        {renderHeader({
          title: 'Match stats',
          tag: current.spaceMode ? 'Space mode' : null,
          nav: match.length > 1 ? { label: 'match', index: mtc, total: match.length, onPrev: prevMatch, onNext: nextMatch, select } : null,
          actions
        })}
        <div className="v4s-body">
          <div className="v4s-columns">
            <main className="v4s-main">
              <section className="v4s-score" aria-label="Score">
                <TeamName team="red" name={redName} editable={userUploaded} mtc={mtc} onCommit={commitTeamNames} />
                <div className="v4s-score-mid">
                  <div className="v4s-score-num">
                    {current.scoreRed}<span className="v4s-score-sep">:</span>{current.scoreBlue}
                  </div>
                  <div className="v4s-muted v4s-score-meta">
                    <span title="Game time">{parseTime(current.gameTicks)}</span> · <span>{stadiumName}</span>
                  </div>
                </div>
                <TeamName team="blue" name={blueName} editable={userUploaded} mtc={mtc} onCommit={commitTeamNames} />
              </section>
              <GoalsList match={current} redName={redName} blueName={blueName} onWatch={watchGoalAt} />
              <TeamComparison match={current} redName={redName} blueName={blueName} />
              <PlayerStats onRetryRatings={onRetryRatings} />
            </main>
            <aside className="v4s-aside" aria-label="Field">
              <StatsErrorBoundary key={'thirds|' + mtc} fallback={() => <p className="v4s-muted">The thirds map could not be drawn.</p>}>
                <ThirdStats redName={redName} blueName={blueName} />
              </StatsErrorBoundary>
              <PlayerMap ErrorBoundary={StatsErrorBoundary} />
              <TeamMaps match={current} mtc={mtc} redName={redName} blueName={blueName} ErrorBoundary={StatsErrorBoundary} />
            </aside>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className={'v4s-root' + (closing ? ' closing' : '')}>
      <div className="v4s-backdrop" onClick={close} />
      <div
        id='game-stats'
        ref={dialogRef}
        className="v4s"
        role="dialog"
        aria-modal="true"
        aria-labelledby="v4s-title"
        tabIndex={-1}
      >
        {content}
        <footer className="v4s-footer">
          <label className="v4s-check">
            <input type="checkbox" checked={props.autoStats} onChange={(e) => props.onAutoStatsChange(e.target.checked)} />
            <span>Always open stats after loading a file</span>
          </label>
        </footer>
      </div>
      {ratingsInfoOpen && <RatingsInfo onClose={() => dispatch(setRatingsInfoOpen(false))} />}
    </div>
  );
}

// autoStats, onAutoStatsChange: opcja B-65, stan trzyma Home.js
function SafeGameStats(props) {
  const dispatch = useDispatch();
  return (
    <StatsErrorBoundary fallback={(error) => (
      <div className="v4s-root">
        <div className="v4s-backdrop" onClick={() => dispatch(setMainMode('home'))} />
        <div className="v4s v4s-fatal" role="alertdialog" aria-label="Game stats error">
          <p>Game stats could not be displayed: {String(error && error.message)}</p>
          <button type="button" className="v4s-btn" onClick={() => dispatch(setMainMode('home'))}>Close</button>
        </div>
      </div>
    )}>
      <GameStats {...props} />
    </StatsErrorBoundary>
  );
}

export default SafeGameStats;

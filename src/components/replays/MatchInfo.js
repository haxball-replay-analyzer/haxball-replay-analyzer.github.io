import { useSelector } from "react-redux";
import { ratingTier, matchCardPlayerRatings, formatRatingScore } from "../../ratings/client";
import RaceOutline from "./RaceOutline";

// Szablon boiska po rodzinie stadionu (decyzja 30; `matches.StadiumFamily` z migracji 004, B-52).
// Hala: futsal; hokej do czasu własnego szablonu też hala. Tor rysuje RaceInfo niżej (ReplayInfo wybiera go
// tylko po podsumowaniu wyścigu). Brak rodziny (archiwum, stara strona) i `race` bez podsumowania: trawa.
const TEMPLATE = { futsal_eu: 'futsal', futsal_latam: 'futsal', hockey: 'futsal' };
export function pitchTemplate(family) {
  return TEMPLATE[family] || 'grass';
}

// Nazwa trybu na karcie; `other` i brak rodziny bez nazwy.
const FAMILY_LABEL = {
  big: 'Big', power_big: 'Power Big', huge: 'Huge', classic: 'Classic', small: 'Small', rounded: 'Rounded',
  rs: 'Real Soccer', futsal_eu: 'Futsal (EU)', futsal_latam: 'Futsal (LatAm)', hockey: 'Hockey', space: 'SpaceBounce', race: 'Racing'
};
export function familyLabel(family) {
  return FAMILY_LABEL[family] || null;
}

// B-52: profil meczu na karcie, np. „3v3 Big”, „4v4 Futsal (EU)”. Klucz jak `deriveProfileKey` w hbra-ai
// (`3v3_big`, nierówne składy `3v4_big_uneven`): te same klucze mają profile ocen (PROFILE_LABELS).
// Skład drużyny = średnia liczba graczy na boisku: suma czasu gry (`SecondsPlayed`, B-59) / czas meczu,
// zaokrąglona (hbra-ai bierze najczęstszy skład z ticków; zmiana jednego gracza nie zmienia wyniku).
// Bez czasu gry (archiwum, stara strona) i przy połączonych połowach: sama rodzina, jak dawniej.
// Wyścig, `other` i brak rodziny: null.
export function teamSize(list, end) {
  if (end === null || !(end > 0) || list.length === 0) return null;
  let sum = 0;
  for (const p of list) {
    if (!Number.isFinite(p.played)) return null;
    sum += p.played;
  }
  const n = Math.round(sum / end);
  return n > 0 ? n : null;
}

export function matchProfile(family, red, blue) {
  const label = family === 'race' || family === 'other' ? null : familyLabel(family);
  if (label === null) return null;
  if (red === null || blue === null) return { key: null, label };
  const key = red === blue
    ? red + 'v' + blue + '_' + family
    : Math.min(red, blue) + 'v' + Math.max(red, blue) + '_' + family + '_uneven';
  return { key, label: red + 'v' + blue + ' ' + label };
}

// Profil meczu z listy serwera: `match` z `matches[i]`, `players` z `players[i]` (TeamId, Nick, czas gry).
export function listMatchProfile(match, players, { connectedHalves = false } = {}) {
  if (!match) return null;
  if (connectedHalves) return matchProfile(match.StadiumFamily, null, null);
  const team = (id) => {
    const seen = new Set();
    const out = [];
    for (const p of players || []) {
      if (p.TeamId !== id || seen.has(p.Nick)) continue;
      seen.add(p.Nick);
      out.push({ leave: p.LeaveSec, played: p.SecondsPlayed });
    }
    return out;
  };
  const red = team(match.RedTeamId);
  const blue = team(match.BlueTeamId);
  const end = matchEndSec([...red, ...blue]);
  const r = teamSize(red, end);
  const b = teamSize(blue, end);
  return r === null || b === null ? matchProfile(match.StadiumFamily, null, null) : matchProfile(match.StadiumFamily, r, b);
}

const OWN_GOAL = '(own goal)';

// Flaga gracza (`players.Country` z migracji 005): kod kraju z pokoju HaxBall, klasa `flagico f-<kod>`
// (src/styles/flags.scss). Bez kraju (archiwum, stara strona): kropka w kolorze drużyny.
function countryCode(value) {
  return typeof value === 'string' && /^[a-z]{2,3}$/.test(value) ? value : null;
}

// Nick z wyszukiwania pogrubiony (cały nick albo fragment, bez wielkości liter).
function searchedTest(searched) {
  return (nick) => {
    const low = nick.toLowerCase();
    return searched.some(p => (p.exact ? low === p.text.toLowerCase() : low.includes(p.text.toLowerCase())));
  };
}

function PlayerMark({ country, color }) {
  return country
    ? <span className={'flagico playerFlag f-' + country} role="img" aria-label={country.toUpperCase()} title={country.toUpperCase()}></span>
    : <span className={'playerDot playerDot--' + color} aria-hidden="true"></span>;
}

function NickButton({ nick, found, onNick }) {
  return <button className={'nickButton' + (found ? ' nickButton--found' : '')} onClick={() => onNick(nick)} title={'Replays with ' + nick}>{nick}</button>;
}

function GoalBadge({ goals }) {
  if (goals < 1) return null;
  return (
    <span className="goalBadge">
      <svg width="11" height="11" viewBox="0 0 12 12" role="img" aria-label={goals === 1 ? '1 goal' : goals + ' goals'}><circle cx="6" cy="6" r="4.5" fill="#fff" stroke="#000" strokeWidth="1.5"></circle></svg>
      {goals > 1 ? goals : ''}
    </span>
  );
}

// B-59, decyzja 54: zmiany w trakcie meczu. Wejście w pierwszych 15 s to skład wyjściowy, zejście w ostatnich
// 15 s to gra do końca (administrator często przenosi graczy po starcie). Gracz z czasem gry poniżej 30 s
// idzie na koniec drużyny. Gwiazdka najlepszej oceny tylko od połowy czasu meczu.
export const SUB_TOLERANCE_SEC = 15;
export const SHORT_PLAY_SEC = 30;

// Czas meczu w sekundach: najpóźniejsze zejście wśród graczy z czasem gry; null bez danych (archiwum).
export function matchEndSec(players) {
  const ends = players.filter(p => Number.isFinite(p.leave)).map(p => p.leave);
  return ends.length > 0 ? Math.max(...ends) : null;
}

// Rola w składzie: `sub` (wszedł), `out` (zszedł przed końcem), `short` (grał poniżej 30 s), `full`.
// Bez danych: `full`, czyli karta jak dawniej.
export function lineupInfo(p, end) {
  if (end === null || !Number.isFinite(p.enter)) return { cameOn: false, wentOff: false, short: false };
  return {
    cameOn: p.enter > SUB_TOLERANCE_SEC,
    wentOff: p.leave < end - SUB_TOLERANCE_SEC,
    short: p.played < SHORT_PLAY_SEC
  };
}

// Kolejność: skład wyjściowy (jak dziś), pod kreską zmiennicy po czasie wejścia, na końcu krótki czas gry.
export function orderLineup(list, end) {
  const rank = p => (p.info.short ? 2 : p.info.cameOn ? 1 : 0);
  return list
    .map((p, i) => ({ ...p, info: lineupInfo(p, end), i }))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? a.enter - b.enter : 0) || a.i - b.i);
}

// Minuta jak w składach meczowych: 0:00–0:59 to 1', 5:39 to 6'.
export function minuteMark(sec) {
  return Math.floor(sec / 60) + 1 + "'";
}

export function clockTime(sec) {
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

function SubMarks({ p }) {
  const marks = [];
  if (p.info.cameOn) {
    marks.push(<span key="on" className="subMark subMark--on" title={'Came on at ' + clockTime(p.enter)}>↑<span className="subMin">{minuteMark(p.enter)}</span></span>);
  }
  if (p.info.wentOff) {
    marks.push(<span key="off" className="subMark subMark--off" title={'Went off at ' + clockTime(p.leave)}>↓<span className="subMin">{minuteMark(p.leave)}</span></span>);
  }
  return marks;
}

function RatingPill({ rating, isBest, reserveSpace, played, end }) {
  if (!rating || !Number.isFinite(rating.RatingOverall)) {
    return reserveSpace ? <span className="cardRatingSpacer" aria-hidden="true" /> : null;
  }
  const score = formatRatingScore(rating.RatingOverall);
  const rolePrefix = rating.Role ? rating.Role + ' · ' : '';
  const playedNote = Number.isFinite(played) && end !== null ? ` · Played ${clockTime(played)} of ${clockTime(end)}` : '';
  return (
    <span
      className={'cardRatingBadge rating-badge--' + ratingTier(rating.RatingOverall) + (isBest ? ' rating-badge--best' : '')}
      title={`${rolePrefix}Match rating ${score} / 10${playedNote}`}
    >
      {isBest ? '★ ' : ''}{score}
    </span>
  );
}

// Boisko jednego meczu: drużyny po bokach, wynik w kole środkowym, gole przy nickach.
// Nick to przycisk: pokazuje powtórki z tym nickiem (B-46).
function MatchInfo({ match, replayIndex, onNick }) {

  const ri = replayIndex;
  const replay = useSelector(state => state.replays.replays.replays?.[ri])
  const allGoals = useSelector(state => state.replays.replays.goals[ri]) || []
  const allPlayers = useSelector(state => state.replays.replays.players[ri]) || []
  const teams = useSelector(state => state.replays.replays.teams[ri]) || []
  const allRatings = useSelector(state => state.replays.replays.ratings?.[ri]) || []
  const searched = useSelector(state => state.replays.filters.players)

  const goals = allGoals.filter(goal => goal.MatchId === match.MatchId)
  const teamName = (id, fallback) => teams.find(team => team.TeamId === id)?.TeamName || fallback;
  const isSearched = searchedTest(searched);

  function side(teamId) {
    const seen = new Set();
    const out = [];
    for (const player of allPlayers) {
      if (player.TeamId !== teamId || seen.has(player.Nick)) continue;
      seen.add(player.Nick);
      out.push({
        nick: player.Nick, country: countryCode(player.Country), goals: goals.filter(g => g.Nick === player.Nick && !g.Nick.endsWith(OWN_GOAL)).length,
        enter: player.EnterSec, leave: player.LeaveSec, played: player.SecondsPlayed
      });
    }
    return out;
  }

  const tpl = pitchTemplate(match.StadiumFamily);
  const redAll = side(match.RedTeamId);
  const blueAll = side(match.BlueTeamId);
  const end = matchEndSec([...redAll, ...blueAll]);
  const red = orderLineup(redAll, end);
  const blue = orderLineup(blueAll, end);
  // ★ tylko dla gracza z co najmniej połową czasu meczu (bez danych o czasie: każdy)
  const starEligible = p => end === null || !Number.isFinite(p.played) || p.played * 2 >= end;

  const matchRatings = !replay?.ConnectedHalves
    ? allRatings.filter(r => r.MatchId === match.MatchId)
    : [];
  const redRatings = matchCardPlayerRatings(red, 'red', matchRatings);
  const blueRatings = matchCardPlayerRatings(blue, 'blue', matchRatings);
  const hasAnyRating = redRatings.size > 0 || blueRatings.size > 0;
  const eligibleScores = [...red.map(p => [p, redRatings]), ...blue.map(p => [p, blueRatings])]
    .filter(([p]) => starEligible(p))
    .map(([p, map]) => Number(map.get(p.nick)?.RatingOverall))
    .filter(Number.isFinite);
  const bestRating = eligibleScores.length > 0 ? Math.max(...eligibleScores) : -Infinity;

  const roster = (list, color, ratingMap) => list.flatMap((p, idx) => {
    const r = ratingMap.get(p.nick) || null;
    const isBest = Boolean(r && starEligible(p) && Number.isFinite(bestRating) && Math.abs(r.RatingOverall - bestRating) < 1e-9);
    const prev = list[idx - 1];
    const divider = idx > 0 && (p.info.cameOn || p.info.short) && !(prev.info.cameOn || prev.info.short);
    const row = (
      <li key={p.nick}>
        <RatingPill rating={r} isBest={isBest} reserveSpace={hasAnyRating} played={p.played} end={end} />
        <PlayerMark country={p.country} color={color} />
        <NickButton nick={p.nick} found={isSearched(p.nick)} onNick={onNick} />
        <SubMarks p={p} />
        <GoalBadge goals={p.goals} />
      </li>
    );
    return divider ? [<li key={'sub-' + p.nick} className="subDivider" aria-hidden="true"></li>, row] : [row];
  });

  return (
    <div className={'pitch pitch--' + tpl} data-family={match.StadiumFamily || undefined}>
      <span className="pitchLine pitchBorder" aria-hidden="true"></span>
      <span className="pitchLine pitchMid" aria-hidden="true"></span>
      <span className="pitchLine pitchBox pitchBox--left" aria-hidden="true"></span>
      <span className="pitchLine pitchBox pitchBox--right" aria-hidden="true"></span>
      <div className="pitchTeam pitchTeam--red">
        <span className="teamTag teamTag--red">{teamName(match.RedTeamId, 'RED')}</span>
        <ul>{roster(red, 'red', redRatings)}</ul>
      </div>
      <div className="pitchScore" aria-label={'Score ' + match.RedScore + ' to ' + match.BlueScore}>
        <span className="scoreRed">{match.RedScore}</span><span className="scoreSep">:</span><span className="scoreBlue">{match.BlueScore}</span>
      </div>
      <div className="pitchTeam pitchTeam--blue">
        <span className="teamTag teamTag--blue">{teamName(match.BlueTeamId, 'BLUE')}</span>
        <ul>{roster(blue, 'blue', blueRatings)}</ul>
      </div>
    </div>
  )
}

// Czas okrążenia albo wyścigu: 40871 → „0:40.871”, 501640 → „8:21.640”; strata: „+1.208”, „+1:02.300”.
export function formatRaceTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.floor(ms / 60000);
  const sec = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  return min + ':' + sec;
}
export function formatGap(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  return '+' + (ms < 60000 ? (ms / 1000).toFixed(3) : formatRaceTime(ms));
}

// Czas przy miejscu na podium: P1 swój czas (wyścig: całkowity, kwalifikacje i solo: najlepsze okrążenie),
// dalej strata do P1 albo „+N laps” dla zdublowanych.
export function podiumTime(p, leader, isFirst) {
  if (isFirst) return formatRaceTime(p.timeMs);
  if (leader && p.laps < leader.laps) {
    const n = leader.laps - p.laps;
    return '+' + n + (n === 1 ? ' lap' : ' laps');
  }
  if (Number.isFinite(p.gapMs)) return formatGap(p.gapMs);
  return formatRaceTime(p.timeMs);
}

const SESSION_TAG = { race: 'Podium', quali: 'Qualifying', solo: 'Solo run' };
const PLACE_CLASS = ['racePos--1', 'racePos--2', 'racePos--3'];
// Tor wyścigu (decyzja 30, makieta 09): podium z czasami, liczba okrążeń lidera w kole, najszybsze okrążenie.
// `session`: jedna sesja z `replays.RaceSummary` (migracja 006 na serwerze). Bez podsumowania karta toru się
// nie pokazuje (ReplayInfo): sama rodzina `race` z serwera to każda mapa z mniej niż 2 bramkami (też gala, trening).
// `outline`: zarys toru z `RaceSummary.outline` (B-56), pod tekstem; brak = karta jak dawniej.
export function RaceInfo({ session, onNick, outline }) {
  const searched = useSelector(state => state.replays.filters.players)
  const isSearched = searchedTest(searched);

  const stripes = (
    <>
      <span className="pitchLine raceStripe raceStripe--top" aria-hidden="true"></span>
      <span className="pitchLine raceStripe raceStripe--bottom" aria-hidden="true"></span>
    </>
  );

  const leader = session.podium[0];
  return (
    <div className="pitch pitch--race" data-family="race">
      <RaceOutline outline={outline} />
      {stripes}
      <div className="pitchTeam">
        <span className="teamTag teamTag--race">{SESSION_TAG[session.type] || 'Podium'}</span>
        <ol className="racePodium">
          {session.podium.map((p, idx) => (
            <li key={p.nick + idx}>
              <span className={'racePos ' + (PLACE_CLASS[idx] || '')}>{idx + 1}</span>
              {p.country && <PlayerMark country={p.country} />}
              <NickButton nick={p.nick} found={isSearched(p.nick)} onNick={onNick} />
              <span className="raceTime">{podiumTime(p, leader, idx === 0)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="pitchScore pitchScore--race" aria-label={session.laps + (session.laps === 1 ? ' lap' : ' laps')}>
        <span className="raceLaps">{session.laps}</span>
        <span className="raceLapsLabel">{session.laps === 1 ? 'lap' : 'laps'}</span>
      </div>
      <div className="pitchTeam pitchTeam--blue raceSide">
        <span className="teamTag teamTag--fastest">Fastest lap</span>
        {session.fastest
          ? <>
            <span className="raceFastest">{formatRaceTime(session.fastest.ms)}</span>
            <NickButton nick={session.fastest.nick} found={isSearched(session.fastest.nick)} onNick={onNick} />
          </>
          : <span className="raceNote">No valid lap</span>}
        <span className="raceNote">{session.drivers} {session.drivers === 1 ? 'driver' : 'drivers'}</span>
      </div>
    </div>
  );
}

export default MatchInfo;

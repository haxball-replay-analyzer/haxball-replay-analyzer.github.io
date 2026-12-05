import { useSelector } from "react-redux";

// Szablon boiska po rodzinie stadionu (decyzja 30; `matches.StadiumFamily` z migracji 004, B-52).
// Hala: futsal; hokej do czasu własnego szablonu też hala. Tor (`race`) rysuje RaceInfo niżej
// (ReplayInfo wybiera go po rodzinie albo po podsumowaniu wyścigu). Brak rodziny (archiwum, stara strona): trawa.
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

// Boisko jednego meczu: drużyny po bokach, wynik w kole środkowym, gole przy nickach.
// Nick to przycisk: pokazuje powtórki z tym nickiem (B-46).
function MatchInfo({ match, replayIndex, onNick }) {

  const ri = replayIndex;
  const allGoals = useSelector(state => state.replays.replays.goals[ri]) || []
  const allPlayers = useSelector(state => state.replays.replays.players[ri]) || []
  const teams = useSelector(state => state.replays.replays.teams[ri]) || []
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
      out.push({ nick: player.Nick, country: countryCode(player.Country), goals: goals.filter(g => g.Nick === player.Nick && !g.Nick.endsWith(OWN_GOAL)).length });
    }
    return out;
  }

  const tpl = pitchTemplate(match.StadiumFamily);
  const red = side(match.RedTeamId);
  const blue = side(match.BlueTeamId);

  const roster = (list, color) => list.map(p => (
    <li key={p.nick}>
      <PlayerMark country={p.country} color={color} />
      <NickButton nick={p.nick} found={isSearched(p.nick)} onNick={onNick} />
      <GoalBadge goals={p.goals} />
    </li>
  ));

  return (
    <div className={'pitch pitch--' + tpl} data-family={match.StadiumFamily || undefined}>
      <span className="pitchLine pitchBorder" aria-hidden="true"></span>
      <span className="pitchLine pitchMid" aria-hidden="true"></span>
      <span className="pitchLine pitchBox pitchBox--left" aria-hidden="true"></span>
      <span className="pitchLine pitchBox pitchBox--right" aria-hidden="true"></span>
      <div className="pitchTeam pitchTeam--red">
        <span className="teamTag teamTag--red">{teamName(match.RedTeamId, 'RED')}</span>
        <ul>{roster(red, 'red')}</ul>
      </div>
      <div className="pitchScore" aria-label={'Score ' + match.RedScore + ' to ' + match.BlueScore}>
        <span className="scoreRed">{match.RedScore}</span><span className="scoreSep">:</span><span className="scoreBlue">{match.BlueScore}</span>
      </div>
      <div className="pitchTeam pitchTeam--blue">
        <span className="teamTag teamTag--blue">{teamName(match.BlueTeamId, 'BLUE')}</span>
        <ul>{roster(blue, 'blue')}</ul>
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
const MAX_FALLBACK_DRIVERS = 6;

// Tor wyścigu (decyzja 30, makieta 09): podium z czasami, liczba okrążeń lidera w kole, najszybsze okrążenie.
// `session`: jedna sesja z `replays.RaceSummary` (migracja 006 na serwerze). Bez niej (powtórka sprzed
// zapisu wyników albo ze starej strony): tor z listą kierowców z meczu i dopiskiem „No lap data”.
export function RaceInfo({ session, match, replayIndex, onNick }) {
  const allPlayers = useSelector(state => state.replays.replays.players[replayIndex]) || []
  const searched = useSelector(state => state.replays.filters.players)
  const isSearched = searchedTest(searched);

  const stripes = (
    <>
      <span className="pitchLine raceStripe raceStripe--top" aria-hidden="true"></span>
      <span className="pitchLine raceStripe raceStripe--bottom" aria-hidden="true"></span>
    </>
  );

  if (!session) {
    const seen = new Set();
    const drivers = [];
    for (const player of allPlayers) {
      if (match && player.TeamId !== match.RedTeamId && player.TeamId !== match.BlueTeamId) continue;
      if (seen.has(player.Nick)) continue;
      seen.add(player.Nick);
      drivers.push({ nick: player.Nick, country: countryCode(player.Country), color: player.TeamId === match?.RedTeamId ? 'red' : 'blue' });
    }
    const shown = drivers.slice(0, MAX_FALLBACK_DRIVERS);
    return (
      <div className="pitch pitch--race" data-family="race">
        {stripes}
        <div className="pitchTeam">
          <span className="teamTag teamTag--race">Drivers</span>
          <ul>
            {shown.map(d => (
              <li key={d.nick}>
                <PlayerMark country={d.country} color={d.color} />
                <NickButton nick={d.nick} found={isSearched(d.nick)} onNick={onNick} />
              </li>
            ))}
            {drivers.length > shown.length && <li className="raceMore">+{drivers.length - shown.length} more</li>}
          </ul>
        </div>
        <div className="pitchScore pitchScore--race" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 21V4"></path><path d="M5 4h13l-2.5 4L18 12H5"></path></svg>
        </div>
        <div className="pitchTeam pitchTeam--blue raceSide">
          <span className="teamTag teamTag--fastest">Fastest lap</span>
          <span className="raceNote">No lap data</span>
          <span className="raceNote">{drivers.length} {drivers.length === 1 ? 'driver' : 'drivers'}</span>
        </div>
      </div>
    );
  }

  const leader = session.podium[0];
  return (
    <div className="pitch pitch--race" data-family="race">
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

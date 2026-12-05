import { useSelector } from "react-redux";

// Szablon boiska po rodzinie stadionu (decyzja 30; `matches.StadiumFamily` z migracji 004, B-52).
// Hala: futsal; hokej do czasu własnego szablonu też hala. Tor (`race`) wymaga danych wyścigu,
// których baza nie ma, więc na razie trawa. Brak rodziny (archiwum, stara strona): trawa.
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

  // Nick z wyszukiwania pogrubiony (cały nick albo fragment, bez wielkości liter).
  function isSearched(nick) {
    const low = nick.toLowerCase();
    return searched.some(p => (p.exact ? low === p.text.toLowerCase() : low.includes(p.text.toLowerCase())));
  }

  const tpl = pitchTemplate(match.StadiumFamily);
  const red = side(match.RedTeamId);
  const blue = side(match.BlueTeamId);

  const roster = (list, color) => list.map(p => (
    <li key={p.nick}>
      {p.country
        ? <span className={'flagico playerFlag f-' + p.country} role="img" aria-label={p.country.toUpperCase()} title={p.country.toUpperCase()}></span>
        : <span className={'playerDot playerDot--' + color} aria-hidden="true"></span>}
      <button className={'nickButton' + (isSearched(p.nick) ? ' nickButton--found' : '')} onClick={() => onNick(p.nick)} title={'Replays with ' + p.nick}>{p.nick}</button>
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

export default MatchInfo;

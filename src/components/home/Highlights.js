import { useState } from "react";
import { podiumTime } from "../replays/MatchInfo";

// B-14 (makieta A2, decyzja 19): „Highlights” na całą szerokość, jedna powtórka po drugiej z listy publicznej.
// Pokazuje się tylko, gdy serwer działa (HomePage). Etap 1: karta z wynikiem i przycisk „Watch full replay”
// (link `?replayId=`); kilka sekund z odtwarzacza w karcie wymaga B-06 i ciekawych akcji z B-20 (później).
// Zmiana co ROTATE_MS, pauza pod kursorem i przy fokusie, bez animacji przy `prefers-reduced-motion`.

const ROTATE_MS = 6000;
const MAX_ITEMS = 6;

const TEAM_SHOWN = 4; // tyle nicków na drużynę w wierszu „Public replays”, reszta jako „+N”
const OWN_GOAL = '(own goal)';

function countryOf(value) {
  return typeof value === 'string' && /^[a-z]{2,3}$/.test(value) ? value : null;
}

// Skład drużyny pierwszego meczu: nick, kraj, gole (bez samobójów), w kolejności z serwera, bez powtórzeń.
function lineup(players, goals, teamId, matchId) {
  const seen = new Set();
  const out = [];
  for (const p of players) {
    if (p.TeamId !== teamId || seen.has(p.Nick)) continue;
    seen.add(p.Nick);
    out.push({
      nick: p.Nick,
      country: countryOf(p.Country),
      goals: goals.filter(g => g.MatchId === matchId && g.Nick === p.Nick && !String(g.Nick).endsWith(OWN_GOAL)).length
    });
  }
  return out;
}

// Lista z serwera (`top10 stats`: replays.replays[i], .matches[i], .players[i], .goals[i]) → karty „Highlights”
// i wiersze „Public replays” (składy z nickami, podium wyścigu). Bez czatu.
export function highlightsFromList(list) {
  const replays = (list && list.replays) || [];
  const out = [];
  for (let i = 0; i < replays.length && out.length < MAX_ITEMS; i++) {
    const r = replays[i];
    const matches = (list.matches && list.matches[i]) || [];
    const first = matches[0] || null;
    const race = r.RaceSummary != null;
    out.push({
      key: String(r.PublicId || r.ReplayId),
      id: r.PublicId || r.ReplayId,
      name: r.ReplayName || 'Replay',
      stadium: first && first.StadiumName ? first.StadiumName : null,
      red: !race && first ? first.RedScore : null,
      blue: !race && first ? first.BlueScore : null,
      race: race,
      moreMatches: Math.max(0, matches.length - 1),
      sentDate: r.SentDate || null,
      redTeam: !race && first ? lineup((list.players && list.players[i]) || [], (list.goals && list.goals[i]) || [], first.RedTeamId, first.MatchId) : [],
      blueTeam: !race && first ? lineup((list.players && list.players[i]) || [], (list.goals && list.goals[i]) || [], first.BlueTeamId, first.MatchId) : [],
      podium: race ? podiumOf(r.RaceSummary) : []
    });
  }
  return out;
}

function podiumOf(summary) {
  const session = summary && Array.isArray(summary.sessions) ? summary.sessions[0] : null;
  if (!session || !Array.isArray(session.podium)) return [];
  const leader = session.podium[0];
  return session.podium.slice(0, 3).map((p, idx) => ({ nick: p.nick, country: countryOf(p.country), time: podiumTime(p, leader, idx === 0) }));
}

export { TEAM_SHOWN };

function reducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function timeAgo(date) {
  const t = Date.parse(date);
  if (!isFinite(t)) return null;
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const h = Math.round(min / 60);
  if (h < 48) return h + ' h ago';
  const d = Math.round(h / 24);
  if (d < 30) return d + ' days ago';
  return new Date(t).toISOString().slice(0, 10);
}

function Pitch({ race }) {
  return (
    <svg className='v4-hl-pitch' viewBox='0 0 1104 440' preserveAspectRatio='xMidYMid slice' aria-hidden='true'>
      {race ? (
        <>
          <rect x='120' y='70' width='864' height='260' rx='130' className='v4-hl-line' />
          <rect x='250' y='150' width='604' height='100' rx='50' className='v4-hl-line' />
          <line x1='552' y1='70' x2='552' y2='150' className='v4-hl-finish' />
        </>
      ) : (
        <>
          <rect x='40' y='40' width='1024' height='290' className='v4-hl-line' />
          <line x1='552' y1='40' x2='552' y2='330' className='v4-hl-line' />
          <circle cx='552' cy='185' r='70' className='v4-hl-line' />
          <rect x='18' y='140' width='22' height='90' className='v4-hl-line' />
          <rect x='1064' y='140' width='22' height='90' className='v4-hl-line' />
          <circle cx='552' cy='185' r='10' className='v4-hl-ball' />
        </>
      )}
    </svg>
  );
}

// Przejścia jak w makiecie A2: slajd wyjeżdża w lewo, następny wjeżdża z prawej; paski u góry wypełniają się
// przez ROTATE_MS (koniec animacji paska = następny slajd), więc pauza pod kursorem zatrzymuje też pasek.
function Highlights({ items, onWatch }) {
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState(null);
  const [paused, setPaused] = useState(false);
  const count = items.length;
  const still = reducedMotion();

  function go(next) {
    if (next === index) return;
    setPrev(index);
    setIndex(next);
  }

  if (count === 0) return null;
  const at = Math.min(index, count - 1);

  function slide(i, cls) {
    const it = items[i];
    const ago = timeAgo(it.sentDate);
    return (
      <article key={cls === 'v4-hl-out' ? it.key + '-out' : it.key} className={'v4-hl-slide ' + cls} aria-label={cls === 'v4-hl-out' ? undefined : `Replay ${i + 1} of ${count}`}
        aria-hidden={cls === 'v4-hl-out' ? true : undefined}
        onAnimationEnd={cls === 'v4-hl-out' ? () => setPrev(null) : undefined}>
        <Pitch race={it.race} />
        <div className='v4-hl-caption'>
          <div className='v4-hl-text'>
            <h3>
              <span className='v4-hl-name'>{it.name}</span>
              {it.red != null && it.blue != null && (
                <span className='v4-score'>
                  <span className='v4-score-red'>{it.red}</span> : <span className='v4-score-blue'>{it.blue}</span>
                </span>
              )}
            </h3>
            <p className='v4-muted'>
              {[it.race ? 'Race' : it.stadium, it.moreMatches > 0 ? `+${it.moreMatches} more` : null, ago ? 'uploaded ' + ago : null]
                .filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type='button' className='v4-btn v4-btn-primary' tabIndex={cls === 'v4-hl-out' ? -1 : undefined} onClick={() => onWatch(it)}>
            Watch full replay →
          </button>
        </div>
      </article>
    );
  }

  return (
    <section className='v4-panel v4-highlights' aria-labelledby='v4-hl-title'>
      <div className='v4-panel-head'>
        <h2 id='v4-hl-title' className='v4-panel-title'>Highlights</h2>
        <p className='v4-muted'>Latest public replays, one after another. Hover to pause.</p>
      </div>
      <div className={paused ? 'v4-hl-player v4-hl-paused' : 'v4-hl-player'}
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
        {prev !== null && prev < count && !still && slide(prev, 'v4-hl-out')}
        {slide(at, prev !== null && !still ? 'v4-hl-in' : 'v4-hl-on')}
        <div className='v4-hl-progress' aria-hidden='true'>
          {items.map((it, i) => (
            <button type='button' key={it.key} tabIndex={-1} className='v4-hl-dot' onClick={() => go(i)}>
              <span key={i === at ? 'run-' + at : 'bar'}
                className={i < at ? 'v4-hl-fill v4-hl-done' : i === at && count > 1 && !still ? 'v4-hl-fill v4-hl-run' : i === at ? 'v4-hl-fill v4-hl-done' : 'v4-hl-fill'}
                style={{ animationDuration: ROTATE_MS + 'ms' }}
                onAnimationEnd={i === at ? () => go((at + 1) % count) : undefined} />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export default Highlights;

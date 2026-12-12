import { useEffect, useState } from "react";

// B-14 (makieta A2, decyzja 19): „Highlights” na całą szerokość, jedna powtórka po drugiej z listy publicznej.
// Pokazuje się tylko, gdy serwer działa (HomePage). Etap 1: karta z wynikiem i przycisk „Watch full replay”
// (link `?replayId=`); kilka sekund z odtwarzacza w karcie wymaga B-06 i ciekawych akcji z B-20 (później).
// Zmiana co ROTATE_MS, pauza pod kursorem i przy fokusie, bez animacji przy `prefers-reduced-motion`.

const ROTATE_MS = 6000;
const MAX_ITEMS = 6;

// Lista z serwera (`top10 stats`: replays.replays[i], replays.matches[i]) → karty. Bez nicków i czatu.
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
      sentDate: r.SentDate || null
    });
  }
  return out;
}

function reducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function timeAgo(date) {
  const t = Date.parse(date);
  if (!isFinite(t)) return null;
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const h = Math.round(min / 60);
  if (h < 48) return h + ' h ago';
  return Math.round(h / 24) + ' days ago';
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

function Highlights({ items, onWatch }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = items.length;

  useEffect(() => {
    if (count < 2 || paused || reducedMotion()) return undefined;
    const id = setInterval(() => setIndex(i => (i + 1) % count), ROTATE_MS);
    return () => clearInterval(id);
  }, [count, paused]);

  if (count === 0) return null;
  const current = items[Math.min(index, count - 1)];
  const ago = timeAgo(current.sentDate);

  return (
    <section className='v4-panel v4-highlights' aria-labelledby='v4-hl-title'>
      <div className='v4-panel-head'>
        <h2 id='v4-hl-title' className='v4-panel-title'>Highlights</h2>
        <p className='v4-muted'>Latest public replays, one after another. Hover to pause.</p>
      </div>
      <div className='v4-hl-player'
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
        <div className='v4-hl-progress' aria-hidden='true'>
          {items.map((it, i) => (
            <button type='button' key={it.key} tabIndex={-1}
              className={i === index ? 'v4-hl-dot v4-hl-dot-on' : 'v4-hl-dot'}
              onClick={() => setIndex(i)} />
          ))}
        </div>
        <article key={current.key} className='v4-hl-slide' aria-label={`Replay ${index + 1} of ${count}`}>
          <Pitch race={current.race} />
          <div className='v4-hl-caption'>
            <div className='v4-hl-text'>
              <h3>
                <span className='v4-hl-name'>{current.name}</span>
                {current.red != null && current.blue != null && (
                  <span className='v4-score'>
                    <span className='v4-score-red'>{current.red}</span> : <span className='v4-score-blue'>{current.blue}</span>
                  </span>
                )}
              </h3>
              <p className='v4-muted'>
                {[current.race ? 'Race' : current.stadium, current.moreMatches > 0 ? `+${current.moreMatches} more` : null, ago ? 'uploaded ' + ago : null]
                  .filter(Boolean).join(' · ')}
              </p>
            </div>
            <button type='button' className='v4-btn v4-btn-primary' onClick={() => onWatch(current)}>
              Watch full replay →
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}

export default Highlights;

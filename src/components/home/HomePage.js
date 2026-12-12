import { useEffect, useState } from "react";
import Changelog from "../changelog/Changelog";
import PrivacyNote from "./PrivacyNote";
import ApiTile from "./ApiTile";
import Highlights, { timeAgo } from "./Highlights";
import ServerStatus from "../replays/ServerStatus";
import AboutTips from "./AboutTips";

// B-44: segment strony wg trybu gracza (playerMode.js). Pokazuje się, gdy jest tryb główny albo wybór ręczny.
const SEGMENTS = {
  racing: {
    title: 'Track records',
    text: 'Best laps on every track from public race replays, one line per driver.',
    action: 'Open Racing'
  },
  futsal: {
    title: 'Futsal ratings',
    text: '3v3 Futsal EU and LatAm matches get player ratings once the replay is on the server.',
    action: 'How ratings work'
  },
  football: {
    title: 'Public matches',
    text: 'Watch the latest matches with full stats, or search by nick and map.',
    action: 'Latest replays'
  }
};

export function ModeSegment({ modes, override, onOverride, onAction }) {
  return (
    <section className='v4-panel v4-segment' aria-labelledby='v4-segment-title'>
      <div className='v4-panel-head'>
        <h2 id='v4-segment-title' className='v4-panel-title'>For you</h2>
        <label className='v4-muted'>
          Show:{' '}
          <select value={override || ''} onChange={ev => onOverride(ev.target.value || null)}>
            <option value=''>Auto (from your replays)</option>
            <option value='football'>Football</option>
            <option value='futsal'>Futsal</option>
            <option value='racing'>Racing</option>
          </select>
        </label>
      </div>
      <div className='v4-segment-cards'>
        {modes.map(mode => (
          <div key={mode} className='v4-segment-card'>
            <h3>{SEGMENTS[mode].title}</h3>
            <p className='v4-muted'>{SEGMENTS[mode].text}</p>
            <button type='button' className='v4-btn v4-btn-primary' onClick={() => onAction(mode)}>{SEGMENTS[mode].action}</button>
          </div>
        ))}
      </div>
    </section>
  );
}

// B-14: strona główna według propozycji A2 (decyzje 19 i 20). Kod HBRA, MIT.
// Układ: [wczytanie pliku + informacja o prywatności + pole na link] [kafelek API]; „Highlights” (tylko gdy
// serwer działa); [listy publiczne] [What's new + kontakt]; segment wg trybu gracza (B-44); „Did you know?”.
// Stan serwera: `serverOnline` z Home.js (z src/components/replays/ServerStatus.js, B-15; etykieta niżej
// stan z src/components/replays/ServerStatus.js).
//
//   onFileInput(ev)     zmiana <input type=file> (ten sam plik wybrany drugi raz też działa: Home czyści value)
//   offline             przeglądarka bez sieci (B-36, TD-033): informacja nad przyciskiem
//   uploads             plik pójdzie na serwer (PrivacyNote)
//   unlisted, onUnlistedChange   pole „Don't add this replay to the public list” (B-13)
//   serverOnline        serwer powtórek działa (listy, „Highlights”)
//   highlights, onWatchHighlight  karty „Highlights” i otwarcie powtórki (też wiersza tabeli „Public replays”)
//   mostViewed          najczęściej oglądane (null: jeszcze nie pobrane); onLoadMostViewed() pobiera
//   onShowReplays(type) 'latest' albo 'mostViewed'
//   onOpenLink(text)    wklejony link albo identyfikator; zwraca false, gdy tekst nie jest linkiem do powtórki
//   onOpenApi()         podstrona API (B-16)
//   segment             element z segmentem wg trybu gracza (B-44) albo null
function HomePage({
  onFileInput, offline, uploads, unlisted, onUnlistedChange, serverOnline, highlights, onWatchHighlight,
  onShowReplays, onOpenLink, onOpenApi, segment, mostViewed, onLoadMostViewed
}) {
  const [link, setLink] = useState('');
  const [listTab, setListTab] = useState('latest');
  const [fullChangelog, setFullChangelog] = useState(false);

  // „Most viewed” pobieramy przy pierwszym wyborze zakładki (ponowna próba, gdy wcześniej czekała lista „Latest”).
  useEffect(() => {
    if (serverOnline && listTab === 'mostViewed' && mostViewed == null) onLoadMostViewed();
  }, [serverOnline, listTab, mostViewed, highlights]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (listTab === 'latest' ? highlights : mostViewed) || null;
  const [linkError, setLinkError] = useState(false);

  function submitLink(ev) {
    ev.preventDefault();
    const ok = onOpenLink(link);
    setLinkError(!ok);
    if (ok) setLink('');
  }

  return (
    <div className='v4-home-main'>
      <div className='v4-row'>
        <section className='v4-panel v4-load' aria-labelledby='v4-load-title'>
          <h1 id='v4-load-title' className='v4-load-title'>Analyze a HaxBall replay</h1>
          {offline && (
            <p className='v4-offline' role='status'>
              You are offline. Replays from your disk still open if this page was opened online before; the player needs its game files saved from that visit.
            </p>
          )}
          <div className='file-btn v4-file-btn'>
            <label htmlFor='replayfile' className='v4-btn-main'>
              <svg aria-hidden='true' width='30' height='30' viewBox='0 0 44 44' fill='none' stroke='currentColor' strokeWidth='3.5' strokeLinecap='round' strokeLinejoin='round'>
                <path d='M22 28V8M14 16l8-8 8 8'></path>
                <path d='M8 28v6a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2v-6'></path>
              </svg>
              <span>Load replay</span>
            </label>
            <input id='replayfile' type='file' accept='.hbr2' data-hook='replayfile' onChange={onFileInput} />
          </div>
          <p className='v4-drop-hint'>…or drop a .hbr2 file anywhere on this page</p>
          <PrivacyNote uploads={uploads} unlisted={unlisted} onUnlistedChange={onUnlistedChange} />
          <form className='v4-link-form' onSubmit={submitLink}>
            <label htmlFor='v4-replay-link' className='v4-sr-only'>Replay link</label>
            <input id='v4-replay-link' type='text' inputMode='url' autoComplete='off' spellCheck='false'
              placeholder='…or paste a replay link' value={link}
              onChange={ev => { setLink(ev.target.value); setLinkError(false); }} />
            <button type='submit' className='v4-btn'>Open</button>
          </form>
          {linkError && <p className='v4-link-error' role='alert'>This is not a link to an HBRA or thehax.pl replay.</p>}
        </section>
        <ApiTile onOpen={onOpenApi} />
      </div>

      {serverOnline && highlights.length > 0 && <Highlights items={highlights} onWatch={onWatchHighlight} />}

      {segment}

      <div className='v4-row v4-row-top'>
        <section className='v4-panel v4-public' aria-labelledby='v4-public-title'>
          <div className='v4-public-head'>
            <h2 id='v4-public-title' className='v4-panel-title'>Public replays</h2>
            {serverOnline && (
              <div className='v4-tabs' role='tablist' aria-label='Sort public replays'>
                <button type='button' role='tab' aria-selected={listTab === 'latest'} onClick={() => setListTab('latest')}>Latest</button>
                <button type='button' role='tab' aria-selected={listTab === 'mostViewed'} onClick={() => setListTab('mostViewed')}>Most viewed</button>
              </div>
            )}
            {serverOnline && (
              <button type='button' className='v4-link-btn' onClick={() => onShowReplays(listTab)}>Browse all replays →</button>
            )}
          </div>
          {!serverOnline ? (
            <>
              <ServerStatus variant='badge' />
              <p className='v4-muted'>The replay server is offline for now. Loading your own files works as usual.</p>
            </>
          ) : rows === null ? (
            <p className='v4-muted'>Loading…</p>
          ) : rows.length === 0 ? (
            <p className='v4-muted'>No public replays this week yet.</p>
          ) : (
            <table className='v4-public-table'>
              <thead>
                <tr><th scope='col'>Replay</th><th scope='col'>Score</th><th scope='col' className='v4-num'>Uploaded</th></tr>
              </thead>
              <tbody>
                {rows.slice(0, 5).map(r => (
                  <tr key={r.key}>
                    <td>
                      <button type='button' className='v4-row-link' onClick={() => onWatchHighlight(r)}>{r.name}</button>
                      <div className='v4-muted v4-small'>
                        {[r.race ? 'Race' : r.stadium, r.moreMatches > 0 ? `${r.moreMatches + 1} matches` : null].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td>
                      {r.red != null && r.blue != null ? (
                        <span className='v4-score'><span className='v4-score-red'>{r.red}</span> : <span className='v4-score-blue'>{r.blue}</span></span>
                      ) : <span className='v4-muted'>–</span>}
                    </td>
                    <td className='v4-num v4-muted'>{timeAgo(r.sentDate) || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className='v4-panel v4-news' aria-labelledby='v4-news-title'>
          <h2 id='v4-news-title' className='v4-panel-title'>What's new</h2>
          <div className='v4-changelog'>
            {fullChangelog ? <Changelog /> : <Changelog versions={3} items={2} />}
          </div>
          <button type='button' className='v4-link-btn' aria-expanded={fullChangelog} onClick={() => setFullChangelog(v => !v)}>
            {fullChangelog ? 'Show less' : 'Full changelog →'}
          </button>
          <p className='v4-contact'>
            Contact: Discord falafel96, you can find me at <a href='https://haxracing.com/discord' target='_blank' rel='noreferrer'>haxracing.com/discord</a>, or turbofalafel@gmail.com.
            Found a bug? <a href='https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io/issues' target='_blank' rel='noreferrer'>Report it on GitHub</a>.
          </p>
        </section>
      </div>

      <AboutTips />

      <footer className='v4-footer'>HBRA is an unofficial fan project for HaxBall.</footer>
    </div>
  );
}

export default HomePage;

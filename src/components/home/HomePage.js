import { useEffect, useState } from "react";
import Changelog from "../changelog/Changelog";
import PrivacyNote from "./PrivacyNote";
import { onPlainClick } from "../../urlParams";
import ApiTile from "./ApiTile";
import Highlights, { timeAgo, TEAM_SHOWN } from "./Highlights";
import ServerStatus from "../replays/ServerStatus";
import { formatRaceTime, pitchTemplate } from "../replays/MatchInfo";
import AboutTips from "./AboutTips";

function Nick({ p, className }) {
  return (
    <span className={className ? 'v4-pr-nick ' + className : 'v4-pr-nick'}>
      {p.country && <span className={'flagico playerFlag f-' + p.country} role='img' aria-label={p.country.toUpperCase()}></span>}
      <span className='v4-pr-name'>{p.nick}</span>{p.goals > 0 && <span className='v4-pr-goals' aria-label={p.goals + (p.goals === 1 ? ' goal' : ' goals')}>{p.goals > 1 ? ' ⚽×' + p.goals : ' ⚽'}</span>}
    </span>
  );
}

// Skład ma stałą liczbę linii, więc wiersz ma stałą wysokość (bez skoku przy podmianie listy, B-64):
// komputer: najwyżej 2 linie po 2 nicki (do TEAM_SHOWN nicków, przy większym składzie o jeden mniej i „+N”);
// telefon (nick pod nickiem): najwyżej 3 linie (do 3 nicków, przy większym składzie 2 i „+N”).
// Oba warianty są w DOM, CSS pokazuje właściwy (`v4-pr-wide`, `v4-pr-narrow`).
const TEAM_SHOWN_NARROW = 3;

function Team({ team, side }) {
  // Strzelcy najpierw (żeby gol nie schował się w „+N”), poza tym kolejność składu.
  const ordered = [...team.filter(p => p.goals > 0), ...team.filter(p => !(p.goals > 0))];
  const n = ordered.length;
  const wide = n <= TEAM_SHOWN ? n : TEAM_SHOWN - 1;
  const narrow = n <= TEAM_SHOWN_NARROW ? n : TEAM_SHOWN_NARROW - 1;
  return (
    <span className={'v4-pr-team v4-pr-' + side}>
      {ordered.slice(0, wide).map((p, i) => <Nick key={p.nick + i} p={p} className={i >= narrow ? 'v4-pr-wide' : undefined} />)}
      {n > wide && <span className='v4-pr-dim v4-pr-wide'>+{n - wide}</span>}
      {n > narrow && <span className='v4-pr-dim v4-pr-narrow'>+{n - narrow}</span>}
    </span>
  );
}

// Miejsce na wiersze listy, zanim przyjdą dane: ta sama wysokość co prawdziwe wiersze, żeby strona nie skakała.
function RowsPlaceholder({ rows, label }) {
  return (
    <>
      <p className='v4-sr-only' role='status'>{label}</p>
      <div className='v4-wait-rows' aria-hidden='true'>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className='v4-wait-row'><span className='v4-wait-bar'></span><span className='v4-wait-bar v4-wait-bar--short'></span></div>
        ))}
      </div>
    </>
  );
}

// Wiersz „Public replays”: składy z nickami i wynik (mecz) albo podium z czasami (wyścig); klik otwiera powtórkę.
// Wygląd jak karta na stronie „Public replays” (ReplayInfo.js, MatchInfo.js): u góry boisko w szablonie rodziny
// stadionu (trawa, hala, tor z krawężnikami) z liniami i wynikiem w kole środkowym, pod nim ciemny pasek z opisem.
function PublicRow({ r, onOpen }) {
  const meta = [r.name, r.race ? 'Race' : r.stadium, r.moreMatches > 0 ? `${r.moreMatches + 1} matches` : null, r.source === 'thehax' ? 'thehax.pl' : null, timeAgo(r.sentDate)]
    .filter(Boolean).join(' · ');
  const tpl = r.race ? 'race' : pitchTemplate(r.family);
  return (
    <li>
      <button type='button' className={'v4-pr-row v4-pr-row--' + tpl} onClick={() => onOpen(r)}>
        <span className='v4-pr-field'>
          {r.race ? (
            <>
              <span className='v4-pr-line v4-pr-stripe v4-pr-stripe--top' aria-hidden='true'></span>
              <span className='v4-pr-line v4-pr-stripe v4-pr-stripe--bottom' aria-hidden='true'></span>
              <span className='v4-pr-podium'>
                {r.podium.length === 0 && <span className='v4-pr-dim'>Race</span>}
                {r.podium.map((p, i) => (
                  <span key={p.nick + i} className='v4-pr-place'>
                    <span className={'racePos racePos--' + (i + 1)}>{i + 1}</span><Nick p={p} /> <span className='v4-pr-dim'>{p.time}</span>
                  </span>
                ))}
              </span>
            </>
          ) : (
            <>
              <span className='v4-pr-line v4-pr-border' aria-hidden='true'></span>
              <span className='v4-pr-line v4-pr-mid' aria-hidden='true'></span>
              <span className='v4-pr-line v4-pr-box v4-pr-box--left' aria-hidden='true'></span>
              <span className='v4-pr-line v4-pr-box v4-pr-box--right' aria-hidden='true'></span>
              <span className='v4-pr-match'>
                <Team team={r.redTeam} side='red' />
                {r.red != null && r.blue != null
                  ? <span className='v4-pr-score'><span className='v4-pr-score-red'>{r.red}</span><span className='v4-pr-score-sep'>:</span><span className='v4-pr-score-blue'>{r.blue}</span></span>
                  : <span className='v4-pr-score v4-pr-score--vs'>vs</span>}
                <Team team={r.blueTeam} side='blue' />
              </span>
            </>
          )}
        </span>
        <span className='v4-pr-meta'>{meta}</span>
      </button>
    </li>
  );
}

// B-44: segment strony wg trybu gracza (playerMode.js). Zawsze widoczny (przełącznik trybu także dla nowych gości)
// i z realnymi danymi z serwera (tory wyścigowe, najnowsze powtórki futsalu / piłki).
const SEGMENTS = {
  racing: {
    title: 'Latest track records',
    action: 'Open Racing'
  },
  futsal: {
    title: 'Latest futsal matches',
    action: 'Browse futsal replays'
  },
  football: {
    title: 'Latest football matches',
    action: 'Browse football replays'
  }
};

const MODE_OPTIONS = [
  { key: null, label: 'Auto' },
  { key: 'football', label: 'Football' },
  { key: 'futsal', label: 'Futsal' },
  { key: 'racing', label: 'Racing' }
];

function FlagBadge({ country }) {
  if (!country) return null;
  return <span className={'flagico playerFlag f-' + country} role='img' aria-label={country.toUpperCase()} title={country.toUpperCase()}></span>;
}

export function ModeSegment({
  modes, override, historyCount = 0, serverState = 'off', tracks = [], tracksStatus = 'idle',
  modeReplays = {}, onOverride, onAction, onOpenReplay, onOpenTrack, onOpenRatings
}) {
  const progress = Math.min(historyCount, 10);
  const noServer = serverState === 'off' || serverState === 'offline';
  return (
    <section className='v4-panel v4-segment' aria-labelledby='v4-segment-title'>
      <div className='v4-panel-head'>
        <h2 id='v4-segment-title' className='v4-panel-title'>For you</h2>
        <div className='v4-tabs' role='group' aria-label='Tailor home page mode'>
          {MODE_OPTIONS.map(opt => (
            <button
              key={opt.label}
              type='button'
              aria-pressed={override === opt.key}
              onClick={() => onOverride(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      {modes.length === 0 ? (
        <p className='v4-muted'>
          Open 10 replays to tailor this section automatically ({progress}/10), or pick your mode above.
        </p>
      ) : (
        <div className='v4-segment-cards'>
          {modes.map(mode => {
            let body;
            // Pobrane dane zostają także po zerwaniu połączenia (bez skoku przy ponownym łączeniu).
            const loaded = mode === 'racing' ? tracks.length > 0 : modeReplays[mode] != null;
            if (!loaded && noServer) {
              body = <p className='v4-muted'>Connect to the replay server to see live matches and records for this mode.</p>;
            } else if (mode === 'racing') {
              if (tracks.length === 0 && (tracksStatus === 'loading' || tracksStatus === 'idle')) {
                body = <RowsPlaceholder rows={4} label='Loading track records…' />;
              } else if (tracks.length === 0) {
                body = <p className='v4-muted'>No track records yet.</p>;
              } else {
                body = (
                  <ul className='v4-seg-list'>
                    {tracks.slice(0, 4).map(t => (
                      <li key={t.trackHash}>
                        <button type='button' className='v4-seg-track' onClick={() => onOpenTrack(t.trackHash)}>
                          <span className='v4-seg-track-name'>
                            <FlagBadge country={t.country} />
                            <span>{t.name}</span>
                          </span>
                          <span className='v4-seg-track-rec'>
                            {t.bestLap ? (
                              <>
                                <strong>{formatRaceTime(t.bestLap.ms)}</strong>
                                <span className='v4-muted v4-seg-holder'>
                                  <FlagBadge country={t.bestLap.country} />
                                  {t.bestLap.nick}
                                </span>
                              </>
                            ) : <span className='v4-muted'>{t.races} races</span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                );
              }
            } else {
              const items = modeReplays[mode] ?? null;
              if (items === null) {
                body = <RowsPlaceholder rows={4} label={`Loading ${mode} replays…`} />;
              } else if (items.length === 0) {
                body = <p className='v4-muted'>No public {mode} replays this week yet.</p>;
              } else {
                body = (
                  <ul className='v4-pr-list v4-seg-replays'>
                    {items.slice(0, 4).map(r => <PublicRow key={r.key} r={r} onOpen={onOpenReplay} />)}
                  </ul>
                );
              }
            }
            return (
              <div key={mode} className='v4-segment-card'>
                <h3>{SEGMENTS[mode].title}</h3>
                <div className={serverState === 'off' ? undefined : 'v4-seg-body v4-seg-body--' + (mode === 'racing' ? 'tracks' : 'replays')}>{body}</div>
                <div className='v4-seg-actions'>
                  <button type='button' className='v4-btn v4-btn-primary' onClick={() => onAction(mode)}>{SEGMENTS[mode].action}</button>
                  {mode === 'futsal' && typeof onOpenRatings === 'function' && (
                    <button type='button' className='v4-link-btn' onClick={onOpenRatings}>How ratings work</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// B-14: strona główna według propozycji A2 (decyzje 19 i 20). Kod HBRA, MIT.
// Układ: [wczytanie pliku + informacja o prywatności + pole na link] [kafelek API]; „Highlights” (gdy strona
// ma adres serwera; miejsce jest od pierwszej klatki, też przed odpowiedzią serwera); [listy publiczne] [What's new + kontakt]; segment wg trybu gracza (B-44); „Did you know?”.
// Bez skoków: wszystko, co czeka na serwer, ma od razu miejsce o docelowej wysokości (`RowsPlaceholder`,
// `Highlights` z `items={null}`); dane podmieniają zawartość, nie układ.
// Stan serwera: `serverState` z Home.js (status z src/components/replays/ServerStatus.js, B-15).
//
//   onFileInput(ev)     zmiana <input type=file> (ten sam plik wybrany drugi raz też działa: Home czyści value)
//   offline             przeglądarka bez sieci (B-36, TD-033): informacja nad przyciskiem
//   uploads             plik pójdzie na serwer (PrivacyNote)
//   unlisted, onUnlistedChange   pole „Don't add this replay to the public list” (B-13)
//   serverState         'off' | 'connecting' | 'online' | 'offline'
//   highlights, highlightClips, onWatchHighlight  karty „Highlights” (klipy D1/R1 lub fallback z listy)
//   onOpenReplay  wiersz „Public replays”
//                       (null: jeszcze nie pobrane, pusta lista: nie ma)
//   mostViewed          najczęściej oglądane (null: jeszcze nie pobrane); onLoadMostViewed() pobiera
//   onShowReplays(type) 'latest' albo 'mostViewed'
//   onOpenLink(text)    wklejony link albo identyfikator; zwraca false, gdy tekst nie jest linkiem do powtórki
//   onOpenApi()         podstrona API (B-16)
//   onOpenChangelog()   podstrona z pełnym changelogiem (#changelog)
//   segment             element z segmentem wg trybu gracza (B-44) albo null
function HomePage({
  onFileInput, offline, uploads, unlisted, onUnlistedChange, serverState, highlights, highlightClips = null, onWatchHighlight, onOpenReplay,
  onShowReplays, onOpenLink, onOpenApi, onOpenDiscord, onOpenChangelog, segment, mostViewed, onLoadMostViewed
}) {
  const [link, setLink] = useState('');
  const [listTab, setListTab] = useState('latest');
  const serverOnline = serverState === 'online';
  const noServer = serverState === 'off' || serverState === 'offline';
  // Klipy z serwera; lista publiczna dopiero, gdy wiadomo, że klipów nie ma (bez podmiany kart w trakcie).
  const highlightItems = highlightClips !== null && highlightClips.length === 0 ? highlights : highlightClips;
  const showLists = !noServer || highlights !== null;

  // „Most viewed” pobieramy przy pierwszym wyborze zakładki (ponowna próba, gdy wcześniej czekała lista „Latest”).
  useEffect(() => {
    if (serverOnline && listTab === 'mostViewed' && mostViewed == null) onLoadMostViewed();
  }, [serverOnline, listTab, mostViewed, highlights]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (listTab === 'latest' ? highlights : mostViewed) ?? null;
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
        <ApiTile onOpen={onOpenApi} onOpenDiscord={onOpenDiscord} />
      </div>

      {serverState !== 'off' && (
        <Highlights items={highlightItems} offline={serverState === 'offline'} onWatch={onWatchHighlight} />
      )}

      {segment}

      <div className='v4-row'>
        <section className='v4-panel v4-public' aria-labelledby='v4-public-title'>
          <div className='v4-public-head'>
            <h2 id='v4-public-title' className='v4-panel-title'>Public replays</h2>
            {showLists && (
              <div className='v4-tabs' role='tablist' aria-label='Sort public replays'>
                <button type='button' role='tab' aria-selected={listTab === 'latest'} onClick={() => setListTab('latest')}>Latest</button>
                <button type='button' role='tab' aria-selected={listTab === 'mostViewed'} onClick={() => setListTab('mostViewed')}>Most viewed</button>
              </div>
            )}
            {showLists && (
              <button type='button' className='v4-link-btn' onClick={() => onShowReplays(listTab)}>Browse all replays</button>
            )}
          </div>
          {rows === null && noServer ? (
            <>
              <ServerStatus variant='badge' />
              <p className='v4-muted'>The replay server is offline for now. Loading your own files works as usual.</p>
            </>
          ) : rows === null ? (
            <RowsPlaceholder rows={6} label='Loading public replays…' />
          ) : rows.length === 0 ? (
            <p className='v4-muted'>No public replays this week yet.</p>
          ) : (
            <ul className='v4-pr-list'>
              {rows.slice(0, 6).map(r => <PublicRow key={r.key} r={r} onOpen={onOpenReplay} />)}
            </ul>
          )}
        </section>
        <section className='v4-panel v4-news' aria-labelledby='v4-news-title'>
          <h2 id='v4-news-title' className='v4-panel-title'>What's new</h2>
          <div className='v4-changelog'>
            <Changelog versions={3} items={2} fullLatest />
          </div>
          <a href='#changelog' className='v4-link-btn' onClick={onPlainClick(onOpenChangelog)}>Full changelog</a>
          <p className='v4-contact'>
            Contact: Discord falafel96, you can find me at <a href='https://haxracing.com/discord' target='_blank' rel='noreferrer'>haxracing.com/discord</a>, or turbofalafel@gmail.com.
            Found a bug or have an idea? <a href='https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io/issues' target='_blank' rel='noreferrer'>Tell me on GitHub</a>.
          </p>
        </section>
      </div>

      <AboutTips />
    </div>
  );
}

export default HomePage;

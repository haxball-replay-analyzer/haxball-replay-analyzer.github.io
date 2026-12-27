import { useState } from "react";
import { useSelector, useDispatch } from "react-redux";
import MatchInfo, { listMatchProfile, RaceInfo } from "./MatchInfo";
import { PROFILE_LABELS } from "../../ratings/client";
import { checkParamsExp, search4Replays } from "../Home";
import { setAddress } from "../../urlParams";
import { setMainMode } from "../../slices/mainModeSlice";
import { showOnly, listMessage, initialFilters } from "../../slices/replaysSlice";

function pad(n) {
  return (n < 10 ? '0' : '') + n;
}

function formatDate(date) {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

// „12 min ago”, „3 h ago”, „2 days ago”; starsze niż 30 dni: data.
function timeAgo(date, now = Date.now()) {
  const min = Math.floor((now - date.getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const h = Math.floor(min / 60);
  if (h < 24) return h + ' h ago';
  const d = Math.floor(h / 24);
  if (d < 30) return d + (d === 1 ? ' day ago' : ' days ago');
  return formatDate(date).slice(0, 10);
}

// Karta powtórki (B-15, propozycja 09 „Boisko”): boisko z meczem, pod nim nazwa, mapa, czas, wyświetlenia.
function ReplayInfo(props) {

  const dispatch = useDispatch();
  const i = props.i;
  const replay = useSelector(state => state.replays.replays.replays[i])
  const matches = useSelector(state => state.replays.replays.matches[i]) || []
  const players = useSelector(state => state.replays.replays.players[i])
  const filters = useSelector(state => state.replays.filters)
  const replaysType = useSelector(state => state.replays.type)
  const [current, setCurrent] = useState(0)

  const thehaxId = replay.Source === 'thehax' && typeof replay.ExternalId === 'string' && replay.ExternalId !== ''
    ? replay.ExternalId.toLowerCase()
    : null;

  function watchReplay() {
    // TD-055: link z `PublicId` (UUID); powtórka thehax otwiera się bezpośrednio przez `?thehax=<UUID>`.
    const addURL = thehaxId ? ("?thehax=" + thehaxId) : ("?replayId=" + (replay.PublicId || replay.ReplayId));
    setAddress(addURL, { push: true });
    dispatch(setMainMode('home'));
    checkParamsExp('list');
  }

  // B-46: klik w nick albo w mapę pokazuje tylko powtórki z tym nickiem / na tej mapie.
  function showOnlyThis(over) {
    dispatch(showOnly(over));
    search4Replays(listMessage({ ...initialFilters, period: filters.period, ...over }, replaysType))
  }
  const onNick = (nick) => showOnlyThis({ players: [{ text: nick, exact: true }] });
  const onMap = (stadium) => showOnlyThis({ stadium });

  // Wyścig (B-15, decyzja 30): karta toru tylko z podsumowaniem wyścigu od strony (`RaceSummary`, migracja 006),
  // jak tryb Racing w Game Stats (wykrywanie w kliencie). Rodzina `race` z serwera to każda mapa z mniej niż
  // 2 bramkami (np. gala z nagrodami), więc sama nie wystarcza; taki mecz idzie na zwykłe boisko bez nazwy trybu.
  // Przełącznik chodzi przy wyścigu po sesjach, nie po meczach.
  const sessions = Array.isArray(replay.RaceSummary?.sessions) ? replay.RaceSummary.sessions : [];
  const isRace = sessions.length > 0;
  const n = isRace ? sessions.length : matches.length;
  const cur = Math.min(current, Math.max(n - 1, 0));
  const match = isRace ? matches.find(m => m.StadiumFamily === 'race') || matches[0] : matches[cur];
  // B-52: profil meczu („3v3 Big”); profil z ocenami graczy dostaje podpowiedź.
  const profile = !isRace && match ? listMatchProfile(match, players, { connectedHalves: Boolean(replay.ConnectedHalves) }) : null;
  const mode = isRace ? 'Racing' : profile ? profile.label : null;
  const modeTitle = profile && profile.key && PROFILE_LABELS[profile.key] ? 'Match profile (supports player ratings)' : 'Match profile';
  const unit = isRace ? 'session' : 'match';
  const sent = replay.SentDate ? new Date(replay.SentDate) : null;
  const views = replay.ViewsCount + (replay.ViewsCount === 1 ? ' view' : ' views');

  let pitch;
  if (isRace) pitch = <RaceInfo session={sessions[cur]} onNick={onNick} outline={replay.RaceSummary.outline} />;
  else if (match) pitch = <MatchInfo match={match} replayIndex={i} onNick={onNick} />;
  else pitch = <div className="pitch pitch--grass pitch--empty"><span>No match data</span></div>;

  return (
    <article className="replayCard">
      {pitch}
      <div className="replayCardFoot">
        <div className="replayCardText">
          <span className="replayCardName">{replay.ReplayName}</span>
          <span className="replayCardMeta">
            {match && match.StadiumName && (
              <button className="mapLink" onClick={() => onMap(match.StadiumName)} title="Other replays on this map" aria-label={'Other replays on this map: ' + match.StadiumName}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"></path><circle cx="12" cy="9.5" r="2.5"></circle></svg>
                {match.StadiumName}
              </button>
            )}
            {mode && <span className="modeLabel" title={isRace ? undefined : modeTitle}>{mode}</span>}
            {thehaxId && (
              <span className="sourceBadgeWrap">
                <a className="sourceBadge" href={'https://replay.thehax.pl/' + thehaxId} target="_blank" rel="noopener noreferrer" title="Replay hosted on replay.thehax.pl">thehax.pl</a>
              </span>
            )}
            {sent && <span title={formatDate(sent)}>{timeAgo(sent)}</span>}
            <span>{views}</span>
          </span>
        </div>
        {n > 1 && (
          <div className="matchPager">
            <button className="ghostButton iconButton" onClick={() => setCurrent((cur - 1 + n) % n)} aria-label={'Previous ' + unit}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>
            </button>
            <span aria-live="polite">{isRace ? 'Session' : 'Match'} {cur + 1} of {n}</span>
            <button className="ghostButton iconButton" onClick={() => setCurrent((cur + 1) % n)} aria-label={'Next ' + unit}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>
            </button>
          </div>
        )}
        <button onClick={watchReplay} className="primaryButton watchReplayButton">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>
          Watch
        </button>
      </div>
    </article>
  );
}

export default ReplayInfo;

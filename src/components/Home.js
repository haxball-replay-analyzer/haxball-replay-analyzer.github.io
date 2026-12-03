import Changelog from "./changelog/Changelog";
import $ from 'jquery'
import { handleFile, replayFromSite, configureReplayer } from "../game2.js";
import LoadingScreen from "./LoadingScreen";
import { useSelector, useDispatch } from "react-redux";
import { setMainMode, setUserUploaded } from "../slices/mainModeSlice";
import { setDivStyle, setStats, setRaceStats, setPlayerList, setPlayerPos, clearStats, setConnectHalves, setRedTeamName, setBlueTeamName, setConnectedHalves } from "../slices/gameStatsSlice";
import GameStats from "./game stats/GameStats";
import useWebSocket, { ReadyState } from 'react-use-websocket';
import { useEffect, useRef, useState } from "react";
import ReplaysList from "./replays/ReplaysList";
import { setReplays, setReplaysLoaded, setReplaysType, setLoadingMore, addMoreReplays } from "../slices/replaysSlice";
import { openModal } from "./Modal";
import Downloading from "./Downloading";

export let sendMessageExp = function () { }; // podmieniana w Home() przy każdym renderze
export let search4Replays = function () { }; // podmieniana w Home() przy każdym renderze
export let checkParamsExp = function () { }; // podmieniana w Home() przy każdym renderze
export let changeTeamNames = function () { }; // podmieniana w Home() przy każdym renderze
export let loadMoreReplays = function () { }; // podmieniana w Home() przy każdym renderze

var queryMessage = {};
var replayData = [];
var waitingForStats = true;
var waitingForSocket = true;
var replayIdToSend;
var listedForUpload = true; // stan pola „Don't add this replay to the public list” przy wczytaniu pliku (B-13)
var replaySource = null; // 'file', 'server' albo 'thehax': skąd jest wczytywana powtórka

// Pomiar w Google Analytics (B-43): czy po wczytaniu powtórki gość od razu otwiera „Game Stats”.
// Tylko źródło, czas i to, czy puścił odtwarzanie; bez nicków i nazw plików.
var playerOpenedAt = null; // Date.now() otwarcia odtwarzacza z bieżącą powtórką
var statsOpenedSinceLoad = false; // liczymy tylko pierwsze otwarcie statystyk na powtórkę

function trackEvent(name, params) {
  if (typeof window.gtag === 'function') window.gtag('event', name, params);
}

// Adres serwera powtórek (TD-012, TD-021). VITE_HBRA_SOCKET_URL: adres ws:// albo wss://, albo `off` (bez serwera).
// Domyślnie `off` także w buildzie (serwer jest wyłączony, decyzja 2); dawny adres produkcyjny:
// wss://haxball-replay-analyzer.com:443/
function configuredSocketUrl() {
  const fromEnv = (import.meta.env.VITE_HBRA_SOCKET_URL || '').trim();
  const url = fromEnv !== '' ? fromEnv : 'off';
  return url === 'off' ? null : url;
}

const SOCKET_URL = configuredSocketUrl();
const RECONNECT_ATTEMPTS = 5;

// Parametr powtórki w adresie strony (TD-013, TD-055): `?replayId=<UUID>` to powtórka z serwera HBRA
// (`PublicId`), `?replayId=<liczba>` to powtórka z archiwum 2023 (serwer przyjmuje liczbę tylko do
// id 33 746), `?thehax=<UUID>` to plik z replay.thehax.pl. Do serwera HBRA idzie tylko poprawny UUID albo liczba.
const THEHAX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Dowolna wersja UUID: UUID archiwum z migracji serwera nie są v4 (TD-060).
const SERVER_PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVER_REPLAY_ID = /^[1-9][0-9]{0,14}$/;

// Komunikaty dla `uploadRejected` (serwer odrzucił plik; statystyki się nie wysyłają).
const UPLOAD_REJECTED_MESSAGES = {
  notHbr2: 'This file is not a HaxBall replay (.hbr2). It was not uploaded to the server.',
  tooLarge: 'This replay is too large (max 3 MB). It was not uploaded to the server.',
  readOnly: 'The replay server is read-only right now. This replay was not uploaded.',
  rateLimit: 'Upload limit reached. This replay was not uploaded. Try again in an hour.'
};

// Link do powtórki z serwera: `publicId` (UUID); liczba tylko, gdy serwer nie podał UUID.
function replayLink(publicId, id) {
  return '?replayId=' + (publicId || id);
}

function readReplayParam() {
  const params = new URLSearchParams(window.location.search);
  if (params.has('replayId')) {
    const id = params.get('replayId').trim();
    if (SERVER_PUBLIC_ID.test(id)) return { kind: 'server', id: id.toLowerCase() };
    return SERVER_REPLAY_ID.test(id) ? { kind: 'server', id: Number(id) } : { kind: 'invalid' };
  }
  if (params.has('thehax')) {
    const uuid = params.get('thehax').trim();
    return THEHAX_UUID.test(uuid) ? { kind: 'thehax', uuid: uuid } : { kind: 'invalid' };
  }
  return null;
}

function isHbr2(buffer) {
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return String.fromCharCode(...head) === 'HBR2';
}

function Home() {

  // Ponowne łączenie tylko po zerwaniu połączenia, które już działało: gdy serwer jest wyłączony,
  // strona nie ponawia prób przy każdym wejściu.
  const wasOpenRef = useRef(false);
  // Powtórka z `?replayId=` czekająca na otwarcie połączenia.
  const pendingServerReplayRef = useRef(null);
  // Id ostatnio żądanej powtórki z serwera HBRA (do odczytu daty z listy w Reduxie).
  const activeServerReplayIdRef = useRef(null);
  const STATIC_OPTIONS = {
    onOpen: () => {
      // console.log('Connected with WebSocket')
      wasOpenRef.current = true;
      getWebSocket().onmessage = ev => receiveMessage(ev);
      if (pendingServerReplayRef.current !== null) {
        const id = pendingServerReplayRef.current;
        pendingServerReplayRef.current = null;
        requestServerReplay(id);
      }
    },
    onClose: (e) => {
      console.log('Connection closed', e.reason);
    },
    shouldReconnect: () => wasOpenRef.current,
    reconnectAttempts: RECONNECT_ATTEMPTS,
    reconnectInterval: (attempt) => Math.min(1000 * 2 ** attempt, 16000)
  }
  const { sendMessage, readyState, getWebSocket } = useWebSocket(SOCKET_URL, STATIC_OPTIONS);
  const connectionStatus = {
    [ReadyState.CONNECTING]: 'Connecting',
    [ReadyState.OPEN]: 'Open',
    [ReadyState.CLOSING]: 'Closing',
    [ReadyState.CLOSED]: 'Closed',
    [ReadyState.UNINSTANTIATED]: 'Uninstantiated',
  }[readyState];

  const dispatch = useDispatch();
  const mainMode = useSelector((state) => state.mainMode.value);
  const version = useSelector((state) => state.mainMode.version);
  const userDidUpload = useSelector(state => state.mainMode.userUploaded);
  const [replayId, setReplayId] = useState(null);
  const [replayName, setReplayName] = useState(null);
  const [replayLastModified, setLastModified] = useState(null);
  const [analysisProgress, setAnalysisProgress] = useState(null); // 0..1, analiza w Web Workerze
  const [unlisted, setUnlisted] = useState(false); // pole „Don't add this replay to the public list” (B-13)
  const filterPlayer = useSelector(state => state.replays.filters.player)
  const filterTeam = useSelector(state => state.replays.filters.team)
  const filterReplay = useSelector(state => state.replays.filters.replay)
  const filterGoal = useSelector(state => state.replays.filters.goal)
  const filterStadium = useSelector(state => state.replays.filters.stadium)
  const filterSpaceMode = useSelector(state => state.replays.filters.spaceMode)
  const filterRealSoccer = useSelector(state => state.replays.filters.realSoccer)
  const searchText = useSelector(state => state.replays.filters.searchText)
  const periodState = useSelector(state => state.replays.filters.period)
  const replaysType = useSelector(state => state.replays.type);
  const replays = useSelector(state => state.replays.replays);
  const replaysQty = replays.replays?.length;
  const startDate = useSelector(state => state.replays.filters.startDate)
  const endDate = useSelector(state => state.replays.filters.endDate)

  function receiveMessage(m) {
    const x = JSON.parse(m.data);
    // console.log(x);
    if (x.header === 'insertedReplayId') {
      // Link tylko z `publicId` (TD-055); `id` (wewnętrzny numer) zostaje w setStats i zmianach autora.
      window.history.pushState(null, null, replayLink(x.publicId, x.id));
      setReplayId(x.id);
      waitingForSocket = false;
      replayIdToSend = x.id;
      if (!waitingForStats) {
        sendMessage(JSON.stringify(queryMessage));
      }
    } else if (x.header === 'replayPart') {
      replayData = replayData.concat(x.rec.data);
    } else if (x.header === 'replaySent') {
      replaySource = 'server';
      if (x?.connectHalves) dispatch(setConnectHalves(true))
      else dispatch(setConnectHalves(false))

      for (let i = 0; i < x.teamNames.length; i++) {
        const j = Math.floor(i / 2);
        if (i % 2 === 0) {
          dispatch(setRedTeamName({ mtc: j, name: x.teamNames[i].TeamName }))
        } else dispatch(setBlueTeamName({ mtc: j, name: x.teamNames[i].TeamName }))
      }

      const y = replayData;
      const buffer = new ArrayBuffer(y.length);
      const uint8View = new Uint8Array(buffer);
      for (let i = 0; i < y.length; i++) {
        uint8View[i] = y[i]; // zapisywanie danych z tablicy do bufora ArrayBuffer
      }
      const newBuffer = uint8View.buffer; // konwersja widoku Uint8Array na ArrayBuffer
      const requested = activeServerReplayIdRef.current;
      const listEntry = replays.replays?.find(r => (typeof requested === 'string' ? r.PublicId === requested : r.ReplayId === requested));
      const serverMeta = {
        name: x.replayName || listEntry?.ReplayName || null,
        serverLastModified: x.lastModified || null,
        serverSentDate: x.sentDate || listEntry?.SentDate || null
      };
      dispatch(setUserUploaded(false));
      replayData = [];

      $(function () {

        $('#downloading-screen').animate({
          left: '-150%',
        }, { duration: 700, easing: 'swing', queue: false, complete: function () { $("#downloading-screen").css('left', '100%') } });

        $('#loading-screen').animate({
          left: '35vw',
        }, { duration: 700, easing: 'swing', queue: false, complete: function () { replayFromSite(newBuffer, serverMeta); } });

      })
    } else if (x.header === 'alreadyUploaded') {
      window.history.pushState(null, null, replayLink(x.publicId, x.replayId));
      // Serwer usunął świeżą kopię; oryginał należy do innego połączenia, więc zmian autora nie zapisze.
      setReplayId(null);
      openModal('This recording has already been uploaded. Redirected to this replay.', 'darkgoldenrod', 5)
    } else if (x.header === 'uploadRejected') {
      // Serwer nie zapisał pliku: statystyki nie idą (waitingForSocket zostaje true), adres bez zmian.
      replayIdToSend = null;
      setReplayId(null);
      openModal(UPLOAD_REJECTED_MESSAGES[x.reason] || 'The replay was not uploaded to the server.', 'darkgoldenrod', 6)
    } else if (x.header === 'top10 stats') {
      for (let i = 0; i < x.replays.replays.length; i++) {
        if (x.replays.replays[i].ConnectedHalves) {
          connectHalves(x.replays, i)
        }
      }
      // console.log(x.replays);
      dispatch(setReplaysLoaded(true));
      dispatch(setReplays(x.replays));
      dispatch(setMainMode('replays'));
    } else if (x.header === 'invalidLink') {
      openModal('Invalid link - replay with given ID doesn\'t exist', 'darkgoldenrod', 4)
    } else if (x.header === 'next10 stats') {
      for (let i = 0; i < x.replays.replays.length; i++) {
        if (x.replays.replays[i].ConnectedHalves) {
          connectHalves(x.replays, i)
        }
      }
      if (x.replays.replays.length > 0) dispatch(addMoreReplays(x.replays));
      dispatch(setLoadingMore(false))
    }
  }

  // „Connect 2 halves” na liście: druga połowa dopisana do pierwszej ze zamianą stron.
  // TD-057: id drużyn z `matches[i]` (przy puli połączeń `TeamId` jednej powtórki nie są kolejne);
  // łączymy tylko przy dokładnie 2 meczach, inaczej lista zostaje bez zmian.
  function connectHalves(replays, i) {
    const matches = replays.matches?.[i];
    if (!Array.isArray(matches) || matches.length !== 2) return;
    const [first, second] = matches;
    for (let goal of replays.goals?.[i] || []) {
      goal.MatchId = first.MatchId;
    }
    first.RedScore += second.BlueScore;
    first.BlueScore += second.RedScore;
    matches.splice(1, 1);
    var tempPlayers = [];
    for (let player of replays.players?.[i] || []) {
      if (!tempPlayers.includes(player.Nick)) {
        if (player.TeamId === second.RedTeamId) player.TeamId = first.BlueTeamId;
        else if (player.TeamId === second.BlueTeamId) player.TeamId = first.RedTeamId;
      }
      tempPlayers.push(player.Nick)
    }
  }

  // Wołane raz przy wejściu na stronę i z listy powtórek (ReplayInfo ustawia `?replayId=`).
  function checkParams() {
    const param = readReplayParam();
    if (param === null) return;
    if (param.kind === 'invalid') {
      openModal('Invalid replay ID format', 'darkgoldenrod', 4);
    } else if (param.kind === 'thehax') {
      loadFromTheHax(param.uuid);
    } else if (SOCKET_URL === null) {
      openModal('Replay server is temporarily offline.', 'darkgoldenrod', 4);
    } else {
      const ws = getWebSocket();
      if (ws && ws.readyState === WebSocket.OPEN) requestServerReplay(param.id);
      else pendingServerReplayRef.current = param.id; // wyśle onOpen
    }
  }

  function showDownloadingScreen() {
    $(function () {

      $('.roomlist-view').animate({
        left: '-150%',
      }, { duration: 700, easing: 'swing', queue: false });

      $('#downloading-screen').animate({
        left: '35vw',
      }, { duration: 700, easing: 'swing', queue: false });

    })
  }

  function hideDownloadingScreen() {
    $(function () {
      $('#downloading-screen').animate({
        left: '-150%',
      }, { duration: 700, easing: 'swing', queue: false, complete: function () { $("#downloading-screen").css('left', '100%') } });

      $('.roomlist-view').animate({
        left: 0,
      }, { duration: 700, easing: 'swing', queue: false });
    })
  }

  function requestServerReplay(id) {
    activeServerReplayIdRef.current = id;
    sendMessage(JSON.stringify({ header: 'select', id: id }))
    showDownloadingScreen();
  }

  function loadFromTheHax(uuid) {
    showDownloadingScreen();
    let httpMeta = null;

    fetch(`https://replay.thehax.pl/${uuid}/download`)
      .then(response => {
        if (!response.ok) {
          openModal('Replay not found', 'darkred', 4);
          return null;
        }
        if (response.headers.get('content-length') === '0') {
          openModal('Replay is empty', 'darkred', 4);
          return null;
        }
        httpMeta = {
          httpLastModified: response.headers.get('last-modified'),
          httpContentDisposition: response.headers.get('content-disposition')
        };
        return response.arrayBuffer()
      })
      .then(data => {
        if (data === null || data.byteLength === 0) {
          if (data !== null) openModal('Replay is empty', 'darkred', 4);
          hideDownloadingScreen();
          return;
        }
        // Dla nieistniejącej powtórki thehax.pl odpowiada stroną HTML ze statusem 200; plik .hbr2 zaczyna się od „HBR2”.
        if (!isHbr2(data)) {
          openModal('Replay not found', 'darkred', 4);
          hideDownloadingScreen();
          return;
        }
        replaySource = 'thehax';
        dispatch(setConnectHalves(false))
        const buffer = data; // dane są już w formacie ArrayBuffer
        dispatch(setUserUploaded(false));
        replayData = [];

        $(function () {
          $('#downloading-screen').animate({
            left: '-150%',
          }, { duration: 700, easing: 'swing', queue: false, complete: function () { $("#downloading-screen").css('left', '100%') } });

          $('#loading-screen').animate({
            left: '35vw',
          }, { duration: 700, easing: 'swing', queue: false, complete: function () { replayFromSite(buffer, httpMeta); } });
        })
      })
      .catch(err => {
        console.error('Błąd podczas pobierania danych:', err);
        openModal('Error: Can\'t download the replay. Try again later.', 'darkred', 4);
        hideDownloadingScreen();
      });
  }

  function showReplays(ev) {
    // console.log('showreplays');
    if (SOCKET_URL === null) {
      openModal('Replay server is temporarily offline.', 'darkgoldenrod', 4);
    } else if (connectionStatus === 'Open') {
      const type = ev.target.textContent === 'Most viewed replays' ? 'mostViewed' : 'latest';

      dispatch(setReplaysType(type))

      const toSend = {
        header: 'top10',
        period: 'week',
        replaysType: type
      }
      sendMessage(JSON.stringify(toSend))
    } else if (connectionStatus === 'Connecting') {
      openModal('Connecting to server... Please try again after few seconds.', 'darkgoldenrod', 4)
    } else {
      openModal('Error: Can\'t connect to server. Try again later.', 'darkred', 4)
    }
  }

  function playerOpenedExp() {
    playerOpenedAt = Date.now();
    statsOpenedSinceLoad = false;
    trackEvent('replay_loaded', { source: replaySource || 'unknown' });
  }

  function showStatsExp(elStyle, info) {
    if (playerOpenedAt !== null && !statsOpenedSinceLoad) {
      statsOpenedSinceLoad = true;
      trackEvent('stats_opened', {
        source: replaySource || 'unknown',
        seconds_since_load: Math.round((Date.now() - playerOpenedAt) / 1000),
        played_before: info && info.played ? 'yes' : 'no'
      });
    }
    const rect = elStyle.getBoundingClientRect();
    dispatch(setDivStyle({
      offsetLeft: rect.left,
      offsetTop: rect.top,
      offsetParentTop: 0,
      clientWidth: rect.width,
      clientHeight: rect.height
    }));
    dispatch(setMainMode('stats'));
  }

  function setGameStatsExp(stats) {
    const validStats = (stats || []).filter(match => match && !(match.gameTicks < 0));
    dispatch(setStats(validStats));
    // Nazwy drużyn: powtórka z serwera HBRA ma swoje (komunikat `replaySent`), plik z dysku i z thehax.pl nie.
    if (replaySource !== 'server') {
      for (let i = 0; i < validStats.length; i++) {
        dispatch(setRedTeamName({ mtc: i, name: 'RED' }))
        dispatch(setBlueTeamName({ mtc: i, name: 'BLUE' }))
      }
    }
    if (userDidUpload) {
      var message = [];
      for (let i = 0; i < validStats.length; i++) {
        const match = validStats[i];
        dispatch(setRedTeamName({ mtc: i, name: 'RED' }))
        dispatch(setBlueTeamName({ mtc: i, name: 'BLUE' }))
        message.push({
          blueTeam: match.blueTeam,
          goals: match.goals,
          redTeam: match.redTeam,
          scoreBlue: match.scoreBlue,
          scoreRed: match.scoreRed,
          spaceMode: match.spaceMode,
          realSoccerMode: match.realSoccerMode,
          stadiumName: match.stadium ? match.stadium.name : ''
        })
      }
      const toSend = {
        header: 'setStats',
        stats: message,
        replayId: replayIdToSend,
        replayName: replayName,
        lastModified: replayLastModified,
        IP: null // TD-008: usunięto ipapi.co; serwer zna IP z połączenia WebSocket
      }
      // B-13, decyzja 25: powtórka poza listami publicznymi, dostęp tylko przez link z UUID.
      // Bez pola serwer dodaje powtórkę do list (zgodność ze starą stroną).
      if (!listedForUpload) toSend.listed = false;
      queryMessage = toSend;
      waitingForStats = false;
      if (!waitingForSocket) {
        sendMessage(JSON.stringify(queryMessage))
      }
    }
  }

  function setPlayerListExp(el) {
    dispatch(setPlayerList(el));
  }

  function setPlayerPosExp(el) {
    dispatch(setPlayerPos(el));
  }

  function setRaceStatsExp(race) {
    dispatch(setRaceStats(race));
  }

  function dispatchClearStatsExp() {
    dispatch(clearStats());
  }

  changeTeamNames = function (names, matchId) {
    if (SOCKET_URL === null) return;
    const toSend = {
      header: 'changeTeamNames',
      names: names,
      matchId: matchId,
      replayId: replayId
    }
    sendMessage(JSON.stringify(toSend))
  }

  loadMoreReplays = function () {
    if (SOCKET_URL === null) return;
    const toSend = {
      header: 'next10 filtered',
      replaysType: replaysType,
      searchText: searchText,
      filterPlayer: filterPlayer,
      filterGoal: filterGoal,
      filterRealSoccer: filterRealSoccer,
      filterReplay: filterReplay,
      filterSpaceMode: filterSpaceMode,
      filterStadium: filterStadium,
      filterTeam: filterTeam,
      period: periodState,
      alreadyLoaded: replaysQty,
      startDate: startDate,
      endDate: endDate
    }
    sendMessage(JSON.stringify(toSend))
  }

  sendMessageExp = function (m) {
    if (SOCKET_URL === null) return;
    sendMessage(JSON.stringify(m))
  }

  function uploadReplay(m, n, o) {
    if (SOCKET_URL === null) return;
    setReplayName(n);
    if (m.byteLength > 50_000) {
      var replayParts = [];
      var x = new Uint8Array(m);
      x = Array.from(x)
      do {
        replayParts.push(x.splice(0, 50_000))
      } while (x.length > 50_000)
      replayParts.push(x);
      for (let part of replayParts) {
        const buffer = new ArrayBuffer(part.length);
        const uint8View = new Uint8Array(buffer);
        for (let i = 0; i < part.length; i++) {
          uint8View[i] = part[i]; // zapisywanie danych z tablicy do bufora ArrayBuffer
        }
        const newBuffer = uint8View.buffer;
        sendMessage(newBuffer)
      }
    } else {
      sendMessage(m)
    }
    const toSend = {
      header: 'replaySent'
    }
    sendMessage(JSON.stringify(toSend))
    setLastModified(o);
  }

  search4Replays = function (toSend) {
    dispatch(setReplaysLoaded(false));
    sendMessage(JSON.stringify(toSend))
  }

  // Przy każdym renderze, tak jak dawniej nadpisywane eksporty: funkcje widzą bieżące
  // userDidUpload, replayName (stan z tego renderu).
  configureReplayer({
    onShowStats: showStatsExp,
    onPlayerOpened: playerOpenedExp,
    onStats: setGameStatsExp,
    onRaceStats: setRaceStatsExp,
    onPlayerList: setPlayerListExp,
    onPlayerPos: setPlayerPosExp,
    onClearStats: dispatchClearStatsExp,
    onUpload: uploadReplay,
    onMessage: (message, color, seconds) => openModal(message, color, seconds),
    onProgress: setAnalysisProgress
  });
  checkParamsExp = function () {
    checkParams();
  }

  function callbackFn(e) {
    handleFile(e);
  }

  function handleChange(e) {

    replaySource = 'file';
    dispatch(setUserUploaded(true));
    dispatch(setConnectHalves(false))
    dispatch(setConnectedHalves(false))
    setReplayId(null);
    replayIdToSend = null;
    // Adres nie może wskazywać poprzedniej powtórki (np. gdy serwer odrzuci ten plik, `uploadRejected`).
    if (window.location.search !== '') window.history.replaceState(null, null, window.location.pathname);
    listedForUpload = !unlisted; // stan pola w chwili wczytania; późniejsza zmiana dotyczy następnego pliku
    waitingForSocket = true;
    waitingForStats = true;

    $(function () {

      $('.roomlist-view').animate({
        left: '-150%',
      }, { duration: 700, easing: 'swing', queue: false });

      $('#loading-screen').animate({
        left: '35vw',
      }, { duration: 700, easing: 'swing', queue: false, complete: function () { callbackFn(e) } });

    })

  }


  // Tylko raz, przy wejściu na stronę.
  useEffect(() => {
    checkParams();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className='roomlist-view' style={{ zIndex: 5 }}>
        <div className="sqlReplays">
          <button onClick={showReplays}>Most viewed replays</button>
          <button onClick={showReplays}>Latest replays</button>
        </div>
        <div className='dialog'>
          <h1>Haxball Replay Analyzer v{version}</h1>
          <p>Contact: <br />Discord: falafel96, you can find me at <a href="https://haxracing.com/discord" target="_blank" rel="noreferrer">haxracing.com/discord</a><br />turbofalafel@gmail.com</p>
          {mainMode === 'privacy' ? <PrivacyInfo onClose={() => dispatch(setMainMode('home'))} /> : <>
          <div className='file-btn'>
            <label htmlFor='replayfile'>
              <span style={{ float: 'left' }}>►</span>
              <span style={{ float: 'center' }}>Load replay</span>
            </label>
            <input id='replayfile' type='file' accept='.hbr2' data-hook='replayfile' onChange={handleChange} />
            {SOCKET_URL === null && <><br /><br /></>}
          </div>
          {/* B-13: tylko gdy strona ma serwer; bez serwera nic nie jest wysyłane. */}
          {SOCKET_URL !== null && (
            <>
              <label className='unlisted-option'>
                <input type='checkbox' checked={unlisted} onChange={e => setUnlisted(e.target.checked)} />
                <span>Don't add this replay to the public list</span>
              </label>
              {/* Decyzja 4: jedno zdanie, pełny tekst na podstronie „Privacy” (tryb `privacy` w mainMode). */}
              <p className='unlisted-note'>
                Replays are saved on our server; unlisted ones open only by link.{' '}
                <button type='button' className='link-button' onClick={() => dispatch(setMainMode('privacy'))}>Privacy</button>
              </p>
            </>
          )}
          <Changelog />
          </>}
        </div>
      </div>
      <Downloading />
      <LoadingScreen progress={analysisProgress} />
      {mainMode === 'stats' && <GameStats replayId={replayId} />}
      {mainMode === 'replays' && <ReplaysList />}
    </>
  );
}

// Decyzja 4: podstrona „Privacy” w oknie strony głównej (tryb `privacy` w mainMode, bez nowego pliku).
// Link do niej jest tylko na stronie z serwerem (zdanie pod polem B-13), więc tekst zakłada serwer.
function PrivacyInfo({ onClose }) {
  return (
    <div className='privacy-info'>
      <h2>Privacy</h2>
      <h3>How uploads work</h3>
      <p>Every replay you load (up to 3 MB) is saved on the HBRA server, so you can share it by link.</p>
      <p>Public replays are listed in “Latest replays” and “Most viewed replays”. Anyone can watch them and see nicks, chat and stats.</p>
      <p>With the box “Don't add this replay to the public list” ticked, the replay is unlisted: it is on no list and opens only from its link.</p>
      <p>We don't store your IP address. To delete a replay, send its link on Discord or by e-mail (see Contact above).</p>
      <h3>Analytics</h3>
      <p>The site uses Google Analytics to count visits (pages, country, device). Google Analytics does not get your replay files, nicks or chat.</p>
      <button type='button' onClick={onClose}>Back</button>
    </div>
  );
}

export default Home;
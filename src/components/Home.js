import { handleFile, replayFromSite, configureReplayer, closeReplay, pauseReplay } from "../game2.js";
// U1: followPlayer i seekToTick z odtwarzacza (pakiet ODTW); przez przestrzeń nazw, bo followPlayer może
// jeszcze nie istnieć: wołamy tylko, gdy `typeof … === 'function'`.
import * as replayerApi from "../game2.js";
import LoadingScreen from "./LoadingScreen";
import { useSelector, useDispatch } from "react-redux";
import { setMainMode, setUserUploaded } from "../slices/mainModeSlice";
import { setDivStyle, setStats, setRaceStats, setPlayerList, setPlayerPos, clearStats, setConnectHalves, setRedTeamName, setBlueTeamName, setConnectedHalves, setRatings, clearRatings } from "../slices/gameStatsSlice";
import GameStats from "./game stats/GameStats";
import useWebSocket, { ReadyState } from 'react-use-websocket';
import { useEffect, useRef, useState } from "react";
import ReplaysList from "./replays/ReplaysList";
import { setReplays, setReplaysLoaded, setReplaysType, setLoadingMore, addMoreReplays, resetFilters, listMessage, racingMessageAction, listFailed, moreListFailed, initialFilters, showOnly, requestTracks, selectTrack, sortTracks } from "../slices/replaysSlice";
import RacingPage from "./racing/RacingPage";
import { reportServerConnection, reportServerNoAnswer, useServerStatus } from "./replays/ServerStatus";
import { openModal } from "./Modal";
import Downloading from "./Downloading";
import { isReplayFile, readReplayHeader, summarizeRace, SUPPORTED_REPLAY_VERSIONS } from "@hbra/replay-core";
import { resolveApiBaseUrl, resolveSocketUrl, hasSupportedRatingMatch, pollReplayRatings, fetchHighlights, highlightClipsOf, loadClips, saveClips, loadHomeLists, saveHomeList, createUploads } from "../ratings/client";
import { trackEvent, trackPage, resetFeatures, PAGES, modeFromHash, setAddress, setOpenReplay, getOpenReplay, setNavigationHandler, parseReplayUrlParams, hasViewParams, tickOf, viewParamsQuery, searchWithoutReplay, replaySearchFromLink, highlightWatchSearch } from "../urlParams";
import HomePage, { ModeSegment } from "./home/HomePage";
import { modeOfReplay, recordReplay, setOverride, visibleModes, loadState, saveState, loadAutoStats, saveAutoStats, shouldAutoOpenStats } from "./home/playerMode";
import DropZone from "./home/DropZone";
import { highlightsFromList } from "./home/Highlights";
import ApiPage from "./ApiPage";
import DiscordPage from "./DiscordPage";
import { ChangelogPage } from "./changelog/Changelog";
import { RatingsPage } from "./RatingsInfo";
import { PrivacyPage } from "./home/PrivacyNote";

export let sendMessageExp = function () { }; // podmieniana w Home() przy każdym renderze
export let search4Replays = function () { }; // podmieniana w Home() przy każdym renderze
export let showReplaysExp = function () { }; // podmieniana w Home() przy każdym renderze
export let checkParamsExp = function () { }; // podmieniana w Home() przy każdym renderze
export let changeTeamNames = function () { }; // podmieniana w Home() przy każdym renderze
export let loadMoreReplays = function () { }; // podmieniana w Home() przy każdym renderze

var lastListMessage = null; // B-15: ostatnie wyszukiwanie listy (kolejne 10 z tymi samymi filtrami)
const UPLOAD_PART_BYTES = 50_000; // część pliku w jednym komunikacie WebSocket (serwer: limit ramki 512 KB)
const DUPLICATE_CHECK_MS = 3000; // TD-023: tyle czekamy na odpowiedź `checkDuplicate` (stary serwer nie odpowiada)
var replayParts = []; // TD-018: części pliku z serwera (`replayPart`, bajty jako tablice z JSON) do `replaySent`
var currentUpload = null; // TD-091: wysyłka otwartego pliku z dysku (createUploads); null: plik nie idzie na serwer
var replaySource = null; // 'file', 'server' albo 'thehax': skąd jest wczytywana powtórka
// Skąd gość otworzył powtórkę (B-38, B-66): 'file', 'list', 'link' (adres strony), 'pasted_link', 'highlight',
// 'track_record' albo 'thehax' (adres strony z `?thehax=`). Tylko do GA4.
var replayOrigin = 'link';
var replayMode = 'none'; // 'football', 'futsal', 'racing' albo 'none' (bez meczu); do GA4
var listedForUpload = true; // B-13, decyzja 25: stan pola „Don't add this replay to the public list” przy wczytaniu pliku

// Pomiar w Google Analytics (B-43, B-66): skąd jest powtórka, czy gość ją puszcza, czy otwiera „Game Stats”
// i dlaczego wczytanie się nie udało. Bez nicków i nazw plików.
var playerOpenedAt = null; // Date.now() otwarcia odtwarzacza z bieżącą powtórką
var statsOpenedSinceLoad = false; // liczymy tylko pierwsze otwarcie statystyk na powtórkę

// reason: 'not_replay', 'bad_version', 'not_found', 'server_offline', 'download_failed', 'too_long', 'analysis_failed'
function trackReplayError(reason) {
  trackEvent('replay_error', { reason, source: replayOrigin });
}

const SOCKET_URL = resolveSocketUrl(import.meta.env); // null: bez serwera
const API_URL = resolveApiBaseUrl(import.meta.env);
const RECONNECT_ATTEMPTS = 5;

// Parametr powtórki w adresie strony (TD-013, TD-055): `?replayId=<UUID>` to powtórka z serwera HBRA
// (`PublicId`), `?replayId=<liczba>` to powtórka z archiwum 2023 (serwer przyjmuje liczbę tylko do
// id 33 746), `?thehax=<UUID>` to plik z replay.thehax.pl. Do serwera HBRA idzie tylko poprawny UUID albo liczba.
const THEHAX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Dowolna wersja UUID: UUID archiwum z migracji serwera nie są v4 (TD-060).
const SERVER_PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVER_REPLAY_ID = /^[1-9][0-9]{0,14}$/;

// TD-067: plik bez nagłówka HBR2 (np. tekst) nie idzie do analizy ani na serwer.
const NOT_A_REPLAY_MESSAGE = 'This file is not a HaxBall replay (.hbr2).';

// Komunikaty dla `uploadRejected` (serwer odrzucił plik; statystyki się nie wysyłają).
const UPLOAD_REJECTED_MESSAGES = {
  notHbr2: 'This file is not a HaxBall replay (.hbr2). It was not uploaded to the server.',
  tooLarge: 'This replay is too large (max 3 MB). It was not uploaded to the server.',
  readOnly: 'The replay server is read-only right now. This replay was not uploaded.',
  rateLimit: 'Upload limit reached. This replay was not uploaded. Try again in an hour.'
};

// Link do powtórki z serwera: `publicId` (UUID); liczba tylko, gdy serwer nie podał UUID.
// Ta sama powtórka w dwóch wpisach historii (po odświeżeniu strony numery `replay` są nowe).
function replayKeyOf(search) {
  const params = new URLSearchParams(search);
  const id = params.get('replayId') || params.get('thehax');
  return id === null ? null : id.trim().toLowerCase();
}

// Parametry widoku (`follow`, `t`, U1) z bieżącego adresu zostają w linku.
function replayLink(publicId, id) {
  return '?replayId=' + (publicId || id) + viewParamsQuery(window.location.search);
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

// B-12: wersja pliku spoza SUPPORTED_REPLAY_VERSIONS (1–3) → numer wersji; obsługiwana albo zły plik → null.
// Sprawdzamy przed analizą, żeby gość dostał czytelny komunikat zamiast okna HaxBalla z odtwarzacza.
//   bytes: ArrayBuffer albo Uint8Array (wystarczy 12 bajtów nagłówka)
function unsupportedVersionOf(bytes) {
  const all = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = all.subarray(0, Math.min(12, all.length));
  if (!isReplayFile(head)) return null;
  const version = readReplayHeader(head).version;
  return SUPPORTED_REPLAY_VERSIONS.indexOf(version) < 0 ? version : null;
}

function unsupportedVersionMessage(version) {
  return (
    <span>
      This replay file has format version {version}. HBRA can read versions {SUPPORTED_REPLAY_VERSIONS.join(', ')}, so it can't analyze this file yet.{' '}
      You can still watch it in <a href={'https://www.haxball.com/replay?v=' + version} target='_blank' rel='noreferrer' style={{ color: 'white' }}>HaxBall's replay player</a>.
    </span>
  );
}

// B-44: localStorage bywa niedostępne (tryb prywatny, blokada ciasteczek): wtedy tryb liczy się tylko w tej karcie.
function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// Plik dla handleFile w game2.js, który czyta `e.target.files` (B-53: ta sama droga dla upuszczonego pliku).
function fileEvent(file) {
  return { target: { files: { length: 1, item: () => file, 0: file } } };
}

const HIGHLIGHTS_TIMEOUT_MS = 8000; // brak odpowiedzi na zapytanie o klipy (jak PROBE_TIMEOUT_MS w ServerStatus.js)
// B-44: segment „For you” ukryty w 4.0.0 — wrócimy do sposobu jego prezentacji w kolejnych wersjach.
const SHOW_FOR_YOU_SEGMENT = false;

function Home() {

  // Ponowne łączenie tylko po zerwaniu połączenia, które już działało: gdy serwer jest wyłączony,
  // strona nie ponawia prób przy każdym wejściu.
  const wasOpenRef = useRef(false);
  const connectedRef = useRef(false); // połączenie otwarte teraz (wasOpenRef: było otwarte choć raz)
  // Powtórka z `?replayId=` czekająca na otwarcie połączenia.
  const pendingServerReplayRef = useRef(null);
  // Id ostatnio żądanej powtórki z serwera HBRA (do odczytu daty z listy w Reduxie).
  const activeServerReplayIdRef = useRef(null);
  const activeThehaxUuidRef = useRef(null);
  const activeUploadedPublicIdRef = useRef(null);
  const lastValidMatchesRef = useRef([]);
  const uploadHandlersRef = useRef({}); // funkcje z bieżącego renderu
  const uploadsRef = useRef(null);
  if (uploadsRef.current === null) {
    uploadsRef.current = createUploads({
      sendFile: (upload, bytes) => uploadHandlersRef.current.sendReplayParts(bytes),
      sendStats: (upload, message) => uploadHandlersRef.current.sendUploadStats(upload, message)
    });
  }
  const ratingsAbortRef = useRef(null);
  const lastRatingsRequestRef = useRef(null);
  const duplicateWaitRef = useRef(null); // TD-023: { sha256, resolve } do odpowiedzi `duplicate`/`notDuplicate`
  const pendingTop10Ref = useRef([]); // B-14: kolejka FIFO celów dla `top10 stats` ('home:latest' | 'home:mostViewed' | 'home:futsal' | 'home:football' | 'list')
  const highlightsRequestedRef = useRef(false);
  const clipsRequestedRef = useRef(false);
  const mostViewedRequestedRef = useRef(false);
  const modeRequestedRef = useRef({ futsal: false, football: false });
  const STATIC_OPTIONS = {
    onOpen: () => {
      // console.log('Connected with WebSocket')
      wasOpenRef.current = true;
      connectedRef.current = true;
      getWebSocket().onmessage = ev => receiveMessage(ev);
      if (pendingServerReplayRef.current !== null) {
        const id = pendingServerReplayRef.current;
        pendingServerReplayRef.current = null;
        requestServerReplay(id);
      }
    },
    onClose: (e) => {
      console.log('Connection closed', e.reason);
      pendingTop10Ref.current = [];
      staleDownloadsRef.current = 0;
      // TD-091: tylko po otwartym połączeniu; nieudana próba nie gubi pliku, który czeka na połączenie
      if (connectedRef.current) uploadsRef.current.reset();
      connectedRef.current = false;
      highlightsRequestedRef.current = false;
      clipsRequestedRef.current = false;
      mostViewedRequestedRef.current = false;
      modeRequestedRef.current = { futsal: false, football: false };
    },
    shouldReconnect: () => wasOpenRef.current,
    reconnectAttempts: RECONNECT_ATTEMPTS,
    reconnectInterval: (attempt) => Math.min(1000 * 2 ** attempt, 16000)
  }
  const { sendMessage, readyState, getWebSocket } = useWebSocket(SOCKET_URL, STATIC_OPTIONS);

  const dispatch = useDispatch();
  const mainMode = useSelector((state) => state.mainMode.value);
  const userDidUpload = useSelector(state => state.mainMode.userUploaded);
  const [replayId, setReplayId] = useState(null);
  const [analysisProgress, setAnalysisProgress] = useState(null); // 0..1, analiza w Web Workerze
  const replayFilters = useSelector(state => state.replays.filters)
  const replaysType = useSelector(state => state.replays.type);
  const replays = useSelector(state => state.replays.replays);
  const replaysQty = replays.replays?.length;
  const racingTracks = useSelector(state => state.replays.racing.tracks);
  const racingStatus = useSelector(state => state.replays.racing.tracksStatus);
  const [unlisted, setUnlisted] = useState(false); // B-13: pole „Don't add this replay to the public list”
  // B-64: listy z ostatniej wizyty, widoczne od razu; odpowiedź serwera podmienia je w tym samym miejscu.
  const [savedLists] = useState(() => loadHomeLists(SOCKET_URL === null ? null : browserStorage()));
  const [highlights, setHighlights] = useState(savedLists.latest); // B-14: najnowsze powtórki (tabela „Public replays” oraz zapas dla „Highlights”; null: jeszcze nie pobrane)
  // B-14 D1/R1: wycinki klipów .hbr2 z serwera (null: jeszcze nie pobrane, []: nie ma); na start klipy z ostatniej wizyty (B-62)
  const [serverHighlights, setServerHighlights] = useState(() => SOCKET_URL === null ? null : loadClips(browserStorage()));
  const [mostViewed, setMostViewed] = useState(null); // tabela „Public replays”, zakładka „Most viewed”
  const [modeReplays, setModeReplays] = useState({ futsal: savedLists.futsal, football: savedLists.football }); // B-44: powtórki w panelu „For you”
  // Co jest pod stronami z menu: null = strona główna, 'downloading', 'analyzing', 'player' albo 'error' (okno błędu odtwarzacza).
  const [stage, setStageState] = useState(null);
  const stageRef = useRef(null);
  const replayActive = stage !== null;
  function setStage(next) {
    stageRef.current = next;
    setStageState(next);
  }
  const openSearchRef = useRef(''); // parametry adresu otwartej powtórki ('' = plik bez adresu)
  const leavingQuietlyRef = useRef(false); // zamknięcie bez zmiany adresu („Wstecz”, wczytanie następnej)
  const serverDownloadRef = useRef(false); // czekamy na plik z serwera
  const staleDownloadsRef = useRef(0); // porzucone pobrania: ich odpowiedzi pomijamy, następne pobranie czeka na ich koniec
  const listRequestedRef = useRef(false); // lista „Public replays” była już pobierana
  const [autoStats, setAutoStats] = useState(() => loadAutoStats(browserStorage())); // B-65: statystyki od razu po wczytaniu pliku
  const [modeState, setModeState] = useState(() => loadState(browserStorage())); // B-44: tryb gracza
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false); // B-36
  // B-15: stan serwera jeden dla listy, Racing i strony głównej (src/components/replays/ServerStatus.js)
  useEffect(() => reportServerConnection(readyState), [readyState]);
  // Strona z menu ma adres `#nazwa`, każde przejście to nowy wpis historii; po „Wstecz” adres już się zgadza (onNavigate).
  useEffect(() => {
    const isPage = PAGES.includes(mainMode);
    document.body.classList.toggle('hbra-page-open', isPage);
    if (isPage) pauseReplay();
    // Klik na podstronie potrafi przewinąć `.container` w bok (overflow: hidden); po zmianie trybu wracamy do zera.
    document.querySelectorAll('.container').forEach((el) => { if (el.scrollLeft !== 0) el.scrollLeft = 0; });
    if (modeFromHash(window.location.hash) !== (isPage ? mainMode : 'home')) {
      setAddress(`${window.location.pathname}${window.location.search}${isPage ? '#' + mainMode : ''}`, { push: true });
    }
    // Wejście z adresu `#replays`: nikt jeszcze nie zapytał o listę.
    if (mainMode === 'replays' && !listRequestedRef.current) requestList('latest');
  }, [mainMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const ratingsInfoOpen = useSelector(state => state.mainMode.ratingsInfoOpen);
  useEffect(() => trackPage(ratingsInfoOpen ? 'ratings' : mainMode), [ratingsInfoOpen, mainMode]);
  const serverStatus = useServerStatus();
  const serverOnline = SOCKET_URL !== null && serverStatus.online;
  // Plik pójdzie na serwer: serwer ustawiony i połączenie otwarte albo w trakcie (zamknięte = nic nie wysyłamy).
  const uploadsPossible = SOCKET_URL !== null && (readyState === ReadyState.OPEN || readyState === ReadyState.CONNECTING);
  const readyStateRef = useRef(readyState);
  readyStateRef.current = readyState;
  uploadHandlersRef.current = { sendReplayParts, sendUploadStats };

  function cancelRatingsFetch({ resetState = true } = {}) {
    if (ratingsAbortRef.current) {
      ratingsAbortRef.current.abort();
      ratingsAbortRef.current = null;
    }
    if (resetState) {
      lastRatingsRequestRef.current = null;
      dispatch(clearRatings());
    }
  }

  function startRatingsFetch(target, matches, { initialDelayMs = 0, retryTransientOnInitial = false } = {}) {
    if (!API_URL || !target || !hasSupportedRatingMatch(matches)) {
      cancelRatingsFetch();
      return;
    }
    if (ratingsAbortRef.current) {
      ratingsAbortRef.current.abort();
    }
    const controller = new AbortController();
    ratingsAbortRef.current = controller;
    lastRatingsRequestRef.current = { target, matches };
    dispatch(setRatings({ status: 'loading' }));

    pollReplayRatings({
      apiBaseUrl: API_URL,
      replayTarget: target,
      signal: controller.signal,
      initialDelayMs,
      retryTransientOnInitial,
      onUpdate: (update) => {
        if (!controller.signal.aborted) {
          dispatch(setRatings(update));
        }
      }
    });
  }

  function receiveMessage(m) {
    const x = JSON.parse(m.data);
    // console.log(x);
    if (x.header === 'insertedReplayId') {
      // Link tylko z `publicId` (TD-055); `id` (wewnętrzny numer) zostaje w setStats i zmianach autora.
      // TD-091: odpowiedź może dotyczyć poprzedniego pliku; otwartej powtórki wtedy nie zmieniamy.
      const upload = uploadsRef.current.inserted(x.id, x.publicId);
      if (upload === null || upload !== currentUpload) return;
      if (isUploadOpen()) showReplayAddress(replayLink(x.publicId, x.id));
      activeUploadedPublicIdRef.current = x.publicId || x.id;
      setReplayId(x.id);
    } else if (staleDownloadsRef.current > 0 && ['replayPart', 'replaySent', 'invalidLink', 'thehaxReplay'].includes(x.header)) {
      if (x.header !== 'replayPart') staleDownloadEnded();
    } else if (x.header === 'thehaxReplay' && typeof x.externalId === 'string' && THEHAX_UUID.test(x.externalId)) {
      serverDownloadRef.current = false;
      const ext = x.externalId.toLowerCase();
      setAddress('?thehax=' + ext + viewParamsQuery(window.location.search));
      loadFromTheHax(ext);
    } else if (x.header === 'replayPart') {
      replayParts.push(x.rec.data);
    } else if (x.header === 'replaySent' && replayParts.length > 0 && unsupportedVersionOf(replayParts[0]) !== null) {
      // B-12: plik z serwera w nieobsługiwanej wersji: komunikat zamiast analizy
      const version = unsupportedVersionOf(replayParts[0]);
      replayParts = [];
      downloadFailed();
      trackReplayError('bad_version');
      openModal(unsupportedVersionMessage(version), 'darkgoldenrod', 10);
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

      // TD-018: części składane raz, każda jednym `set` (dawniej `concat` po każdej części i kopia bajt po bajcie)
      const total = replayParts.reduce((n, part) => n + part.length, 0);
      const uint8View = new Uint8Array(total);
      let offset = 0;
      for (const part of replayParts) {
        uint8View.set(part, offset);
        offset += part.length;
      }
      const newBuffer = uint8View.buffer;
      const requested = activeServerReplayIdRef.current;
      const listEntry = replays.replays?.find(r => (typeof requested === 'string' ? r.PublicId === requested : r.ReplayId === requested));
      const serverMeta = {
        name: x.replayName || listEntry?.ReplayName || null,
        serverLastModified: x.lastModified || null,
        serverSentDate: x.sentDate || listEntry?.SentDate || null
      };
      dispatch(setUserUploaded(false));
      replayParts = [];

      serverDownloadRef.current = false;
      setStage('analyzing');
      replayFromSite(newBuffer, serverMeta);
    } else if (x.header === 'duplicate' || x.header === 'notDuplicate') {
      // TD-023: odpowiedź na `checkDuplicate` (uploadReplay czeka na nią najwyżej DUPLICATE_CHECK_MS)
      const wait = duplicateWaitRef.current;
      if (wait && (x.sha256 === wait.sha256 || x.sha256 === null)) {
        duplicateWaitRef.current = null;
        wait.resolve(x);
      }
    } else if (x.header === 'alreadyUploaded') {
      const upload = uploadsRef.current.refused();
      if (upload === null || upload === currentUpload) showAlreadyUploaded(x);
    } else if (x.header === 'uploadRejected') {
      // Serwer nie zapisał pliku: statystyki nie idą, adres bez zmian.
      if (uploadsRef.current.refused() === currentUpload) {
        activeUploadedPublicIdRef.current = null;
        setReplayId(null);
        cancelRatingsFetch();
      }
      openModal(UPLOAD_REJECTED_MESSAGES[x.reason] || 'The replay was not uploaded to the server.', 'darkgoldenrod', 6)
    } else if (x.header === 'top10 stats') {
      const target = pendingTop10Ref.current.length > 0 ? pendingTop10Ref.current.shift() : 'list';
      if (target === 'home:latest' || target === 'home:mostViewed') {
        if (x.error === 'list_failed') {
          if (target === 'home:mostViewed') {
            mostViewedRequestedRef.current = false;
            setMostViewed([]);
          } else {
            highlightsRequestedRef.current = false; // następna próba, gdy serwer znów odpowie
          }
          reportServerNoAnswer();
        } else {
          applyConnectedHalves(x.replays);
          const list = highlightsFromList(x.replays);
          if (target === 'home:mostViewed') setMostViewed(list);
          else {
            setHighlights(list);
            saveHomeList(browserStorage(), 'latest', list);
          }
        }
      } else if (target === 'home:futsal' || target === 'home:football') {
        const key = target.slice(5);
        if (x.error === 'list_failed') {
          modeRequestedRef.current[key] = false;
          setModeReplays(prev => ({ ...prev, [key]: [] }));
          reportServerNoAnswer();
        } else {
          applyConnectedHalves(x.replays);
          const list = highlightsFromList(x.replays);
          setModeReplays(prev => ({ ...prev, [key]: list }));
          saveHomeList(browserStorage(), key, list);
        }
      } else if (x.error === 'list_failed') {
        dispatch(listFailed());
        reportServerNoAnswer();
        openModal('Could not load the replay list. Please try again.', 'darkred', 5);
      } else {
        applyConnectedHalves(x.replays);
        dispatch(setReplaysLoaded(true));
        dispatch(setReplays(x.replays));
      }
    } else if (x.header === 'highlights') {
      // WebSocket odpowiada pustą listą także przy błędzie, więc pusta = brak odpowiedzi.
      const clips = highlightClipsOf(x);
      applyClips(clips !== null && clips.length > 0 ? clips : null);
    } else if (x.header === 'invalidLink') {
      downloadFailed();
      trackReplayError('not_found');
      openModal('Invalid link - replay with given ID doesn\'t exist', 'darkgoldenrod', 4)
    } else if (x.header === 'next10 stats') {
      if (x.error === 'list_failed') {
        dispatch(moreListFailed());
        reportServerNoAnswer();
        openModal('Could not load more replays. Please try again.', 'darkred', 5);
      } else {
        applyConnectedHalves(x.replays);
        if (x.replays.replays.length > 0) dispatch(addMoreReplays(x.replays));
        dispatch(setLoadingMore(false))
      }
    } else {
      const racing = racingMessageAction(x); // B-41: `tracks`, `trackRecords` (zakładka Racing)
      if (racing) dispatch(racing);
    }
  }

  function applyConnectedHalves(list) {
    if (!list || !Array.isArray(list.replays)) return;
    for (let i = 0; i < list.replays.length; i++) {
      if (list.replays[i] && list.replays[i].ConnectedHalves) {
        connectHalves(list, i);
      }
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

  // Wołane raz przy wejściu na stronę i po ustawieniu `?replayId=` (lista, Highlights, rekordy torów, wklejony link).
  function checkParams(origin = null) {
    const param = readReplayParam();
    if (param === null) return;
    replayOrigin = origin || (param.kind === 'thehax' ? 'thehax' : 'link');
    if (param.kind === 'invalid') {
      trackReplayError('not_found');
      openModal('Invalid replay ID format', 'darkgoldenrod', 4);
    } else if (param.kind === 'thehax') {
      loadFromTheHax(param.uuid);
    } else if (SOCKET_URL === null) {
      trackReplayError('server_offline');
      openModal('Replay server is temporarily offline.', 'darkgoldenrod', 4);
    } else {
      const ws = getWebSocket();
      if (ws && ws.readyState === WebSocket.OPEN) requestServerReplay(param.id);
      else pendingServerReplayRef.current = param.id; // wyśle onOpen
    }
  }

  // Nowa powtórka: poprzednia się zamyka, a wpis historii dostaje jej numer. address: nowy wpis (plik z dysku);
  // bez niego adres ustawił już ten, kto otwiera link.
  function beginReplay(nextStage, address = null) {
    if (stageRef.current !== null) leaveQuietly();
    setOpenReplay(Date.now());
    if (address === null) setAddress(window.location.href);
    else setAddress(address, { push: true });
    openSearchRef.current = window.location.search;
    setStage(nextStage);
  }

  function leaveQuietly() {
    leavingQuietlyRef.current = true;
    try {
      closeReplay();
    } finally {
      leavingQuietlyRef.current = false;
    }
  }

  // Powtórka zamknięta: „Leave”, okno błędu, „Wstecz” albo wczytanie następnej (hak `onLeave` odtwarzacza).
  function replayClosed() {
    cancelRatingsFetch();
    if (serverDownloadRef.current) {
      serverDownloadRef.current = false;
      staleDownloadsRef.current += 1;
    }
    pendingServerReplayRef.current = null;
    replayParts = [];
    setStage(null);
    setOpenReplay(0);
    openSearchRef.current = '';
    if (!leavingQuietlyRef.current) setAddress(window.location.pathname + window.location.hash);
  }

  // Pobranie się nie udało: wracamy na stronę główną, adres zostaje.
  function downloadFailed() {
    serverDownloadRef.current = false;
    leaveQuietly();
  }

  function staleDownloadEnded() {
    staleDownloadsRef.current -= 1;
    if (staleDownloadsRef.current === 0 && pendingServerReplayRef.current !== null) {
      const id = pendingServerReplayRef.current;
      pendingServerReplayRef.current = null;
      sendSelect(id);
    }
  }

  // Adres otwartej powtórki po zapisie na serwerze; strona z menu nad nią zostaje.
  function showReplayAddress(search) {
    setAddress(window.location.pathname + search + window.location.hash);
    openSearchRef.current = search;
  }

  // Odpowiedź serwera na wysyłkę może przyjść po zamknięciu pliku: wtedy adresu nie zmieniamy.
  function isUploadOpen() {
    return stageRef.current !== null && replaySource === 'file';
  }

  // „Wstecz”, „Dalej”, ręczna zmiana kotwicy: widok idzie za adresem.
  function onNavigate() {
    const { search, hash, pathname } = window.location;
    const entry = window.history.state;
    const key = replayKeyOf(search);
    const open = stageRef.current !== null;
    // Wpis bez stanu zrobiła przeglądarka (kotwica wpisana ręcznie): powtórka zostaje, gdy parametry są te same.
    const same = open && (entry && typeof entry.replay === 'number'
      ? entry.replay === getOpenReplay() || (key !== null && key === replayKeyOf(openSearchRef.current))
      : search === openSearchRef.current);
    if (same) {
      setAddress(pathname + openSearchRef.current + hash);
    } else {
      pendingServerReplayRef.current = null;
      if (open) leaveQuietly();
      if (key !== null) checkParams('link');
    }
    dispatch(setMainMode(modeFromHash(hash)));
  }
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  useEffect(() => {
    setNavigationHandler(() => onNavigateRef.current());
    return () => setNavigationHandler(() => { });
  }, []);

  function requestServerReplay(id) {
    beginReplay('downloading');
    currentUpload = null;
    activeServerReplayIdRef.current = id;
    activeThehaxUuidRef.current = null;
    activeUploadedPublicIdRef.current = null;
    if (staleDownloadsRef.current > 0) pendingServerReplayRef.current = id; // wyśle staleDownloadEnded
    else sendSelect(id);
  }

  function sendSelect(id) {
    serverDownloadRef.current = true;
    sendMessage(JSON.stringify({ header: 'select', id: id }))
  }

  function loadFromTheHax(uuid) {
    beginReplay('downloading');
    const opened = getOpenReplay();
    currentUpload = null;
    activeServerReplayIdRef.current = null;
    activeThehaxUuidRef.current = String(uuid).toLowerCase();
    activeUploadedPublicIdRef.current = null;
    let httpMeta = null;

    fetch(`https://replay.thehax.pl/${uuid}/download`)
      .then(response => {
        if (opened !== getOpenReplay()) return null; // w czasie pobierania gość otworzył coś innego
        if (!response.ok) {
          trackReplayError('not_found');
          openModal('Replay not found', 'darkred', 4);
          return null;
        }
        if (response.headers.get('content-length') === '0') {
          trackReplayError('not_found');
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
        if (opened !== getOpenReplay()) return;
        if (data === null || data.byteLength === 0) {
          if (data !== null) {
            trackReplayError('not_found');
            openModal('Replay is empty', 'darkred', 4);
          }
          downloadFailed();
          return;
        }
        // Dla nieistniejącej powtórki thehax.pl odpowiada stroną HTML ze statusem 200; plik .hbr2 zaczyna się od „HBR2”.
        // Starsze pliki idą przez GitLab i przy limicie zwracają tekst „Rate limit exceeded”.
        if (!isHbr2(data)) {
          const head = new TextDecoder().decode(new Uint8Array(data, 0, Math.min(data.byteLength, 256)));
          if (/rate limit exceeded/i.test(head)) {
            trackReplayError('rate_limited');
            openModal('thehax.pl rate limit exceeded — please try again later.', 'darkgoldenrod', 6);
          } else {
            trackReplayError('not_found');
            openModal('Replay not found', 'darkred', 4);
          }
          downloadFailed();
          return;
        }
        const badVersion = unsupportedVersionOf(data);
        if (badVersion !== null) {
          trackReplayError('bad_version');
          openModal(unsupportedVersionMessage(badVersion), 'darkgoldenrod', 10);
          downloadFailed();
          return;
        }
        if (SOCKET_URL !== null && readyStateRef.current === ReadyState.OPEN) {
          sendMessage(JSON.stringify({ header: 'view', source: 'thehax', externalId: String(uuid).toLowerCase() }));
        }
        replaySource = 'thehax';
        dispatch(setConnectHalves(false))
        const buffer = data; // dane są już w formacie ArrayBuffer
        dispatch(setUserUploaded(false));
        replayParts = [];

        setStage('analyzing');
        replayFromSite(buffer, httpMeta);
      })
      .catch(err => {
        if (opened !== getOpenReplay()) return;
        console.error('Błąd podczas pobierania danych:', err);
        trackReplayError('download_failed');
        openModal('Error: Can\'t download the replay. Try again later.', 'darkred', 4);
        downloadFailed();
      });
  }

  // Strona „Public replays” otwiera się od razu, bez filtrów; stan serwera i czekanie pokazuje lista.
  // type: 'latest' albo 'mostViewed'
  function showReplays(type) {
    requestList(type);
    dispatch(setMainMode('replays'));
  }

  function requestList(type) {
    dispatch(setReplaysType(type));
    dispatch(resetFilters());
    search4Replays(listMessage(initialFilters, type));
  }

  showReplaysExp = showReplays;

  function playerOpenedExp() {
    playerOpenedAt = Date.now();
    statsOpenedSinceLoad = false;
    resetFeatures();
    setStage('player');
    trackEvent('replay_loaded', { source: replayOrigin, replay_mode: replayMode });
    const viewParams = hasViewParams(parseReplayUrlParams(window.location.search));
    if (shouldAutoOpenStats({ enabled: autoStats, origin: replayOrigin, replayMode, viewParams, mainMode })) {
      trackStatsOpened('auto', false);
      dispatch(setMainMode('stats'));
    }
  }

  function changeAutoStats(on) {
    setAutoStats(on);
    saveAutoStats(browserStorage(), on);
  }

  function firstPlayExp() {
    trackEvent('replay_played', { source: replayOrigin, replay_mode: replayMode });
  }

  // openedBy: 'click' (przycisk „Game Stats”) albo 'auto' (opcja B-65); liczy się pierwsze otwarcie po wczytaniu.
  function trackStatsOpened(openedBy, played) {
    if (playerOpenedAt !== null && !statsOpenedSinceLoad) {
      statsOpenedSinceLoad = true;
      trackEvent('stats_opened', {
        source: replayOrigin,
        replay_mode: replayMode,
        opened_by: openedBy,
        seconds_since_load: Math.round((Date.now() - playerOpenedAt) / 1000),
        played_before: played ? 'yes' : 'no'
      });
    }
  }

  function showStatsExp(elStyle, info) {
    trackStatsOpened('click', Boolean(info && info.played));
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

  function nationOf(match, nick) {
    return (match.player || []).find(p => p.nick === nick)?.nation || null;
  }

  // B-59, decyzja 54: czas gry gracza w drużynie w sekundach meczu (`match.playerTime` z `football.js`):
  // [wejście, zejście, czas gry]; null, gdy gracz nie grał w tej drużynie w czasie gry.
  function timeOf(match, nick, team) {
    const e = (match.playerTime || []).find(p => p.nick === nick && p.team === team);
    return e ? [Math.floor(e.from / 60), Math.floor(e.to / 60), Math.floor(e.ticks / 60)] : null;
  }

  // B-72: avatar, który gracz sam ustawił (nie pokój) i miał w tej drużynie najdłużej; null = bez avatara
  function avatarOf(match, nick, team) {
    return (match.playerTime || []).find(p => p.nick === nick && p.team === team)?.avatar || null;
  }

  // B-44: każda wczytana powtórka (plik, serwer, thehax.pl) dopisuje swój tryb do historii w przeglądarce.
  function rememberReplayMode(validStats, race) {
    const isRace = Boolean(race && race.detection && race.detection.mode === 'racing');
    replayMode = 'none';
    if (!isRace && validStats.length === 0) return;
    const mode = modeOfReplay({
      isRace,
      stadiumNames: validStats.map(m => m.stadium && m.stadium.name),
      bgTypes: validStats.map(m => m.stadiumSummary?.bgType || m.stadium?.bg?.type || null),
      ballRadii: validStats.map(m => m.stadiumSummary?.ballRadius ?? null)
    });
    replayMode = mode;
    setModeState(prev => {
      const next = recordReplay(prev, mode);
      saveState(browserStorage(), next);
      return next;
    });
  }

  function changeModeOverride(mode) {
    setModeState(prev => {
      const next = setOverride(prev, mode);
      saveState(browserStorage(), next);
      return next;
    });
  }

  function openModeReplays(modes) {
    dispatch(showOnly({ modes }));
    dispatch(setReplaysType('latest'));
    search4Replays(listMessage({ ...initialFilters, modes }, 'latest'));
    dispatch(setMainMode('replays'));
  }

  function openTrack(trackHash) {
    dispatch(selectTrack(trackHash));
    dispatch(setMainMode('racing'));
  }

  function segmentAction(mode) {
    if (mode === 'racing') dispatch(setMainMode('racing'));
    else if (mode === 'futsal') openModeReplays(['futsal']);
    else openModeReplays(['football']);
  }

  function setGameStatsExp(stats, race) {
    const validStats = (stats || []).filter(match => match && !(match.gameTicks < 0));
    rememberReplayMode(validStats, race);
    lastValidMatchesRef.current = validStats;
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
          stadiumName: match.stadium ? match.stadium.name : '',
          stadiumSummary: match.stadiumSummary || null, // B-52, decyzja 39: serwer liczy z niego rodzinę stadionu
          // Flagi na karcie listy powtórek: kod kraju gracza z pokoju (`match.player[].nation`), w kolejności składów
          redCountries: match.redTeam.map(nick => nationOf(match, nick)),
          blueCountries: match.blueTeam.map(nick => nationOf(match, nick)),
          redTimes: match.redTeam.map(nick => timeOf(match, nick, 'red')),
          blueTimes: match.blueTeam.map(nick => timeOf(match, nick, 'blue')),
          redAvatars: match.redTeam.map(nick => avatarOf(match, nick, 'red')),
          blueAvatars: match.blueTeam.map(nick => avatarOf(match, nick, 'blue'))
        })
      }
      const toSend = {
        header: 'setStats',
        stats: message,
        raceSummary: summarizeRace(race), // B-15: podium i najszybsze okrążenie na karcie listy (null: nie wyścig)
        replayName: currentUpload?.name,
        lastModified: currentUpload?.lastModified,
        IP: null // TD-008: usunięto ipapi.co; serwer zna IP z połączenia WebSocket
      }
      if (!listedForUpload) toSend.listed = false; // decyzja 25: na serwerze, ale poza listami (link z UUID)
      if (currentUpload !== null) uploadsRef.current.setStats(currentUpload, toSend); // TD-091: idą z numerem powtórki
    } else if (replaySource === 'server' && activeServerReplayIdRef.current !== null) {
      startRatingsFetch(String(activeServerReplayIdRef.current), validStats);
    } else if (replaySource === 'thehax' && activeThehaxUuidRef.current) {
      startRatingsFetch('thehax:' + activeThehaxUuidRef.current, validStats);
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
    lastValidMatchesRef.current = [];
    cancelRatingsFetch();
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

  // B-15: kolejne 10 z tymi samymi filtrami co ostatnie wyszukiwanie (nie z pól zmienionych bez „Search”).
  loadMoreReplays = function () {
    if (SOCKET_URL === null) return;
    const base = lastListMessage || listMessage(replayFilters, replaysType);
    const toSend = { ...base, header: 'next10 filtered', alreadyLoaded: replaysQty };
    sendMessage(JSON.stringify(toSend))
  }

  sendMessageExp = function (m) {
    if (SOCKET_URL === null) return;
    sendMessage(JSON.stringify(m))
  }

  // Serwer ma już ten plik (`alreadyUploaded` po wysyłce albo `duplicate` przed nią, TD-023): przejście do niego.
  function showAlreadyUploaded(x) {
    if (!isUploadOpen()) return;
    showReplayAddress(replayLink(x.publicId, x.replayId));
    // Serwer usunął świeżą kopię; oryginał należy do innego połączenia, więc zmian autora nie zapisze.
    setReplayId(null);
    const targetId = x.publicId || x.replayId;
    activeUploadedPublicIdRef.current = targetId;
    if (lastValidMatchesRef.current.length > 0 && targetId) {
      startRatingsFetch(String(targetId), lastValidMatchesRef.current);
    }
    openModal('This recording has already been uploaded. Redirected to this replay.', 'darkgoldenrod', 5)
  }

  function uploadReplay(m, n, o) {
    if (SOCKET_URL === null) return;
    // B-13: przy zamkniętym połączeniu nic nie wysyłamy (react-use-websocket trzymałby plik w kolejce do
    // ponownego połączenia), zgodnie ze zdaniem „…is not uploaded” pod przyciskiem.
    if (readyStateRef.current !== ReadyState.OPEN && readyStateRef.current !== ReadyState.CONNECTING) return;
    if (!isReplayFile(m)) return; // TD-067: serwer i tak odrzuci (notHbr2)
    const upload = uploadsRef.current.create(n, o);
    currentUpload = upload;
    // TD-018: części po UPLOAD_PART_BYTES jako widoki tego samego bufora (bez Array.from i kopii bajt po bajcie)
    const bytes = new Uint8Array(m);
    // TD-023: najpierw pytamy, czy serwer ma już ten plik (SHA-256); duplikat = bez wysyłki części.
    // Stary serwer nie odpowiada: po DUPLICATE_CHECK_MS wysyłka jak dawniej (serwer i tak sprawdza przy `replaySent`).
    checkDuplicateBeforeUpload(bytes).then((answer) => {
      if (answer && answer.header === 'duplicate') {
        if (upload === currentUpload) showAlreadyUploaded(answer);
        return;
      }
      uploadsRef.current.add(upload, bytes);
    });
  }

  function checkDuplicateBeforeUpload(bytes) {
    const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
    if (!subtle) return Promise.resolve(null);
    return subtle.digest('SHA-256', bytes).then((digest) => {
      const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (duplicateWaitRef.current && duplicateWaitRef.current.sha256 === sha256) duplicateWaitRef.current = null;
          resolve(null);
        }, DUPLICATE_CHECK_MS);
        duplicateWaitRef.current = { sha256, resolve: (x) => { clearTimeout(timer); resolve(x); } };
        sendMessage(JSON.stringify({ header: 'checkDuplicate', sha256 }));
      });
    }).catch(() => null);
  }

  // TD-091: statystyki pliku z jego numerem; oceny pobieramy tylko dla otwartej powtórki
  function sendUploadStats(upload, message) {
    sendMessage(JSON.stringify(message));
    if (upload === currentUpload && lastValidMatchesRef.current.length > 0) {
      startRatingsFetch(String(upload.publicId || message.replayId), lastValidMatchesRef.current, {
        initialDelayMs: 1200,
        retryTransientOnInitial: true
      });
    }
  }

  function sendReplayParts(bytes) {
    for (let start = 0; start < bytes.length; start += UPLOAD_PART_BYTES) {
      sendMessage(bytes.subarray(start, start + UPLOAD_PART_BYTES));
    }
    const toSend = {
      header: 'replaySent'
    }
    sendMessage(JSON.stringify(toSend))
  }

  search4Replays = function (toSend) {
    listRequestedRef.current = true;
    if (SOCKET_URL === null) return;
    lastListMessage = toSend;
    dispatch(setReplaysLoaded(false));
    if (toSend && String(toSend.header).startsWith('top10')) pendingTop10Ref.current.push('list');
    sendMessage(JSON.stringify(toSend))
  }

  // Przy każdym renderze, tak jak dawniej nadpisywane eksporty: funkcje widzą bieżące
  // userDidUpload (stan z tego renderu).
  configureReplayer({
    onShowStats: showStatsExp,
    onPlayerOpened: playerOpenedExp,
    onFirstPlay: firstPlayExp,
    onReplayError: (reason) => {
      trackReplayError(reason);
      setStage('error');
    },
    onStats: setGameStatsExp,
    onRaceStats: setRaceStatsExp,
    onPlayerList: setPlayerListExp,
    onPlayerPos: setPlayerPosExp,
    onClearStats: dispatchClearStatsExp,
    onUpload: uploadReplay,
    onMessage: (message, color, seconds) => openModal(message, color, seconds),
    onProgress: setAnalysisProgress,
    onLeave: replayClosed,
    onReplayReady: applyViewParams // U1: odtwarzacz woła raz po wczytaniu powtórki (pakiet ODTW)
  });
  checkParamsExp = function (origin) {
    checkParams(origin);
  }

  // B-03, B-04 (U1): `?follow=<nick>&t=<tick|mm:ss>` po wczytaniu powtórki (z linku, z listy i z pliku z dysku).
  // `seekToTick` bez puszczania odtwarzania: gość zaczyna w pauzie na wskazanym momencie.
  function applyViewParams(info) {
    const params = parseReplayUrlParams(window.location.search);
    if (!hasViewParams(params)) return;
    const tick = tickOf(params.t);
    if (tick !== null && typeof replayerApi.seekToTick === 'function') {
      const total = info && typeof info.totalTicks === 'number' ? info.totalTicks : null;
      if (total !== null && tick > total) openModal('The link points past the end of this replay.', 'darkgoldenrod', 5);
      replayerApi.seekToTick(total !== null ? Math.min(tick, total) : tick, { play: false });
    }
    if (params.follow !== null && typeof replayerApi.followPlayer === 'function') {
      if (replayerApi.followPlayer(params.follow) === false) {
        openModal(`Player "${params.follow}" is not in this replay.`, 'darkgoldenrod', 5);
      }
    }
  }

  // B-53: ta sama droga dla pliku z przycisku i upuszczonego na stronę (`File`, nie zdarzenie).
  async function handleIncomingFile(file) {
    if (!file) return false;
    replayOrigin = 'file';
    // TD-067: najpierw nagłówek (12 bajtów). Inny plik: komunikat i zostajemy na stronie głównej.
    const head = await file.slice(0, 12).arrayBuffer().catch(() => null);
    if (head === null || !isReplayFile(head)) {
      trackReplayError('not_replay');
      openModal(NOT_A_REPLAY_MESSAGE, 'darkgoldenrod', 6);
      return false;
    }
    // B-12: wersja spoza 1–3: komunikat; plik nie idzie ani do analizy, ani na serwer
    const badVersion = unsupportedVersionOf(head);
    if (badVersion !== null) {
      trackReplayError('bad_version');
      openModal(unsupportedVersionMessage(badVersion), 'darkgoldenrod', 10);
      return false;
    }

    // Nowy wpis historii bez poprzedniej powtórki w adresie; parametry widoku `follow` i `t` zostają (U1).
    beginReplay('analyzing', window.location.pathname + searchWithoutReplay(window.location.search));
    dispatch(setMainMode('home')); // plik otwarty z systemu (B-36), gdy widać stronę z menu
    replaySource = 'file';
    listedForUpload = !unlisted; // stan pola w chwili wczytania; późniejsza zmiana dotyczy następnego pliku
    activeServerReplayIdRef.current = null;
    activeThehaxUuidRef.current = null;
    activeUploadedPublicIdRef.current = null;
    lastValidMatchesRef.current = [];
    cancelRatingsFetch();
    dispatch(setUserUploaded(true));
    dispatch(setConnectHalves(false))
    dispatch(setConnectedHalves(false))
    setReplayId(null);
    currentUpload = null;

    handleFile(fileEvent(file));
    return true;
  }

  async function handleChange(e) {
    const input = e.target;
    const file = input.files && input.files[0];
    await handleIncomingFile(file);
    input.value = ''; // ten sam plik wybrany ponownie znów wywoła onChange
  }

  // B-14: pole „…or paste a replay link”: ten sam adres co z listy, potem checkParams.
  function openLink(text) {
    const search = replaySearchFromLink(text);
    if (search === null) return false;
    setAddress(window.location.pathname + search, { push: true });
    checkParams('pasted_link');
    return true;
  }

  // origin: 'highlight' (karta „Highlights”) albo 'list' (wiersz „Public replays”)
  function watchFromHome(item, origin) {
    if (serverStatus.status === 'offline') { // klipy i listy zostają na stronie po zerwaniu połączenia
      replayOrigin = origin;
      trackReplayError('server_offline');
      openModal('Replay server is temporarily offline.', 'darkgoldenrod', 4);
      return;
    }
    setAddress(window.location.pathname + highlightWatchSearch(item), { push: true });
    checkParams(origin);
  }

  // B-36: plik .hbr2 otwarty z systemu w zainstalowanej aplikacji (manifest.json, file_handlers).
  const incomingFileRef = useRef(handleIncomingFile);
  incomingFileRef.current = handleIncomingFile;
  useEffect(() => {
    if (!('launchQueue' in window) || typeof window.launchQueue.setConsumer !== 'function') return;
    window.launchQueue.setConsumer(async (params) => {
      const handle = params && params.files && params.files[0];
      if (!handle) return;
      const file = await handle.getFile().catch(() => null);
      if (file) incomingFileRef.current(file);
    });
  }, []);

  // B-36, TD-033: bez sieci strona działa z pamięci podręcznej Service Workera; informacja na stronie głównej.
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // B-62: odpowiedź na zapytanie o klipy. null = błąd albo starszy serwer: zostają klipy, które już są, a bez nich
  // od razu karty z listy publicznej.
  function applyClips(clips) {
    if (clips === null) {
      setServerHighlights(prev => prev ?? []);
      return;
    }
    saveClips(browserStorage(), clips);
    setServerHighlights(clips);
  }

  // B-62: klipy, o które zapytał już index.html (vite.config.mjs), zanim wczytał się ten plik.
  useEffect(() => {
    if (!window.hbraHighlights || SOCKET_URL === null) return;
    clipsRequestedRef.current = true;
    window.hbraHighlights.then(body => applyClips(highlightClipsOf(body)));
  }, []);

  // B-14: lista najnowszych powtórek i klipy „Highlights” (gdy nie zapytał o nie index.html) pobierają się raz, gdy
  // połączenie jest otwarte; po zerwaniu i powrocie połączenia jeszcze raz.
  useEffect(() => {
    if (!serverOnline) return;
    if (!highlightsRequestedRef.current) {
      highlightsRequestedRef.current = true;
      pendingTop10Ref.current.push('home:latest');
      sendMessage(JSON.stringify({ header: 'top10', period: 'week', replaysType: 'latest' }));
    }
    if (!clipsRequestedRef.current) {
      clipsRequestedRef.current = true;
      if (API_URL !== null) fetchHighlights(API_URL).then(body => applyClips(highlightClipsOf(body)));
      else sendMessage(JSON.stringify({ header: 'highlights' })); // praca lokalna z samym adresem WebSocket
    }
  }, [serverOnline, sendMessage]);

  // Serwer milczy (np. starszy nie zna `highlights` po WebSocket): po tym czasie karty z listy zamiast klipów.
  useEffect(() => {
    if (!serverOnline || serverHighlights !== null) return undefined;
    const timer = setTimeout(() => setServerHighlights(prev => prev ?? []), HIGHLIGHTS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [serverOnline, serverHighlights]);

  function loadMostViewed() {
    if (!serverOnline || mostViewedRequestedRef.current) return;
    mostViewedRequestedRef.current = true;
    pendingTop10Ref.current.push('home:mostViewed');
    sendMessage(JSON.stringify({ header: 'top10', period: 'week', replaysType: 'mostViewed' }));
  }

  // Tylko raz, przy wejściu na stronę.
  useEffect(() => {
    checkParams();
    return () => cancelRatingsFetch({ resetState: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Upuszczanie pliku (B-53): tylko na stronie głównej, gdy nic się nie wczytuje i odtwarzacz jest zamknięty.
  const homeVisible = mainMode === 'home' && !replayActive;
  const segmentModes = visibleModes(modeState);
  const segRacing = segmentModes.includes('racing');
  const segFutsal = segmentModes.includes('futsal');
  const segFootball = segmentModes.includes('football');

  // B-44: dociągamy świeże dane do widocznych kart w panelu „For you” (tylko przy działającym serwerze).
  useEffect(() => {
    if (!SHOW_FOR_YOU_SEGMENT || !serverOnline) return;
    if (segRacing && racingStatus === 'idle') {
      dispatch(requestTracks());
      sendMessage(JSON.stringify({ header: 'tracks' }));
    }
    if (segFutsal && !modeRequestedRef.current.futsal) {
      modeRequestedRef.current.futsal = true;
      pendingTop10Ref.current.push('home:futsal');
      sendMessage(JSON.stringify(listMessage({ ...initialFilters, modes: ['futsal'] }, 'latest')));
    }
    if (segFootball && !modeRequestedRef.current.football) {
      modeRequestedRef.current.football = true;
      pendingTop10Ref.current.push('home:football');
      sendMessage(JSON.stringify(listMessage({ ...initialFilters, modes: ['football'] }, 'latest')));
    }
  }, [serverOnline, segRacing, segFutsal, segFootball, racingStatus, dispatch, sendMessage]);

  const tracksWithLap = sortTracks(racingTracks.filter(t => t.bestLap), 'recent');
  const topTracks = (tracksWithLap.length >= 4 ? tracksWithLap : sortTracks(racingTracks, 'races')).slice(0, 4);
  // B-64: tory z ostatniej wizyty, dopóki serwer nie przyśle listy; każda nowa lista z serwera idzie do zapisu.
  const segmentTracks = racingStatus === 'ready' || topTracks.length > 0 ? topTracks : (savedLists.racing || []);
  const topTracksKey = racingStatus === 'ready' ? topTracks.map(t => t.trackHash + ':' + (t.bestLap ? t.bestLap.ms : '')).join(',') : null;
  useEffect(() => {
    if (SHOW_FOR_YOU_SEGMENT && topTracksKey !== null && SOCKET_URL !== null) saveHomeList(browserStorage(), 'racing', topTracks);
  }, [topTracksKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {/* Strona główna jest zawsze w drzewie: po powrocie ma ten sam stan i przewinięcie. */}
      <div className={'roomlist-view v4-home' + (replayActive || PAGES.includes(mainMode) ? ' is-hidden' : '')}>
        <HomePage
          onFileInput={handleChange}
          offline={!online}
          uploads={uploadsPossible}
          unlisted={unlisted}
          onUnlistedChange={setUnlisted}
          serverState={SOCKET_URL === null ? 'off' : serverStatus.status}
          highlights={highlights}
          highlightClips={serverHighlights}
          onWatchHighlight={item => watchFromHome(item, 'highlight')}
          onOpenReplay={item => watchFromHome(item, 'list')}
          mostViewed={mostViewed}
          onLoadMostViewed={loadMostViewed}
          onShowReplays={showReplays}
          onOpenLink={openLink}
          onOpenApi={() => dispatch(setMainMode('api'))}
          onOpenDiscord={() => dispatch(setMainMode('discord'))}
          onOpenChangelog={() => dispatch(setMainMode('changelog'))}
          segment={SHOW_FOR_YOU_SEGMENT ? (
            <ModeSegment
              modes={segmentModes}
              override={modeState.override}
              historyCount={modeState.history.length}
              serverState={SOCKET_URL === null ? 'off' : serverStatus.status}
              tracks={segmentTracks}
              tracksStatus={racingStatus}
              modeReplays={modeReplays}
              onOverride={changeModeOverride}
              onAction={segmentAction}
              onOpenReplay={item => watchFromHome(item, 'list')}
              onOpenTrack={openTrack}
              onOpenRatings={() => dispatch(setMainMode('ratings'))}
            />
          ) : null}
        />
      </div>
      <DropZone enabled={homeVisible} onFile={handleIncomingFile} />
      {!PAGES.includes(mainMode) && stage === 'downloading' && <Downloading />}
      {!PAGES.includes(mainMode) && stage === 'analyzing' && <LoadingScreen progress={analysisProgress} />}
      {mainMode === 'stats' && (
        <GameStats
          autoStats={autoStats}
          onAutoStatsChange={changeAutoStats}
          replayId={replayId}
          onRetryRatings={() => {
            const req = lastRatingsRequestRef.current;
            if (req) startRatingsFetch(req.target, req.matches);
          }}
        />
      )}
      {mainMode === 'replays' && <ReplaysList />}
      {mainMode === 'racing' && (
        <RacingPage />
      )}
      {mainMode === 'api' && <ApiPage onOpenDiscord={() => dispatch(setMainMode('discord'))} />}
      {mainMode === 'discord' && <DiscordPage />}
      {mainMode === 'changelog' && <ChangelogPage />}
      {mainMode === 'ratings' && <RatingsPage />}
      {mainMode === 'privacy' && <PrivacyPage />}
    </>
  );
}

export default Home;
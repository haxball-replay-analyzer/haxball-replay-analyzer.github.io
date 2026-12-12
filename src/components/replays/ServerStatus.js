import { useEffect, useSyncExternalStore } from "react";

// B-15 (umowa U3): stan serwera powtórek dla listy, zakładki „Racing” i strony głównej.
// Stany: `off` (ta wersja strony nie ma adresu serwera, np. `npm start` bez VITE_HBRA_SOCKET_URL),
// `connecting`, `online`, `offline` (błąd albo zamknięcie połączenia, brak odpowiedzi w czasie, przeglądarka bez sieci).
//
// Źródła stanu, od najpewniejszego:
// 1. `reportServerConnection(readyState)` z Home.js (stan połączenia WebSocket strony, react-use-websocket);
// 2. bez tego: jedno próbne połączenie WebSocket (otwarte i od razu zamknięte), PROBE_TIMEOUT_MS na odpowiedź;
// 3. `reportServerNoAnswer()` / `reportServerAnswer()` z listy i „Racing” (serwer nie odpowiedział na zapytanie).
// Próba startuje dopiero po PROBE_DELAY_MS: gdy Home zgłasza stan, próbnego połączenia nie ma.

const PRODUCTION_SOCKET_URL = 'wss://api.haxball-replay-analyzer.com/ws';
export const PROBE_TIMEOUT_MS = 8000;
const PROBE_DELAY_MS = 1000;

// Ta sama reguła co w Home.js (TD-012, TD-021): VITE_HBRA_SOCKET_URL (adres albo `off`); bez niej build
// łączy się z serwerem produkcyjnym, `npm start` z żadnym.
export function resolveSocketUrl(env) {
  const fromEnv = typeof env?.VITE_HBRA_SOCKET_URL === 'string' ? env.VITE_HBRA_SOCKET_URL.trim() : '';
  const url = fromEnv !== '' ? fromEnv : env?.PROD ? PRODUCTION_SOCKET_URL : 'off';
  return url === 'off' ? null : url;
}

export const SERVER_SOCKET_URL = resolveSocketUrl(import.meta.env);

// ReadyState z react-use-websocket: -1 UNINSTANTIATED, 0 CONNECTING, 1 OPEN, 2 CLOSING, 3 CLOSED.
export function statusFromReadyState(readyState, socketUrl = SERVER_SOCKET_URL) {
  if (socketUrl === null || readyState === -1) return { status: 'off', reason: 'notConfigured' };
  if (readyState === 0) return { status: 'connecting', reason: null };
  if (readyState === 1) return { status: 'online', reason: null };
  return { status: 'offline', reason: 'closed' };
}

let snapshot = SERVER_SOCKET_URL === null
  ? { status: 'off', reason: 'notConfigured', source: 'config' }
  : { status: 'connecting', reason: null, source: 'start' };
const listeners = new Set();
let reported = false; // Home.js zgłasza stan połączenia
let socketClosed = false; // połączenie Home.js zamknięte (react-use-websocket nie łączy się już sam)
let probe = null;
let probeTimer = null;

function setSnapshot(next) {
  if (next.status === snapshot.status && next.reason === snapshot.reason && next.source === snapshot.source) return;
  snapshot = next;
  for (const l of [...listeners]) l();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getServerStatus() {
  return snapshot;
}

// Dla Home.js: `useEffect(() => reportServerConnection(readyState), [readyState])`.
export function reportServerConnection(readyState) {
  if (SERVER_SOCKET_URL === null) return;
  reported = true;
  stopProbe();
  const s = statusFromReadyState(readyState);
  socketClosed = s.status === 'offline';
  setSnapshot({ ...s, source: 'socket' });
}

// Lista albo „Racing” nie dostały odpowiedzi w czasie (np. baza serwera nie działa i serwer milczy).
export function reportServerNoAnswer() {
  if (SERVER_SOCKET_URL === null) return;
  setSnapshot({ status: 'offline', reason: 'noAnswer', source: 'request' });
}

// Odpowiedź przyszła: serwer działa (także po wcześniejszym `noAnswer`).
export function reportServerAnswer() {
  if (SERVER_SOCKET_URL === null) return;
  setSnapshot({ status: 'online', reason: null, source: reported ? 'socket' : 'request' });
}

function stopProbe() {
  if (probeTimer !== null) clearTimeout(probeTimer);
  probeTimer = null;
  if (probe !== null) probe.finish(null);
}

function startProbe() {
  if (SERVER_SOCKET_URL === null || reported || probe !== null || typeof WebSocket === 'undefined') return;
  setSnapshot({ status: 'connecting', reason: null, source: 'probe' });
  let ws;
  try {
    ws = new WebSocket(SERVER_SOCKET_URL);
  } catch {
    setSnapshot({ status: 'offline', reason: 'error', source: 'probe' });
    return;
  }
  const timer = setTimeout(() => current.finish({ status: 'offline', reason: 'timeout' }), PROBE_TIMEOUT_MS);
  const current = {
    finish(result) {
      if (probe !== current) return;
      probe = null;
      clearTimeout(timer);
      ws.onopen = ws.onerror = ws.onclose = null;
      try { ws.close(1000); } catch { /* już zamknięte */ }
      // Odpowiedź serwera na zapytanie (`request`) jest pewniejsza niż próba.
      if (result !== null && !reported && snapshot.source !== 'request') setSnapshot({ ...result, source: 'probe' });
    }
  };
  probe = current;
  ws.onopen = () => current.finish({ status: 'online', reason: null });
  ws.onerror = () => current.finish({ status: 'offline', reason: 'error' });
  ws.onclose = () => current.finish({ status: 'offline', reason: 'closed' });
}

function scheduleProbe(delay) {
  if (SERVER_SOCKET_URL === null || reported || probe !== null || probeTimer !== null) return;
  probeTimer = setTimeout(() => {
    probeTimer = null;
    // W międzyczasie stan przyszedł z innego źródła (np. odpowiedź listy): próba zbędna.
    if (snapshot.source === 'start') startProbe();
  }, delay);
}

// Przycisk „Try again”. Połączenie strony zamknięte na stałe (Home.js zgłosił CLOSED): tylko odświeżenie
// strony łączy ponownie. Inaczej nowa próba.
export function retryServerConnection() {
  if (SERVER_SOCKET_URL === null) return;
  if (reported && socketClosed) {
    window.location.reload();
    return;
  }
  if (reported) {
    // Połączenie strony działa, ale serwer nie odpowiedział: zapytanie ponawia wywołujący (`onRetry`);
    // znów bez odpowiedzi = znów `noAnswer`.
    setSnapshot({ status: 'online', reason: null, source: 'socket' });
    return;
  }
  stopProbe();
  startProbe();
}

let networkListening = false;
function listenToNetwork() {
  if (networkListening || typeof window === 'undefined') return;
  networkListening = true;
  window.addEventListener('offline', () => {
    if (SERVER_SOCKET_URL !== null) setSnapshot({ status: 'offline', reason: 'network', source: 'network' });
  });
  window.addEventListener('online', () => {
    if (SERVER_SOCKET_URL === null) return;
    if (reported) setSnapshot({ ...statusFromReadyState(socketClosed ? 3 : 0), source: 'socket' });
    else {
      stopProbe();
      startProbe();
    }
  });
}

// Hak dla listy, „Racing” i strony głównej (DOM: „Highlights” tylko przy `online`).
// Zwraca { status, reason, online, retry }.
export function useServerStatus() {
  const s = useSyncExternalStore(subscribe, getServerStatus, getServerStatus);
  useEffect(() => {
    listenToNetwork();
    if (snapshot.source === 'start') scheduleProbe(PROBE_DELAY_MS);
  }, []);
  return { status: s.status, reason: s.reason, online: s.status === 'online', retry: retryServerConnection };
}

const REASON_TEXT = {
  timeout: 'No answer within ' + PROBE_TIMEOUT_MS / 1000 + ' seconds.',
  noAnswer: 'The server did not answer the last request.',
  network: 'Your browser is offline.',
  closed: 'The connection was closed.',
  error: 'Could not connect.'
};

// Tekst dla stanu (też do testów i do strony głównej).
export function serverStatusText(status, reason) {
  if (status === 'online') return { title: 'Replay server online', detail: '' };
  if (status === 'connecting') return { title: 'Connecting to the replay server…', detail: '' };
  if (status === 'off') {
    return {
      title: 'Replay server is not connected',
      detail: 'This version of the page runs without the replay server. You can still open replay files from your computer.'
    };
  }
  return {
    title: 'Replay server is offline',
    detail: (REASON_TEXT[reason] ? REASON_TEXT[reason] + ' ' : '') +
      'Public replays and racing records are unavailable for now. You can still open replay files from your computer.'
  };
}

// `variant="badge"`: mała etykieta z kropką (zawsze widoczna). `variant="banner"` (domyślnie): pasek z opisem
// i „Try again”, tylko gdy serwer nie działa (`showOnline` pokazuje też stan „online”).
// `onRetry`: dodatkowo po „Try again” (np. ponowne zapytanie listy).
function ServerStatus({ variant = 'banner', showOnline = false, onRetry }) {
  const { status, reason, retry } = useServerStatus();
  const text = serverStatusText(status, reason);

  if (variant === 'badge') {
    return (
      <span className={'serverBadge serverBadge--' + status} role="status" title={text.detail || text.title}>
        <span className="serverDot" aria-hidden="true"></span>
        {status === 'online' ? 'Server online' : status === 'connecting' ? 'Connecting…' : status === 'off' ? 'No server' : 'Server offline'}
      </span>
    );
  }

  if (status === 'online' && !showOnline) return null;
  const canRetry = status === 'offline';
  return (
    <div className={'serverStatus serverStatus--' + status} role="status" aria-live="polite">
      <span className="serverDot" aria-hidden="true"></span>
      <div className="serverStatusText">
        <strong>{text.title}</strong>
        {text.detail && <span>{text.detail}</span>}
      </div>
      {canRetry && (
        <button className="ghostButton" onClick={() => { retry(); if (onRetry) onRetry(); }}>Try again</button>
      )}
    </div>
  );
}

export default ServerStatus;

// Analiza powtórki bez odtwarzacza i bez DOM (kod HBRA, MIT).
import { F, Jb, Kb, SUPPORTED_REPLAY_VERSIONS, fa, kc, m, q, setInflateBudget } from './haxball.js';
import { createFootballStats, parseTime, STATS_VERSION } from './stats/football.js';

// Nagłówek pliku .hbr2 (big endian): "HBR2", wersja, długość w tickach.
function readReplayHeader(data) {
  var dv = new DataView(data.buffer, data.byteOffset, data.byteLength),
    magic = dv.getUint32(0);
  return {
    magic: '0x' + magic.toString(16) + ' (' + String.fromCharCode(data[0], data[1], data[2], data[3]) + ')',
    version: dv.getUint32(4),
    totalFrames: dv.getUint32(8),
    bytes: data.length
  }
}

// TD-067: plik powtórki zaczyna się od "HBR2" i ma pełny nagłówek (12 bajtów). Inny plik (np. tekst)
// dawał wcześniej przypadkową długość z bajtów 8–11, czyli zwykle 'replay_too_long'.
//   bytes: ArrayBuffer / Uint8Array
function isReplayFile(bytes) {
  var d = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return d.length >= 12 && 0x48 === d[0] && 0x42 === d[1] && 0x52 === d[2] && 0x32 === d[3]
}

function notAReplay() {
  var e = new Error('Not a HaxBall replay: no HBR2 header');
  e.code = 'not_a_replay';
  return e
}

// Domyślne limity (TD-042, TD-043) z dużym zapasem dla strony: prawdziwe powtórki mają do ok.
// 300 tys. ticków (1 h 22 min) i do ok. 5 MB po rozpakowaniu (stopień kompresji do 5,4).
// Serwer API poda ostrzejsze (plan API: 500 tys. ticków, 50 MB). Infinity = bez limitu.
var DEFAULT_LIMITS = {
  maxTicks: 12 * 60 * 60 * 60, // 12 h gry przy 60 tickach na sekundę = 2 592 000
  maxInflatedBytes: 128 * 1024 * 1024 // suma wszystkich rozpakowań w jednej analizie
};

function discPos(d) {
  return d && d.a ? [d.a.x, d.a.y] : null
}

// Zamienia błędy wewnętrzne HaxBalla (q/Kb lub błędy dekodowania strumienia) na stabilne kody błędów.
// Dla Kb zachowuje `e instanceof q && e.Ta instanceof Kb && e.Ta.Id`, by UI HBRA działało bez zmian.
function normalizeDecoderError(e, maxInflatedBytes) {
  if (e && 'replay_too_large' === e.code) {
    e.limit = maxInflatedBytes;
    return e;
  }
  if (e && ('not_a_replay' === e.code || 'replay_too_long' === e.code || 'unsupported_version' === e.code || 'corrupt_replay' === e.code)) {
    return e;
  }
  if (e instanceof q && e.Ta instanceof Kb) {
    e.code = 'unsupported_version';
    e.version = e.Ta.Id;
    e.message = 'Unsupported replay version: ' + e.Ta.Id;
    e.Ta.code = 'unsupported_version';
    e.Ta.version = e.Ta.Id;
    return e;
  }
  var msg = e && e.message ? e.message : (e instanceof q && null != e.Ta ? String(e.Ta) : String(e));
  var err = new Error('Corrupt HaxBall replay: ' + msg);
  err.code = 'corrupt_replay';
  err.cause = e;
  return err;
}

// Analiza powtórki bez odtwarzacza i bez DOM: dekodowanie, symulacja tick po ticku (pętla z Jb.C bez
// czasu rzeczywistego) i statystyki piłkarskie (createFootballStats).
//   bytes: ArrayBuffer / Uint8Array z plikiem .hbr2
//   options.simulate (domyślnie true): false = tylko nagłówek, znaczniki i zdarzenia
//   options.positionsEvery: co ile ticków zapisać pozycje piłki i graczy (0 = wcale)
//   options.collectPlayerPos (domyślnie true): false pomija zbieranie tablic playerPos (oszczędność RAM)
//   options.xgFeatures (domyślnie false): strzały z surowymi cechami modelu xG (shots[k].xgFeatures, B-21)
//   options.collectors: dodatkowi słuchacze pokoju, np. inne statystyki: { attach(room, rep), detach(),
//     onEvent(event, tick, room), onTick(tick, room, rep) }; rep = czytnik powtórki (Jb), tylko do odczytu
//   options.onProgress(ułamek), options.progressEvery (ticki, domyślnie 6000); ostatni raport to 1
//   options.maxTicks: limit długości z nagłówka (domyślnie 12 h gry); przy simulate przekroczony
//     limit = Error z code 'replay_too_long' jeszcze przed rozpakowaniem (TD-042)
//   options.maxInflatedBytes: limit bajtów po rozpakowaniu, suma zdarzeń i stadionów (domyślnie
//     128 MiB); przekroczony = Error z code 'replay_too_large' (TD-043)
//   Błąd limitu ma pola code, limit i (przy 'replay_too_long') value.
// Plik bez nagłówka HBR2 (np. tekst): Error z code 'not_a_replay' (TD-067), także w createReplay.
// Nieobsługiwana wersja (poza SUPPORTED_REPLAY_VERSIONS: 1, 2, 3): q z Kb i code 'unsupported_version' (+ pole version).
// Uszkodzony strumień lub stan powtórki: Error z code 'corrupt_replay'.
export function createReplay(bytes, options) {
  options = options || {};
  var maxInflatedBytes = null != options.maxInflatedBytes ? options.maxInflatedBytes : DEFAULT_LIMITS.maxInflatedBytes,
    oldBudget = setInflateBudget(maxInflatedBytes);
  try {
    kc.fj();
    if (!isReplayFile(bytes)) throw notAReplay();
    return new Jb(new Uint8Array(bytes), new fa)
  } catch (e) {
    throw normalizeDecoderError(e, maxInflatedBytes)
  } finally {
    setInflateBudget(oldBudget)
  }
}

export function analyzeReplay(bytes, options) {
  options = options || {};
  var maxInflatedBytes = null != options.maxInflatedBytes ? options.maxInflatedBytes : DEFAULT_LIMITS.maxInflatedBytes,
    oldBudget = setInflateBudget(maxInflatedBytes);
  try {
    return analyze(bytes, options)
  } catch (e) {
    // limit rozpakowania rzuca kod HaxBalla (haxball.js), który nie zna wartości limitu
    throw normalizeDecoderError(e, maxInflatedBytes)
  } finally {
    setInflateBudget(oldBudget) // odtwarzacz (src/game2.js) rozpakowuje bez limitu
  }
}

function analyze(bytes, options) {
  var simulate = false !== options.simulate,
    positionsEvery = options.positionsEvery || 0,
    collectPlayerPos = false !== options.collectPlayerPos,
    collectors = options.collectors || [],
    onProgress = options.onProgress,
    progressEvery = options.progressEvery || 6000;
  kc.fj();
  var data = new Uint8Array(bytes); // Jb czyta data.buffer od początku, więc kopia albo widok całego bufora
  if (!isReplayFile(data)) throw notAReplay(); // przed limitem długości: nagłówek innego pliku to śmieci
  var header = readReplayHeader(data),
    maxTicks = null != options.maxTicks ? options.maxTicks : DEFAULT_LIMITS.maxTicks;
  if (simulate && header.totalFrames > maxTicks) {
    var tooLong = new Error('Replay too long: ' + header.totalFrames + ' ticks, limit ' + maxTicks);
    tooLong.code = 'replay_too_long';
    tooLong.limit = maxTicks;
    tooLong.value = header.totalFrames;
    throw tooLong
  }
  // konstruktor: magic, wersja (1..3), inflate, znaczniki (v2+), stan początkowy
  var rep = new Jb(data, new fa);
  var st = rep.T;
  // zdarzenia: kopia czytnika, żeby nie przesunąć rep
  var L = rep.Lc,
    L2 = new F(new DataView(L.o.buffer, L.o.byteOffset, L.o.byteLength), !1);
  L2.a = L.a;
  var events = 0,
    eventsByClass = {};
  function countEvent(ev) {
    var name = ev.f && ev.f.name || '?'; // nazwa klasy po minifikacji (np. Ga); w buildzie strony inna
    eventsByClass[name] = (eventsByClass[name] || 0) + 1;
    events++
  }
  // TD-070: konstruktor Jb (ui → Dl) przeczytał już pierwsze zdarzenie do rep.gg, a kopia czytnika
  // zaczyna za nim
  null != rep.gg && countEvent(rep.gg);
  while (0 < L2.o.byteLength - L2.a) {
    L2.Ab();
    L2.Ob();
    countEvent(m.fh(L2, rep.replayVersion))
  }
  var result = {
    header: header,
    totalFrames: rep.mf,
    markers: rep.Vk.map(function (k) { return { mj: k.mj, kind: k.kind } }),
    initialState: { stadium: st.S ? st.S.w : null, players: st.I ? st.I.length : null },
    events: events,
    eventsByClass: eventsByClass
  };
  if (!simulate) return result;

  var t1 = performance.now(),
    steps = 0,
    target = rep.mf,
    stats = createFootballStats({ collectPlayerPos: collectPlayerPos, replay: rep, xgFeatures: !!options.xgFeatures });
  stats.attach(rep.T);
  var eventCollectors = [],
    tickCollectors = [],
    attachedCollectors = [];
  var positions = [];
  try {
    for (var i = 0; i < collectors.length; i++) {
      if (collectors[i].attach) {
        collectors[i].attach(rep.T, rep);
        attachedCollectors.push(collectors[i]);
      }
      'function' === typeof collectors[i].onEvent && eventCollectors.push(collectors[i]);
      'function' === typeof collectors[i].onTick && tickCollectors.push(collectors[i]);
    }
    // czas gola: statystyki go nie zapisują, więc sprawdzamy, kiedy przybywa goli w bieżącym meczu;
    // kluczowany po obiekcie meczu, żeby usunięcie pustego kolejnego meczu (match.splice w football.js)
    // nie zerowało licznika na poprzednim meczu i nie dublowało goli.
    var goalTimes = [],
      seenGoalsByMatch = new WeakMap();
    function watchGoals() {
      var match = stats.rawMatch; // bez syncPlayers: tylko liczba meczów i goli
      var idx = match.length - 1;
      var cur = match[idx];
      if (!cur) return;
      var seen = seenGoalsByMatch.get(cur) || 0;
      for (; cur.goals.length > seen; seen++) {
        goalTimes.push({ match: idx, goal: seen, replayTick: rep.Y, gameTicks: cur.gameTicks, time: parseTime(cur.gameTicks) });
      }
      seenGoalsByMatch.set(cur, seen);
    }
    while (rep.Y < target) {
      for (; null != rep.gg && rep.hg == rep.Y;) {
        var e = rep.gg;
        e.apply(rep.T);
        for (var ecIdx = 0; ecIdx < eventCollectors.length; ecIdx++) eventCollectors[ecIdx].onEvent(e, rep.Y, rep.T);
        null != rep.fc && rep.fc(e);
        rep.Dl();
        watchGoals()
      }
      rep.Y++;
      rep.T.C(1);
      for (var tcIdx = 0; tcIdx < tickCollectors.length; tcIdx++) tickCollectors[tcIdx].onTick(rep.Y, rep.T, rep);
      steps++;
      watchGoals();
      if (positionsEvery && 0 === rep.Y % positionsEvery) {
        var game = rep.T.K, // trwająca gra (null poza meczem); piłka to pierwszy dysk
          players = [];
        for (var j = 0, ps = rep.T.I; j < ps.length; j++) ps[j].H && players.push([ps[j].V, ps[j].H.a.x, ps[j].H.a.y]);
        positions.push({ tick: rep.Y, ball: game && game.ta && game.ta.F ? discPos(game.ta.F[0]) : null, players: players })
      }
      onProgress && 0 === steps % progressEvery && onProgress(rep.Y / target)
    }
    stats.finish(); // timeline, passNetwork, heatmapGrid (U2), xG (B-21)
    // koniec symulacji = 1; raport co progressEvery ticków zwykle kończy się niżej (wyścig: 98%, TD-041)
    onProgress && 0 !== steps % progressEvery && onProgress(1);
  } finally {
    for (var dcIdx = attachedCollectors.length - 1; dcIdx >= 0; dcIdx--) {
      attachedCollectors[dcIdx].detach && attachedCollectors[dcIdx].detach();
    }
    stats.detach();
  }
  result.ticks = steps;
  result.statsVersion = STATS_VERSION; // wersja definicji statystyk (football.js, TD-049)
  result.simulateMs = performance.now() - t1;
  result.matches = stats.match;
  result.goalTimes = goalTimes;
  result.positions = positionsEvery ? positions : void 0;
  result.playersAtEnd = rep.T.I.map(function (p) { return { id: p.V, team: p.ea && p.ea.$ } });
  result.playerList = stats.playerList; // nicki w kolejności, w jakiej indeksują player[] i playerPos
  result.playerPos = collectPlayerPos ? stats.playerPos : void 0; // [mecz][indeks w playerList] = [{x, y}] co tick meczu (heatmapy)
  // wejścia graczy w kolejności (z powtórzeniami): lista "Player To Follow" w odtwarzaczu
  // (kamera szuka gracza po id w bieżącym pokoju; indeks z tej listy nie pasuje do pokoju, TD-034)
  result.playerEntries = stats.players.map(function (p) { return { id: p.V, name: p.w } });
  return result
}

export { readReplayHeader, isReplayFile, DEFAULT_LIMITS, SUPPORTED_REPLAY_VERSIONS };

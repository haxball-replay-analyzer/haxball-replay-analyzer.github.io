// Kolektor statystyk wyścigowych HBRA (MIT): auto-detekcja, sesje race/quali/solo,
// czasy okrążeń z bezpiecznikiem anty-cofania, teleporty ob i flaga botModified.
// Bez DOM i bez modułów Node (ES2022).

import { Ga, addRoomListener, ob, removeRoomListener } from '../haxball.js';
import {
  TrackLine,
  crossesFinishLine,
  detectFinishLine,
  extractStadiumData,
  findLap,
  hashPlayerPhysics,
  hashTrackGeometry,
  regularGrid,
  resampleClosed,
  smoothClosed
} from './raceGeometry.js';

const TICKS_PER_SEC = 60;
const DEFAULT_MIN_LAP_SEC = 8;
const DEFAULT_PROGRESS_EVERY = 10;
const DEFAULT_TELEPORT_DIST = 120;
const MIN_PART_TICKS = 15 * TICKS_PER_SEC;
const MIN_SESSION_TICKS = 5 * TICKS_PER_SEC;
// TD-072: mecze piłkarskie (mapa z 2+ bramkami, gol albo kopnięcie w tej grze) przez co najmniej taką część
// aktywnego czasu gry wybranej jako tor znaczą, że to sesja piłkarska z mapą treningową, nie wyścig.
const FOOTBALL_SHARE_NOT_RACE = 0.5;
// TD-072: kierowca „gra piłką”, gdy kopnął w grze toru co najmniej tyle razy; gdy gra piłką co najmniej
// taka część kierowców (także jedyny gracz), gra nie jest wyścigiem (trening na mapie bez bramek).
const MIN_KICKS_PLAYING_BALL = 5;
const BALL_PLAYERS_SHARE_NOT_RACE = 0.5;
// Pętla z ruchu gracza jest torem tylko, gdy auta nią jeżdżą: przy niej (do LINE_NEAR_DIST) przebywają co najmniej
// LINE_MIN_NEAR drogi, a droga w jej kierunku (ze znakiem) to co najmniej LINE_MIN_ALONG całej drogi. Na torach
// z korpusu oba udziały są bliskie 1, na treningach, minigrach i skoczniach ruch idzie we wszystkie strony.
const LINE_NEAR_DIST = 120;
const LINE_MIN_NEAR = 0.7;
const LINE_MIN_ALONG = 0.6;
const LINE_FOLLOW_SAMPLES = 3000;
// Gdy pierwsza pętla odpada, szukamy wśród pozostałych: najlepsza z kilku prób musi spełnić ostrzejszy próg.
const LINE_MIN_ALONG_OTHER = 0.75;
const LINE_ALONG_TIE = 0.05;
const MAX_OTHER_LAPS = 60;
const MAX_OTHER_LAPS_PER_DRIVER = 5;
// Ostatnia próba, gdy w żadnej grze nie ma linii toru: pętle od gęstszych punktów startu (co 1 s), każda długość
// raz na kierowcę (różnica czasu ponad LAP_SAME_SEC_SHARE).
const LAST_TRY_START_STEP_SEC = 1;
const LAP_SAME_SEC_SHARE = 0.03;
// Tor z przeszkodami i cofaniem auta po błędzie: jazda idzie we wszystkie strony, ale bot pokoju ogłasza czasy
// okrążeń. Taka pętla jest torem, gdy ogłoszeń i ważnych okrążeń jest co najmniej tyle.
const MIN_BOT_LAP_TIMES = 3;
const MIN_LAPS_WITH_BOT = 3;
// Okrążenie to co najmniej taka część typowej drogi okrążenia (lapPathReference) przejechana przez auto: na torach
// z korpusu prawdziwe mają >= 0.88, a skróty do 0.873 (fałszywe rekordy z archiwum HaxRacing i z Oschersleben przy
// progu 0.82). Krótszy przejazd nie jest ważny. Przy małej liczbie okrążeń medianę zawyżają zjazdy do boksu, więc
// wtedy próg jest łagodniejszy.
const LAP_MIN_PATH_SHARE = 0.88;
const LAP_MIN_PATH_SHARE_FEW_LAPS = 0.82;
const MIN_LAPS_FOR_STRICT_PATH = 5;
const MIN_LAPS_FOR_PATH_MEDIAN = 3;
// B-57: wykrywanie botów-klientów po bezwzględnych progach zmian kierunków (input & 15, bez bitu strzału 16):
// jednoczesne przełączenia >= 2 bitów w 1 ticku (16,7 ms) lub nadludzkie utrzymane tempo zmian.
const BOT_MIN_ACTIVE_TICKS = 20 * TICKS_PER_SEC;
const BOT_MIN_DIR_CHANGES = 40;
const BOT_MULTI_BIT_SHARE = 0.15;
// B-41: ingerencja bota pokoju w auto (botModifiedLap): różnica prędkości ponad zaokrąglenie i końcówka okrążenia,
// w której zmiana cech zderzeń nic nie znaczy (w korpusie bot oznacza auto do 23 ticków przed metą).
const BOT_SPEED_EPS = 0.001;
const BOT_FINISH_TICKS = 30;
const BOT_SUPERHUMAN_RATE = 1200;
const BOT_MAX_MISSED_ACTIVE_TICKS = 5;
const BOT_CHAT_REGEX = /\b(new\s+best\s+lap|best\s+lap|lap\s+time|personal\s+best|pb)\b|\blap\s*#?\d+\b/i;
const BOT_TIME_REGEX = /\b\d+:\d{2}\.\d{2,3}\b|\b\d{1,3}\.\d{3}\b/;

function growInt32(arr, len) {
  if (len < arr.length) return arr;
  const next = new Int32Array(arr.length * 2);
  next.set(arr);
  return next;
}

function growFloat64(arr, len) {
  if (len < arr.length) return arr;
  const next = new Float64Array(arr.length * 2);
  next.set(arr);
  return next;
}

function growFloat32(arr, len) {
  if (len < arr.length) return arr;
  const next = new Float32Array(arr.length * 2);
  next.set(arr);
  return next;
}

function createTrajectory(initialCap = 2048) {
  return {
    len: 0,
    ticks: new Int32Array(initialCap),
    x: new Float64Array(initialCap),
    y: new Float64Array(initialCap),
    vx: new Float32Array(initialCap),
    vy: new Float32Array(initialCap)
  };
}

function pushSample(traj, tick, x, y, vx, vy) {
  const i = traj.len;
  traj.ticks = growInt32(traj.ticks, i);
  traj.x = growFloat64(traj.x, i);
  traj.y = growFloat64(traj.y, i);
  traj.vx = growFloat32(traj.vx, i);
  traj.vy = growFloat32(traj.vy, i);
  traj.ticks[i] = tick;
  traj.x[i] = x;
  traj.y[i] = y;
  traj.vx[i] = vx;
  traj.vy[i] = vy;
  traj.len = i + 1;
}

function growUint8(arr, len) {
  if (len < arr.length) return arr;
  const next = new Uint8Array(arr.length * 2);
  next.set(arr);
  return next;
}

function popcount4(x) {
  let c = 0;
  for (let b = 1; b <= 8; b <<= 1) if (x & b) c++;
  return c;
}

function createDirInputs(initialCap = 256) {
  return {
    len: 0,
    ticks: new Int32Array(initialCap),
    dirs: new Uint8Array(initialCap),
    prevDir: -1
  };
}

function pushDirInput(rec, tick, dir) {
  const i = rec.len;
  rec.ticks = growInt32(rec.ticks, i);
  rec.dirs = growUint8(rec.dirs, i);
  rec.ticks[i] = tick;
  rec.dirs[i] = dir;
  rec.len = i + 1;
}

function pointInBox(x, y, box) {
  if (!box) return false;
  return x >= box.x1 && x <= box.x2 && y >= box.y1 && y <= box.y2;
}

function lowerBound(arr, len, target) {
  let lo = 0;
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function hasIntervalOverlap(intervals, startTick, endTick) {
  if (!intervals || intervals.length === 0) return false;
  let lo = 0;
  let hi = intervals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const iv = intervals[mid];
    if (iv[1] < startTick) lo = mid + 1;
    else if (iv[0] > endTick) hi = mid - 1;
    else return true;
  }
  return false;
}

// Dopisuje tick do rosnącej listy przedziałów [od, do].
function pushTickInterval(intervals, tick) {
  const last = intervals.length > 0 ? intervals[intervals.length - 1] : null;
  if (last && tick <= last[1] + 1) last[1] = Math.max(last[1], tick);
  else intervals.push([tick, tick]);
}

function pausedTicksBetween(pauseIntervals, tA, tB) {
  if (!pauseIntervals || pauseIntervals.length === 0 || tB <= tA) return 0;
  let sum = 0;
  for (let i = 0; i < pauseIntervals.length; i++) {
    const ps = pauseIntervals[i][0];
    const peEnd = pauseIntervals[i][1] + 1;
    if (peEnd <= tA) continue;
    if (ps >= tB) break;
    const from = tA > ps ? tA : ps;
    const to = tB < peEnd ? tB : peEnd;
    if (to > from) sum += to - from;
  }
  return sum;
}

function activeTicksBetween(pauseIntervals, tA, tB) {
  if (tB <= tA) return 0;
  const active = (tB - tA) - pausedTicksBetween(pauseIntervals, tA, tB);
  return active > 0 ? active : 0;
}

function findGridSnapshotTick(drivers, startTick, greenTick) {
  if (drivers.length < 2 || greenTick <= startTick) return startTick;
  const minTk = Math.max(startTick, greenTick - 60);
  const cursors = drivers.map((d) => {
    const idx = lowerBound(d.traj.ticks, d.toIdx + 1, greenTick);
    return idx <= d.toIdx ? idx : d.toIdx;
  });
  for (let tk = greenTick; tk >= minTk; tk--) {
    let present = 0;
    let still = 0;
    for (let k = 0; k < drivers.length; k++) {
      const d = drivers[k];
      while (cursors[k] > d.fromIdx && d.traj.ticks[cursors[k]] > tk) cursors[k]--;
      if (d.traj.ticks[cursors[k]] === tk) {
        present++;
        if (Math.hypot(d.traj.vx[cursors[k]], d.traj.vy[cursors[k]]) < 0.5) still++;
      }
    }
    if (present >= 2 && still >= Math.ceil(present * 0.7)) return tk;
  }
  return Math.max(startTick, greenTick - 1);
}

function lookupKnownTrack(knownTracks, geometryHash) {
  if (!knownTracks || !geometryHash) return null;
  if (knownTracks instanceof Map) return knownTracks.get(geometryHash) || null;
  if (Array.isArray(knownTracks)) return knownTracks.find((t) => t && t.geometryHash === geometryHash) || null;
  if (typeof knownTracks === 'object') return knownTracks[geometryHash] || null;
  return null;
}

// Czy mapa ma ściany zatrzymujące auto (`permanentWalls`, bez barier startowych). Bez nich mapa nie jest torem.
function hasCarWalls(stadiumData) {
  return Boolean(stadiumData && Array.isArray(stadiumData.permanentWalls) && stadiumData.permanentWalls.length > 0);
}

function isSameTrackGame(game, mainName, mainGeometryHash, trackLine) {
  if (!game) return false;
  if (mainGeometryHash && game.geometryHash === mainGeometryHash) return true;
  const sd = game.stadiumData;
  if (!sd || !mainName || sd.name !== mainName) return false;
  if (sd.goalsCount >= 2) return false;
  if (!trackLine || !game.trajectories || game.trajectories.size === 0) return true;
  const dists = [];
  for (const traj of game.trajectories.values()) {
    if (traj.len === 0) continue;
    const step = Math.max(1, Math.floor(traj.len / 6));
    for (let i = 0; i < traj.len && dists.length < 24; i += step) {
      dists.push(trackLine.project(traj.x[i], traj.y[i]).dist);
    }
    if (dists.length >= 24) break;
  }
  if (dists.length === 0) return true;
  dists.sort((a, b) => a - b);
  const median = dists[Math.floor(dists.length / 2)];
  return median <= 250;
}

/**
 * Tworzy kolektor statystyk wyścigowych do przekazania w `analyzeReplay(..., { collectors: [race] })`.
 * @param {object} [options]
 * @param {Map|Array|object} [options.knownTracks] Katalog znanych torów po `geometryHash`
 * @param {number} [options.minLapSec=8] Minimalny czas ważnego okrążenia (w sekundach)
 * @param {number} [options.progressSampleEvery=6] Co ile ticków rzutować pozycję na `TrackLine`
 * @param {number} [options.teleportDist=120] Próg skoku pozycji w 1 ticku unieważniający okrążenie
 */
export function createRaceStats(options = {}) {
  const knownTracks = options.knownTracks || null;
  const minLapSec = options.minLapSec != null ? options.minLapSec : DEFAULT_MIN_LAP_SEC;
  const progressEvery = options.progressSampleEvery != null ? options.progressSampleEvery : DEFAULT_PROGRESS_EVERY;
  const teleportDist = options.teleportDist != null ? options.teleportDist : DEFAULT_TELEPORT_DIST;

  let room = null;
  let tickNow = 0;
  let result = null;

  const labels = new Map(); // player.V -> driverKey
  const driverMeta = new Map(); // driverKey -> { driverKey, nation }
  const activeTeams = new Set(); // 1 = red, 2 = blue
  let goalsScored = 0;
  let kicksCount = 0;
  let botChatSignals = 0;
  let botLapTimes = 0; // ogłoszenia z czasem okrążenia („Lap: 12.529”)
  let minValidLaps = 0; // linia z ostatniej próby (buildTrackLineFromGame): bez tylu ważnych okrążeń to nie tor

  const games = [];
  let curGame = null;
  let lastSeenStadium = null;
  let lastSeenStadiumData = null;
  let lineFollow = null; // { near, along } ostatnio sprawdzonej pętli (measureLineFollow)

  // Globalne zdarzenia ob (teleporty i modyfikacje fizyki) indeksowane per driverKey
  const obTeleportsByDriver = new Map();
  // Ingerencja bota pokoju w auto (B-41, `botModified`): liczy się stan dysku inny niż `playerPhysics` mapy, a nie samo
  // zdarzenie ob (bot często zapisuje tę samą wartość). driverKey -> { motion: [[od, do]], contact: [[od, do]] }:
  // motion = grawitacja albo prędkość ustawiona przez bota, contact = promień, odbicie, masa.
  // Tłumienie pomijamy: silnik co tick wpisuje wartość z mapy, więc ob go nie zmienia (inna = wciśnięte kopnięcie).
  // Grupę kolizji (cGroup) też: to zwykły tryb kwalifikacji bez zderzeń między autami, dla wszystkich w pokoju.
  const interferenceByDriver = new Map();
  const obTeleportTicks = []; // [tick, driverKey]

  function driverLabel(pl) {
    const existing = labels.get(pl.V);
    if (existing !== undefined) return existing;
    const taken = new Set();
    const list = room && Array.isArray(room.I) ? room.I : [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].V !== pl.V && labels.has(list[i].V)) taken.add(labels.get(list[i].V));
    }
    const base = pl.w || 'Player';
    let name = base;
    for (let n = 2; taken.has(name); n++) name = base + ' (' + n + ')';
    labels.set(pl.V, name);
    if (!driverMeta.has(name)) {
      driverMeta.set(name, { driverKey: name, nation: pl.Kd || null });
    }
    return name;
  }

  function seeStadium(S) {
    if (!S) return null;
    if (S !== lastSeenStadium) {
      lastSeenStadium = S;
      lastSeenStadiumData = extractStadiumData(S);
    }
    return lastSeenStadiumData;
  }

  function startGame(tick, r) {
    if (curGame) return;
    const st = (r.K && r.K.S) || r.S || lastSeenStadium;
    const stData = seeStadium(st);
    const geomHash = stData ? hashTrackGeometry(stData) : '';
    curGame = {
      startTick: tick,
      endTick: tick,
      stadiumObj: st,
      stadiumData: stData,
      geometryHash: geomHash,
      physicsHash: stData ? hashPlayerPhysics(stData) : '',
      isKnownTrack: Boolean(lookupKnownTrack(knownTracks, geomHash)),
      trajectories: new Map(), // driverKey -> trajectory
      dirInputs: new Map(), // driverKey -> { len, ticks, dirs, prevDir }
      lastPos: new Map(), // driverKey -> { tick, x, y }
      pauseIntervals: [],
      curPause: null,
      goals: 0, // TD-072: gole i kopnięcia w tej grze, kopnięcia na gracza (player.V -> liczba)
      kicks: 0,
      kickers: new Map()
    };
    games.push(curGame);
  }

  function stopGame(tick) {
    if (!curGame) return;
    curGame.endTick = tick;
    curGame = null;
  }

  function checkBotSignal(text) {
    if (typeof text !== 'string' || !text) return;
    const lapTime = /\blap\b/i.test(text) && BOT_TIME_REGEX.test(text);
    if (lapTime) botLapTimes++;
    if (lapTime || BOT_CHAT_REGEX.test(text)) botChatSignals++;
  }

  const roomHandlers = {
    Ki: function () {
      startGame(tickNow, room);
    },
    vf: function () {
      stopGame(tickNow);
    },
    Ii: function (_player, stadium) {
      seeStadium(stadium);
    },
    Ni: function () {
      goalsScored++;
      if (curGame) curGame.goals++;
    },
    ji: function (pl) {
      kicksCount++;
      if (curGame) {
        curGame.kicks++;
        if (pl) curGame.kickers.set(pl.V, (curGame.kickers.get(pl.V) || 0) + 1);
      }
    },
    tl: function (pl) {
      if (pl) {
        driverLabel(pl);
        if (pl.ea && (pl.ea.$ === 1 || pl.ea.$ === 2)) activeTeams.add(pl.ea.$);
      }
    },
    xl: function (_admin, pl, team) {
      if (pl) driverLabel(pl);
      if (team && (team.$ === 1 || team.$ === 2)) activeTeams.add(team.$);
    },
    Vl: function (text) {
      checkBotSignal(text);
    },
    rl: function (_pl, text) {
      checkBotSignal(text);
    }
  };

  function resolveObPlayer(e, r) {
    if (e.Sm) return typeof r.na === 'function' ? r.na(e.ze) : (r.I || []).find((p) => p.V === e.ze) || null;
    if (r.K && r.K.ta && Array.isArray(r.K.ta.F)) {
      const disc = r.K.ta.F[e.ze];
      if (!disc || !Array.isArray(r.I)) return null;
      for (let i = 0; i < r.I.length; i++) {
        if (r.I[i].H === disc) return r.I[i];
      }
    }
    return null;
  }

  function onEvent(e, tick, r) {
    tickNow = tick;
    if (!e) return;
    if (e.f === Ga) {
      if (!curGame || !r.K || r.K.Oa > 0) return;
      if (curGame.stadiumData && curGame.stadiumData.goalsCount >= 2 && !curGame.isKnownTrack && (goalsScored > 0 || kicksCount > 0)) {
        return;
      }
      const pl = typeof r.na === 'function' ? r.na(e.P) : (r.I || []).find((p) => p.V === e.P) || null;
      if (!pl || !pl.H) return;
      const key = driverLabel(pl);
      const dir = e.input & 15;
      let rec = curGame.dirInputs.get(key);
      if (!rec) {
        rec = createDirInputs();
        curGame.dirInputs.set(key, rec);
      }
      if (rec.prevDir === -1) {
        rec.prevDir = dir;
        return;
      }
      if (dir !== rec.prevDir) {
        rec.prevDir = dir;
        pushDirInput(rec, tick, dir);
      }
      return;
    }
    if (e.f !== ob) return;
    const pl = resolveObPlayer(e, r);
    if (!pl) return;
    const key = driverLabel(pl);
    const ka = e.Ka;
    if (ka && (ka[0] != null || ka[1] != null)) {
      let arr = obTeleportsByDriver.get(key);
      if (!arr) {
        arr = [];
        obTeleportsByDriver.set(key, arr);
      }
      arr.push(tick);
      obTeleportTicks.push([tick, key]);
    }
    // Prędkość inna niż przed zdarzeniem; działa od kroku fizyki, który kończy się w ticku + 1.
    if (ka && (ka[2] != null || ka[3] != null) && curGame) {
      const traj = curGame.trajectories.get(key);
      const i = traj ? traj.len - 1 : -1;
      if (i >= 0 && traj.ticks[i] >= tick - 1 &&
        ((ka[2] != null && Math.abs(ka[2] - traj.vx[i]) > BOT_SPEED_EPS) || (ka[3] != null && Math.abs(ka[3] - traj.vy[i]) > BOT_SPEED_EPS))) {
        pushTickInterval(interferenceOf(key).motion, tick + 1);
      }
    }
  }

  function interferenceOf(key) {
    let rec = interferenceByDriver.get(key);
    if (!rec) {
      rec = { motion: [], contact: [] };
      interferenceByDriver.set(key, rec);
    }
    return rec;
  }

  // Stan dysku gracza wobec `playerPhysics` mapy w tym ticku.
  function checkDiscPhysics(key, p, tick) {
    const data = curGame.stadiumData;
    if (!data) return;
    const d = p.H;
    const pp = data.playerPhysics;
    if (d.oa && (d.oa.x !== pp.gravity[0] || d.oa.y !== pp.gravity[1])) pushTickInterval(interferenceOf(key).motion, tick);
    const contact = (d.Z != null && d.Z !== pp.radius) || (d.m != null && d.m !== pp.bCoef) || (d.aa != null && d.aa !== pp.invMass);
    if (contact) pushTickInterval(interferenceOf(key).contact, tick);
  }

  // Czy bot zmienił auto w czasie okrążenia. Cechy zderzeń tuż przed metą się nie liczą: bot oznacza tak auto, które
  // według niego już skończyło (łapie krawędź auta, my środek), a czas się od tego nie zmienia.
  function botModifiedLap(key, lapStart, lapEnd) {
    const rec = interferenceByDriver.get(key);
    if (!rec) return false;
    const from = Math.floor(lapStart) + 1;
    const to = Math.ceil(lapEnd);
    return hasIntervalOverlap(rec.motion, from, to) || hasIntervalOverlap(rec.contact, from, to - BOT_FINISH_TICKS);
  }

  function onTick(tick, r) {
    tickNow = tick;
    const g = r.K;
    if (g && !curGame) startGame(tick, r);
    else if (!g && curGame) stopGame(tick);
    if (!g || !curGame) return;

    curGame.endTick = tick;
    if (g.Oa > 0) {
      // Zapamiętaj przedziały pauzy gry, żeby nie unieważniać okrążenia i nie wliczać pauzy do czasu
      if (curGame.curPause && tick <= curGame.curPause[1] + 1) {
        curGame.curPause[1] = tick;
      } else {
        curGame.curPause = [tick, tick];
        curGame.pauseIntervals.push(curGame.curPause);
      }
      return;
    }
    curGame.curPause = null;

    // Szybka ścieżka dla potwierdzonych meczów piłkarskich: nie gromadzimy trajektorii aut
    if (curGame.stadiumData && curGame.stadiumData.goalsCount >= 2 && !curGame.isKnownTrack && (goalsScored > 0 || kicksCount > 0)) {
      return;
    }

    const ps = r.I;
    if (!Array.isArray(ps)) return;
    const trajs = curGame.trajectories;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (!p.H) continue;
      let key = labels.get(p.V);
      if (key === undefined) {
        key = driverLabel(p);
        if (p.ea && (p.ea.$ === 1 || p.ea.$ === 2)) activeTeams.add(p.ea.$);
      }
      let traj = trajs.get(key);
      if (!traj) {
        traj = createTrajectory();
        trajs.set(key, traj);
      }
      pushSample(traj, tick, p.H.a.x, p.H.a.y, p.H.D.x, p.H.D.y);
      checkDiscPhysics(key, p, tick);
    }
  }

  // Wyznacza TrackLine z czystych pętli ruchu aut w grze. `lastTry`: łagodniejsze szukanie, gdy zwykłe nic nie dało
  // w żadnej grze (pełne okrążenie wśród krótkich nawrotów, gdy mapa ma pola startowe (`hasGrid`); tor z przeszkodami,
  // na którym okrążenia ogłasza bot).
  function buildTrackLineFromGame(game, lastTry = false, hasGrid = false) {
    if (!game || game.trajectories.size === 0) return null;
    const step = Math.max(1, progressEvery);
    const sps = TICKS_PER_SEC / step;
    const minSamples = Math.max(20, Math.round(minLapSec * sps));
    const maxSamples = Math.round(300 * sps);
    const MAX_LAPS_FOR_LINE = 12;

    const collectLaps = (maxLaps, maxPerDriver, startStepSec = 15, distinct = false) => {
      const laps = [];
      for (const [key, traj] of game.trajectories) {
        if (laps.length >= maxLaps) break;
        const driverLimit = Math.min(maxLaps, laps.length + maxPerDriver);
        if (traj.len < minSamples * step) continue;
        const teleports = obTeleportsByDriver.get(key) || [];
        const sampled = [];
        const sampleTicks = [];
        let tpIdx = 0;
        let prevX = null;
        let prevY = null;
        let prevTick = null;
        for (let i = 0; i < traj.len; i++) {
          const tk = traj.ticks[i];
          const x = traj.x[i];
          const y = traj.y[i];
          while (tpIdx < teleports.length && teleports[tpIdx] < tk) tpIdx++;
          const isObTp = tpIdx < teleports.length && teleports[tpIdx] === tk;
          const activeGap = prevTick !== null ? activeTicksBetween(game.pauseIntervals, prevTick, tk) : 0;
          const jumped = prevX !== null && (Math.hypot(x - prevX, y - prevY) > teleportDist || activeGap > 30 || isObTp);
          prevX = x;
          prevY = y;
          prevTick = tk;
          if (jumped) {
            // Przerwa na teleport: wstaw null na koniec próbek, żeby findLap nie przeszedł przez skok
            if (sampled.length > 0 && sampled[sampled.length - 1] !== null) {
              sampled.push(null);
              sampleTicks.push(tk);
            }
            continue;
          }
          if (i === 0 || tk % step === 0) {
            sampled.push({ x, y });
            sampleTicks.push(tk);
          }
        }

        if (sampled.length < minSamples + 2) continue;
        const offsetsSec = [10, 20, 35, 50, 65, 90, 120, 150];
        const stepSamples = Math.max(1, Math.round(startStepSec * sps));
        const firstLap = laps.length;
        const tried = new Set();
        for (const sec of offsetsSec) {
          const idx = Math.round(sec * sps);
          if (idx < sampled.length - minSamples) tried.add(idx);
        }
        for (let st = 0; st < sampled.length - minSamples; st += stepSamples) tried.add(st);

        for (const st of tried) {
          const lap = findLap(sampled, st, { closeDist: 45, minSamples, maxSamples });
          if (lap) {
            const sec = (sampleTicks[lap.to] - sampleTicks[lap.from]) / TICKS_PER_SEC;
            if (distinct && laps.slice(firstLap).some((l) => Math.abs(l.sec - sec) <= LAP_SAME_SEC_SHARE * sec)) continue;
            laps.push({ sampled, from: lap.from, to: lap.to, sec });
            if (laps.length >= driverLimit) break;
          }
        }
      }
      return laps.sort((a, b) => a.sec - b.sec);
    };

    const laps = collectLaps(MAX_LAPS_FOR_LINE, MAX_LAPS_FOR_LINE);
    if (laps.length === 0) return null;
    const preferred = laps.length >= 4 ? Math.floor(laps.length * 0.1) : 0;
    const lineOf = (lap) => {
      const raw = [];
      for (let i = lap.from; i < lap.to; i++) {
        if (lap.sampled[i]) raw.push(lap.sampled[i]);
      }
      return raw.length < 3 ? null : new TrackLine(smoothClosed(resampleClosed(raw, 10), 2));
    };
    const first = lineOf(laps[preferred]);
    const firstFollow = first ? measureLineFollow(first, game) : null;
    lineFollow = firstFollow;
    if (isLineFollowed(firstFollow)) return first;
    // Wybrana pętla to nie tor (np. kółko w alei serwisowej albo obrót w miejscu): weź tę, którą auta jeżdżą najwięcej.
    // Szukamy u wszystkich kierowców; z równie dobrych bierzemy najkrótszą (dłuższe to kilka okrążeń naraz).
    const others = [];
    const minAlong = lastTry ? LINE_MIN_ALONG : LINE_MIN_ALONG_OTHER;
    let candidates;
    if (!lastTry) candidates = collectLaps(MAX_OTHER_LAPS, MAX_OTHER_LAPS_PER_DRIVER);
    // Długa przypadkowa pętla potwierdza sama siebie (to prawie cała jazda), więc tylko na mapie z polami startowymi.
    else candidates = hasGrid ? collectLaps(MAX_OTHER_LAPS, MAX_OTHER_LAPS_PER_DRIVER, LAST_TRY_START_STEP_SEC, true) : [];
    for (const lap of candidates) {
      const line = lineOf(lap);
      const follow = line ? measureLineFollow(line, game) : null;
      if (isLineFollowed(follow) && follow.along >= minAlong) others.push({ line, follow });
    }
    if (others.length === 0) {
      if (lastTry && botLapTimes >= MIN_BOT_LAP_TIMES && firstFollow && firstFollow.near >= LINE_MIN_NEAR) {
        minValidLaps = MIN_LAPS_WITH_BOT;
        return first;
      }
      // Znany tor jest torem także wtedy, gdy auta mało nim jeździły.
      return game.isKnownTrack ? first : null;
    }
    const bestAlong = Math.max(...others.map((o) => o.follow.along));
    const best = others
      .filter((o) => o.follow.along >= bestAlong - LINE_ALONG_TIE)
      .reduce((a, b) => (b.line.length < a.line.length ? b : a));
    lineFollow = best.follow;
    if (lastTry) minValidLaps = 1;
    return best.line;
  }

  // Jaka część drogi wszystkich aut w grze biegnie przy linii (`near`) i w jej kierunku (`along`, cofanie odejmuje).
  function measureLineFollow(line, game) {
    let total = 0;
    for (const traj of game.trajectories.values()) total += traj.len;
    const step = Math.max(1, Math.ceil(total / LINE_FOLLOW_SAMPLES));
    const near2 = LINE_NEAR_DIST * LINE_NEAR_DIST;
    const n = line.points.length;
    let path = 0;
    let nearPath = 0;
    let alongPath = 0;
    for (const traj of game.trajectories.values()) {
      for (let i = 0; i < traj.len; i += step) {
        const vx = traj.vx[i];
        const vy = traj.vy[i];
        const speed = Math.hypot(vx, vy);
        if (speed < 0.5) continue;
        let bestD2 = Infinity;
        let bestIdx = 0;
        for (let k = 0; k < n; k++) {
          const d2 = line.projectOnSegment(k, traj.x[i], traj.y[i]).dist2;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = k;
          }
        }
        path += speed;
        if (bestD2 > near2) continue;
        nearPath += speed;
        const tan = line.tangentAtSegment(bestIdx);
        alongPath += vx * tan.x + vy * tan.y;
      }
    }
    return path > 0 ? { near: nearPath / path, along: alongPath / path } : null;
  }

  function isLineFollowed(follow) {
    return follow !== null && follow.near >= LINE_MIN_NEAR && follow.along >= LINE_MIN_ALONG;
  }

  function findFirstMoveInfo(game) {
    if (!game) return { startPoint: null, moveDir: null };
    for (const traj of game.trajectories.values()) {
      if (traj.len < 10) continue;
      const x0 = traj.x[0];
      const y0 = traj.y[0];
      for (let i = 1; i < traj.len; i++) {
        const d = Math.hypot(traj.x[i] - x0, traj.y[i] - y0);
        if (d > 40) {
          return {
            startPoint: { x: x0, y: y0 },
            moveDir: { x: (traj.x[i] - x0) / d, y: (traj.y[i] - y0) / d }
          };
        }
      }
    }
    return { startPoint: null, moveDir: null };
  }

  // Dzieli pojedynczą grę HaxBalla na części (np. mini-wyścigi lub restarty wewnątrz 1 gry).
  function splitGameSegments(game) {
    const start = game.startTick;
    const end = game.endTick;
    if (end <= start) return [];

    // Zbierz ticki dużych skoków poszczególnych kierowców (zarówno ob jak i nagłe przemieszczenie)
    const jumpTicks = [];
    for (const [key, traj] of game.trajectories) {
      const tps = obTeleportsByDriver.get(key) || [];
      let tpIdx = 0;
      for (let i = 1; i < traj.len; i++) {
        const tk = traj.ticks[i];
        while (tpIdx < tps.length && tps[tpIdx] < tk) tpIdx++;
        const isOb = tpIdx < tps.length && tps[tpIdx] === tk;
        const d = Math.hypot(traj.x[i] - traj.x[i - 1], traj.y[i] - traj.y[i - 1]);
        if (isOb || d > teleportDist) {
          jumpTicks.push({ tick: tk, key });
        }
      }
    }

    const splitPoints = [start];
    if (jumpTicks.length >= 2) {
      jumpTicks.sort((a, b) => a.tick - b.tick);
      let i = 0;
      while (i < jumpTicks.length) {
        const t0 = jumpTicks[i].tick;
        const jumpedDrivers = new Set([jumpTicks[i].key]);
        let j = i + 1;
        while (j < jumpTicks.length && jumpTicks[j].tick - t0 <= 15) {
          jumpedDrivers.add(jumpTicks[j].key);
          j++;
        }
        if (jumpedDrivers.size >= 2) {
          // Sprawdź, ilu kierowców było aktywnych wokół t0
          let activeAtT0 = 0;
          for (const traj of game.trajectories.values()) {
            const idx = lowerBound(traj.ticks, traj.len, t0 - 15);
            if (idx < traj.len && traj.ticks[idx] <= t0 + 15) activeAtT0++;
          }
          const lastSplit = splitPoints[splitPoints.length - 1];
          const needed = Math.max(2, Math.ceil(activeAtT0 * 0.5));
          if (jumpedDrivers.size >= needed && t0 - lastSplit >= MIN_PART_TICKS && end - t0 >= 5 * TICKS_PER_SEC) {
            splitPoints.push(t0);
          }
        }
        i = j;
      }
    }

    const segments = [];
    for (let s = 0; s < splitPoints.length; s++) {
      const segStart = splitPoints[s];
      const segEnd = s + 1 < splitPoints.length ? splitPoints[s + 1] - 1 : end;
      if (segEnd - segStart >= MIN_SESSION_TICKS) {
        segments.push({ game, startTick: segStart, endTick: segEnd });
      }
    }
    return segments;
  }

  function analyzeSegment(segment, finishLine, trackLine, stadiumData, minLapPath = 0) {
    const { game, startTick, endTick } = segment;
    const drivers = [];
    let anyMovedFar = false;
    for (const [key, traj] of game.trajectories) {
      const fromIdx = lowerBound(traj.ticks, traj.len, startTick);
      const toIdx = lowerBound(traj.ticks, traj.len, endTick + 1) - 1;
      if (toIdx - fromIdx + 1 >= 2) {
        if (!anyMovedFar) {
          const x0 = traj.x[fromIdx];
          const y0 = traj.y[fromIdx];
          for (let k = fromIdx + 1; k <= toIdx; k += 10) {
            if (Math.hypot(traj.x[k] - x0, traj.y[k] - y0) > 100) {
              anyMovedFar = true;
              break;
            }
          }
          if (!anyMovedFar && Math.hypot(traj.x[toIdx] - x0, traj.y[toIdx] - y0) > 100) anyMovedFar = true;
        }
        drivers.push({ driverKey: key, traj, fromIdx, toIdx });
      }
    }
    if (drivers.length === 0 || !anyMovedFar) return null;

    let firstActiveTick = endTick;
    for (let k = 0; k < drivers.length; k++) {
      const tk0 = drivers[k].traj.ticks[drivers[k].fromIdx];
      if (tk0 < firstActiveTick) firstActiveTick = tk0;
    }

    // Znajdź greenTick (chwila ruszenia wszystkich aut na tor)
    let greenTick = startTick;
    if (drivers.length === 1) {
      const d = drivers[0];
      for (let i = d.fromIdx; i <= d.toIdx; i++) {
        if (Math.hypot(d.traj.vx[i], d.traj.vy[i]) > 1.2) {
          greenTick = d.traj.ticks[i];
          break;
        }
      }
    } else {
      const cursors = drivers.map((d) => d.fromIdx);
      let firstLaunch = null;
      let sawGridStop = false;
      let stillStreak = 0;
      const formLimit = Math.min(endTick, firstActiveTick + 120 * TICKS_PER_SEC);
      for (let tk = startTick; tk <= endTick; tk++) {
        let present = 0;
        let moving = 0;
        let still = 0;
        let maxDisp = 0;
        for (let k = 0; k < drivers.length; k++) {
          const d = drivers[k];
          while (cursors[k] <= d.toIdx && d.traj.ticks[cursors[k]] < tk) cursors[k]++;
          if (cursors[k] <= d.toIdx && d.traj.ticks[cursors[k]] === tk) {
            present++;
            const idx = cursors[k];
            const sp = Math.hypot(d.traj.vx[idx], d.traj.vy[idx]);
            if (sp > 1.2) moving++;
            if (sp < 0.5) still++;
            const disp = Math.hypot(d.traj.x[idx] - d.traj.x[d.fromIdx], d.traj.y[idx] - d.traj.y[d.fromIdx]);
            if (disp > maxDisp) maxDisp = disp;
          }
        }
        const needed = present <= 2 ? present : Math.ceil(present / 2);
        if (firstLaunch === null) {
          if (present >= 2 && moving >= needed) {
            firstLaunch = tk;
            greenTick = tk;
            if (tk >= formLimit) break;
          }
          continue;
        }
        if (tk > formLimit) break;
        if (!sawGridStop) {
          // Jeśli auta rozjechały się na dużą część toru bez zatrzymania na gridzie, zostawiamy pierwszy start.
          if (trackLine && trackLine.length > 0 && maxDisp > trackLine.length * 0.4) break;
          if (present >= 2) {
            if (still >= Math.ceil(present * 0.7)) {
              stillStreak++;
              if (stillStreak >= 60) sawGridStop = true;
            } else {
              stillStreak = 0;
            }
          }
        } else if (present >= 2 && moving >= needed) {
          greenTick = tk;
          break;
        }
      }
    }

    // Rozróżnienie race vs quali vs solo
    let sessionType = 'solo';
    if (drivers.length >= 2) {
      let earlyCars = 0;
      let stationaryAtStart = 0;
      let launchedShortly = 0;
      for (const d of drivers) {
        const t0 = d.traj.ticks[d.fromIdx];
        if (activeTicksBetween(game.pauseIntervals, startTick, t0) <= 30) {
          earlyCars++;
          const sp0 = Math.hypot(d.traj.vx[d.fromIdx], d.traj.vy[d.fromIdx]);
          let wasStill = sp0 < 0.5;
          if (!wasStill && greenTick > t0) {
            const gIdx = lowerBound(d.traj.ticks, d.traj.len, Math.max(t0, greenTick - 2));
            if (gIdx <= d.toIdx) wasStill = Math.hypot(d.traj.vx[gIdx], d.traj.vy[gIdx]) < 0.5;
          }
          if (wasStill) stationaryAtStart++;
          const launchEnd = lowerBound(d.traj.ticks, d.traj.len, greenTick + 240);
          for (let i = d.fromIdx; i < Math.min(d.toIdx + 1, launchEnd); i++) {
            if (d.traj.ticks[i] >= greenTick && Math.hypot(d.traj.vx[i], d.traj.vy[i]) > 1.2) {
              launchedShortly++;
              break;
            }
          }
        }
      }
      const spawns = stadiumData
        ? (stadiumData.redSpawns.length >= stadiumData.blueSpawns.length ? stadiumData.redSpawns : stadiumData.blueSpawns)
        : [];
      const hasGrid = Boolean(regularGrid(spawns)) || spawns.length >= 2;
      if (earlyCars >= 2 && stationaryAtStart >= Math.ceil(earlyCars * 0.6) && launchedShortly >= 2 && (hasGrid || stationaryAtStart >= 2)) {
        sessionType = 'race';
      } else {
        sessionType = 'quali';
      }
    }

    // Jeśli nadal brak finishLine (np. nietypowe wywołanie), spróbuj awaryjnie
    if (!finishLine) return null;

    const checkpoints = finishLine.checkpoints || null;
    const trackLen = trackLine ? trackLine.length : 0;
    const gridSnapshotTick = findGridSnapshotTick(drivers, startTick, greenTick);
    const finishMidX = (finishLine.p0[0] + finishLine.p1[0]) / 2;
    const finishMidY = (finishLine.p0[1] + finishLine.p1[1]) / 2;
    const laps = [];
    const validLapPaths = []; // droga aut w ważnych okrążeniach (lapPathReference)
    const driverStats = new Map(); // driverKey -> stats
    const lastValidEndExactByDriver = new Map(); // driverKey -> dokładny crossTick ostatniego ważnego okrążenia

    for (const d of drivers) {
      const teleports = obTeleportsByDriver.get(d.driverKey) || [];
      let tpIdx = lowerBound(teleports, teleports.length, startTick);

      let lapStartTick = null;
      let lapNumber = 0;
      let invalidated = false;
      let reversed = false;
      let cpStage = 0; // dla checkpointów 1 -> 2
      let maxSReached = 0;
      let minSReached = trackLen;
      let visitedMid = false;
      let lapPath = 0; // droga auta od ostatniego przecięcia mety
      let lastS = null;
      let maxSessionProgress = -Infinity;
      let startProgress = null;
      let lastValidEndExact = null;

      for (let i = d.fromIdx; i <= d.toIdx; i++) {
        const tk = d.traj.ticks[i];
        const x = d.traj.x[i];
        const y = d.traj.y[i];
        const vx = d.traj.vx[i];
        const vy = d.traj.vy[i];

        while (tpIdx < teleports.length && teleports[tpIdx] < tk) tpIdx++;
        const isObTp = tpIdx < teleports.length && teleports[tpIdx] === tk;

        if (i === d.fromIdx) {
          if (trackLine) {
            const pr0 = trackLine.project(x, y, null, 200, 80, vx, vy);
            lastS = pr0.s;
            startProgress = pr0.s > trackLen * 0.5 ? pr0.s - trackLen : pr0.s;
            maxSessionProgress = startProgress;
          }
          continue;
        }

        const prevTick = d.traj.ticks[i - 1];
        const prevX = d.traj.x[i - 1];
        const prevY = d.traj.y[i - 1];
        const activeGap = activeTicksBetween(game.pauseIntervals, prevTick, tk);
        const jumped = isObTp || activeGap > 30 || Math.hypot(x - prevX, y - prevY) > teleportDist;

        if (jumped) {
          if (lapStartTick !== null) invalidated = true;
          cpStage = 0;
          maxSReached = 0;
          visitedMid = false;
          if (trackLine) {
            lastS = trackLine.project(x, y, null, 200, 80, vx, vy).s;
          }
          continue;
        }

        const stepPath = Math.hypot(x - prevX, y - prevY);
        lapPath += stepPath;

        // Bezpiecznik anty-cofania
        if (checkpoints) {
          if (cpStage === 0 && pointInBox(x, y, checkpoints[0])) cpStage = 1;
          else if (cpStage === 1 && pointInBox(x, y, checkpoints[1])) cpStage = 2;
        } else if (trackLine && (i === d.fromIdx + 1 || tk % progressEvery === 0)) {
          const pr = trackLine.project(x, y, lastS, 200, 80, vx, vy);
          if (lapStartTick !== null) {
            // Śledź czy auto przejechało środek toru bez przeskoku wstecz przez metę
            if (pr.s >= 0.35 * trackLen && pr.s <= 0.72 * trackLen) visitedMid = true;
            if (lastS !== null) {
              const delta = pr.s - lastS;
              if (delta > -trackLen * 0.4 && delta < trackLen * 0.4) {
                if (pr.s > maxSReached) maxSReached = pr.s;
                if (pr.s < minSReached) minSReached = pr.s;
              }
            }
          }
          lastS = pr.s;
          const totalProg = lapNumber * trackLen + (pr.s > trackLen * 0.85 && lapNumber === 0 && lapStartTick === null ? pr.s - trackLen : pr.s);
          if (totalProg > maxSessionProgress) maxSessionProgress = totalProg;
        }

        let hit = crossesFinishLine(prevX, prevY, x, y, finishLine);
        if (!hit && lapStartTick !== null) {
          // Przejazd przez równoległy pit-lane obok prostej start-meta po przejechaniu pełnej pętli toru
          const antiRevReady = checkpoints
            ? cpStage >= 2
            : (trackLine && trackLen > 0 && visitedMid && maxSReached >= 0.55 * trackLen);
          if (antiRevReady) {
            const pitHit = crossesFinishLine(prevX, prevY, x, y, finishLine, 650);
            if (pitHit && pitHit.forward) {
              if (!trackLine || trackLen <= 0) {
                hit = pitHit;
              } else {
                const prPit = trackLine.project(pitHit.x, pitHit.y, null, 200, 80, vx, vy);
                if (Math.abs(trackLine.diff(prPit.s, 0)) <= 0.2 * trackLen) hit = pitHit;
              }
            }
          }
        }
        if (!hit) continue;

        if (!hit.forward) {
          reversed = true;
          continue;
        }

        const crossTick = prevTick + (tk - prevTick) * hit.t;

        if (lapStartTick !== null) {
          const timeMs = Math.round((activeTicksBetween(game.pauseIntervals, lapStartTick, crossTick) / TICKS_PER_SEC) * 1000);
          let passedAntiReverse = true;
          if (checkpoints) {
            passedAntiReverse = cpStage >= 2;
          } else if (trackLine && trackLen > 0) {
            passedAntiReverse = visitedMid && maxSReached >= 0.55 * trackLen;
          }
          const valid = !invalidated && !reversed && passedAntiReverse && lapPath >= minLapPath && timeMs >= minLapSec * 1000;
          const botModified = botModifiedLap(d.driverKey, lapStartTick, crossTick);
          lapNumber++;
          if (valid) lastValidEndExact = crossTick;
          laps.push({
            driverKey: d.driverKey,
            lapNumber,
            startTick: Math.round(lapStartTick),
            endTick: Math.round(crossTick),
            timeMs,
            outLap: false,
            standingStart: sessionType === 'race' && lapNumber === 1,
            valid,
            botModified,
            posAtEnd: null
          });
          if (valid) validLapPaths.push(lapPath);
        }

        // Rozpocznij pomiar nowego okrążenia od chwili przecięcia mety
        lapStartTick = crossTick;
        invalidated = false;
        reversed = false;
        cpStage = 0;
        maxSReached = 0;
        minSReached = trackLen;
        visitedMid = false;
        lapPath = stepPath * (1 - hit.t);
        lastS = 0;
      }

      // Despawn auta na mecie tuż przed przecięciem linii przez środek dysku (bot łapie krawędź auta).
      const lastTk = d.traj.ticks[d.toIdx];
      if (lapStartTick !== null && !invalidated && !reversed && lastTk < endTick - 2) {
        const passedAntiReverse = checkpoints
          ? cpStage >= 2
          : (trackLine && trackLen > 0 ? visitedMid && maxSReached >= 0.55 * trackLen : true);
        if (passedAntiReverse && lapPath >= minLapPath) {
          const lastX = d.traj.x[d.toIdx];
          const lastY = d.traj.y[d.toIdx];
          const lastVx = d.traj.vx[d.toIdx];
          const lastVy = d.traj.vy[d.toIdx];
          const fwdSpeed = lastVx * finishLine.direction[0] + lastVy * finishLine.direction[1];
          if (fwdSpeed > 0.5) {
            const carRadius = (stadiumData && stadiumData.playerPhysics && stadiumData.playerPhysics.radius) || 15;
            const reach = carRadius + Math.min(12, fwdSpeed);
            const edgeHit = crossesFinishLine(
              lastX,
              lastY,
              lastX + finishLine.direction[0] * reach,
              lastY + finishLine.direction[1] * reach,
              finishLine
            );
            if (edgeHit && edgeHit.forward) {
              const crossTick = lastTk + (edgeHit.t * reach) / fwdSpeed;
              const timeMs = Math.round((activeTicksBetween(game.pauseIntervals, lapStartTick, crossTick) / TICKS_PER_SEC) * 1000);
              if (timeMs >= minLapSec * 1000) {
                const botModified = botModifiedLap(d.driverKey, lapStartTick, crossTick);
                lapNumber++;
                lastValidEndExact = crossTick;
                laps.push({
                  driverKey: d.driverKey,
                  lapNumber,
                  startTick: Math.round(lapStartTick),
                  endTick: Math.round(crossTick),
                  timeMs,
                  outLap: false,
                  standingStart: sessionType === 'race' && lapNumber === 1,
                  valid: true,
                  botModified,
                  posAtEnd: null
                });
                validLapPaths.push(lapPath);
              }
            }
          }
        }
      }

      let gIdx = lowerBound(d.traj.ticks, d.toIdx + 1, gridSnapshotTick);
      if (gIdx > d.toIdx) gIdx = d.toIdx;
      else if (gIdx > d.fromIdx && d.traj.ticks[gIdx] > gridSnapshotTick) gIdx--;
      const gx = d.traj.x[gIdx];
      const gy = d.traj.y[gIdx];
      let gridProgress;
      if (trackLine && trackLen > 0) {
        const prg = trackLine.project(gx, gy, null, 200, 80, finishLine.direction[0], finishLine.direction[1]);
        gridProgress = prg.s > trackLen * 0.5 ? prg.s - trackLen : prg.s;
      } else {
        gridProgress = (gx - finishMidX) * finishLine.direction[0] + (gy - finishMidY) * finishLine.direction[1];
      }

      if (lastValidEndExact !== null) lastValidEndExactByDriver.set(d.driverKey, lastValidEndExact);
      driverStats.set(d.driverKey, {
        driverKey: d.driverKey,
        startProgress,
        maxSessionProgress,
        gx,
        gy,
        gridProgress
      });
    }

    // Sortuj chronologicznie po końcu okrążenia
    laps.sort((a, b) => a.endTick - b.endTick);

    // Wylicz posAtEnd dla każdego okrążenia
    const validByDriver = new Map();
    for (const lap of laps) {
      if (!lap.valid) continue;
      let list = validByDriver.get(lap.driverKey);
      if (!list) {
        list = [];
        validByDriver.set(lap.driverKey, list);
      }
      list.push(lap);
    }

    // Gdy w pokoju obok jednego kierowcy stoi tylko nieaktywny sędzia/obserwator, to nie jest wyścig.
    if (sessionType === 'race') {
      let activeTrackDrivers = 0;
      for (const d of drivers) {
        const vLaps = validByDriver.get(d.driverKey) || [];
        const dInfo = driverStats.get(d.driverKey);
        const movedOnTrack = trackLine && trackLen > 0 && dInfo && dInfo.startProgress != null
          && (dInfo.maxSessionProgress - dInfo.startProgress) >= 0.3 * trackLen;
        if (vLaps.length >= 1 || movedOnTrack) activeTrackDrivers++;
      }
      if (laps.length > 0 && activeTrackDrivers < 2) {
        sessionType = 'quali';
        for (let i = 0; i < laps.length; i++) laps[i].standingStart = false;
      }
    }

    for (const lap of laps) {
      let targetCount = 0;
      const myLaps = validByDriver.get(lap.driverKey) || [];
      for (let i = 0; i < myLaps.length; i++) {
        if (myLaps[i].endTick <= lap.endTick) targetCount++;
      }
      let ahead = 0;
      for (const [otherKey, otherLaps] of validByDriver) {
        if (otherKey === lap.driverKey) continue;
        let otherCount = 0;
        let otherNthEnd = Infinity;
        for (let i = 0; i < otherLaps.length; i++) {
          if (otherLaps[i].endTick <= lap.endTick) otherCount++;
          if (i + 1 === targetCount) otherNthEnd = otherLaps[i].endTick;
        }
        if (otherCount > targetCount || (targetCount > 0 && otherCount === targetCount && otherNthEnd < lap.endTick)) {
          ahead++;
        }
      }
      lap.posAtEnd = ahead + 1;
    }

    // Wylicz gridPos dla sesji race (kolejność pól regularGrid jeśli dostępna, inaczej odległość od mety przy starcie)
    const gridPosByDriver = new Map();
    if (sessionType === 'race') {
      const statsList = [...driverStats.values()];
      const spawns = stadiumData
        ? (stadiumData.redSpawns.length >= stadiumData.blueSpawns.length ? stadiumData.redSpawns : stadiumData.blueSpawns)
        : [];
      const spawnMatch = new Map();
      if (regularGrid(spawns)) {
        const pairs = [];
        for (const st of statsList) {
          for (let si = 0; si < spawns.length; si++) {
            const dist = Math.hypot(st.gx - spawns[si].x, st.gy - spawns[si].y);
            if (dist <= 25) pairs.push({ driverKey: st.driverKey, spawnIdx: si, dist });
          }
        }
        pairs.sort((a, b) => a.dist - b.dist);
        const usedSpawns = new Set();
        for (const p of pairs) {
          if (spawnMatch.has(p.driverKey) || usedSpawns.has(p.spawnIdx)) continue;
          spawnMatch.set(p.driverKey, p.spawnIdx);
          usedSpawns.add(p.spawnIdx);
        }
      }
      const useSpawnOrder = spawnMatch.size >= Math.ceil(statsList.length * 0.6) && spawnMatch.size > 0;
      const order = statsList.sort((a, b) => {
        if (useSpawnOrder) {
          const sa = spawnMatch.has(a.driverKey) ? spawnMatch.get(a.driverKey) : Infinity;
          const sb = spawnMatch.has(b.driverKey) ? spawnMatch.get(b.driverKey) : Infinity;
          if (sa !== sb) return sa - sb;
        }
        const pa = a.gridProgress != null ? a.gridProgress : -Infinity;
        const pb = b.gridProgress != null ? b.gridProgress : -Infinity;
        return pb - pa;
      });
      order.forEach((d, idx) => gridPosByDriver.set(d.driverKey, idx + 1));
    }

    // B-57: wykrywanie botów-klientów po bezwzględnych progach (niezależnie od innych graczy w sesji)
    const activeStart = Math.max(startTick, greenTick);
    const botByDriver = new Map();
    for (const d of drivers) {
      const actFrom = lowerBound(d.traj.ticks, d.toIdx + 1, activeStart);
      const activeTicks = actFrom <= d.toIdx ? (d.toIdx - actFrom + 1) : 0;
      const rec = game.dirInputs && game.dirInputs.get(d.driverKey);
      let dirChanges = 0;
      let pairCount = 0;
      let multiBitCount = 0;
      if (rec && rec.len > 0 && activeTicks >= BOT_MIN_ACTIVE_TICKS) {
        const evFrom = lowerBound(rec.ticks, rec.len, activeStart);
        const evTo = lowerBound(rec.ticks, rec.len, endTick + 1) - 1;
        if (evTo >= evFrom) {
          dirChanges = evTo - evFrom + 1;
          if (dirChanges >= BOT_MIN_DIR_CHANGES) {
            let actCursor = actFrom;
            let tPrev = rec.ticks[evFrom];
            while (actCursor <= d.toIdx && d.traj.ticks[actCursor] < tPrev) actCursor++;
            let idxPrev = actCursor;
            for (let k = evFrom + 1; k <= evTo; k++) {
              const tCur = rec.ticks[k];
              while (actCursor <= d.toIdx && d.traj.ticks[actCursor] < tCur) actCursor++;
              const idxCur = actCursor;
              if (pausedTicksBetween(game.pauseIntervals, tPrev, tCur) === 0 && idxPrev <= d.toIdx && idxCur <= d.toIdx) {
                const tickSpan = d.traj.ticks[idxCur] - d.traj.ticks[idxPrev];
                const missed = tickSpan - (idxCur - idxPrev);
                if (missed <= BOT_MAX_MISSED_ACTIVE_TICKS) {
                  pairCount++;
                  if (popcount4(rec.dirs[k] ^ rec.dirs[k - 1]) >= 2) multiBitCount++;
                }
              }
              tPrev = tCur;
              idxPrev = idxCur;
            }
          }
        }
      }
      const dirPerMin = activeTicks > 0 ? (dirChanges * 3600) / activeTicks : 0;
      const multiBitShare = pairCount > 0 ? multiBitCount / pairCount : 0;
      const suspectedBot =
        activeTicks >= BOT_MIN_ACTIVE_TICKS &&
        dirChanges >= BOT_MIN_DIR_CHANGES &&
        (multiBitShare >= BOT_MULTI_BIT_SHARE || dirPerMin >= BOT_SUPERHUMAN_RATE);
      botByDriver.set(d.driverKey, suspectedBot);
    }

    const standings = [];
    for (const d of drivers) {
      const meta = driverMeta.get(d.driverKey) || { driverKey: d.driverKey, nation: null };
      const validLaps = validByDriver.get(d.driverKey) || [];
      const lapsCompleted = validLaps.length;
      let totalTimeMs = null;
      let bestLap = null;
      let avgLapMs = null;
      let consistencyMs = null;

      if (lapsCompleted > 0) {
        totalTimeMs = 0;
        for (const l of validLaps) {
          totalTimeMs += l.timeMs;
          if (!bestLap || l.timeMs < bestLap.timeMs) bestLap = l;
        }
        avgLapMs = Math.round(totalTimeMs / lapsCompleted);
        if (lapsCompleted >= 2) {
          let sumSq = 0;
          for (const l of validLaps) {
            const diff = l.timeMs - avgLapMs;
            sumSq += diff * diff;
          }
          consistencyMs = Math.round(Math.sqrt(sumSq / lapsCompleted));
        }
      }

      const lastEndExact = lastValidEndExactByDriver.get(d.driverKey);
      if (sessionType === 'race' && lapsCompleted > 0 && lastEndExact != null && lastEndExact > greenTick) {
        totalTimeMs = Math.round((activeTicksBetween(game.pauseIntervals, greenTick, lastEndExact) / TICKS_PER_SEC) * 1000);
      }

      const suspectedBot = Boolean(botByDriver.get(d.driverKey));

      const dInfo = driverStats.get(d.driverKey);
      standings.push({
        pos: 0,
        driverKey: d.driverKey,
        nation: meta.nation,
        gridPos: sessionType === 'race' ? (gridPosByDriver.get(d.driverKey) || null) : null,
        lapsCompleted,
        totalTimeMs,
        gapMs: null,
        bestLapMs: bestLap ? bestLap.timeMs : null,
        bestLapTick: bestLap ? bestLap.startTick : null,
        avgLapMs,
        consistencyMs,
        cleanBestLap: bestLap ? !bestLap.botModified : null,
        suspectedBot,
        _maxProgress: dInfo ? dInfo.maxSessionProgress : -Infinity,
        _finishExact: lastEndExact != null ? lastEndExact : Infinity
      });
    }

    if (sessionType === 'race') {
      standings.sort((a, b) => {
        if (b.lapsCompleted !== a.lapsCompleted) return b.lapsCompleted - a.lapsCompleted;
        if (a.lapsCompleted > 0) {
          if (a._finishExact !== b._finishExact) return a._finishExact - b._finishExact;
          if (a.totalTimeMs !== b.totalTimeMs) return a.totalTimeMs - b.totalTimeMs;
        }
        return b._maxProgress - a._maxProgress;
      });
      const p1 = standings[0];
      for (const s of standings) {
        if (p1 && p1.lapsCompleted > 0 && s.lapsCompleted === p1.lapsCompleted && s.totalTimeMs != null) {
          s.gapMs = s.totalTimeMs - p1.totalTimeMs;
        } else {
          s.gapMs = null;
        }
        delete s._maxProgress;
        delete s._finishExact;
      }
    } else {
      standings.sort((a, b) => {
        if (a.bestLapMs == null && b.bestLapMs == null) return b._maxProgress - a._maxProgress;
        if (a.bestLapMs == null) return 1;
        if (b.bestLapMs == null) return -1;
        if (a.bestLapMs !== b.bestLapMs) return a.bestLapMs - b.bestLapMs;
        return b.lapsCompleted - a.lapsCompleted;
      });
      const p1 = standings[0];
      for (const s of standings) {
        if (p1 && p1.bestLapMs != null && s.bestLapMs != null) {
          s.gapMs = s.bestLapMs - p1.bestLapMs;
        } else {
          s.gapMs = null;
        }
        delete s._maxProgress;
        delete s._finishExact;
      }
    }

    standings.forEach((s, idx) => { s.pos = idx + 1; });

    return {
      session: {
        type: sessionType,
        startTick,
        greenTick,
        endTick,
        standings,
        laps
      },
      validLapPaths
    };
  }

  // Typowa droga okrążenia: mediana ważnych okrążeń (linia toru bywa skrótem albo kilkoma okrążeniami naraz),
  // a przy 1–2 okrążeniach długość linii.
  function lapPathReference(paths, trackLine) {
    if (paths.length < MIN_LAPS_FOR_PATH_MEDIAN) return trackLine ? trackLine.length : 0;
    return [...paths].sort((a, b) => a - b)[Math.floor(paths.length / 2)];
  }

  function finalize() {
    if (curGame) stopGame(tickNow);

    // Wybierz najdłuższą aktywną grę (z pominięciem przerw na pauzę) lub ostatni widziany stadion
    const sortedGames = [...games].sort((a, b) => {
      const actA = activeTicksBetween(a.pauseIntervals, a.startTick, a.endTick);
      const actB = activeTicksBetween(b.pauseIntervals, b.startTick, b.endTick);
      if (actB !== actA) return actB - actA;
      return (b.endTick - b.startTick) - (a.endTick - a.startTick);
    });
    let mainGame = sortedGames.length > 0 ? sortedGames[0] : null;

    const readGameMeta = (g) => {
      const sd = g ? g.stadiumData : lastSeenStadiumData;
      const gHash = sd ? hashTrackGeometry(sd) : '';
      const pHash = sd ? hashPlayerPhysics(sd) : '';
      const kEntry = lookupKnownTrack(knownTracks, gHash);
      const matched = Boolean(kEntry);
      const gCount = sd ? sd.goalsCount : 0;
      const sp = sd
        ? (sd.redSpawns.length >= sd.blueSpawns.length ? sd.redSpawns : sd.blueSpawns)
        : [];
      return {
        stadiumData: sd,
        geometryHash: gHash,
        physicsHash: pHash,
        knownEntry: kEntry,
        matchedKnownTrack: matched,
        goalsCount: gCount,
        hasWalls: hasCarWalls(sd),
        hasRegularGrid: Boolean(regularGrid(sp)),
        cameraFollowPlayer: sd ? sd.cameraFollow === 'player' : false
      };
    };

    let meta = readGameMeta(mainGame);
    const hasGoalsOrKicks = goalsScored > 0 || kicksCount > 0;
    const singleActiveTeam = activeTeams.size === 1;

    // Pętlę wyznaczamy tylko, gdy nie jest to oczywisty mecz piłkarski; jeśli mainGame nie ma pętli, próbujemy kolejne gry.
    // Mapa bez ścian zatrzymujących auto nie jest torem (pętla na niej to jazda w kółko po mapie treningowej),
    // więc na niej pętli nie szukamy. Znany tor zawsze ma ściany: skrót mapy bez ścian jest pusty (hashTrackGeometry).
    let rawTrackLine = null;
    const footballPreCheck = meta.goalsCount >= 2 && hasGoalsOrKicks && !meta.matchedKnownTrack;
    if (!footballPreCheck && mainGame) {
      rawTrackLine = meta.hasWalls ? buildTrackLineFromGame(mainGame) : null;
      if (!rawTrackLine && sortedGames.length > 1) {
        const mainName = meta.stadiumData ? meta.stadiumData.name : null;
        const candidates = [
          ...sortedGames.filter((g) => g !== mainGame && g.stadiumData && mainName && g.stadiumData.name === mainName),
          ...sortedGames.filter((g) => g !== mainGame && (!g.stadiumData || !mainName || g.stadiumData.name !== mainName))
        ];
        for (const cand of candidates) {
          if (!hasCarWalls(cand.stadiumData)) continue;
          const cGoals = cand.stadiumData ? cand.stadiumData.goalsCount : 0;
          if (cGoals >= 2 && hasGoalsOrKicks && !lookupKnownTrack(knownTracks, cand.geometryHash)) continue;
          const tl = buildTrackLineFromGame(cand);
          if (tl) {
            rawTrackLine = tl;
            mainGame = cand;
            meta = readGameMeta(mainGame);
            break;
          }
        }
      }
      if (!rawTrackLine && meta.hasWalls) rawTrackLine = buildTrackLineFromGame(mainGame, true, meta.hasRegularGrid);
    }
    const {
      stadiumData,
      geometryHash,
      physicsHash,
      knownEntry,
      matchedKnownTrack,
      goalsCount,
      hasWalls,
      hasRegularGrid,
      cameraFollowPlayer
    } = meta;
    const loopDetected = Boolean(rawTrackLine);

    const signals = {
      goalsCount,
      hasGoalsOrKicks,
      matchedKnownTrack,
      hasWalls,
      loopDetected,
      lineNear: lineFollow ? Math.round(lineFollow.near * 100) / 100 : null,
      lineAlong: lineFollow ? Math.round(lineFollow.along * 100) / 100 : null,
      cameraFollowPlayer,
      singleActiveTeam,
      hasRegularGrid,
      botChatSignals
    };

    let mode = 'unknown';
    let confidence = 0.25;
    if (footballPreCheck) {
      mode = 'football';
      confidence = 0.95;
    } else if ((goalsCount < 2 || !hasGoalsOrKicks) && (matchedKnownTrack || (hasWalls && loopDetected))) {
      mode = 'racing';
      confidence = matchedKnownTrack ? 0.85 : 0.7;
      if (cameraFollowPlayer) confidence += 0.05;
      if (singleActiveTeam) confidence += 0.05;
      if (hasRegularGrid) confidence += 0.05;
      if (botChatSignals > 0) confidence += 0.1;
      confidence = Math.min(1, Math.round(confidence * 100) / 100);
    } else if (goalsCount >= 2) {
      mode = 'football';
      confidence = 0.75;
    }

    // TD-072: tor bez znanego wpisu, ale w tej grze padł gol (mapa z bramką, np. minigra) albo powtórka to
    // głównie mecze piłkarskie, a gra „wyścigowa” to mapa treningowa, po której gracze jeżdżą w kółko.
    let footballTicks = 0;
    for (const g of games) {
      if (g === mainGame || !g.stadiumData || g.stadiumData.goalsCount < 2 || g.isKnownTrack) continue;
      if (g.goals > 0 || g.kicks > 0) footballTicks += activeTicksBetween(g.pauseIntervals, g.startTick, g.endTick);
    }
    const mainTicks = mainGame ? activeTicksBetween(mainGame.pauseIntervals, mainGame.startTick, mainGame.endTick) : 0;
    signals.mainGameGoals = mainGame ? mainGame.goals : 0;
    signals.footballShare = mainTicks > 0 ? Math.round((footballTicks / mainTicks) * 100) / 100 : 0;
    // To samo, gdy pętla była, ale auta nią nie jeździły (measureLineFollow): trening obok meczów to sesja piłkarska.
    const loopRejected = !rawTrackLine && lineFollow !== null;
    if ((mode === 'racing' || (mode === 'unknown' && loopRejected)) && !matchedKnownTrack &&
      (signals.mainGameGoals > 0 || footballTicks >= mainTicks * FOOTBALL_SHARE_NOT_RACE)) {
      mode = 'football';
      confidence = 0.7;
    }
    // TD-072: na torze piłki się nie kopie (w prawdziwych wyścigach 0 kopnięć albo kopie pojedynczy kierowca).
    // Gdy w grze toru gra piłką co najmniej połowa kierowców, to trening na mapie bez bramek, nie wyścig.
    const drivers = mainGame ? Math.max(mainGame.trajectories.size, mainGame.kickers.size) : 0;
    let kickers = 0;
    if (mainGame) for (const n of mainGame.kickers.values()) if (n >= MIN_KICKS_PLAYING_BALL) kickers++;
    signals.mainGameKickers = kickers;
    signals.mainGameDrivers = drivers;
    if (mode === 'racing' && !matchedKnownTrack && kickers >= 1 && kickers >= drivers * BALL_PLAYERS_SHARE_NOT_RACE) {
      mode = 'unknown';
      confidence = 0.5;
    }

    const notRacing = () => ({
      detection: { mode, confidence, signals },
      // Bez ścian nie ma toru: brak `track`, żeby pusty skrót nie trafił do katalogu torów jako tor.
      track: stadiumData && hasWalls
        ? {
          name: stadiumData.name,
          geometryHash,
          physicsHash,
          knownTrackId: knownEntry && knownEntry.id != null ? knownEntry.id : null,
          finishLine: null
        }
        : null,
      sessions: []
    });
    if (mode !== 'racing') return notRacing();

    const moveInfo = findFirstMoveInfo(mainGame);
    const finishLine = detectFinishLine(stadiumData, rawTrackLine, {
      knownTracks,
      geometryHash,
      startPoint: moveInfo.startPoint,
      moveDir: moveInfo.moveDir
    });

    // Wyrównaj TrackLine tak, żeby s = 0 leżało na wykrytej linii start-meta
    let trackLine = rawTrackLine;
    if (trackLine && finishLine && finishLine.p0 && finishLine.p1) {
      const mx = (finishLine.p0[0] + finishLine.p1[0]) / 2;
      const my = (finishLine.p0[1] + finishLine.p1[1]) / 2;
      const s0 = trackLine.project(mx, my, null, 200, 80, finishLine.direction[0], finishLine.direction[1]).s;
      trackLine = trackLine.rotateStart(s0);
    }

    const mainName = stadiumData ? stadiumData.name : null;
    const analyzeAll = (minLapPath) => {
      const list = [];
      for (const g of games) {
        if (!isSameTrackGame(g, mainName, geometryHash, trackLine)) continue;
        for (const seg of splitGameSegments(g)) {
          const a = analyzeSegment(seg, finishLine, trackLine, g.stadiumData || stadiumData, minLapPath);
          if (a) {
            list.push({
              ...a,
              activeTicks: activeTicksBetween(g.pauseIntervals, a.session.startTick, a.session.endTick)
            });
          }
        }
      }
      return list;
    };
    let rawSessions = analyzeAll(0);
    // Skróty (przejazd przez metę bez pełnej pętli) liczą się jako ważne okrążenia: policz sesje jeszcze raz bez nich.
    const lapPaths = rawSessions.flatMap((item) => item.validLapPaths);
    const minLapPath = lapPathReference(lapPaths, trackLine) *
      (lapPaths.length >= MIN_LAPS_FOR_STRICT_PATH ? LAP_MIN_PATH_SHARE : LAP_MIN_PATH_SHARE_FEW_LAPS);
    if (lapPaths.some((p) => p < minLapPath)) rawSessions = analyzeAll(minLapPath);
    if (minValidLaps > 0 && !matchedKnownTrack) {
      const valid = rawSessions.reduce((n, item) => n + item.session.laps.filter((l) => l.valid).length, 0);
      if (valid < minValidLaps) {
        mode = 'unknown';
        confidence = 0.5;
        signals.loopDetected = false;
        return notRacing();
      }
    }
    const hasAnyLaps = rawSessions.some((item) => item.session.laps.length > 0);
    const sessions = (hasAnyLaps
      ? rawSessions.filter((item) => item.session.laps.length > 0 || item.activeTicks >= 25 * TICKS_PER_SEC)
      : rawSessions
    ).map((item) => item.session);

    const trackFinishLine = finishLine
      ? {
        source: finishLine.source,
        p0: finishLine.p0,
        p1: finishLine.p1,
        direction: finishLine.direction
      }
      : null;

    return {
      detection: { mode, confidence, signals },
      track: {
        name: (knownEntry && knownEntry.name) || (stadiumData && stadiumData.name) || null,
        geometryHash,
        physicsHash,
        knownTrackId: finishLine ? finishLine.knownTrackId : null,
        finishLine: trackFinishLine,
        outline: trackOutline(trackLine)
      },
      sessions
    };
  }

  return {
    attach: function (r) {
      room = r;
      tickNow = 0;
      result = null;
      seeStadium(r.S);
      if (Array.isArray(r.I)) {
        for (let i = 0; i < r.I.length; i++) {
          driverLabel(r.I[i]);
          if (r.I[i].ea && (r.I[i].ea.$ === 1 || r.I[i].ea.$ === 2)) activeTeams.add(r.I[i].ea.$);
        }
      }
      addRoomListener(r, roomHandlers);
      if (r.K) startGame(0, r);
    },
    onEvent: onEvent,
    onTick: onTick,
    detach: function () {
      if (room) {
        removeRoomListener(room, roomHandlers);
        result = finalize();
        room = null;
      }
    },
    get result() {
      if (result === null && room === null && (games.length > 0 || lastSeenStadiumData !== null)) {
        result = finalize();
      }
      return result;
    }
  };
}

// Podsumowanie wyścigu dla karty listy powtórek (B-15, decyzja 30): na sesję typ, okrążenia lidera,
// liczba kierowców, trzy pierwsze miejsca i najszybsze okrążenie. Strona wysyła je w `setStats`
// (`raceSummary`), serwer zapisuje w `replays.RaceSummary`. Tylko do wyświetlenia: rekordy toru (B-41)
// serwer przelicza sam z pliku. null: powtórka nie jest wyścigiem albo żadna sesja nie ma okrążenia.
export const RACE_SUMMARY_VERSION = 1;
export const RACE_SUMMARY_MAX_SESSIONS = 10;
const RACE_SUMMARY_PODIUM = 3;

// B-56: zarys toru na kartę wyścigu: 32–64 punkty w równych odstępach wzdłuż TrackLine (od linii mety,
// gdy jest), liczby całkowite, pętla zamknięta bez powtórzenia pierwszego punktu. null bez toru.
export function trackOutline(trackLine) {
  if (!trackLine || !(trackLine.length > 0)) return null;
  const n = Math.max(32, Math.min(64, Math.round(trackLine.length / 50)));
  const points = [];
  for (let i = 0; i < n; i++) {
    const p = trackLine.pointAt((i * trackLine.length) / n);
    const x = Math.round(p.x), y = Math.round(p.y);
    const last = points[points.length - 1];
    if (!last || last[0] !== x || last[1] !== y) points.push([x, y]);
  }
  if (points.length > 1 && points[0][0] === points[points.length - 1][0] && points[0][1] === points[points.length - 1][1]) points.pop();
  return points.length >= 3 ? { v: 1, points } : null;
}

export function summarizeRace(race) {
  if (!race || !race.detection || race.detection.mode !== 'racing' || !Array.isArray(race.sessions)) return null;
  const sessions = [];
  for (const s of race.sessions) {
    const standings = Array.isArray(s && s.standings) ? s.standings : [];
    const finished = standings.filter((d) => d.lapsCompleted > 0);
    if (finished.length === 0) continue;
    const isRace = s.type === 'race';
    let fastest = null;
    for (const d of standings) {
      if (d.suspectedBot) continue;
      if (d.bestLapMs != null && (fastest === null || d.bestLapMs < fastest.ms)) fastest = { nick: d.driverKey, ms: d.bestLapMs };
    }
    sessions.push({
      type: s.type,
      laps: standings[0].lapsCompleted,
      drivers: standings.length,
      podium: finished.slice(0, RACE_SUMMARY_PODIUM).map((d) => ({
        nick: d.driverKey,
        country: d.nation || null,
        laps: d.lapsCompleted,
        timeMs: isRace ? d.totalTimeMs : d.bestLapMs,
        gapMs: d.gapMs
      })),
      fastest
    });
    if (sessions.length === RACE_SUMMARY_MAX_SESSIONS) break;
  }
  if (sessions.length === 0) return null;
  const summary = { v: RACE_SUMMARY_VERSION, sessions };
  // B-56 (pole dodatkowe, bez zmiany wersji): zarys toru, gdy wynik wyścigu go ma
  if (race.track && race.track.outline) summary.outline = race.track.outline;
  return summary;
}

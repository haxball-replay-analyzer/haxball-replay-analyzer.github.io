// Odtwarzacz HBRA (MIT): kogo śledzi kamera i co dzieje się w czasie powtórki.
//
//   matchPlayerNick(nicks, query)   indeks nicku z adresu `follow=<nick>` (B-03, umowa U1) albo -1
//   uniqueNicks(entries)            nicki bez powtórzeń, w kolejności wejść ({ name } albo { w })
//   createReplayScan(bytes, opts)   przebieg powtórki bez rysowania, po kawałku (mecze, ślad okrążenia,
//                                   pozycje kierowców, pauzy)
//   createRaceHistory(…)            postęp kierowców w czasie, do straty na bieżąco (B-63)
//   createGapHold(periodMs)         liczby straty zmieniają się najwyżej raz na periodMs
//   towerSession / towerRows        tabela kolejności wyścigu w danym ticku (B-42)
//   buildTrackLine(points, finish)  linia toru ze śladu okrążenia, s = 0 na linii mety
//   TimingTower                     tabela na ekranie odtwarzacza (DOM tylko w konstruktorze i update)
//
// Bez DOM na poziomie modułu: funkcje czyste działają też w Node (test/gifEncoder.test.js).
import { Jb, fa } from '@hbra/replay-core/haxball';
import { TrackLine, resampleClosed, smoothClosed } from '@hbra/replay-core';

function normalizeNick(s) {
  return String(s == null ? '' : s).trim().toLowerCase();
}

// Umowa U1: bez rozróżniania wielkości liter, najpierw dokładne dopasowanie po przycięciu spacji,
// potem pierwszy nick (w kolejności listy), który zaczyna się od podanego tekstu.
export function matchPlayerNick(nicks, query) {
  var q = normalizeNick(query);
  if ('' === q || !Array.isArray(nicks)) return -1;
  for (var i = 0; i < nicks.length; i++) {
    if (normalizeNick(nicks[i]) === q) return i;
  }
  for (var j = 0; j < nicks.length; j++) {
    if (normalizeNick(nicks[j]).startsWith(q)) return j;
  }
  return -1;
}

export function uniqueNicks(entries) {
  var seen = new Set(), out = [];
  for (var i = 0; i < (entries || []).length; i++) {
    var e = entries[i];
    var name = null == e ? null : ('string' === typeof e ? e : null != e.name ? e.name : e.w);
    if (null == name) continue;
    name = String(name);
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

// Gracz pokoju (`room.I`) dla klucza kierowcy z rdzenia wyścigów (`nick` albo `nick (2)` przy
// dwóch graczach o tym samym nicku naraz): najpierw dokładny nick z dyskiem na boisku.
export function findRoomPlayer(roomPlayers, driverKey) {
  if (!Array.isArray(roomPlayers) || null == driverKey) return null;
  var key = String(driverKey), anyExact = null;
  for (var i = 0; i < roomPlayers.length; i++) {
    var p = roomPlayers[i];
    if (!p || 0 === p.V || p.w !== key) continue;
    if (null != p.H) return p;
    if (null == anyExact) anyExact = p;
  }
  if (null != anyExact) return anyExact;
  var dup = /^(.+) \((\d+)\)$/.exec(key);
  if (!dup) return null;
  var nth = Number(dup[2]), count = 0;
  for (var j = 0; j < roomPlayers.length; j++) {
    var q = roomPlayers[j];
    if (q && 0 !== q.V && q.w === dup[1] && ++count === nth) return q;
  }
  return null;
}

// Przebieg powtórki bez rysowania, na osobnym czytniku (odtwarzacz zostaje, gdzie jest).
// `step(budgetMs)` liczy ticki przez najwyżej tyle czasu i zwraca true na końcu; strona woła go
// w kolejnych zadaniach, żeby nie blokować odtwarzacza. Wynik w `result`:
//   totalTicks, matches: [{ startTick, endTick }] (gra na boisku, `room.K`; ticki powtórki),
//   traces: { [id]: { points: [[x, y]…], driverKey } } dla zamówionych odcinków `opts.traces`
//   ([{ id, driverKey, fromTick, toTick }]: pozycje kierowcy co tick, np. ślad okrążenia do TrackLine),
//   paths: { [id]: Map(driverKey → { t, x, y, vx, vy }) } dla `opts.paths`
//   ([{ id, driverKeys, fromTick, toTick }]: co PATH_EVERY_TICKS ticków, do createRaceHistory),
//   pauses: [[od, do]…] (ticki pauzy gry, oba końce włącznie).
var PATH_EVERY_TICKS = 15;

export function createReplayScan(bytes, opts) {
  opts = opts || {};
  var data = bytes instanceof Uint8Array ? new Uint8Array(bytes) : new Uint8Array(bytes);
  var rep = new Jb(data, new fa);
  var total = rep.mf;
  var matches = [], inGame = null != rep.T.K;
  if (inGame) matches.push({ startTick: 0, endTick: total });
  var wanted = Array.isArray(opts.traces) ? opts.traces.slice() : [];
  var traces = {};
  for (var w = 0; w < wanted.length; w++) traces[wanted[w].id] = { driverKey: wanted[w].driverKey, points: [], playerId: null };
  var wantedPaths = Array.isArray(opts.paths) ? opts.paths.slice() : [];
  var paths = {}, pauses = [], curPause = null;
  wantedPaths.forEach(function (wp) {
    paths[wp.id] = new Map(wp.driverKeys.map(function (key) { return [key, { t: [], x: [], y: [], vx: [], vy: [] }] }));
  });
  var done = false;
  var now = 'undefined' !== typeof performance ? function () { return performance.now() } : Date.now;

  function samplePaths() {
    for (var i = 0; i < wantedPaths.length; i++) {
      var wp = wantedPaths[i];
      if (rep.Y < wp.fromTick || rep.Y > wp.toTick) continue;
      paths[wp.id].forEach(function (path, key) {
        var pl = findRoomPlayer(rep.T.I, key);
        if (null == pl || null == pl.H || pl.H.a.x !== pl.H.a.x) return;
        path.t.push(rep.Y);
        path.x.push(pl.H.a.x);
        path.y.push(pl.H.a.y);
        path.vx.push(pl.H.D.x);
        path.vy.push(pl.H.D.y);
      });
    }
  }

  function tick() {
    for (; null != rep.gg && rep.hg == rep.Y;) {
      rep.gg.apply(rep.T);
      rep.Dl();
    }
    rep.Y++;
    rep.T.C(1);
    var g = null != rep.T.K;
    if (g !== inGame) {
      if (g) matches.push({ startTick: rep.Y, endTick: total });
      else if (matches.length) matches[matches.length - 1].endTick = rep.Y;
      inGame = g;
    }
    if (g && rep.T.K.Oa > 0) {
      if (null == curPause) pauses.push(curPause = [rep.Y, rep.Y]);
      else curPause[1] = rep.Y;
    } else curPause = null;
    if (wantedPaths.length && 0 === rep.Y % PATH_EVERY_TICKS) samplePaths();
    for (var i = 0; i < wanted.length; i++) {
      var t = wanted[i];
      if (rep.Y < t.fromTick || rep.Y > t.toTick) continue;
      var tr = traces[t.id], pl = null;
      if (null != tr.playerId) {
        for (var k = 0; k < rep.T.I.length; k++) if (rep.T.I[k].V === tr.playerId) pl = rep.T.I[k];
      }
      if (null == pl) {
        pl = findRoomPlayer(rep.T.I, t.driverKey);
        tr.playerId = pl ? pl.V : null;
      }
      if (pl && pl.H && pl.H.a.x === pl.H.a.x) tr.points.push([pl.H.a.x, pl.H.a.y]);
    }
  }

  return {
    get done() { return done },
    get progress() { return total > 0 ? rep.Y / total : 1 },
    step: function (budgetMs) {
      if (done) return true;
      var limit = null == budgetMs ? Infinity : budgetMs;
      var start = now();
      while (rep.Y < total) {
        // zegar co 256 ticków: performance.now() w każdym ticku kosztuje więcej niż fizyka
        for (var n = 0; n < 256 && rep.Y < total; n++) tick();
        if (now() - start >= limit) break;
      }
      if (rep.Y >= total) {
        done = true;
        if (inGame && matches.length) matches[matches.length - 1].endTick = total;
      }
      return done;
    },
    get result() {
      return {
        totalTicks: total,
        matches: matches.map(function (m) { return { startTick: m.startTick, endTick: m.endTick } }),
        traces: traces,
        paths: paths,
        pauses: pauses
      };
    }
  };
}

// ---------------------------------------------------------------------------------------------
// B-42: tabela kolejności wyścigu na żywo (timing tower)

var TICKS_PER_SEC = 60;
// po końcu sesji tabela zostaje jeszcze tyle ticków (klasyfikacja końcowa)
var TOWER_AFTER_END_TICKS = 10 * TICKS_PER_SEC;
// tuż po przecięciu mety rzut na linię toru bywa odrobinę za linią: tyle ticków to wciąż nowe okrążenie
var JUST_CROSSED_TICKS = 3 * TICKS_PER_SEC;
// postój na tylu kolejnych próbkach pozycji to stanie na polu startowym, nie zakręt
var REST_SAMPLES = 4, REST_SPEED = 0.1;

// czy wynik kolektora wyścigu (`result.race` z analizy) jest wyścigiem z sesjami
export function isRaceResult(race) {
  return !!(race && race.detection && 'racing' === race.detection.mode && Array.isArray(race.sessions) && race.sessions.length);
}

// sesja z tickiem w środku (albo kończąca się chwilę wcześniej), inaczej null
export function towerSession(race, tick) {
  if (!isRaceResult(race)) return null;
  var best = null;
  for (var i = 0; i < race.sessions.length; i++) {
    var s = race.sessions[i];
    if (tick >= s.startTick && tick <= s.endTick + TOWER_AFTER_END_TICKS) best = s;
  }
  return best;
}

// najlepsze ważne okrążenie sesji (ślad do linii toru): { driverKey, startTick, endTick } albo null
export function referenceLap(session) {
  var best = null;
  var laps = session && session.laps || [];
  for (var i = 0; i < laps.length; i++) {
    var l = laps[i];
    if (l.valid && l.endTick > l.startTick && (!best || l.timeMs < best.timeMs)) best = l;
  }
  return best ? { driverKey: best.driverKey, startTick: best.startTick, endTick: best.endTick } : null;
}

// linia toru ze śladu jednego okrążenia ([[x, y]…]) jak w rdzeniu (resample 10, wygładzenie 2),
// obrócona tak, że s = 0 leży na linii mety; null, gdy śladu za mało
export function buildTrackLine(points, finishLine) {
  if (!Array.isArray(points) || 20 > points.length) return null;
  var line;
  try {
    line = new TrackLine(smoothClosed(resampleClosed(points.map(function (p) { return { x: p[0], y: p[1] } }), 10), 2));
  } catch {
    return null;
  }
  if (!(line.length > 0)) return null;
  if (finishLine && finishLine.p0 && finishLine.p1) {
    var mx = (finishLine.p0[0] + finishLine.p1[0]) / 2, my = (finishLine.p0[1] + finishLine.p1[1]) / 2;
    var dir = finishLine.direction || [null, null];
    line = line.rotateStart(line.project(mx, my, null, 200, 80, dir[0], dir[1]).s);
  }
  return line;
}

function formatLapTime(ms) {
  var m = Math.floor(ms / 60000), s = (ms - m * 60000) / 1000;
  return (m > 0 ? m + ':' + (10 > s ? '0' : '') : '') + s.toFixed(3);
}

// miejsce auta na linii toru (s). Blisko poprzedniego miejsca (hint) kierunek jazdy się nie liczy: auto
// obrócone po wypadku albo w alei serwisowej trafiałoby na inną nitkę toru. Bez hintu albo po skoku
// kierunek rozstrzyga.
export function projectCar(line, x, y, vx, vy, hint) {
  if (null != hint) {
    var near = line.project(x, y, hint, 200, 80);
    if (near.dist > 80) near = line.project(x, y); // daleko od linii (aleja serwisowa): najbliższy punkt całego toru
    if (Math.abs(line.diff(near.s, hint)) <= 220) return near.s;
  }
  return line.project(x, y, null, 200, 80, vx, vy).s;
}

// postęp na torze z „rozwinięciem” przez metę: przed startem pierwszego okrążenia auto stoi za linią
// (s blisko długości toru = ujemny postęp), tuż po przecięciu mety s bywa jeszcze blisko długości toru,
// a tuż przed zaliczeniem mety (nextCrossTick) już blisko zera
export function unwrapProgress(s, length, tick, lapStartTick, nextCrossTick) {
  if (null == s || !(length > 0)) return null;
  if (null != nextCrossTick && s < 0.2 * length && nextCrossTick - tick < JUST_CROSSED_TICKS) return s + length;
  if (null == lapStartTick || tick < lapStartTick) return s > length / 2 ? s - length : s;
  if (s > 0.8 * length && tick - lapStartTick < JUST_CROSSED_TICKS) return s - length;
  return s;
}

// ticki pauzy między tA i tB (pauses: [[od, do]…], oba końce włącznie)
function pausedBetween(pauses, tA, tB) {
  var sum = 0;
  for (var i = 0; i < (pauses || []).length; i++) sum += Math.max(0, Math.min(tB, pauses[i][1] + 1) - Math.max(tA, pauses[i][0]));
  return sum;
}

// cała droga kierowcy w wyścigu: pełne okrążenia i postęp na obecnym, zawsze między swoimi metami
function totalProgress(lapsDone, progress, length) {
  if (null == progress) return null;
  var total = Math.min(lapsDone * length + progress, (lapsDone + 1) * length);
  return lapsDone > 0 ? Math.max(total, lapsDone * length) : total;
}

// B-63: postęp każdego kierowcy w czasie (z `paths` przebiegu), żeby strata do lidera zmieniała się na
// bieżąco: lider był w miejscu, w którym kierowca jest teraz, tyle czasu temu. Przecięcia mety są
// punktami dokładnymi, więc na mecie strata zgadza się z czasami okrążeń. `step(budgetMs)` jak
// w createReplayScan (rzut 24 aut z 30 minut na linię toru to ok. 0,25 s). Wynik w `result`:
//   { pauses, timeAt(driverKey, total) → tick, w którym kierowca miał już taką drogę, albo null,
//     totalAt(driverKey, tick) → droga w ostatniej próbce do tego ticku (też po zniknięciu auta), albo null,
//     launchTick(driverKey) → koniec ostatniego postoju przed pierwszą metą (ustawianie na polach) albo 0 }
export function createRaceHistory(session, paths, line, pauses) {
  var now = 'undefined' !== typeof performance ? function () { return performance.now() } : Date.now;
  var length = line.length, series = new Map(), queue = [];
  paths.forEach(function (path, key) {
    var mine = (session.laps || []).filter(function (l) { return l.driverKey === key }).sort(function (a, b) { return a.endTick - b.endTick });
    var out = { t: [], p: [], launch: 0 };
    series.set(key, out);
    queue.push({
      path: path,
      out: out,
      firstStart: mine.length ? Math.min.apply(null, mine.map(function (l) { return l.startTick })) : null,
      crosses: mine.filter(function (l) { return l.valid }).map(function (l) { return l.endTick }),
      i: 0, laps: 0, hint: null, max: -Infinity, rest: 0
    });
  });

  function push(d, tick, total) {
    // powtórzony start: auto wróciło na pole, droga sprzed powrotu się nie liczy
    if (0 === d.laps && (null == d.firstStart || tick <= d.firstStart) && total < d.max - 0.05 * length) {
      d.max = -Infinity;
      d.out.t.length = d.out.p.length = 0;
    }
    // droga nie maleje (cofanie, obrót): liczy się pierwsza chwila w danym miejscu
    if (total > d.max) d.max = total;
    d.out.t.push(tick);
    d.out.p.push(d.max);
  }
  function crossesUpTo(d, tick) {
    while (d.laps < d.crosses.length && d.crosses[d.laps] <= tick) {
      d.laps++;
      push(d, d.crosses[d.laps - 1], d.laps * length);
    }
  }
  function sample(d) {
    var i = d.i++, path = d.path, tick = path.t[i];
    crossesUpTo(d, tick);
    var s = projectCar(line, path.x[i], path.y[i], path.vx[i], path.vy[i], d.hint);
    d.hint = s;
    d.rest = Math.hypot(path.vx[i], path.vy[i]) < REST_SPEED ? d.rest + 1 : 0;
    if (0 === d.laps && d.rest >= REST_SAMPLES) d.out.launch = tick;
    var lapStart = d.laps ? d.crosses[d.laps - 1] : d.firstStart;
    push(d, tick, totalProgress(d.laps, unwrapProgress(s, length, tick, lapStart, d.crosses[d.laps]), length));
  }

  return {
    step: function (budgetMs) {
      var limit = null == budgetMs ? Infinity : budgetMs, start = now();
      while (queue.length) {
        var d = queue[0];
        for (var n = 0; n < 64 && d.i < d.path.t.length; n++) sample(d);
        if (d.i >= d.path.t.length) {
          crossesUpTo(d, Infinity);
          queue.shift();
        }
        if (now() - start >= limit) break;
      }
      return !queue.length;
    },
    result: {
      pauses: pauses || [],
      launchTick: function (driverKey) { return series.has(driverKey) ? series.get(driverKey).launch : 0 },
      totalAt: function (driverKey, tick) {
        var a = series.get(driverKey), lo = 0, hi = a ? a.t.length : 0;
        while (lo < hi) {
          var mid = lo + hi >> 1;
          if (a.t[mid] <= tick) lo = mid + 1;
          else hi = mid;
        }
        return lo ? a.p[lo - 1] : null;
      },
      timeAt: function (driverKey, total) {
        var a = series.get(driverKey), hi = a ? a.p.length - 1 : -1;
        if (hi < 0 || a.p[0] > total || a.p[hi] < total) return null;
        var lo = 0;
        while (lo < hi) {
          var mid = lo + hi >> 1;
          if (a.p[mid] >= total) hi = mid;
          else lo = mid + 1;
        }
        if (0 === lo) return a.t[0];
        return a.t[lo - 1] + (total - a.p[lo - 1]) / (a.p[lo] - a.p[lo - 1]) * (a.t[lo] - a.t[lo - 1]);
      }
    }
  };
}

// Wiersze tabeli w ticku `tick`:
//   [{ pos, driverKey, lap, lapsDone, finished, gap, progress }]
// live (opcjonalnie): { length, progress(driverKey) → s z TrackLine albo null, history } dla kolejności
// w trakcie okrążenia; history = wynik createRaceHistory albo null. Wyścig: najwięcej okrążeń, potem postęp na torze (bez linii toru: wcześniejsze
// przecięcie mety), przed zielonym światłem kolejność pól startowych. Strata do lidera na bieżąco z history,
// a bez niej (albo po mecie wyścigu) z ostatniego przecięcia mety; bez czasu pauzy, dubel jako „+n L”. Kwalifikacje i inne sesje: najlepsze okrążenie do tej chwili.
export function towerRows(session, tick, live) {
  if (!session || !Array.isArray(session.standings)) return [];
  var crosses = new Map(), firstLapStart = new Map(), bestLap = new Map(), nextCross = new Map();
  for (var i = 0; i < session.standings.length; i++) crosses.set(session.standings[i].driverKey, []);
  var laps = (session.laps || []).slice().sort(function (a, b) { return a.endTick - b.endTick });
  for (var j = 0; j < laps.length; j++) {
    var l = laps[j];
    if (!crosses.has(l.driverKey)) crosses.set(l.driverKey, []);
    var fs = firstLapStart.get(l.driverKey);
    if (null == fs || l.startTick < fs) firstLapStart.set(l.driverKey, l.startTick);
    if (!l.valid) continue;
    if (l.endTick > tick) {
      if (!nextCross.has(l.driverKey)) nextCross.set(l.driverKey, l.endTick);
      continue;
    }
    crosses.get(l.driverKey).push(l.endTick);
    var b = bestLap.get(l.driverKey);
    if (null == b || l.timeMs < b) bestLap.set(l.driverKey, l.timeMs);
  }
  var finalPos = new Map();
  session.standings.forEach(function (s, idx) { finalPos.set(s.driverKey, null != s.pos ? s.pos : idx + 1) });
  var gridPos = new Map();
  session.standings.forEach(function (s) { null != s.gridPos && gridPos.set(s.driverKey, s.gridPos) });
  var totalLaps = 0;
  session.standings.forEach(function (s) { totalLaps = Math.max(totalLaps, s.lapsCompleted || 0) });
  var isRace = 'race' === session.type;
  var beforeGreen = isRace && null != session.greenTick && tick < session.greenTick;
  var rows = [];
  crosses.forEach(function (list, key) {
    var lapsDone = list.length;
    var lapStart = lapsDone ? list[lapsDone - 1] : (firstLapStart.has(key) ? firstLapStart.get(key) : null);
    var s = live && live.progress ? live.progress(key) : null;
    var progress = live ? unwrapProgress(s, live.length, tick, lapStart, nextCross.get(key)) : null;
    // auta nie ma już na torze: zostaje tam, gdzie było ostatnio
    if (null == progress && live && live.history) {
      var lastTotal = live.history.totalAt(key, tick);
      if (null != lastTotal) progress = lastTotal - lapsDone * live.length;
    }
    rows.push({
      driverKey: key,
      lapsDone: lapsDone,
      crosses: list,
      lastCross: lapsDone ? list[lapsDone - 1] : null,
      progress: progress,
      best: bestLap.has(key) ? bestLap.get(key) : null,
      finalPos: finalPos.has(key) ? finalPos.get(key) : Infinity,
      gridPos: gridPos.has(key) ? gridPos.get(key) : Infinity
    });
  });
  // po swojej mecie na końcu wyścigu liczy się tylko kolejność przecięcia, nie dalsza jazda
  if (isRace && totalLaps > 0) {
    var winTick = rows.reduce(function (t, r) { return r.lapsDone >= totalLaps ? Math.min(t, r.crosses[totalLaps - 1]) : t }, Infinity);
    rows.forEach(function (r) { if (null != r.lastCross && r.lastCross >= winTick && null != r.progress) r.progress = 0 });
  }
  function byFinal(a, b) { return a.finalPos - b.finalPos }
  if (isRace) {
    rows.sort(function (a, b) {
      if (beforeGreen && a.gridPos !== b.gridPos) return a.gridPos - b.gridPos;
      if (b.lapsDone !== a.lapsDone) return b.lapsDone - a.lapsDone;
      if (null != a.progress && null != b.progress && a.progress !== b.progress) return b.progress - a.progress;
      if (null != a.lastCross && null != b.lastCross && a.lastCross !== b.lastCross) return a.lastCross - b.lastCross;
      return byFinal(a, b);
    });
  } else {
    rows.sort(function (a, b) {
      if (null != a.best || null != b.best) {
        if (null == a.best) return 1;
        if (null == b.best) return -1;
        if (a.best !== b.best) return a.best - b.best;
      }
      return byFinal(a, b);
    });
  }
  var leader = rows[0];
  var history = live && live.history || null, pauses = history ? history.pauses : null;
  function isFinished(r) { return isRace && totalLaps > 0 && r.lapsDone >= totalLaps }
  function seconds(from, to) { return '+' + (Math.max(0, to - from - pausedBetween(pauses, from, to)) / TICKS_PER_SEC).toFixed(2) }
  // strata z ostatniego przecięcia mety
  function lineGap(r) {
    if (!(r.lapsDone > 0 && leader.crosses.length >= r.lapsDone)) return '';
    var mine = r.crosses[r.lapsDone - 1];
    var lapped = -r.lapsDone;
    for (var k = 0; k < leader.crosses.length; k++) if (leader.crosses[k] <= mine) lapped++;
    if (lapped >= 1) return '+' + lapped + ' L';
    var his = leader.crosses[r.lapsDone - 1];
    return mine >= his ? seconds(his, mine) : '';
  }
  // strata teraz: ile czasu temu lider był tam, gdzie jest kierowca; null = nie da się policzyć
  function liveGap(r) {
    if (null == history || isFinished(r)) return null;
    var total = totalProgress(r.lapsDone, r.progress, live.length);
    if (null == total) return null;
    var ahead = isFinished(leader) ? totalLaps * live.length : totalProgress(leader.lapsDone, leader.progress, live.length);
    var lapped = null == ahead ? 0 : Math.floor((ahead - total) / live.length);
    if (lapped >= 1) return '+' + lapped + ' L';
    var at = history.timeAt(leader.driverKey, total);
    // zanim kierowca minie pole startowe lidera, straty jeszcze nie ma
    if (null == at || at <= Math.max(session.greenTick || 0, history.launchTick(leader.driverKey))) return 0 === r.lapsDone ? '' : null;
    return at <= tick ? seconds(at, tick) : null;
  }
  return rows.map(function (r, idx) {
    var gap = '';
    if (isRace) {
      if (0 === idx) gap = beforeGreen ? '' : 'Leader';
      else if (!beforeGreen) {
        gap = liveGap(r);
        if (null == gap) gap = lineGap(r);
      }
    } else if (null != r.best) {
      gap = 0 === idx || null == leader.best ? formatLapTime(r.best) : '+' + ((r.best - leader.best) / 1000).toFixed(3);
    }
    return {
      pos: idx + 1,
      driverKey: r.driverKey,
      lapsDone: r.lapsDone,
      lap: isRace ? Math.max(1, Math.min(r.lapsDone + 1, totalLaps || 1)) : r.lapsDone,
      finished: isFinished(r),
      gap: gap,
      progress: r.progress
    };
  });
}

// Tabela przelicza się do 10 razy na sekundę, ale setne straty zmieniane tak często są nieczytelne:
// liczby zmieniają się w stałym rytmie co periodMs (od razu tylko przy `force`: skok). Zmiana kolejności go
// nie przerywa: przy 24 autach zdarza się kilka razy na sekundę. Liczba zostaje wtedy przy miejscu
// w tabeli, nie przy kierowcy (zamieniający się miejscami mają prawie tę samą stratę), więc straty
// nadal rosną w dół.
export function createGapHold(periodMs) {
  var gaps = null, since = 0;
  return function (rows, now, force) {
    var late = now - since - periodMs;
    if (force || null == gaps || gaps.length !== rows.length || late >= 0) {
      since = force || late >= periodMs ? now : now - Math.max(0, late);
      gaps = rows.map(function (r) { return r.gap });
      return rows;
    }
    return rows.map(function (r, i) { return Object.assign({}, r, { gap: gaps[i] }) });
  };
}

// Tabela na ekranie odtwarzacza. options.onSelect(driverKey): klik w wiersz (Player To Follow).
export function TimingTower(options) {
  options = options || {};
  var el = document.createElement('div');
  el.className = 'hbra-timing-tower';
  el.setAttribute('role', 'table');
  el.setAttribute('aria-label', 'Race order');
  this.g = el;
  this.lastHead = '';
  this.rowEls = [];
  var self = this;
  var COLLAPSED_KEY = 'hbra.timingTower.collapsed';
  try {
    '1' === window.localStorage.getItem(COLLAPSED_KEY) && el.classList.add('collapsed');
  } catch { /* bez localStorage: rozwinięta */ }
  el.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.tt-head')) {
      var collapsed = el.classList.toggle('collapsed');
      try {
        window.localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
      } catch { /* bez zapisu */ }
      return;
    }
    var row = e.target && e.target.closest ? e.target.closest('[data-driver]') : null;
    if (row && options.onSelect) options.onSelect(row.getAttribute('data-driver'));
    // fokus zostaje na boisku: spacja i strzałki dalej sterują odtwarzaczem
    row && row.blur && row.blur();
  });
  this.setVisible = function (v) {
    el.style.display = v ? '' : 'none';
    self.visible = !!v;
  };
  this.visible = true;
}

TimingTower.prototype.update = function (session, rows, followedKey) {
  if (!session || !rows.length) {
    if ('' !== this.lastHead) {
      this.g.innerHTML = '';
      this.lastHead = '';
      this.rowEls = [];
      this.g.classList.add('empty');
    }
    return;
  }
  var isRace = 'race' === session.type;
  var head = '<div class="tt-head" role="row" title="Hide / show the table"><span>' + (isRace ? 'Race' : 'quali' === session.type ? 'Qualifying' : 'Practice') + '</span><span>' + (isRace ? 'Lap' : 'Laps') + '</span><span>' + (isRace ? 'Gap' : 'Best') + '</span></div>';
  // te same wiersze zostają w DOM, zmienia się tylko to, co inne: tabela odświeża się w trakcie klikania
  if (head !== this.lastHead || rows.length !== this.rowEls.length) {
    this.g.innerHTML = head + rows.map(function () {
      return '<div class="tt-row" role="row"><span class="tt-pos"></span><span class="tt-name"></span><span class="tt-lap"></span><span class="tt-gap"></span></div>';
    }).join('');
    this.lastHead = head;
    this.rowEls = Array.from(this.g.querySelectorAll('.tt-row'), function (el) { return { el: el, cells: el.children, cls: 'tt-row', key: null, text: [] } });
    this.g.classList.remove('empty');
  }
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i], row = this.rowEls[i];
    var cls = 'tt-row' + (r.driverKey === followedKey ? ' followed' : '') + (r.finished ? ' finished' : '');
    if (cls !== row.cls) row.el.className = row.cls = cls;
    if (r.driverKey !== row.key) {
      row.key = r.driverKey;
      row.el.setAttribute('data-driver', r.driverKey);
      row.el.title = 'Follow ' + r.driverKey;
    }
    var text = [String(r.pos), r.driverKey, r.finished ? 'FIN' : String(r.lap), r.gap];
    for (var c = 0; c < text.length; c++) {
      if (text[c] !== row.text[c]) row.cells[c].textContent = row.text[c] = text[c];
    }
  }
};

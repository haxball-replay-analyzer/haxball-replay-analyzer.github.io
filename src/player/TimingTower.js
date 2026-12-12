// Odtwarzacz HBRA (MIT): kogo śledzi kamera i co dzieje się w czasie powtórki.
//
//   matchPlayerNick(nicks, query)   indeks nicku z adresu `follow=<nick>` (B-03, umowa U1) albo -1
//   uniqueNicks(entries)            nicki bez powtórzeń, w kolejności wejść ({ name } albo { w })
//   createReplayScan(bytes, opts)   przebieg powtórki bez rysowania, po kawałku (mecze, ślad okrążenia)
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
//   ([{ id, driverKey, fromTick, toTick }]: pozycje kierowcy co tick, np. ślad okrążenia do TrackLine).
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
  var done = false;
  var now = 'undefined' !== typeof performance ? function () { return performance.now() } : Date.now;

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
        traces: traces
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

// postęp na torze z „rozwinięciem” przez metę: przed startem pierwszego okrążenia auto stoi za linią
// (s blisko długości toru = ujemny postęp), tuż po przecięciu mety s bywa jeszcze blisko długości toru
export function unwrapProgress(s, length, tick, lapStartTick) {
  if (null == s || !(length > 0)) return null;
  if (null == lapStartTick || tick < lapStartTick) return s > length / 2 ? s - length : s;
  if (s > 0.8 * length && tick - lapStartTick < JUST_CROSSED_TICKS) return s - length;
  return s;
}

// Wiersze tabeli w ticku `tick`:
//   [{ pos, driverKey, lap, lapsDone, finished, gap, progress }]
// live (opcjonalnie): { length, progress(driverKey) → s z TrackLine albo null } dla kolejności
// w trakcie okrążenia. Wyścig: najwięcej okrążeń, potem postęp na torze (bez linii toru: wcześniejsze
// przecięcie mety), przed zielonym światłem kolejność pól startowych. Strata do lidera mierzona na mecie
// (jak w transmisjach F1), dubel jako „+n L”. Kwalifikacje i inne sesje: najlepsze okrążenie do tej chwili.
export function towerRows(session, tick, live) {
  if (!session || !Array.isArray(session.standings)) return [];
  var crosses = new Map(), firstLapStart = new Map(), bestLap = new Map();
  for (var i = 0; i < session.standings.length; i++) crosses.set(session.standings[i].driverKey, []);
  var laps = (session.laps || []).slice().sort(function (a, b) { return a.endTick - b.endTick });
  for (var j = 0; j < laps.length; j++) {
    var l = laps[j];
    if (!crosses.has(l.driverKey)) crosses.set(l.driverKey, []);
    var fs = firstLapStart.get(l.driverKey);
    if (null == fs || l.startTick < fs) firstLapStart.set(l.driverKey, l.startTick);
    if (!l.valid || l.endTick > tick) continue;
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
    rows.push({
      driverKey: key,
      lapsDone: lapsDone,
      crosses: list,
      lastCross: lapsDone ? list[lapsDone - 1] : null,
      progress: live ? unwrapProgress(s, live.length, tick, lapStart) : null,
      best: bestLap.has(key) ? bestLap.get(key) : null,
      finalPos: finalPos.has(key) ? finalPos.get(key) : Infinity,
      gridPos: gridPos.has(key) ? gridPos.get(key) : Infinity
    });
  });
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
  return rows.map(function (r, idx) {
    var gap = '';
    if (isRace) {
      if (0 === idx) gap = beforeGreen ? '' : 'Leader';
      else if (r.lapsDone > 0 && leader.crosses.length >= r.lapsDone) {
        var mine = r.crosses[r.lapsDone - 1];
        var lapped = 0;
        for (var k = 0; k < leader.crosses.length; k++) if (leader.crosses[k] <= mine) lapped++;
        lapped -= r.lapsDone;
        if (lapped >= 1) gap = '+' + lapped + ' L';
        else {
          var d = mine - leader.crosses[r.lapsDone - 1];
          if (d >= 0) gap = '+' + (d / TICKS_PER_SEC).toFixed(2);
        }
      }
    } else if (null != r.best) {
      gap = 0 === idx || null == leader.best ? formatLapTime(r.best) : '+' + ((r.best - leader.best) / 1000).toFixed(3);
    }
    return {
      pos: idx + 1,
      driverKey: r.driverKey,
      lapsDone: r.lapsDone,
      lap: isRace ? Math.max(1, Math.min(r.lapsDone + 1, totalLaps || 1)) : r.lapsDone,
      finished: isRace && totalLaps > 0 && r.lapsDone >= totalLaps,
      gap: gap,
      progress: r.progress
    };
  });
}

function escapeText(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c];
  });
}

// Tabela na ekranie odtwarzacza. options.onSelect(driverKey): klik w wiersz (Player To Follow).
export function TimingTower(options) {
  options = options || {};
  var el = document.createElement('div');
  el.className = 'hbra-timing-tower';
  el.setAttribute('role', 'table');
  el.setAttribute('aria-label', 'Race order');
  this.g = el;
  this.lastHtml = '';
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
    if ('' !== this.lastHtml) {
      this.g.innerHTML = '';
      this.lastHtml = '';
      this.g.classList.add('empty');
    }
    return;
  }
  var isRace = 'race' === session.type;
  var head = '<div class="tt-head" role="row" title="Hide / show the table"><span>' + (isRace ? 'Race' : 'quali' === session.type ? 'Qualifying' : 'Practice') + '</span><span>' + (isRace ? 'Lap' : 'Laps') + '</span><span>' + (isRace ? 'Gap' : 'Best') + '</span></div>';
  var body = rows.map(function (r) {
    var cls = 'tt-row' + (r.driverKey === followedKey ? ' followed' : '') + (r.finished ? ' finished' : '');
    return '<div class="' + cls + '" role="row" data-driver="' + escapeText(r.driverKey) + '" title="Follow ' + escapeText(r.driverKey) + '">'
      + '<span class="tt-pos">' + r.pos + '</span>'
      + '<span class="tt-name">' + escapeText(r.driverKey) + '</span>'
      + '<span class="tt-lap">' + (r.finished ? 'FIN' : r.lap) + '</span>'
      + '<span class="tt-gap">' + escapeText(r.gap) + '</span></div>';
  }).join('');
  var html = head + body;
  if (html !== this.lastHtml) {
    this.g.innerHTML = html;
    this.lastHtml = html;
    this.g.classList.remove('empty');
  }
};

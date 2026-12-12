// Odtwarzacz HBRA (MIT): kogo śledzi kamera i co dzieje się w czasie powtórki.
//
//   matchPlayerNick(nicks, query)   indeks nicku z adresu `follow=<nick>` (B-03, umowa U1) albo -1
//   uniqueNicks(entries)            nicki bez powtórzeń, w kolejności wejść ({ name } albo { w })
//   createReplayScan(bytes, opts)   przebieg powtórki bez rysowania, po kawałku (mecze, ślad okrążenia)
//
// Bez DOM na poziomie modułu: funkcje czyste działają też w Node (test/gifEncoder.test.js).
import { Jb, fa } from '@hbra/replay-core/haxball';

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

// Statystyki piłkarskie HBRA (kod właściciela, MIT): słuchacz pokoju i pętli fizyki.
// Przeniesione z src/game2.js (dawniej zmienne modułu); od 2026-11 z poprawkami TD-044, TD-046–TD-048.
/* eslint-disable no-redeclare, no-unused-vars */

import { addRoomListener, p, removeRoomListener } from '../haxball.js';
import { stadiumSummary } from '../stadiumFamily.js';
import { createHeatmapGrid, createHeatmapSampler, HEATMAP_SAMPLE_EVERY } from './heatmapGrid.js';
import { buildPassNetwork } from './passNetwork.js';
import { applyMatchXg, shotFeatures, xgFromFeatures } from './xg.js';

// Wersja definicji statystyk (TD-049). Podnieś o 1 przy każdej zmianie, która zmienia liczby dla tej
// samej powtórki (podanie, asysta, posiadanie, strzał, gol, klucz gracza). Wynik analizy niesie ją
// w polu statsVersion, a pliki oczekiwane testów razem z liczbami.
//   1: wersja strony 3.3.2: akcja od startu meczu i od wznowienia po golu (TD-044), gol bez kopiącego
//      (TD-046), gracz to wejście do pokoju, nie nick (TD-047)
//   2: celny strzał z lotu piłki z tłumieniem i grawitacją piłki, na każdą bramkę rywala (TD-048)
//   3: match[].player: goals, assists i kicks osobno dla każdego meczu (dawniej wspólne obiekty
//      z licznikami ostatniego meczu); kicks liczy kopnięcia gracza (dawniej zawsze 0) (TD-028)
//   (bez zmiany wersji) nowe pole match[].scoreAtStart: wynik z gry na starcie meczu (decyzja 41)
//   4: tryb „space”: dotknięcie gracza z tej samej drużyny po dotknięciu A to podanie A (TD-069);
//      strzelec = ostatni dotykający piłki, także ciałem (TD-046; dawny wynik w goals[].lastKicker);
//      nowe pola: tick i gameTicks zdarzeń, odbiorca podania, passNetwork, obrony (saves), timeline,
//      heatmapGrid (B-23, B-25, B-27)
var STATS_VERSION = 4;

// Ile ticków lotu piłki sprawdza celny strzał: 20 s gry. Piłka bez grawitacji kończy wcześniej,
// gdy jej prędkość spadnie poniżej SHOT_MIN_SPEED (dalej przy tłumieniu 0,99 przeleci < 1 px).
var SHOT_MAX_TICKS = 1200;
var OWN_GOAL = " (own goal)";
var SHOT_MIN_SPEED = 0.01;

// Celny strzał (TD-048): piłka po kopnięciu, lecąc swobodnie, przetnie linię bramki rywala.
// Lot jak w kroku fizyki HaxBalla (ta.C): pozycja += prędkość, potem prędkość = (prędkość +
// grawitacja) * tłumienie; przecięcie jak przy wykrywaniu gola (S.Kn): odcinek ruchu środka piłki
// w jednym ticku przecina odcinek między słupkami. Lot pomija odbicia od ścian, słupków i graczy:
// strzał zablokowany albo obroniony też jest celny, odbity od ściany do bramki nie jest.
//   ball: { x, y, vx, vy } tuż po kopnięciu
//   phys: { damping, gx, gy } kopniętego dysku (Ca, oa)
//   goals: [{ x0, y0, x1, y1, team }], team = drużyna, której to bramka ("Red" albo "Blue")
//   team: drużyna kopiącego
// Zwraca punkt przecięcia linii bramki { x, y } albo null.
function shotTarget(ball, phys, goals, team) {
  var targets = goals.filter(function (g) { return g.team != team });
  if (targets.length == 0) return null;
  var x = ball.x, y = ball.y, vx = ball.vx, vy = ball.vy,
    damping = phys.damping, gx = phys.gx || 0, gy = phys.gy || 0,
    still = gx == 0 && gy == 0;
  for (var t = 0; t < SHOT_MAX_TICKS; t++) {
    var nx = x + vx, ny = y + vy;
    for (var i = 0; i < targets.length; i++) {
      var hit = crossing(x, y, nx, ny, targets[i]);
      if (hit) return hit;
    }
    x = nx;
    y = ny;
    vx = (vx + gx) * damping;
    vy = (vy + gy) * damping;
    if (still && vx * vx + vy * vy < SHOT_MIN_SPEED * SHOT_MIN_SPEED) break;
  }
  return null;
}

// Odcinek (ax, ay)–(bx, by) przecina linię bramki: te same nierówności co S.Kn w haxball.js.
// Zwraca punkt przecięcia albo null.
function crossing(ax, ay, bx, by, g) {
  var kx = bx - ax, ky = by - ay;
  if (0 < -(g.y0 - ay) * kx + (g.x0 - ax) * ky == 0 < -(g.y1 - ay) * kx + (g.x1 - ax) * ky) return null;
  var ex = g.x1 - g.x0, ey = g.y1 - g.y0;
  if (0 < -(ay - g.y0) * ex + (ax - g.x0) * ey == 0 < -(by - g.y0) * ex + (bx - g.x0) * ey) return null;
  // punkt przecięcia: a + s * (b - a), s z iloczynów wektorowych
  var den = kx * ey - ky * ex;
  var s = den == 0 ? 0 : ((g.x0 - ax) * ey - (g.y0 - ay) * ex) / den;
  return { x: ax + s * kx, y: ay + s * ky };
}

// Bramki stadionu (S.tc) w postaci dla shotTarget.
function goalLines(stadium) {
  return stadium.tc.map(function (g) {
    return { x0: g.W.x, y0: g.W.y, x1: g.ca.x, y1: g.ca.y, team: g.qe.w };
  });
}

function parseTime(par) {
  var gt = (par / 60).toFixed();
  var mins = Math.floor(gt / 60);
  gt -= mins * 60;
  if (gt < 10) gt = "0" + gt;
  return "" + mins + ":" + gt;
}

function distanceBetween(a, b) {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

// Statystyki piłkarskie jednej analizy (dawniej zmienne modułu, TD-004). Kod przeniesiony bez zmian
// kolejności działań z O.prototype.C i Gb.ri; O.C woła beforeTick, onKick i onPlayingTick w tych
// samych miejscach pętli, w których stał. attach(room) podpina też wywołania zwrotne pokoju.
//   options.collectPlayerPos (domyślnie true): false pomija zbieranie tablic playerPos (oszczędność RAM).
//   options.xgFeatures (domyślnie false): strzał dostaje też surowe cechy modelu xG (shots[k].xgFeatures;
//     trening modelu w hbra-ai).
//   options.replay: odtwarzana powtórka (Jb); jej licznik ticków (Y) trafia do pól `tick` zdarzeń
//     (bez niej `tick` = null, np. w testach na atrapie pokoju).
// Po symulacji finish() domyka pola liczone na końcu: timeline (sortowanie), passNetwork, heatmapGrid.
function createFootballStats(options) {
  var collectPlayerPos = !options || false !== options.collectPlayerPos;
  var replay = options && options.replay || null;
  var keepXgFeatures = !!(options && options.xgFeatures);
  function newMatch() {
    return { stadium: false, started: true, stopped: false, spaceMode: false, realSoccerMode: false, touches: [], thirds: [0, 0, 0], changes: [], gameTicks: -1, kicks: [], shots: [], redTeam: [], blueTeam: [], shotsRed: 0, shotsBlue: 0, passes: [], passesRed: 0, passesBlue: 0, kicksRed: 0, kicksBlue: 0, possRed: 0, possBlue: 0, scoreRed: 0, scoreBlue: 0, scoreAtStart: [0, 0], saves: [], savesRed: 0, savesBlue: 0, timeline: [], player: [], goals: [] };
  }
  var kicker, lastKicker, match = [newMatch()], players = [], playerList = [], updatePlayers = true;
  var toucher = { name: "", team: "0" }, lastToucher = "";
  // TD-046, B-25, B-27: łańcuch dotknięć akcji w obu trybach (kopnięcie albo kontakt ciała z piłką):
  // lastTouch = ostatni dotykający, prevTouch = poprzedni inny gracz; { name, team, x, y } (x, y = piłka).
  var lastTouch = null, prevTouch = null;
  // podanie w toku (tryb klasyczny): kopnięcie gracza passFrom; odbiorca = pierwszy inny gracz jego
  // drużyny, który potem dotknie piłki; passIntercepted = wcześniej dotknął rywal
  var passFrom = null, passTeam = null, passReceiver = null, passIntercepted = false;
  // celny strzał w toku (B-27): pierwsze dotknięcie przez drużynę broniącą to obrona; pendingSave =
  // obrona, po której nikt inny jeszcze nie dotknął (gol w tej chwili ją kasuje: rykoszet do bramki)
  var shotBy = null, shotTeam = null, pendingSave = null;
  var heat = null; // B-23: { m, sampler } siatki heatmapy bieżącego meczu
  function tickNow() { return replay ? replay.Y : null }
  var redGoalCord = [], blueGoalCord = [], checkTeams = true;
  // TD-028: gracze powtórki (id, nick, kraj) w kolejności playerList; każdy mecz ma w `player` własne
  // obiekty z licznikami goals, assists, kicks tego meczu, pod tym samym indeksem co w playerList.
  var playerInfo = [];

  function addPlayer(pl) {
    var nick = label(pl);
    if (playerList.includes(nick)) return;
    playerList.push(nick);
    playerInfo.push({ id: pl.V, nick: nick, nation: pl.Kd });
  }

  // Uzupełnia `player` meczu o graczy, którzy weszli później (liczniki od zera).
  function syncPlayers(m) {
    while (m.player.length < playerInfo.length) {
      var info = playerInfo[m.player.length];
      m.player.push({ id: info.id, nick: info.nick, nation: info.nation, goals: 0, assists: 0, kicks: 0, saves: 0 });
    }
    return m.player
  }

  // Liczniki gracza (po nicku z label) w trwającym meczu; null dla nieznanego nicku.
  function matchPlayer(nick) {
    var i = playerList.indexOf(nick);
    return i < 0 ? null : syncPlayers(match[match.length - 1])[i]
  }
  var goalParsed = 0, playerPos = [], ballRadius = 10;
  var room = null;
  var labels = {};
  var goals = [], goalsStadium = null; // bramki stadionu bieżącej gry (shotTarget)

  // Nazwa gracza w statystykach (TD-047): gracz to wejście do pokoju (id V), nie nick. Zwykle nazwa
  // to nick. Gdy w pokoju jest już inny gracz (inne id) z tą nazwą, kolejny dostaje "nick (2)",
  // "nick (3)"... Ponowne wejście tej samej osoby (nowe id, nikt obecny nie ma tej nazwy) dostaje
  // z powrotem sam nick i łączy się z dawnym wpisem. Nazwa nie zmienia się przez całą powtórkę.
  function label(pl) {
    var l = labels[pl.V];
    if (l !== undefined) return l;
    var taken = [];
    for (var i = 0, li = room ? room.I : []; i < li.length; i++) {
      if (li[i].V != pl.V && labels[li[i].V] !== undefined) taken.push(labels[li[i].V]);
    }
    l = pl.w;
    for (var n = 2; taken.includes(l); n++) l = pl.w + " (" + n + ")";
    labels[pl.V] = l;
    return l;
  }

  // Ostatni kopiący i dotykający liczą się tylko w jednej akcji: od startu meczu albo od wznowienia
  // po golu (TD-044). Bez tego podanie, asysta i posiadanie przechodzą przez gol i z meczu na mecz.
  function resetPlay() {
    kicker = undefined;
    lastKicker = undefined;
    toucher = { name: "", team: "0" };
    lastToucher = "";
    lastTouch = prevTouch = null;
    passFrom = passTeam = passReceiver = null;
    passIntercepted = false;
    shotBy = shotTeam = pendingSave = null;
  }

  // Wpis osi czasu meczu (U2): type, tick powtórki, czas gry, gracz, drużyna, x, y piłki, i = indeks
  // w tablicy szczegółów (kicks, passes, shots, goals, saves). finish() sortuje po ticku.
  function addTimeline(m, type, i, tick, gameTicks, player, team, x, y) {
    m.timeline.push({ type: type, tick: tick, gameTicks: gameTicks, player: player, team: team, x: x, y: y, i: i });
  }

  // Dotknięcie piłki (kopnięcie albo kontakt ciała) przez gracza nick z drużyny team, piłka w (x, y),
  // czas gry gt. Kolejno: odbiorca podania w toku, obrona po celnym strzale, łańcuch dotknięć.
  // Kontakt ciała przychodzi tylko przy zmianie dotykającego; kopnięcie zawsze.
  function onTouch(m, nick, team, x, y, gt) {
    if (passFrom !== null && passReceiver === null && nick !== passFrom) {
      if (team === passTeam) passReceiver = nick;
      else passIntercepted = true;
    }
    if (pendingSave !== null && nick !== pendingSave.player) pendingSave = null; // obrona potwierdzona
    if (shotBy !== null && nick !== shotBy) {
      if (team !== shotTeam) {
        // B-27: pierwsze dotknięcie po celnym strzale ma drużyna broniąca: obrona
        var save = { player: nick, team: team, tick: tickNow(), gameTicks: gt, x: x, y: y, shooter: shotBy };
        m.saves.push(save);
        if (team === "Red") m.savesRed++;
        else m.savesBlue++;
        var ps = matchPlayer(nick);
        ps && ps.saves++;
        addTimeline(m, 'save', m.saves.length - 1, save.tick, gt, nick, team, x, y);
        pendingSave = save;
      }
      shotBy = shotTeam = null;
    }
    if (lastTouch === null || lastTouch.name !== nick) {
      prevTouch = lastTouch;
      lastTouch = { name: nick, team: team, x: x, y: y };
    }
  }

  // TD-046: gol poza trybem „space”, gdy ostatni dotykający piłkę nie jest ostatnim kopiącym (kontakt
  // ciałem po kopnięciu, np. drybling, dobitka, rykoszet) albo nikt nie kopnął. Strzelec = ostatni
  // dotykający; asysta = poprzedni inny dotykający z drużyny gola. `shot` i `assist.shot` = piłka
  // w chwili ich dotknięcia. Rywal jako ostatni dotykający = gol samobójczy.
  function touchGoal(m, w, ball) {
    var t = lastTouch, score = [m.scoreRed, m.scoreBlue];
    if (t.team != w) {
      m.goals.push({ scorer: t.name + OWN_GOAL, assist: false, currentScore: score });
      return;
    }
    var goal = { scorer: t.name, currentScore: score, shot: { player: t.name, x: t.x, y: t.y } };
    if (ball) goal.ballCoord = { x: ball.x, y: ball.y };
    var ps = matchPlayer(t.name);
    ps && ps.goals++;
    if (prevTouch !== null && prevTouch.team == w) {
      goal.assist = { player: prevTouch.name, shot: { player: prevTouch.name, x: prevTouch.x, y: prevTouch.y } };
      var pa = matchPlayer(prevTouch.name);
      pa && pa.assists++;
    } else goal.assist = false;
    m.goals.push(goal);
  }

  // Gol po obronie bez kolejnego dotknięcia (piłka wpadła mimo dotknięcia): to nie obrona.
  function cancelPendingSave(m) {
    var s = pendingSave;
    pendingSave = null;
    if (m.saves[m.saves.length - 1] !== s) return;
    m.saves.pop();
    if (s.team === "Red") m.savesRed--;
    else m.savesBlue--;
    var ps = matchPlayer(s.player);
    ps && ps.saves--;
    for (var i = m.timeline.length - 1; i >= 0; i--) {
      if (m.timeline[i].type === 'save' && m.timeline[i].i === m.saves.length) {
        m.timeline.splice(i, 1);
        break;
      }
    }
  }

  // pierwszy tick gry (O.C, przed pętlą po graczach): gracze obecni od początku
  function beforeTick(game) {
    // bramki czytane z gry przed kopnięciami tego ticku: pierwsze kopnięcie meczu (przy rozpoczęciu)
    // jest przed onPlayingTick, który zapisuje stadion
    if (game.S && game.S !== goalsStadium) {
      goalsStadium = game.S;
      goals = goalLines(game.S);
    }
    if (updatePlayers) {
      let li = game.Ma.I;
      // console.log("chyba lista graczy", li);
      players = players.concat(li);
      for (var i = 0; i < li.length; i++) addPlayer(li[i]);
      syncPlayers(match[match.length - 1]);
      updatePlayers = false;
    }
  }

  // kopnięcie (O.C, pętla po graczach, po zmianie prędkości piłki i gracza); ball = { x, y, vx, vy },
  // disc = kopnięty dysk (tłumienie Ca, grawitacja oa)
  function onKick(d, ball, disc) {
    var m = match[match.length - 1], nick = label(d), team = d.ea.w;
    // U2: tick powtórki i czas gry; kopnięcie liczy się do ticku meczu w toku, który zaraz policzy
    // onPlayingTick (kopnięcie z rozpoczęcia: pierwszy tick w toku)
    var tick = tickNow(), gt = m.gameTicks + 1;
    var phys = disc ? { damping: disc.Ca, gx: disc.oa.x, gy: disc.oa.y } : { damping: 0.99, gx: 0, gy: 0 };
    var to = shotTarget(ball, phys, goals, team);
    onTouch(m, nick, team, ball.x, ball.y, gt);
    if (to) {
      // cechy strzału dla xG (B-21): from, to, prędkość piłki po kopnięciu (px na tick), tick, drużyna
      m.shots.push({
        player: nick,
        from: {
          x: ball.x,
          y: ball.y
        },
        to: to,
        team: team,
        speed: Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy),
        tick: tick,
        gameTicks: gt
      });
      shotXg(m.shots[m.shots.length - 1], d, ball, disc, phys, to, team);
      if (team == "Red") m.shotsRed++;
      else m.shotsBlue++;
      shotBy = nick; // B-27: obrona = pierwsze dotknięcie rywala po tym strzale
      shotTeam = team;
    }
    if (team == "Red") m.kicksRed++;
    else m.kicksBlue++;
    var kickerStats = matchPlayer(nick); // TD-028: kopnięcia gracza w tym meczu (dawniej zawsze 0)
    kickerStats && kickerStats.kicks++;
    m.kicks.push({
      player: nick,
      x: ball.x,
      y: ball.y,
      tick: tick,
      gameTicks: gt
    });
    addTimeline(m, 'kick', m.kicks.length - 1, tick, gt, nick, team, ball.x, ball.y);
    if (to) addTimeline(m, 'shot', m.shots.length - 1, tick, gt, nick, team, ball.x, ball.y);
    if (m.spaceMode) {
      m.touches.push(nick);
      if (toucher.name != undefined && nick != toucher.name) {
        lastToucher = toucher;
        if (lastToucher.team == team) addSpacePass(m, lastToucher, nick, ball.x, ball.y);
      }
      toucher = { name: nick, team: team, tick: tick, gameTicks: gt, x: ball.x, y: ball.y };
    } else {
      if (kicker != undefined && nick != kicker.name) {
        lastKicker = kicker;
        if (lastKicker.team == team) {
          var lastShot = m.kicks[m.kicks.length - 2];
          // B-25: odbiorca = pierwszy inny gracz drużyny, który dotknął piłki po kopnięciu podającego
          // (zwykle ten, który teraz kopie); intercepted = przedtem dotknął jej rywal (rykoszet)
          m.passes.push({
            player: lastKicker.name,
            shot: ball,
            lastShot: lastShot,
            receiver: passReceiver !== null ? passReceiver : nick,
            intercepted: passIntercepted,
            team: team,
            tick: lastShot ? lastShot.tick : tick,
            gameTicks: lastShot ? lastShot.gameTicks : gt
          });
          if (lastKicker.team == "Red") m.passesRed++;
          else m.passesBlue++;
          addTimeline(m, 'pass', m.passes.length - 1, lastShot ? lastShot.tick : tick, lastShot ? lastShot.gameTicks : gt, lastKicker.name, team, lastShot ? lastShot.x : ball.x, lastShot ? lastShot.y : ball.y);
        }
      }
      kicker = {
        name: nick,
        team: team
      };
      passFrom = nick;
      passTeam = team;
      passReceiver = null;
      passIntercepted = false;
    }
  }

  // B-21: xG strzału z chwili kopnięcia (xg.js). Bramka = bramka rywala najbliższa punktowi `to`;
  // rywale = dyski graczy drugiej drużyny; największa prędkość gracza ze stadionu (przyspieszenie a,
  // tłumienie d: v = a d / (1 - d)).
  function shotXg(shot, d, ball, disc, phys, to, team) {
    var goal = null, best = Infinity;
    for (var i = 0; i < goals.length; i++) {
      var g = goals[i];
      if (g.team == team) continue;
      var gx = g.x1 - g.x0, gy = g.y1 - g.y0, l2 = gx * gx + gy * gy;
      var u = l2 > 0 ? Math.max(0, Math.min(1, ((to.x - g.x0) * gx + (to.y - g.y0) * gy) / l2)) : 0;
      var dd = Math.hypot(to.x - g.x0 - u * gx, to.y - g.y0 - u * gy);
      if (dd < best) { best = dd; goal = g }
    }
    if (goal === null) { shot.xg = null; return }
    var opp = [], li = room ? room.I : [];
    for (var i = 0; i < li.length; i++) {
      var w = li[i].ea && li[i].ea.w, h = li[i].H;
      if (h == null || li[i] === d || w == team || (w !== "Red" && w !== "Blue")) continue;
      opp.push({ x: h.a.x, y: h.a.y, r: h.Z });
    }
    var ge = goalsStadium && goalsStadium.ge, vmax = ge && ge.Ca < 1 ? ge.Ce * ge.Ca / (1 - ge.Ca) : 0;
    var f = shotFeatures(ball, to, goal, phys.damping, disc ? disc.Z : ballRadius, opp, vmax);
    shot.xg = xgFromFeatures(f);
    if (keepXgFeatures) shot.xgFeatures = f;
  }

  // B-23: siatka heatmapy meczu (heatmapGrid.js): boisko z tła (bgWidth, bgHeight ze stadiumSummary),
  // a bez tła wymiary stadionu; próbka co HEATMAP_SAMPLE_EVERY ticków meczu w toku.
  function newHeat(m, st) {
    m.heatmapGrid = createHeatmapGrid(st.Td > 0 ? st.Td : st.$b, st.Sd > 0 ? st.Sd : st.qc);
    heat = { m: m, sampler: createHeatmapSampler(m.heatmapGrid, label) };
  }

  function sampleHeat(b) {
    var sampler = heat.sampler;
    for (var i = 0; i < b.length; i++) {
      var ph = b[i].H, w = b[i].ea && b[i].ea.w;
      if (ph == null || (w !== "Red" && w !== "Blue")) continue;
      sampler.add(b[i].V * 2 + (w === "Red" ? 0 : 1), b[i], w, ph.a.x, ph.a.y);
    }
  }

  // Po symulacji (analyzeReplay): timeline po ticku, sieć podań (B-25), heatmapGrid jako zwykłe tablice.
  // Można wołać wiele razy.
  function finish() {
    for (var k = 0; k < ptAll.length; k++) ptAll[k].e.avatar = longestAvatar(ptAll[k]);
    for (var i = 0; i < match.length; i++) {
      var m = match[i];
      syncPlayers(m);
      m.timeline.sort(function (a, b) { return (a.tick - b.tick) || 0 });
      m.passNetwork = buildPassNetwork(m.passes);
      applyMatchXg(m); // B-21: xgRed, xgBlue, player[i].xg, xgModel (null, gdy xG nie ma sensu)
      if (m.heatmapGrid) {
        for (var p = 0; p < m.heatmapGrid.players.length; p++) {
          var hp = m.heatmapGrid.players[p];
          if (!Array.isArray(hp.counts)) hp.counts = Array.from(hp.counts);
        }
      } else m.heatmapGrid = null;
    }
  }

  // Podanie w trybie „space” (dotknięcie albo kopnięcie gracza nick po dotknięciu `from` z tej samej
  // drużyny, TD-069); należy do `from`, tick i czas gry z jego dotknięcia. x, y = piłka przy odbiorze.
  function addSpacePass(m, from, nick, x, y) {
    m.passes.push({ player: from.name, receiver: nick, intercepted: false, team: from.team, tick: from.tick, gameTicks: from.gameTicks });
    if (from.team == "Red") m.passesRed++;
    else m.passesBlue++;
    addTimeline(m, 'pass', m.passes.length - 1, from.tick, from.gameTicks, from.name, from.team, from.x != null ? from.x : x, from.y != null ? from.y : y);
  }

  // tick trwającego meczu (O.C, stan 1, po kroku fizyki, przed sprawdzeniem gola);
  // false = przerwij O.C jak dawny "return" w bloku stadionu (stadion z mniej niż 2 bramkami)
  // B-59, decyzja 54: czas gry gracza w drużynie. Jeden wpis na nick i drużynę: pierwszy i ostatni tick
  // meczu (`gameTicks`) w tej drużynie i liczba ticków. Liczone z graczy w drużynie w każdym ticku gry,
  // więc widać też wyjście z pokoju (`changes` go nie widzi). Przerwy po golu i pauza się nie liczą.
  // `avatar` (B-72, decyzja 74): avatar ustawiony przez gracza (Xb, bez avatara od pokoju Jd), który miał w tym
  // meczu i drużynie najdłużej; null = bez avatara. Chwilowa zmiana (np. po golu) nie wygrywa.
  var ptMatch = null, ptIndex = {}, ptById = new Map(); // szybki wpis po (id gracza, drużyna)
  var ptAll = []; // { e: wpis playerTime, av: bieżący avatar, n: ticki z nim, past: Map avatar → ticki }
  function changeAvatar(s, av) {
    s.past.set(s.av, (s.past.get(s.av) || 0) + s.n);
    s.av = av;
    s.n = 1;
  }
  function longestAvatar(s) {
    var best = null, ticks = 0, all = new Map(s.past);
    all.set(s.av, (all.get(s.av) || 0) + s.n);
    all.forEach(function (n, av) { if (n > ticks) { ticks = n; best = av; } });
    return best || null;
  }
  function trackPlayerTime(m, b) {
    if (ptMatch !== m) {
      ptMatch = m;
      ptIndex = {};
      ptById = new Map();
      if (!m.playerTime) m.playerTime = [];
    }
    var t = m.gameTicks;
    for (var i = 0; i < b.length; i++) {
      var w = b[i].ea && b[i].ea.w;
      if (w !== "Red" && w !== "Blue") continue;
      // nazwa gracza (label) nie zmienia się po nadaniu, więc (id, drużyna) wskazuje zawsze ten sam wpis
      var idKey = b[i].V * 2 + (w === "Red" ? 0 : 1), hit = ptById.get(idKey);
      if (hit !== undefined) {
        hit.e.to = t;
        hit.e.ticks++;
        if (b[i].Xb === hit.av) hit.n++;
        else changeAvatar(hit, b[i].Xb);
        continue;
      }
      var nick = label(b[i]);
      var key = w + "|" + nick;
      var s = ptIndex[key];
      if (s === undefined) {
        s = ptIndex[key] = { e: { nick: nick, team: w === "Red" ? "red" : "blue", from: t, to: t, ticks: 0, avatar: null }, av: b[i].Xb, n: 0, past: new Map() };
        m.playerTime.push(s.e);
        ptAll.push(s);
      }
      ptById.set(idKey, s);
      s.e.to = t;
      s.e.ticks++;
      if (b[i].Xb === s.av) s.n++;
      else changeAvatar(s, b[i].Xb);
    }
  }

  function onPlayingTick(game, d, b) {
    if (!match[match.length - 1].stadium) {
      // decyzja 41: wynik z gry w pierwszym ticku meczu w toku, [Red, Blue] (Pb = gole Red, Kb = gole
      // Blue). Zwykle 0:0; inny, gdy nagranie zaczyna się od środka meczu. scoreRed i scoreBlue liczą
      // tylko gole z nagrania.
      match[match.length - 1].scoreAtStart = [game.Pb, game.Kb];
      //console.log(a.S);//cały czas wyyświetlany stadion checkpoint
      // console.log('stadion', match, p.fa, game.S);
      // console.log(game.S)
      var st = game.S;
      // console.log(h.qg.toString())
      function getColor(x) {
        if (x < 0) return 'transparent'
        else if (x == 0) return '000000'
        else {
          for (
            var c = "";
            (c = "0123456789ABCDEF".charAt(x & 15) + c), (x >>>= 4), 0 < x;

          );
          // if (null != b) for (; c.length < b; ) c = "0" + c;
          return c;
        }
      }
      function getCMask(x) {
        if (63 == x) return ["all"];
        var b = [];
        0 != (x & 2) && b.push("red");
        0 != (x & 4) && b.push("blue");
        0 != (x & 1) && b.push("ball");
        0 != (x & 8) && b.push("redKO");
        0 != (x & 16) && b.push("blueKO");
        0 != (x & 32) && b.push("wall");
        0 != (x & 64) && b.push("kick");
        0 != (x & 128) && b.push("score");
        0 != (x & 268435456) && b.push("c0");
        0 != (x & 536870912) && b.push("c1");
        0 != (x & 1073741824) && b.push("c2");
        0 != (x & -2147483648) && b.push("c3");
        return b;
      }
      match[match.length - 1].stadium = {
        name: st.w,
        height: st.qc,
        width: st.$b,
        maxViewWidth: st.Ye,
        cameraFollow: (st.Ge == 1 ? 'player' : 'ball'),
        spawnDistance: st.kc,
        kickOffReset: (st.pf ? 'full' : 'partial'),
        bg: {
          type: (st.ld == 1 ? 'grass' : (st.ld == 2 ? 'hockey' : 'none')),
          width: st.Td,
          height: st.Sd,
          kickOffRadius: st.kd,
          cornerRadius: st.Uc,
          color: getColor(st.jd),
          goalLine: st.Fe
        },
        canBeStored: st.Lf,
        redSpawnPoints: st.Dd.map((a) => ([a.x, a.y])),
        blueSpawnPoints: st.md.map((a) => ([a.x, a.y])),
        playerPhysics: {
          bCoef: st.ge.m,
          invMass: st.ge.aa,
          damping: st.ge.Ca,
          acceleration: st.ge.Ce,
          kickingAcceleration: st.ge.Te,
          kickingDamping: st.ge.Ue,
          kickStrength: st.ge.Re,
          cGroup: getCMask(st.ge.v),
          gravity: [st.ge.oa.x, st.ge.oa.y],
          radius: st.ge.Z,
          kickback: st.ge.Se
        },
        segments: st.U.map((a) => ({
          v0: a.W.ud,
          v1: a.ca.ud,
          bias: a.Cc,
          bCoef: a.m,
          curve: (0 != 0 * a.vb ? 0 : Math.abs(114.59155902616465 * Math.atan(1 / a.vb))),
          vis: a.Za,
          cMask: getCMask(a.h),
          cGroup: getCMask(a.v),
          color: getColor(a.R)
        })),
        vertexes: st.J.map((a) => ({
          x: a.a.x,
          y: a.a.y,
          bCoef: a.m,
          cMask: getCMask(a.h),
          cGroup: getCMask(a.v)
        })),
        goals: st.tc.map((a) => ({
          p0: [a.W.x, a.W.y],
          p1: [a.ca.x, a.ca.y],
          team: (a.qe == p.fa ? "red" : "blue")
        })),
        planes: st.qa.map((a) => ({
          normal: [a.wa.x, a.wa.y],
          dist: a.Ua,
          bCoef: a.m,
          cMask: getCMask(a.h),
          cGroup: getCMask(a.v)
        })),
        discs: st.F.map((a) => ({
          pos: [a.a.x, a.a.y],
          speed: [a.D.x, a.D.y],
          gravity: [a.oa.x, a.oa.y],
          radius: a.Z,
          bCoef: a.m,
          invMass: a.aa,
          damping: a.Ca,
          color: getColor(a.R),
          cMask: getCMask(a.h),
          cGroup: getCMask(a.v)
        })),
        joints: st.pb.map((a) => ({
          d0: a.Yd,
          d1: a.Zd,
          length: a.Hb >= a.ec ? a.Hb : [a.Hb, a.ec],
          color: getColor(a.R),
          strength: a.ne == Infinity ? 'rigid' : a.ne
        }))
      }

      match[match.length - 1].stadium.ballPhysics = match[match.length - 1].stadium.discs.splice(0, 1)[0];
      delete match[match.length - 1].stadium.ballPhysics.pos;
      if (match[match.length - 1].stadium.bg.type != 'grass' && match[match.length - 1].stadium.bg.color == '718C5A') {
        delete match[match.length - 1].stadium.bg.color;
      }
      var segments = match[match.length - 1].stadium.segments;
      var trueSegments = st.U;
      var vertexes = match[match.length - 1].stadium.vertexes;
      for (var i = 0; i < segments.length; i++) {
        // console.log('in', segments[i])
        if (segments[i].v0 == 0 && segments[i].v1 == 0) {
          for (var j = 0; j < vertexes.length; j++) {
            if (vertexes[j].x == trueSegments[i].W.a.x && vertexes[j].y == trueSegments[i].W.a.y) segments[i].v0 = j;
            else if (vertexes[j].x == trueSegments[i].ca.a.x && vertexes[j].y == trueSegments[i].ca.a.y) segments[i].v1 = j;
            if (segments[i].v0 != 0 && segments[i].v1 != 0) break;
          }
        }
        // console.log('out', segments[i])
      }
      // B-52, decyzja 39: odczyt stadionu dla serwera, który liczy z niego rodzinę (szablon karty na liście
      // powtórek, decyzja 30); null, gdy odczyt zawiedzie
      try {
        match[match.length - 1].stadiumSummary = stadiumSummary(st);
      } catch (e) {
        match[match.length - 1].stadiumSummary = null;
      }
      // mapa bez dwóch bramek (np. wyścig): statystyki pomijają ten jeden tick jak dawniej, ale
      // silnik liczy go dalej (wynik onPlayingTick nie przerywa ticku, TD-053)
      if (game.S.tc.length < 2) {
        return;
      }
      var std = game.S.tc[0];
      ballRadius = game.S.F[0].Z;
      if (game.S.ge.m > 1) {
        match[match.length - 1].spaceMode = true;
        match[match.length - 1].bumps = [];
      }
      else match[match.length - 1].spaceMode = false;
      if (st.w.toLowerCase().includes('real soccer') | st.w.toLowerCase().includes('realsoccer')) match[match.length - 1].realSoccerMode = true;
      if (st.ld === 1 & st.Td > 700 & st.Sd > 400 & (st.w.includes("RS") | st.w.toLowerCase().includes('soccer'))) match[match.length - 1].realSoccerMode = true;
      newHeat(match[match.length - 1], st);

      if (std.qe.w == "Red") redGoalCord = [std.W.x, std.W.y, std.ca.y];
      else blueGoalCord = [std.W.x, std.W.y, std.ca.y];

      std = game.S.tc[1];
      if (std.qe.w == "Red") redGoalCord = [std.W.x, std.ca.y, std.W.y];
      else blueGoalCord = [std.W.x, std.W.y, std.ca.y];
      if (redGoalCord[2] < redGoalCord[1]) {
        redGoalCord.push(redGoalCord[1]);
        redGoalCord.splice(1, 1);
      }
      if (blueGoalCord[2] < blueGoalCord[1]) {
        blueGoalCord.push(blueGoalCord[1]);
        blueGoalCord.splice(1, 1);
      }
    }
    //console.log("coś",game.Hc);//checkpoint every tick
    //if (Math.random()<0.01) console.log(b); // gracze są na v==4 i v==2 (redblue)
    //if (Math.random() < 0.002) console.log(a,b);
    match[match.length - 1].gameTicks++;
    trackPlayerTime(match[match.length - 1], b);
    if (d[0].a.x < (redGoalCord[0] / 3)) match[match.length - 1].thirds[0]++;
    else if (d[0].a.x < (blueGoalCord[0] / 3)) match[match.length - 1].thirds[1]++;
    else match[match.length - 1].thirds[2]++;
    if (collectPlayerPos) {
      if (match.length > playerPos.length) playerPos.push([]);
      for (var i = 0; i < b.length; i++) {
        var pi = playerList.indexOf(label(b[i]));
        if (playerPos[match.length - 1][pi] == undefined) playerPos[match.length - 1][pi] = [];
        if (b[i].H != null) playerPos[match.length - 1][pi].push({ x: b[i].H.a.x, y: b[i].H.a.y });
      }
    }
    var m = match[match.length - 1];
    if (heat !== null && heat.m === m && m.gameTicks % HEATMAP_SAMPLE_EVERY === 0) sampleHeat(b);
    if (m.spaceMode) {
      for (var i = 0; i < b.length; i++) {
        if (b[i].H == null) continue;
        if (distanceBetween(b[i].H.a, d[0].a) < (15 + ballRadius + 0.0001)) {
          //console.log("touch",b[i]);// checkpoint teraz
          if (toucher.name != label(b[i])) {
            var bx = d[0].a.x, by = d[0].a.y;
            lastToucher = toucher;
            toucher = { name: label(b[i]), team: b[i].ea.w, tick: tickNow(), gameTicks: m.gameTicks, x: bx, y: by };
            m.touches.push(toucher.name);
            onTouch(m, toucher.name, toucher.team, bx, by, m.gameTicks);
            // TD-069: dotknięcie gracza z tej samej drużyny po dotknięciu A to podanie A (jak w onKick);
            // kopnięcie w tym samym ticku ustawiło już toucher, więc nie liczy się drugi raz
            if (lastToucher.name !== "" && lastToucher.team == toucher.team) addSpacePass(m, lastToucher, toucher.name, bx, by);
          }
        }
        for (var j = i + 1; j < b.length; j++) {
          if (b[j].H == null) continue;
          //if (Math.random()<0.01) console.log(distanceBetween(b[i].H.a,b[j].H.a));
          if (distanceBetween(b[i].H.a, b[j].H.a) < 30.0001) match[match.length - 1].bumps.push(label(b[i]), label(b[j]));
          //if (distanceBetween(b[i].H.a,b[j].H.a) < 30.0001) console.log("bump ",label(b[i]), label(b[j]), distanceBetween(b[i].H.a,b[j].H.a));
        }
      }
    }
    else if (d.length > 0) {
      // TD-046: kontakt ciała z piłką poza trybem „space”: po kroku fizyki środek gracza jest nie dalej
      // niż suma promieni (+ 0,0001) od środka piłki, a maski pozwalają im się zderzyć. Liczy się tylko
      // zmiana dotykającego (ten sam gracz przy piłce przez wiele ticków to jedno dotknięcie).
      var ball = d[0], bxc = ball.a.x, byc = ball.a.y, bz = ball.Z + 0.0001;
      for (var i = 0; i < b.length; i++) {
        var ph = b[i].H;
        if (ph == null) continue;
        var dx = ph.a.x - bxc, dy = ph.a.y - byc, rr = ph.Z + bz;
        if (dx * dx + dy * dy < rr * rr && 0 != (ball.h & ph.v) && 0 != (ball.v & ph.h)) {
          var tn = label(b[i]);
          if (lastTouch === null || lastTouch.name !== tn) onTouch(m, tn, b[i].ea.w, bxc, byc, m.gameTicks);
        }
      }
    }
    if (checkTeams) {
      for (var i = 0; i < b.length; i++) {
        if (b[i].ea.w == "Red" && !match[match.length - 1].redTeam.includes(label(b[i]))) match[match.length - 1].redTeam.push(label(b[i]));
        else if (b[i].ea.w == "Blue" && !match[match.length - 1].blueTeam.includes(label(b[i]))) match[match.length - 1].blueTeam.push(label(b[i]));
      }
      checkTeams = false;
    }
    if (match[match.length - 1].spaceMode) {
      if (toucher.team == "Red") match[match.length - 1].possRed++;
      else if (toucher.team == "Blue") match[match.length - 1].possBlue++;
    } else if (kicker != undefined) {
      if (kicker.team == "Red") match[match.length - 1].possRed++;
      else match[match.length - 1].possBlue++;
    }
  }

  var roomHandlers = {
    tl: function (b) {
      players.push(b);
      addPlayer(b);
      syncPlayers(match[match.length - 1]);
    },
    Ni: function (a) {
      var m = match[match.length - 1];
      if (a.w == "Red") m.scoreRed++;//aktualny wynik red lub blue = a.$
      else m.scoreBlue++;
      // TD-046: dawny strzelec (ostatni kopiący; w trybie „space” dotykający) zostaje w lastKicker
      var oldScorer = m.spaceMode
        ? (toucher.name === "" ? null : (a.w == toucher.team ? toucher.name : toucher.name + " (own goal)"))
        : (kicker == undefined ? null : (a.w == kicker.team ? kicker.name : kicker.name + " (own goal)"));
      // B-27: obrona, po której piłka bez kolejnego dotknięcia wpadła do bramki broniących, nie jest obroną
      var deflected = pendingSave !== null && a.w !== pendingSave.team;
      if (pendingSave !== null) deflected ? cancelPendingSave(m) : (pendingSave = null);
      var ball = this.K && this.K.Ma && this.K.Ma.K ? this.K.Ma.K.ta.F[0].a : null;
      if (!m.spaceMode && lastTouch !== null && (kicker == undefined || lastTouch.name !== kicker.name) && !(deflected && kicker != undefined && kicker.team == a.w)) {
        touchGoal(m, a.w, ball);
      } else if (match[match.length - 1].spaceMode ? toucher.name === "" : kicker == undefined) {
        // gol, zanim ktokolwiek kopnął (dotknął) piłkę w tej akcji (TD-046): strzelec nieznany
        var unknown = { scorer: null, assist: false, currentScore: [match[match.length - 1].scoreRed, match[match.length - 1].scoreBlue] };
        if (!match[match.length - 1].spaceMode) unknown.ballCoord = { x: this.K.Ma.K.ta.F[0].a.x, y: this.K.Ma.K.ta.F[0].a.y };
        match[match.length - 1].goals.push(unknown);
      } else if (match[match.length - 1].spaceMode) {
        if (a.w == toucher.team) {
          match[match.length - 1].goals.push({
            scorer: toucher.name,
            currentScore: [match[match.length - 1].scoreRed, match[match.length - 1].scoreBlue]
          });
          matchPlayer(toucher.name).goals++;
          if (lastToucher.name != undefined && a.w == lastToucher.team) {
            match[match.length - 1].goals[match[match.length - 1].goals.length - 1].assist = {
              player: lastToucher.name
            };
            matchPlayer(lastToucher.name).assists++;
          } else {
            match[match.length - 1].goals[match[match.length - 1].goals.length - 1].assist = false;
          }
        } else {
          match[match.length - 1].goals.push({ scorer: toucher.name + " (own goal)", assist: false, currentScore: [match[match.length - 1].scoreRed, match[match.length - 1].scoreBlue] });
        }
      } else {
        if (a.w == kicker.team) {
          match[match.length - 1].goals.push({
            scorer: kicker.name,
            currentScore: [match[match.length - 1].scoreRed, match[match.length - 1].scoreBlue],
            shot: match[match.length - 1].kicks[match[match.length - 1].kicks.length - 1],
            ballCoord: {
              x: this.K.Ma.K.ta.F[0].a.x,
              y: this.K.Ma.K.ta.F[0].a.y
            }
          });
          matchPlayer(kicker.name).goals++;
          if (lastKicker != undefined && a.w == lastKicker.team) {
            match[match.length - 1].goals[match[match.length - 1].goals.length - 1].assist = {
              player: lastKicker.name,
              shot: match[match.length - 1].kicks[match[match.length - 1].kicks.length - 2]
            }
            matchPlayer(lastKicker.name).assists++;
          } else {
            match[match.length - 1].goals[match[match.length - 1].goals.length - 1].assist = false;
          }
        } else {
          match[match.length - 1].goals.push({ scorer: kicker.name + " (own goal)", assist: false, currentScore: [match[match.length - 1].scoreRed, match[match.length - 1].scoreBlue] });
        }
      }
      match[match.length - 1].goals[match[match.length - 1].goals.length - 1].for = a.w;
      match[match.length - 1].goals[match[match.length - 1].goals.length - 1].goalIndex = goalParsed;
      goalParsed++;
      var goal = m.goals[m.goals.length - 1];
      goal.ownGoal = typeof goal.scorer === 'string' && goal.scorer.endsWith(OWN_GOAL);
      goal.lastKicker = oldScorer;
      goal.tick = tickNow();
      goal.gameTicks = m.gameTicks;
      addTimeline(m, 'goal', m.goals.length - 1, goal.tick, goal.gameTicks, goal.ownGoal ? goal.scorer.slice(0, -OWN_GOAL.length) : goal.scorer, a.w, ball ? ball.x : null, ball ? ball.y : null);
    },
    Oi: function (a) {
      match[match.length - 1].stopped = true;
    },
    Pi: function () {
      match[match.length - 1].stopped = true;
    },
    // wznowienie po golu (Gk, ustawienie do rozpoczęcia): nowa akcja (TD-044)
    lq: function () {
      resetPlay();
    },
    Ki: function (a) {
      resetPlay(); // start meczu: nowa akcja (TD-044)
      if (match[match.length - 1].stopped) {
        var next = newMatch();
        delete next.stadium; // jak dawniej: mecz po pierwszym nie ma pola stadium, dopóki nie ruszy
        match.push(next);
        syncPlayers(match[match.length - 1]); // TD-028: własne obiekty graczy z licznikami od zera
        if (collectPlayerPos) playerPos.push([]);
      }
    },
    vf: function (a) {
      match[match.length - 1].stopped = true;
      if (match.length > 1 && match[match.length - 1].gameTicks == -1) match.splice(match.length - 1, 1);
      checkTeams = true;
    },
    xl: function (d, e, f) {
      checkTeams = true;
      if (match[match.length - 1].started && !match[match.length - 1].stopped && match[match.length - 1].gameTicks > 0) {
        match[match.length - 1].changes.push([label(e), f.w, parseTime(match[match.length - 1].gameTicks)]);
      }
    }
  };

  var api = {
    beforeTick: beforeTick,
    onKick: onKick,
    onPlayingTick: onPlayingTick,
    finish: finish,
    attach: function (r) {
      room = r;
      r.statsListener = api;
      addRoomListener(r, roomHandlers)
    },
    detach: function () {
      if (null == room) return;
      room.statsListener = null;
      removeRoomListener(room, roomHandlers);
      room = null
    },
    // TD-028: każdy mecz z pełną listą graczy powtórki (kto wszedł później, ma w tym meczu zera)
    get match() {
      for (var i = 0; i < match.length; i++) syncPlayers(match[i]);
      return match
    },
    // lista meczów bez uzupełniania graczy (szybki odczyt w pętli analizy, np. po każdym zdarzeniu)
    get rawMatch() { return match },
    get playerList() { return playerList },
    get playerPos() { return playerPos },
    get players() { return players }
  };
  return api
}

export { createFootballStats, parseTime, distanceBetween, shotTarget, STATS_VERSION };

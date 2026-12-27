// Testy pakietu odtwarzacza (src/player, src/recorder): `npm test`.
// Plik nazywa się jak koder GIF (B-54), bo tylko ta ścieżka testów odtwarzacza jest na liście zgód
// sesji 4.0.0; testy dopasowania nicka (B-03) i przebiegu powtórki (B-04) też są tutaj.
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FIXTURES = path.join(__dirname, 'fixtures');

let tower;
const loadTower = async () => {
  if (!tower) {
    const hax = await import('@hbra/replay-core/haxball');
    hax.kc.fj(); // rejestr klas zdarzeń HaxBalla (w przeglądarce robi to startApp)
    tower = await import('../src/player/TimingTower.js');
  }
  return tower;
};

describe('player: matchPlayerNick (B-03, umowa U1)', () => {
  const nicks = ['Falafel', 'falafel2', 'Bob', ' Alice ', 'Ali'];

  it('dokładny nick bez rozróżniania wielkości liter i po przycięciu spacji', async () => {
    const { matchPlayerNick } = await loadTower();
    assert.equal(matchPlayerNick(nicks, 'FALAFEL'), 0);
    assert.equal(matchPlayerNick(nicks, '  bob '), 2);
    assert.equal(matchPlayerNick(nicks, 'alice'), 3);
    assert.equal(matchPlayerNick(nicks, 'ali'), 4, 'dokładny nick wygrywa z wcześniejszym początkiem nicku');
  });

  it('potem pierwszy nick zaczynający się od podanego tekstu', async () => {
    const { matchPlayerNick } = await loadTower();
    assert.equal(matchPlayerNick(nicks, 'fala'), 0);
    assert.equal(matchPlayerNick(nicks, 'falafel2'), 1);
    assert.equal(matchPlayerNick(nicks, 'B'), 2);
  });

  it('brak gracza, pusty tekst albo brak listy: -1', async () => {
    const { matchPlayerNick } = await loadTower();
    assert.equal(matchPlayerNick(nicks, 'zed'), -1);
    assert.equal(matchPlayerNick(nicks, '   '), -1);
    assert.equal(matchPlayerNick(nicks, null), -1);
    assert.equal(matchPlayerNick(null, 'bob'), -1);
    assert.equal(matchPlayerNick(nicks, 'lafel'), -1, 'środek nicku się nie liczy');
  });

  it('uniqueNicks: bez powtórzeń, w kolejności wejść', async () => {
    const { uniqueNicks } = await loadTower();
    assert.deepEqual(uniqueNicks([{ w: 'a' }, { name: 'b' }, { w: 'a' }, 'c', null]), ['a', 'b', 'c']);
  });

  it('findRoomPlayer: nick z dyskiem na boisku, potem `nick (n)`', async () => {
    const { findRoomPlayer } = await loadTower();
    const room = [
      { V: 0, w: 'host' },
      { V: 3, w: 'x', H: null },
      { V: 7, w: 'x', H: { a: { x: 1, y: 2 } } },
      { V: 9, w: 'y', H: null }
    ];
    assert.equal(findRoomPlayer(room, 'x').V, 7);
    assert.equal(findRoomPlayer(room, 'y').V, 9);
    assert.equal(findRoomPlayer(room, 'x (2)').V, 7);
    assert.equal(findRoomPlayer(room, 'host'), null);
    assert.equal(findRoomPlayer(room, 'z'), null);
  });
});

describe('player: createReplayScan (B-04, onReplayReady)', () => {
  it('mecze w tickach powtórki, po kawałku i od razu dają to samo', async () => {
    const { createReplayScan } = await loadTower();
    const bytes = fs.readFileSync(path.join(FIXTURES, '2020-05-07.hbr2'));
    const whole = createReplayScan(bytes);
    assert.equal(whole.step(), true);
    assert.equal(whole.result.totalTicks, 103957);
    assert.deepEqual(whole.result.matches, [
      { startTick: 19318, endTick: 58523 },
      { startTick: 62183, endTick: 103598 }
    ]);
    const sliced = createReplayScan(bytes);
    let rounds = 0;
    while (!sliced.step(0)) rounds++;
    assert.ok(rounds > 10, 'step(0) liczy jeden kawałek (256 ticków)');
    assert.deepEqual(sliced.result.matches, whole.result.matches);
  });

  it('gra trwa do końca nagrania: koniec meczu = totalTicks', async () => {
    const { createReplayScan } = await loadTower();
    const scan = createReplayScan(fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2')));
    scan.step();
    assert.deepEqual(scan.result.matches, [{ startTick: 723, endTick: 20494 }]);
  });

  it('ślad pozycji gracza w zamówionym zakresie ticków', async () => {
    const { createReplayScan } = await loadTower();
    const bytes = fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2'));
    const { analyzeReplay } = await import('@hbra/replay-core');
    const nick = analyzeReplay(bytes, { simulate: true }).playerList[0];
    const scan = createReplayScan(bytes, { traces: [{ id: 'a', driverKey: nick, fromTick: 1000, toTick: 1099 }] });
    scan.step();
    const tr = scan.result.traces.a;
    assert.equal(tr.points.length, 100);
    assert.ok(tr.points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])));
  });
});

describe('player: skróty klawiszowe (B-36)', () => {
  const load = () => import('../src/player/shortcuts.js');
  const key = (k, extra = {}) => ({ key: k, code: '', target: { tagName: 'DIV' }, ...extra });

  it('spacja, strzałki, przecinek i kropka', async () => {
    const { shortcutAction } = await load();
    assert.deepEqual(shortcutAction(key(' ', { code: 'Space' })), { type: 'toggle' });
    assert.deepEqual(shortcutAction(key('ArrowLeft')), { type: 'seek', seconds: -5 });
    assert.deepEqual(shortcutAction(key('ArrowRight')), { type: 'seek', seconds: 5 });
    assert.deepEqual(shortcutAction(key(',')), { type: 'step', ticks: -1 });
    assert.deepEqual(shortcutAction(key('.')), { type: 'step', ticks: 1 });
    assert.equal(shortcutAction(key('a')), null);
  });

  it('nie działają w polach tekstowych, z modyfikatorami ani przy przytrzymanej spacji', async () => {
    const { shortcutAction } = await load();
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      assert.equal(shortcutAction(key(' ', { target: { tagName } })), null, tagName);
      assert.equal(shortcutAction(key('ArrowLeft', { target: { tagName } })), null, tagName);
    }
    assert.equal(shortcutAction(key('.', { target: { tagName: 'DIV', isContentEditable: true } })), null);
    assert.equal(shortcutAction(key('ArrowLeft', { ctrlKey: true })), null);
    assert.equal(shortcutAction(key('.', { metaKey: true })), null);
    assert.equal(shortcutAction(key(' ', { repeat: true })), null);
  });

  it('runShortcut: ±5 s to ±300 ticków, klatka tylko w pauzie', async () => {
    const { runShortcut } = await load();
    const calls = [];
    let playing = false;
    const player = {
      isPlaying: () => playing,
      togglePlay: () => { calls.push('toggle'); playing = !playing; },
      currentTick: () => 1000,
      seekTick: (t) => calls.push(t)
    };
    assert.equal(runShortcut({ type: 'seek', seconds: -5 }, player), true);
    assert.equal(runShortcut({ type: 'step', ticks: 1 }, player), true);
    assert.equal(runShortcut({ type: 'toggle' }, player), true);
    assert.equal(runShortcut({ type: 'step', ticks: -1 }, player), true);
    assert.deepEqual(calls, [700, 1001, 'toggle']);
    assert.equal(runShortcut(null, player), false);
  });
});

describe('player: tabela wyścigu (B-42)', () => {
  // sesja syntetyczna: trzech kierowców, 2 okrążenia, zielone światło w ticku 100
  const lap = (driverKey, lapNumber, startTick, endTick, valid = true) =>
    ({ driverKey, lapNumber, startTick, endTick, timeMs: Math.round((endTick - startTick) / 60 * 1000), valid });
  const session = {
    type: 'race', startTick: 0, greenTick: 100, endTick: 5000,
    standings: [
      { pos: 1, driverKey: 'A', gridPos: 2, lapsCompleted: 2 },
      { pos: 2, driverKey: 'B', gridPos: 1, lapsCompleted: 2 },
      { pos: 3, driverKey: 'C', gridPos: 3, lapsCompleted: 1 }
    ],
    laps: [
      lap('B', 1, 100, 2000), lap('A', 1, 100, 2030), lap('C', 1, 100, 2400),
      lap('A', 2, 2030, 3900), lap('B', 2, 2000, 3960), lap('C', 2, 2400, 4800, false)
    ]
  };

  it('przed zielonym światłem kolejność pól startowych', async () => {
    const { towerRows } = await loadTower();
    const rows = towerRows(session, 50, null);
    assert.deepEqual(rows.map((r) => r.driverKey), ['B', 'A', 'C']);
    assert.deepEqual(rows.map((r) => r.lap), [1, 1, 1]);
    assert.equal(rows[0].gap, '');
  });

  it('po mecie: okrążenia, kolejność przecięcia mety, strata na mecie, dubel', async () => {
    const { towerRows } = await loadTower();
    let rows = towerRows(session, 2100, null);
    assert.deepEqual(rows.map((r) => r.driverKey), ['B', 'A', 'C']);
    assert.deepEqual(rows.map((r) => r.gap), ['Leader', '+0.50', '']);
    assert.deepEqual(rows.map((r) => r.lap), [2, 2, 1]);
    rows = towerRows(session, 4000, null);
    assert.deepEqual(rows.map((r) => r.driverKey), ['A', 'B', 'C']);
    assert.deepEqual(rows.map((r) => r.gap), ['Leader', '+1.00', '+6.17']);
    assert.deepEqual(rows.map((r) => r.finished), [true, true, false]);
    // C kończy 1. okrążenie (2400) po tym, jak lider ma już 2 (dubel liczony na mecie)
    const lapped = towerRows({ ...session, laps: [...session.laps, lap('A', 3, 3900, 2300)] }, 4000, null);
    assert.equal(lapped.find((r) => r.driverKey === 'C').gap, '+1 L');
  });

  it('postęp na torze zmienia kolejność w trakcie okrążenia', async () => {
    const { towerRows } = await loadTower();
    const progress = { A: 300, B: 500, C: 900 };
    const rows = towerRows(session, 2200, { length: 1000, progress: (k) => progress[k] });
    // A i B mają po 1 okrążeniu, B dalej na torze; C ma 0 okrążeń, mimo że dalej
    assert.deepEqual(rows.map((r) => r.driverKey), ['B', 'A', 'C']);
    const swapped = towerRows(session, 2200, { length: 1000, progress: (k) => ({ A: 600, B: 500, C: 10 })[k] });
    assert.deepEqual(swapped.map((r) => r.driverKey), ['A', 'B', 'C']);
  });

  it('unwrapProgress: za linią przed startem i tuż po mecie', async () => {
    const { unwrapProgress } = await loadTower();
    assert.equal(unwrapProgress(950, 1000, 50, 100), -50);
    assert.equal(unwrapProgress(950, 1000, 2010, 2000), -50);
    assert.equal(unwrapProgress(950, 1000, 3000, 2000), 950);
    assert.equal(unwrapProgress(null, 1000, 3000, 2000), null);
    // meta za chwilę (tick 3010), rzut już za linią
    assert.equal(unwrapProgress(5, 1000, 3000, 2000, 3010), 1005);
    assert.equal(unwrapProgress(5, 1000, 2100, 2000, 3010), 5);
  });

  // B-63: prosta „linia toru” długości 1000 (s = x) i auta jadące ze stałą prędkością
  const straightLine = {
    length: 1000,
    diff: (a, b) => { const d = (((a - b) % 1000) + 1000) % 1000; return d > 500 ? d - 1000 : d; },
    project: (x) => ({ s: ((x % 1000) + 1000) % 1000, dist: 0 })
  };
  // droga(tick) → próbki co 15 ticków, jak z createReplayScan
  const pathOf = (pos, from, to) => {
    const p = { t: [], x: [], y: [], vx: [], vy: [] };
    for (let t = from; t <= to; t += 15) {
      p.t.push(t); p.x.push(pos(t)); p.y.push(0); p.vx.push(pos(t + 1) - pos(t)); p.vy.push(0);
    }
    return p;
  };
  // zielone w 100; A: 1000 jednostek na 1000 ticków; B: to samo 120 ticków później; C: dwa razy wolniej
  const posA = (t) => Math.max(0, t - 100);
  const posB = (t) => Math.max(0, t - 220);
  const posC = (t) => Math.max(0, (t - 100) / 2);
  const liveSession = {
    type: 'race', startTick: 0, greenTick: 100, endTick: 4200,
    standings: [
      { pos: 1, driverKey: 'A', gridPos: 1, lapsCompleted: 3 },
      { pos: 2, driverKey: 'B', gridPos: 2, lapsCompleted: 3 },
      { pos: 3, driverKey: 'C', gridPos: 3, lapsCompleted: 1 }
    ],
    laps: [
      lap('A', 1, 100, 1100), lap('A', 2, 1100, 2100), lap('A', 3, 2100, 3100),
      lap('B', 1, 220, 1220), lap('B', 2, 1220, 2220), lap('B', 3, 2220, 3220),
      lap('C', 1, 100, 2100)
    ]
  };
  const liveAt = async (tick, { pauses = [], gone = {}, positions = { A: posA, B: posB, C: posC } } = {}) => {
    const { createRaceHistory, towerRows } = await loadTower();
    const paths = new Map(Object.entries(positions).map(([k, pos]) => [k, pathOf(pos, 0, gone[k] ?? 4200)]));
    const seen = { ...liveSession, laps: liveSession.laps.filter((l) => l.endTick <= (gone[l.driverKey] ?? Infinity)) };
    const history = createRaceHistory(seen, paths, straightLine, pauses);
    while (!history.step(0)) { /* po kawałku */ }
    const rows = towerRows(seen, tick, {
      length: 1000, history: history.result,
      progress: (k) => (tick > (gone[k] ?? Infinity) ? null : positions[k](tick) % 1000)
    });
    return Object.fromEntries(rows.map((r) => [r.driverKey, r.gap]));
  };

  it('strata na bieżąco: czas od chwili, gdy lider był w tym samym miejscu', async () => {
    assert.deepEqual(await liveAt(600), { A: 'Leader', B: '+2.00', C: '+4.17' });
    // w środku okrążenia, nie tylko na mecie; C wolniejszy, więc strata rośnie
    assert.deepEqual(await liveAt(900), { A: 'Leader', B: '+2.00', C: '+6.67' });
    // C na 0,9 okrążenia, lider na 1,8: jeszcze nie dubel; potem pełne okrążenie straty
    assert.equal((await liveAt(1900)).C, '+15.00');
    assert.equal((await liveAt(2500)).C, '+1 L');
  });

  it('strata na bieżąco: bez czasu pauzy', async () => {
    // pauza 60 ticków między przejazdem lidera i kierowcy B przez to samo miejsce
    assert.equal((await liveAt(1600, { pauses: [[1500, 1559]] })).B, '+1.00');
    // po mecie końcowej strata z mety, też bez pauzy
    assert.equal((await liveAt(3300, { pauses: [[3110, 3169]] })).B, '+1.00');
  });

  it('strata na bieżąco: kto zniknął z toru, zostaje tam, gdzie był', async () => {
    // B znika w 1300, zaraz po pierwszym okrążeniu (strata na mecie: 2 s); lider jest już okrążenie dalej
    const gaps = await liveAt(2300, { gone: { B: 1300 } });
    assert.equal(gaps.B, '+1 L');
  });

  it('strata na bieżąco: powtórzony start nie zostawia starej historii', async () => {
    const { createRaceHistory } = await loadTower();
    const s = { ...liveSession, laps: [lap('A', 1, 1000, 2000)] };
    // próba startu do 400, powrót na pole (900 = 100 przed metą), prawdziwy start w 900
    const pos = (t) => (t < 600 ? Math.min(400, t) : t < 900 ? 900 : t);
    const h = createRaceHistory(s, new Map([['A', pathOf(pos, 0, 2400)]]), straightLine, []);
    assert.equal(h.step(), true);
    assert.equal(Math.round(h.result.timeAt('A', 200)), 1200);
    assert.ok(h.result.launchTick('A') >= 885 && h.result.launchTick('A') <= 900);
    assert.equal(h.result.timeAt('A', 5000), null);
    assert.equal(h.result.timeAt('Nikt', 10), null);
  });

  it('na mecie wyścigu liczy się kolejność przecięcia, nie dalsza jazda', async () => {
    const { towerRows } = await loadTower();
    const rows = towerRows(liveSession, 3300, { length: 1000, progress: (k) => ({ A: 10, B: 80, C: 600 })[k] });
    assert.deepEqual(rows.map((r) => r.driverKey), ['A', 'B', 'C']);
  });

  it('createGapHold: liczby w stałym rytmie co sekundę, skok od razu', async () => {
    const { createGapHold } = await loadTower();
    const hold = createGapHold(1000);
    const rows = (order, gap) => order.map((driverKey) => ({ driverKey, gap: gap + driverKey }));
    const gaps = (r) => r.map((x) => x.gap).join();
    assert.equal(gaps(hold(rows(['A', 'B'], '1'), 5000)), '1A,1B');
    assert.equal(gaps(hold(rows(['A', 'B'], '2'), 5900)), '1A,1B');
    assert.equal(gaps(hold(rows(['A', 'B'], '3'), 6000)), '3A,3B');
    // zmiana kolejności nie przerywa rytmu: nowa kolejność, liczby zostają przy miejscach
    const swapped = hold(rows(['B', 'A'], '4'), 6100);
    assert.deepEqual(swapped.map((r) => r.driverKey), ['B', 'A']);
    assert.equal(gaps(swapped), '3A,3B');
    // spóźnione odświeżenie (7080) nie przesuwa następnego (8000)
    assert.equal(gaps(hold(rows(['B', 'A'], '5'), 7080)), '5B,5A');
    assert.equal(gaps(hold(rows(['B', 'A'], '6'), 8000)), '6B,6A');
    assert.equal(gaps(hold(rows(['B', 'A'], '7'), 8100, true)), '7B,7A');
  });

  it('projectCar: obrócone auto zostaje na swojej nitce toru', async () => {
    const { buildTrackLine, projectCar } = await loadTower();
    // długa pętla: dolna nitka y = 0 w prawo, górna y = 60 w lewo
    const pts = [];
    for (let x = 0; x <= 2000; x += 20) pts.push([x, 0]);
    for (let x = 2000; x >= 0; x -= 20) pts.push([x, 60]);
    const line = buildTrackLine(pts, null);
    const here = projectCar(line, 1000, 5, 5, 0, null);
    const turned = projectCar(line, 1000, 10, -5, 0, here);
    assert.ok(Math.abs(line.diff(turned, here)) < 30);
    // bez poprzedniego miejsca decyduje kierunek jazdy
    assert.ok(Math.abs(line.diff(projectCar(line, 1000, 10, -5, 0, null), here)) > 500);
  });

  it('createReplayScan: pozycje kierowców co 15 ticków', async () => {
    const { createReplayScan } = await loadTower();
    const { analyzeReplay } = await import('@hbra/replay-core');
    const bytes = fs.readFileSync(path.join(FIXTURES, '2020-05-07.hbr2'));
    const nick = analyzeReplay(bytes, {}).playersAtEnd[0].name;
    const scan = createReplayScan(bytes, { paths: [{ id: 0, driverKeys: [nick, 'Nikt'], fromTick: 1000, toTick: 1300 }] });
    scan.step();
    const p = scan.result.paths[0];
    assert.equal(p.get('Nikt').t.length, 0);
    assert.ok(p.get(nick).t.every((t) => t % 15 === 0 && t >= 1000 && t <= 1300));
    assert.equal(p.get(nick).t.length, p.get(nick).x.length);
    assert.ok(Array.isArray(scan.result.pauses));
  });

  it('kwalifikacje: najlepsze okrążenie do tej chwili', async () => {
    const { towerRows } = await loadTower();
    const q = { ...session, type: 'quali' };
    const rows = towerRows(q, 4000, null);
    assert.deepEqual(rows.map((r) => r.driverKey), ['A', 'B', 'C']);
    assert.equal(rows[0].gap, '31.167');
    assert.equal(rows[1].gap, '+0.500');
  });

  it('towerSession i referenceLap', async () => {
    const { towerSession, referenceLap, isRaceResult } = await loadTower();
    const race = { detection: { mode: 'racing' }, sessions: [session, { ...session, startTick: 9000, endTick: 9500 }] };
    assert.equal(isRaceResult(race), true);
    assert.equal(isRaceResult({ detection: { mode: 'football' }, sessions: [session] }), false);
    assert.equal(towerSession(race, 5200), session);
    assert.equal(towerSession(race, 7000), null);
    assert.deepEqual(referenceLap(session), { driverKey: 'A', startTick: 2030, endTick: 3900 });
  });

  it('buildTrackLine: okrąg, s = 0 na linii mety', async () => {
    const { buildTrackLine } = await loadTower();
    const pts = [];
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * 2 * Math.PI;
      pts.push([300 * Math.cos(a), 300 * Math.sin(a)]);
    }
    // meta przecina okrąg w (0, 300); jazda przeciwnie do wskazówek zegara: kierunek (-1, 0)
    const line = buildTrackLine(pts, { p0: [0, 260], p1: [0, 340], direction: [-1, 0] });
    assert.ok(Math.abs(line.length - 2 * Math.PI * 300) < 30);
    const atFinish = line.project(0, 300).s;
    assert.ok(Math.min(atFinish, line.length - atFinish) < 15, 's na mecie ≈ 0');
    assert.ok(Math.abs(line.project(-300, 0).s - line.length / 4) < 15, 'ćwierć okrążenia dalej');
    assert.equal(buildTrackLine(pts.slice(0, 5), null), null);
  });
});

// ---- koder GIF (B-54) ----
// Dekoder do testu, napisany wprost ze specyfikacji GIF89a (LZW jak w przeglądarkach): czyta własny wynik
// kodera i zwraca klatki jako RGB.
function decodeGif(bytes) {
  let pos = 0;
  const u8 = () => bytes[pos++];
  const u16 = () => { const v = bytes[pos] | (bytes[pos + 1] << 8); pos += 2; return v; };
  const sig = String.fromCharCode(...bytes.slice(0, 6));
  assert.equal(sig, 'GIF89a');
  pos = 6;
  const width = u16(), height = u16();
  const packed = u8(); u8(); u8();
  let globalTable = null;
  if (packed & 0x80) { const n = 3 << ((packed & 7) + 1); globalTable = bytes.slice(pos, pos + n); pos += n; }
  const frames = [];
  let delay = 0, loop = null;
  for (;;) {
    const b = u8();
    if (b === 0x3b) break;
    if (b === 0x21) {
      const label = u8();
      const blocks = [];
      for (let len = u8(); len; len = u8()) { blocks.push(bytes.slice(pos, pos + len)); pos += len; }
      if (label === 0xf9) delay = blocks[0][1] | (blocks[0][2] << 8);
      if (label === 0xff && blocks.length > 1) loop = blocks[1][1] | (blocks[1][2] << 8);
      continue;
    }
    assert.equal(b, 0x2c, 'image descriptor');
    const x = u16(), y = u16(), w = u16(), h = u16(), ip = u8();
    assert.deepEqual([x, y, w, h], [0, 0, width, height]);
    let table = globalTable;
    if (ip & 0x80) { const n = 3 << ((ip & 7) + 1); table = bytes.slice(pos, pos + n); pos += n; }
    const minCode = u8();
    const chunks = [];
    for (let len = u8(); len; len = u8()) { assert.ok(len <= 255); chunks.push(bytes.slice(pos, pos + len)); pos += len; }
    const data = Buffer.concat(chunks);
    // LZW
    const clear = 1 << minCode, eoi = clear + 1;
    let size = minCode + 1, next = eoi + 1, prev = -1, bitPos = 0;
    const dict = [];
    const reset = () => { dict.length = 0; for (let i = 0; i < clear; i++) dict[i] = [i]; size = minCode + 1; next = eoi + 1; prev = -1; };
    reset();
    const out = [];
    for (;;) {
      let code = 0;
      for (let i = 0; i < size; i++, bitPos++) code |= ((data[bitPos >> 3] >> (bitPos & 7)) & 1) << i;
      assert.ok(bitPos <= data.length * 8 + 7, 'koniec danych przed EOI');
      if (code === clear) { reset(); continue; }
      if (code === eoi) break;
      let entry;
      if (prev === -1) { entry = dict[code]; out.push(...entry); prev = code; continue; }
      if (code < next) entry = dict[code];
      else { assert.equal(code, next, 'kod spoza słownika'); entry = [...dict[prev], dict[prev][0]]; }
      out.push(...entry);
      if (next < 4096) {
        dict[next++] = [...dict[prev], entry[0]];
        if (next === (1 << size) && size < 12) size++;
      }
      prev = code;
    }
    assert.equal(out.length, w * h, 'liczba pikseli');
    const rgb = new Uint8Array(w * h * 3);
    out.forEach((ix, i) => { rgb[i * 3] = table[ix * 3]; rgb[i * 3 + 1] = table[ix * 3 + 1]; rgb[i * 3 + 2] = table[ix * 3 + 2]; });
    frames.push({ rgb, delay });
  }
  assert.equal(pos, bytes.length, 'po trailerze nic');
  return { width, height, frames, loop };
}

describe('recorder: gifEncoder (B-54, bez zależności)', () => {
  const load = () => import('../src/recorder/gifEncoder.js');
  function frame(w, h, fn) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const p = (y * w + x) * 4;
      rgba[p] = r; rgba[p + 1] = g; rgba[p + 2] = b; rgba[p + 3] = 255;
    }
    return rgba;
  }
  const toRgb = (rgba) => { const o = new Uint8Array(rgba.length / 4 * 3); for (let i = 0, j = 0; i < rgba.length; i += 4) { o[j++] = rgba[i]; o[j++] = rgba[i + 1]; o[j++] = rgba[i + 2]; } return o; };

  it('do 256 kolorów: klatki wracają bez straty (dekoder LZW ze specyfikacji)', async () => {
    const { createGifEncoder } = await load();
    const w = 97, h = 61;
    const frames = [
      frame(w, h, () => [40, 120, 50]), // jeden kolor
      frame(w, h, (x, y) => [(x * 7) & 255, (y * 13) & 255, ((x + y) % 4) * 60]), // dużo różnych, ale ≤ 256?
      frame(w, h, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? [255, 255, 255] : [229, 110, 86]),
      frame(w, h, (x, y) => [(x * 31 + y * 17) % 256, 0, 0]) // 256 odcieni czerwieni: pełny słownik LZW
    ].filter((f) => new Set(Array.from({ length: w * h }, (_, i) => (f[i * 4] << 16) | (f[i * 4 + 1] << 8) | f[i * 4 + 2])).size <= 256);
    assert.ok(frames.length >= 3);
    const gif = createGifEncoder({ width: w, height: h, loop: 0 });
    frames.forEach((f, i) => gif.addFrame(f, 5 + i));
    const bytes = gif.finish();
    const dec = decodeGif(bytes);
    assert.equal(dec.width, w);
    assert.equal(dec.height, h);
    assert.equal(dec.loop, 0);
    assert.equal(dec.frames.length, frames.length);
    dec.frames.forEach((f, i) => {
      assert.equal(f.delay, 5 + i);
      assert.deepEqual(f.rgb, toRgb(frames[i]), 'klatka ' + i);
    });
  });

  it('długi szum (wiele kodów czyszczenia) i 2 kolory (minimalny rozmiar kodu 2)', async () => {
    const { createGifEncoder } = await load();
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24;
    const w = 400, h = 300;
    const noise = frame(w, h, () => { const v = rnd(); return [v, v, v]; });
    const two = frame(w, h, (x, y) => (x ^ y) & 1 ? [0, 0, 0] : [255, 255, 255]);
    const gif = createGifEncoder({ width: w, height: h });
    gif.addFrame(noise, 4);
    gif.addFrame(two, 4);
    const dec = decodeGif(gif.finish());
    assert.deepEqual(dec.frames[0].rgb, toRgb(noise));
    assert.deepEqual(dec.frames[1].rgb, toRgb(two));
    assert.equal(dec.loop, null);
  });

  it('ponad 256 kolorów: median cut, błąd koloru mały', async () => {
    const { createGifEncoder, quantize } = await load();
    const w = 160, h = 90;
    const grad = frame(w, h, (x, y) => [Math.round(x * 255 / (w - 1)), Math.round(y * 255 / (h - 1)), 128]);
    const q = quantize(grad, 256);
    assert.ok(q.palette.length / 3 <= 256);
    const gif = createGifEncoder({ width: w, height: h });
    gif.addFrame(grad, 3);
    const dec = decodeGif(gif.finish());
    const src = toRgb(grad);
    let maxErr = 0;
    for (let i = 0; i < src.length; i++) maxErr = Math.max(maxErr, Math.abs(src[i] - dec.frames[0].rgb[i]));
    assert.ok(maxErr <= 24, 'maksymalny błąd kanału ' + maxErr);
  });

  it('zły rozmiar klatki i wymiary', async () => {
    const { createGifEncoder } = await load();
    assert.throws(() => createGifEncoder({ width: 0, height: 10 }));
    const gif = createGifEncoder({ width: 2, height: 2 });
    assert.throws(() => gif.addFrame(new Uint8Array(3), 1));
  });
});

describe('recorder: zakres, klatki, obszar (B-06, B-54)', () => {
  it('clipRange: ± N s od ticku, przycięty do powtórki i do 60 s', async () => {
    const { clipRange, formatTick } = await import('../src/recorder/TrimDialog.js');
    assert.deepEqual(clipRange(1000, 5, 5, 100000), { fromTick: 700, toTick: 1300 });
    assert.deepEqual(clipRange(100, 5, 5, 100000), { fromTick: 0, toTick: 400 });
    assert.deepEqual(clipRange(99900, 5, 5, 100000), { fromTick: 99600, toTick: 100000 });
    assert.deepEqual(clipRange(10000, 50, 50, 100000), { fromTick: 7000, toTick: 10600 });
    assert.equal(formatTick(182 * 3600 + 5 * 60), '182:05');
    assert.equal(formatTick(65 * 60), '1:05');
  });

  it('klatki co krok ticków i opóźnienia GIF zgodne z czasem', async () => {
    const { frameStep, frameTicks, gifDelays, outputSize, regionPixels } = await import('../src/recorder/frameSource.js');
    assert.equal(frameStep(20), 3);
    assert.equal(frameStep(30), 2);
    assert.equal(frameStep(60), 1);
    assert.deepEqual(frameTicks(100, 110, 20), [100, 103, 106, 109]);
    const d = gifDelays(30, 2);
    assert.equal(d.reduce((a, b) => a + b, 0), 100, '30 klatek po 2 ticki = 1 s');
    assert.ok(d.every((x) => x === 3 || x === 4));
    assert.deepEqual(gifDelays(3, 3), [5, 5, 5]);
    assert.deepEqual(outputSize({ w: 1000, h: 500 }, 1, 640), { width: 640, height: 320 });
    assert.deepEqual(outputSize({ w: 301, h: 151 }, 1, 0), { width: 302, height: 152 });
    assert.deepEqual(regionPixels(null, 800, 400), { x: 0, y: 0, w: 800, h: 400 });
    assert.deepEqual(regionPixels({ fx: 0.25, fy: 0.5, fw: 0.5, fh: 0.25 }, 800, 400), { x: 200, y: 200, w: 400, h: 100 });
    assert.deepEqual(regionPixels({ fx: 0.9, fy: 0, fw: 0.5, fh: 1 }, 800, 400), { x: 720, y: 0, w: 80, h: 400 });
  });

  it('rectToRegion: ułamki prostokąta, za mały = null', async () => {
    const { rectToRegion } = await import('../src/recorder/RegionSelector.js');
    assert.deepEqual(rectToRegion(300, 200, 100, 100, 400, 400), { fx: 0.25, fy: 0.25, fw: 0.5, fh: 0.25 });
    assert.deepEqual(rectToRegion(-50, -50, 500, 500, 400, 400), { fx: 0, fy: 0, fw: 1, fh: 1 });
    assert.equal(rectToRegion(10, 10, 20, 200, 400, 400), null);
  });
});

describe('recorder: wycięcie .hbr2 w oknie Clip (B-34, UI)', () => {
  const load = () => import('../src/recorder/TrimDialog.js');

  it('cutRange: od–do przycięte do powtórki, pusty zakres, limit klipu 60 s tylko dla nagrania', async () => {
    const { cutRange } = await load();
    assert.deepEqual(cutRange(600, 1200, 10000), { fromTick: 600, toTick: 1200, ticks: 600, seconds: 10, error: null, canRecord: true });
    const long = cutRange(0, 4000, 10000);
    assert.equal(long.error, null);
    assert.equal(long.canRecord, false, 'ponad 60 s: bez GIF/wideo, .hbr2 tak');
    assert.equal(cutRange(0, 3600, 10000).canRecord, true, 'dokładnie 60 s');
    assert.deepEqual(cutRange(-50, 20000, 10000), { fromTick: 0, toTick: 10000, ticks: 10000, seconds: 10000 / 60, error: null, canRecord: false });
    assert.equal(cutRange(1200, 600, 10000).error, 'empty', 'koniec przed początkiem');
    assert.equal(cutRange(700, 700, 10000).error, 'empty');
    assert.equal(cutRange(12000, 13000, 10000).error, 'empty', 'oba końce za powtórką');
    assert.equal(cutRange(10.4, 70.6, 1000).ticks, 61, 'ticki zaokrąglone');
    assert.equal(cutRange(NaN, 100, 1000).fromTick, 0);
  });

  it('aroundRange: ± N s bez limitu 60 s (clipRange zostaje z limitem)', async () => {
    const { aroundRange, clipRange } = await load();
    assert.deepEqual(aroundRange(10000, 50, 50, 100000), { fromTick: 7000, toTick: 13000 });
    assert.deepEqual(clipRange(10000, 50, 50, 100000), { fromTick: 7000, toTick: 10600 });
    assert.deepEqual(aroundRange(100, 5, 0, 100000), { fromTick: 0, toTick: 100 });
    assert.deepEqual(aroundRange(99990, 0, 5, 100000), { fromTick: 99990, toTick: 100000 });
  });

  it('parseTimeInput i formatTimeInput: m:ss, m:ss.s, h:mm:ss, sekundy', async () => {
    const { parseTimeInput, formatTimeInput } = await load();
    assert.equal(parseTimeInput('8:35'), (8 * 60 + 35) * 60);
    assert.equal(parseTimeInput(' 8:35.5 '), (8 * 60 + 35.5) * 60);
    assert.equal(parseTimeInput('8:35,5'), (8 * 60 + 35.5) * 60);
    assert.equal(parseTimeInput('95'), 95 * 60);
    assert.equal(parseTimeInput('0.5'), 30);
    assert.equal(parseTimeInput('1:02:03'), 3723 * 60);
    assert.equal(parseTimeInput('182:05'), (182 * 60 + 5) * 60, 'długie powtórki: minuty ponad 60');
    for (const bad of ['', ' ', 'abc', '1:60', '1:2:3:4', ':30', '1:-5', '8m35s', '1:60:00']) {
      assert.equal(parseTimeInput(bad), null, JSON.stringify(bad));
    }
    assert.equal(formatTimeInput(0), '0:00.0');
    assert.equal(formatTimeInput((8 * 60 + 35) * 60 + 13), '8:35.2');
    assert.equal(formatTimeInput(182 * 3600 + 5 * 60 + 59), '182:05.9');
    // zapis → odczyt: najwyżej 1/10 s wcześniej
    for (const tick of [0, 1, 59, 60, 12345, 103957]) {
      const back = parseTimeInput(formatTimeInput(tick));
      assert.ok(back <= tick && tick - back < 6, tick + ' → ' + back);
    }
  });

  it('rangeFileName i trimErrorText', async () => {
    const { rangeFileName, trimErrorText } = await load();
    assert.equal(rangeFileName('2020-05-07', (8 * 60 + 35) * 60, (8 * 60 + 45) * 60, 'hbr2'), '2020-05-07-8m35s-8m45s.hbr2');
    assert.equal(rangeFileName('my replay!', 0, 600, 'gif'), 'my_replay-0m00s-0m10s.gif');
    assert.equal(rangeFileName('', 0, 60, 'hbr2'), 'replay-0m00s-0m01s.hbr2');
    assert.match(trimErrorText({ code: 'unsupported_version', version: 2 }), /current HaxBall version.*format 2/);
    assert.match(trimErrorText({ code: 'invalid_range' }), /range is empty/);
    assert.match(trimErrorText({ code: 'not_a_replay' }), /not a HaxBall replay/);
    assert.match(trimErrorText({ code: 'corrupt_replay' }), /damaged/);
    assert.match(trimErrorText(new Error('boom')), /failed: boom/);
  });

  it('trimInBackground (bez Workera: główny wątek) daje to samo co trimReplay; błędy z kodem; anulowanie', async () => {
    const { trimInBackground } = await load();
    const core = await import('@hbra/replay-core');
    const bytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2')));
    const before = Buffer.from(bytes);
    const range = { fromTick: 10000, toTick: 13000 };
    const out = await trimInBackground(bytes, range).promise;
    assert.deepEqual(Buffer.from(out), Buffer.from(core.trimReplay(bytes, range)));
    assert.deepEqual(Buffer.from(bytes), before, 'plik odtwarzacza bez zmian');
    assert.equal(core.readReplayContainer(out).totalFrames, 3000);

    await assert.rejects(trimInBackground(bytes, { fromTick: 500, toTick: 500 }).promise, { code: 'invalid_range' });
    const unknown = new Uint8Array(fs.readFileSync(path.join(FIXTURES, 'synthetic', 'unknown-version.hbr2')));
    await assert.rejects(trimInBackground(unknown, { fromTick: 0, toTick: 60 }).promise, (e) => {
      assert.equal(e.code, 'unsupported_version');
      return true;
    });

    const job = trimInBackground(bytes, range);
    job.cancel();
    await assert.rejects(job.promise, { cancelled: true });
  });
});

describe('recorder: encoder.worker.js, wiadomość trim (B-34)', () => {
  it('trim → trimmed z plikiem .hbr2; zły zakres → error z code', async () => {
    const sent = [];
    const hadSelf = 'self' in globalThis;
    const prevSelf = globalThis.self;
    globalThis.self = { postMessage: (m) => sent.push(m) };
    try {
      await import('../src/recorder/encoder.worker.js');
      const core = await import('@hbra/replay-core');
      const bytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2')));
      const range = { fromTick: 19000, toTick: 20494 };
      globalThis.self.onmessage({ data: { type: 'trim', bytes: bytes.slice().buffer, ...range } });
      assert.equal(sent[0].type, 'trimmed');
      assert.ok(sent[0].bytes instanceof ArrayBuffer);
      assert.deepEqual(Buffer.from(sent[0].bytes), Buffer.from(core.trimReplay(bytes, range)));
      globalThis.self.onmessage({ data: { type: 'trim', bytes: bytes.slice().buffer, fromTick: 30000, toTick: 31000 } });
      assert.equal(sent[1].type, 'error');
      assert.equal(sent[1].code, 'invalid_range');
    } finally {
      if (hadSelf) globalThis.self = prevSelf;
      else delete globalThis.self;
    }
  });
});

describe('player: klatki podglądu nad paskiem czasu (B-60)', () => {
  const files = ['HBReplay-2020-04-02-23h11m.hbr2', '2020-05-07.hbr2', 'synthetic/classic.hbr2', 'synthetic/two-matches.hbr2'];
  const load = async () => ({ core: await import('@hbra/replay-core'), fp: await import('../src/player/framePreview.js') });
  const plain = (r) => JSON.parse(JSON.stringify({ ...r, simulateMs: 0 }));

  for (const file of files) {
    it('klatki zgodne z pozycjami z silnika, statystyki bez zmian: ' + file, async () => {
      const { core, fp } = await load();
      const bytes = fs.readFileSync(path.join(FIXTURES, file));
      const collector = fp.createFrameCollector();
      const options = { positionsEvery: fp.FRAME_EVERY, collectPlayerPos: false };
      const bare = core.analyzeReplay(bytes, options);
      const withFrames = core.analyzeReplay(bytes, { ...options, collectors: [collector] });
      assert.deepEqual(plain(withFrames), plain(bare));

      const frames = structuredClone(collector.result); // tak wraca z Web Workera
      assert.equal(frames.layoutOf.length, Math.floor(bare.ticks / fp.FRAME_EVERY) + 1, 'klatka 0 i po jednej na sekundę');
      let inGame = 0;
      for (const pos of bare.positions) {
        const room = fp.frameRoom(frames, fp.frameIndexAt(frames, pos.tick));
        assert.equal(room.K !== null, pos.ball !== null);
        if (room.K) {
          inGame++;
          assert.deepEqual([room.K.ta.F[0].a.x, room.K.ta.F[0].a.y], pos.ball.map(Math.fround));
        }
        const byId = (a, b) => a[0] - b[0];
        assert.deepEqual(room.I.map((p) => [p.V, p.H.a.x, p.H.a.y]).sort(byId),
          pos.players.map((p) => [p[0], Math.fround(p[1]), Math.fround(p[2])]).sort(byId));
      }
      assert.ok(inGame > 0);
    });
  }

  it('nicki i awatary graczy są w klatkach', async () => {
    const { core, fp } = await load();
    const collector = fp.createFrameCollector();
    const r = core.analyzeReplay(fs.readFileSync(path.join(FIXTURES, '2020-05-07.hbr2')), { collectors: [collector], collectPlayerPos: false });
    const names = new Map(r.playerEntries.map((p) => [p.id, p.name]));
    const room = fp.frameRoom(collector.result, 1040);
    assert.equal(room.I.length, 8);
    for (const p of room.I) {
      assert.equal(p.w, names.get(p.V));
      assert.equal(typeof p.Xb, 'string');
    }
  });

  it('gracze, piłka i nicki w skali boiska, bez powiększania', async () => {
    const { fp } = await load();
    const calls = [];
    const ctx = new Proxy({}, {
      get: (o, k) => k in o ? o[k] : k === 'measureText' ? (s) => ({ width: s.length * 7 }) : (...a) => { calls.push([k, ...a, o.font]); },
      set: (o, k, v) => { o[k] = v; return true; }
    });
    const frames = {
      every: 60, layoutOf: [0], offsets: [0], positions: [0, 0, 100, 50],
      stadiums: [{ ld: 0, Td: 0, Sd: 0, Uc: 0, kd: 0, jd: 0, Fe: 0, $b: 2000, qc: 1000, U: [] }],
      layouts: [{ stadium: 0, inGame: true, radii: [10, 15], colors: [0, 0], teams: [-1, 1], ids: [-1, 7], nicks: [null, 'Bob'], avatars: [null, '1'], kb: [null, null, null], pb: [] }]
    };
    fp.drawPreview({ width: 320, height: 160, getContext: () => ctx }, frames, 0, { width: 320, height: 160, dpr: 1, labels: true, racing: true });
    assert.deepEqual(calls.filter((c) => c[0] === 'scale').map((c) => c.slice(1, 3)), [[0.3, 0.3]], 'jedna wspólna skala');
    const radii = new Set(calls.filter((c) => c[0] === 'arc').map((c) => c[3]));
    assert.deepEqual([...radii].sort(), [10, 15], 'promienie z silnika');
    assert.deepEqual(calls.filter((c) => c[0] === 'fillText' && c[1] === 'Bob'), [['fillText', 'Bob', 100, 80.5, '13px sans-serif']]);
  });

  it('numer klatki: pełna sekunda w dół, w granicach powtórki', async () => {
    const { fp } = await load();
    const frames = { every: 60, layoutOf: new Uint32Array(11) };
    assert.deepEqual([-5, 0, 59, 60, 119.9, 600, 9999, NaN].map((t) => fp.frameIndexAt(frames, t)), [0, 0, 0, 1, 1, 10, 10, 0]);
  });

  it('błąd zbierania wyłącza tylko podgląd', async (t) => {
    const { fp } = await load();
    t.mock.method(console, 'error', () => {});
    const collector = fp.createFrameCollector();
    collector.attach({});
    collector.onTick(60, {});
    assert.equal(collector.result, null);
  });

  it('kadr: całe boisko w meczu, śledzone auto albo grupa aut na wyścigu', async () => {
    const { fp } = await load();
    const player = (id, x, y) => ({ V: id, H: { a: { x, y }, Z: 15 }, ea: { $: 1 } });
    const size = { width: 240, height: 135 };
    const pitch = { S: { $b: 700, qc: 350 }, K: { ta: { F: [{ a: { x: 100, y: 0 } }] } }, I: [player(1, 5, 5)] };
    assert.deepEqual(fp.previewCamera(pitch, { ...size, racing: false, followIds: [1] }), { x: 0, y: 0, scale: 240 / 1400, followed: pitch.I[0] });

    const track = { S: { $b: 2000, qc: 1700 }, K: { ta: { F: [{ a: { x: 0, y: 0 } }] } }, I: [player(1, -900, 900), player(2, 500, 500), player(3, 520, 500), player(4, 540, 500)] };
    const at = (opts) => { const c = fp.previewCamera(track, { ...size, racing: true, ...opts }); return [c.x, c.y]; };
    assert.deepEqual(at({}), [520, 500], 'bez wyboru: największa grupa, nie samotne auto');
    assert.deepEqual(at({ followIds: [1] }), [-900, 900]);
    assert.deepEqual(at({ followIds: [1], point: { x: 10, y: 20 } }), [10, 20], 'przypięty punkt ma pierwszeństwo jak w odtwarzaczu');
    assert.deepEqual(at({ point: { x: 1990, y: 0 } }), [2000 - 400, 0], 'kadr nie wychodzi poza stadion');
    assert.equal(fp.previewCamera({ ...track, K: null, I: [] }, { ...size, racing: true }).scale, 135 / 3400, 'przerwa między sesjami: cały tor');
    track.I[1].H.a.x = NaN;
    assert.ok(at({ followIds: [2] }).every(Number.isFinite), 'pozycja NaN nie psuje kadru');
  });

  it('isPlayerKicking: biała obwódka jak w game2.js (bez admina i samego klawisza)', async () => {
    const { isPlayerKicking } = await import('../src/player/boardDraw.js');
    const active = { K: { Oa: 0 } };
    const frozen = { K: { Oa: 10 } };
    assert.equal(isPlayerKicking({ cb: true, Wb: false }, active), false, 'admin bez kopnięcia');
    assert.equal(isPlayerKicking({ ob: 16, Wb: false }, active), false, 'przytrzymany klawisz po kopnięciu');
    assert.equal(isPlayerKicking({ Wb: true, Sc: 0, yc: 0 }, active), true, 'uzbrojone kopnięcie');
    assert.equal(isPlayerKicking({ Wb: true, Sc: 2, yc: 0 }, active), false, 'blokada Sc');
    assert.equal(isPlayerKicking({ Wb: true, Sc: 0, yc: -5 }, active), false, 'blokada yc');
    assert.equal(isPlayerKicking({ Wb: true, Sc: 0, yc: 0 }, frozen), false, 'pauza/gol (Oa > 0)');
    assert.equal(isPlayerKicking({ V: 1 }, active), false, 'minimalny obiekt gracza');
  });
});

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

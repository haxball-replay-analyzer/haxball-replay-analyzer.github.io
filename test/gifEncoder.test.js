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

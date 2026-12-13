// Wycinarka .hbr2 → .hbr2 (B-34, packages/replay-core/src/trim.js i writer.js).
// Kryterium: wycinek dekoduje się naszym dekoderem (analyzeReplay, te same klasy co odtwarzacz
// src/game2.js) i w ticku k ma te same pozycje i prędkości piłki i graczy co oryginał w ticku
// fromTick + k, bit w bit (tolerancja 0), w każdym ticku zakresu. Dodatkowo co STATE_EVERY ticków
// porównujemy cały zapisany stan pokoju (fa.ga), a więc też wynik, czas gry, drużyny i stadion.
'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));
let writer;

const FIXTURES = path.join(__dirname, 'fixtures');
const STATE_EVERY = 10;
const read = (name) => fs.readFileSync(path.join(FIXTURES, name));

// Zakresy [fromTick, toTick) z opisem. Ticki zdarzeń sprawdza test „zakresy obejmują …” niżej.
//   2020-05-07: mecz od ticku 19318 do 58523, drugi od 62183; gole (znaczniki) m.in. 24937, 31242
//   HBReplay-2020-04-02-23h11m: mecz od 723; gole 3227, 11513, 20339
//   synthetic/two-matches: mecz do 301, zmiana stadionu 306, drugi mecz od 311
const CASES = [
  {
    file: '2020-05-07.hbr2',
    ranges: [
      { name: 'od początku, ze startem meczu', from: 0, to: 21000, gameStart: true },
      { name: 'środek meczu, przez gola i wznowienie', from: 30000, to: 33000, goal: true },
      { name: 'przez koniec meczu i start następnego', from: 57000, to: 64000, gameStart: true, gameStop: true },
      { name: 'do końca powtórki (toTick za końcem)', from: 100000, to: 1e9 },
    ],
  },
  {
    file: 'HBReplay-2020-04-02-23h11m.hbr2',
    ranges: [
      { name: 'od początku, przez start meczu i gola', from: 0, to: 4000, gameStart: true, goal: true },
      { name: 'środek meczu, przez gola i wznowienie', from: 10000, to: 13000, goal: true },
      { name: 'końcówka z ostatnim golem', from: 19000, to: 20494, goal: true },
    ],
  },
  {
    file: 'synthetic/two-matches.hbr2',
    ranges: [
      { name: 'przez zmianę stadionu i meczu', from: 250, to: 400, gameStart: true, gameStop: true },
      { name: 'jeden tick', from: 123, to: 124 },
    ],
  },
];

// Pozycje i prędkości dysków gry (piłka = pierwszy dysk) i graczy (id, x, y) po każdym ticku,
// skrót stanu pokoju co STATE_EVERY ticków, starty i końce meczów.
//   wanted(tick): czy zapisać dany tick (null = wszystkie)
function track(bytes, wanted) {
  const ticks = new Map();
  const states = new Map();
  const starts = [];
  const stops = [];
  let prevGame = false;
  const r = core.analyzeReplay(bytes, {
    collectPlayerPos: false,
    collectors: [{
      attach(room) { prevGame = !!room.K; },
      onTick(tick, room) {
        const game = room.K;
        if (!!game !== prevGame) (game ? starts : stops).push(tick);
        prevGame = !!game;
        if (wanted && !wanted(tick)) return;
        const discs = [];
        if (game) for (const d of game.ta.F) discs.push(d.a.x, d.a.y, d.D.x, d.D.y);
        const players = [];
        for (const p of room.I) players.push(p.V, p.H ? p.H.a.x : NaN, p.H ? p.H.a.y : NaN);
        ticks.set(tick, { discs, players });
        if (tick % STATE_EVERY === 0) {
          states.set(tick, crypto.createHash('sha1').update(writer.writeRoomState(room)).digest('hex'));
        }
      },
    }],
  });
  return { r, ticks, states, starts, stops };
}

// Pierwsza różnica dwóch list liczb (Object.is: 0 i -0 to różne wartości) albo null.
function firstDiff(a, b) {
  if (a.length !== b.length) return `długość ${a.length} ≠ ${b.length}`;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return `indeks ${i}: ${a[i]} ≠ ${b[i]}`;
  return null;
}

describe('wycinarka .hbr2 (B-34)', () => {
  before(async () => {
    await loadCore();
    writer = await import('../packages/replay-core/src/writer.js');
  });

  it('bez zakresu daje ten sam plik bajt w bajt (stan, zdarzenia, znaczniki, kompresja)', () => {
    const files = ['2020-05-07.hbr2', 'HBReplay-2020-04-02-23h11m.hbr2', ...fs.readdirSync(path.join(FIXTURES, 'synthetic')).filter((f) => f.endsWith('.hbr2') && f !== 'unknown-version.hbr2').map((f) => `synthetic/${f}`)];
    for (const f of files) {
      const bytes = read(f);
      assert.ok(Buffer.from(core.trimReplay(bytes)).equals(bytes), f);
      assert.ok(Buffer.from(core.trimReplay(bytes, { fromTick: 0, toTick: bytes.readUInt32BE(8) })).equals(bytes), f);
    }
  });

  it('odrzuca nieznaną wersję powtórki (B-12)', () => {
    assert.throws(() => core.trimReplay(read('synthetic/unknown-version.hbr2')), { code: 'unsupported_version' });
  });

  it('kontener: odczyt → zapis daje ten sam plik', () => {
    for (const f of ['2020-05-07.hbr2', 'HBReplay-2020-04-02-23h11m.hbr2', 'synthetic/two-matches.hbr2']) {
      const bytes = read(f);
      const c = core.readReplayContainer(bytes);
      assert.equal(c.version, 3);
      assert.equal(c.totalFrames, bytes.readUInt32BE(8));
      assert.ok(c.events.length > 0 && c.state.length > 0);
      assert.ok(Buffer.from(core.writeReplayContainer(c)).equals(bytes), f);
    }
  });

  for (const { file, ranges } of CASES) {
    describe(file, () => {
      let bytes;
      let orig;
      before(() => {
        bytes = read(file);
        const total = bytes.readUInt32BE(8);
        const wanted = (t) => ranges.some((rg) => t > rg.from && t <= Math.min(rg.to, total));
        orig = track(bytes, wanted);
      });

      for (const rg of ranges) {
        it(`${rg.name}: ${rg.from}..${rg.to}`, () => {
          const total = orig.r.totalFrames;
          const to = Math.min(rg.to, total);
          const out = core.trimReplay(bytes, { fromTick: rg.from, toTick: rg.to });
          assert.ok(out instanceof Uint8Array);
          const cut = track(out, null);

          // dekoduje się i ma długość zakresu
          assert.equal(cut.r.header.version, 3);
          assert.equal(cut.r.totalFrames, to - rg.from);
          assert.equal(cut.r.ticks, to - rg.from);

          // te same pozycje i prędkości w każdym ticku, tolerancja 0
          for (let k = 1; k <= to - rg.from; k++) {
            const a = orig.ticks.get(rg.from + k);
            const b = cut.ticks.get(k);
            assert.ok(a && b, `tick ${k}`);
            const d = firstDiff(a.discs, b.discs) || firstDiff(a.players, b.players);
            assert.equal(d, null, `tick wycinka ${k} (oryginał ${rg.from + k}): ${d}`);
          }
          // cały stan pokoju co STATE_EVERY ticków
          let compared = 0;
          for (const [k, hash] of cut.states) {
            if (k === 0 || (rg.from + k) % STATE_EVERY !== 0) continue;
            assert.equal(hash, orig.states.get(rg.from + k), `stan w ticku wycinka ${k}`);
            compared++;
          }
          assert.ok(compared > 0 || to - rg.from < STATE_EVERY);

          // gole: znaczniki i czasy goli z zakresu, przesunięte o fromTick
          const inRange = (t) => t > rg.from && t <= to;
          const goalTicks = orig.r.goalTimes.map((g) => g.replayTick).filter(inRange).map((t) => t - rg.from);
          assert.deepEqual(cut.r.goalTimes.map((g) => g.replayTick), goalTicks);
          const marks = (r) => r.markers.map((m) => ({ tick: Math.round(m.mj * r.totalFrames), kind: m.kind }));
          assert.deepEqual(
            marks(cut.r),
            marks(orig.r).filter((m) => m.tick >= rg.from && m.tick <= to).map((m) => ({ tick: m.tick - rg.from, kind: m.kind }))
          );
          // starty i końce meczów w tych samych miejscach
          assert.deepEqual(cut.starts, orig.starts.filter(inRange).map((t) => t - rg.from));
          assert.deepEqual(cut.stops, orig.stops.filter(inRange).map((t) => t - rg.from));

          // zakres obejmuje to, co obiecuje nazwa
          if (rg.goal) assert.ok(goalTicks.length > 0, 'zakres bez gola');
          if (rg.gameStart) assert.ok(cut.starts.length > 0 || rg.from === 0, 'zakres bez startu meczu');
          if (rg.gameStop) assert.ok(cut.stops.length > 0, 'zakres bez końca meczu');
        });
      }
    });
  }

  it('błędy: pusty zakres, inny plik, nieznana wersja', () => {
    const bytes = read('HBReplay-2020-04-02-23h11m.hbr2');
    const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
    assert.equal(code(() => core.trimReplay(bytes, { fromTick: 500, toTick: 500 })), 'invalid_range');
    assert.equal(code(() => core.trimReplay(bytes, { fromTick: 600, toTick: 100 })), 'invalid_range');
    assert.equal(code(() => core.trimReplay(bytes, { fromTick: 1e9 })), 'invalid_range');
    assert.equal(code(() => core.trimReplay(bytes, { fromTick: 'abc' })), 'invalid_range');
    assert.equal(code(() => core.trimReplay(Buffer.from('not a replay at all'))), 'not_a_replay');
    const v9 = Buffer.from(bytes);
    v9.writeUInt32BE(9, 4);
    assert.equal(code(() => core.trimReplay(v9)), 'unsupported_version');
    assert.equal(code(() => core.trimReplay(bytes.subarray(0, 200))), 'corrupt_replay');
  });

  it('ułamkowe i ujemne ticki: zaokrąglenie w dół, początek przycięty do 0', () => {
    const bytes = read('synthetic/two-matches.hbr2');
    assert.ok(Buffer.from(core.trimReplay(bytes, { fromTick: -50 })).equals(bytes));
    const a = core.trimReplay(bytes, { fromTick: 100.7, toTick: 200.2 });
    const b = core.trimReplay(bytes, { fromTick: 100, toTick: 200 });
    assert.ok(Buffer.from(a).equals(Buffer.from(b)));
    assert.equal(core.readReplayContainer(a).totalFrames, 100);
  });
});

describe('Clip Match Splitter and timeline helpers', () => {
  it('builds valid clamped match presets with optional score labels', async () => {
    const { buildMatchRanges, tickFromRatio } = await import('../src/recorder/TrimDialog.js');
    const ranges = buildMatchRanges([
      { startTick: 100, endTick: 900, scoreRed: 2, scoreBlue: 1 },
      { startTick: 1000, endTick: 2500, scoreRed: 0, scoreBlue: null },
      { startTick: 500, endTick: 500 },
      { startTick: -50, endTick: 2600 },
    ], 2000);
    assert.deepEqual(ranges, [
      { index: 1, startTick: 100, endTick: 900, scoreText: '2:1', label: 'Match 1 (2:1)' },
      { index: 2, startTick: 1000, endTick: 2000, scoreText: null, label: 'Match 2' },
      { index: 3, startTick: 0, endTick: 2000, scoreText: null, label: 'Match 3' },
    ]);
    assert.deepEqual(buildMatchRanges([], 2000), []);
    assert.equal(tickFromRatio(-0.5, 1200), 0);
    assert.equal(tickFromRatio(0.25, 1200), 300);
    assert.equal(tickFromRatio(1.5, 1200), 1200);
  });
});

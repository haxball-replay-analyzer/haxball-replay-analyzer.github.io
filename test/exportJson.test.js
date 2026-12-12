// Testy eksportu powtórki do JSON (B-07): exportReplayJson w @hbra/replay-core i skrypt
// scripts/export-replay-json.js.
//   npm test
//   HBRA_RACE_REPLAY=<wyścig.hbr2> npm test    dodatkowo część race na prawdziwym wyścigu (plik spoza repo)
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

let core;
let hax;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));
const loadHax = async () => (hax ??= await import('@hbra/replay-core/haxball'));

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const SYNTHETIC = path.join(FIXTURES, 'synthetic');
const CLI = path.join(ROOT, 'scripts', 'export-replay-json.js');

const read = (file) => new Uint8Array(fs.readFileSync(file));

// Mała powtórka nagrana w teście (jak scripts/make-synthetic-replays.js): wejścia, drużyny, czat,
// ogłoszenie pokoju, start, ruch gracza, stop. Bez prawdziwych graczy.
async function recordChatReplay() {
  const { fa, h, w, m, kc, p, oa, S, Ma, La, Na, ob } = await loadHax();
  kc.fj();
  const Announcement = m.Qm.get(0); // pierwsza zarejestrowana klasa zdarzeń: ogłoszenie pokoju
  const st = new h();
  st.ad('Export Test', 420, 200, 370, 170, 64, 75);
  const room = new fa();
  room.jc = 'HBRA export test';
  room.S = st;
  const ev = w.ha(4096);
  const mk = w.ha(16);
  let tick = 0;
  let lastEv = 0;
  mk.Ub(0);
  room.ga(ev);
  room.km(() => {});
  const act = (a, from = 0) => {
    a.P = from;
    a.apply(room);
    ev.lb(tick - lastEv);
    lastEv = tick;
    ev.Ub(a.P);
    m.lj(a, ev);
  };
  const to = (t) => { while (tick < t) { tick++; room.C(1); } };
  const say = (id, text) => { const a = new Na(); a.Tc = text; act(a, id); };
  const announce = (text) => {
    const a = Object.create(Announcement.prototype);
    a.Tc = text;
    a.color = 0xffffff;
    a.style = 0;
    a.fn = 1;
    act(a);
  };
  const disc = (id, props) => {
    const a = new ob();
    a.ze = id;
    a.Sm = true;
    a.Ka = ['x', 'y', 'xspeed', 'yspeed', 'xgravity', 'ygravity', 'radius', 'bCoef', 'invMass', 'damping'].map((k) => (k in props ? props[k] : null));
    a.Rc = [null, null, null];
    act(a);
  };
  act(oa.la(1, 'Alpha', 'pl', null));
  act(oa.la(2, 'Beta', 'de', null));
  act(S.la(1, p.fa));
  act(S.la(2, p.xa));
  to(5);
  say(1, 'hello');
  to(8);
  announce('Race starts');
  act(new Ma());
  to(20);
  disc(1, { x: -100, y: 50, xspeed: 1, yspeed: 0 });
  to(60);
  say(2, 'gg');
  to(90);
  act(new La());
  to(100);
  mk.o.setUint16(0, 0, mk.Sa);
  mk.Vb(ev.Sb());
  const pako = require('pako');
  const z = pako.deflateRaw(mk.Sb());
  const out = w.ha(z.byteLength + 32);
  out.Og('HBR2');
  out.tb(3);
  out.tb(tick);
  out.Vb(z);
  return new Uint8Array(out.Sb());
}

describe('exportReplayJson: format i część piłkarska', () => {
  it('próbki publiczne: wersja formatu, mecze i gole zgodne z analyzeReplay', async () => {
    const { exportReplayJson, analyzeReplay, EXPORT_FORMAT, EXPORT_FORMAT_VERSION, STATS_VERSION } = await loadCore();
    for (const name of ['2020-05-07', 'HBReplay-2020-04-02-23h11m']) {
      const bytes = read(path.join(FIXTURES, name + '.hbr2'));
      const doc = exportReplayJson(bytes, { every: 0 });
      const ref = analyzeReplay(bytes, { collectPlayerPos: false });
      assert.equal(doc.format, EXPORT_FORMAT);
      assert.equal(doc.formatVersion, EXPORT_FORMAT_VERSION);
      assert.equal(doc.statsVersion, STATS_VERSION);
      assert.equal(doc.replay.ticks, ref.totalFrames);
      assert.equal(doc.replay.bytes, bytes.length);
      assert.equal(doc.mode, 'football');
      assert.equal(doc.race, null);
      assert.equal(doc.frames, null, 'every: 0 = bez klatek');
      assert.equal(doc.football.length, ref.matches.length);
      for (let i = 0; i < ref.matches.length; i++) {
        assert.deepEqual(doc.football[i].score, [ref.matches[i].scoreRed, ref.matches[i].scoreBlue]);
        assert.equal(doc.football[i].goals.length, ref.matches[i].goals.length);
      }
      // gol w osi czasu w tym samym ticku co goalTimes (tick po kroku fizyki)
      const goalEvents = doc.events.filter((e) => e.type === 'goal').map((e) => e.tick);
      assert.deepEqual(goalEvents, ref.goalTimes.map((g) => g.replayTick));
      assert.deepEqual(doc.football.flatMap((m) => m.goals.map((g) => g.tick)), goalEvents);
      // zdarzenia posortowane po ticku, czat domyślnie pominięty
      for (let i = 1; i < doc.events.length; i++) assert.ok(doc.events[i].tick >= doc.events[i - 1].tick);
      assert.ok(!doc.events.some((e) => e.type === 'chat'));
      // wynik to czysty JSON (bez undefined, funkcji, typowanych tablic)
      assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
    }
  });

  it('same-nick: wejścia i wyjścia z id, gol samobójczy i asysta w meczach', async () => {
    const { exportReplayJson } = await loadCore();
    const doc = exportReplayJson(read(path.join(SYNTHETIC, 'same-nick.hbr2')), { every: 0 });
    assert.deepEqual(doc.players.map((p) => [p.id, p.name, p.team, p.joinTick, p.leaveTick, p.initial]), [
      [1, 'Twin', 'Red', 0, 470, false],
      [2, 'Twin', 'Blue', 0, null, false],
      [3, 'Twin', 'Red', 480, null, false]
    ]);
    const brief = doc.events.map((e) => [e.tick, e.type, e.player != null ? e.player : e.team || e.stadium || null]);
    assert.deepEqual(brief, [
      [0, 'join', 1], [0, 'join', 2], [0, 'team', 1], [0, 'team', 2], [0, 'gameStart', 'Synthetic Classic'],
      [146, 'goal', 'Red'], [456, 'goal', 'Blue'], [470, 'leave', 1], [480, 'join', 3], [480, 'team', 3],
      [756, 'goal', 'Red'], [770, 'gameStop', null]
    ]);
    assert.deepEqual(doc.events.filter((e) => e.type === 'goal').map((e) => e.score), [[1, 0], [1, 1], [2, 1]]);
    assert.ok(doc.events.find((e) => e.type === 'goal').clock > 2, 'gol w trakcie gry ma zegar gry');

    const classic = exportReplayJson(read(path.join(SYNTHETIC, 'classic.hbr2')), { every: 0 });
    const goals = classic.football[0].goals;
    assert.deepEqual(goals.map((g) => [g.team, g.scorer, g.ownGoal, g.assist]), [
      ['Red', 'Red2', false, 'Red1'],
      ['Red', 'Blue1', true, null]
    ]);
  });

  it('two-matches i mid-match: zmiana stadionu, gra trwająca na starcie nagrania', async () => {
    const { exportReplayJson } = await loadCore();
    const two = exportReplayJson(read(path.join(SYNTHETIC, 'two-matches.hbr2')), { every: 0 });
    const kinds = two.events.filter((e) => ['gameStart', 'gameStop', 'stadium'].includes(e.type)).map((e) => [e.tick, e.type]);
    assert.deepEqual(kinds, [[0, 'gameStart'], [300, 'gameStop'], [305, 'stadium'], [310, 'gameStart'], [500, 'gameStop']]);
    assert.equal(two.events.find((e) => e.type === 'stadium').stadium, 'Synthetic Big');
    assert.deepEqual(two.football.map((m) => m.stadium), ['Synthetic Classic', 'Synthetic Big']);

    const mid = exportReplayJson(read(path.join(SYNTHETIC, 'mid-match.hbr2')), { every: 0 });
    assert.ok(mid.players.every((p) => p.initial && p.joinTick === 0));
    assert.deepEqual(mid.events[0].type, 'gameStart');
    assert.equal(mid.events[0].inProgress, true);
    assert.ok(mid.events[0].clock > 0, 'zegar gry trwającej już gry');
  });
});

describe('exportReplayJson: klatki i okno czasu', () => {
  it('klatki co `every` ticków tylko w trakcie gry, pozycje jak positions z analyzeReplay', async () => {
    const { exportReplayJson, analyzeReplay } = await loadCore();
    const bytes = read(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2'));
    const doc = exportReplayJson(bytes, { every: 120, precision: 2 });
    const ref = analyzeReplay(bytes, { positionsEvery: 120, collectPlayerPos: false });
    assert.deepEqual(doc.frames.fields, ['id', 'x', 'y', 'vx', 'vy']);
    assert.ok(doc.frames.samples.length > 100);
    const byTick = new Map(ref.positions.map((s) => [s.tick, s]));
    for (const f of doc.frames.samples) {
      assert.equal(f.tick % 120, 0);
      const r = byTick.get(f.tick);
      assert.ok(r && r.ball, `tick ${f.tick}: gra trwa`);
      assert.deepEqual(f.players.map((p) => [p[0], p[1], p[2]]), r.players.map(([id, x, y]) => [id, Math.round(x * 100) / 100, Math.round(y * 100) / 100]));
      assert.deepEqual(f.ball.slice(0, 2), r.ball.map((v) => Math.round(v * 100) / 100));
    }
    // tick z grą w positions, a bez klatki: tylko gdy gra nie trwa
    const frameTicks = new Set(doc.frames.samples.map((f) => f.tick));
    for (const s of ref.positions) if (!frameTicks.has(s.tick)) assert.equal(s.ball, null);
  });

  it('okno from–to ogranicza zdarzenia i klatki, nie listę graczy ani mecze', async () => {
    const { exportReplayJson } = await loadCore();
    const bytes = read(path.join(SYNTHETIC, 'same-nick.hbr2'));
    const all = exportReplayJson(bytes, { every: 10 });
    const part = exportReplayJson(bytes, { every: 10, from: 400, to: 500 });
    assert.deepEqual(part.window, { from: 400, to: 500 });
    assert.deepEqual(part.players, all.players);
    assert.deepEqual(part.football, all.football);
    assert.deepEqual(part.events, all.events.filter((e) => e.tick >= 400 && e.tick <= 500));
    assert.deepEqual(part.frames.samples, all.frames.samples.filter((f) => f.tick >= 400 && f.tick <= 500));
    assert.deepEqual(part.events.map((e) => e.type), ['goal', 'leave', 'join', 'team']);
  });
});

describe('exportReplayJson: czat i ogłoszenia (powtórka nagrana w teście)', () => {
  it('czat tylko z opcją chat, ogłoszenia domyślnie, prędkość gracza w klatce', async () => {
    const { exportReplayJson } = await loadCore();
    const bytes = await recordChatReplay();
    const doc = exportReplayJson(bytes, { every: 30 });
    assert.deepEqual(doc.players.map((p) => [p.id, p.name, p.country, p.team]), [[1, 'Alpha', 'pl', 'Red'], [2, 'Beta', 'de', 'Blue']]);
    assert.ok(!doc.events.some((e) => e.type === 'chat'));
    assert.deepEqual(doc.events.filter((e) => e.type === 'announcement').map((e) => [e.tick, e.text]), [[8, 'Race starts']]);
    assert.equal(doc.options.chat, false);

    const withChat = exportReplayJson(bytes, { every: 30, chat: true, announcements: false });
    assert.deepEqual(withChat.events.filter((e) => e.type === 'chat').map((e) => [e.tick, e.player, e.text]), [[5, 1, 'hello'], [60, 2, 'gg']]);
    assert.ok(!withChat.events.some((e) => e.type === 'announcement'));
    // w trakcie gry zdarzenie ma zegar gry (tu 0: piłka nie ruszyła, zegar HaxBalla stoi do rozpoczęcia)
    assert.equal(withChat.events.find((e) => e.text === 'gg').clock, 0);
    assert.ok(!('clock' in withChat.events.find((e) => e.text === 'hello')), 'przed startem gry bez zegara');

    // gracz 1 ustawiony w ticku 20 na (-100, 50) z prędkością 1 w prawo: w ticku 30 jest dalej w prawo
    const f30 = doc.frames.samples.find((f) => f.tick === 30);
    const alpha = f30.players.find((p) => p[0] === 1);
    assert.ok(alpha[1] > -100 && alpha[1] < -85, `x = ${alpha[1]}`);
    assert.ok(alpha[3] > 0, 'prędkość x > 0');
    assert.deepEqual(doc.frames.samples.map((f) => f.tick), [30, 60, 90].filter((t) => t <= 90));
  });

  it('pliki inne niż powtórka: ten sam kod błędu co analyzeReplay', async () => {
    const { exportReplayJson } = await loadCore();
    assert.throws(() => exportReplayJson(new TextEncoder().encode('not a replay at all')), (e) => e.code === 'not_a_replay');
    assert.throws(() => exportReplayJson(read(path.join(SYNTHETIC, 'classic.hbr2')), { maxTicks: 10 }), (e) => e.code === 'replay_too_long');
  });
});

describe('scripts/export-replay-json.js', () => {
  const { parseArgs, parseTick } = require(CLI);

  it('czas: tick albo m:ss / h:mm:ss', () => {
    assert.equal(parseTick('12345'), 12345);
    assert.equal(parseTick('1:30'), 5400);
    assert.equal(parseTick('0:05.5'), 330);
    assert.equal(parseTick('1:00:00'), 216000);
    assert.equal(parseTick('abc'), null);
  });

  it('argumenty: --around i --span dają okno, złe opcje to błąd', () => {
    const a = parseArgs(['x.hbr2', '--around=1:00', '--span=5', '--every=6', '--chat', '--no-race']);
    assert.deepEqual(a.opts, { every: 6, chat: true, race: false, from: 3300, to: 3900 });
    assert.throws(() => parseArgs(['x.hbr2', '--bogus']), /nieznana opcja/);
    assert.throws(() => parseArgs(['--every=1']), /jeden plik/);
    assert.throws(() => parseArgs(['x.hbr2', '--from=2:00', '--to=1:00']), /przed/);
  });

  it('wiersz poleceń: JSON na wyjściu, kod 1 dla pliku, który nie jest powtórką', () => {
    const out = execFileSync(process.execPath, [CLI, path.join(SYNTHETIC, 'classic.hbr2'), '--every=100'], { cwd: ROOT, encoding: 'utf8' });
    const doc = JSON.parse(out);
    assert.equal(doc.format, 'hbra-replay-export');
    assert.equal(doc.frames.every, 100);
    const bad = spawnSync(process.execPath, [CLI, path.join(ROOT, 'package.json')], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /not_a_replay/);
    const usage = spawnSync(process.execPath, [CLI], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(usage.status, 2);
  });
});

describe('exportReplayJson: wyścig (plik spoza repo)', () => {
  const racePath = process.env.HBRA_RACE_REPLAY;
  it('część race: sesje z wynikami i okrążeniami w granicach powtórki', { skip: !racePath && 'brak HBRA_RACE_REPLAY' }, async () => {
    const { exportReplayJson } = await loadCore();
    const doc = exportReplayJson(read(racePath), { every: 60 });
    assert.equal(doc.mode, 'racing');
    assert.equal(doc.football, null, "football: 'auto' pomija mecze przy wyścigu");
    assert.ok(doc.race.sessions.length > 0);
    for (const s of doc.race.sessions) {
      assert.ok(s.startTick <= s.endTick && s.endTick <= doc.replay.ticks);
      assert.deepEqual(s.standings.map((d) => d.pos), s.standings.map((_, i) => i + 1));
      for (const l of s.laps) assert.ok(l.startTick < l.endTick && l.timeMs > 0);
    }
    const ids = new Set(doc.players.map((p) => p.id));
    for (const f of doc.frames.samples) for (const p of f.players) assert.ok(ids.has(p[0]));
  });
});

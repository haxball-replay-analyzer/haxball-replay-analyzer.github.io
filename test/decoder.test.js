// Testy charakteryzujące dekoder .hbr2 (@hbra/replay-core, packages/replay-core, import wprost:
// bez vm, bez DOM i bez wycinania linii). Utrwalają to, co dekoder liczy na dwóch publicznych
// próbkach; niczego nie oceniają. Poprawność statystyk sprawdzają syntetyczne powtórki
// (test/fixtures/synthetic/, blok „syntetyczne powtórki”) i niezmienniki (invariantErrors).
//
//   npm test                              porównanie z test/fixtures/<próbka>.expected.json
//   HBRA_UPDATE_FIXTURES=1 npm test       zapis nowych plików oczekiwanych z obecnego kodu
//   HBRA_RACE_REPLAY=<plik.hbr2> npm test  dodatkowo lokalna powtórka wyścigu (nigdy w repo)
'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Paczka jest modułem ES; test zostaje w CommonJS i ładuje ją przez import().
let core;
const loadCore = async () => (core ??= await import('@hbra/replay-core'));

const FIXTURES = path.join(__dirname, 'fixtures');
const SAMPLES = ['2020-05-07', 'HBReplay-2020-04-02-23h11m'];
const POSITIONS_EVERY = 3600; // 60 s gry (60 ticków na sekundę)
const UPDATE = process.env.HBRA_UPDATE_FIXTURES === '1';

// strzały bez xG (B-21; wartość zależy od współczynników modelu, sprawdza ją test/xg.test.js)
const withoutXg = (list) => list.map((e) => {
  const o = { ...e };
  delete o.xg;
  return o;
});
const TEAM_STATS = ['shotsRed', 'shotsBlue', 'passesRed', 'passesBlue', 'kicksRed', 'kicksBlue', 'possRed', 'possBlue', 'thirds'];

// Wynik analizy w postaci do zapisu w JSON: wszystko, co liczy dekoder (bez czatu),
// stadion skrócony do nazwy, wymiarów i skrótu SHA-256 jego pełnego JSON-a.
function summarize(r) {
  const matches = r.matches.map((m, i) => {
    const { stadium, gameTicks, scoreRed, scoreBlue, goals, redTeam, blueTeam, player, ...rest } = m;
    return {
      stadium: stadium
        ? { name: stadium.name, width: stadium.width, height: stadium.height, sha256: crypto.createHash('sha256').update(JSON.stringify(stadium)).digest('hex') }
        : stadium,
      time: core.parseTime(gameTicks),
      gameTicks,
      scoreRed,
      scoreBlue,
      goals: goals.map((g, j) => {
        const at = r.goalTimes.find((t) => t.match === i && t.goal === j);
        return { ...g, at: at ? { time: at.time, gameTicks: at.gameTicks, replayTick: at.replayTick } : null };
      }),
      redTeam,
      blueTeam,
      player,
      ...rest,
      // U2: oś czasu powtarza zdarzenia z list wyżej, a siatka heatmapy jest duża: w pliku tylko skróty
      timeline: rest.timeline && { length: rest.timeline.length, sha256: sha256Json(rest.timeline) },
      heatmapGrid: rest.heatmapGrid && {
        ...rest.heatmapGrid,
        players: rest.heatmapGrid.players.map((p) => ({ nick: p.nick, team: p.team, samples: p.counts.reduce((x, y) => x + y, 0), sha256: sha256Json(p.counts) })),
      },
    };
  });
  // przez JSON, żeby porównywać dokładnie to, co jest w pliku (bez undefined, -0 itp.)
  return JSON.parse(JSON.stringify({
    statsVersion: r.statsVersion,
    header: r.header,
    totalFrames: r.totalFrames,
    markers: r.markers,
    initialState: r.initialState,
    events: r.events,
    eventsByClass: r.eventsByClass,
    ticks: r.ticks,
    matches,
    positionsEvery: POSITIONS_EVERY,
    positions: r.positions,
    playerList: r.playerList,
    playerPos: summarizePlayerPos(r.playerPos),
  }));
}

const sha256Json = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');

// Dane do heatmap są duże (pozycja każdego gracza w każdym ticku), więc w pliku
// oczekiwanym tylko skrót: liczba meczów, długości list i SHA-256 całości w JSON.
function summarizePlayerPos(playerPos) {
  return {
    matches: playerPos.length,
    lengths: playerPos.map((m) => m.map((list) => (list ? list.length : null))),
    sha256: crypto.createHash('sha256').update(JSON.stringify(playerPos)).digest('hex'),
  };
}

// Reguły prawdziwe dla każdej powtórki (B-18), niezależne od plików oczekiwanych. Zwraca listę
// naruszeń; pusta = w porządku. Działa też na prywatnych powtórkach (HBRA_RACE_REPLAY).
function invariantErrors(r) {
  const errors = [];
  const names = new Set(r.playerList);
  if (names.size !== r.playerList.length) errors.push('playerList ma powtórzone nazwy');
  r.matches.forEach((m, i) => {
    const at = `mecz ${i + 1}`;
    const team = { Red: m.redTeam, Blue: m.blueTeam };
    if (m.goals.length !== m.scoreRed + m.scoreBlue) errors.push(`${at}: goli ${m.goals.length}, wynik ${m.scoreRed}:${m.scoreBlue}`);
    if (m.goals.filter((g) => g.for === 'Red').length !== m.scoreRed) errors.push(`${at}: gole Red nie zgadzają się z wynikiem`);
    for (const p of m.player) if (!names.has(p.nick)) errors.push(`${at}: gracz ${p.nick} spoza playerList`);
    // TD-028: player[] meczu ma liczniki tego meczu, zgodne z jego listami goli i kopnięć
    if (m.player.map((p) => p.nick).join('\n') !== r.playerList.join('\n')) errors.push(`${at}: player[] nie w kolejności playerList`);
    for (const p of m.player) {
      const goals = m.goals.filter((g) => g.scorer === p.nick).length;
      const assists = m.goals.filter((g) => g.assist && g.assist.player === p.nick).length;
      const kicks = m.kicks.filter((k) => k.player === p.nick).length;
      if (p.goals !== goals || p.assists !== assists || p.kicks !== kicks) {
        errors.push(`${at}: ${p.nick}: liczniki ${p.goals}/${p.assists}/${p.kicks}, z list ${goals}/${assists}/${kicks}`);
      }
    }
    m.goals.forEach((g, j) => {
      if (g.scorer === null || g.scorer.endsWith(' (own goal)')) return;
      if (!team[g.for].includes(g.scorer)) errors.push(`${at}, gol ${j + 1}: strzelec spoza drużyny ${g.for}`);
      if (g.assist && !team[g.for].includes(g.assist.player)) errors.push(`${at}, gol ${j + 1}: asystent spoza drużyny ${g.for}`);
    });
    if (m.passesRed + m.passesBlue !== m.passes.length) errors.push(`${at}: passesRed + passesBlue != passes.length`);
    // w trybie „space” podanie kończy dotknięcie (TD-069), a touches ma też kopnięcia
    if (m.passes.length > (m.spaceMode ? m.touches.length : m.kicks.length)) errors.push(`${at}: więcej podań niż ${m.spaceMode ? 'dotknięć' : 'kopnięć'}`);
    if (m.shotsRed + m.shotsBlue !== m.shots.length) errors.push(`${at}: shotsRed + shotsBlue != shots.length`);
    if (m.shots.length > m.kicks.length) errors.push(`${at}: więcej strzałów niż kopnięć`);
    if (m.stadium) {
      // TD-048: celny strzał kończy się na linii bramki drużyny przeciwnej do strzelca
      m.shots.forEach((s, j) => {
        const shooter = m.redTeam.includes(s.player) ? 'red' : m.blueTeam.includes(s.player) ? 'blue' : null;
        const onLine = m.stadium.goals.some((g) => g.team !== shooter && distanceToSegment(s.to, g.p0, g.p1) < 1e-6);
        if (shooter && !onLine) errors.push(`${at}, strzał ${j + 1}: koniec poza linią bramki rywala`);
      });
    }
    if (!m.spaceMode) {
      m.passes.forEach((p, j) => {
        // TD-044: podanie ma oba końce i zaczyna się kopnięciem podającego w tym samym meczu
        if (!p.lastShot || !p.shot) errors.push(`${at}, podanie ${j + 1}: brak początku albo końca`);
        else if (p.lastShot.player !== p.player) errors.push(`${at}, podanie ${j + 1}: początek od innego gracza`);
      });
      if (m.kicks.length === 0 && m.possRed + m.possBlue > 0) errors.push(`${at}: posiadanie bez kopnięcia`);
    }
    if (m.possRed + m.possBlue > m.gameTicks + 1) errors.push(`${at}: posiadanie dłuższe niż mecz`);
    // statsVersion 4 (U2): obrony zgodne z licznikami, oś czasu po ticku, gol samobójczy = przyrostek nicku
    if (m.saves) {
      if (m.savesRed + m.savesBlue !== m.saves.length) errors.push(`${at}: savesRed + savesBlue != saves.length`);
      for (const p of m.player) if ((p.saves || 0) !== m.saves.filter((x) => x.player === p.nick).length) errors.push(`${at}: ${p.nick}: saves gracza != lista obron`);
      for (const x of m.saves) if (x.player === x.shooter) errors.push(`${at}: obrona własnego strzału`);
    }
    if (m.timeline) for (let j = 1; j < m.timeline.length; j++) if (m.timeline[j].tick < m.timeline[j - 1].tick) { errors.push(`${at}: timeline nie po ticku`); break; }
    for (const g of m.goals) if ('ownGoal' in g && g.ownGoal !== (typeof g.scorer === 'string' && g.scorer.endsWith(' (own goal)'))) errors.push(`${at}: ownGoal niezgodny ze strzelcem`);
    // B-59: czas gry w drużynie mieści się w meczu, a gracz z wpisem jest w składzie tej drużyny
    for (const t of m.playerTime || []) {
      if (!(t.from >= 0 && t.from <= t.to && t.to <= m.gameTicks)) errors.push(`${at}: ${t.nick}: czas gry ${t.from}–${t.to} poza meczem`);
      if (t.ticks < 1 || t.ticks > t.to - t.from + 1) errors.push(`${at}: ${t.nick}: ${t.ticks} ticków w przedziale ${t.from}–${t.to}`);
      if (!team[t.team === 'red' ? 'Red' : 'Blue'].includes(t.nick)) errors.push(`${at}: ${t.nick}: czas gry w drużynie spoza składu`);
    }
  });
  return errors;
}

function distanceToSegment(pt, [x0, y0], [x1, y1]) {
  const ex = x1 - x0, ey = y1 - y0;
  const t = Math.max(0, Math.min(1, ((pt.x - x0) * ex + (pt.y - y0) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(pt.x - (x0 + t * ex), pt.y - (y0 + t * ey));
}

function pick(obj, keys) {
  return Object.fromEntries(keys.map((k) => [k, obj[k]]));
}

for (const name of SAMPLES) {
  describe(name, () => {
    const replayFile = path.join(FIXTURES, name + '.hbr2');
    const expectedFile = path.join(FIXTURES, name + '.expected.json');
    let raw;
    let actual;
    let expected;

    before(async () => {
      const { analyzeReplay } = await loadCore();
      raw = analyzeReplay(fs.readFileSync(replayFile), { positionsEvery: POSITIONS_EVERY });
      actual = summarize(raw);
      if (UPDATE) fs.writeFileSync(expectedFile, JSON.stringify(actual, null, 1) + '\n');
      expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8'));
    });

    it('nagłówek, znaczniki i zdarzenia', () => {
      const keys = ['header', 'totalFrames', 'markers', 'initialState', 'events', 'eventsByClass', 'ticks'];
      assert.deepEqual(pick(actual, keys), pick(expected, keys));
    });

    it('liczba meczów', () => {
      assert.equal(actual.matches.length, expected.matches.length);
    });

    it('wynik i czas każdego meczu', () => {
      const keys = ['time', 'gameTicks', 'scoreRed', 'scoreBlue'];
      assert.deepEqual(actual.matches.map((m) => pick(m, keys)), expected.matches.map((m) => pick(m, keys)));
    });

    it('gole (strzelec, drużyna, asysta, czas, pozycja piłki)', () => {
      assert.deepEqual(actual.matches.map((m) => m.goals), expected.matches.map((m) => m.goals));
    });

    it('składy i statystyki graczy', () => {
      const keys = ['redTeam', 'blueTeam', 'player'];
      assert.deepEqual(actual.matches.map((m) => pick(m, keys)), expected.matches.map((m) => pick(m, keys)));
    });

    it('statystyki drużyn (strzały, podania, kopnięcia, posiadanie, tercje)', () => {
      assert.deepEqual(actual.matches.map((m) => pick(m, TEAM_STATS)), expected.matches.map((m) => pick(m, TEAM_STATS)));
    });

    it('czas gry graczy w drużynach (B-59)', () => {
      assert.deepEqual(actual.matches.map((m) => m.playerTime), expected.matches.map((m) => m.playerTime));
      if (name === '2020-05-07') {
        // mecz 2: Dele wchodzi za arbanasi w 5:39, Neymar za thenotorious w 7:48 (zgodnie z `changes`)
        const t = Object.fromEntries(raw.matches[1].playerTime.map((e) => [e.nick + '|' + e.team, e]));
        assert.equal(t['arbanasi|blue'].to + 1, t['Dele|blue'].from);
        assert.equal(Math.floor(t['Dele|blue'].from / 60), 5 * 60 + 39);
        assert.equal(t['thenotorious|blue'].to + 1, t['Neymar|blue'].from);
        assert.equal(t['sarah walker|blue'].ticks, raw.matches[1].gameTicks + 1);
      }
    });

    it('avatar gracza (B-72): ustawiony najdłużej, bez chwilowej zmiany i bez avatara od pokoju', async () => {
      const { analyzeReplay } = await loadCore();
      const seen = new Map(); // nick → ticki w drużynie
      const collector = {
        onTick(_tick, room) {
          if (!room.K) return;
          for (const p of room.I) {
            if (!p.ea || (p.ea.w !== 'Red' && p.ea.w !== 'Blue')) continue;
            const n = (seen.get(p.w) || 0) + 1;
            seen.set(p.w, n);
            p.Xb = n % 10 === 0 ? 'X' : 'A'; // co dziesiąty tick inny avatar
            p.Jd = 'R'; // avatar od pokoju
          }
        }
      };
      const r = analyzeReplay(fs.readFileSync(replayFile), { collectPlayerPos: false, collectors: [collector] });
      const list = r.matches.flatMap((m) => m.playerTime).filter((e) => e.ticks > 100);
      assert.ok(list.length > 0);
      assert.deepEqual([...new Set(list.map((e) => e.avatar))], ['A']);
      for (const m of raw.matches) for (const e of m.playerTime) assert.ok(e.avatar === null || (typeof e.avatar === 'string' && e.avatar !== ''));
    });

    it('lista kopnięć, strzałów i podań', () => {
      const keys = ['kicks', 'shots', 'passes'];
      assert.deepEqual(actual.matches.map((m) => pick(m, keys)), expected.matches.map((m) => pick(m, keys)));
    });

    it('pozycje piłki i graczy co 60 s (fizyka)', () => {
      assert.deepEqual(actual.positions, expected.positions);
    });

    it('lista graczy i pozycje do heatmap (playerList, skrót playerPos)', () => {
      assert.deepEqual(pick(actual, ['playerList', 'playerPos']), pick(expected, ['playerList', 'playerPos']));
    });

    it('cały wynik (pozostałe pola: stadion, flagi, touches, changes)', () => {
      assert.deepEqual(actual, expected);
    });

    it('niezmienniki statystyk', () => {
      assert.deepEqual(invariantErrors(raw), []);
    });
  });
}

const race = process.env.HBRA_RACE_REPLAY;
describe('powtórka wyścigu (lokalnie)', () => {
  it('analiza do końca, czas gry 26:45', { skip: race ? false : 'brak zmiennej HBRA_RACE_REPLAY ze ścieżką do pliku' }, async (t) => {
    const { analyzeReplay, parseTime } = await loadCore();
    const t0 = performance.now();
    const r = analyzeReplay(fs.readFileSync(race));
    const seconds = (performance.now() - t0) / 1000;
    const longest = r.matches.reduce((a, b) => (b.gameTicks > a.gameTicks ? b : a));
    t.diagnostic(`czas analizy: ${seconds.toFixed(1)} s (symulacja ${(r.simulateMs / 1000).toFixed(1)} s), ticki: ${r.ticks}, zdarzenia: ${r.events}, mecze: ${r.matches.length}`);
    assert.equal(parseTime(longest.gameTicks), '26:45');
    assert.deepEqual(invariantErrors(r), []);
  });

  it('statystyki nie zmieniają fizyki: pozycje jak w symulacji bez statystyk (TD-053)', { skip: race ? false : 'brak zmiennej HBRA_RACE_REPLAY ze ścieżką do pliku' }, async () => {
    const { analyzeReplay } = await loadCore();
    const bytes = fs.readFileSync(race);
    const r = analyzeReplay(bytes, { positionsEvery: POSITIONS_EVERY });
    assert.equal(firstPositionDifference(r.positions, await simulatePositions(bytes, POSITIONS_EVERY)), null);
  });
});

// Symulacja powtórki bez statystyk (pętla jak w analyzeReplay i w odtwarzaczu), pozycje piłki i graczy
// co `every` ticków w postaci r.positions. `listener`: słuchacz statystyk podpięty do pokoju (opcjonalnie).
async function simulatePositions(bytes, every, listener) {
  const { Jb, fa, kc } = await import('@hbra/replay-core/haxball');
  kc.fj();
  const rep = new Jb(new Uint8Array(bytes), new fa(), 3);
  if (listener) rep.T.statsListener = listener;
  const positions = [];
  while (rep.Y < rep.mf) {
    while (rep.gg != null && rep.hg === rep.Y) {
      rep.gg.apply(rep.T);
      rep.Dl();
    }
    rep.Y++;
    rep.T.C(1);
    if (rep.Y % every === 0) {
      const game = rep.T.K;
      const ball = game && game.ta && game.ta.F && game.ta.F[0] && game.ta.F[0].a ? [game.ta.F[0].a.x, game.ta.F[0].a.y] : null;
      const players = rep.T.I.filter((p) => p.H).map((p) => [p.V, p.H.a.x, p.H.a.y]);
      positions.push({ tick: rep.Y, ball, players });
    }
  }
  return positions;
}

// Pierwsza różnica dwóch list pozycji (null = równe). assert.deepEqual na tak dużych listach przy
// różnicy buduje ogromny opis i kończy się brakiem pamięci, więc porównujemy próbka po próbce.
function firstPositionDifference(a, b) {
  if (a.length !== b.length) return `liczba próbek ${a.length} zamiast ${b.length}`;
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return `tick ${b[i].tick}: ${JSON.stringify(a[i]).slice(0, 300)} zamiast ${JSON.stringify(b[i]).slice(0, 300)}`;
  }
  return null;
}

// TD-053: wynik słuchacza statystyk nie może zmienić przebiegu gry. Dawniej `false` z onPlayingTick
// (mapa bez dwóch bramek, np. wyścig) przerywał tick w O.C i analiza liczyła inną grę niż odtwarzacz.
describe('statystyki nie zmieniają fizyki (TD-053)', () => {
  for (const name of SAMPLES) {
    it(`${name}: pozycje z analizy jak bez statystyk`, async () => {
      const { analyzeReplay } = await loadCore();
      const bytes = fs.readFileSync(path.join(FIXTURES, name + '.hbr2'));
      const r = analyzeReplay(bytes, { positionsEvery: 60 });
      assert.equal(firstPositionDifference(r.positions, await simulatePositions(bytes, 60)), null);
    });
  }

  it('słuchacz zwracający false nie przerywa ticku', async () => {
    const bytes = fs.readFileSync(path.join(FIXTURES, SAMPLES[0] + '.hbr2'));
    // false tylko w pierwszym ticku gry, jak dawny football.js na mapie bez dwóch bramek
    let first = true;
    const hostile = { beforeTick() {}, onKick() {}, onPlayingTick: () => (first ? ((first = false), false) : undefined) };
    assert.equal(firstPositionDifference(await simulatePositions(bytes, 60, hostile), await simulatePositions(bytes, 60)), null);
  });
});

// Przypadki, których nie ma w próbkach (TD-046, TD-047): słuchacz statystyk na atrapie pokoju.
// Atrapa ma tylko pola, które czyta football.js: I (gracze: V id, w nick, ea.w drużyna), K (gra).
describe('statystyki na atrapie pokoju', () => {
  function fakeRoom(players) {
    const room = { I: players };
    room.K = { Ma: room, ta: { F: [{ a: { x: 12, y: -3 } }] } };
    return room;
  }
  const red = { w: 'Red' };
  const blue = { w: 'Blue' };
  const kick = { x: 0, y: 0, vx: 1, vy: 0 };

  it('TD-046: gol przed pierwszym kopnięciem nie przerywa analizy, strzelec nieznany', async () => {
    const { createFootballStats } = await loadCore();
    const stats = createFootballStats();
    const room = fakeRoom([{ V: 1, w: 'a', ea: red }]);
    stats.attach(room);
    stats.beforeTick({ Ma: room });
    room.Ni(red);
    stats.detach();
    const [goal] = stats.match[0].goals;
    assert.equal(goal.scorer, null);
    assert.equal(goal.assist, false);
    assert.equal(goal.for, 'Red');
    assert.deepEqual(goal.ballCoord, { x: 12, y: -3 });
    assert.equal(stats.match[0].scoreRed, 1);
  });

  it('TD-047: ten sam nick naraz = dwa wpisy, ponowne wejście łączy się po nicku', async () => {
    const { createFootballStats } = await loadCore();
    const stats = createFootballStats();
    const p1 = { V: 1, w: 'same', ea: red };
    const p2 = { V: 2, w: 'same', ea: blue };
    const room = fakeRoom([p1, p2]);
    stats.attach(room);
    stats.beforeTick({ Ma: room });
    assert.deepEqual(stats.playerList, ['same', 'same (2)']);
    stats.onKick(p1, kick);
    stats.onKick(p2, kick);
    // p1 wychodzi, wraca z nowym id, gdy p2 ("same (2)") jest w pokoju
    const p3 = { V: 3, w: 'same', ea: red };
    room.I = [p2, p3];
    room.tl(p3);
    stats.onKick(p3, kick);
    stats.detach();
    assert.deepEqual(stats.playerList, ['same', 'same (2)']);
    assert.deepEqual(stats.match[0].kicks.map((k) => k.player), ['same', 'same (2)', 'same']);
    assert.deepEqual(stats.match[0].player.map((p) => p.nick), ['same', 'same (2)']);
  });

  it('TD-044: podanie i asysta nie przechodzą przez gola ani na nowy mecz', async () => {
    const { createFootballStats } = await loadCore();
    const stats = createFootballStats();
    const a = { V: 1, w: 'a', ea: red };
    const b = { V: 2, w: 'b', ea: red };
    const room = fakeRoom([a, b]);
    stats.attach(room);
    stats.beforeTick({ Ma: room });
    stats.onKick(a, kick);
    room.Ni(red); // a strzela
    room.lq(); // wznowienie po golu
    stats.onKick(b, kick);
    room.Ni(red); // b strzela bez asysty a
    room.vf(null); // koniec gry
    room.Ki(); // nowy mecz
    stats.onKick(a, kick);
    stats.detach();
    const [m1, m2] = stats.match;
    assert.deepEqual(m1.goals.map((g) => [g.scorer, g.assist]), [['a', false], ['b', false]]);
    assert.equal(m1.passes.length, 0);
    assert.equal(m2.passes.length, 0);
  });

  it('TD-050: tryb „space” zapisuje asystę jako { player }, jak w trybie klasycznym', async () => {
    const { createFootballStats } = await loadCore();
    const stats = createFootballStats();
    const a = { V: 1, w: 'a', ea: red, H: { a: { x: 0, y: 0 } } };
    const b = { V: 2, w: 'b', ea: red, H: { a: { x: 100, y: 0 } } };
    const c = { V: 3, w: 'c', ea: blue, H: { a: { x: 200, y: 0 } } };
    const room = fakeRoom([a, b, c]);
    const stadium = {
      w: 'Space Test', qc: 300, $b: 500, Ye: 0, Ge: 0, kc: 100, pf: false,
      ld: 0, Td: 400, Sd: 200, kd: 50, Uc: 0, jd: 0, Fe: 0, Lf: false,
      Dd: [], md: [],
      ge: { m: 1.5, aa: 0.5, Ca: 0.96, Ce: 0.1, Te: 0.07, Ue: 0.96, Re: 5, v: 63, oa: { x: 0, y: 0 }, Z: 15, Se: 0 },
      U: [], J: [], qa: [], pb: [],
      tc: [
        { W: { x: -400, y: -80 }, ca: { x: -400, y: 80 }, qe: red },
        { W: { x: 400, y: -80 }, ca: { x: 400, y: 80 }, qe: blue }
      ],
      F: [{ a: { x: 0, y: 0 }, D: { x: 0, y: 0 }, oa: { x: 0, y: 0 }, Z: 10, m: 0.5, aa: 1, Ca: 0.99, R: 0xffffff, h: 63, v: 1 }]
    };
    const ball = { a: { x: 0, y: 0 } };
    const game = { Ma: room, S: stadium };
    stats.attach(room);
    stats.beforeTick(game);
    // a dotyka piłki, potem b (ta sama drużyna) i pada gol dla Red
    stats.onPlayingTick(game, [ball], room.I);
    ball.a = { x: 100, y: 0 };
    stats.onPlayingTick(game, [ball], room.I);
    room.Ni(red);
    // wznowienie: rywal c dotyka piłki, potem b i pada gol dla Red (bez asysty)
    room.lq();
    ball.a = { x: 200, y: 0 };
    stats.onPlayingTick(game, [ball], room.I);
    ball.a = { x: 100, y: 0 };
    stats.onPlayingTick(game, [ball], room.I);
    room.Ni(red);
    stats.detach();
    const [m] = stats.match;
    assert.equal(m.spaceMode, true);
    assert.deepEqual(m.goals.map((g) => [g.scorer, g.assist]), [
      ['b', { player: 'a' }],
      ['b', false]
    ]);
    assert.equal(m.player.find((p) => p.nick === 'a').assists, 1);
    assert.deepEqual(invariantErrors({ playerList: stats.playerList, matches: stats.match }), []);
  });
});

// Celny strzał (TD-048): lot swobodny piłki z jej tłumieniem i grawitacją, na każdą bramkę rywala.
// Obie próbki mają tłumienie 0,99 i bramki po bokach, więc te przypadki są tylko tutaj.
// Syntetyczne powtórki (TD-049, B-19, decyzja 38): test/fixtures/synthetic/*.hbr2 ze skryptu
// scripts/make-synthetic-replays.js (testy go nie uruchamiają). Wartości oczekiwane są wyprowadzone
// z chwil w scenariuszu i z definicji statystyk (wersja STATS_VERSION w football.js), nie z wyniku dekodera.
// Rachunek ticków (tick = jedno wywołanie kroku gry):
//   - akcja w chwili t działa przed tickiem t + 1, więc klawisz kopnięcia w chwili t to kopnięcie w ticku t + 1;
//   - mecz jest w toku od ticku po tym, w którym piłka pierwszy raz się ruszyła; tick gola jest jeszcze w toku;
//     potem 150 ticków przerwy i wznowienie (rozpoczyna drużyna, która straciła gola);
//   - posiadanie: każdy tick meczu w toku od kopnięcia (dotknięcia) do końca akcji; gameTicks = ticki w toku − 1;
//   - lot piłki: pozycja += prędkość, potem prędkość × tłumienie; kopnięcie daje prędkość 5 (kickStrength 5,
//     invMass piłki 1). Z tłumieniem 0,99: z x = 0 do linii x = 370 w 135. ticku ruchu, z x = 250 w 28.,
//     z x = 450 do x = 550 w 23. Pierwszy tick ruchu to tick kopnięcia.
describe('syntetyczne powtórki (B-19)', () => {
  const SYNTHETIC = path.join(FIXTURES, 'synthetic');
  const NAMES = ['classic', 'space', 'real-soccer-damping', 'same-nick', 'two-matches', 'mid-match', 'own-goal', 'saves', 'receiver'];
  const cache = {};
  const bytesOf = (name) => fs.readFileSync(path.join(SYNTHETIC, name + '.hbr2'));
  const load = async (name) => (cache[name] ??= (await loadCore()).analyzeReplay(bytesOf(name)));
  // gol w skrócie: strzelec, asystent (albo false), drużyna gola, wynik po golu
  const goalsOf = (m) => m.goals.map((g) => [g.scorer, g.assist ? g.assist.player : false, g.for, g.currentScore.join(':')]);
  // liczniki graczy meczu: [nick, gole, asysty, kopnięcia]
  const countersOf = (m) => m.player.map((p) => [p.nick, p.goals, p.assists, p.kicks]);
  // pola bez czasu (U2: tick, gameTicks) i bez cech dodanych w statsVersion 4: do porównań z dawnymi listami
  const NEW_FIELDS = ['tick', 'gameTicks', 'team', 'speed', 'receiver', 'intercepted', 'xg'];
  const old = (list) => list.map((e) => {
    const o = { ...e };
    for (const k of NEW_FIELDS) delete o[k];
    if (o.lastShot) o.lastShot = old([o.lastShot])[0];
    return o;
  });
  // [tick powtórki, czas gry] każdego wpisu
  const timesOf = (list) => list.map((e) => [e.tick, e.gameTicks]);
  const teamStats = (m) => pick(m, ['scoreRed', 'scoreBlue', 'kicksRed', 'kicksBlue', 'shotsRed', 'shotsBlue', 'passesRed', 'passesBlue', 'possRed', 'possBlue', 'gameTicks']);

  for (const name of NAMES) {
    it(`${name}: plik w wersji 3, kilka KB, niezmienniki statystyk`, async () => {
      const r = await load(name);
      assert.equal(r.header.version, 3);
      assert.ok(r.header.bytes < 4096, `${r.header.bytes} B`);
      assert.deepEqual(invariantErrors(r), []);
      // decyzja 41: mecz nagrany od startu ma wynik na starcie 0:0 (tylko mid-match zaczyna się od 1:0)
      if (name !== 'mid-match') for (const m of r.matches) assert.deepEqual(m.scoreAtStart, [0, 0]);
    });
  }

  it('classic: podanie i gol z asystą, gol samobójczy, rywal zrywa łańcuch podań', async () => {
    const r = await load('classic');
    assert.equal(r.matches.length, 1);
    const m = r.matches[0];
    assert.equal(m.stadium.name, 'Synthetic Classic');
    assert.equal(m.stadium.ballPhysics.damping, 0.99);
    assert.equal(m.spaceMode, false);
    assert.equal(m.realSoccerMode, false);
    assert.deepEqual(r.playerList, ['Red1', 'Red2', 'Blue1']);
    assert.deepEqual([m.redTeam, m.blueTeam], [['Red1', 'Red2'], ['Blue1']]);
    // akcja 1: Red1 (tick 12), Red2 (32) → gol; akcja 2: Blue1 (222) we własną bramkę;
    // akcja 3: Blue1 (522), Red1 (532), Blue1 (542), Red2 (552), każde kopnięcie w górę
    assert.deepEqual(old(m.kicks), [
      { player: 'Red1', x: 0, y: 0 }, { player: 'Red2', x: 250, y: 0 },
      { player: 'Blue1', x: 0, y: 0 },
      { player: 'Blue1', x: 0, y: 0 }, { player: 'Red1', x: 0, y: -60 }, { player: 'Blue1', x: 100, y: 60 }, { player: 'Red2', x: -100, y: 60 },
    ]);
    // U2: tick kopnięcia i czas gry (ticku w toku, który zaraz liczy; kopnięcie z rozpoczęcia: pierwszy tick w toku)
    // akcja 1: ticki w toku 13..59 (czas gry 0..46), akcja 2 od ticku 223 (47), akcja 3 od ticku 523 (181)
    assert.deepEqual(timesOf(m.kicks), [[12, 0], [32, 19], [222, 47], [522, 181], [532, 190], [542, 200], [552, 210]]);
    assert.deepEqual(goalsOf(m), [['Red2', 'Red1', 'Red', '1:0'], ['Blue1 (own goal)', false, 'Red', '2:0']]);
    // TD-046: ostatni dotykający = ostatni kopiący, więc lastKicker = strzelec
    assert.deepEqual(m.goals.map((g) => [g.lastKicker, g.ownGoal, g.tick, g.gameTicks]), [['Red2', false, 59, 46], ['Blue1 (own goal)', true, 356, 180]]);
    assert.deepEqual(m.goals[0].shot, m.kicks[1]); // kopnięcie strzelca
    assert.deepEqual(m.goals[0].assist.shot, m.kicks[0]); // kopnięcie asystenta
    // jedno podanie: Red1 → Red2 w akcji 1; w akcji 3 każde kopnięcie po kopnięciu rywala
    assert.deepEqual(m.passes, [{ player: 'Red1', shot: { x: 250, y: 0, vx: 5, vy: 0 }, lastShot: m.kicks[0], receiver: 'Red2', intercepted: false, team: 'Red', tick: 12, gameTicks: 0 }]);
    assert.deepEqual(m.passNetwork, { Red: [{ from: 'Red1', to: 'Red2', count: 1 }], Blue: [] });
    // celny tylko strzał Red2 (lot wzdłuż y = 0 do bramki Blue); kopnięcia w górę nie przecinają linii bramek,
    // gol samobójczy leci we własną bramkę, a liczą się tylko bramki rywala
    assert.deepEqual(withoutXg(m.shots), [{ player: 'Red2', from: { x: 250, y: 0 }, to: { x: 370, y: 0 }, team: 'Red', speed: 5, tick: 32, gameTicks: 19 }]);
    assert.deepEqual(m.saves, []);
    // oś czasu: wszystkie zdarzenia po ticku (podanie w chwili kopnięcia podającego)
    assert.deepEqual(m.timeline.map((e) => [e.type, e.tick, e.player, e.i]), [
      ['kick', 12, 'Red1', 0], ['pass', 12, 'Red1', 0], ['kick', 32, 'Red2', 1], ['shot', 32, 'Red2', 0], ['goal', 59, 'Red2', 0],
      ['kick', 222, 'Blue1', 2], ['goal', 356, 'Blue1', 1],
      ['kick', 522, 'Blue1', 3], ['kick', 532, 'Red1', 4], ['kick', 542, 'Blue1', 5], ['kick', 552, 'Red2', 6],
    ]);
    // ticki w toku: akcja 1 13..59 (gol: kopnięcie 32 + 28 − 1), akcja 2 223..356 (222 + 135 − 1),
    // akcja 3 523..560 (stop w chwili 560): 47 + 134 + 38 = 219
    // posiadanie Red: 13..59 (47) + 532..541 (10) + 552..560 (9) = 66
    // posiadanie Blue: 223..356 (134) + 523..531 (9) + 542..551 (10) = 153
    assert.deepEqual(teamStats(m), {
      scoreRed: 2, scoreBlue: 0, kicksRed: 4, kicksBlue: 3, shotsRed: 1, shotsBlue: 0,
      passesRed: 1, passesBlue: 0, possRed: 66, possBlue: 153, gameTicks: 218,
    });
    assert.deepEqual(countersOf(m), [['Red1', 0, 1, 2], ['Red2', 1, 0, 2], ['Blue1', 0, 0, 3]]);
    assert.deepEqual(r.markers.map((k) => k.kind), [2, 2]); // dwa gole w bramce Blue
    assert.deepEqual(r.goalTimes.map((g) => g.replayTick), [59, 356]);
  });

  it('classic: zdarzenia w pliku policzone wszystkie, z pierwszym (TD-070)', async () => {
    const r = await load('classic');
    assert.equal(r.eventsByClass.oa, 3); // 3 wejścia graczy; pierwsze zdarzenie pliku to wejście Red1
    assert.equal(r.events, 43);
    // to samo bez symulacji: liczba zdarzeń nie zależy od opcji
    const { analyzeReplay } = await loadCore();
    assert.deepEqual(pick(analyzeReplay(bytesOf('classic'), { simulate: false }), ['events', 'eventsByClass']), pick(r, ['events', 'eventsByClass']));
  });

  it('space: tryb „space”, dotknięcia, gol z asystą i gol samobójczy', async () => {
    const r = await load('space');
    const m = r.matches[0];
    assert.equal(m.stadium.name, 'Synthetic Space');
    assert.equal(m.stadium.playerPhysics.bCoef, 2); // bCoef gracza > 1 = tryb „space”
    assert.equal(m.spaceMode, true);
    assert.equal(m.realSoccerMode, false);
    // dotknięcia: A1 (tick 21), A2 (31), B1 (231); środek gracza 25 px od środka piłki (15 + 10)
    assert.deepEqual(m.touches, ['A1', 'A2', 'B1']);
    assert.deepEqual(m.kicks, []);
    assert.deepEqual(m.shots, []);
    // asysta jako { player } (TD-050); w trybie „space” gol nie ma kopnięcia ani pozycji piłki
    assert.deepEqual(goalsOf(m), [['A2', 'A1', 'Red', '1:0'], ['B1 (own goal)', false, 'Red', '2:0']]);
    assert.deepEqual(m.goals[0].assist, { player: 'A1' });
    assert.equal(m.goals[0].shot, undefined);
    assert.equal(m.goals[0].ballCoord, undefined);
    // ticki w toku: akcja 1 12..58 (piłka rusza w ticku 11; gol: prędkość 3 od ticku 32, z x = 300 do 370
    // w 27. ticku ruchu), akcja 2 222..246 (prędkość 3 od ticku 232, z x = 330 w 15. ticku): 47 + 25 = 72
    // posiadanie: Red od dotknięcia A1 21..58 (38), Blue od dotknięcia B1 231..246 (16)
    assert.deepEqual(pick(m, ['scoreRed', 'scoreBlue', 'possRed', 'possBlue', 'gameTicks']), { scoreRed: 2, scoreBlue: 0, possRed: 38, possBlue: 16, gameTicks: 71 });
    assert.deepEqual(countersOf(m), [['A1', 0, 1, 0], ['A2', 1, 0, 0], ['B1', 0, 0, 0]]);
    assert.deepEqual(m.bumps, []); // gracze nigdy bliżej niż 30 px od siebie
  });

  it('space: dotknięcie A2 po dotknięciu A1 to podanie A1 (TD-069)', async () => {
    const m = (await load('space')).matches[0];
    assert.deepEqual(pick(m, ['passesRed', 'passesBlue']), { passesRed: 1, passesBlue: 0 });
    // podanie należy do A1 (tick i czas gry jego dotknięcia), odbiorca A2
    assert.deepEqual(m.passes, [{ player: 'A1', receiver: 'A2', intercepted: false, team: 'Red', tick: 21, gameTicks: 9 }]);
    assert.deepEqual(m.passNetwork, { Red: [{ from: 'A1', to: 'A2', count: 1 }], Blue: [] });
  });

  it('real-soccer-damping: nazwa „real soccer”, tłumienie 0,97 i grawitacja piłki w celnym strzale (TD-048)', async () => {
    const r = await load('real-soccer-damping');
    const m = r.matches[0];
    assert.equal(m.stadium.name, 'Synthetic Real Soccer');
    assert.equal(m.realSoccerMode, true);
    assert.equal(m.spaceMode, false);
    assert.equal(m.stadium.ballPhysics.damping, 0.97);
    // kopnięcie 1 z x = 0: zasięg 5 / 0,03 ≈ 167 px < 370, niecelne (przy tłumieniu 0,99 byłoby celne);
    // kopnięcie 2 z x = 250: linia x = 370 w 42. ticku ruchu, celne, gol w ticku 102 + 42 − 1 = 143;
    // kopnięcie 3 z x = 250 z grawitacją 0,2 w dół: przy x = 370 piłka jest na y ≈ 116, poza słupkiem (64)
    assert.deepEqual(old(m.kicks), [{ player: 'A', x: 0, y: 0 }, { player: 'A', x: 250, y: 0 }, { player: 'A', x: 250, y: 0 }]);
    assert.deepEqual(old(m.shots), [{ player: 'A', from: { x: 250, y: 0 }, to: { x: 370, y: 0 } }]);
    assert.deepEqual(goalsOf(m), [['A', false, 'Red', '1:0']]); // ten sam gracz dwa razy: bez asysty i podania
    // ticki w toku: akcja 1 13..143 (131); w akcji 2 grawitacja rusza piłkę w ticku 301, więc mecz jest
    // w toku od ticku 302, a kopnięcie w ticku 302 już się liczy: 302..360 (59). Razem 190, wszystko Red
    assert.deepEqual(teamStats(m), {
      scoreRed: 1, scoreBlue: 0, kicksRed: 3, kicksBlue: 0, shotsRed: 1, shotsBlue: 0,
      passesRed: 0, passesBlue: 0, possRed: 190, possBlue: 0, gameTicks: 189,
    });
    assert.deepEqual(countersOf(m), [['A', 1, 0, 3], ['B', 0, 0, 0]]);
  });

  it('same-nick: dwóch „Twin” naraz to dwa wpisy, ponowne wejście łączy się z pierwszym (TD-047)', async () => {
    const r = await load('same-nick');
    const m = r.matches[0];
    assert.deepEqual(r.playerList, ['Twin', 'Twin (2)']);
    // id 1 i id 3 to ta sama nazwa „Twin”: id 3 wszedł, gdy w pokoju był tylko „Twin (2)”
    assert.deepEqual([...new Set(r.playerEntries.map((e) => e.id))], [1, 2, 3]);
    assert.ok(r.playerEntries.every((e) => e.name === 'Twin'));
    assert.deepEqual([m.redTeam, m.blueTeam], [['Twin'], ['Twin (2)']]);
    // gole z rozpoczęcia (x = 0, 135. tick ruchu): id 1 w ticku 146, id 2 w 456, id 3 w 756
    assert.deepEqual(goalsOf(m), [['Twin', false, 'Red', '1:0'], ['Twin (2)', false, 'Blue', '1:1'], ['Twin', false, 'Red', '2:1']]);
    assert.deepEqual(r.goalTimes.map((g) => g.replayTick), [146, 456, 756]);
    // każda akcja: 134 ticki w toku po kopnięciu z rozpoczęcia; Red dwie akcje, Blue jedna
    assert.deepEqual(teamStats(m), {
      scoreRed: 2, scoreBlue: 1, kicksRed: 2, kicksBlue: 1, shotsRed: 2, shotsBlue: 1,
      passesRed: 0, passesBlue: 0, possRed: 268, possBlue: 134, gameTicks: 401,
    });
    assert.deepEqual(countersOf(m), [['Twin', 2, 0, 2], ['Twin (2)', 1, 0, 1]]);
    assert.deepEqual(m.player.map((p) => p.id), [1, 2]); // wpis „Twin” ma id pierwszego wejścia
    // zmiana drużyny id 3 w trakcie meczu: po 268 tickach w toku (gameTicks 267 = 0:04)
    assert.deepEqual(m.changes, [['Twin', 'Red', '0:04']]);
  });

  it('two-matches: zmiana stadionu i drużyn, nowy gracz, pierwsze kopnięcie meczu nie jest podaniem (TD-028, TD-044)', async () => {
    const r = await load('two-matches');
    assert.equal(r.matches.length, 2);
    const [m1, m2] = r.matches;
    assert.deepEqual(r.playerList, ['P', 'Q', 'R']);
    // mecz 1: P z rozpoczęcia (tick 12), gol w ticku 146; R jeszcze nie ma, więc ma zera
    assert.equal(m1.stadium.name, 'Synthetic Classic');
    assert.deepEqual([m1.redTeam, m1.blueTeam], [['P'], ['Q']]);
    assert.deepEqual(goalsOf(m1), [['P', false, 'Red', '1:0']]);
    assert.deepEqual(teamStats(m1), {
      scoreRed: 1, scoreBlue: 0, kicksRed: 1, kicksBlue: 0, shotsRed: 1, shotsBlue: 0,
      passesRed: 0, passesBlue: 0, possRed: 134, possBlue: 0, gameTicks: 133,
    });
    assert.deepEqual(countersOf(m1), [['P', 1, 0, 1], ['Q', 0, 0, 0], ['R', 0, 0, 0]]);
    // mecz 2: stadion z bramkami na x = ±550; Q (teraz Red) podaje w górę (tick 322), R strzela z x = 450
    // (tick 332, linia x = 550 w 23. ticku ruchu: gol w ticku 354); P (teraz Blue) bez kopnięć
    assert.equal(m2.stadium.name, 'Synthetic Big');
    assert.deepEqual(m2.stadium.goals.map((g) => g.p0[0]).sort((a, b) => a - b), [-550, 550]);
    assert.deepEqual([m2.redTeam, m2.blueTeam], [['Q', 'R'], ['P']]);
    assert.deepEqual(goalsOf(m2), [['R', 'Q', 'Red', '1:0']]);
    assert.deepEqual(old(m2.passes), [{ player: 'Q', shot: { x: 450, y: 0, vx: 5, vy: 0 }, lastShot: { player: 'Q', x: 0, y: 0 } }]);
    assert.deepEqual(m2.passes.map((p) => [p.receiver, p.intercepted]), [['R', false]]);
    assert.deepEqual(old(m2.shots), [{ player: 'R', from: { x: 450, y: 0 }, to: { x: 550, y: 0 } }]);
    // czas gry liczy się od zera w każdym meczu; tick powtórki biegnie dalej
    assert.deepEqual(timesOf(m2.kicks), [[322, 0], [332, 9]]); // mecz 2 w toku od ticku 323
    // ticki w toku 323..354 (32), wszystkie Red
    assert.deepEqual(teamStats(m2), {
      scoreRed: 1, scoreBlue: 0, kicksRed: 2, kicksBlue: 0, shotsRed: 1, shotsBlue: 0,
      passesRed: 1, passesBlue: 0, possRed: 32, possBlue: 0, gameTicks: 31,
    });
    assert.deepEqual(countersOf(m2), [['P', 0, 0, 0], ['Q', 0, 1, 1], ['R', 1, 0, 1]]);
    assert.deepEqual(r.goalTimes.map((g) => [g.match, g.replayTick]), [[0, 146], [1, 354]]);
  });

  it('mid-match: nagranie od środka meczu; gol bez dotknięcia ma nieznanego strzelca, gol ciałem ma strzelca (TD-046)', async () => {
    const { createReplay } = await loadCore();
    // stan na starcie nagrania: mecz w toku, 1:0 dla Red w grze (Pb = gole Red, Kb = gole Blue)
    const game = createReplay(bytesOf('mid-match')).T.K;
    assert.deepEqual([game.Pb, game.Kb], [1, 0]);
    const r = await load('mid-match');
    assert.equal(r.matches.length, 1);
    const m = r.matches[0];
    // gol 1: piłka kopnięta przed nagraniem, gol samobójczy B w ticku 126 nagrania; gol 2: B wpycha piłkę
    // ciałem do bramki Red; gol 3: A z rozpoczęcia (tick 602, gol w ticku 736). Strzelec gola 1 nieznany (nikt
    // w nagraniu nie dotknął piłki); gol 2 ma strzelca B: ostatni dotykający, choć nie kopnął (TD-046)
    assert.deepEqual(goalsOf(m), [[null, false, 'Red', '1:0'], ['B', false, 'Blue', '1:1'], ['A', false, 'Red', '2:1']]);
    assert.deepEqual(m.goals.map((g) => g.lastKicker), [null, null, 'A']);
    assert.ok(m.goals[0].ballCoord && m.goals[1].ballCoord);
    assert.equal(r.goalTimes[0].replayTick, 126);
    assert.equal(r.goalTimes[2].replayTick, 736);
    // decyzja 41: wynik liczy gole z nagrania; scoreAtStart to wynik z gry na starcie (1:0 sprzed nagrania)
    assert.deepEqual(pick(m, ['scoreRed', 'scoreBlue', 'scoreAtStart']), { scoreRed: 2, scoreBlue: 1, scoreAtStart: [1, 0] });
    assert.deepEqual(old(m.kicks), [{ player: 'A', x: 0, y: 0 }]);
    // posiadanie tylko po kopnięciu A: ticki 603..736 (134); przed nim nikt w akcji nie kopnął
    assert.deepEqual(pick(m, ['possRed', 'possBlue', 'passesRed', 'passesBlue', 'shotsRed', 'shotsBlue']), {
      possRed: 134, possBlue: 0, passesRed: 0, passesBlue: 0, shotsRed: 1, shotsBlue: 0,
    });
    assert.deepEqual([m.redTeam, m.blueTeam], [['A'], ['B']]);
    assert.deepEqual(countersOf(m), [['A', 1, 0, 1], ['B', 1, 0, 0]]);
  });

  it('own-goal: strzelec to ostatni dotykający, także ciałem; rywal jako ostatni = gol samobójczy (TD-046)', async () => {
    const m = (await load('own-goal')).matches[0];
    // gol 1: A podaje (tick 12), B dotyka ciałem (tick 31) i piłka wpada: strzelec B, asysta A (dawniej A bez asysty)
    // gol 2: A kopie obok słupka (tick 242), D (Blue) dotyka ciałem (tick 261), piłka wpada do bramki Blue
    assert.deepEqual(goalsOf(m), [['B', 'A', 'Red', '1:0'], ['D (own goal)', false, 'Red', '2:0']]);
    assert.deepEqual(m.goals.map((g) => [g.lastKicker, g.ownGoal, g.tick]), [['A', false, 58], ['A', true, 288]]);
    // strzał i asysta gola z dotknięcia: pozycja piłki w chwili dotknięcia
    assert.deepEqual(m.goals[0].shot, { player: 'B', x: 300, y: 0 });
    assert.deepEqual(m.goals[0].assist.shot, { player: 'A', x: 0, y: 0 });
    assert.deepEqual(m.shots, []); // oba kopnięcia A niecelne
    assert.deepEqual(countersOf(m), [['A', 0, 1, 2], ['B', 1, 0, 0], ['D', 0, 0, 1]]);
    assert.deepEqual(m.passes, []); // podanie liczy się dalej z kopnięć (B nie kopnął)
  });

  it('saves: obrona po celnym strzale; gol mimo dotknięcia bramkarza nie jest obroną i zostaje strzelcowi (B-27)', async () => {
    const m = (await load('saves')).matches[0];
    // strzał 1 z rozpoczęcia (tick 12), D dotyka piłki w ticku 51 (czas gry 51 − 13 = 38) przy x = 330
    assert.deepEqual(m.saves, [{ player: 'D', team: 'Blue', tick: 51, gameTicks: 38, x: 330, y: 0, shooter: 'A' }]);
    assert.deepEqual([m.savesRed, m.savesBlue], [0, 1]);
    assert.deepEqual(m.player.map((p) => [p.nick, p.saves]), [['A', 0], ['D', 1]]);
    // strzał 2 (tick 102): D dotyka w ticku 111, piłka wpada w ticku 126: gol A, nie samobójczy D, bez obrony
    assert.deepEqual(goalsOf(m), [['A', false, 'Red', '1:0']]);
    assert.deepEqual(m.goals.map((g) => [g.lastKicker, g.ownGoal, g.tick]), [['A', false, 126]]);
    assert.deepEqual(m.timeline.map((e) => [e.type, e.tick, e.player]), [
      ['kick', 12, 'A'], ['shot', 12, 'A'], ['save', 51, 'D'], ['kick', 102, 'A'], ['shot', 102, 'A'], ['goal', 126, 'A'],
    ]);
  });

  it('receiver: odbiorca podania i przechwyt, sieć podań (B-25)', async () => {
    const m = (await load('receiver')).matches[0];
    // 1: A (tick 12) → rywal D dotyka (21) → B kopie (32): odbiorca B, przechwyt
    // 2: B (32) → C dotyka ciałem (51) → A kopie (62): odbiorca C (pierwszy z drużyny, który dotknął)
    // 3: A (62) → B dotyka ciałem (71) i kopie (82): odbiorca B
    assert.deepEqual(m.passes.map((p) => [p.player, p.receiver, p.intercepted, p.tick, p.gameTicks]), [
      ['A', 'B', true, 12, 0], ['B', 'C', false, 32, 19], ['A', 'B', false, 62, 49],
    ]);
    assert.deepEqual(pick(m, ['passesRed', 'passesBlue']), { passesRed: 3, passesBlue: 0 });
    assert.deepEqual(m.passNetwork, { Red: [{ from: 'A', to: 'B', count: 2 }, { from: 'B', to: 'C', count: 1 }], Blue: [] });
  });

  it('heatmapGrid: siatka 64 × 32 na boisko + 10%, próbka co 6 ticków meczu w toku (B-23)', async () => {
    const m = (await load('classic')).matches[0];
    const g = m.heatmapGrid;
    // tło Classic 370 × 170 (połowy) + 10%
    assert.deepEqual(pick(g, ['cols', 'rows', 'xMin', 'xMax', 'yMin', 'yMax', 'sampleEvery']), { cols: 64, rows: 32, xMin: -407, xMax: 407, yMin: -187, yMax: 187, sampleEvery: 6 });
    assert.deepEqual(g.players.map((p) => [p.nick, p.team]), [['Red1', 'Red'], ['Red2', 'Red'], ['Blue1', 'Blue']]);
    // czas gry 0..218: próbki w 0, 6, …, 216 = 37 na gracza
    for (const p of g.players) {
      assert.ok(Array.isArray(p.counts) && p.counts.length === 64 * 32);
      assert.equal(p.counts.reduce((a, b) => a + b, 0), 37);
    }
    // komórka punktu (x, y): kolumna floor((x + 407) · 64 / 814), wiersz floor((y + 187) · 32 / 374)
    const cell = (x, y) => Math.floor((y + 187) * 32 / 374) * 64 + Math.floor((x + 407) * 64 / 814);
    // Red1 stoi w (-300, -150) od ticku 30 do gola (czas gry 17..46: próbki 18, 24, …, 42 = 5)
    assert.ok(g.players[0].counts[cell(-300, -150)] >= 5);
  });

  // B-12: pełny plik (nie sam nagłówek) z wersją 4: dekoder odrzuca go po numerze wersji, a Web Worker
  // strony (src/analysis/analysis.worker.js) zamienia błąd na wiadomość, z której UI robi komunikat
  it('unknown-version: plik w wersji 4 daje unsupported_version w rdzeniu i { kind: "version" } w Workerze (B-12)', async () => {
    const { analyzeReplay, createReplay, readReplayHeader } = await loadCore();
    const { Kb, q } = await import('@hbra/replay-core/haxball');
    const bytes = bytesOf('unknown-version');
    assert.equal(readReplayHeader(new Uint8Array(bytes)).version, 4);
    const isVersionError = (e) => e instanceof q && e.Ta instanceof Kb && e.Ta.Id === 4 && e.code === 'unsupported_version' && e.version === 4;
    for (const fn of [() => analyzeReplay(bytes), () => analyzeReplay(bytes, { simulate: false }), () => createReplay(bytes)]) {
      assert.throws(fn, isVersionError);
    }
    // Worker bez przeglądarki: self z postMessage, potem wiadomość z bajtami jak z src/analysis/client.js
    const sent = [];
    const prevSelf = globalThis.self;
    globalThis.self = { postMessage: (m) => sent.push(m) };
    try {
      await import(require('node:url').pathToFileURL(path.join(__dirname, '..', 'src', 'analysis', 'analysis.worker.js')).href);
      const copy = new Uint8Array(bytes).slice();
      globalThis.self.onmessage({ data: { bytes: copy.buffer, progressEvery: 2000 } });
    } finally {
      globalThis.self = prevSelf;
    }
    assert.deepEqual(sent, [{ type: 'error', kind: 'version', version: 4 }]);
  });
});

describe('celny strzał (shotTarget)', () => {
  const free = { damping: 0.99, gx: 0, gy: 0 };
  const right = { x0: 450, y0: -80, x1: 450, y1: 80, team: 'Blue' }; // bramka Blue po prawej
  const left = { x0: -450, y0: -80, x1: -450, y1: 80, team: 'Red' };

  it('zasięg zależy od tłumienia piłki (dawniej stała 99.762 dla każdego stadionu)', async () => {
    const { shotTarget } = await loadCore();
    const ball = { x: 0, y: 0, vx: 5, vy: 0 }; // zasięg 5 / (1 - tłumienie): 500 px przy 0,99, 250 px przy 0,98
    assert.deepEqual(shotTarget(ball, free, [left, right], 'Red'), { x: 450, y: 0 });
    assert.equal(shotTarget(ball, { damping: 0.98, gx: 0, gy: 0 }, [left, right], 'Red'), null);
  });

  it('tylko bramka rywala: kopnięcie we własną bramkę nie jest strzałem', async () => {
    const { shotTarget } = await loadCore();
    const ball = { x: 0, y: 0, vx: 10, vy: 0 };
    assert.equal(shotTarget(ball, free, [left, right], 'Blue'), null);
    assert.deepEqual(shotTarget({ ...ball, vx: -10 }, free, [left, right], 'Blue'), { x: -450, y: 0 });
  });

  it('bramki u góry i u dołu, kilka bramek jednej drużyny', async () => {
    const { shotTarget } = await loadCore();
    const top = { x0: -50, y0: -300, x1: 50, y1: -300, team: 'Blue' };
    const bottom = { x0: -50, y0: 300, x1: 50, y1: 300, team: 'Blue' };
    assert.deepEqual(shotTarget({ x: 0, y: 0, vx: 0, vy: -10 }, free, [top, bottom], 'Red'), { x: 0, y: -300 });
    assert.deepEqual(shotTarget({ x: 0, y: 0, vx: 0, vy: 10 }, free, [top, bottom], 'Red'), { x: 0, y: 300 });
    assert.equal(shotTarget({ x: 0, y: 0, vx: 10, vy: 0 }, free, [top, bottom], 'Red'), null);
  });

  it('grawitacja piłki zakrzywia tor', async () => {
    const { shotTarget } = await loadCore();
    const ball = { x: 0, y: 0, vx: 10, vy: 0 };
    assert.deepEqual(shotTarget(ball, free, [right], 'Red'), { x: 450, y: 0 });
    assert.equal(shotTarget(ball, { damping: 0.99, gx: 0, gy: 0.5 }, [right], 'Red'), null);
  });

  it('statystyki biorą tłumienie z kopniętego dysku i bramki ze stadionu gry', async () => {
    const { createFootballStats } = await loadCore();
    const stats = createFootballStats();
    const a = { V: 1, w: 'a', ea: { w: 'Red' } };
    const room = { I: [a] };
    const stadium = { tc: [{ W: { x: 450, y: -80 }, ca: { x: 450, y: 80 }, qe: { w: 'Blue' } }] };
    stats.attach(room);
    stats.beforeTick({ Ma: room, S: stadium });
    const ball = { x: 0, y: 10, vx: 5, vy: 0 };
    stats.onKick(a, ball, { Ca: 0.98, oa: { x: 0, y: 0 } });
    stats.onKick(a, ball, { Ca: 0.99, oa: { x: 0, y: 0 } });
    stats.detach();
    const [m] = stats.match;
    assert.equal(m.shotsRed, 1);
    // bez powtórki (options.replay) tick jest null; czas gry z meczu (przed startem: -1 + 1)
    assert.ok(m.shots[0].xg >= 0 && m.shots[0].xg <= 1); // B-21: xG z cech strzału (test/xg.test.js)
    assert.deepEqual(withoutXg(m.shots), [{ player: 'a', from: { x: 0, y: 10 }, to: { x: 450, y: 10 }, team: 'Red', speed: 5, tick: null, gameTicks: 0 }]);
  });
});

// Pasek „Analyzing...” (TD-041): raporty rosną, ostatni to dokładnie 1, także gdy liczba ticków
// nie dzieli się przez progressEvery; przy podzielnej 1 nie przychodzi dwa razy.
describe('postęp analizy (onProgress)', () => {
  for (const name of SAMPLES) {
    it(`${name}: raporty rosnące, ostatni = 1`, async () => {
      const { analyzeReplay } = await loadCore();
      const bytes = fs.readFileSync(path.join(FIXTURES, `${name}.hbr2`));
      const seen = [];
      const r = analyzeReplay(bytes, { progressEvery: 1000, onProgress: (v) => seen.push(v) });
      assert.ok(seen.length >= 2);
      for (let i = 1; i < seen.length; i++) assert.ok(seen[i] > seen[i - 1], `raport ${i}: ${seen[i]} po ${seen[i - 1]}`);
      assert.equal(seen[seen.length - 1], 1);
      // podzielna liczba ticków: 1 tylko raz
      const once = [];
      analyzeReplay(bytes, { progressEvery: r.ticks, onProgress: (v) => once.push(v) });
      assert.deepEqual(once, [1]);
    });
  }
});

// Plik .hbr2: "HBR2", wersja 3, długość w tickach, reszta to strumień deflate (raw).
function replayWith(totalFrames, compressed) {
  const head = Buffer.alloc(12);
  head.write('HBR2', 0, 'latin1');
  head.writeUInt32BE(3, 4);
  head.writeUInt32BE(totalFrames, 8);
  return Buffer.concat([head, Buffer.from(compressed)]);
}

describe('limity analizy (TD-042, TD-043)', () => {
  const name = '2020-05-07';
  let bytes;
  before(() => { bytes = fs.readFileSync(path.join(FIXTURES, `${name}.hbr2`)); });

  it('TD-067: plik bez nagłówka HBR2 = not_a_replay (nie replay_too_long), też w createReplay', async () => {
    const { analyzeReplay, createReplay, isReplayFile } = await loadCore();
    const text = Buffer.from('To nie jest powtórka, tylko zwykły plik tekstowy z kilkoma zdaniami.\n');
    assert.ok(text.readUInt32BE(8) > 2592000, 'przypadkowa „długość” z tekstu jest ponad limitem');
    const short = Buffer.from('HBR2\0\0\0\x03'); // nagłówek ucięty przed liczbą ticków
    for (const bad of [text, short, Buffer.alloc(0), Buffer.from('hbr2' + '\0'.repeat(20))]) {
      assert.equal(isReplayFile(bad), false);
      assert.throws(() => analyzeReplay(bad), (e) => e.code === 'not_a_replay');
      assert.throws(() => analyzeReplay(bad, { simulate: false }), (e) => e.code === 'not_a_replay');
      assert.throws(() => createReplay(bad), (e) => e.code === 'not_a_replay');
    }
    assert.equal(isReplayFile(bytes), true);
    assert.equal(isReplayFile(new Uint8Array(bytes).buffer), true, 'ArrayBuffer');
    assert.equal(isReplayFile(bytes.subarray(0, 12)), true, 'sam nagłówek (Home.js czyta 12 bajtów)');
  });

  it('domyślne limity mają zapas: 12 h gry, 128 MiB po rozpakowaniu', async () => {
    const { DEFAULT_LIMITS } = await loadCore();
    assert.equal(DEFAULT_LIMITS.maxTicks, 2592000);
    assert.equal(DEFAULT_LIMITS.maxInflatedBytes, 128 * 1024 * 1024);
  });

  it('maxTicks: za długi nagłówek = replay_too_long przed rozpakowaniem', async () => {
    const { analyzeReplay } = await loadCore();
    const ticks = bytes.readUInt32BE(8);
    assert.throws(() => analyzeReplay(bytes, { maxTicks: ticks - 1 }),
      (e) => e.code === 'replay_too_long' && e.limit === ticks - 1 && e.value === ticks);
    // równo limit przechodzi; bez symulacji długość nie ma znaczenia
    assert.equal(analyzeReplay(bytes, { maxTicks: ticks }).ticks, ticks);
    assert.equal(analyzeReplay(bytes, { maxTicks: 1, simulate: false }).totalFrames, ticks);
  });

  it('maxTicks: nagłówek 2^32 − 1 odrzucony od razu z domyślnym limitem', async () => {
    const { analyzeReplay } = await loadCore();
    const evil = Buffer.from(bytes);
    evil.writeUInt32BE(0xffffffff, 8);
    const t0 = performance.now();
    assert.throws(() => analyzeReplay(evil), (e) => e.code === 'replay_too_long' && e.value === 0xffffffff);
    assert.ok(performance.now() - t0 < 1000);
  });

  it('maxInflatedBytes: za mało = replay_too_large z wartością limitu', async () => {
    const { analyzeReplay } = await loadCore();
    assert.throws(() => analyzeReplay(bytes, { maxInflatedBytes: 1000 }),
      (e) => e.code === 'replay_too_large' && e.limit === 1000);
    // limit sprawdzany też bez symulacji (rozpakowanie jest w konstruktorze Jb)
    assert.throws(() => analyzeReplay(bytes, { maxInflatedBytes: 1000, simulate: false }), (e) => e.code === 'replay_too_large');
  });

  it('maxInflatedBytes: bomba (16 MiB zer w ok. 16 KB) przerwana po limicie', async () => {
    const { analyzeReplay } = await loadCore();
    const pako = require('pako');
    const bomb = replayWith(100, pako.deflateRaw(new Uint8Array(16 * 1024 * 1024)));
    assert.ok(bomb.length < 64 * 1024, `bomba ma ${bomb.length} B`);
    assert.throws(() => analyzeReplay(bomb, { maxInflatedBytes: 1024 * 1024 }),
      (e) => e.code === 'replay_too_large' && e.limit === 1024 * 1024);
  });

  it('limit nie zmienia wyniku i nie zostaje po analizie (odtwarzacz rozpakowuje bez limitu)', async () => {
    const { analyzeReplay } = await loadCore();
    const { setInflateBudget } = await import('@hbra/replay-core/haxball');
    const free = analyzeReplay(bytes, { maxTicks: Infinity, maxInflatedBytes: Infinity });
    const limited = analyzeReplay(bytes);
    assert.deepEqual(summarize(limited), summarize(free));
    assert.throws(() => analyzeReplay(bytes, { maxInflatedBytes: 1000 }));
    const left = setInflateBudget(Infinity);
    assert.equal(left, Infinity);
  });
});

// TD-077: czytnik ustawiony na migawce i doliczony do celu ma dokładnie ten sam stan, co czytnik liczony
// od początku: bajty pokoju (fa.ga), pingi, następne zdarzenie i pozycja w strumieniu.
async function checkSnapshots(bytes, options) {
  const { analyzeReplay, createReplay, createSnapshotCollector, packAnalysis, unpackAnalysis, restoreSnapshot } = await loadCore();
  const { w } = await import('@hbra/replay-core/haxball');
  const run = (rep, tick) => {
    while (rep.Y < tick) {
      while (rep.gg != null && rep.hg === rep.Y) { rep.gg.apply(rep.T); rep.Dl(); }
      rep.Y++;
      rep.T.C(1);
    }
  };
  const stateOf = (rep) => {
    const out = w.ha(4096);
    rep.T.ga(out);
    // kolor „przezroczysty” (-1) czyta się z bajtów jako 4294967295: te same bajty i ten sam obraz
    return { bytes: Buffer.from(out.Sb()).toString('base64'), pings: rep.T.I.map((p) => p.yb), Y: rep.Y, hg: rep.hg, at: rep.Lc.a, next: rep.gg == null, version: rep.T.replayVersion, physics: rep.T.K && rep.T.K.ta.replayVersion };
  };
  const collector = createSnapshotCollector(options);
  const result = analyzeReplay(bytes, { collectors: [collector] });
  result.snapshots = collector.result;
  assert.ok(result.snapshots, 'migawki zebrane');
  // droga z Web Workera: bufor bez kopii
  const packed = packAnalysis(result);
  const snaps = unpackAnalysis(structuredClone(packed.message, { transfer: packed.transfer })).snapshots;
  const jump = createReplay(bytes), total = jump.mf, room = jump.T;
  const targets = [...Array(24)].map((_, i) => Math.floor((i * 0.618034 % 1) * total));
  targets.push(total, 0, snaps.every, snaps.every + 1, snaps.every - 1, total);
  const expected = new Map(), line = createReplay(bytes);
  for (const t of [...new Set(targets.map((x) => Math.min(x, total)))].sort((a, b) => a - b)) {
    run(line, t);
    expected.set(t, stateOf(line));
  }
  let restored = 0;
  for (const t of targets.map((x) => Math.min(x, total))) {
    const from = jump.Y;
    if (restoreSnapshot(jump, snaps, t)) {
      restored++;
      assert.ok(t - jump.Y < snaps.every || jump.Y === (snaps.evAt.length - 1) * snaps.every, `migawka najbliżej ticku ${t}`);
    } else assert.ok(t >= from, 'wstecz zawsze z migawki');
    run(jump, t);
    assert.deepEqual(stateOf(jump), expected.get(t), `tick ${t} po skoku z ${from}`);
  }
  assert.equal(jump.T, room, 'ten sam obiekt pokoju (słuchacze zostają)');
  assert.ok(restored > 5);
  return snaps;
}

describe('migawki stanu do szybkiego skoku w odtwarzaczu (TD-077)', () => {
  for (const [name, options] of [
    ['2020-05-07.hbr2', undefined],
    ['HBReplay-2020-04-02-23h11m.hbr2', undefined],
    ['synthetic/two-matches.hbr2', { every: 20 }], // zmiana stadionu między meczami
    ['synthetic/same-nick.hbr2', { every: 20 }],
  ]) {
    it(`${name}: skok z migawki = liczenie od początku`, async () => {
      await checkSnapshots(fs.readFileSync(path.join(__dirname, 'fixtures', name)), options);
    });
  }

  it('limit pamięci: co druga migawka odpada, odstęp rośnie, skok dalej dokładny', async () => {
    const snaps = await checkSnapshots(fs.readFileSync(path.join(__dirname, 'fixtures', '2020-05-07.hbr2')), { maxBytes: 200000 });
    assert.ok(snaps.bytes.length <= 200000);
    assert.ok(snaps.every > 600);
  });

  it('migawki innej powtórki albo ich brak: czytnik bez zmian', async () => {
    const { analyzeReplay, createReplay, createSnapshotCollector, restoreSnapshot } = await loadCore();
    const read = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));
    const collector = createSnapshotCollector();
    analyzeReplay(read('2020-05-07.hbr2'), { collectors: [collector] });
    const rep = createReplay(read('HBReplay-2020-04-02-23h11m.hbr2'));
    assert.equal(restoreSnapshot(rep, collector.result, 5000), false);
    assert.equal(restoreSnapshot(rep, null, 5000), false);
    assert.equal(rep.Y, 0);
  });
});

describe('obsługa starszych wersji .hbr2 (v1 i v2, TD-015)', () => {
  function writeDiscV12(wr, d) {
    wr.s(d.x); wr.s(d.y); wr.s(d.vx || 0); wr.s(d.vy || 0);
    wr.s(d.r); wr.s(d.bCoef ?? 0.5); wr.s(d.invMass ?? 1); wr.s(d.damping ?? 0.99);
    wr.tb(d.color ?? 0xffffff); wr.O(d.cMask ?? 63); wr.O(d.cGroup ?? 1);
  }

  function writeStadiumV12(wr, st, ver) {
    wr.l(255);
    wr.Db(st.name);
    wr.O(st.bgType ?? 1);
    wr.s(st.bgW ?? 370); wr.s(st.bgH ?? 170); wr.s(st.kickOffR ?? 64); wr.s(st.cornerR ?? 0); wr.s(st.goalLine ?? 0);
    wr.O(st.bgColor ?? 0x718c5a);
    wr.s(st.width ?? 420); wr.s(st.height ?? 200); wr.s(st.spawnDistance ?? 20);
    // playerPhysics (7 × float64)
    wr.s(0.5); wr.s(0.5); wr.s(0.96); wr.s(0.1); wr.s(0.07); wr.s(0.96); wr.s(st.kickStrength ?? 6);
    // ballPhysics (76 B)
    writeDiscV12(wr, st.ball);
    wr.Ub(st.maxViewWidth ?? 0);
    if (ver >= 2) wr.l(st.cameraFollow ?? 0);
    // vertexes
    wr.l(st.vertexes.length);
    for (const v of st.vertexes) {
      wr.s(v.x); wr.s(v.y); wr.s(v.bCoef ?? 1); wr.O(v.cMask ?? 63); wr.O(v.cGroup ?? 32);
    }
    // segments
    wr.l(st.segments.length);
    for (const s of st.segments) {
      if (ver === 1) {
        wr.l(s.v0); wr.l(s.v1);
        wr.s(s.bCoef ?? 1); wr.O(s.cMask ?? 63); wr.O(s.cGroup ?? 32);
        wr.s(s.curveF ?? Infinity); wr.l(s.vis === false ? 0 : 1); wr.O(s.color ?? 0);
      } else {
        let flags = 0;
        if (s.bias) flags |= 1;
        if (s.curveF != null && Number.isFinite(s.curveF)) flags |= 2;
        if (s.color != null) flags |= 4;
        if (s.vis !== false) flags |= 8;
        wr.l(flags); wr.l(s.v0); wr.l(s.v1);
        if (flags & 1) wr.s(s.bias);
        if (flags & 2) wr.s(s.curveF);
        if (flags & 4) wr.O(s.color);
        wr.s(s.bCoef ?? 1); wr.O(s.cMask ?? 63); wr.O(s.cGroup ?? 32);
      }
    }
    // planes
    wr.l(st.planes.length);
    for (const pl of st.planes) {
      wr.s(pl.nx); wr.s(pl.ny); wr.s(pl.dist); wr.s(pl.bCoef ?? 1); wr.O(pl.cMask ?? 63); wr.O(pl.cGroup ?? 32);
    }
    // goals
    wr.l(st.goals.length);
    for (const g of st.goals) {
      wr.s(g.x0); wr.s(g.y0); wr.s(g.x1); wr.s(g.y1); wr.l(g.team);
    }
    // extra discs
    wr.l(st.discs.length);
    for (const d of st.discs) writeDiscV12(wr, d);
  }

  async function buildLegacyReplay(ver, { totalFrames, markers = [], roomName = 'Test', stadium, game = null, players = [], events = [] }) {
    const pako = require('pako');
    const { w } = await import('@hbra/replay-core/haxball');
    const wr = w.ha();
    if (ver >= 2) {
      wr.Ub(markers.length);
      for (const mk of markers) { wr.lb(mk.dt); wr.l(mk.kind); }
    }
    wr.Db(roomName);
    wr.l(0); // locked
    wr.O(3); // scoreLimit
    wr.O(3); // timeLimit
    writeStadiumV12(wr, stadium, ver);
    wr.l(game ? 1 : 0);
    if (game) {
      wr.l(game.discs.length);
      for (const d of game.discs) writeDiscV12(wr, d);
      wr.O(0); // ball index
      wr.O(game.vc ?? 0); wr.O(game.Bb ?? 1);
      wr.s(game.prevBallX ?? 0); wr.s(game.prevBallY ?? 0);
      wr.O(game.Pb ?? 0); wr.O(game.Kb ?? 0); wr.s(game.Hc ?? 0); wr.O(game.Oa ?? 0);
      wr.l(game.ae ?? 1);
    }
    wr.l(players.length);
    for (const pl of players) {
      wr.l(pl.admin ? 1 : 0); wr.O(pl.teamSlot ?? 1); wr.Db(pl.avatar ?? null);
      wr.l(0); wr.Db(pl.country ?? 'pl'); wr.O(0); wr.Db(pl.name);
      wr.O(0); wr.lb(pl.id); wr.l(0); wr.l(pl.team); wr.Xi(pl.discIdx ?? -1);
    }
    // teams[1], teams[2]
    for (const col of [0xe56e56, 0x5689e5]) { wr.l(0); wr.O(0xffffff); wr.l(1); wr.O(col); }
    // events
    for (const ev of events) {
      wr.lb(ev.dt);
      wr.Ub(ev.pid ?? 0);
      wr.l(ev.type);
      ev.write(wr);
    }
    const head = Buffer.alloc(12);
    head.write('HBR2', 0, 'latin1');
    head.writeUInt32BE(ver, 4);
    head.writeUInt32BE(totalFrames, 8);
    return Buffer.concat([head, Buffer.from(pako.deflateRaw(wr.Sb()))]);
  }

  const baseStadium = {
    name: 'Legacy Pitch',
    width: 420,
    height: 200,
    spawnDistance: 20,
    kickStrength: 6,
    // ball cGroup = 1 (bez bitów 64 i 128); dodatkowy dysk cGroup = -1 (ma bity 64 i 128!)
    ball: { x: 0, y: 0, r: 10, cMask: 63, cGroup: 1 },
    vertexes: [
      { x: 50, y: -150 },
      { x: 150, y: -150 },
    ],
    segments: [
      { v0: 0, v1: 1, curveF: -1, bias: 5, vis: true, color: 0xffffff },
    ],
    planes: [
      { nx: 0, ny: 1, dist: -200 },
      { nx: 0, ny: -1, dist: -200 },
      { nx: 1, ny: 0, dist: -420 },
      { nx: -1, ny: 0, dist: -420 },
    ],
    goals: [
      { x0: -200, y0: -60, x1: -200, y1: 60, team: 1 },
      { x0: 200, y0: -60, x1: 200, y1: 60, team: 2 },
    ],
    discs: [
      { x: -12, y: 0, r: 8, invMass: 0, cMask: 0, cGroup: -1 },
    ],
  };

  it('SUPPORTED_REPLAY_VERSIONS obejmuje [1, 2, 3]', async () => {
    const { SUPPORTED_REPLAY_VERSIONS } = await loadCore();
    assert.deepEqual([...SUPPORTED_REPLAY_VERSIONS], [1, 2, 3]);
  });

  it('dekoduje i symuluje powtórkę v1 (bez znaczników, czat 144 zn., qa v1, kopnięcie i gol tylko na piłce)', async () => {
    const pako = require('pako');
    const { analyzeReplay, createReplay } = await loadCore();
    const { w } = await import('@hbra/replay-core/haxball');
    const stWriter = w.ha();
    writeStadiumV12(stWriter, baseStadium, 1);
    const stCompressed = pako.deflateRaw(stWriter.Sb());

    const longChat = 'a'.repeat(144);
    const v1Bytes = await buildLegacyReplay(1, {
      totalFrames: 180,
      stadium: baseStadium,
      players: [
        { id: 1, name: 'P1', team: 1, admin: true },
        { id: 2, name: 'P2', team: 0 },
      ],
      events: [
        // v1: 9=qa (zmiana stadionu), 5=Ma (start), 2=Na (czat), 1=Ga (input), 6=La (stop)
        { dt: 0, pid: 1, type: 9, write: (wr) => { wr.Ub(stCompressed.byteLength); wr.Vb(stCompressed); } },
        { dt: 1, pid: 1, type: 5, write: () => {} },
        { dt: 0, pid: 1, type: 2, write: (wr) => wr.mc(longChat) },
        { dt: 2, pid: 1, type: 1, write: (wr) => wr.tb(16) }, // kopnięcie piłki w prawo
        { dt: 100, pid: 1, type: 6, write: () => {} },
      ],
    });

    const r = analyzeReplay(v1Bytes, { positionsEvery: 30 });
    assert.equal(r.header.version, 1);
    assert.deepEqual(r.markers, []);
    assert.equal(r.ticks, 180);
    assert.equal(r.matches.length, 1);
    assert.equal(r.matches[0].kicks.length, 1);
    assert.equal(r.matches[0].scoreRed, 1);
    assert.equal(r.matches[0].scoreBlue, 0);
    assert.equal(r.matches[0].goals.length, 1);
    assert.equal(r.matches[0].goals[0].scorer, 'P1');
    assert.deepEqual(invariantErrors(r), []);

    // createReplay + przewijanie wstecz (rep.ui())
    const rep = createReplay(v1Bytes);
    assert.equal(rep.replayVersion, 1);
    assert.equal(rep.T.replayVersion, 1);
    let chatMsg = null;
    rep.T.rl = (_pl, msg) => { chatMsg = msg; };
    while (rep.Y < rep.mf) {
      while (rep.gg != null && rep.hg === rep.Y) { rep.gg.apply(rep.T); rep.Dl(); }
      rep.Y++;
      rep.T.C(1);
    }
    assert.equal(chatMsg, longChat);
    assert.equal(rep.Lc.a, rep.Lc.o.byteLength);
    rep.ui();
    assert.equal(rep.Y, 0);
    assert.equal(rep.T.K, null);
    await checkSnapshots(v1Bytes, { every: 10 });
  });

  it('dekoduje i symuluje powtórkę v2 (znaczniki Cq, Ge=1, bias/curveF, trwająca gra O.ja, na/da/qa)', async () => {
    const pako = require('pako');
    const { analyzeReplay, createReplay } = await loadCore();
    const { w } = await import('@hbra/replay-core/haxball');
    const stV2 = { ...baseStadium, cameraFollow: 1 };
    const stWriter = w.ha();
    writeStadiumV12(stWriter, stV2, 2);
    const stCompressed = pako.deflateRaw(stWriter.Sb());

    const v2Bytes = await buildLegacyReplay(2, {
      totalFrames: 120,
      markers: [{ dt: 30, kind: 1 }, { dt: 60, kind: 2 }],
      stadium: stV2,
      game: {
        discs: [
          { x: 0, y: 0, r: 10, cMask: 63, cGroup: 1 },
          { x: -12, y: 0, r: 8, invMass: 0, cMask: 0, cGroup: -1 },
          { x: -20, y: 0, r: 15, cMask: 63, cGroup: 2 },
        ],
        Bb: 1, Pb: 2, Kb: 1, Hc: 12.5, ae: 1,
      },
      players: [
        { id: 1, name: 'P1', team: 1, admin: true, discIdx: 2 },
      ],
      events: [
        // v2: 0=na, 2=Ga, 3=Na, 6=Ma, 7=La, 9=da, 10=qa
        { dt: 0, pid: 1, type: 0, write: (wr) => wr.l(1) },
        { dt: 5, pid: 1, type: 2, write: (wr) => wr.tb(16) },
        { dt: 1, pid: 1, type: 3, write: (wr) => wr.mc('v2 ok') },
        { dt: 70, pid: 1, type: 7, write: () => {} },
        { dt: 1, pid: 1, type: 9, write: (wr) => { wr.O(0); wr.O(5); } },
        { dt: 1, pid: 1, type: 10, write: (wr) => { wr.Ub(stCompressed.byteLength); wr.Vb(stCompressed); } },
      ],
    });

    const r = analyzeReplay(v2Bytes, { positionsEvery: 30 });
    assert.equal(r.header.version, 2);
    assert.equal(r.markers.length, 2);
    assert.equal(r.markers[0].kind, 1);
    assert.equal(r.markers[1].kind, 2);
    assert.equal(r.matches[0].stadium.cameraFollow, 'player');
    assert.equal(r.matches[0].kicks.length, 1);
    for (const snap of r.positions) {
      if (snap.ball) assert.ok(Number.isFinite(snap.ball[0]) && Number.isFinite(snap.ball[1]));
      for (const [, px, py] of snap.players) assert.ok(Number.isFinite(px) && Number.isFinite(py));
    }

    const rep = createReplay(v2Bytes);
    assert.equal(rep.replayVersion, 2);
    assert.equal(rep.T.K.Pb, 2);
    assert.equal(rep.T.K.Kb, 1);
    assert.equal(rep.T.K.Hc, 12.5);
    await checkSnapshots(v2Bytes, { every: 10 });
  });

  it('odrzuca nieobsługiwane wersje (v0, v4) błędem Kb + code unsupported_version i zachowuje jawny 3. argument Jb', async () => {
    const { analyzeReplay, createReplay } = await loadCore();
    const { Jb, Kb, fa, q } = await import('@hbra/replay-core/haxball');
    for (const badVer of [0, 4]) {
      const buf = Buffer.alloc(16);
      buf.write('HBR2', 0, 'latin1');
      buf.writeUInt32BE(badVer, 4);
      buf.writeUInt32BE(10, 8);
      for (const fn of [() => analyzeReplay(buf), () => createReplay(buf)]) {
        assert.throws(fn, (e) => e instanceof q && e.Ta instanceof Kb && e.Ta.Id === badVer && e.code === 'unsupported_version' && e.version === badVer);
      }
      assert.throws(() => new Jb(new Uint8Array(buf), new fa()), (e) => e instanceof q && e.Ta instanceof Kb && e.Ta.Id === badVer);
    }
    const v1Buf = await buildLegacyReplay(1, { totalFrames: 1, stadium: baseStadium });
    assert.throws(() => new Jb(new Uint8Array(v1Buf), new fa(), 3), (e) => e instanceof q && e.Ta instanceof Kb && e.Ta.Id === 1);
  });

  it('collectPlayerPos: false pomija tablice playerPos, a reszta wyniku pozostaje identyczna', async () => {
    const { analyzeReplay } = await loadCore();
    const bytes = fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2'));
    const full = analyzeReplay(bytes, { positionsEvery: POSITIONS_EVERY });
    const lean = analyzeReplay(bytes, { positionsEvery: POSITIONS_EVERY, collectPlayerPos: false });
    assert.equal(lean.playerPos, undefined);
    assert.deepEqual(lean.matches, full.matches);
    assert.deepEqual(lean.goalTimes, full.goalTimes);
    assert.deepEqual(lean.playerList, full.playerList);
    assert.deepEqual(lean.positions, full.positions);
    assert.equal(lean.ticks, full.ticks);
  });

  it('uszkodzony strumień z nagłówkiem HBR2 daje code corrupt_replay w analyzeReplay i createReplay', async () => {
    const { analyzeReplay, createReplay } = await loadCore();
    const badStream = replayWith(60, Buffer.from([0xff, 0x00, 0xab, 0xcd, 0x12]));
    const truncated = fs.readFileSync(path.join(FIXTURES, 'HBReplay-2020-04-02-23h11m.hbr2')).subarray(0, 64);
    for (const sample of [badStream, truncated]) {
      assert.throws(() => analyzeReplay(sample), (e) => e instanceof Error && e.code === 'corrupt_replay');
      assert.throws(() => createReplay(sample), (e) => e instanceof Error && e.code === 'corrupt_replay');
    }
  });

  it('watchGoals nie dubluje goli po usunięciu pustego meczu (gameTicks == -1)', async () => {
    const { analyzeReplay } = await loadCore();
    const { fa, h, w, m, kc, p, oa, S, Ma, La, Ga, ob } = await import('@hbra/replay-core/haxball');
    const pako = require('pako');
    kc.fj();
    const st = new h();
    st.ad('Classic', 420, 200, 370, 170, 64, 75);
    const room = new fa();
    room.S = st;
    const ev = w.ha(4096);
    const mk = w.ha(16);
    let tick = 0;
    let lastEv = 0;
    mk.Ub(0);
    room.ga(ev);
    const act = (a, from = 0) => {
      a.P = from;
      a.apply(room);
      ev.lb(tick - lastEv);
      lastEv = tick;
      ev.Ub(a.P);
      m.lj(a, ev);
    };
    const to = (t) => { while (tick < t) { tick++; room.C(1); } };
    const disc = (isPlayer, idx, props) => {
      const a = new ob();
      a.ze = idx;
      a.Sm = isPlayer;
      a.Ka = ['x', 'y', 'xspeed', 'yspeed', 'xgravity', 'ygravity', 'radius', 'bCoef', 'invMass', 'damping'].map((k) => (k in props ? props[k] : null));
      a.Rc = [null, null, null];
      act(a);
    };
    const inp = (id, bits) => { const a = new Ga(); a.input = bits; act(a, id); };
    act(oa.la(1, 'Red1', 'pl', null));
    act(S.la(1, p.fa));
    act(new Ma());
    // Kopnięcie z rozpoczęcia w prawo (tick 10..11) i strzał przed linią bramkową (tick 20)
    to(10);
    disc(true, 1, { x: -27, y: 0, xspeed: 0, yspeed: 0 });
    inp(1, 16);
    to(11);
    inp(1, 0);
    to(20);
    disc(false, 0, { x: 350, y: 0, xspeed: 10, yspeed: 0 });
    to(50);
    act(new La());
    // Krótki pusty „mecz” (np. ekran formacji bez wznowienia, gameTicks = -1) -> football.js go usuwa w vf
    to(60);
    act(new Ma());
    to(70);
    act(new La());
    to(80);
    mk.o.setUint16(0, 0, mk.Sa);
    mk.Vb(ev.Sb());
    const z = pako.deflateRaw(mk.Sb());
    const out = w.ha(z.byteLength + 32);
    out.Og('HBR2');
    out.tb(3);
    out.tb(tick);
    out.Vb(z);
    const res = analyzeReplay(out.Sb(), { collectPlayerPos: false });
    assert.equal(res.matches.length, 1);
    assert.equal(res.matches[0].goals.length, 1);
    assert.equal(res.goalTimes.length, 1, 'goalTimes nie może zawierać duplikatu z końca pustego meczu');
    assert.ok(res.goalTimes[0].replayTick < 50);
  });
});
